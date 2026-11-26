"""FastAPI Application for AI Video Clipping System.

Provides RESTful endpoints for:
- Job creation and asynchronous execution
- Real-time job progress polling & status tracking
- Clip catalog retrieval & media streaming
- SQLite database initialization & Phase 3 data seeding
"""

import json
import logging
import os
import shutil
import sys
import time
import urllib.parse
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

# Ensure project root is in sys.path when running uvicorn directly from inside backend/
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# Force IPv4 socket resolution globally to prevent Linux IPv6 black-hole hanging
import socket
_orig_getaddrinfo = socket.getaddrinfo
def _ipv4_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    return _orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)
socket.getaddrinfo = _ipv4_getaddrinfo

# Ensure Google OAuth allows http://localhost in local development
os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1"

from fastapi import BackgroundTasks, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, HttpUrl

from backend.database import (
    DEFAULT_DB_PATH,
    cancel_job,
    clean_orphaned_jobs,
    clean_orphaned_posts,
    create_job,
    create_scheduled_post,
    delete_job,
    delete_scheduled_post,
    delete_social_account,
    get_all_jobs,
    get_clip,
    get_db_connection,
    get_existing_active_or_published_post,
    get_job,
    get_scheduled_post,
    get_scheduled_posts,
    get_social_account,
    get_social_accounts,
    init_db,
    seed_from_phase3_if_empty,
    update_clip,
    update_clip_metadata,
    upsert_social_account,
)
from backend.pipeline.llm_hooks import generate_social_metadata_for_clip
from backend.pipeline.publisher import (
    exchange_meta_oauth_code,
    exchange_tiktok_oauth_code,
    exchange_youtube_oauth_code,
    get_meta_oauth_url,
    get_tiktok_oauth_url,
    get_youtube_oauth_url,
    publish_post,
    start_scheduler_loop,
    stop_scheduler_loop,
)
from backend.pipeline.transcript import extract_video_id, parse_timestamp_to_seconds

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("VideoClippingAPI")

