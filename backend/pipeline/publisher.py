"""Social Media Auto-Publishing and Scheduled Upload Queue.

Supports:
- YouTube Shorts (Live OAuth 2.0 via Google API Client + Sandbox mode fallback)
- Instagram Reels (Live Meta Graph API OAuth 2.0 + Resumable rupload + Sandbox fallback)
- Facebook Page Reels (Live Meta Graph API OAuth 2.0 + Resumable rupload + Sandbox fallback)
- TikTok (Live Login Kit v2 OAuth + Content Posting API v2 + Sandbox fallback)
- Background polling scheduler for time-delayed uploads
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
import secrets
import struct
import subprocess
import tempfile
import threading
import time
import urllib.parse
import uuid
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from dotenv import dotenv_values

# Ensure Google OAuth allows http://localhost in local development
os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1"

from backend.database import (
    DEFAULT_DB_PATH,
    claim_post_for_publishing,
    consume_oauth_state,
    get_clip,
    get_due_scheduled_posts,
    get_scheduled_post,
    get_social_account,
    get_social_accounts,
    save_oauth_state,
    update_scheduled_post,
    upsert_social_account,
)

logger = logging.getLogger("backend.pipeline.publisher")

# In-memory lock & tracking for active publishing jobs to strictly prevent double-posting
_ACTIVE_PUBLISH_LOCK = threading.Lock()
_ACTIVE_PUBLISH_POSTS: set[str] = set()

# Global scheduler state
_scheduler_thread: threading.Thread | None = None
_scheduler_stop_event = threading.Event()

# In-memory OAuth PKCE verification cache (state -> {code_verifier, redirect_uri, created_at})
_OAUTH_FLOW_CACHE: dict[str, dict[str, Any]] = {}

# Default OAuth callback redirect URIs
DEFAULT_YOUTUBE_REDIRECT_URI = "http://localhost:8000/api/social/oauth/youtube/callback"
DEFAULT_META_REDIRECT_URI = "http://localhost:8000/api/social/oauth/meta/callback"
DEFAULT_TIKTOK_REDIRECT_URI = "http://localhost:8000/api/social/oauth/tiktok/callback"

# Scopes required for YouTube Upload
YOUTUBE_SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/userinfo.profile",
]

# Meta Graph API configuration (Instagram & Facebook Login)
META_GRAPH_VERSION = "v21.0"
DEFAULT_META_SCOPES = [
    "instagram_basic",
    "instagram_content_publish",
    "pages_show_list",
    "pages_read_engagement",
]

# TikTok Login Kit & Content Posting API v2
TIKTOK_API_BASE = "https://open.tiktokapis.com"
TIKTOK_AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/"
DEFAULT_TIKTOK_SCOPES = [
    "user.info.basic",
    "video.upload",
]


def resolve_video_path(video_url: str) -> Path:
    """Resolve a clip video_url (e.g. /media/jobs/... or local path) to an absolute Path on disk."""
    if not video_url:
        raise ValueError("Empty video_url provided.")

    path_obj = Path(video_url)
    if path_obj.is_absolute() and path_obj.exists():
        return path_obj

    # Handle /media/... mount
    base_output = Path(__file__).resolve().parent.parent / "output"
    if video_url.startswith("/media/"):
        rel_path = video_url[len("/media/") :]
        candidate = base_output / rel_path
        if candidate.exists():
            return candidate

    # Strip leading slash and test against base_output
    candidate2 = base_output / video_url.lstrip("/")
    if candidate2.exists():
        return candidate2

    # Project root relative
    project_root = Path(__file__).resolve().parent.parent.parent
    candidate3 = project_root / video_url.lstrip("/")
    if candidate3.exists():
        return candidate3

    # If still not found, return candidate as expected path (caller will check existence)
    return base_output / video_url.lstrip("/")


# -----------------------------------------------------------------------------
# YouTube OAuth Helpers
# -----------------------------------------------------------------------------
def get_client_secrets_path() -> Path | None:
    """Check environment or standard paths for client_secret.json."""
    env_path = os.getenv("GOOGLE_CLIENT_SECRETS_FILE", "client_secret.json")
    candidates = [
        Path(env_path),
        Path(__file__).resolve().parent.parent / env_path,
        Path(__file__).resolve().parent.parent / "client_secret.json",
        Path(__file__).resolve().parent.parent / " client_secret.json",
        Path(__file__).resolve().parent.parent.parent / "client_secret.json",
        Path(__file__).resolve().parent.parent.parent / "backend" / "client_secret.json",
        Path(__file__).resolve().parent.parent.parent / "backend" / " client_secret.json",
    ]
    for c in candidates:
        if c.exists() and c.is_file():
            return c.resolve()
    return None


def get_youtube_oauth_url(
    redirect_uri: str = DEFAULT_YOUTUBE_REDIRECT_URI,
    secrets_file: str | None = None,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Generate the Google OAuth consent URL for YouTube Data API."""
    sec_path = Path(secrets_file) if secrets_file else get_client_secrets_path()
    if not sec_path or not sec_path.exists():
        # Fallback simulated OAuth link for local development
        mock_url = f"http://localhost:8000/api/social/accounts/oauth-mock?redirect_uri={redirect_uri}"
        return {
            "mode": "sandbox",
            "url": mock_url,
            "auth_url": mock_url,
            "redirect_uri": redirect_uri,
            "message": "client_secret.json not found; returning local sandbox authorization flow.",
        }

    try:
        from google_auth_oauthlib.flow import Flow

        flow = Flow.from_client_secrets_file(
            str(sec_path),
            scopes=YOUTUBE_SCOPES,
            redirect_uri=redirect_uri,
        )
        auth_url, state = flow.authorization_url(
            access_type="offline",
            include_granted_scopes="true",
            prompt="consent",
        )

        code_verifier = getattr(flow, "code_verifier", None)
        if state:
            _OAUTH_FLOW_CACHE[state] = {
                "code_verifier": code_verifier,
                "redirect_uri": redirect_uri,
                "created_at": time.time(),
            }
            try:
                save_oauth_state(state=state, code_verifier=code_verifier, redirect_uri=redirect_uri, db_path=db_path)
            except Exception as e:
                logger.warning(f"Could not persist oauth state to SQLite: {e}")

        logger.info(f"Generated live OAuth URL (state: {state[:8]}..., verifier: {'yes' if code_verifier else 'no'})")
        return {
            "mode": "live_oauth",
            "url": auth_url,
            "auth_url": auth_url,
            "state": state,
            "redirect_uri": redirect_uri,
            "message": "Live OAuth 2.0 consent URL generated.",
        }
    except Exception as exc:
        logger.warning(f"Failed to generate live OAuth URL: {exc}. Falling back to sandbox.")
        mock_url = f"http://localhost:8000/api/social/accounts/oauth-mock?redirect_uri={redirect_uri}"
        return {
            "mode": "sandbox",
            "url": mock_url,
            "auth_url": mock_url,
            "redirect_uri": redirect_uri,
            "message": f"OAuth initialization error: {exc}",
        }


