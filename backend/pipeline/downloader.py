"""Zero-Full-Download partial video stream downloader using yt-dlp.

Downloads ONLY the requested 30-60 second time section from YouTube
without fetching the full source video, merging best available video/audio into MP4.
Includes robust anti-403 retry mechanisms and player client fallbacks.
"""

import json
import logging
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

# Force IPv4 socket resolution globally to prevent Linux IPv6 hanging
_orig_getaddrinfo = socket.getaddrinfo


def _ipv4_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    return _orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)


socket.getaddrinfo = _ipv4_getaddrinfo

logger = logging.getLogger(__name__)


def probe_video(file_path: str | Path) -> dict[str, Any]:
    """Inspect video file streams, resolution, and duration using ffprobe."""
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,r_frame_rate,duration",
        "-of",
        "json",
        str(file_path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {file_path}: {result.stderr}")
    return json.loads(result.stdout)


def has_video_stream(file_path: str | Path) -> bool:
    """Check if file exists, is non-empty, and has at least one valid video stream."""
    path = Path(file_path)
    if not path.is_file() or path.stat().st_size < 10000:
        return False
    try:
        data = probe_video(path)
        streams = data.get("streams", [])
        return any(s.get("codec_type") == "video" for s in streams)
    except Exception:
        return False


def extract_video_details_and_peaks(
    source_url_or_id: str,
    top_n: int = 3,
    min_separation_sec: float = 30.0,
) -> dict[str, Any]:
    """Extract YouTube video metadata (channel, title, tags, description) and audience retention heatmap peaks.

    Args:
        source_url_or_id: YouTube URL or 11-char video ID.
        top_n: Number of peak moments to return (default: 3).
        min_separation_sec: Minimum spacing in seconds between chosen peak centers.

    Returns:
        Dict containing video metadata and list of heatmap peaks:
        {
            "title": str,
            "channel": str,
            "uploader": str,
            "channel_id": str,
            "channel_url": str,
            "tags": list[str],
            "categories": list[str],
            "description": str,
            "heatmap_peaks": list[dict],
        }
    """
    clean_url = source_url_or_id.strip()
    if "?si=" in clean_url:
        clean_url = clean_url.split("?si=")[0]
    elif "&si=" in clean_url:
        clean_url = clean_url.split("&si=")[0]

    if "youtu.be/" in clean_url:
        vid_id = clean_url.split("youtu.be/")[1].split("?")[0].split("&")[0].strip("/")
        if vid_id:
            clean_url = f"https://www.youtube.com/watch?v={vid_id}"
    elif len(clean_url) == 11 and not clean_url.startswith("http"):
        clean_url = f"https://www.youtube.com/watch?v={clean_url}"

    default_result: dict[str, Any] = {
        "title": "",
        "channel": "",
        "uploader": "",
        "channel_id": "",
        "channel_url": "",
        "tags": [],
        "categories": [],
        "description": "",
        "heatmap_peaks": [],
    }

    try:
        import yt_dlp
    except ImportError:
        logger.warning("yt_dlp module not found; skipping metadata and heatmap extraction.")
        return default_result

    node_bin = shutil.which("node") or shutil.which("nodejs")
    if not node_bin:
        nvm_node = Path.home() / ".nvm/versions/node/v24.11.1/bin/node"
        if nvm_node.exists() and os.access(nvm_node, os.X_OK):
            node_bin = str(nvm_node)

    base_ydl_opts: dict[str, Any] = {
        "extract_flat": False,
        "skip_download": True,
        "quiet": True,
        "no_warnings": True,
        "source_address": "0.0.0.0",
    }
    if node_bin:
        base_ydl_opts["js_runtimes"] = {"node": {"path": node_bin}}
        base_ydl_opts["remote_components"] = ["ejs:github"]

    opts_attempts = [
        base_ydl_opts,
        {**base_ydl_opts, "cookiesfrombrowser": ("chrome",)},
    ]

    info = None
    for opts in opts_attempts:
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(clean_url, download=False)
                if info and isinstance(info, dict):
                    break
        except Exception as exc:
            logger.info(f"Metadata extraction attempt failed with opts: {exc}")

    if not info or not isinstance(info, dict):
        return default_result

    try:

            # Extract source channel, owner and video details
            title = str(info.get("title") or "").strip()
            channel = str(info.get("channel") or info.get("uploader") or "").strip()
            uploader = str(info.get("uploader") or "").strip()
            channel_id = str(info.get("channel_id") or "").strip()
            channel_url = str(info.get("channel_url") or "").strip()
            raw_tags = info.get("tags") or []
            tags = [str(t).strip() for t in raw_tags if isinstance(t, (str, int)) and str(t).strip()]
            raw_categories = info.get("categories") or []
            categories = [str(c).strip() for c in raw_categories if isinstance(c, (str, int)) and str(c).strip()]
            description = str(info.get("description") or "")[:1500].strip()

            peaks: list[dict[str, Any]] = []
            heatmap = info.get("heatmap")
            if heatmap and isinstance(heatmap, list):
                valid_buckets = [b for b in heatmap if b.get("value") is not None]
                if valid_buckets:
                    sorted_buckets = sorted(
                        valid_buckets,
                        key=lambda b: float(b.get("value", 0.0)),
                        reverse=True,
                    )

                    for b in sorted_buckets:
                        val = float(b.get("value", 0.0))
                        s = float(b.get("start_time", 0.0))
                        e = float(b.get("end_time", 0.0))
                        mid = (s + e) / 2.0

                        if any(abs(mid - p["peak_time"]) < min_separation_sec for p in peaks):
                            continue

                        b_idx = heatmap.index(b)
                        range_start = s
                        range_end = e
                        threshold = val * 0.85

                        l_idx = b_idx - 1
                        while (
                            l_idx >= 0
                            and float(heatmap[l_idx].get("value", 0.0)) >= threshold
                            and (s - float(heatmap[l_idx].get("start_time", 0.0))) <= 12.0
                        ):
                            range_start = float(heatmap[l_idx].get("start_time", range_start))
                            l_idx -= 1

                        r_idx = b_idx + 1
                        while (
                            r_idx < len(heatmap)
                            and float(heatmap[r_idx].get("value", 0.0)) >= threshold
                            and (float(heatmap[r_idx].get("end_time", 0.0)) - e) <= 12.0
                        ):
                            range_end = float(heatmap[r_idx].get("end_time", range_end))
                            r_idx += 1

                        m_s, s_s = int(range_start // 60), int(range_start % 60)
                        m_e, s_e = int(range_end // 60), int(range_end % 60)
                        intensity_pct = int(round(val * 100)) if val <= 1.0 else int(round(val))

                        peaks.append({
                            "start_time": round(range_start, 2),
                            "end_time": round(range_end, 2),
                            "peak_time": round(mid, 2),
                            "intensity": round(val, 3),
                            "display": (
                                f"{m_s:02d}:{s_s:02d} - {m_e:02d}:{s_e:02d} "
                                f"({range_start:.1f}s - {range_end:.1f}s, peak: {mid:.1f}s, intensity: {intensity_pct}%)"
                            ),
                        })

                        if len(peaks) >= top_n:
                            break

            logger.info(
                f"Extracted metadata for '{title}' (Channel: '{channel}', Tags: {len(tags)}, Heatmap Peaks: {len(peaks)})"
            )
            return {
                "title": title,
                "channel": channel,
                "uploader": uploader,
                "channel_id": channel_id,
                "channel_url": channel_url,
                "tags": tags,
                "categories": categories,
                "description": description,
                "heatmap_peaks": peaks,
            }

    except Exception as exc:
        logger.warning(f"Could not extract video metadata & heatmap for {clean_url}: {exc}")
        return default_result


def extract_video_heatmap_peaks(
    source_url_or_id: str,
    top_n: int = 3,
    min_separation_sec: float = 30.0,
) -> list[dict[str, Any]]:
    """Extract YouTube audience retention heatmap/replay peaks using yt-dlp."""
    details = extract_video_details_and_peaks(
        source_url_or_id,
        top_n=top_n,
        min_separation_sec=min_separation_sec,
    )
    return details.get("heatmap_peaks", [])


def download_clip_slice(
    source_url: str,
    start_time: float,
    end_time: float,
    output_path: str | Path,
) -> str:
    """Download only the requested time slice of a video using yt-dlp.

    Args:
        source_url: YouTube URL or 11-character video ID.
        start_time: Start timestamp in seconds.
        end_time: End timestamp in seconds.
        output_path: Destination filepath for the sliced MP4.

    Returns:
        Absolute path to the downloaded MP4 clip slice.
    """
    clean_url = source_url.strip()
    # Strip tracking parameters (?si=..., &si=...)
    if "?si=" in clean_url:
        clean_url = clean_url.split("?si=")[0]
    elif "&si=" in clean_url:
        clean_url = clean_url.split("&si=")[0]

    if "youtu.be/" in clean_url:
        vid_id = clean_url.split("youtu.be/")[1].split("?")[0].split("&")[0].strip("/")
        if vid_id:
            clean_url = f"https://www.youtube.com/watch?v={vid_id}"
    elif len(clean_url) == 11 and not clean_url.startswith("http"):
        clean_url = f"https://www.youtube.com/watch?v={clean_url}"

    dest_path = Path(output_path).resolve()
    dest_path.parent.mkdir(parents=True, exist_ok=True)

    # If the destination file already exists, remove it to ensure a fresh download
    if dest_path.exists():
        dest_path.unlink()

    duration = max(1.0, end_time - start_time)
    section_arg = f"*{start_time:.2f}-{end_time:.2f}"

    # Locate Node.js runtime if available to satisfy yt-dlp JavaScript challenge requirements
    node_bin = shutil.which("node") or shutil.which("nodejs")
    if not node_bin:
        nvm_node = Path.home() / ".nvm/versions/node/v24.11.1/bin/node"
        if nvm_node.exists() and os.access(nvm_node, os.X_OK):
            node_bin = str(nvm_node)

    # Try different format and client strategies across retries to prevent 403 Forbidden.
    # Capped strictly to 1080p max to avoid downloading massive 4K/1440p streams.
    # We explicitly prioritize direct HTTP/HTTPS DASH streams (protocol^=http) to avoid
    # m3u8 DVR manifests which cannot perform HTTP byte-range section slicing.
    strategies = [
        # Strategy 1: Fast direct HTTPS DASH streams (AVC/H.264 + AAC) - clean request without cookies
        # (bypasses YouTube anti-bot "The page needs to be reloaded" session challenge)
        {
            "name": "Direct DASH AVC+AAC (No Cookies)",
            "format": "bestvideo[protocol^=http][vcodec^=avc][height<=1080]+bestaudio[protocol^=http][ext=m4a]/bestvideo[protocol^=http][height<=1080]+bestaudio[protocol^=http]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
            "use_cookies": False,
            "extractor_args": None,
            "force_keyframes": False,
        },
        # Strategy 2: Direct HTTPS DASH without forced re-encode - clean request without cookies
        {
            "name": "Direct DASH Stream Copy (No Cookies)",
            "format": "bestvideo[protocol^=http][height<=1080]+bestaudio[protocol^=http]/bestvideo[height<=1080]+bestaudio/best",
            "use_cookies": False,
            "extractor_args": None,
            "force_keyframes": False,
        },
        # Strategy 3: Android / TV client fallback without cookies
        {
            "name": "TV/Android Client (No Cookies)",
            "format": "bestvideo[protocol^=http][height<=1080]+bestaudio[protocol^=http]/bestvideo[height<=1080]+bestaudio/best",
            "use_cookies": False,
            "extractor_args": "youtube:player_client=tv,android",
            "force_keyframes": False,
        },
        # Strategy 4: Chrome cookies fallback (for age-restricted or member-only videos)
        {
            "name": "Chrome Cookies Fallback",
            "format": "bestvideo[protocol^=http][height<=1080]+bestaudio[protocol^=http]/bestvideo[height<=1080]+bestaudio/best",
            "use_cookies": True,
            "extractor_args": None,
            "force_keyframes": False,
        },
    ]

    last_error = ""

    for attempt, strat in enumerate(strategies, start=1):
        strat_name = strat.get("name", f"Strategy {attempt}")
        logger.info(
            f"Downloading slice (attempt {attempt}/{len(strategies)} - {strat_name}): {start_time:.2f}s to {end_time:.2f}s "
            f"(duration: {duration:.2f}s) from {clean_url}"
        )

        cmd = [
            sys.executable,
            "-m",
            "yt_dlp",
            "--force-ipv4",
        ]
        if strat.get("use_cookies"):
            cmd.extend(["--cookies-from-browser", "chrome"])
        cmd.extend([
            "--download-sections",
            section_arg,
        ])
        if strat.get("force_keyframes"):
            cmd.append("--force-keyframes-at-cuts")

        cmd.extend([
            "-f",
            strat["format"],
        ])
        if strat.get("extractor_args"):
            cmd.extend(["--extractor-args", strat["extractor_args"]])
        if node_bin:
            cmd.extend(["--js-runtimes", f"node:{node_bin}", "--remote-components", "ejs:github"])
        cmd.extend([
            "--retries",
            "5",
            "--fragment-retries",
            "5",
            "--merge-output-format",
            "mp4",
            "--no-playlist",
            "--no-warnings",
            "-o",
            str(dest_path),
            clean_url,
        ])

        sub_env = os.environ.copy()
        lib_ipv4 = Path(__file__).resolve().parent.parent / "libforceipv4.so"
        if lib_ipv4.exists():
            sub_env["LD_PRELOAD"] = str(lib_ipv4)

        logger.info(f"Running yt-dlp command: {' '.join(cmd)}")
        proc = None
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
                env=sub_env,
            )
        except subprocess.TimeoutExpired as exc:
            last_error = f"Strategy '{strat_name}' timed out after 300s."
            logger.warning(f"Attempt {attempt}/{len(strategies)} ({strat_name}) timed out: {exc}")
        except Exception as exc:
            last_error = f"Strategy '{strat_name}' error: {exc}"
            logger.warning(f"Attempt {attempt}/{len(strategies)} ({strat_name}) failed with exception: {exc}")

        # Check if output file was created and contains a valid video stream
        actual_file = dest_path
        if not actual_file.exists():
            candidates = list(dest_path.parent.glob(f"{dest_path.stem}*"))
            valid_candidates = [
                c for c in candidates
                if not c.name.endswith((".part", ".ytdl")) and c.stat().st_size > 10000
            ]
            if valid_candidates:
                actual_file = valid_candidates[0]

        if actual_file.exists() and has_video_stream(actual_file):
            # Succeeded! Rename to dest_path if needed
            if actual_file != dest_path:
                shutil.move(str(actual_file), str(dest_path))
            break
        else:
            # Clean up incomplete / audio-only partial file so it doesn't trick subsequent attempts
            if actual_file.exists():
                try:
                    actual_file.unlink()
                except Exception:
                    pass
            for part in dest_path.parent.glob(f"{dest_path.stem}*"):
                try:
                    part.unlink()
                except Exception:
                    pass

            if proc is not None:
                err_text = (proc.stderr or proc.stdout)[-500:]
                if err_text:
                    last_error = err_text
            exit_code = proc.returncode if proc is not None else "TIMEOUT/ERROR"
            logger.warning(
                f"Attempt {attempt}/{len(strategies)} ({strat_name}) failed to produce a valid video stream "
                f"(exit code {exit_code}). Retrying with next strategy..."
            )
            time.sleep(2.0)
    else:
        # All attempts failed
        raise RuntimeError(
            f"yt-dlp partial download failed after {len(strategies)} attempts.\n"
            f"Last error details:\n{last_error}"
        )

    # Verify integrity with ffprobe
    probe_data = probe_video(dest_path)
    streams = probe_data.get("streams", [])
    has_video = any(s.get("codec_type") == "video" for s in streams)
    has_audio = any(s.get("codec_type") == "audio" for s in streams)

    file_size = dest_path.stat().st_size
    logger.info(
        f"Slice verified: size={file_size:,} bytes, "
        f"has_video={has_video}, has_audio={has_audio}"
    )

    if not has_video:
        raise ValueError(f"Downloaded slice has no video stream: {dest_path}")

    return str(dest_path)