BACKEND_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BACKEND_DIR / "output"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize SQLite database, seed initial verified clips, and start scheduler."""
    logger.info("Initializing database...")
    init_db(DEFAULT_DB_PATH)
    orphaned_recovered = clean_orphaned_jobs(DEFAULT_DB_PATH)
    if orphaned_recovered:
        logger.info(f"Cleaned {len(orphaned_recovered)} orphaned jobs from previous session: {orphaned_recovered}")
    orphaned_posts = clean_orphaned_posts(DEFAULT_DB_PATH)
    if orphaned_posts:
        logger.info(f"Cleaned {len(orphaned_posts)} orphaned upload posts from previous session: {orphaned_posts}")
    seeded = seed_from_phase3_if_empty(DEFAULT_DB_PATH)
    if seeded:
        logger.info("Database successfully seeded with Phase 3 verified clips.")
    else:
        logger.info("Database already initialized or has active jobs.")

    logger.info("Starting background social upload scheduler loop...")
    start_scheduler_loop(DEFAULT_DB_PATH, interval_seconds=15)

    yield

    logger.info("Stopping background social upload scheduler...")
    stop_scheduler_loop()
    logger.info("Application shutdown.")


app = FastAPI(
    title="AI Video Clipping System API",
    description="Automated short-form viral video clipping, smart face reframing, and dynamic karaoke subtitles.",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS middleware for open development access
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static media mount for generated clips, previews, and subtitles
app.mount("/media", StaticFiles(directory=str(OUTPUT_DIR)), name="media")


# -----------------------------------------------------------------------------
# Request & Response Schemas
# -----------------------------------------------------------------------------
class CreateJobRequest(BaseModel):
    source_url: str = Field(
        ...,
        description="YouTube video URL (e.g., https://www.youtube.com/watch?v=UF8uR6Z6KLc)",
        examples=["https://www.youtube.com/watch?v=UF8uR6Z6KLc"],
    )
    num_clips: int = Field(
        default=3,
        ge=1,
        le=20,
        description="Number of viral clips to identify and process (1-20)",
    )
    add_subtitles: bool = Field(
        default=True,
        description="Whether to generate and burn dynamic karaoke subtitles onto clips",
    )
    remove_silence: bool = Field(
        default=True,
        description="Whether to remove dead-air pauses and awkward silences with jump cuts",
    )
    reframe_mode: str = Field(
        default="blur_fill",
        description="Vertical reframing layout mode: 'blur_fill', 'full_crop', 'podcast_headline' (Diary of a CEO cinematic frame with headline card for camera-switching & single speakers), or 'podcast_split' (stacked 2-speaker host/guest for wide desk shots)",
    )
    custom_prompt: str | None = Field(
        default=None,
        description="Optional clipping bounty requirements, required creator tags (@username), hashtags, or specific scene instructions.",
    )
    time_range_enabled: bool = Field(
        default=False,
        description="Whether custom time range clipping is enabled",
    )
    time_range_start: str | float | None = Field(
        default=None,
        description="Custom clipping window start timestamp (e.g., '02:30', '150s', '01:15:30')",
    )
    time_range_end: str | float | None = Field(
        default=None,
        description="Custom clipping window end timestamp (e.g., '03:45', '225s', '01:17:15')",
    )


# -----------------------------------------------------------------------------
# Endpoints
# -----------------------------------------------------------------------------
@app.get("/", tags=["General"])
def root() -> dict[str, str]:
    """Root welcome endpoint with pointers to docs and health status."""
    return {
        "app": "AI Video Clipping System API",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/api/health",
        "jobs": "/api/jobs",
    }


@app.get("/api/health", tags=["System"])
def health_check() -> dict[str, Any]:
    """Health check endpoint reporting API, database, and system status."""
    try:
        with get_db_connection(DEFAULT_DB_PATH) as conn:
            job_count = conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]
            clip_count = conn.execute("SELECT COUNT(*) FROM clips").fetchone()[0]
        db_status = "connected"
    except Exception as e:
        logger.error(f"Database health check failed: {e}")
        db_status = f"unhealthy: {e}"
        job_count = -1
        clip_count = -1

    return {
        "status": "ok" if db_status == "connected" else "degraded",
        "app": "AI Video Clipping API",
        "version": "1.0.0",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database": db_status,
        "total_jobs": job_count,
        "total_clips": clip_count,
    }


@app.post("/api/jobs", status_code=status.HTTP_201_CREATED, tags=["Jobs"])
def create_clipping_job(
    request: CreateJobRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Create a new video clipping job and dispatch background processing."""
    # Validate YouTube URL by checking video ID extraction
    try:
        video_id = extract_video_id(request.source_url)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid YouTube URL: {e}",
        )

    # Validate and parse custom time range if enabled or supplied
    parsed_start = None
    parsed_end = None
    if request.time_range_enabled or (request.time_range_start is not None and request.time_range_end is not None):
        parsed_start = parse_timestamp_to_seconds(request.time_range_start)
        parsed_end = parse_timestamp_to_seconds(request.time_range_end)

        if parsed_start is None or parsed_end is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid timestamp format. Please provide valid timestamps like '02:30', '150s', or '01:15:00'.",
            )
        if parsed_end <= parsed_start:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"End timestamp ({parsed_end:.1f}s) must be greater than start timestamp ({parsed_start:.1f}s).",
            )
        if (parsed_end - parsed_start) < 5.0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected time range window must be at least 5 seconds long.",
            )

    # Insert job into SQLite
    job = create_job(
        source_url=request.source_url,
        video_id=video_id,
        num_clips=request.num_clips,
        add_subtitles=request.add_subtitles,
        remove_silence=request.remove_silence,
        reframe_mode=request.reframe_mode,
        custom_prompt=request.custom_prompt,
        time_range_start=parsed_start,
        time_range_end=parsed_end,
        db_path=DEFAULT_DB_PATH,
    )

    # Dispatch asynchronous pipeline orchestrator
    from backend.orchestrator import run_clipping_job

    background_tasks.add_task(
        run_clipping_job,
        job_id=job["id"],
        source_url=request.source_url,
        num_clips=request.num_clips,
        add_subtitles=request.add_subtitles,
        remove_silence=request.remove_silence,
        reframe_mode=request.reframe_mode,
        custom_prompt=request.custom_prompt,
        time_range_start=parsed_start,
        time_range_end=parsed_end,
        db_path=DEFAULT_DB_PATH,
    )

    range_log = f" [Time Range: {parsed_start}s - {parsed_end}s]" if parsed_start is not None else ""
    logger.info(f"Dispatched background clipping job {job['id']} for {request.source_url}{range_log}")
    return job


@app.get("/api/jobs", tags=["Jobs"])
def list_jobs(include_clips: bool = True) -> list[dict[str, Any]]:
    """Retrieve all jobs ordered by creation date descending."""
    return get_all_jobs(include_clips=include_clips, db_path=DEFAULT_DB_PATH)


@app.get("/api/jobs/{job_id}", tags=["Jobs"])
def get_job_by_id(job_id: str) -> dict[str, Any]:
    """Retrieve full status, progress, and generated clips for a specific job."""
    job = get_job(job_id, db_path=DEFAULT_DB_PATH)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job with id '{job_id}' not found.",
        )
    return job