def exchange_youtube_oauth_code(
    code: str,
    redirect_uri: str = DEFAULT_YOUTUBE_REDIRECT_URI,
    secrets_file: str | None = None,
    state: str | None = None,
    code_verifier: str | None = None,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Exchange authorization code for tokens and fetch user channel details with PKCE support."""
    sec_path = Path(secrets_file) if secrets_file else get_client_secrets_path()
    if not sec_path or not sec_path.exists():
        # Simulated exchange
        demo_id = f"UC_{uuid.uuid4().hex[:12]}"
        return {
            "account_name": "Demo Creator (Sandbox)",
            "channel_id": demo_id,
            "mode": "sandbox",
            "credentials_json": {
                "token": "sandbox_access_token",
                "refresh_token": "sandbox_refresh_token",
                "simulated": True,
            },
        }

    # Retrieve PKCE code_verifier from memory cache or database if not provided directly
    if state and not code_verifier:
        cached = _OAUTH_FLOW_CACHE.pop(state, None)
        if cached:
            code_verifier = cached.get("code_verifier")
            if not redirect_uri or redirect_uri == DEFAULT_YOUTUBE_REDIRECT_URI:
                redirect_uri = cached.get("redirect_uri") or redirect_uri

        try:
            db_state = consume_oauth_state(state, db_path=db_path)
            if db_state:
                if not code_verifier:
                    code_verifier = db_state.get("code_verifier")
                if not redirect_uri or redirect_uri == DEFAULT_YOUTUBE_REDIRECT_URI:
                    redirect_uri = db_state.get("redirect_uri") or redirect_uri
        except Exception as e:
            logger.warning(f"Error reading oauth state from SQLite: {e}")

    logger.info(
        f"Exchanging YouTube OAuth code (redirect_uri: {redirect_uri}, state: {state[:8] if state else None}, "
        f"has_verifier: {bool(code_verifier)})"
    )

    from google_auth_oauthlib.flow import Flow
    from googleapiclient.discovery import build

    flow = Flow.from_client_secrets_file(
        str(sec_path),
        scopes=YOUTUBE_SCOPES,
        redirect_uri=redirect_uri,
    )
    if code_verifier:
        flow.code_verifier = code_verifier

    fetch_kwargs: dict[str, Any] = {"code": code}
    if code_verifier:
        fetch_kwargs["code_verifier"] = code_verifier

    flow.fetch_token(**fetch_kwargs)
    creds = flow.credentials

    # Build client to inspect channel identity
    account_name: str | None = None
    channel_id: str | None = None
    try:
        youtube = build("youtube", "v3", credentials=creds)
        ch_response = youtube.channels().list(mine=True, part="snippet").execute()
        items = ch_response.get("items", [])
        if items:
            channel_id = items[0]["id"]
            account_name = items[0]["snippet"]["title"]
    except Exception as yt_err:
        logger.warning(f"Could not query YouTube channels.list: {yt_err}")

    # Fallback to Google Profile if no YouTube channel exists yet
    if not account_name:
        try:
            oauth2 = build("oauth2", "v2", credentials=creds)
            user_info = oauth2.userinfo().get().execute()
            account_name = user_info.get("name") or user_info.get("email")
        except Exception as user_err:
            logger.warning(f"Could not query Google profile info: {user_err}")

    if not channel_id:
        channel_id = f"UC_{uuid.uuid4().hex[:12]}"
    if not account_name:
        account_name = "YouTube Creator"

    creds_dict = {
        "token": creds.token,
        "refresh_token": creds.refresh_token,
        "token_uri": creds.token_uri,
        "client_id": creds.client_id,
        "client_secret": creds.client_secret,
        "scopes": list(creds.scopes) if creds.scopes else YOUTUBE_SCOPES,
    }

    return {
        "account_name": account_name,
        "channel_id": channel_id,
        "mode": "live_oauth",
        "credentials_json": creds_dict,
    }


# -----------------------------------------------------------------------------
# Platform Upload Implementations
# -----------------------------------------------------------------------------
def upload_to_youtube_shorts(
    video_path: Path,
    title: str,
    description: str,
    tags: list[str],
    privacy_status: str = "public",
    account: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Upload vertical clip to YouTube as a Short.
    Prioritizes live_oauth account and performs real YouTube Data API v3 upload.
    Falls back to sandbox simulation if account is sandbox or no live credentials exist.
    """
    if not video_path.exists():
        raise FileNotFoundError(f"Video file does not exist at {video_path}")

    # Enforce #Shorts in title if missing
    final_title = title if "#Shorts" in title or "#shorts" in title else f"{title[:85]} #Shorts"
    valid_privacy = privacy_status if privacy_status in ["public", "unlisted", "private"] else "public"

    # Prioritize live_oauth account from DB if available
    if not account or account.get("mode") != "live_oauth":
        try:
            live_accounts = [
                a for a in get_social_accounts(platform="youtube", db_path=DEFAULT_DB_PATH)
                if a.get("mode") == "live_oauth"
            ]
            if live_accounts:
                account = live_accounts[0]
        except Exception as e:
            logger.warning(f"Error checking for live YouTube account: {e}")

    # Check if live upload can be performed
    is_live = (
        account
        and account.get("mode") == "live_oauth"
        and account.get("credentials_json")
        and not account.get("credentials_json", {}).get("simulated", False)
    )

    if is_live:
        logger.info(f"Executing LIVE YouTube upload for {video_path.name} to channel '{account.get('account_name')}'")
        try:
            from google.oauth2.credentials import Credentials
            from googleapiclient.discovery import build
            from googleapiclient.http import MediaFileUpload

            creds_data = account["credentials_json"]
            creds = Credentials(
                token=creds_data.get("token"),
                refresh_token=creds_data.get("refresh_token"),
                token_uri=creds_data.get("token_uri", "https://oauth2.googleapis.com/token"),
                client_id=creds_data.get("client_id"),
                client_secret=creds_data.get("client_secret"),
                scopes=creds_data.get("scopes", YOUTUBE_SCOPES),
            )
            youtube = build("youtube", "v3", credentials=creds)

            body = {
                "snippet": {
                    "title": final_title,
                    "description": description,
                    "tags": tags,
                    "categoryId": "22",  # People & Blogs
                },
                "status": {
                    "privacyStatus": valid_privacy,
                    "selfDeclaredMadeForKids": False,
                },
            }

            media = MediaFileUpload(
                str(video_path),
                mimetype="video/mp4",
                chunksize=1024 * 1024 * 5,  # 5MB chunks
                resumable=True,
            )

            request = youtube.videos().insert(
                part="snippet,status",
                body=body,
                media_body=media,
            )

            response = None
            while response is None:
                status, response = request.next_chunk()
                if status:
                    logger.info(f"YouTube upload progress: {int(status.progress() * 100)}%")

            video_id = response.get("id")
            logger.info(f"LIVE YouTube upload successful! Video ID: {video_id} -> https://youtube.com/shorts/{video_id}")
            return {
                "platform_post_id": video_id,
                "platform_url": f"https://youtube.com/shorts/{video_id}",
                "mode": "live",
            }
        except Exception as exc:
            err_str = str(exc)
            logger.error(f"Live YouTube upload failed: {err_str}")
            if "uploadLimitExceeded" in err_str:
                raise RuntimeError(
                    "YouTube Daily Upload Limit Reached: Your channel has exceeded YouTube's 24-hour video upload limit. "
                    "YouTube restricts uploads per day on unverified or newer accounts. Please wait up to 24 hours or verify your channel phone number and advanced features in YouTube Studio (Settings > Channel > Feature Eligibility)."
                ) from exc
            elif "quotaExceeded" in err_str:
                raise RuntimeError(
                    "YouTube API Quota Exceeded: Your Google Cloud project has reached its daily YouTube Data API quota limit (10,000 units/day). "
                    "The quota resets daily at midnight Pacific Time."
                ) from exc
            elif "invalid_grant" in err_str or "Token has been expired or revoked" in err_str:
                raise RuntimeError(
                    "YouTube OAuth Token Expired or Revoked. Please click 'YouTube Auth' in the Social Hub to reconnect your channel."
                ) from exc
            raise RuntimeError(f"Live YouTube upload failed: {err_str}") from exc

    # Sandbox / Demo fallback only when explicitly configured for sandbox mode
    if account and account.get("mode") == "sandbox":
        logger.info(f"[Sandbox] Simulating YouTube Shorts upload for {video_path.name} (size: {video_path.stat().st_size} bytes)")
        time.sleep(0.5)  # Simulate network payload handshake
        sim_id = f"yt_{uuid.uuid4().hex[:11]}"
        return {
            "platform_post_id": sim_id,
            "platform_url": f"https://youtube.com/shorts/{sim_id}",
            "mode": "sandbox",
        }

    raise RuntimeError(
        "No live YouTube channel connected. Please connect your YouTube account via 'YouTube Auth' before uploading."
    )


# -----------------------------------------------------------------------------
# Meta (Instagram & Facebook) OAuth + Graph API Helpers
# -----------------------------------------------------------------------------
def _is_placeholder_value(val: str | None) -> bool:
    """Return True if a credential value is empty or still an example placeholder."""
    if not val:
        return True
    cleaned = val.strip()
    if not cleaned:
        return True
    upper = cleaned.upper()
    return (
        upper.startswith("PASTE_YOUR_")
        or upper.startswith("YOUR_")
        or cleaned in {"...", "null", "None"}
    )


def _read_fresh_env_map() -> dict[str, str]:
    """Read env files dynamically so saving .env works immediately without server restart."""
    backend_dir = Path(__file__).resolve().parent.parent
    project_root = backend_dir.parent
    merged: dict[str, str] = {}
    for env_path in (project_root / ".env", backend_dir / ".env"):
        if env_path.exists():
            try:
                values = dotenv_values(env_path)
                for k, v in values.items():
                    if k and v is not None and not _is_placeholder_value(v):
                        merged[k] = v.strip()
            except Exception as exc:
                logger.warning(f"Could not parse {env_path}: {exc}")
    for k in (
        "META_APP_ID",
        "META_APP_SECRET",
        "META_SECRET_FILE",
        "META_SCOPES",
        "META_CONFIG_ID",
        "TIKTOK_CLIENT_KEY",
        "TIKTOK_CLIENT_SECRET",
        "TIKTOK_REDIRECT_URI",
        "TIKTOK_SCOPES",
        "TIKTOK_SECRET_FILE",
        "TIKTOK_POST_MODE",
        "TIKTOK_USE_PKCE",
        "FRONTEND_URL",
    ):
        env_val = os.getenv(k)
        if env_val and not _is_placeholder_value(env_val):
            merged[k] = env_val.strip()
    return merged


def _locate_secret_file(custom_name: str | None, default_name: str) -> Path | None:
    """Locate a credential JSON file in custom path, backend/, or project root."""
    backend_dir = Path(__file__).resolve().parent.parent
    project_root = backend_dir.parent
    custom = custom_name or default_name
    candidates = [
        Path(custom),
        backend_dir / custom,
        backend_dir / default_name,
        project_root / custom,
        project_root / default_name,
    ]
    for candidate in candidates:
        if candidate.exists() and candidate.is_file():
            return candidate.resolve()
    return None


def get_meta_secret_path() -> Path | None:
    """Locate meta_secret.json in backend/ or project root."""
    custom = _read_fresh_env_map().get("META_SECRET_FILE")
    return _locate_secret_file(custom, "meta_secret.json")


def get_meta_credentials() -> dict[str, Any]:
    """Load Meta App ID and App Secret from .env, env vars, or meta_secret.json."""
    env_map = _read_fresh_env_map()
    app_id = env_map.get("META_APP_ID")
    app_secret = env_map.get("META_APP_SECRET")
    config_id = env_map.get("META_CONFIG_ID")
    source: str | None = "env" if (app_id and app_secret) else None

    secret_path = get_meta_secret_path()
    if secret_path:
        try:
            raw = json.loads(secret_path.read_text(encoding="utf-8"))
            payload = raw.get("web") if isinstance(raw.get("web"), dict) else raw
            json_id = (
                payload.get("app_id")
                or payload.get("META_APP_ID")
                or payload.get("client_id")
            )
            json_secret = (
                payload.get("app_secret")
                or payload.get("META_APP_SECRET")
                or payload.get("client_secret")
            )
            json_config = payload.get("config_id") or payload.get("META_CONFIG_ID")
            if not app_id and json_id and not _is_placeholder_value(str(json_id)):
                app_id = str(json_id).strip()
            if not app_secret and json_secret and not _is_placeholder_value(str(json_secret)):
                app_secret = str(json_secret).strip()
            if not config_id and json_config and not _is_placeholder_value(str(json_config)):
                config_id = str(json_config).strip()
            if not source and app_id and app_secret:
                source = str(secret_path)
        except Exception as exc:
            logger.warning(f"Failed reading Meta secret file {secret_path}: {exc}")

    configured = not _is_placeholder_value(app_id) and not _is_placeholder_value(app_secret)
    return {
        "app_id": app_id if not _is_placeholder_value(app_id) else None,
        "app_secret": app_secret if not _is_placeholder_value(app_secret) else None,
        "config_id": config_id if not _is_placeholder_value(config_id) else None,
        "configured": configured,
        "source": source if configured else None,
        "secret_file": str(secret_path) if secret_path else str(Path(__file__).resolve().parent.parent / "meta_secret.json"),
    }


def _get_meta_scopes() -> list[str]:
    """Return Meta OAuth scopes, honoring optional META_SCOPES override."""
    raw = _read_fresh_env_map().get("META_SCOPES")
    if raw:
        parsed = [s.strip() for s in raw.replace(" ", ",").split(",") if s.strip()]
        if parsed:
            return parsed
    return list(DEFAULT_META_SCOPES)


def _meta_graph_request(method: str, url: str, timeout: int = 30, **kwargs: Any) -> dict[str, Any]:
    """Execute a Meta Graph API HTTP request and raise clear errors on failure."""
    resp = requests.request(method, url, timeout=timeout, **kwargs)
    try:
        payload = resp.json()
    except Exception:
        payload = {"raw_text": resp.text}

    if resp.status_code >= 400 or (isinstance(payload, dict) and "error" in payload):
        err = payload.get("error", {}) if isinstance(payload, dict) else {}
        if isinstance(err, dict):
            msg = err.get("error_user_msg") or err.get("message") or str(payload)
            code = err.get("code")
            detail = f"Meta Graph API error ({code}): {msg}" if code else f"Meta Graph API error: {msg}"
        else:
            detail = f"Meta Graph API HTTP {resp.status_code}: {payload}"
        raise RuntimeError(detail)

    return payload if isinstance(payload, dict) else {"data": payload}


def get_meta_oauth_url(
    redirect_uri: str = DEFAULT_META_REDIRECT_URI,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Generate the Meta (Facebook Login) OAuth 2.0 consent URL for Instagram & Facebook."""
    creds = get_meta_credentials()
    if not creds["configured"]:
        return {
            "mode": "unconfigured",
            "url": "",
            "auth_url": "",
            "redirect_uri": redirect_uri,
            "message": (
                "Meta App credentials are not configured yet. Paste your App ID and App Secret into "
                "backend/meta_secret.json or set META_APP_ID and META_APP_SECRET in .env."
            ),
        }

    state = f"meta_{uuid.uuid4().hex}"
    _OAUTH_FLOW_CACHE[state] = {
        "code_verifier": None,
        "redirect_uri": redirect_uri,
        "created_at": time.time(),
    }
    try:
        save_oauth_state(state=state, code_verifier=None, redirect_uri=redirect_uri, db_path=db_path)
    except Exception as exc:
        logger.warning(f"Could not persist Meta OAuth state to SQLite: {exc}")

    oauth_params: dict[str, Any] = {
        "client_id": creds["app_id"],
        "redirect_uri": redirect_uri,
        "state": state,
        "response_type": "code",
        "auth_type": "rerequest",
    }
    if creds.get("config_id"):
        oauth_params["config_id"] = creds["config_id"]
    else:
        oauth_params["scope"] = ",".join(_get_meta_scopes())

    query = urllib.parse.urlencode(oauth_params)
    auth_url = f"https://www.facebook.com/{META_GRAPH_VERSION}/dialog/oauth?{query}"
    logger.info(f"Generated live Meta OAuth URL (state: {state[:12]}...)")
    return {
        "mode": "live_oauth",
        "url": auth_url,
        "auth_url": auth_url,
        "state": state,
        "redirect_uri": redirect_uri,
        "message": "Live Meta OAuth 2.0 consent URL generated.",
    }


def exchange_meta_oauth_code(
    code: str,
    redirect_uri: str = DEFAULT_META_REDIRECT_URI,
    state: str | None = None,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> list[dict[str, Any]]:
    """Exchange Meta OAuth code for long-lived tokens and discover linked Facebook Pages & Instagram accounts."""
    creds = get_meta_credentials()
    if not creds["configured"]:
        raise RuntimeError(
            "Meta App credentials are missing. Configure META_APP_ID / META_APP_SECRET in .env or backend/meta_secret.json."
        )

    effective_redirect = redirect_uri
    if state:
        state_info = _OAUTH_FLOW_CACHE.pop(state, None)
        if not state_info:
            state_info = consume_oauth_state(state, db_path=db_path)
        else:
            consume_oauth_state(state, db_path=db_path)
        if not state_info:
            raise ValueError("Invalid or expired Meta OAuth state. Please try connecting again.")
        if state_info.get("redirect_uri"):
            effective_redirect = state_info["redirect_uri"]

    # 1. Exchange authorization code for short-lived User Access Token
    short_res = _meta_graph_request(
        "GET",
        f"https://graph.facebook.com/{META_GRAPH_VERSION}/oauth/access_token",
        params={
            "client_id": creds["app_id"],
            "redirect_uri": effective_redirect,
            "client_secret": creds["app_secret"],
            "code": code,
        },
    )
    short_token = short_res.get("access_token")
    if not short_token:
        raise RuntimeError("Meta OAuth token exchange did not return an access_token.")

    # 2. Exchange for 60-day long-lived User Access Token
    long_res = _meta_graph_request(
        "GET",
        f"https://graph.facebook.com/{META_GRAPH_VERSION}/oauth/access_token",
        params={
            "grant_type": "fb_exchange_token",
            "client_id": creds["app_id"],
            "client_secret": creds["app_secret"],
            "fb_exchange_token": short_token,
        },
    )
    long_user_token = long_res.get("access_token") or short_token
    expires_in = long_res.get("expires_in")

    # 3. Discover Facebook Pages and linked Instagram Professional accounts
    page_fields = "id,name,access_token,instagram_business_account{id,username,name},connected_instagram_account{id,username,name}"
    discovered: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    next_url: str | None = f"https://graph.facebook.com/{META_GRAPH_VERSION}/me/accounts"
    next_params: dict[str, Any] | None = {
        "fields": page_fields,
        "limit": 50,
        "access_token": long_user_token,
    }

    while next_url:
        pages_res = _meta_graph_request("GET", next_url, params=next_params)
        _collect_meta_pages_into_accounts(
            pages_res.get("data", []),
            long_user_token,
            expires_in,
            discovered,
            seen_ids,
        )
        paging = pages_res.get("paging") or {}
        next_url = paging.get("next")
        next_params = None

    # Fallback A: Check Business Portfolio owned/client pages when /me/accounts is empty
    if not discovered:
        try:
            biz_res = _meta_graph_request(
                "GET",
                f"https://graph.facebook.com/{META_GRAPH_VERSION}/me/businesses",
                params={
                    "fields": f"id,name,owned_pages{{{page_fields}}},client_pages{{{page_fields}}}",
                    "access_token": long_user_token,
                },
            )
            for biz in biz_res.get("data", []):
                _collect_meta_pages_into_accounts(
                    (biz.get("owned_pages") or {}).get("data", []),
                    long_user_token,
                    expires_in,
                    discovered,
                    seen_ids,
                )
                _collect_meta_pages_into_accounts(
                    (biz.get("client_pages") or {}).get("data", []),
                    long_user_token,
                    expires_in,
                    discovered,
                    seen_ids,
                )
        except Exception as biz_exc:
            logger.info(f"Business portfolio lookup skipped/unavailable: {biz_exc}")

    # Fallback B & Diagnostics: Inspect granted permissions and granular target_ids
    diag = _inspect_meta_token_assets(long_user_token, creds)
    if not discovered and diag.get("target_ids"):
        for target_id in diag["target_ids"]:
            try:
                node = _meta_graph_request(
                    "GET",
                    f"https://graph.facebook.com/{META_GRAPH_VERSION}/{target_id}",
                    params={
                        "fields": "id,name,username,access_token,instagram_business_account{id,username,name},connected_instagram_account{id,username,name}",
                        "access_token": long_user_token,
                    },
                )
                if node.get("username") and not node.get("access_token"):
                    _append_instagram_account(
                        node,
                        page_id="",
                        page_name="",
                        page_token=long_user_token,
                        long_user_token=long_user_token,
                        expires_in=expires_in,
                        discovered=discovered,
                        seen_ids=seen_ids,
                    )
                elif node.get("id"):
                    _collect_meta_pages_into_accounts([node], long_user_token, expires_in, discovered, seen_ids)
            except Exception as target_exc:
                logger.warning(f"Could not inspect Meta granular target {target_id}: {target_exc}")

    if not discovered:
        logger.warning(f"Meta OAuth returned 0 accounts. Diagnostic: {diag}")
        granted_str = ", ".join(diag.get("granted", [])) or "none"
        declined_str = ", ".join(diag.get("declined", [])) or "none"
        fb_name = diag.get("user_name") or "your Facebook account"
        raise RuntimeError(
            f"Meta login succeeded as '{fb_name}' (granted: [{granted_str}], declined: [{declined_str}], "
            f"selected target_ids: {len(diag.get('target_ids', []))}), but Meta returned 0 Facebook Pages or Instagram accounts. "
            "In Meta's 'API setup with Facebook login', your Instagram Professional (Creator/Business) account must be linked "
            "to a Facebook Page you own, and you must select that Page in the Facebook Login popup (if your Page is in a Business Portfolio, "
            "add 'business_management' in Meta App Permissions and META_SCOPES)."
        )

    return discovered


def _append_instagram_account(
    ig_info: dict[str, Any],
    page_id: str,
    page_name: str,
    page_token: str,
    long_user_token: str,
    expires_in: Any,
    discovered: list[dict[str, Any]],
    seen_ids: set[str],
) -> None:
    """Append an Instagram Professional account dict if not already seen."""
    ig_id = str(ig_info.get("id") or "")
    if not ig_id or f"instagram-{ig_id}" in seen_ids:
        return
    ig_username = str(ig_info.get("username") or ig_info.get("name") or ig_id)
    handle = ig_username if ig_username.startswith("@") else f"@{ig_username}"
    seen_ids.add(f"instagram-{ig_id}")
    discovered.append(
        {
            "id": f"instagram-{ig_id}",
            "platform": "instagram",
            "account_name": handle,
            "channel_id": ig_id,
            "mode": "live_oauth",
            "credentials_json": {
                "access_token": long_user_token,
                "page_access_token": page_token,
                "ig_user_id": ig_id,
                "ig_username": ig_username,
                "page_id": page_id,
                "page_name": page_name,
                "expires_in": expires_in,
                "graph_version": META_GRAPH_VERSION,
            },
        }
    )


def _collect_meta_pages_into_accounts(
    pages: list[dict[str, Any]],
    long_user_token: str,
    expires_in: Any,
    discovered: list[dict[str, Any]],
    seen_ids: set[str],
) -> None:
    """Normalize Facebook Page nodes and their linked Instagram accounts into social_accounts payloads."""
    for page in pages or []:
        page_id = str(page.get("id") or "")
        page_name = page.get("name") or f"Facebook Page {page_id}"
        page_token = page.get("access_token") or long_user_token
        if page_id and f"facebook-{page_id}" not in seen_ids:
            seen_ids.add(f"facebook-{page_id}")
            discovered.append(
                {
                    "id": f"facebook-{page_id}",
                    "platform": "facebook",
                    "account_name": page_name,
                    "channel_id": page_id,
                    "mode": "live_oauth",
                    "credentials_json": {
                        "access_token": page_token,
                        "user_access_token": long_user_token,
                        "page_id": page_id,
                        "page_name": page_name,
                        "expires_in": expires_in,
                        "graph_version": META_GRAPH_VERSION,
                    },
                }
            )

        for ig_key in ("instagram_business_account", "connected_instagram_account"):
            ig_info = page.get(ig_key)
            if isinstance(ig_info, dict) and ig_info.get("id"):
                _append_instagram_account(
                    ig_info,
                    page_id=page_id,
                    page_name=page_name,
                    page_token=page_token,
                    long_user_token=long_user_token,
                    expires_in=expires_in,
                    discovered=discovered,
                    seen_ids=seen_ids,
                )


def _inspect_meta_token_assets(long_user_token: str, creds: dict[str, Any]) -> dict[str, Any]:
    """Inspect granted/declined permissions and granular target_ids on a Meta User Access Token."""
    diag: dict[str, Any] = {"user_name": None, "granted": [], "declined": [], "target_ids": []}
    try:
        me = _meta_graph_request(
            "GET",
            f"https://graph.facebook.com/{META_GRAPH_VERSION}/me",
            params={"fields": "id,name", "access_token": long_user_token},
        )
        diag["user_name"] = me.get("name")
    except Exception:
        pass

    try:
        perms = _meta_graph_request(
            "GET",
            f"https://graph.facebook.com/{META_GRAPH_VERSION}/me/permissions",
            params={"access_token": long_user_token},
        )
        for p in perms.get("data", []):
            perm_name = p.get("permission")
            if p.get("status") == "granted" and perm_name:
                diag["granted"].append(perm_name)
            elif perm_name:
                diag["declined"].append(perm_name)
    except Exception:
        pass

    try:
        app_token = f"{creds['app_id']}|{creds['app_secret']}"
        dbg = _meta_graph_request(
            "GET",
            f"https://graph.facebook.com/{META_GRAPH_VERSION}/debug_token",
            params={"input_token": long_user_token, "access_token": app_token},
        )
        data = dbg.get("data") or {}
        seen_tids: set[str] = set()
        for gs in data.get("granular_scopes", []):
            for tid in gs.get("target_ids", []) or []:
                tid_str = str(tid)
                if tid_str and tid_str not in seen_tids:
                    seen_tids.add(tid_str)
                    diag["target_ids"].append(tid_str)
    except Exception:
        pass

    return diag


def _parse_credentials_json(account: dict[str, Any] | None) -> dict[str, Any]:
    """Safely parse credentials_json from a social_accounts DB row."""
    if not account:
        return {}
    raw = account.get("credentials_json")
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _get_video_duration(video_path: Path) -> float:
    """Return video duration in seconds using ffprobe."""
    try:
        res = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        return float(res.stdout.strip())
    except Exception as exc:
        logger.warning(f"Could not read duration for {video_path.name}: {exc}")
        return 0.0


def _mp4_has_faststart(video_path: Path) -> bool:
    """Return True if the MP4 'moov' atom appears before the 'mdat' atom."""
    try:
        size = video_path.stat().st_size
        pos = 0
        moov_pos: int | None = None
        mdat_pos: int | None = None
        with video_path.open("rb") as f:
            while pos + 8 <= size:
                f.seek(pos)
                hdr = f.read(8)
                if len(hdr) < 8:
                    break
                box_size, box_type = struct.unpack(">I4s", hdr)
                if box_size == 1 and pos + 16 <= size:
                    box_size = struct.unpack(">Q", f.read(8))[0]
                elif box_size == 0:
                    box_size = size - pos
                if box_type == b"moov" and moov_pos is None:
                    moov_pos = pos
                elif box_type == b"mdat" and mdat_pos is None:
                    mdat_pos = pos
                if box_size < 8:
                    break
                pos += box_size
        return moov_pos is not None and (mdat_pos is None or moov_pos < mdat_pos)
    except Exception as exc:
        logger.debug(f"Could not inspect MP4 atoms for {video_path.name}: {exc}")
        return False


@contextlib.contextmanager
def _prepare_meta_upload_file(
    video_path: Path,
    force_reencode: bool = False,
    max_duration: float | None = None,
) -> Iterator[Path]:
    """Yield a Meta Reels-compliant MP4 (+faststart, <=3.0 Mbps, optional max_duration trim) in a temp dir."""
    file_size = video_path.stat().st_size
    needs_faststart = not _mp4_has_faststart(video_path)
    needs_shrink = file_size > 16 * 1024 * 1024
    curr_duration = _get_video_duration(video_path)
    needs_trim = bool(max_duration and curr_duration > (max_duration + 0.2))

    if not force_reencode and not needs_faststart and not needs_shrink and not needs_trim:
        yield video_path
        return

    with tempfile.TemporaryDirectory(prefix="meta_reels_") as tmpdir:
        out_path = Path(tmpdir) / f"meta_{video_path.stem}.mp4"
        if not force_reencode and not needs_shrink and not needs_trim:
            logger.info(f"Applying faststart moov remux for {video_path.name} before Meta upload...")
            remux = subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-i", str(video_path), "-c", "copy", "-movflags", "+faststart", str(out_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            if remux.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
                yield out_path
                return

        logger.info(
            f"Preparing Meta Reels-compliant MP4 for {video_path.name} "
            f"(size={file_size:,}, duration={curr_duration:.1f}s, trim={needs_trim}, force_reencode={force_reencode})..."
        )
        ffmpeg_cmd = ["ffmpeg", "-y", "-v", "error", "-fflags", "+genpts"]
        if needs_trim and max_duration:
            ffmpeg_cmd.extend(["-ss", "0", "-t", f"{max_duration:.2f}"])
        ffmpeg_cmd.extend([
            "-i", str(video_path),
            "-c:v", "libx264", "-preset", "fast",
            "-crf", "23", "-maxrate", "3000k", "-bufsize", "6000k",
            "-pix_fmt", "yuv420p", "-r", "30",
        ])
        if needs_trim and max_duration:
            fade_start = max(0.0, max_duration - 0.5)
            ffmpeg_cmd.extend(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "128k", "-af", f"afade=t=out:st={fade_start:.2f}:d=0.5"])
        else:
            ffmpeg_cmd.extend(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "128k"])
        ffmpeg_cmd.extend(["-movflags", "+faststart", str(out_path)])

        transcode = subprocess.run(
            ffmpeg_cmd,
            capture_output=True,
            text=True,
            check=False,
        )
        if transcode.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
            logger.info(
                f"Prepared Meta MP4 {out_path.name}: {out_path.stat().st_size:,} bytes (down from {file_size:,} bytes)."
            )
            yield out_path
            return

        logger.warning(f"FFmpeg Meta prep failed ({transcode.stderr[-250:]}); falling back to original file.")
        yield video_path


def _upload_binary_to_rupload(upload_url: str, access_token: str, video_path: Path) -> dict[str, Any]:
    """Stream a local MP4 binary directly to Meta's rupload.facebook.com endpoint."""
    file_size = video_path.stat().st_size
    headers = {
        "Authorization": f"OAuth {access_token}",
        "offset": "0",
        "file_size": str(file_size),
        "Content-Type": "application/octet-stream",
    }
    parsed_uri = urllib.parse.urlparse(upload_url)
    logger.info(
        f"Streaming {file_size:,} bytes from {video_path.name} to {parsed_uri.netloc}{parsed_uri.path}..."
    )
    with video_path.open("rb") as video_file:
        return _meta_graph_request(
            "POST",
            upload_url,
            timeout=300,
            headers=headers,
            data=video_file,
        )


def _create_and_upload_ig_reels_container(
    graph_version: str,
    ig_user_id: str,
    access_token: str,
    caption: str,
    upload_path: Path,
) -> str:
    """Create an Instagram REELS resumable container, upload binary bytes, and return container_id."""
    init_res = _meta_graph_request(
        "POST",
        f"https://graph.facebook.com/{graph_version}/{ig_user_id}/media",
        data={
            "media_type": "REELS",
            "upload_type": "resumable",
            "caption": (caption or "")[:2200],
            "share_to_feed": "true",
            "access_token": access_token,
        },
    )
    container_id = str(init_res["id"])
    upload_uri = init_res.get("uri") or f"https://rupload.facebook.com/ig-api-upload/{graph_version}/{container_id}"

    try:
        _upload_binary_to_rupload(upload_uri, access_token, upload_path)
    except Exception as upload_exc:
        try:
            st = _meta_graph_request(
                "GET",
                f"https://graph.facebook.com/{graph_version}/{container_id}",
                params={"fields": "status_code,status", "access_token": access_token},
            )
            logger.warning(f"IG container {container_id} status after rupload failure: {st}")
        except Exception:
            pass
        raise upload_exc

    return container_id


def upload_to_instagram_reels(
    video_path: Path,
    caption: str,
    account: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Upload vertical clip to Instagram Reels via live Meta Graph API Resumable Upload (or sandbox fallback)."""
    if not video_path.exists():
        raise FileNotFoundError(f"Video file does not exist at {video_path}")

    if account and account.get("mode") == "live_oauth":
        creds = _parse_credentials_json(account)
        access_token = creds.get("access_token")
        ig_user_id = creds.get("ig_user_id") or account.get("channel_id")
        graph_version = creds.get("graph_version") or META_GRAPH_VERSION
        if not access_token or not ig_user_id:
            raise RuntimeError(
                "Connected Instagram account is missing OAuth credentials. Please reconnect Meta OAuth."
            )

        orig_duration = _get_video_duration(video_path)
        logger.info(
            f"Starting LIVE Instagram Reels resumable upload for {video_path.name} "
            f"(IG {ig_user_id}, duration={orig_duration:.1f}s)..."
        )
        container_id: str | None = None
        last_exc: Exception | None = None
        # Meta's Instagram Graph API rupload endpoint has a strict server-side ingestion ceiling
        # at ~38s. For clips longer than 38s, start directly with a 35s high-retention cut (with
        # smooth audio fade), with a 30s fallback if Meta ever hiccups.
        durations: list[float | None] = [35.0, 30.0] if orig_duration > 38.0 else [None, 35.0]
        for attempt, target_dur in enumerate(durations, start=1):
            with _prepare_meta_upload_file(
                video_path,
                force_reencode=(attempt > 1 or bool(target_dur)),
                max_duration=target_dur,
            ) as upload_path:
                try:
                    container_id = _create_and_upload_ig_reels_container(
                        graph_version=graph_version,
                        ig_user_id=str(ig_user_id),
                        access_token=access_token,
                        caption=caption,
                        upload_path=upload_path,
                    )
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
                    if attempt < len(durations) and ("ProcessingFailedError" in str(exc) or "400" in str(exc)):
                        logger.warning(
                            f"Instagram rupload returned error on attempt {attempt} ({exc}); "
                            f"retrying with fresh container and {durations[attempt]}s normalized cut..."
                        )
                        time.sleep(2)
                        continue
                    raise

        if last_exc or not container_id:
            raise last_exc or RuntimeError("Failed to upload Instagram Reels media container.")

        # Step 3: Poll container status until Meta finishes ingestion
        status_code = "IN_PROGRESS"
        for _ in range(60):
            status_res = _meta_graph_request(
                "GET",
                f"https://graph.facebook.com/{graph_version}/{container_id}",
                params={"fields": "status_code,status", "access_token": access_token},
            )
            status_code = str(status_res.get("status_code") or "").upper()
            if status_code == "FINISHED":
                break
            if status_code in {"ERROR", "EXPIRED"}:
                raise RuntimeError(
                    f"Instagram media container failed ({status_code}): {status_res.get('status') or status_res}"
                )
            time.sleep(3)

        if status_code != "FINISHED":
            raise RuntimeError(
                f"Instagram media processing timed out in state '{status_code}' (container {container_id})."
            )

        # Step 4: Publish container
        pub_res = _meta_graph_request(
            "POST",
            f"https://graph.facebook.com/{graph_version}/{ig_user_id}/media_publish",
            data={"creation_id": container_id, "access_token": access_token},
        )
        media_id = str(pub_res["id"])

        # Step 5: Fetch public Reel permalink
        permalink = f"https://www.instagram.com/reel/{media_id}/"
        try:
            link_res = _meta_graph_request(
                "GET",
                f"https://graph.facebook.com/{graph_version}/{media_id}",
                params={"fields": "permalink", "access_token": access_token},
            )
            if link_res.get("permalink"):
                permalink = str(link_res["permalink"])
        except Exception as exc:
            logger.warning(f"Could not fetch Instagram permalink for media {media_id}: {exc}")

        logger.info(f"LIVE Instagram Reel published! URL: {permalink}")
        return {
            "platform_post_id": media_id,
            "platform_url": permalink,
            "mode": "live_oauth",
        }

    logger.info(f"[Sandbox] Simulating Instagram Reels upload for {video_path.name}")
    time.sleep(0.4)
    short_code = uuid.uuid4().hex[:11]
    return {
        "platform_post_id": f"ig_{short_code}",
        "platform_url": f"https://instagram.com/reel/{short_code}",
        "mode": "sandbox",
    }


def upload_to_facebook_reels(
    video_path: Path,
    caption: str,
    title: str = "",
    account: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Upload vertical clip to Facebook Page Reels via live Meta Graph API Resumable Upload (or sandbox fallback)."""
    if not video_path.exists():
        raise FileNotFoundError(f"Video file does not exist at {video_path}")

    if account and account.get("mode") == "live_oauth":
        creds = _parse_credentials_json(account)
        page_token = creds.get("access_token")
        page_id = creds.get("page_id") or account.get("channel_id")
        graph_version = creds.get("graph_version") or META_GRAPH_VERSION
        if not page_token or not page_id:
            raise RuntimeError(
                "Connected Facebook Page is missing OAuth credentials. Please reconnect Meta OAuth."
            )

        logger.info(f"Starting LIVE Facebook Page Reels upload for {video_path.name} (Page {page_id})...")
        try:
            # Step 1: Initialize Reels upload session
            start_res = _meta_graph_request(
                "POST",
                f"https://graph.facebook.com/{graph_version}/{page_id}/video_reels",
                data={"upload_phase": "start", "access_token": page_token},
            )
            video_id = str(start_res["video_id"])
            upload_url = start_res.get("upload_url") or f"https://rupload.facebook.com/video-upload/{graph_version}/{video_id}"

            # Step 2: Stream local MP4 binary directly to rupload (ensuring +faststart / Meta-safe bitrate)
            with _prepare_meta_upload_file(video_path) as upload_path:
                _upload_binary_to_rupload(upload_url, page_token, upload_path)

            # Step 3: Finish & publish Reel to Page
            _meta_graph_request(
                "POST",
                f"https://graph.facebook.com/{graph_version}/{page_id}/video_reels",
                data={
                    "upload_phase": "finish",
                    "video_id": video_id,
                    "video_state": "PUBLISHED",
                    "description": (caption or title or "")[:5000],
                    "title": (title or "")[:255],
                    "access_token": page_token,
                },
            )
        except RuntimeError as exc:
            err_str = str(exc)
            if "pages_manage_posts" in err_str or "(200)" in err_str:
                raise RuntimeError(
                    f"{err_str} — Ensure the 'Manage everything on your Page' use case (pages_manage_posts) "
                    "is enabled on your Meta App and included in META_SCOPES in .env."
                ) from exc
            raise

        permalink = f"https://www.facebook.com/reel/{video_id}"
        try:
            link_res = _meta_graph_request(
                "GET",
                f"https://graph.facebook.com/{graph_version}/{video_id}",
                params={"fields": "permalink_url", "access_token": page_token},
            )
            if link_res.get("permalink_url"):
                raw_link = str(link_res["permalink_url"]).strip()
                permalink = (
                    raw_link
                    if raw_link.startswith(("http://", "https://"))
                    else f"https://www.facebook.com/{raw_link.lstrip('/')}"
                )
        except Exception as exc:
            logger.warning(f"Could not fetch Facebook Reel permalink for video {video_id}: {exc}")

        logger.info(f"LIVE Facebook Page Reel published! URL: {permalink}")
        return {
            "platform_post_id": video_id,
            "platform_url": permalink,
            "mode": "live_oauth",
        }

    logger.info(f"[Sandbox] Simulating Facebook Reels upload for {video_path.name}")
    time.sleep(0.4)
    short_code = uuid.uuid4().hex[:11]
    return {
        "platform_post_id": f"fb_{short_code}",
        "platform_url": f"https://facebook.com/reel/{short_code}",
        "mode": "sandbox",
    }


# -----------------------------------------------------------------------------
# TikTok Login Kit v2 OAuth + Content Posting API v2 Helpers
# -----------------------------------------------------------------------------
def get_tiktok_secret_path() -> Path | None:
    """Locate tiktok_secret.json in backend/ or project root."""
    custom = _read_fresh_env_map().get("TIKTOK_SECRET_FILE")
    return _locate_secret_file(custom, "tiktok_secret.json")


def get_tiktok_credentials() -> dict[str, Any]:
    """Load TikTok Client Key, Client Secret, and redirect URI from .env or tiktok_secret.json."""
    env_map = _read_fresh_env_map()
    client_key = env_map.get("TIKTOK_CLIENT_KEY")
    client_secret = env_map.get("TIKTOK_CLIENT_SECRET")
    redirect_uri = env_map.get("TIKTOK_REDIRECT_URI")
    post_mode = (env_map.get("TIKTOK_POST_MODE") or "auto").strip().lower()
    use_pkce = str(env_map.get("TIKTOK_USE_PKCE") or "").strip().lower() in {"1", "true", "yes"}
    source: str | None = "env" if (client_key and client_secret) else None

    secret_path = get_tiktok_secret_path()
    if secret_path:
        try:
            raw = json.loads(secret_path.read_text(encoding="utf-8"))
            payload = raw.get("web") if isinstance(raw.get("web"), dict) else raw
            json_key = (
                payload.get("client_key")
                or payload.get("TIKTOK_CLIENT_KEY")
                or payload.get("app_id")
                or payload.get("client_id")
            )
            json_secret = (
                payload.get("client_secret")
                or payload.get("TIKTOK_CLIENT_SECRET")
                or payload.get("app_secret")
            )
            json_redirect = payload.get("redirect_uri") or payload.get("TIKTOK_REDIRECT_URI")
            if not client_key and json_key and not _is_placeholder_value(str(json_key)):
                client_key = str(json_key).strip()
            if not client_secret and json_secret and not _is_placeholder_value(str(json_secret)):
                client_secret = str(json_secret).strip()
            if not redirect_uri and json_redirect and not _is_placeholder_value(str(json_redirect)):
                redirect_uri = str(json_redirect).strip()
            if not source and client_key and client_secret:
                source = str(secret_path)
        except Exception as exc:
            logger.warning(f"Failed reading TikTok secret file {secret_path}: {exc}")

    configured = not _is_placeholder_value(client_key) and not _is_placeholder_value(client_secret)
    return {
        "client_key": client_key if not _is_placeholder_value(client_key) else None,
        "client_secret": client_secret if not _is_placeholder_value(client_secret) else None,
        "redirect_uri": redirect_uri if not _is_placeholder_value(redirect_uri) else None,
        "post_mode": post_mode if post_mode in {"auto", "inbox", "direct"} else "auto",
        "use_pkce": use_pkce,
        "configured": configured,
        "source": source if configured else None,
        "secret_file": str(secret_path)
        if secret_path
        else str(Path(__file__).resolve().parent.parent / "tiktok_secret.json"),
    }


def _get_tiktok_scopes() -> list[str]:
    """Return TikTok OAuth scopes, honoring optional TIKTOK_SCOPES override."""
    raw = _read_fresh_env_map().get("TIKTOK_SCOPES")
    if raw:
        parsed = [s.strip() for s in raw.replace(" ", ",").split(",") if s.strip()]
        if parsed:
            return parsed
    return list(DEFAULT_TIKTOK_SCOPES)


def _tiktok_api_request(method: str, url: str, timeout: int = 30, **kwargs: Any) -> dict[str, Any]:
    """Execute a TikTok Open API v2 HTTP request and raise clear errors on failure."""
    resp = requests.request(method, url, timeout=timeout, **kwargs)
    try:
        payload = resp.json()
    except Exception:
        payload = {"raw_text": resp.text}

    if isinstance(payload, dict):
        err = payload.get("error")
        if isinstance(err, dict):
            err_code = str(err.get("code") or "")
            if err_code and err_code != "ok":
                err_msg = err.get("message") or payload.get("error_description") or str(payload)
                raise RuntimeError(f"TikTok API error ({err_code}): {err_msg}")
        elif isinstance(err, str) and err and err != "ok":
            err_desc = payload.get("error_description") or payload.get("message") or err
            raise RuntimeError(f"TikTok API error ({err}): {err_desc}")

    if resp.status_code >= 400:
        detail = (
            payload.get("error_description") or payload.get("message") or str(payload)
            if isinstance(payload, dict)
            else str(payload)
        )
        raise RuntimeError(f"TikTok API HTTP {resp.status_code}: {detail}")

    return payload if isinstance(payload, dict) else {"data": payload}


def get_tiktok_oauth_url(
    redirect_uri: str | None = None,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Generate the TikTok Login Kit v2 OAuth 2.0 authorization URL."""
    creds = get_tiktok_credentials()
    effective_redirect = creds.get("redirect_uri") or redirect_uri or DEFAULT_TIKTOK_REDIRECT_URI

    if not creds["configured"]:
        return {
            "mode": "unconfigured",
            "url": "",
            "auth_url": "",
            "redirect_uri": effective_redirect,
            "message": (
                "TikTok Client Key/Secret are not configured yet. Paste your Client Key and Client Secret "
                "into backend/tiktok_secret.json or set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in .env."
            ),
        }

    state = f"tt_{uuid.uuid4().hex}"
    code_verifier: str | None = None
    oauth_params: dict[str, Any] = {
        "client_key": creds["client_key"],
        "scope": ",".join(_get_tiktok_scopes()),
        "response_type": "code",
        "redirect_uri": effective_redirect,
        "state": state,
    }

    if creds.get("use_pkce"):
        code_verifier = secrets.token_urlsafe(64)[:96]
        # TikTok Login Kit PKCE expects lowercase hex SHA-256 of code_verifier
        oauth_params["code_challenge"] = hashlib.sha256(code_verifier.encode("utf-8")).hexdigest()
        oauth_params["code_challenge_method"] = "S256"

    _OAUTH_FLOW_CACHE[state] = {
        "code_verifier": code_verifier,
        "redirect_uri": effective_redirect,
        "created_at": time.time(),
    }
    try:
        save_oauth_state(
            state=state,
            code_verifier=code_verifier,
            redirect_uri=effective_redirect,
            db_path=db_path,
        )
    except Exception as exc:
        logger.warning(f"Could not persist TikTok OAuth state to SQLite: {exc}")

    auth_url = f"{TIKTOK_AUTH_URL}?{urllib.parse.urlencode(oauth_params)}"
    warning = None
    if not effective_redirect.lower().startswith("https://"):
        warning = (
            f"TikTok redirect_uri is '{effective_redirect}'. TikTok Developer Portal requires an https:// "
            "Redirect URI (e.g. via `ngrok http 8000` + TIKTOK_REDIRECT_URI in .env)."
        )
        logger.warning(warning)

    logger.info(f"Generated live TikTok OAuth URL (state: {state[:10]}..., redirect: {effective_redirect})")
    return {
        "mode": "live_oauth",
        "url": auth_url,
        "auth_url": auth_url,
        "state": state,
        "redirect_uri": effective_redirect,
        "warning": warning,
        "message": warning or "Live TikTok Login Kit v2 OAuth consent URL generated.",
    }


def _extract_tiktok_token_fields(payload: dict[str, Any]) -> dict[str, Any]:
    """Normalize TikTok /v2/oauth/token/ payload across flat and nested data schemas."""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    raw_scope = data.get("scope") or ""
    if isinstance(raw_scope, list):
        scopes = [str(s).strip() for s in raw_scope if str(s).strip()]
    else:
        scopes = [s.strip() for s in str(raw_scope).replace(" ", ",").split(",") if s.strip()]
    expires_in = int(data.get("expires_in") or 86400)
    return {
        "access_token": data.get("access_token"),
        "refresh_token": data.get("refresh_token"),
        "open_id": data.get("open_id"),
        "scope": scopes,
        "token_type": data.get("token_type", "Bearer"),
        "expires_in": expires_in,
        "refresh_expires_in": int(data.get("refresh_expires_in") or 31536000),
        "expires_at": int(time.time()) + expires_in,
    }


def exchange_tiktok_oauth_code(
    code: str,
    redirect_uri: str | None = None,
    state: str | None = None,
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Exchange a TikTok OAuth authorization code for tokens and creator profile."""
    creds = get_tiktok_credentials()
    if not creds["configured"]:
        raise RuntimeError(
            "TikTok credentials are missing. Configure TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET in .env or backend/tiktok_secret.json."
        )

    effective_redirect = creds.get("redirect_uri") or redirect_uri or DEFAULT_TIKTOK_REDIRECT_URI
    code_verifier: str | None = None
    if state:
        state_info = _OAUTH_FLOW_CACHE.pop(state, None)
        db_state = consume_oauth_state(state, db_path=db_path)
        if not state_info:
            state_info = db_state
        if not state_info:
            raise ValueError("Invalid or expired TikTok OAuth state. Please try connecting again.")
        if state_info.get("redirect_uri"):
            effective_redirect = state_info["redirect_uri"]
        code_verifier = state_info.get("code_verifier")

    form_data: dict[str, Any] = {
        "client_key": creds["client_key"],
        "client_secret": creds["client_secret"],
        "code": code,
        "grant_type": "authorization_code",
        "redirect_uri": effective_redirect,
    }
    if code_verifier:
        form_data["code_verifier"] = code_verifier

    token_resp = _tiktok_api_request(
        "POST",
        f"{TIKTOK_API_BASE}/v2/oauth/token/",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data=form_data,
    )
    token_fields = _extract_tiktok_token_fields(token_resp)
    access_token = token_fields.get("access_token")
    open_id = token_fields.get("open_id")
    if not access_token or not open_id:
        raise RuntimeError(f"TikTok OAuth token exchange returned incomplete response: {token_resp}")

    # Fetch creator display name & avatar when user.info.basic is granted
    user_info: dict[str, Any] = {}
    if "user.info.basic" in (token_fields.get("scope") or []) or not token_fields.get("scope"):
        try:
            info_resp = _tiktok_api_request(
                "GET",
                f"{TIKTOK_API_BASE}/v2/user/info/",
                headers={"Authorization": f"Bearer {access_token}"},
                params={"fields": "open_id,union_id,avatar_url,display_name"},
            )
            user_info = (info_resp.get("data") or {}).get("user") or {}
        except Exception as exc:
            logger.warning(f"TikTok /v2/user/info/ lookup skipped: {exc}")

    display_name = (user_info.get("display_name") or f"TikTok Creator ({str(open_id)[:8]})").strip()
    stored_creds = {
        **token_fields,
        "open_id": str(open_id),
        "union_id": user_info.get("union_id"),
        "display_name": display_name,
        "avatar_url": user_info.get("avatar_url"),
    }

    return {
        "id": f"tiktok-{open_id}",
        "platform": "tiktok",
        "account_name": display_name,
        "channel_id": str(open_id),
        "mode": "live_oauth",
        "credentials_json": json.dumps(stored_creds),
    }


def _refresh_tiktok_token_if_needed(
    account: dict[str, Any],
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Refresh a TikTok OAuth access token when expired or expiring within 5 minutes."""
    creds_data = _parse_credentials_json(account)
    access_token = creds_data.get("access_token")
    refresh_token = creds_data.get("refresh_token")
    expires_at = float(creds_data.get("expires_at") or 0)

    if access_token and expires_at > time.time() + 300:
        return creds_data

    if not refresh_token:
        if access_token:
            return creds_data
        raise RuntimeError("Connected TikTok account is missing an access token. Please reconnect TikTok.")

    app_creds = get_tiktok_credentials()
    if not app_creds["configured"]:
        raise RuntimeError("TikTok app credentials are missing in .env / backend/tiktok_secret.json.")

    logger.info(f"Refreshing expiring TikTok OAuth access token for account {account.get('account_name')}...")
    try:
        token_resp = _tiktok_api_request(
            "POST",
            f"{TIKTOK_API_BASE}/v2/oauth/token/",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data={
                "client_key": app_creds["client_key"],
                "client_secret": app_creds["client_secret"],
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
        )
    except Exception as exc:
        raise RuntimeError(f"TikTok token refresh failed ({exc}). Please reconnect your TikTok account.") from exc

    refreshed = _extract_tiktok_token_fields(token_resp)
    if not refreshed.get("access_token"):
        raise RuntimeError("TikTok token refresh returned no access_token. Please reconnect TikTok.")

    updated = {
        **creds_data,
        "access_token": refreshed["access_token"],
        "refresh_token": refreshed.get("refresh_token") or refresh_token,
        "expires_in": refreshed["expires_in"],
        "refresh_expires_in": refreshed.get("refresh_expires_in") or creds_data.get("refresh_expires_in"),
        "expires_at": refreshed["expires_at"],
        "scope": refreshed.get("scope") or creds_data.get("scope") or [],
    }
    try:
        upsert_social_account(
            {
                "id": account["id"],
                "platform": account.get("platform", "tiktok"),
                "account_name": account.get("account_name", updated.get("display_name", "TikTok Creator")),
                "channel_id": account.get("channel_id") or updated.get("open_id"),
                "mode": "live_oauth",
                "credentials_json": updated,
            },
            db_path=db_path,
        )
    except Exception as exc:
        logger.warning(f"Could not persist refreshed TikTok token: {exc}")
    return updated


@contextlib.contextmanager
def _ensure_faststart_mp4(video_path: Path) -> Iterator[Path]:
    """Yield a +faststart MP4 path for smooth streaming uploads (no quality loss)."""
    if _mp4_has_faststart(video_path):
        yield video_path
        return

    with tempfile.TemporaryDirectory(prefix="tiktok_faststart_") as tmpdir:
        out_path = Path(tmpdir) / f"tt_{video_path.stem}.mp4"
        logger.info(f"Applying faststart moov remux for {video_path.name} before TikTok upload...")
        remux = subprocess.run(
            ["ffmpeg", "-y", "-i", str(video_path), "-c", "copy", "-movflags", "+faststart", str(out_path)],
            capture_output=True,
            text=True,
        )
        if remux.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
            yield out_path
        else:
            yield video_path


def _compute_tiktok_chunks(file_size: int) -> tuple[int, list[tuple[int, int]]]:
    """Compute TikTok Content Posting API v2 FILE_UPLOAD chunk_size and inclusive byte ranges."""
    if file_size <= 0:
        raise ValueError("Cannot upload empty video file to TikTok.")
    single_chunk_limit = 64 * 1024 * 1024
    if file_size <= single_chunk_limit:
        return file_size, [(0, file_size - 1)]

    chunk_size = 10 * 1024 * 1024
    total_chunks = file_size // chunk_size
    ranges: list[tuple[int, int]] = []
    for idx in range(total_chunks):
        start = idx * chunk_size
        end = (file_size - 1) if (idx == total_chunks - 1) else ((idx + 1) * chunk_size - 1)
        ranges.append((start, end))
    return chunk_size, ranges


def _upload_tiktok_chunks(
    upload_url: str,
    video_path: Path,
    chunks: list[tuple[int, int]],
    total_size: int,
) -> None:
    """Upload MP4 bytes to TikTok's pre-signed upload_url using Content-Range."""
    with video_path.open("rb") as f:
        for idx, (start, end) in enumerate(chunks, start=1):
            length = end - start + 1
            f.seek(start)
            payload = f.read(length)
            if len(payload) != length:
                raise IOError(f"Short read preparing TikTok chunk {idx}/{len(chunks)}")

            headers = {
                "Content-Type": "video/mp4",
                "Content-Length": str(length),
                "Content-Range": f"bytes {start}-{end}/{total_size}",
            }
            logger.info(
                f"Uploading TikTok chunk {idx}/{len(chunks)} (bytes {start}-{end}/{total_size})..."
            )
            resp = requests.put(upload_url, headers=headers, data=payload, timeout=300)
            if resp.status_code >= 400:
                raise RuntimeError(
                    f"TikTok media PUT failed at chunk {idx}/{len(chunks)} (HTTP {resp.status_code}): {resp.text[:300]}"
                )


def _poll_tiktok_publish_status(access_token: str, publish_id: str) -> dict[str, Any]:
    """Poll TikTok /v2/post/publish/status/fetch/ until upload processing completes."""
    status_url = f"{TIKTOK_API_BASE}/v2/post/publish/status/fetch/"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json; charset=UTF-8",
    }
    last_status = "PROCESSING_UPLOAD"
    for attempt in range(30):
        resp = _tiktok_api_request("POST", status_url, headers=headers, json={"publish_id": publish_id})
        data = resp.get("data") or {}
        last_status = str(data.get("status") or "").upper()
        if last_status in {"PUBLISH_COMPLETE", "SEND_TO_USER_INBOX"}:
            return data
        if last_status == "FAILED":
            reason = data.get("fail_reason") or data
            raise RuntimeError(f"TikTok publish processing failed ({publish_id}): {reason}")
        if attempt < 29:
            time.sleep(3)
    return {"status": last_status, "publish_id": publish_id}


def upload_to_tiktok(
    video_path: Path,
    caption: str,
    account: dict[str, Any] | None = None,
    privacy_status: str = "public",
    db_path: Path | str = DEFAULT_DB_PATH,
) -> dict[str, str]:
    """Upload vertical clip to TikTok (Live OAuth 2.0 Content Posting API v2 or Sandbox simulation)."""
    if not video_path.exists():
        raise FileNotFoundError(f"Video file does not exist at {video_path}")

    if account and account.get("mode") == "live_oauth":
        creds_data = _refresh_tiktok_token_if_needed(account, db_path=db_path)
        access_token = creds_data.get("access_token")
        if not access_token:
            raise RuntimeError("Connected TikTok account is missing an access_token. Please reconnect TikTok.")

        granted_scopes = set(creds_data.get("scope") or [])
        post_mode = get_tiktok_credentials()["post_mode"]
        use_direct = post_mode == "direct" or (post_mode != "inbox" and "video.publish" in granted_scopes)

        auth_headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
        }

        with _ensure_faststart_mp4(video_path) as upload_file:
            file_size = upload_file.stat().st_size
            chunk_size, chunks = _compute_tiktok_chunks(file_size)
            source_info = {
                "source": "FILE_UPLOAD",
                "video_size": file_size,
                "chunk_size": chunk_size,
                "total_chunk_count": len(chunks),
            }

            if use_direct:
                logger.info(
                    f"Starting LIVE TikTok Direct Post for {video_path.name} ({account.get('account_name')})..."
                )
                privacy_map = {
                    "public": "PUBLIC_TO_EVERYONE",
                    "unlisted": "MUTUAL_FOLLOW_FRIENDS",
                    "private": "SELF_ONLY",
                }
                desired_privacy = privacy_map.get(privacy_status.lower(), "PUBLIC_TO_EVERYONE")
                try:
                    creator_resp = _tiktok_api_request(
                        "POST",
                        f"{TIKTOK_API_BASE}/v2/post/publish/creator_info/query/",
                        headers=auth_headers,
                    )
                    allowed_priv = (creator_resp.get("data") or {}).get("privacy_level_options") or []
                    if allowed_priv and desired_privacy not in allowed_priv:
                        desired_privacy = "SELF_ONLY" if "SELF_ONLY" in allowed_priv else allowed_priv[0]
                except Exception as exc:
                    logger.warning(f"TikTok creator_info/query failed ({exc}); proceeding cleanly.")

                def _init_direct(priv: str) -> dict[str, Any]:
                    return _tiktok_api_request(
                        "POST",
                        f"{TIKTOK_API_BASE}/v2/post/publish/video/init/",
                        headers=auth_headers,
                        json={
                            "post_info": {
                                "title": (caption or "")[:2200],
                                "privacy_level": priv,
                                "disable_duet": False,
                                "disable_comment": False,
                                "disable_stitch": False,
                            },
                            "source_info": source_info,
                        },
                    )

                try:
                    init_resp = _init_direct(desired_privacy)
                except RuntimeError as exc:
                    if "unaudited_client_can_only_post_to_private_accounts" in str(exc) and desired_privacy != "SELF_ONLY":
                        logger.info("TikTok app is unaudited/Sandbox; retrying Direct Post with SELF_ONLY privacy...")
                        init_resp = _init_direct("SELF_ONLY")
                    else:
                        raise
            else:
                logger.info(
                    f"Starting LIVE TikTok Inbox/Drafts upload for {video_path.name} ({account.get('account_name')})..."
                )
                init_resp = _tiktok_api_request(
                    "POST",
                    f"{TIKTOK_API_BASE}/v2/post/publish/inbox/video/init/",
                    headers=auth_headers,
                    json={"source_info": source_info},
                )

            init_data = init_resp.get("data") or {}
            publish_id = init_data.get("publish_id")
            upload_url = init_data.get("upload_url")
            if not publish_id or not upload_url:
                raise RuntimeError(f"TikTok init did not return publish_id / upload_url: {init_resp}")

            _upload_tiktok_chunks(upload_url, upload_file, chunks, file_size)
            status_data = _poll_tiktok_publish_status(access_token, publish_id)

        public_ids = status_data.get("publicaly_available_post_id") or []
        final_post_id = str(public_ids[0]) if public_ids else str(publish_id)
        if use_direct and public_ids:
            platform_url = f"https://www.tiktok.com/video/{final_post_id}"
        elif use_direct:
            platform_url = "https://www.tiktok.com/"
        else:
            platform_url = "https://www.tiktok.com/creator-center/upload?from=inbox"

        logger.info(
            f"TikTok upload completed (delivery={'direct' if use_direct else 'inbox'}, "
            f"status={status_data.get('status')}, id={final_post_id})"
        )
        return {
            "platform_post_id": final_post_id,
            "platform_url": platform_url,
            "mode": "live_oauth",
        }

    logger.info(f"[Sandbox] Simulating TikTok video publish for {video_path.name}")
    time.sleep(0.4)
    item_id = str(uuid.uuid4().int)[:19]
    return {
        "platform_post_id": f"tt_{item_id}",
        "platform_url": f"https://www.tiktok.com/@creator/video/{item_id}",
        "mode": "sandbox",
    }


# -----------------------------------------------------------------------------
# Post Execution & Publishing
# -----------------------------------------------------------------------------
def publish_post(
    post_id: str,
    db_path: Path | str = DEFAULT_DB_PATH,
    allow_retry: bool = False,
) -> dict[str, Any]:
    """Execute publishing for a scheduled or immediate post with strict mutual exclusion."""
    # 1. In-memory thread mutex lock
    with _ACTIVE_PUBLISH_LOCK:
        if post_id in _ACTIVE_PUBLISH_POSTS:
            logger.warning(
                f"[Publish Lock] Post {post_id} is already actively being published by another worker thread. "
                "Skipping duplicate execution."
            )
            return get_scheduled_post(post_id, db_path=db_path) or {}
        _ACTIVE_PUBLISH_POSTS.add(post_id)

    try:
        post = get_scheduled_post(post_id, db_path=db_path)
        if not post:
            raise ValueError(f"Post with ID {post_id} not found.")

        if post.get("status") == "published":
            logger.info(f"Post {post_id} is already published ({post.get('platform_url')}). Skipping duplicate upload.")
            return post

        if post.get("status") == "uploading":
            logger.warning(f"Post {post_id} is already marked as 'uploading'. Skipping duplicate execution.")
            return post

        # 2. Atomic database test-and-set claim
        if not claim_post_for_publishing(post_id, allow_retry_failed=allow_retry, db_path=db_path):
            logger.warning(
                f"[DB Lock] Could not acquire atomic publishing claim for post {post_id} "
                f"(current status='{post.get('status')}'). Skipping duplicate execution."
            )
            return get_scheduled_post(post_id, db_path=db_path) or post

        # 3. Fetch clip information
        clip = get_clip(post["clip_id"], db_path=db_path)
        if not clip:
            raise ValueError(f"Clip {post['clip_id']} referenced in post does not exist.")

        # 4. Locate video on disk
        video_path = resolve_video_path(clip["video_url"])
        if not video_path.exists():
            raise FileNotFoundError(
                f"Video asset for clip '{clip.get('title')}' was not found on disk at {video_path}"
            )

        # 5. Locate matching social account if available
        platform = post.get("platform", "youtube_shorts").lower()
        account = None
        if "youtube" in platform:
            base_platform = "youtube"
        elif "instagram" in platform:
            base_platform = "instagram"
        elif "facebook" in platform:
            base_platform = "facebook"
        else:
            base_platform = "tiktok"
        from backend.database import get_social_accounts

        accounts = get_social_accounts(platform=base_platform, db_path=db_path)
        if accounts:
            live_acc = next((a for a in accounts if a.get("mode") == "live_oauth"), None)
            account = live_acc or accounts[0]

        # 4. Dispatch to platform
        tags = post.get("tags") or []
        if isinstance(tags, str):
            try:
                tags = json.loads(tags)
            except Exception:
                tags = [t.strip() for t in tags.split(",") if t.strip()]

        if "youtube" in platform:
            res = upload_to_youtube_shorts(
                video_path=video_path,
                title=post["title"],
                description=post.get("caption", ""),
                tags=tags,
                privacy_status=post.get("privacy_status", "public"),
                account=account,
            )
        elif "instagram" in platform:
            res = upload_to_instagram_reels(
                video_path=video_path,
                caption=post.get("caption", post["title"]),
                account=account,
            )
        elif "facebook" in platform:
            res = upload_to_facebook_reels(
                video_path=video_path,
                caption=post.get("caption", post["title"]),
                title=post["title"],
                account=account,
            )
        elif "tiktok" in platform:
            res = upload_to_tiktok(
                video_path=video_path,
                caption=post.get("caption", post["title"]),
                account=account,
                privacy_status=post.get("privacy_status", "public"),
                db_path=db_path,
            )
        else:
            raise ValueError(f"Unsupported publishing platform: {platform}")

        # 5. Record success
        now_iso = datetime.now(timezone.utc).isoformat()
        updated = update_scheduled_post(
            post_id,
            db_path=db_path,
            status="published",
            platform_post_id=res["platform_post_id"],
            platform_url=res["platform_url"],
            published_at=now_iso,
            error_message=None,
        )
        logger.info(f"Post {post_id} published successfully to {platform}: {res['platform_url']}")
        return updated or {}

    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"
        logger.error(f"Publishing failed for post {post_id}: {err_msg}")
        update_scheduled_post(
            post_id,
            db_path=db_path,
            status="failed",
            error_message=err_msg,
        )
        raise exc
    finally:
        with _ACTIVE_PUBLISH_LOCK:
            _ACTIVE_PUBLISH_POSTS.discard(post_id)


def process_due_posts(db_path: Path | str = DEFAULT_DB_PATH) -> list[dict[str, Any]]:
    """Scan and process all posts scheduled for now or in the past."""
    due = get_due_scheduled_posts(db_path=db_path)
    if not due:
        return []

    logger.info(f"Found {len(due)} due scheduled post(s) to publish.")
    results = []
    for post in due:
        try:
            res = publish_post(post["id"], db_path=db_path)
            results.append(res)
        except Exception as exc:
            logger.error(f"Failed to auto-publish post {post['id']}: {exc}")
    return results


# -----------------------------------------------------------------------------
# Background Scheduler Loop
# -----------------------------------------------------------------------------
def _scheduler_worker(db_path: Path | str, interval_seconds: int) -> None:
    logger.info(f"Social publish scheduler worker started (interval: {interval_seconds}s).")
    while not _scheduler_stop_event.is_set():
        try:
            process_due_posts(db_path)
        except Exception as exc:
            logger.error(f"Error in scheduler tick: {exc}")

        # Sleep with interruption responsiveness
        _scheduler_stop_event.wait(timeout=interval_seconds)
    logger.info("Social publish scheduler worker stopped.")


def start_scheduler_loop(
    db_path: Path | str = DEFAULT_DB_PATH,
    interval_seconds: int = 15,
) -> threading.Thread:
    """Start background scheduler loop thread."""
    global _scheduler_thread, _scheduler_stop_event
    if _scheduler_thread and _scheduler_thread.is_alive():
        return _scheduler_thread

    _scheduler_stop_event.clear()
    _scheduler_thread = threading.Thread(
        target=_scheduler_worker,
        args=(db_path, interval_seconds),
        name="AutoClip-PublishScheduler",
        daemon=True,
    )
    _scheduler_thread.start()
    return _scheduler_thread


def stop_scheduler_loop(timeout: float = 3.0) -> None:
    """Stop background scheduler loop gracefully."""
    global _scheduler_thread, _scheduler_stop_event
    if _scheduler_thread and _scheduler_thread.is_alive():
        _scheduler_stop_event.set()
        _scheduler_thread.join(timeout=timeout)
        _scheduler_thread = None

