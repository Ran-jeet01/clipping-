"""Cinematic Blur Fill 9:16 Vertical Video Reframer using FFmpeg.

Replaces AI face cropping with a cinematic letterbox approach:
1. Background Stream ([bg]): Original video scaled and cropped to fill 1080x1920,
   heavily blurred with boxblur to create an aesthetic ambient backdrop.
2. Foreground Stream ([fg]): Original video scaled to 1080px width while preserving
   its native aspect ratio (1080x608 for 16:9 content).
3. Overlay: Centers the foreground video vertically: overlay=0:(H-h)/2.
"""

import json
import logging
import os
import platform
import re
import subprocess
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_HAS_VIDEOTOOLBOX: bool | None = None


def has_videotoolbox() -> bool:
    """Check if Apple Silicon / macOS VideoToolbox H.264 hardware encoder is available."""
    global _HAS_VIDEOTOOLBOX
    if _HAS_VIDEOTOOLBOX is not None:
        return _HAS_VIDEOTOOLBOX
    if platform.system() != "Darwin":
        _HAS_VIDEOTOOLBOX = False
        return False
    try:
        res = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            check=False,
        )
        _HAS_VIDEOTOOLBOX = "h264_videotoolbox" in res.stdout
    except Exception:
        _HAS_VIDEOTOOLBOX = False
    return _HAS_VIDEOTOOLBOX


def get_h264_encoder_args(bitrate: str = "8M") -> list[str]:
    """Return hardware-accelerated VideoToolbox encoder args or fast libx264 fallback."""
    if has_videotoolbox():
        return ["-c:v", "h264_videotoolbox", "-b:v", bitrate]
    return ["-c:v", "libx264", "-preset", "fast", "-crf", "18"]


def probe_video_dimensions(file_path: str | Path) -> tuple[int, int]:
    """Inspect video width and height using ffprobe without OpenCV."""
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        str(file_path),
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if result.returncode == 0 and result.stdout:
            data = json.loads(result.stdout)
            streams = data.get("streams", [])
            if streams:
                w = int(streams[0].get("width", 0))
                h = int(streams[0].get("height", 0))
                if w > 0 and h > 0:
                    return w, h
    except Exception as exc:
        logger.warning(f"Could not probe video dimensions for {file_path}: {exc}")

    return 1920, 1080


def analyze_speaker_center_x(
    video_path: str | Path,
    sample_rate_fps: int = 2,
) -> dict[str, Any]:
    """Backward-compatible stub for legacy scripts.

    Face tracking and crop panning have been replaced by cinematic Blur Fill reframing.
    """
    w, h = probe_video_dimensions(video_path)
    return {
        "frame_width": w,
        "frame_height": h,
        "fps": 30.0,
        "total_frames": 0,
        "face_detected_ratio": 0.0,
        "two_faces_ratio": 0.0,
        "recommended_center_x": w / 2.0,
        "recommended_layout": "blur_fill",
        "samples": [],
    }


def escape_ffmpeg_drawtext(text: str) -> str:
    """Sanitize and escape text string for safe injection into FFmpeg drawtext filter."""
    s = str(text or "").strip()
    s = s.replace("\\", "\\\\")
    s = s.replace("'", "'\\''")
    s = s.replace(":", "\\:")
    s = s.replace("%", "\\%")
    s = s.replace("[", "\\[").replace("]", "\\]")
    return s