@app.post("/api/jobs/{job_id}/stop", tags=["Jobs"])
@app.post("/api/jobs/{job_id}/cancel", tags=["Jobs"])
def stop_clipping_job(job_id: str) -> dict[str, Any]:
    """Stop/cancel an in-progress video clipping job, preserving already-generated clips."""
    job = get_job(job_id, db_path=DEFAULT_DB_PATH)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job with id '{job_id}' not found.",
        )

    if job["status"] in ("completed", "failed", "cancelled"):
        return {
            "status": job["status"],
            "job_id": job_id,
            "message": f"Job is already {job['status']}.",
            "job": job,
        }

    from backend.orchestrator import cancel_job_orchestrator

    cancel_job_orchestrator(job_id, db_path=DEFAULT_DB_PATH)
    updated_job = get_job(job_id, db_path=DEFAULT_DB_PATH)
    return {
        "status": "cancelled",
        "job_id": job_id,
        "message": "Clipping job was stopped successfully.",
        "job": updated_job,
    }


@app.delete("/api/jobs/{job_id}", tags=["Jobs"])
def delete_job_by_id(job_id: str) -> dict[str, Any]:
    """Delete a job and its associated clips from database and local storage."""
    job = get_job(job_id, db_path=DEFAULT_DB_PATH)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job with id '{job_id}' not found.",
        )

    deleted = delete_job(job_id, db_path=DEFAULT_DB_PATH)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete job '{job_id}'.",
        )

    # Clean up isolated job directory if present
    job_dir = OUTPUT_DIR / "jobs" / job_id
    if job_dir.exists() and job_dir.is_dir():
        try:
            shutil.rmtree(job_dir)
            logger.info(f"Removed job directory: {job_dir}")
        except Exception as e:
            logger.warning(f"Could not remove directory {job_dir}: {e}")

    return {
        "status": "deleted",
        "job_id": job_id,
        "message": f"Job '{job_id}' and all associated clips were deleted successfully.",
    }


# -----------------------------------------------------------------------------
# Phase 7 Social Publishing Schemas & Endpoints
# -----------------------------------------------------------------------------
class ConnectAccountRequest(BaseModel):
    platform: str = Field(..., description="Platform identifier: 'youtube', 'instagram', 'facebook', or 'tiktok'")
    account_name: str = Field(..., description="Display name / handle of the creator account")
    channel_id: str | None = Field(default=None, description="External platform channel or user ID")
    mode: str = Field(default="sandbox", description="'live_oauth' or 'sandbox'")
    credentials_json: dict[str, Any] | None = Field(default=None, description="Optional OAuth tokens")


class PublishClipRequest(BaseModel):
    clip_id: str = Field(..., description="ID of clip to publish")
    platform: str = Field(
        default="youtube_shorts",
        description="'youtube_shorts', 'instagram_reels', 'facebook_reels', or 'tiktok'",
    )
    platforms: list[str] | None = Field(
        default=None,
        description="Optional list of multiple platforms to publish to",
    )
    title: str = Field(..., description="Video title or primary hook header")
    caption: str | None = Field(default="", description="Description or caption with hashtags")
    tags: list[str] = Field(default_factory=list, description="Array of SEO tags")
    privacy_status: str = Field(default="public", description="'public', 'unlisted', or 'private'")
    scheduled_for: str | None = Field(default=None, description="Optional ISO-8601 target upload timestamp")
    force_republish: bool = Field(default=False, description="If True, re-publishes even if already published")


class BatchPublishRequest(BaseModel):
    clip_ids: list[str] = Field(..., min_length=1, description="List of clip IDs to publish")
    platforms: list[str] = Field(
        ...,
        min_length=1,
        description="List of target platforms, e.g. ['youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_reels']",
    )
    title: str | None = Field(default=None, description="Optional custom title override for all clips")
    caption: str | None = Field(default=None, description="Optional custom caption override for all clips")
    tags: list[str] = Field(default_factory=list, description="Array of SEO tags")
    privacy_status: str = Field(default="public", description="'public', 'unlisted', or 'private'")
    scheduled_for: str | None = Field(default=None, description="Optional ISO timestamp; if empty or now, queued for immediate sequential publishing")
    stagger_seconds: int = Field(default=0, description="Optional spacing in seconds between scheduled posts")
    skip_already_published: bool = Field(default=True, description="If True, skips platforms where clip is already published")
    force_republish: bool = Field(default=False, description="If True, forces publishing even if already live")


class GenerateMetadataRequest(BaseModel):
    custom_prompt: str | None = Field(default=None, description="Optional style or focus instructions for Gemini")


class OAuthCallbackRequest(BaseModel):
    code: str = Field(..., description="OAuth authorization code")
    redirect_uri: str = Field(default="http://localhost:3000", description="Redirect URI registered with OAuth client")
    state: str | None = Field(default=None, description="OAuth state parameter containing PKCE session key")
    code_verifier: str | None = Field(default=None, description="PKCE code verifier")


