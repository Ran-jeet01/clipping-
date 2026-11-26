/**
 * API Service Layer for AI Video Clipping Backend.
 */

export interface EditStats {
  jump_cuts_count: number;
  dead_air_removed_sec: number;
  layout_mode: 'single_tracked' | 'split_screen' | 'podcast_split' | 'podcast_headline' | 'dynamic_zoom' | 'blurred_background' | string;
  segments_count: number;
  dynamic_zooms_count?: number;
  hook_strategy?: string;
  peak_moment?: string;
}

export interface SocialMetadata {
  youtube_title: string;
  youtube_description: string;
  youtube_tags: string[];
  instagram_caption: string;
  tiktok_caption: string;
  hashtags?: string[];
  featured_people?: string[];
  organization_or_channel?: string;
}

export interface PublishedPlatformInfo {
  id: string;
  platform: 'youtube_shorts' | 'instagram_reels' | 'facebook_reels' | 'tiktok' | string;
  platform_url?: string | null;
  published_at?: string | null;
  status: string;
}

export interface Clip {
  id: string;
  job_id: string;
  clip_index: number;
  title: string;
  hook_text: string;
  hook_strategy?: string;
  peak_moment?: string;
  start_time: number;
  end_time: number;
  duration: number;
  virality_score: number;
  reasoning?: string;
  video_url: string;
  preview_url: string;
  subtitles_url?: string;
  file_size_mb?: number;
  edit_stats?: EditStats;
  social_metadata?: SocialMetadata;
  published_platforms?: PublishedPlatformInfo[];
  source_url?: string;
  video_id?: string;
}

export interface SocialAccount {
  id: string;
  platform: 'youtube' | 'instagram' | 'tiktok' | string;
  account_name: string;
  channel_id?: string | null;
  mode: 'live_oauth' | 'sandbox';
  connected_at: string;
  credentials_json?: any;
}

export interface ScheduledPost {
  id: string;
  clip_id: string;
  job_id?: string | null;
  platform: 'youtube_shorts' | 'instagram_reels' | 'tiktok' | string;
  title: string;
  caption?: string | null;
  tags?: string[] | string | null;
  privacy_status: 'public' | 'unlisted' | 'private' | string;
  scheduled_for?: string | null;
  status: 'scheduled' | 'queued' | 'uploading' | 'published' | 'failed' | string;
  platform_post_id?: string | null;
  platform_url?: string | null;
  error_message?: string | null;
  created_at: string;
  published_at?: string | null;
}

export interface PublishPayload {
  clip_id: string;
  platform: 'youtube_shorts' | 'instagram_reels' | 'facebook_reels' | 'tiktok';
  platforms?: ('youtube_shorts' | 'instagram_reels' | 'facebook_reels' | 'tiktok')[];
  title: string;
  caption?: string;
  tags?: string[];
  privacy_status?: 'public' | 'unlisted' | 'private';
  scheduled_for?: string | null;
  force_republish?: boolean;
}

export interface BatchPublishPayload {
  clip_ids: string[];
  platforms: string[];
  title?: string;
  caption?: string;
  tags?: string[];
  privacy_status?: 'public' | 'unlisted' | 'private';
  scheduled_for?: string | null;
  stagger_seconds?: number;
  skip_already_published?: boolean;
  force_republish?: boolean;
}

export interface BatchPublishResponse {
  status: string;
  total_posts: number;
  immediate: boolean;
  message: string;
  posts: ScheduledPost[];
}

export type JobStatus =
  | 'queued'
  | 'extracting_transcript'
  | 'selecting_hooks'
  | 'processing_clips'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface Job {
  id: string;
  source_url: string;
  video_id?: string;
  num_clips: number;
  add_subtitles?: boolean;
  remove_silence?: boolean;
  reframe_mode?: 'blur_fill' | 'full_crop' | 'podcast_headline' | 'podcast_split' | string;
  custom_prompt?: string | null;
  time_range_start?: number | null;
  time_range_end?: number | null;
  status: JobStatus;
  progress_pct: number;
  current_step: string;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
  clips: Clip[];
}