def layout_headline_text(
    headline: str,
    max_w: int = 860,
    max_lines: int = 2,
    font_path: str | None = None,
) -> tuple[list[str], int]:
    """Wrap and scale headline text so it strictly fits within the box width.

    Returns:
        (lines, font_size) where lines is a list of 1 or 2 escaped text strings.
    """
    import textwrap

    cleaned = re.sub(r"#\w+", "", headline or "PODCAST HIGHLIGHT")
    cleaned = " ".join(cleaned.replace("\n", " ").replace("\r", " ").split()).strip("\"' ")
    if not cleaned:
        cleaned = "PODCAST HIGHLIGHT"
    cleaned = cleaned.upper()

    pil_font = None
    if font_path and os.path.exists(font_path):
        try:
            from PIL import ImageFont
            pil_font = ImageFont
        except ImportError:
            pil_font = None

    for font_size in (34, 30, 26, 24):
        # 1. Single line check
        if pil_font:
            try:
                f = pil_font.truetype(font_path, font_size)
                bbox = f.getbbox(cleaned)
                if (bbox[2] - bbox[0]) <= max_w:
                    return [escape_ffmpeg_drawtext(cleaned)], font_size
            except Exception:
                pass
        else:
            if len(cleaned) * (font_size * 0.65) <= max_w:
                return [escape_ffmpeg_drawtext(cleaned)], font_size

        # 2. Multi-line wrap
        if pil_font:
            try:
                f = pil_font.truetype(font_path, font_size)
                bbox = f.getbbox(cleaned)
                avg_w = max(1.0, (bbox[2] - bbox[0]) / max(1, len(cleaned)))
                chars_per_line = max(10, int(max_w / avg_w))
                candidate_lines = textwrap.wrap(cleaned, width=chars_per_line)
                if len(candidate_lines) <= max_lines and all((f.getbbox(l)[2] - f.getbbox(l)[0]) <= max_w for l in candidate_lines):
                    return [escape_ffmpeg_drawtext(l) for l in candidate_lines], font_size
            except Exception:
                pass
        else:
            chars_per_line = max(10, int(max_w / (font_size * 0.65)))
            candidate_lines = textwrap.wrap(cleaned, width=chars_per_line)
            if len(candidate_lines) <= max_lines:
                return [escape_ffmpeg_drawtext(l) for l in candidate_lines], font_size

    # Fallback with size 24
    font_size = 24
    chars_per_line = max(12, int(max_w / (font_size * 0.70)))
    lines = textwrap.wrap(cleaned, width=chars_per_line)[:max_lines]
    if not lines:
        lines = ["PODCAST HIGHLIGHT"]
    elif len(lines) == max_lines and len(cleaned) > sum(len(l) for l in lines) + 5:
        if len(lines[-1]) > 3:
            lines[-1] = lines[-1][:-3].strip() + "..."
    return [escape_ffmpeg_drawtext(l) for l in lines], font_size


def get_system_font_path() -> str | None:
    """Find an available bold sans-serif font for FFmpeg drawtext across OS platforms."""
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return None


