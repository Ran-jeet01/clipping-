"""Gemini LLM hook selection module for identifying viral video clips.

Uses the official google-genai SDK to analyze transcripts and extract
high-retention 30-60 second clips suitable for YouTube Shorts / Reels / TikTok.
"""

import json
import logging
import os
import time
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field, model_validator

# Automatically locate and load backend/.env or root .env
ENV_PATHS = [
    Path(__file__).resolve().parent.parent / ".env",
    Path.cwd() / ".env",
    Path.cwd() / "backend" / ".env",
]
for env_path in ENV_PATHS:
    if env_path.exists():
        load_dotenv(dotenv_path=env_path)
        break

logger = logging.getLogger(__name__)


class ClipSegment(BaseModel):
    """Pydantic schema representing an individual narrative sub-segment of a clip."""

    start_time: float = Field(
        description="Exact start timestamp of this sub-segment in seconds (from the transcript)"
    )
    end_time: float = Field(
        description="Exact end timestamp of this sub-segment in seconds (from the transcript)"
    )
    segment_role: str = Field(
        default="core_insight",
        description="Narrative role: 'cold_open_hook', 'story_setup', 'core_insight', or 'climax_payoff'",
    )

    @model_validator(mode="after")
    def validate_segment_bounds(self) -> "ClipSegment":
        """Ensure segment end is after start."""
        if self.end_time <= self.start_time:
            self.end_time = round(self.start_time + 5.0, 2)
        return self


class SocialMetadata(BaseModel):
    """Platform-tailored titles, descriptions, and hashtags for social media."""

    youtube_title: str = Field(
        description="High-CTR YouTube Shorts title under 95 characters ending with #Shorts"
    )
    youtube_description: str = Field(
        description="Engaging YouTube Shorts description with summary and 8 to 12 proper hashtags (including people in this clip and channel/organization)"
    )
    youtube_tags: list[str] = Field(
        default_factory=list,
        description="10 to 15 high-volume SEO keywords/tags without hashtag symbol (including people in this clip, channel/owner, and topic keywords)"
    )
    instagram_caption: str = Field(
        description="Instagram Reels caption with hook, engagement question, and 10-15 targeted hashtags (including people in this clip and channel/organization)"
    )
    tiktok_caption: str = Field(
        description="Punchy 1-line TikTok caption + 6-8 trending & niche hashtags (including people in this clip and channel/organization)"
    )
    hashtags: list[str] = Field(
        default_factory=list,
        description="Curated list of 10-18 proper hashtags with '#' prefix in PascalCase (e.g., ['#SteveJobs', '#Stanford', '#LifeLessons', ...]) covering people in clip, channel/organization, and niche topic"
    )
    featured_people: list[str] = Field(
        default_factory=list,
        description="Names of specific individuals, speakers, or public figures featured or speaking in this clip (e.g., ['Steve Jobs'])"
    )
    organization_or_channel: str = Field(
        default="",
        description="The organization, company, podcast, or channel of the video owner (e.g., 'Stanford University')"
    )