export interface HealthInfo {
  status: string;
  app: string;
  version: string;
  timestamp: string;
  database: string;
  total_jobs: number;
  total_clips: number;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/**
 * Format raw seconds into a human-readable timestamp: MM:SS or HH:MM:SS.
 */
export function formatSecondsToTimestamp(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Robust parser for user-entered timestamp string into total seconds.
 * Supports: '02:30', '1:15:30', '150', '150s', '2m30s', '1h5m', etc.
 */
export function parseTimestampInput(val?: string | null): number | null {
  if (!val) return null;
  let str = val.trim();
  if (!str) return null;

  // Handle YouTube URL timestamp parameter if present
  if (str.includes('t=')) {
    str = str.split('t=')[1].split('&')[0].split('#')[0].trim();
  }

  str = str.replace(/["']/g, '').trim();

  // Handle format with h, m, s
  if (/[hms]/i.test(str)) {
    const match = str.match(/^(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m)?\s*(?:(\d+(?:\.\d+)?)s?)?$/i);
    if (match && (match[1] || match[2] || match[3])) {
      const h = parseFloat(match[1] || '0');
      const m = parseFloat(match[2] || '0');
      const s = parseFloat(match[3] || '0');
      return Math.round((h * 3600 + m * 60 + s) * 100) / 100;
    }
  }

  // Handle colon format: SS, MM:SS, HH:MM:SS
  if (str.includes(':')) {
    const parts = str.split(':');
    if (parts.length === 2) {
      const m = parseFloat(parts[0]);
      const s = parseFloat(parts[1]);
      if (!isNaN(m) && !isNaN(s)) return Math.round((m * 60 + s) * 100) / 100;
    } else if (parts.length === 3) {
      const h = parseFloat(parts[0]);
      const m = parseFloat(parts[1]);
      const s = parseFloat(parts[2]);
      if (!isNaN(h) && !isNaN(m) && !isNaN(s)) return Math.round((h * 3600 + m * 60 + s) * 100) / 100;
    }
  }

  // Pure number
  const num = parseFloat(str);
  return !isNaN(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

/**
 * Resolves a relative media path (e.g. /media/final_clips/...) to the full backend URL.
 */
export function resolveMediaUrl(path?: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  const cleanBase = API_BASE.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

/**
 * Fetch health & database status from the backend.
 */
export async function getHealth(): Promise<HealthInfo> {
  const res = await fetch(`${API_BASE}/api/health`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Health check failed with status: ${res.status}`);
  }
  return res.json();
}

/**
 * Create and enqueue a new clipping job.
 */
export async function createJob(
  sourceUrl: string,
  numClips: number = 3,
  addSubtitles: boolean = true,
  removeSilence: boolean = true,
  reframeMode: 'blur_fill' | 'full_crop' | 'podcast_headline' | 'podcast_split' = 'blur_fill',
  customPrompt?: string | null,
  timeRangeEnabled: boolean = false,
  timeRangeStart?: string | number | null,
  timeRangeEnd?: string | number | null
): Promise<Job> {
  const payload: Record<string, any> = {
    source_url: sourceUrl.trim(),
    num_clips: numClips,
    add_subtitles: addSubtitles,
    remove_silence: removeSilence,
    reframe_mode: reframeMode,
    custom_prompt: customPrompt?.trim() || null,
    time_range_enabled: timeRangeEnabled,
  };

  if (timeRangeEnabled && timeRangeStart !== undefined && timeRangeStart !== null) {
    payload.time_range_start = timeRangeStart;
  }
  if (timeRangeEnabled && timeRangeEnd !== undefined && timeRangeEnd !== null) {
    payload.time_range_end = timeRangeEnd;
  }

  const res = await fetch(`${API_BASE}/api/jobs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ detail: 'Unknown error' }));
    throw new Error(errorBody.detail || `Failed to create job (${res.status})`);
  }

  return res.json();
}

/**
 * List all clipping jobs sorted by creation date descending.
 */
export async function getJobs(): Promise<Job[]> {
  const res = await fetch(`${API_BASE}/api/jobs`, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to list jobs (${res.status})`);
  }
  return res.json();
}

/**
 * Retrieve status, progress, and generated clips for a specific job.
 */
export async function getJobById(jobId: string): Promise<Job> {
  const res = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch job ${jobId} (${res.status})`);
  }
  return res.json();
}

/**
 * Delete a job and its associated media from backend storage.
 */
export async function deleteJob(jobId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(`Failed to delete job ${jobId} (${res.status})`);
  }
}

/**
 * Stop/cancel an in-progress clipping job.
 */
export async function stopJob(jobId: string): Promise<Job> {
  const res = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}/stop`, {
    method: 'POST',
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to stop job ${jobId} (${res.status})`);
  }
  const data = await res.json();
  return data.job || data;
}

/**
 * List all connected social media accounts (or filter by platform).
 */
export async function getSocialAccounts(platform?: string): Promise<SocialAccount[]> {
  const url = platform ? `${API_BASE}/api/social/accounts?platform=${platform}` : `${API_BASE}/api/social/accounts`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch social accounts (${res.status})`);
  }
  return res.json();
}

/**
 * Connect a new social account.
 */
export async function connectSocialAccount(data: {
  platform: string;
  account_name: string;
  channel_id?: string;
  mode?: string;
  credentials_json?: any;
}): Promise<SocialAccount> {
  const res = await fetch(`${API_BASE}/api/social/accounts/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw new Error(`Failed to connect account (${res.status})`);
  }
  return res.json();
}