@app.get("/api/social/accounts", tags=["Social Media"])
def list_social_accounts(platform: str | None = None) -> list[dict[str, Any]]:
    """Retrieve all connected social accounts."""
    return get_social_accounts(platform=platform, db_path=DEFAULT_DB_PATH)


@app.post("/api/social/accounts/connect", status_code=status.HTTP_201_CREATED, tags=["Social Media"])
def connect_social_account(request: ConnectAccountRequest) -> dict[str, Any]:
    """Connect a new social account (either sandbox demo or live OAuth)."""
    clean_platform = request.platform.lower().replace(" ", "_")
    account = upsert_social_account(
        {
            "platform": clean_platform,
            "account_name": request.account_name,
            "channel_id": request.channel_id,
            "mode": request.mode,
            "credentials_json": request.credentials_json,
        },
        db_path=DEFAULT_DB_PATH,
    )
    return account


@app.get("/api/social/accounts/oauth-url", tags=["Social Media"])
def get_oauth_url(redirect_uri: str = "http://localhost:8000/api/social/oauth/youtube/callback") -> dict[str, Any]:
    """Get YouTube OAuth 2.0 authorization URL or sandbox fallback."""
    res = get_youtube_oauth_url(redirect_uri=redirect_uri)
    target = res.get("auth_url") or res.get("url")
    res["auth_url"] = target
    res["oauth_url"] = target
    res["url"] = target
    return res


@app.get("/api/social/oauth/youtube/callback", tags=["Social Media"])
def handle_youtube_oauth_redirect(
    code: str | None = None,
    error: str | None = None,
    state: str | None = None,
):
    """Handle Google OAuth 2.0 browser redirect callback on FastAPI.
    Exchanges authorization code for tokens, extracts user's real YouTube channel name,
    saves the channel in SQLite with mode='live_oauth' (superseding sandbox),
    and redirects user back to http://localhost:3000/?oauth=youtube_connected.
    """
    if error:
        logger.error(f"Google OAuth authorization error: {error}")
        return RedirectResponse(url=f"http://localhost:3000/?oauth=error&msg={error}")

    if not code:
        logger.error("OAuth callback received without authorization code.")
        return RedirectResponse(url="http://localhost:3000/?oauth=error&msg=missing_code")

    try:
        redirect_uri = "http://localhost:8000/api/social/oauth/youtube/callback"
        token_info = exchange_youtube_oauth_code(
            code=code,
            redirect_uri=redirect_uri,
            state=state,
        )

        # Remove or supersede any existing sandbox YouTube account
        with get_db_connection(DEFAULT_DB_PATH) as conn:
            conn.execute("DELETE FROM social_accounts WHERE platform = 'youtube' AND mode = 'sandbox'")

        # Upsert real Live YouTube Channel
        channel_id = token_info.get("channel_id") or f"UC_{uuid.uuid4().hex[:12]}"
        account_id = f"youtube-{channel_id}"
        account = upsert_social_account(
            {
                "id": account_id,
                "platform": "youtube",
                "account_name": token_info["account_name"],
                "channel_id": channel_id,
                "mode": "live_oauth",
                "credentials_json": token_info.get("credentials_json"),
            },
            db_path=DEFAULT_DB_PATH,
        )
        logger.info(f"Connected live YouTube channel: '{account['account_name']}' ({account['channel_id']})")
        return RedirectResponse(url="http://localhost:3000/?oauth=youtube_connected")
    except Exception as exc:
        logger.error(f"Failed to complete YouTube OAuth callback: {exc}")
        return RedirectResponse(url=f"http://localhost:3000/?oauth=error&msg={type(exc).__name__}")


@app.get("/api/social/accounts/meta-oauth-url", tags=["Social Media"])
def get_meta_oauth_url_endpoint(
    redirect_uri: str = "http://localhost:8000/api/social/oauth/meta/callback",
) -> dict[str, Any]:
    """Get Meta (Facebook Login for Instagram & Facebook Pages) OAuth 2.0 authorization URL."""
    res = get_meta_oauth_url(redirect_uri=redirect_uri)
    target = res.get("auth_url") or res.get("url")
    res["auth_url"] = target
    res["oauth_url"] = target
    res["url"] = target
    return res