class ViralClip(BaseModel):
    """Pydantic schema representing a viral clip candidate, supporting multi-segment stitching."""

    title: str = Field(
        description="Catchy, click-worthy YouTube Shorts title that includes #Shorts"
    )
    hook_text: str = Field(
        description="The exact opening sentence or phrase that hooks the viewer in the first 3 seconds"
    )
    hook_strategy: str = Field(
        default="Pattern Interrupt",
        description="The psychological hook strategy employed (e.g., 'Curiosity Gap', 'Negative Premise', 'Counter-Intuitive Truth', 'Extreme Reaction', 'Pattern Interrupt') to seize attention in the first 3 seconds.",
    )
    peak_moment: str = Field(
        default="Core Climax Payoff",
        description="The highest-intensity climax, insight, punchline, or emotional turning point of the clip (explicitly cite timestamp/range if anchored to a Crowd-Sourced Virality Peak).",
    )
    virality_score: int = Field(
        description="Virality rating score from 1 to 100 based on emotional hook, pacing density, and retention payoff",
        ge=1,
        le=100,
    )
    reasoning: str = Field(
        description="Detailed explanation justifying why this sequence has high retention, how it delivers on the hook without dead air, and why the duration was cut at this exact moment",
    )
    segments: list[ClipSegment] = Field(
        default_factory=list,
        description="1 to 4 ordered sub-segments stitched into a continuous high-retention narrative arc",
    )
    start_time: float = Field(
        default=0.0,
        description="Earliest start timestamp across all segments in seconds"
    )
    end_time: float = Field(
        default=0.0,
        description="Latest end timestamp across all segments in seconds"
    )
    duration: float = Field(
        default=50.0,
        description="Total stitched duration in seconds (strictly between 45.0 and 60.0 seconds)",
        ge=45.0,
        le=60.0,
    )
    social_metadata: Optional[SocialMetadata] = Field(
        default=None,
        description="Platform-tailored social copy for YouTube Shorts, Instagram Reels, and TikTok",
    )

    @model_validator(mode="before")
    @classmethod
    def clamp_pre_validation(cls, data: Any) -> Any:
        """Pre-validation hook to ensure numeric fields conform to schema constraints."""
        if isinstance(data, dict):
            if "duration" in data and data["duration"] is not None:
                try:
                    d = float(data["duration"])
                    if d < 45.0:
                        data["duration"] = 45.0
                    elif d > 60.0:
                        data["duration"] = 60.0
                except (ValueError, TypeError):
                    pass
            if "virality_score" in data and data["virality_score"] is not None:
                try:
                    v = int(round(float(data["virality_score"])))
                    data["virality_score"] = max(1, min(100, v))
                except (ValueError, TypeError):
                    pass
        return data

    @model_validator(mode="after")
    def validate_duration_and_segments(self) -> "ViralClip":
        """Synchronize sub-segments, start/end bounds, enforce duration bounds and social copy."""
        # Auto-populate segments if only flat start_time/end_time was provided
        if not self.segments:
            s_start = round(float(self.start_time), 2)
            s_end = round(float(self.end_time), 2)
            if s_end <= s_start:
                s_end = round(s_start + 50.0, 2)
            self.segments = [
                ClipSegment(
                    start_time=s_start,
                    end_time=s_end,
                    segment_role="core_insight",
                )
            ]

        # Calculate stitched duration as sum of individual segment durations
        calculated_duration = round(
            sum(max(0.1, s.end_time - s.start_time) for s in self.segments),
            2,
        )

        # Enforce duration bounds (strictly between 45.0 and 60.0 seconds)
        if calculated_duration < 45.0:
            diff = 45.0 - calculated_duration
            self.segments[-1].end_time = round(self.segments[-1].end_time + diff, 2)
            calculated_duration = 45.0
        elif calculated_duration > 60.0:
            diff = calculated_duration - 60.0
            last_seg = self.segments[-1]
            last_seg_dur = last_seg.end_time - last_seg.start_time
            if last_seg_dur > diff + 3.0:
                last_seg.end_time = round(last_seg.end_time - diff, 2)
            calculated_duration = 60.0

        self.duration = calculated_duration
        self.start_time = min(s.start_time for s in self.segments)
        self.end_time = max(s.end_time for s in self.segments)

        # Auto-populate social metadata if not provided
        if self.social_metadata is None:
            clean_title = self.title if "#Shorts" in self.title else f"{self.title} #Shorts"
            self.social_metadata = SocialMetadata(
                youtube_title=clean_title[:95],
                youtube_description=(
                    f"{self.hook_text}\n\n"
                    f"{self.reasoning}\n\n"
                    "#Shorts #Viral #Trending #LifeLessons #Wisdom #PersonalGrowth #Inspiration"
                ),
                youtube_tags=["viral", "shorts", "trending", "insights", "storytelling", "wisdom", "advice"],
                instagram_caption=(
                    f"{self.hook_text} 🔥\n\n"
                    f"{self.reasoning}\n\n"
                    "What's your take on this? Let us know below! 👇\n\n"
                    "#Reels #ViralVideos #ReelsInstagram #Trending #Insights #Shorts #Motivation #Wisdom"
                ),
                tiktok_caption=f"{self.hook_text[:75]} #fyp #viral #trending #story #wisdom",
                hashtags=["#Shorts", "#Viral", "#Trending", "#Wisdom", "#Motivation"],
                featured_people=[],
                organization_or_channel="",
            )

        # Ensure hashtags and people tags are fully populated and synchronized
        if self.social_metadata:
            extracted_tags = set(self.social_metadata.hashtags or [])
            # Pull hashtags from descriptions and captions
            for text_source in [
                self.social_metadata.youtube_description,
                self.social_metadata.instagram_caption,
                self.social_metadata.tiktok_caption,
            ]:
                if text_source:
                    for word in text_source.split():
                        if word.startswith("#") and len(word) > 2:
                            clean_word = word.strip(".,!?;:\"'()[]{}")
                            if clean_word.startswith("#") and len(clean_word) > 2:
                                extracted_tags.add(clean_word)

            # Ensure featured people hashtags are included in proper PascalCase
            for person in (self.social_metadata.featured_people or []):
                if person and person.strip():
                    p_tag = f"#{''.join(w.capitalize() for w in person.strip().split())}"
                    extracted_tags.add(p_tag)

            # Ensure channel/organization hashtag is included in proper PascalCase
            if self.social_metadata.organization_or_channel and self.social_metadata.organization_or_channel.strip():
                org_tag = f"#{''.join(w.capitalize() for w in self.social_metadata.organization_or_channel.strip().split())}"
                extracted_tags.add(org_tag)

            if extracted_tags:
                self.social_metadata.hashtags = sorted(list(extracted_tags))

        return self