/**
 * Disconnect an existing social account.
 */
export async function disconnectSocialAccount(accountId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/social/accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(`Failed to disconnect account (${res.status})`);
  }
}

/**
 * Get YouTube OAuth authorization URL.
 */
export async function getOAuthUrl(redirectUri?: string): Promise<{ url: string; auth_url?: string; mode: string; message: string }> {
  const uri = redirectUri || 'http://localhost:8000/api/social/oauth/youtube/callback';
  const res = await fetch(`${API_BASE}/api/social/accounts/oauth-url?redirect_uri=${encodeURIComponent(uri)}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch OAuth URL (${res.status})`);
  }
  return res.json();
}

/**
 * Get Meta (Instagram & Facebook Login) OAuth authorization URL.
 */
export async function getMetaOAuthUrl(redirectUri?: string): Promise<{ url: string; auth_url?: string; mode: string; message: string }> {
  const uri = redirectUri || 'http://localhost:8000/api/social/oauth/meta/callback';
  const res = await fetch(`${API_BASE}/api/social/accounts/meta-oauth-url?redirect_uri=${encodeURIComponent(uri)}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch Meta OAuth URL (${res.status})`);
  }
  return res.json();
}

/**
 * Get TikTok Login Kit v2 OAuth authorization URL.
 */
export async function getTikTokOAuthUrl(redirectUri?: string): Promise<{ url: string; auth_url?: string; mode: string; message: string; warning?: string | null }> {
  const query = redirectUri ? `?redirect_uri=${encodeURIComponent(redirectUri)}` : '';
  const res = await fetch(`${API_BASE}/api/social/accounts/tiktok-oauth-url${query}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch TikTok OAuth URL (${res.status})`);
  }
  return res.json();
}

/**
 * Trigger on-demand AI regeneration of social copy/metadata for a clip.
 */
export async function generateClipMetadata(
  clipId: string,
  customPrompt?: string
): Promise<{ status: string; clip_id: string; social_metadata: SocialMetadata; clip: Clip }> {
  const res = await fetch(`${API_BASE}/api/clips/${encodeURIComponent(clipId)}/generate-metadata`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ custom_prompt: customPrompt || null }),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ detail: 'Failed to generate metadata' }));
    throw new Error(errorBody.detail || `Failed to generate metadata (${res.status})`);
  }
  return res.json();
}

/**
 * Update an existing clip's title, hook text, and social metadata/captions.
 */
export async function updateClip(
  clipId: string,
  payload: {
    title?: string;
    hook_text?: string;
    social_metadata?: Partial<SocialMetadata>;
  }
): Promise<{ status: string; clip_id: string; clip: Clip }> {
  const res = await fetch(`${API_BASE}/api/clips/${encodeURIComponent(clipId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ detail: 'Failed to update clip' }));
    throw new Error(errorBody.detail || `Update clip failed with status ${res.status}`);
  }
  return res.json();
}

/**
 * Publish immediately or enqueue scheduled post.
 */
export async function publishClip(payload: PublishPayload): Promise<ScheduledPost> {
  const res = await fetch(`${API_BASE}/api/social/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ detail: 'Failed to publish clip' }));
    throw new Error(errorBody.detail || `Publish error (${res.status})`);
  }
  return res.json();
}

/**
 * Batch publish multiple clips to multiple social platforms with sequential low-CPU queue.
 */
export async function publishBatchClips(payload: BatchPublishPayload): Promise<BatchPublishResponse> {
  const res = await fetch(`${API_BASE}/api/social/publish-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ detail: 'Failed to batch publish clips' }));
    throw new Error(errorBody.detail || `Batch publish error (${res.status})`);
  }
  return res.json();
}

/**
 * Fetch all posts in the publishing queue.
 */
export async function getScheduledPosts(params?: {
  clipId?: string;
  jobId?: string;
  status?: string;
}): Promise<ScheduledPost[]> {
  const searchParams = new URLSearchParams();
  if (params?.clipId) searchParams.set('clip_id', params.clipId);
  if (params?.jobId) searchParams.set('job_id', params.jobId);
  if (params?.status) searchParams.set('status', params.status);

  const queryStr = searchParams.toString();
  const url = queryStr ? `${API_BASE}/api/social/posts?${queryStr}` : `${API_BASE}/api/social/posts`;

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch scheduled posts (${res.status})`);
  }
  return res.json();
}

/**
 * Cancel or delete a post from the queue.
 */
export async function deleteScheduledPost(postId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/social/posts/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(`Failed to delete post (${res.status})`);
  }
}