@app.get("/api/social/oauth/meta/callback", tags=["Social Media"])
def handle_meta_oauth_redirect(
    code: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
    state: str | None = None,
):
    """Handle Meta OAuth 2.0 browser redirect callback on FastAPI.

    Exchanges authorization code for a long-lived user/page token, discovers linked
    Facebook Pages and Instagram Professional accounts, saves them in SQLite with
    mode='live_oauth', and redirects back to http://localhost:3000/social.
    """
    if error or error_description:
        err_text = error_description or error or "Meta authorization denied"
        logger.error(f"Meta OAuth authorization error: {err_text}")
        return RedirectResponse(
            url=f"http://localhost:3000/social?oauth=meta_error&msg={urllib.parse.quote(err_text[:220])}"
        )

    if not code:
        logger.error("Meta OAuth callback received without authorization code.")
        return RedirectResponse(url="http://localhost:3000/social?oauth=meta_error&msg=missing_code")

    try:
        redirect_uri = "http://localhost:8000/api/social/oauth/meta/callback"
        discovered_accounts = exchange_meta_oauth_code(
            code=code,
            redirect_uri=redirect_uri,
            state=state,
            db_path=DEFAULT_DB_PATH,
        )

        platforms_connected = {acct["platform"] for acct in discovered_accounts}
        with get_db_connection(DEFAULT_DB_PATH) as conn:
            for plat in platforms_connected:
                conn.execute("DELETE FROM social_accounts WHERE platform = ? AND mode = 'sandbox'", (plat,))

        saved_names: list[str] = []
        for acct_data in discovered_accounts:
            saved = upsert_social_account(acct_data, db_path=DEFAULT_DB_PATH)
            if saved:
                saved_names.append(f"{saved.get('platform')}: {saved.get('account_name')}")

        summary = ", ".join(saved_names)
        logger.info(f"Connected live Meta account(s): {summary}")
        return RedirectResponse(
            url=f"http://localhost:3000/social?oauth=meta_connected&connected={urllib.parse.quote(summary[:200])}"
        )
    except Exception as exc:
        logger.error(f"Failed to complete Meta OAuth callback: {exc}")
        return RedirectResponse(
            url=f"http://localhost:3000/social?oauth=meta_error&msg={urllib.parse.quote(str(exc)[:420])}"
        )


@app.get("/api/social/accounts/tiktok-oauth-url", tags=["Social Media"])
def get_tiktok_oauth_url_endpoint(
    redirect_uri: str | None = None,
) -> dict[str, Any]:
    """Get TikTok Login Kit v2 OAuth 2.0 authorization URL."""
    res = get_tiktok_oauth_url(redirect_uri=redirect_uri)
    target = res.get("auth_url") or res.get("url")
    res["auth_url"] = target
    res["oauth_url"] = target
    res["url"] = target
    return res


@app.get("/api/social/oauth/tiktok/callback", tags=["Social Media"])
def handle_tiktok_oauth_redirect(
    code: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
    state: str | None = None,
):
    """Handle TikTok Login Kit v2 browser redirect callback on FastAPI.

    Exchanges authorization code for user access/refresh tokens, saves creator profile
    in SQLite with mode='live_oauth', and redirects back to the frontend Social Queue.
    """
    frontend_base = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
    if error or error_description:
        err_text = error_description or error or "TikTok authorization denied"
        logger.error(f"TikTok OAuth authorization error: {err_text}")
        return RedirectResponse(
            url=f"{frontend_base}/social?oauth=tiktok_error&msg={urllib.parse.quote(err_text[:220])}"
        )

    if not code:
        logger.error("TikTok OAuth callback received without authorization code.")
        return RedirectResponse(url=f"{frontend_base}/social?oauth=tiktok_error&msg=missing_code")

    try:
        account_data = exchange_tiktok_oauth_code(
            code=code,
            state=state,
            db_path=DEFAULT_DB_PATH,
        )
        with get_db_connection(DEFAULT_DB_PATH) as conn:
            conn.execute("DELETE FROM social_accounts WHERE platform = 'tiktok' AND mode = 'sandbox'")

        saved = upsert_social_account(account_data, db_path=DEFAULT_DB_PATH)
        acct_name = (saved or account_data).get("account_name", "TikTok Creator")
        logger.info(f"Connected live TikTok creator: {acct_name}")
        return RedirectResponse(
            url=f"{frontend_base}/social?oauth=tiktok_connected&connected={urllib.parse.quote(acct_name[:180])}"
        )
    except Exception as exc:
        logger.error(f"Failed to complete TikTok OAuth callback: {exc}")
        return RedirectResponse(
            url=f"{frontend_base}/social?oauth=tiktok_error&msg={urllib.parse.quote(str(exc)[:420])}"
        )