class ClipSelectionResponse(BaseModel):
    """Wrapper response schema containing selected viral clips."""

    clips: list[ViralClip] = Field(
        description="List of selected viral clips meeting all criteria"
    )


def get_genai_client(api_key: Optional[str] = None) -> genai.Client:
    """Initialize and return the official Google GenAI Client.

    Raises:
        ValueError: If GEMINI_API_KEY is not configured.
    """
    key = api_key or os.getenv("GEMINI_API_KEY")
    if not key or key.strip() in ("", "your_key_here", "your_gemini_api_key_here"):
        raise ValueError(
            "GEMINI_API_KEY is not set or contains placeholder text.\n"
            "Please add your Gemini API key to `backend/.env`:\n"
            "GEMINI_API_KEY=AIzaSy..."
        )
    return genai.Client(api_key=key.strip())


def find_viral_clips(
    transcript_text: str,
    num_clips: int = 3,
    model: str = "gemini-3.5-flash-lite",
    api_key: Optional[str] = None,
    heatmap_peaks: Optional[list[dict[str, Any]]] = None,
    custom_prompt: Optional[str] = None,
    video_metadata: Optional[dict[str, Any]] = None,
    time_range_start: Optional[float] = None,
    time_range_end: Optional[float] = None,
) -> ClipSelectionResponse:
    """Analyze a timestamped transcript and return viral clip candidates using the Waterfall Strategy.

    Args:
        transcript_text: Formatted timestamped transcript block.
        num_clips: Number of top viral clips to extract (default: 3).
        model: Gemini model identifier (default: 'gemini-3.5-flash-lite').
        api_key: Optional explicit Gemini API key override.
        heatmap_peaks: Optional list of crowd-sourced viewer replay retention peaks from yt-dlp.
        custom_prompt: Optional user clipping bounty requirements, required creator tags (@username), hashtags, or scene focus.
        video_metadata: Optional dict containing channel name, video title, owner organization, and original tags.
        time_range_start: Optional start timestamp in seconds if custom range clipping is enabled.
        time_range_end: Optional end timestamp in seconds if custom range clipping is enabled.

    Returns:
        ClipSelectionResponse object containing the list of ViralClip models.
    """
    if not transcript_text or not transcript_text.strip():
        raise ValueError("Transcript text cannot be empty")

    client = get_genai_client(api_key)

    custom_instruction_str = ""
    if custom_prompt and custom_prompt.strip():
        custom_instruction_str = (
            "\n\n=== USER & CLIPPING BOUNTY / REWARD PLATFORM REQUIREMENTS ===\n"
            "The user has provided specific clipping bounty requirements, mandatory tags/mentions, or topic focus:\n"
            f'"{custom_prompt.strip()}"\n\n'
            "CRITICAL MANDATE:\n"
            "1. Clip Selection: Actively search for and prioritize segments, scenes, and narrative arcs that directly address or satisfy these requirements.\n"
            "2. Required Tags & Mentions: You MUST include any requested creator handles (e.g. @creator), campaign hashtags (#bounty, #brand), or CTA phrases directly in each clip's:\n"
            "   - 'hook_text' (if applicable)\n"
            "   - 'social_metadata.youtube_description' (include the mandatory tags/mentions)\n"
            "   - 'social_metadata.instagram_caption' (include the mandatory tags/mentions)\n"
            "   - 'social_metadata.tiktok_caption' (include the mandatory tags/mentions)\n"
            "   - 'social_metadata.youtube_tags' (add keywords requested)\n"
        )

    system_instruction = (
        "You are an elite short-form video editor and viral content strategist (specializing in OpusClip, Hormozi, and MrBeast retention editing).\n"
        "Your task is to analyze the provided YouTube transcript with timestamps and identify "
        f"the top {num_clips} most engaging, self-contained segments that would perform exceptionally well as "
        "YouTube Shorts, Instagram Reels, and TikTok clips.\n\n"
        f"{custom_instruction_str}"
        "=== HASHTAG & VIRAL SOCIAL METADATA MASTER RULES ===\n"
        "You MUST generate rich, proper, high-CTR, niche-targeted hashtags for every clip across YouTube, Instagram, and TikTok:\n"
        "1. FEATURED PEOPLE IN THIS CLIP: Identify the specific individual(s), speaker(s), or public figures who appear, speak, or are discussed in THIS PARTICULAR CLIP (e.g., #SteveJobs, #ElonMusk, #JoeRogan, #AndrewHuberman, #SamAltman, #JensenHuang, etc.). Never omit the person's hashtag if someone recognizable or named is speaking or discussed.\n"
        "2. CHANNEL / ORGANIZATION / VIDEO OWNER: Include the hashtag for the channel, organization, production company, host, or brand that owns the video (e.g., #Stanford, #StanfordCommencement, #LexFridman, #LexFridmanPodcast, #YCombinator, #TEDx, #HubermanLab, #Apple, #OpenAI, etc.).\n"
        "3. NICHE TOPIC & CONTENT HASHTAGS: High-affinity tags matching the exact topic, advice, or theme of the clip (e.g., #ConnectingTheDots, #StayHungryStayFoolish, #LifeAdvice, #CollegeDropout, #Calligraphy, #TechHistory, #Motivation, #PersonalGrowth).\n"
        "4. FORMAT & DISCOVERY HASHTAGS: Universal discovery tags (#Shorts, #Viral, #Reels, #TikTok, #FYP, #Trending).\n"
        "5. STRICT FORMATTING: PascalCase with '#' prefix in captions and in 'hashtags' list (e.g., #SteveJobs, not #stevejobs). In 'youtube_tags', provide 10-15 keywords WITHOUT '#' symbol.\n\n"
        "=== THE WATERFALL STRATEGY FOR CLIP SELECTION ===\n"
        "1. PRIORITY 1 (Crowd-Sourced Virality Peaks):\n"
        "   - If 'Crowd-Sourced Virality Peaks' (YouTube replay heatmap data) are provided below, you MUST prioritize "
        "building your clip narrative around those exact moments.\n"
        "   - The heatmap represents real audience behavior where thousands of viewers replayed, shared, or looped.\n"
        "   - Structure the clip so that the peak timestamp acts as the emotional climax, profound insight, or punchline payoff "
        "(e.g., segment_role='climax_payoff' or 'core_insight'), or as an explosive cold-open hook teaser (segment_role='cold_open_hook').\n"
        "   - In the 'peak_moment' field, explicitly cite the exact timestamp range you anchored to and explain the climax.\n"
        "   - BUILDING A 45-60s NARRATIVE ARC AROUND PEAKS: A heatmap peak itself is typically 15-30 seconds long. Because every clip "
        "MUST be strictly between 45.0 and 60.0 seconds, you MUST build the complete narrative arc around the peak: incorporate the essential "
        "setup leading into it and/or the takeaway aftermath following it (or multi-segment stitch). Do NOT return isolated 20-30 second fragments.\n\n"
        "2. PRIORITY 2 (Chain-of-Thought Virality Scoring Fallback):\n"
        "   - If NO heatmap peaks are available (or for clips beyond available peaks), you MUST fall back to 'Chain-of-Thought Virality Scoring'.\n"
        "   - Systematically scan the transcript and prioritize moments of:\n"
        "     * High Controversy or Counter-Intuitive Truths (provocative claims that challenge conventional wisdom)\n"
        "     * Extreme Humor or Unfiltered Emotional Reactions\n"
        "     * Profound 'Aha!' Epiphanies or High-Utility Actionable Wisdom\n"
        "     * High-Stakes Narrative (a compelling setup, conflict/crisis, and breakthrough resolution)\n"
        "   - You MUST formulate your 'hook_strategy', articulate the 'peak_moment', rate the 'virality_score' (1-100), and explain "
        "your 'reasoning' to justify your selection and pacing BEFORE defining segment timestamps.\n\n"
        "=== PODCAST & INTERVIEW CLIPPING BLUEPRINT ===\n"
        "- CONVERSATIONAL TENSION & PUNCHLINES: For podcasts, interviews, or co-hosted discussions, prioritize moments of intellectual friction, controversial admissions, counter-intuitive advice, or emotional disclosures.\n"
        "- ZERO BANTER / IN-MEDIA-RES: Cut out pleasantries, greeting banter, and podcast intro chatter. Start directly 'in-media-res' on the hook statement, high-tension question, or shocking revelation in the first 2 seconds.\n"
        "- PROVOCATIVE HEADLINE TITLES: The title will be rendered on the video's top hook headline card. Make it curiosity-inducing, bold, and punchy (e.g., 'The Harsh Reality of [Topic] #Shorts', 'Why [Person] Really Quit #Shorts').\n\n"
        "=== TARGET DURATION & STRICT PACING RULES ===\n"
        "- TARGET LENGTH: Each clip's total stitched duration (sum of segment durations) MUST be strictly between 45.0 and 60.0 seconds.\n"
        "- STRICT PACING RULE: \"Do not pad clips with dead air to hit the 60-second mark. Every single second must contain value, curiosity, or conflict. "
        "If a thought naturally concludes at 52 seconds, cut it there.\"\n\n"
        "=== NON-LINEAR MULTI-SEGMENT EDITING RULES ===\n"
        "- Each clip can consist of 1 to 4 sub-segments stitched together seamlessly.\n"
        "- COLD-OPEN HOOK TEASERS: If an explosive punchline, emotional reaction, or climax happens later in the speech, "
        "place a punchy 3-5 second teaser as segment 1 with segment_role='cold_open_hook', followed by segment_role='story_setup', "
        "'core_insight', and 'climax_payoff'.\n"
        "- TANGENT REMOVAL: If the speaker goes on a rambling 5-20 second tangent in the middle, cut it out by specifying 2-3 tight sub-segments "
        "that connect directly into a continuous, high-energy narrative.\n"
        "- SINGLE CONTINUOUS CLIPS: If a continuous thought is already tight, coherent, and compelling without dead weight, use 1 segment.\n\n"
        "=== STRICT CRITERIA FOR EACH CLIP ===\n"
        "1. DURATION: Total stitched duration MUST be strictly between 45.0 and 60.0 seconds.\n"
        "2. HOOK: Must start with a powerful, attention-grabbing hook in the first 3 seconds.\n"
        "3. COMPLETION: Must end on a complete thought or impactful sentence (never cut mid-sentence).\n"
        "4. TIMESTAMPS: start_time and end_time for each segment MUST be exact float seconds matching the timestamps provided in the transcript.\n"
        "5. TITLE: High-CTR, punchy title ending with #Shorts.\n"
        "6. VIRALITY SCORE: Rate potential virality from 1 to 100 based on narrative momentum, emotional hook, and clarity.\n"
        "7. HOOK STRATEGY & PEAK MOMENT: Explicitly detail the psychological hook mechanism and peak moment."
    )

    # Format Source Video & Channel / Owner Context if available
    video_meta_block = ""
    if video_metadata and isinstance(video_metadata, dict):
        ch = video_metadata.get("channel") or video_metadata.get("uploader") or ""
        vt = video_metadata.get("title", "")
        otags = video_metadata.get("tags") or []
        cat = video_metadata.get("categories") or []
        video_meta_block = (
            "=== SOURCE VIDEO & CHANNEL / OWNER CONTEXT ===\n"
            f"Original Video Title: {vt}\n"
            f"Channel / Video Owner / Organization: {ch}\n"
            f"Original Channel Tags: {', '.join(otags[:15]) if otags else 'N/A'}\n"
            f"Category: {', '.join(cat) if cat else 'N/A'}\n"
            "MANDATE: Ensure every clip's social metadata includes hashtags and tags for this channel/organization, as well as the specific people speaking or featured in each clip.\n\n"
        )

    # Format User & Clipping Bounty Requirements if provided
    custom_prompt_block = ""
    if custom_prompt and custom_prompt.strip():
        custom_prompt_block = (
            "=== USER & CLIPPING BOUNTY REQUIREMENTS ===\n"
            f'"{custom_prompt.strip()}"\n'
            "Remember: Select segments matching these guidelines and weave all required @tags, mentions, and #hashtags into each clip\'s social copy.\n\n"
        )

    # Format Crowd-Sourced Virality Peaks if available
    peaks_block = ""
    if heatmap_peaks:
        peak_items = []
        for idx, p in enumerate(heatmap_peaks, 1):
            s = float(p.get("start_time", 0.0))
            e = float(p.get("end_time", 0.0))
            mid = float(p.get("peak_time", (s + e) / 2.0))
            intensity = float(p.get("intensity", 1.0))
            pct = int(round(intensity * 100)) if intensity <= 1.0 else int(round(intensity))
            m_s, s_s = int(s // 60), int(s % 60)
            m_e, s_e = int(e // 60), int(e % 60)
            peak_items.append(
                f"  - Peak #{idx}: {m_s:02d}:{s_s:02d} - {m_e:02d}:{s_e:02d} "
                f"({s:.1f}s - {e:.1f}s, Center: ~{mid:.1f}s, Audience Replay Intensity: {pct}%)"
            )
        peaks_block = (
            "=== CROWD-SOURCED VIRALITY PEAKS (Audience Replay Heatmap) ===\n"
            "The following timestamp ranges represent the highest viewer replay / retention peaks recorded for this video:\n"
            + "\n".join(peak_items) + "\n\n"
            "WATERFALL MANDATE: You MUST prioritize building the clip narrative around these exact peak moments.\n\n"
        )
    else:
        peaks_block = (
            "=== CROWD-SOURCED VIRALITY PEAKS ===\n"
            "No audience retention heatmap is available for this video.\n"
            "WATERFALL MANDATE: Fall back to Chain-of-Thought Virality Scoring. "
            "Prioritize moments of peak controversy, extreme humor, high-stakes storytelling, or profound 'aha' epiphanies.\n\n"
        )

    # Format Custom Timestamp Range Constraint if provided
    time_range_block = ""
    if time_range_start is not None and time_range_end is not None:
        from backend.pipeline.transcript import format_timestamp
        window_sec = max(1.0, time_range_end - time_range_start)
        s_fmt = format_timestamp(time_range_start)
        e_fmt = format_timestamp(time_range_end)

        if num_clips == 1 and window_sec <= 90.0:
            time_range_block = (
                "=== MANDATORY CUSTOM TIME RANGE CONSTRAINT (EXACT CLIP WINDOW) ===\n"
                f"The user has specified an EXACT video time window to clip: {s_fmt} to {e_fmt} ({time_range_start:.2f}s to {time_range_end:.2f}s, duration: {window_sec:.1f}s).\n"
                "CRITICAL MANDATE:\n"
                f"1. You MUST generate exactly 1 clip that covers this exact moment from {time_range_start:.2f} to {time_range_end:.2f}.\n"
                f"2. Set start_time={time_range_start:.2f} and end_time={time_range_end:.2f} (with 1 segment: start_time={time_range_start:.2f}, end_time={time_range_end:.2f}).\n"
                "3. Analyze the spoken dialogue in this exact window to write the most engaging YouTube title, hook text, virality reasoning, and rich social metadata.\n\n"
            )
        else:
            time_range_block = (
                "=== MANDATORY CUSTOM TIME RANGE CONSTRAINT ===\n"
                f"The user has constrained clip extraction to the video window between {s_fmt} and {e_fmt} ({time_range_start:.2f}s to {time_range_end:.2f}s).\n"
                "CRITICAL MANDATE:\n"
                f"1. ALL selected clips and every sub-segment MUST start >= {time_range_start:.2f}s and end <= {time_range_end:.2f}s.\n"
                "2. Under NO circumstance should any clip or segment fall outside this time window.\n\n"
            )

    user_prompt = (
        f"{video_meta_block}"
        f"{custom_prompt_block}"
        f"{time_range_block}"
        f"{peaks_block}"
        f"Analyze this transcript and extract the top {num_clips} viral clips between 45.0 and 60.0 seconds long:\n"
        "Strict Pacing Rule: Do not pad clips with dead air to hit the 60-second mark. Every single second must contain value, curiosity, or conflict. "
        "If a thought naturally concludes at 52 seconds, cut it there.\n\n"
        "MANDATORY DURATION CONSTRAINT: Every clip's total stitched duration MUST be strictly between 45.0 and 60.0 seconds. "
        "Never output clips shorter than 45 seconds or longer than 60 seconds.\n\n"
        "--- TRANSCRIPT START ---\n"
        f"{transcript_text}\n"
        "--- TRANSCRIPT END ---\n\n"
        f"Return exactly {num_clips} high-performing clips conforming to the ClipSelectionResponse schema."
    )

    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        response_mime_type="application/json",
        response_schema=ClipSelectionResponse,
        temperature=0.2,
    )

    default_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    active_model = model or default_model

    # Model fallback chain prioritizing verified active models
    candidate_models = [active_model]
    for fallback in [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3-flash-preview",
        "gemini-3.8-flash",
        "gemini-3.5-flash",
    ]:
        if fallback not in candidate_models:
            candidate_models.append(fallback)

    last_error = None
    for target_model in candidate_models:
        for attempt in range(1, 4):
            try:
                logger.info(f"Calling Gemini model: {target_model} (attempt {attempt})")
                response = client.models.generate_content(
                    model=target_model,
                    contents=user_prompt,
                    config=config,
                )
                raw_text = response.text
                if not raw_text:
                    raise ValueError("Received empty response from Gemini API")

                parsed = ClipSelectionResponse.model_validate_json(raw_text)

                if time_range_start is not None and time_range_end is not None:
                    window_sec = max(1.0, time_range_end - time_range_start)
                    for c in parsed.clips:
                        if num_clips == 1 and window_sec <= 90.0:
                            c.start_time = round(time_range_start, 2)
                            c.end_time = round(time_range_end, 2)
                            c.duration = round(window_sec, 2)
                            if not c.segments:
                                c.segments = [ClipSegment(start_time=time_range_start, end_time=time_range_end, segment_role="core_insight")]
                            else:
                                c.segments[0].start_time = round(time_range_start, 2)
                                c.segments[-1].end_time = round(time_range_end, 2)
                        else:
                            c.start_time = max(time_range_start, c.start_time)
                            c.end_time = min(time_range_end, c.end_time)
                            if c.end_time <= c.start_time:
                                c.end_time = min(time_range_end, round(c.start_time + 30.0, 2))
                            c.duration = round(c.end_time - c.start_time, 2)
                            for seg in c.segments:
                                seg.start_time = max(time_range_start, seg.start_time)
                                seg.end_time = min(time_range_end, seg.end_time)
                                if seg.end_time <= seg.start_time:
                                    seg.end_time = round(seg.start_time + 5.0, 2)

                return parsed

            except Exception as e:
                err_msg = str(e)
                last_error = e

                # If 404 (model deprecated / unavailable), break immediately to next model
                if "404" in err_msg or "not available" in err_msg.lower():
                    logger.warning(f"Model {target_model} is unavailable (404/deprecated). Switching to next candidate...")
                    break

                # If 503 or 429 (temporary demand/rate limit), back off and retry
                if ("503" in err_msg or "429" in err_msg or "high demand" in err_msg.lower()) and attempt < 3:
                    wait_sec = attempt * 2
                    logger.warning(
                        f"Model {target_model} encountered temporary load ({err_msg}). Retrying in {wait_sec}s..."
                    )
                    time.sleep(wait_sec)
                    continue

                # If still failing after retries, try next candidate model
                logger.warning(f"Model {target_model} attempt {attempt} failed: {err_msg}")
                break

    # Graceful fallback for single-clip custom time range if all LLM models encounter temporary API issues
    if time_range_start is not None and time_range_end is not None and num_clips == 1:
        from backend.pipeline.transcript import format_timestamp
        start_fmt = format_timestamp(time_range_start)
        end_fmt = format_timestamp(time_range_end)
        logger.warning(
            f"Gemini encountered error for custom range [{start_fmt} - {end_fmt}]: {last_error}. "
            "Using synthesized custom clip slice candidate."
        )
        ch_name = (video_metadata or {}).get("channel", "Featured")
        fallback_clip = ViralClip(
            title=f"Highlight ({start_fmt} - {end_fmt}) #Shorts",
            hook_text=f"Watch this highlight from {ch_name}...",
            hook_strategy="Custom Clip Selection",
            peak_moment=f"Clip window {start_fmt} to {end_fmt}",
            virality_score=90,
            reasoning=f"User-selected custom clip window between {start_fmt} and {end_fmt}.",
            segments=[ClipSegment(start_time=time_range_start, end_time=time_range_end, segment_role="core_insight")],
            start_time=time_range_start,
            end_time=time_range_end,
            duration=round(time_range_end - time_range_start, 2),
            social_metadata=SocialMetadata(
                youtube_title=f"Highlight ({start_fmt} - {end_fmt}) #Shorts",
                youtube_description=f"Highlight from {ch_name} ({start_fmt} - {end_fmt})\n\n#Shorts #Viral #Highlight",
                youtube_tags=["Shorts", "Viral", "Highlight", ch_name],
                instagram_caption=f"Check out this moment ({start_fmt} - {end_fmt}) 👇\n\n#reels #viral",
                tiktok_caption=f"Highlight moment #fyp #viral ({start_fmt} - {end_fmt})",
                hashtags=["#Shorts", "#Viral", "#Highlight"],
                organization_or_channel=ch_name,
            ),
        )
        return ClipSelectionResponse(clips=[fallback_clip])

    raise RuntimeError(f"All candidate Gemini models failed. Last error: {last_error}")


def generate_social_metadata_for_clip(
    clip_dict: dict[str, Any],
    custom_prompt: Optional[str] = None,
    video_metadata: Optional[dict[str, Any]] = None,
    model: str = "gemini-3.5-flash-lite",
    api_key: Optional[str] = None,
) -> dict[str, Any]:
    """Generate high-performing multi-platform copy for a clip using Gemini with safe fallback.

    Args:
        clip_dict: Dictionary with title, hook_text, reasoning, etc.
        custom_prompt: Optional user styling or angle directions.
        video_metadata: Optional dict containing channel name, video title, owner organization, and original tags.
        model: Gemini model identifier.
        api_key: Optional Gemini API key override.

    Returns:
        dict conforming to SocialMetadata schema.
    """
    title = clip_dict.get("title", "Viral Short")
    hook = clip_dict.get("hook_text", "")
    reasoning = clip_dict.get("reasoning", "")

    # Extract channel, org, and tags from video_metadata if available for smart fallback
    channel_name = ""
    original_tags: list[str] = []
    if video_metadata and isinstance(video_metadata, dict):
        channel_name = str(video_metadata.get("channel") or video_metadata.get("uploader") or "").strip()
        original_tags = [str(t) for t in (video_metadata.get("tags") or []) if isinstance(t, str)]

    fallback_channel_tag = f"#{channel_name.replace(' ', '')}" if channel_name else ""
    fallback_hashtags = [
        t for t in [
            fallback_channel_tag,
            "#Shorts",
            "#Viral",
            "#Trending",
            "#Wisdom",
            "#PersonalGrowth",
            "#Motivation",
            "#LifeAdvice",
        ] if t
    ]

    fallback_yt_tags = list(
        dict.fromkeys(
            [t.lower() for t in original_tags[:5]]
            + ([channel_name.lower()] if channel_name else [])
            + ["viral", "shorts", "trending", "insights", "wisdom", "advice"]
        )
    )

    fallback = SocialMetadata(
        youtube_title=f"{title} #Shorts"[:95],
        youtube_description=(
            f"{hook}\n\n"
            f"{reasoning}\n\n"
            f"{' '.join(fallback_hashtags)}"
        ),
        youtube_tags=fallback_yt_tags,
        instagram_caption=(
            f"{hook} 🔥\n\n"
            f"{reasoning}\n\n"
            "Drop your thoughts below! 👇\n\n"
            f"{' '.join(fallback_hashtags)} #Reels"
        ),
        tiktok_caption=f"{hook[:70]} {fallback_channel_tag} #fyp #viral #trending #story".strip(),
        hashtags=fallback_hashtags,
        featured_people=[],
        organization_or_channel=channel_name,
    )

    try:
        client = get_genai_client(api_key)
        system_instruction = (
            "You are a top social media copywriter for viral TikTok, Instagram Reels, and YouTube Shorts.\n"
            "Given the title, opening hook, and reasoning for a video clip, create highly engaging copy "
            "optimized for each platform algorithm according to the SocialMetadata schema.\n\n"
            "=== HASHTAG & VIRAL SOCIAL METADATA MASTER RULES ===\n"
            "1. FEATURED PEOPLE IN THIS CLIP: Identify specific individual(s) or speakers appearing in this clip (e.g. #SteveJobs, #ElonMusk, #SamAltman) and include their PascalCase hashtag.\n"
            "2. CHANNEL / ORGANIZATION / VIDEO OWNER: Include hashtags for the creator channel, host, or organization (e.g. #Stanford, #LexFridman, #YCombinator, #TEDx, #Apple).\n"
            "3. NICHE TOPIC & CONTENT HASHTAGS: High-affinity tags matching the exact topic or story in the clip.\n"
            "4. STRICT FORMATTING: PascalCase with '#' prefix in captions and in 'hashtags' list (e.g. #SteveJobs, not #stevejobs). In 'youtube_tags', provide 10-15 keywords WITHOUT '#' symbol.\n"
        )
        video_meta_block = ""
        if video_metadata and isinstance(video_metadata, dict):
            ch = video_metadata.get("channel") or video_metadata.get("uploader") or ""
            vt = video_metadata.get("title", "")
            otags = video_metadata.get("tags") or []
            video_meta_block = (
                f"Source Video: {vt}\n"
                f"Channel / Owner Organization: {ch}\n"
                f"Original Channel Tags: {', '.join(otags[:10]) if otags else 'N/A'}\n"
            )

        user_prompt = (
            f"{video_meta_block}"
            f"Title: {title}\n"
            f"Opening Hook: {hook}\n"
            f"Context / Core Insight: {reasoning}\n"
        )
        if custom_prompt:
            user_prompt += f"\nCustom Instruction: {custom_prompt}\n"
        user_prompt += "\nGenerate optimized social media copy conforming to the SocialMetadata schema."

        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=SocialMetadata,
            temperature=0.3,
        )

        candidate_models = [model]
        for fallback_m in [
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-3-flash-preview",
            "gemini-3.8-flash",
            "gemini-3.5-flash",
        ]:
            if fallback_m not in candidate_models:
                candidate_models.append(fallback_m)

        for target_model in candidate_models:
            try:
                response = client.models.generate_content(
                    model=target_model,
                    contents=user_prompt,
                    config=config,
                )
                if response.text:
                    parsed = SocialMetadata.model_validate_json(response.text)
                    return parsed.model_dump()
            except Exception as m_err:
                logger.warning(f"generate_social_metadata candidate model {target_model} failed: {m_err}")
                continue

    except Exception as e:
        logger.warning(f"Could not generate social copy with Gemini ({e}). Using algorithmic fallback.")

    return fallback.model_dump()