def reframe_to_vertical(
    input_video_path: str | Path,
    output_video_path: str | Path,
    mode: str = "blur_fill",
    headline: str | None = None,
    return_info: bool = False,
) -> str | tuple[str, dict[str, Any]]:
    """Convert a video to a cinematic 1080x1920 (9:16) vertical MP4 using FFmpeg.

    Supported layout modes:
    - 'blur_fill' (default): Cinematic letterbox with ambient blurred backdrop top and bottom.
    - 'full_crop': Real 9:16 vertical crop filling the entire canvas.
    - 'podcast_split' (or 'split_screen', 'podcast'): High-retention podcast format featuring:
      1. Top Cam (Host/Speaker 1): Left half of 16:9 frame scaled & cropped to 1080x800.
      2. Bottom Cam (Guest/Speaker 2): Right half of 16:9 frame scaled & cropped to 1080x800.
      3. Top Headline Bar: Dark badge card with amber/gold accent border and uppercase viral hook title.
      4. Middle Divider: 80px dark divider with center accent line (center subtitle safe zone).
      5. Bottom Safe Zone: 80px safe zone buffer for mobile social platform UI controls.

    Args:
        input_video_path: Path to input horizontal or arbitrary video.
        output_video_path: Destination path for vertical output MP4.
        mode: Reframing mode ('blur_fill', 'full_crop', or 'podcast_split').
        headline: Optional viral hook title to render in the top headline card for podcast mode.
        return_info: Whether to return a tuple (path, info_dict).

    Returns:
        Absolute path to reframed 1080x1920 MP4 (or tuple if return_info=True).
    """
    in_path = Path(input_video_path).resolve()
    out_path = Path(output_video_path).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if not in_path.exists():
        raise FileNotFoundError(f"Input video not found: {in_path}")

    frame_w, frame_h = probe_video_dimensions(in_path)
    is_podcast_headline = mode in ("podcast_headline", "podcast_frame", "podcast_focus")
    is_podcast_split = mode in ("podcast_split", "podcast_dual", "split_screen")
    is_full_crop = mode in ("full_crop", "crop_9_16", "center_crop")
    
    if is_podcast_headline:
        mode_name = "Cinematic Podcast Frame (Headline + Camera Switcher)"
    elif is_podcast_split:
        mode_name = "Podcast Dual Split-Screen (2-Speaker Wide)"
    elif is_full_crop:
        mode_name = "Full-Screen 9:16 Center Crop"
    else:
        mode_name = "Cinematic Blur Fill"
        
    logger.info(f"Reframing '{in_path.name}' ({frame_w}x{frame_h}) to 1080x1920 via {mode_name}")

    # If already native 1080x1920 vertical video, passthrough
    if frame_w == 1080 and frame_h == 1920:
        logger.info("Video is already 1080x1920 vertical canvas. Performing passthrough copy.")
        cmd = ["ffmpeg", "-y", "-i", str(in_path), "-c", "copy", str(out_path)]
        subprocess.run(cmd, capture_output=True, check=True)
        info = {
            "layout_mode": "passthrough",
            "frame_width": 1080,
            "frame_height": 1920,
        }
        return (str(out_path), info) if return_info else str(out_path)

    font_path = get_system_font_path()
    font_arg = f":fontfile='{font_path}'" if font_path else ""

    if is_podcast_headline:
        # The "Diary of a CEO / Joe Rogan" Cinematic Podcast Frame:
        # Universal layout for podcasts where the camera switches between host and guest close-ups.
        # 1. Background: Ambient studio depth stream, downscaled and box-blurred with dark overlay.
        # 2. Foreground: Native 16:9 video scaled to 1080px width, placed cleanly in center (y=460..1068).
        #    Preserves 100% of the director's camera switching between host and guest without chopping faces.
        # 3. Top Hook Headline Card (y=105..300): Frosted dark card with amber accent border and auto-wrapped headline.
        # 4. Lower-third safe zone (y=1068..1920): Subtitles sit cleanly in the ambient lower zone (margin_v=420).
        box_x = 50
        box_y = 105
        box_w = 980
        box_h = 195
        max_text_w = box_w - 120  # 860px safe width inside box

        lines, headline_fs = layout_headline_text(
            headline or "PODCAST HIGHLIGHT",
            max_w=max_text_w,
            max_lines=2,
            font_path=font_path,
        )

        badge_cmd = f"drawtext=text='PODCAST SPOTLIGHT'{font_arg}:fontsize=22:fontcolor=#F59E0B:x=(w-text_w)/2:y=138"
        if len(lines) == 1:
            title_cmd = f"drawtext=text='{lines[0]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=195"
        else:
            title_cmd = (
                f"drawtext=text='{lines[0]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=180,"
                f"drawtext=text='{lines[1]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=224"
            )

        card_draw_cmds = (
            f"drawbox=x={box_x}:y={box_y}:w={box_w}:h={box_h}:color=#141E28@0.92:t=fill,"
            f"drawbox=x={box_x}:y={box_y}:w={box_w}:h={box_h}:color=#F59E0B:t=3,"
            f"{badge_cmd},"
            f"{title_cmd}"
        )

        if frame_w >= frame_h:
            filter_complex = (
                "[0:v]scale=360:640:force_original_aspect_ratio=increase,crop=360:640,"
                "boxblur=15:15,scale=1080:1920:flags=bicubic,setsar=1,"
                "drawbox=x=0:y=0:w=1080:h=1920:color=#0B1118@0.80:t=fill[bg];"
                "[0:v]scale=1080:-2:flags=lanczos,setsar=1[fg];"
                "[bg][fg]overlay=0:460:shortest=1[comp];"
                f"[comp]{card_draw_cmds},"
                f"drawbox=x=0:y=458:w=1080:h=2:color=#F59E0B@0.4:t=fill,"
                f"drawbox=x=0:y=1070:w=1080:h=2:color=#F59E0B@0.4:t=fill[v]"
            )
        else:
            filter_complex = (
                "[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
                "crop=1080:1920:(in_w-1080)/2:(in_h-1920)/2,setsar=1[cropped];"
                f"[cropped]{card_draw_cmds}[v]"
            )
    elif is_podcast_split:
        # Dual-Speaker Split Screen Format (for wide desk/table shots with 2 hosts visible):
        box_x = 45
        box_y = 30
        box_w = 990
        box_h = 100
        max_text_w = box_w - 120  # 870px safe width

        lines, headline_fs = layout_headline_text(
            headline or "PODCAST HIGHLIGHT",
            max_w=max_text_w,
            max_lines=2,
            font_path=font_path,
        )

        if len(lines) == 1:
            title_cmd = f"drawtext=text='{lines[0]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=65"
        else:
            title_cmd = (
                f"drawtext=text='{lines[0]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=50,"
                f"drawtext=text='{lines[1]}'{font_arg}:fontsize={headline_fs}:fontcolor=white:x=(w-text_w)/2:y=84"
            )

        split_card_cmds = (
            f"drawbox=x={box_x}:y={box_y}:w={box_w}:h={box_h}:color=#1E293B@0.92:t=fill,"
            f"drawbox=x={box_x}:y={box_y}:w={box_w}:h={box_h}:color=#F59E0B:t=3,"
            f"{title_cmd}"
        )

        if frame_w >= frame_h:
            # 16:9 horizontal podcast footage:
            # Crop left half for Top Speaker (Host), right half for Bottom Speaker (Guest)
            filter_complex = (
                "[0:v]scale=360:640:force_original_aspect_ratio=increase,crop=360:640,"
                "boxblur=12:12,scale=1080:1920:flags=bicubic,setsar=1,"
                "drawbox=x=0:y=0:w=1080:h=1920:color=#0B1118@0.85:t=fill[bg];"
                "[0:v]crop=iw/2:ih:0:0,scale=1080:800:force_original_aspect_ratio=increase,crop=1080:800,setsar=1[top_cam];"
                "[0:v]crop=iw/2:ih:iw/2:0,scale=1080:800:force_original_aspect_ratio=increase,crop=1080:800,setsar=1[bot_cam];"
                "[bg][top_cam]overlay=0:160:shortest=1[layer1];"
                "[layer1][bot_cam]overlay=0:1040:shortest=1[layer2];"
                f"[layer2]{split_card_cmds},"
                f"drawbox=x=0:y=960:w=1080:h=80:color=#0B1118@0.95:t=fill,"
                f"drawbox=x=60:y=999:w=960:h=2:color=#334155:t=fill[v]"
            )
        else:
            filter_complex = (
                "[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
                "crop=1080:1920:(in_w-1080)/2:(in_h-1920)/2,setsar=1[cropped];"
                f"[cropped]{split_card_cmds}[v]"
            )
    elif is_full_crop:
        # Full-Screen 9:16 Center Crop:
        filter_complex = (
            "[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
            "crop=1080:1920:(in_w-1080)/2:(in_h-1920)/2,setsar=1[v]"
        )
    else:
        # Optimized FFmpeg Blur Fill Filter Complex:
        filter_complex = (
            "[0:v]scale=360:640:force_original_aspect_ratio=increase,"
            "crop=360:640,boxblur=12:12,scale=1080:1920:flags=bicubic,setsar=1[bg];"
            "[0:v]scale=1080:-2:flags=lanczos,setsar=1[fg];"
            "[bg][fg]overlay=0:(H-h)/2[v]"
        )

    encoder_args = get_h264_encoder_args("8M")
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(in_path),
        "-filter_complex",
        filter_complex,
        "-map",
        "[v]",
        "-map",
        "0:a?",
        *encoder_args,
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "44100",
        "-movflags",
        "+faststart",
        str(out_path),
    ]

    logger.info(f"Executing FFmpeg {mode_name} reframe: {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(
            f"FFmpeg vertical {mode_name} reframing failed with return code {result.returncode}.\n"
            f"Stderr:\n{result.stderr[-500:]}"
        )

    if not out_path.exists() or out_path.stat().st_size == 0:
        raise FileNotFoundError(f"Reframed video was not created at: {out_path}")

    info = {
        "layout_mode": "passthrough" if (frame_w == 1080 and frame_h == 1920) else (
            "podcast_headline" if is_podcast_headline else (
                "podcast_split" if is_podcast_split else ("full_crop" if is_full_crop else "blur_fill")
            )
        ),
        "source_width": frame_w,
        "source_height": frame_h,
        "target_width": 1080,
        "target_height": 1920,
    }

    if return_info:
        return str(out_path), info
    return str(out_path)