@app.post("/api/social/accounts/oauth-callback", tags=["Social Media"])
def handle_oauth_callback(request: OAuthCallbackRequest) -> dict[str, Any]:
    """Exchange authorization code and link YouTube account programmatically."""
    token_info = exchange_youtube_oauth_code(
        code=request.code,
        redirect_uri=request.redirect_uri,
        state=request.state,
        code_verifier=request.code_verifier,
    )
    # Remove sandbox account
    with get_db_connection(DEFAULT_DB_PATH) as conn:
        conn.execute("DELETE FROM social_accounts WHERE platform = 'youtube' AND mode = 'sandbox'")

    channel_id = token_info.get("channel_id") or f"UC_{uuid.uuid4().hex[:12]}"
    account = upsert_social_account(
        {
            "id": f"youtube-{channel_id}",
            "platform": "youtube",
            "account_name": token_info["account_name"],
            "channel_id": channel_id,
            "mode": token_info.get("mode", "live_oauth"),
            "credentials_json": token_info.get("credentials_json"),
        },
        db_path=DEFAULT_DB_PATH,
    )
    return account


@app.delete("/api/social/accounts/{account_id}", tags=["Social Media"])
def disconnect_social_account(account_id: str) -> dict[str, Any]:
    """Disconnect and remove a social account."""
    acct = get_social_account(account_id, db_path=DEFAULT_DB_PATH)
    if not acct:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Account '{account_id}' not found.")
    delete_social_account(account_id, db_path=DEFAULT_DB_PATH)
    return {"status": "deleted", "account_id": account_id}


@app.post("/api/clips/{clip_id}/generate-metadata", tags=["Social Media"])
def generate_metadata_endpoint(clip_id: str, request: GenerateMetadataRequest) -> dict[str, Any]:
    """Generate or refresh multi-platform social metadata for a clip using Gemini."""
    clip = get_clip(clip_id, db_path=DEFAULT_DB_PATH)
    if not clip:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Clip '{clip_id}' not found.")

    # Check for cached video_details.json from the job to preserve channel/owner & tags
    video_metadata = None
    job_id = clip.get("job_id")
    if job_id:
        v_details_path = OUTPUT_DIR / "jobs" / job_id / "video_details.json"
        if v_details_path.exists():
            try:
                with open(v_details_path, "r", encoding="utf-8") as f:
                    video_metadata = json.load(f)
            except Exception:
                video_metadata = None

    new_meta = generate_social_metadata_for_clip(
        clip,
        custom_prompt=request.custom_prompt,
        video_metadata=video_metadata,
    )
    updated_clip = update_clip_metadata(clip_id, new_meta, db_path=DEFAULT_DB_PATH)
    return {
        "status": "success",
        "clip_id": clip_id,
        "social_metadata": new_meta,
        "clip": updated_clip,
    }


class UpdateClipRequest(BaseModel):
    """Payload to update an existing clip's title, hook, captions, and hashtags."""

    title: str | None = Field(default=None, description="Updated clip title")
    hook_text: str | None = Field(default=None, description="Updated opening hook text")
    social_metadata: dict[str, Any] | None = Field(
        default=None,
        description="Updated social metadata including platform captions and hashtags",
    )


@app.patch("/api/clips/{clip_id}", tags=["Clips"])
@app.put("/api/clips/{clip_id}", tags=["Clips"])
def update_clip_endpoint(clip_id: str, request: UpdateClipRequest) -> dict[str, Any]:
    """Directly update an existing clip's title, hook, captions, and hashtags."""
    clip = get_clip(clip_id, db_path=DEFAULT_DB_PATH)
    if not clip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Clip '{clip_id}' not found.",
        )

    updated_clip = update_clip(
        clip_id=clip_id,
        title=request.title,
        hook_text=request.hook_text,
        social_metadata=request.social_metadata,
        db_path=DEFAULT_DB_PATH,
    )
    return {
        "status": "success",
        "clip_id": clip_id,
        "clip": updated_clip,
    }


def _sequential_low_cpu_publisher(
    post_ids: list[str],
    db_path: Path | str = DEFAULT_DB_PATH,
    cooldown_seconds: float = 1.5,
) -> None:
    """Execute queued posts sequentially with controlled pacing to maintain low CPU and memory usage."""
    # Deduplicate post IDs preserving order
    deduped_ids = list(dict.fromkeys(post_ids))
    logger.info(f"[Low-CPU Worker] Starting sequential batch publish of {len(deduped_ids)} post(s)...")
    success_count = 0
    fail_count = 0
    for idx, post_id in enumerate(deduped_ids, start=1):
        try:
            logger.info(f"[Low-CPU Worker] Processing post {idx}/{len(deduped_ids)} (ID: {post_id})...")
            res = publish_post(post_id, db_path=db_path)
            if res.get("status") == "published":
                success_count += 1
                logger.info(f"[Low-CPU Worker] Successfully published post {idx}/{len(deduped_ids)} ({res.get('platform_url')}).")
            else:
                logger.info(f"[Low-CPU Worker] Post {idx}/{len(deduped_ids)} finished with status '{res.get('status')}'.")
        except Exception as exc:
            fail_count += 1
            logger.error(f"[Low-CPU Worker] Failed to publish post {post_id}: {exc}")

        # Gentle cool-down between posts so CPU/FFmpeg threads and network buffers reset
        if idx < len(deduped_ids):
            time.sleep(cooldown_seconds)

    logger.info(f"[Low-CPU Worker] Completed batch: {success_count} succeeded, {fail_count} failed.")


@app.post("/api/social/publish-batch", status_code=status.HTTP_201_CREATED, tags=["Social Media"])
def publish_batch_clips_endpoint(
    request: BatchPublishRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Publish multiple clips to multiple platforms with low-CPU sequential queue processing."""
    if not request.clip_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No clip_ids provided.")
    if not request.platforms:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No platforms selected.")

    # Determine if scheduled or immediate
    is_immediate = True
    target_dt = None
    if request.scheduled_for:
        try:
            target_dt = datetime.fromisoformat(request.scheduled_for.replace("Z", "+00:00"))
            if target_dt > datetime.now(timezone.utc):
                is_immediate = False
        except Exception:
            is_immediate = True

    created_posts: list[dict[str, Any]] = []
    post_ids_to_publish_immediately: list[str] = []

    from datetime import timedelta

    for c_idx, clip_id in enumerate(request.clip_ids):
        clip = get_clip(clip_id, db_path=DEFAULT_DB_PATH)
        if not clip:
            logger.warning(f"Batch publish skipped nonexistent clip '{clip_id}'")
            continue

        raw_meta = clip.get("social_metadata")
        meta = raw_meta if isinstance(raw_meta, dict) else {}
        if isinstance(raw_meta, str) and raw_meta.strip():
            try:
                meta = json.loads(raw_meta)
            except Exception:
                meta = {}

        for p_idx, platform in enumerate(request.platforms):
            clean_plat = platform.lower().strip()

            # Prevent duplicate postings if already published or actively uploading
            existing = get_existing_active_or_published_post(clip_id, clean_plat, db_path=DEFAULT_DB_PATH)
            if existing and not request.force_republish:
                if existing.get("status") == "published" and request.skip_already_published:
                    logger.info(
                        f"Skipping batch publish for clip '{clip_id}' on {clean_plat}: "
                        f"already published at {existing.get('platform_url')}."
                    )
                    created_posts.append(existing)
                    continue
                elif existing.get("status") in ("uploading", "queued"):
                    logger.info(
                        f"Skipping duplicate queue for clip '{clip_id}' on {clean_plat}: "
                        f"currently {existing.get('status')} (post ID {existing['id']})."
                    )
                    created_posts.append(existing)
                    continue

            # Resolve platform-appropriate title, caption, tags
            effective_title = request.title.strip() if request.title else None
            effective_caption = request.caption.strip() if request.caption else None
            effective_tags = list(request.tags) if request.tags else []

            # Prioritize rich tags (featured people, channel/org, niche topics) over generic defaults
            fallback_tags = (
                meta.get("youtube_tags")
                or [t.lstrip("#") for t in (meta.get("hashtags") or [])]
                or ["Shorts", "Viral", "Trending"]
            )

            if "youtube" in clean_plat:
                effective_title = effective_title or meta.get("youtube_title") or clip.get("title") or "Short"
                effective_caption = effective_caption or meta.get("youtube_description") or clip.get("hook_text") or ""
                effective_tags = effective_tags or fallback_tags
            elif "tiktok" in clean_plat:
                effective_title = effective_title or clip.get("title") or "Clip"
                effective_caption = effective_caption or meta.get("tiktok_caption") or clip.get("hook_text") or ""
                effective_tags = effective_tags or fallback_tags
            elif "instagram" in clean_plat or "facebook" in clean_plat:
                effective_title = effective_title or clip.get("title") or "Reel"
                effective_caption = effective_caption or meta.get("instagram_caption") or clip.get("hook_text") or ""
                effective_tags = effective_tags or fallback_tags
            else:
                effective_title = effective_title or clip.get("title") or "Video"
                effective_caption = effective_caption or clip.get("hook_text") or ""
                effective_tags = effective_tags or fallback_tags

            # Calculate scheduled time if staggered or scheduled
            post_schedule_time = None
            if not is_immediate and target_dt:
                stagger_offset = (c_idx * len(request.platforms) + p_idx) * (request.stagger_seconds or 0)
                post_schedule_time = (target_dt + timedelta(seconds=stagger_offset)).isoformat()

            post_record = create_scheduled_post(
                {
                    "clip_id": clip_id,
                    "job_id": clip.get("job_id"),
                    "platform": clean_plat,
                    "title": effective_title,
                    "caption": effective_caption,
                    "tags": effective_tags,
                    "privacy_status": request.privacy_status,
                    "scheduled_for": post_schedule_time,
                    "status": "queued" if is_immediate else "scheduled",
                },
                db_path=DEFAULT_DB_PATH,
            )
            created_posts.append(post_record)
            if is_immediate:
                post_ids_to_publish_immediately.append(post_record["id"])

    # If immediate, dispatch low-CPU sequential worker in background
    if is_immediate and post_ids_to_publish_immediately:
        background_tasks.add_task(
            _sequential_low_cpu_publisher,
            post_ids=post_ids_to_publish_immediately,
            db_path=DEFAULT_DB_PATH,
        )

    return {
        "status": "queued",
        "total_posts": len(created_posts),
        "immediate": is_immediate,
        "message": f"Queued {len(created_posts)} post(s) for low-CPU sequential publishing across {len(request.platforms)} platform(s).",
        "posts": created_posts,
    }


@app.post("/api/social/publish", status_code=status.HTTP_201_CREATED, tags=["Social Media"])
def publish_or_schedule_clip(
    request: PublishClipRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Publish a clip immediately or enqueue it in the scheduled queue."""
    clip = get_clip(request.clip_id, db_path=DEFAULT_DB_PATH)
    if not clip:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Clip '{request.clip_id}' not found.")

    target_platforms = request.platforms if (request.platforms and len(request.platforms) > 0) else [request.platform]

    # If multiple platforms requested, forward to batch processor for gentle low-CPU handling
    if len(target_platforms) > 1:
        batch_req = BatchPublishRequest(
            clip_ids=[request.clip_id],
            platforms=target_platforms,
            title=request.title,
            caption=request.caption,
            tags=request.tags,
            privacy_status=request.privacy_status,
            scheduled_for=request.scheduled_for,
            force_republish=request.force_republish,
        )
        batch_res = publish_batch_clips_endpoint(batch_req, background_tasks)
        first_post = batch_res["posts"][0] if batch_res.get("posts") else {}
        return first_post

    # Single platform path
    clean_plat = target_platforms[0].lower().strip()
    is_immediate = True
    if request.scheduled_for:
        try:
            target_dt = datetime.fromisoformat(request.scheduled_for.replace("Z", "+00:00"))
            if target_dt > datetime.now(timezone.utc):
                is_immediate = False
        except Exception:
            is_immediate = True

    # Check for existing published or active post to prevent double posting
    existing = get_existing_active_or_published_post(request.clip_id, clean_plat, db_path=DEFAULT_DB_PATH)
    if existing and not request.force_republish:
        if existing.get("status") == "published":
            logger.info(
                f"Clip '{request.clip_id}' is already published to {clean_plat} ({existing.get('platform_url')}). "
                "Returning existing post record to prevent duplicate."
            )
            return existing
        elif existing.get("status") in ("uploading", "queued"):
            logger.info(
                f"Clip '{request.clip_id}' is already actively {existing.get('status')} for {clean_plat}."
            )
            return existing

    post_record = create_scheduled_post(
        {
            "clip_id": request.clip_id,
            "job_id": clip.get("job_id"),
            "platform": clean_plat,
            "title": request.title,
            "caption": request.caption or "",
            "tags": request.tags,
            "privacy_status": request.privacy_status,
            "scheduled_for": request.scheduled_for if not is_immediate else None,
            "status": "queued" if is_immediate else "scheduled",
        },
        db_path=DEFAULT_DB_PATH,
    )

    if is_immediate:
        try:
            published = publish_post(post_record["id"], db_path=DEFAULT_DB_PATH)
            return published
        except Exception as exc:
            logger.error(f"Immediate publish error: {exc}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to publish clip to {clean_plat}: {exc}",
            )

    return post_record


@app.get("/api/social/posts", tags=["Social Media"])
def list_scheduled_posts(
    clip_id: str | None = None,
    job_id: str | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """Retrieve all posts from the social upload queue."""
    return get_scheduled_posts(clip_id=clip_id, job_id=job_id, status=status, db_path=DEFAULT_DB_PATH)


@app.get("/api/social/posts/{post_id}", tags=["Social Media"])
def get_post_by_id(post_id: str) -> dict[str, Any]:
    """Retrieve a single post status."""
    post = get_scheduled_post(post_id, db_path=DEFAULT_DB_PATH)
    if not post:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Post '{post_id}' not found.")
    return post


@app.delete("/api/social/posts/{post_id}", tags=["Social Media"])
def cancel_or_delete_post(post_id: str) -> dict[str, Any]:
    """Cancel or delete a post record."""
    deleted = delete_scheduled_post(post_id, db_path=DEFAULT_DB_PATH)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Post '{post_id}' not found.")
    return {"status": "deleted", "post_id": post_id}


