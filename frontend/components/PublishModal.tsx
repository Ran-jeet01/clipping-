'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  X,
  Sparkles,
  Calendar,
  Send,
  Loader2,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Globe,
  Lock,
  EyeOff,
  Cpu,
  Layers,
  CheckSquare,
  Clock,
} from 'lucide-react';
import {
  Clip,
  SocialAccount,
  ScheduledPost,
  generateClipMetadata,
  publishClip,
  publishBatchClips,
  BatchPublishResponse,
  getSocialAccounts,
  getOAuthUrl,
  getMetaOAuthUrl,
  getTikTokOAuthUrl,
} from '@/lib/api';

type PlatformType = 'youtube_shorts' | 'instagram_reels' | 'facebook_reels' | 'tiktok';

interface PublishModalProps {
  clip?: Clip | null;
  clips?: Clip[];
  isOpen: boolean;
  onClose: () => void;
  onPublished?: (post?: ScheduledPost) => void;
}

const ALL_PLATFORMS: { id: PlatformType; label: string; icon: string }[] = [
  { id: 'youtube_shorts', label: 'YouTube Shorts', icon: 'youtube' },
  { id: 'instagram_reels', label: 'Instagram Reels', icon: 'instagram' },
  { id: 'facebook_reels', label: 'Facebook Reels', icon: 'facebook' },
  { id: 'tiktok', label: 'TikTok', icon: 'tiktok' },
];

export default function PublishModal({
  clip,
  clips,
  isOpen,
  onClose,
  onPublished,
}: PublishModalProps) {
  // Determine effective clips list
  const effectiveClips: Clip[] = clips && clips.length > 0 ? clips : clip ? [clip] : [];
  const isMultiClip = effectiveClips.length > 1;

  // Selected platforms (supports multi-platform publishing)
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformType[]>(['youtube_shorts']);
  const [skipAlreadyPublished, setSkipAlreadyPublished] = useState(true);
  const [forceRepublish, setForceRepublish] = useState(false);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [privacyStatus, setPrivacyStatus] = useState<'public' | 'unlisted' | 'private'>('public');
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduleTime, setScheduleTime] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');

  // Response banners
  const [publishedPost, setPublishedPost] = useState<ScheduledPost | null>(null);
  const [batchResponse, setBatchResponse] = useState<BatchPublishResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoadingAccounts(true);
    getSocialAccounts()
      .then((accs) => setAccounts(accs))
      .catch(() => {})
      .finally(() => setLoadingAccounts(false));
  }, [isOpen]);

  // Set initial platform selection avoiding already published platforms when opening single clip
  useEffect(() => {
    if (!isOpen) return;
    if (effectiveClips.length === 1) {
      const singleClip = effectiveClips[0];
      const pubList = singleClip.published_platforms?.map((p) => p.platform.toLowerCase()) || [];
      const unpub = (ALL_PLATFORMS.map((p) => p.id) as PlatformType[]).find((id) => !pubList.includes(id.toLowerCase()));
      if (unpub) {
        setSelectedPlatforms([unpub]);
      } else {
        setSelectedPlatforms(['youtube_shorts']);
      }
    } else {
      setSelectedPlatforms(['youtube_shorts']);
    }
    setForceRepublish(false);
    setSkipAlreadyPublished(true);
  }, [isOpen, effectiveClips.length]);

  // Set initial fields from first clip when single clip is selected
  useEffect(() => {
    if (!isOpen) return;
    if (effectiveClips.length === 1) {
      const singleClip = effectiveClips[0];
      const meta = singleClip.social_metadata;
      const primaryPlatform = selectedPlatforms[0] || 'youtube_shorts';

      // Build rich tags from AI metadata (including people, channel/org, and niche topics)
      const richTags =
        meta?.youtube_tags && meta.youtube_tags.length > 0
          ? meta.youtube_tags
          : meta?.hashtags && meta.hashtags.length > 0
          ? meta.hashtags.map((h) => h.replace(/^#/, ''))
          : ['Shorts', 'Viral', 'Trending'];

      if (primaryPlatform === 'youtube_shorts') {
        setTitle(meta?.youtube_title || `${singleClip.title.slice(0, 85)} #Shorts`);
        setCaption(meta?.youtube_description || singleClip.hook_text);
        setTags(richTags);
      } else if (primaryPlatform === 'instagram_reels' || primaryPlatform === 'facebook_reels') {
        setTitle(singleClip.title);
        setCaption(meta?.instagram_caption || `${singleClip.hook_text}\n\n#Reels #Viral #Shorts`);
        setTags(richTags);
      } else if (primaryPlatform === 'tiktok') {
        setTitle(singleClip.title);
        setCaption(meta?.tiktok_caption || `${singleClip.hook_text} #fyp #viral #trending`);
        setTags(richTags);
      }
    } else {
      // In batch mode, clear custom title/caption so clips use their own AI metadata
      setTitle('');
      setCaption('');
      setTags([]);
    }
    setPublishedPost(null);
    setBatchResponse(null);
    setErrorMessage(null);
  }, [isOpen, effectiveClips.length, selectedPlatforms[0]]);

  if (!isOpen) return null;

  const togglePlatform = (p: PlatformType) => {
    if (selectedPlatforms.includes(p)) {
      if (selectedPlatforms.length === 1) {
        // Keep at least 1 platform selected
        return;
      }
      setSelectedPlatforms(selectedPlatforms.filter((item) => item !== p));
    } else {
      setSelectedPlatforms([...selectedPlatforms, p]);
    }
  };

  const selectAllPlatforms = () => {
    if (selectedPlatforms.length === ALL_PLATFORMS.length) {
      setSelectedPlatforms(['youtube_shorts']);
    } else {
      setSelectedPlatforms(ALL_PLATFORMS.map((p) => p.id));
    }
  };

  const getAccountForPlatform = (plat: PlatformType) => {
    if (plat === 'youtube_shorts') return accounts.find((a) => a.platform === 'youtube');
    if (plat === 'instagram_reels') return accounts.find((a) => a.platform === 'instagram');
    if (plat === 'facebook_reels') return accounts.find((a) => a.platform === 'facebook');
    return accounts.find((a) => a.platform === 'tiktok');
  };

  const handleAddTag = () => {
    const trimmed = tagInput.trim().replace(/^#/, '');
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleRegenerateWithAI = async () => {
    if (effectiveClips.length === 0) return;
    setIsGeneratingAI(true);
    setErrorMessage(null);
    try {
      const primaryClip = effectiveClips[0];
      const res = await generateClipMetadata(primaryClip.id, customPrompt || undefined);
      const meta = res.social_metadata;
      const primaryPlatform = selectedPlatforms[0] || 'youtube_shorts';

      if (primaryPlatform === 'youtube_shorts') {
        setTitle(meta.youtube_title);
        setCaption(meta.youtube_description);
        setTags(meta.youtube_tags);
      } else if (primaryPlatform === 'instagram_reels' || primaryPlatform === 'facebook_reels') {
        setCaption(meta.instagram_caption);
      } else {
        setCaption(meta.tiktok_caption);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI generation failed';
      setErrorMessage(msg);
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const startModalOAuth = async (
    fetchUrl: () => Promise<{ url: string; auth_url?: string; mode?: string; message?: string }>,
    label: string
  ) => {
    try {
      const res = await fetchUrl();
      if (res.mode === 'unconfigured') {
        setErrorMessage(
          res.message ||
            `${label} credentials are not configured yet. Set keys in backend/meta_secret.json or .env.`
        );
        return;
      }
      const targetUrl = res.auth_url || res.url;
      if (targetUrl) {
        window.location.href = targetUrl;
      } else {
        setErrorMessage(`Could not retrieve ${label} OAuth authorization link.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Failed to connect ${label}`;
      setErrorMessage(msg);
    }
  };

  const handleConnectRealYouTube = () =>
    startModalOAuth(() => getOAuthUrl('http://localhost:8000/api/social/oauth/youtube/callback'), 'Google');

  const handleConnectRealMeta = () =>
    startModalOAuth(() => getMetaOAuthUrl('http://localhost:8000/api/social/oauth/meta/callback'), 'Meta');

  const handleConnectRealTikTok = () =>
    startModalOAuth(() => getTikTokOAuthUrl(), 'TikTok');

  const totalCalculatedPosts = effectiveClips.length * selectedPlatforms.length;
  const isBatchMode = effectiveClips.length > 1 || selectedPlatforms.length > 1;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPlatforms.length === 0) {
      setErrorMessage('Please select at least one social media platform.');
      return;
    }
    if (effectiveClips.length === 0) {
      setErrorMessage('No video clip selected to publish.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      let targetSchedule: string | null = null;
      if (isScheduled && scheduleTime) {
        targetSchedule = new Date(scheduleTime).toISOString();
      }

      if (isBatchMode) {
        // Multi-clip and/or multi-platform batch publish via low-CPU sequential queue
        const batchRes = await publishBatchClips({
          clip_ids: effectiveClips.map((c) => c.id),
          platforms: selectedPlatforms,
          title: title.trim() || undefined,
          caption: caption.trim() || undefined,
          tags: tags.length > 0 ? tags : undefined,
          privacy_status: privacyStatus,
          scheduled_for: targetSchedule,
          stagger_seconds: isScheduled ? 180 : undefined,
          skip_already_published: skipAlreadyPublished,
          force_republish: forceRepublish,
        });

        setBatchResponse(batchRes);
        if (onPublished && batchRes.posts.length > 0) {
          onPublished(batchRes.posts[0]);
        }
      } else {
        // Single clip & single platform direct publish
        const result = await publishClip({
          clip_id: effectiveClips[0].id,
          platform: selectedPlatforms[0],
          title: title.trim() || effectiveClips[0].title,
          caption: caption.trim() || effectiveClips[0].hook_text,
          tags,
          privacy_status: privacyStatus,
          scheduled_for: targetSchedule,
          force_republish: forceRepublish,
        });

        setPublishedPost(result);
        if (onPublished) {
          onPublished(result);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Publishing failed';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/40 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-brand-100 dark:border-slate-800 bg-white dark:bg-[#131E29] p-6 sm:p-7 text-slate-800 dark:text-slate-100 shadow-2xl space-y-6 transition-colors">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-xs shadow-brand-500/25">
              {isMultiClip ? <Layers className="h-5 w-5" /> : <Send className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                {isMultiClip ? 'Batch Publish Clips' : 'Publish or Schedule Short'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isMultiClip
                  ? `${effectiveClips.length} clips selected for multi-platform publishing`
                  : effectiveClips[0]
                  ? `Clip #${effectiveClips[0].clip_index + 1}: “${effectiveClips[0].title}”`
                  : 'Ready to publish'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Success Banner for Batch Mode */}
        {batchResponse ? (
          <div className="my-6 space-y-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/40 p-6 text-center animate-in fade-in duration-200">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h4 className="text-base font-bold text-slate-800 dark:text-slate-100">
              🎉 {batchResponse.total_posts} Post(s) Queued for Sequential Publishing!
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
              {batchResponse.immediate
                ? 'Your posts have been enqueued in the low-CPU sequential worker. They will publish one-by-one with steady cooldowns to prevent CPU overload.'
                : 'Your batch posts have been scheduled across your chosen platforms and will execute on time.'}
            </p>

            {/* List of created posts */}
            <div className="max-h-48 overflow-y-auto rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-white dark:bg-[#0E1721] p-3 text-left space-y-2 text-xs">
              {batchResponse.posts.map((p, idx) => (
                <div key={p.id || idx} className="flex items-center justify-between py-1 border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 truncate pr-2">
                    <span className="rounded-md bg-brand-50 dark:bg-brand-950 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:text-brand-300 uppercase">
                      {p.platform.replace('_', ' ')}
                    </span>
                    <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                      {p.title || `Clip ${idx + 1}`}
                    </span>
                  </div>
                  <span className="shrink-0 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 capitalize">
                    {p.status}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
              <Link
                href="/social"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-brand-500 hover:bg-brand-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:scale-[1.01] transition-transform cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Track in Social Queue</span>
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#22364a] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : publishedPost ? (
          /* Success Banner for Single Post */
          <div className="my-6 space-y-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/40 p-6 text-center animate-in fade-in duration-200">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h4 className="text-base font-bold text-slate-800 dark:text-slate-100">
              {publishedPost.status === 'published' ? '🎉 Short Published Successfully!' : '📅 Short Scheduled!'}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
              {publishedPost.status === 'published'
                ? 'Your vertical 9:16 short is live and processing on your creator channel.'
                : `Your upload is queued for ${new Date(publishedPost.scheduled_for!).toLocaleString()}.`}
            </p>

            {publishedPost.platform_url && (
              <div className="pt-2">
                <a
                  href={publishedPost.platform_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-brand-500 hover:bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:scale-[1.02] transition-transform"
                >
                  <span>View Post on Platform</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="mt-4 block mx-auto text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 underline cursor-pointer"
            >
              Close Window
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Error Message */}
            {errorMessage && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in duration-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Selected Clips Summary (if batch) */}
            {isMultiClip && (
              <div className="rounded-2xl border border-brand-200 dark:border-brand-900/40 bg-brand-50/50 dark:bg-[#0E1721] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-brand-700 dark:text-brand-300">
                  <span className="flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-brand-500" />
                    <span>{effectiveClips.length} Clips Selected from Project</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    Total: {effectiveClips.reduce((acc, c) => acc + (c.duration || 0), 0).toFixed(0)}s video
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                  {effectiveClips.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1 rounded-xl bg-white dark:bg-[#1A2938] border border-brand-100 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <span>Clip #{c.clip_index + 1}:</span>
                      <span className="truncate max-w-[140px] font-normal">{c.title}</span>
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                  💡 In batch mode, each clip automatically uses its own AI-optimized hook title, description, and hashtags. Custom inputs below are optional overrides.
                </p>
              </div>
            )}

            {/* Platform Selection: Multiple Platforms Supported */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold tracking-wider text-slate-600 dark:text-slate-400 uppercase">
                  1. Target Platforms ({selectedPlatforms.length} selected)
                </label>
                <button
                  type="button"
                  onClick={selectAllPlatforms}
                  className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                >
                  {selectedPlatforms.length === ALL_PLATFORMS.length ? 'Reset to Single' : 'Select All Platforms'}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {/* YouTube Shorts */}
                {ALL_PLATFORMS.map((plat) => {
                  const isSelected = selectedPlatforms.includes(plat.id);
                  const acc = getAccountForPlatform(plat.id);
                  const singleClip = effectiveClips.length === 1 ? effectiveClips[0] : null;
                  const publishedList = singleClip?.published_platforms || [];
                  const existingPub = publishedList.find((p) => p.platform.toLowerCase() === plat.id.toLowerCase());
                  const isAlreadyPublished = Boolean(existingPub);

                  return (
                    <button
                      key={plat.id}
                      type="button"
                      onClick={() => togglePlatform(plat.id)}
                      className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3.5 text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 ring-2 ring-brand-500/20 shadow-xs'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1721] text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-[#182635]'
                      }`}
                    >
                      {/* Checkbox badge */}
                      <span className="absolute top-2 right-2">
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-brand-500" />
                        ) : (
                          <span className="h-3.5 w-3.5 rounded-md border border-slate-300 dark:border-slate-600 block" />
                        )}
                      </span>

                      {/* Icon */}
                      {plat.id === 'youtube_shorts' && (
                        <svg width="22" height="22" className="h-5 w-5 fill-current" viewBox="0 0 24 24">
                          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                        </svg>
                      )}
                      {plat.id === 'instagram_reels' && (
                        <svg width="22" height="22" className="h-5 w-5 fill-current" viewBox="0 0 24 24">
                          <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                        </svg>
                      )}
                      {plat.id === 'facebook_reels' && (
                        <svg width="22" height="22" className="h-5 w-5 fill-current" viewBox="0 0 24 24">
                          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                        </svg>
                      )}
                      {plat.id === 'tiktok' && (
                        <svg width="22" height="22" className="h-5 w-5 fill-current" viewBox="0 0 24 24">
                          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
                        </svg>
                      )}

                      <span>{plat.label}</span>

                      {/* Connection / Status pill */}
                      {isAlreadyPublished ? (
                        <div className="flex flex-col items-center">
                          <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                            <span>Live on Platform</span>
                          </span>
                          {isSelected && (
                            <span className="text-[9px] font-bold text-amber-600 dark:text-amber-400">
                              ⚠️ Will Re-Upload
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className={`text-[10px] font-semibold mt-0.5 ${
                          acc?.mode === 'live_oauth'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : acc
                            ? 'text-amber-500'
                            : 'text-slate-400'
                        }`}>
                          {acc?.mode === 'live_oauth' ? '● Connected' : acc ? 'Sandbox' : 'Not linked'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Connected Accounts Quick Links */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1721] p-3 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Account Links:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConnectRealYouTube}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    YouTube Auth
                  </button>
                  <button
                    type="button"
                    onClick={handleConnectRealMeta}
                    className="rounded-xl border border-pink-200 dark:border-pink-900/50 bg-pink-50 dark:bg-pink-950/40 px-2.5 py-1 text-[11px] font-bold text-pink-700 dark:text-pink-300 hover:bg-pink-100 transition-colors cursor-pointer"
                  >
                    Meta (IG/FB) Auth
                  </button>
                  <button
                    type="button"
                    onClick={handleConnectRealTikTok}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    TikTok Auth
                  </button>
                </div>
              </div>

              {/* Meta Cross-Posting Notice if both IG and FB are selected */}
              {selectedPlatforms.includes('instagram_reels') && selectedPlatforms.includes('facebook_reels') && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong className="font-bold">Meta Cross-Posting Notice: </strong>
                    <span>
                      If your Instagram account has &quot;Recommend / Share to Facebook&quot; turned on in Instagram settings, Meta automatically mirrors Reels to Facebook. Publishing to both simultaneously may show the Reel twice on your Facebook Page.
                    </span>
                  </div>
                </div>
              )}

              {/* Batch duplicate prevention option */}
              {isMultiClip && (
                <div className="flex items-center justify-between rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-[#0E1721] p-3 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={skipAlreadyPublished}
                      onChange={(e) => setSkipAlreadyPublished(e.target.checked)}
                      className="h-4 w-4 rounded text-brand-500 focus:ring-brand-500"
                    />
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        Skip platforms where clips are already published (Recommended)
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Prevents clips from being uploaded twice if they are already live on a selected platform.
                      </p>
                    </div>
                  </label>
                </div>
              )}
            </div>

            {/* Low-CPU Sequential Publishing Notice */}
            <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/40 p-3.5 text-xs text-teal-800 dark:text-teal-200">
              <Cpu className="h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400" />
              <div className="leading-relaxed">
                <strong className="font-bold">Low-CPU Sequential Publishing: </strong>
                <span>
                  Posts are queued and published one-by-one with CPU cooling pauses. This avoids heavy concurrency spikes and keeps your system fast and responsive.
                </span>
              </div>
            </div>

            {/* AI Retention Copywriter Assistant (Single clip or batch override) */}
            {!isMultiClip && (
              <div className="rounded-2xl border border-brand-200 dark:border-brand-900/50 bg-brand-50/50 dark:bg-brand-950/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300">
                    <Sparkles className="h-3.5 w-3.5 text-brand-500" />
                    <span>AI Retention Copywriter</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleRegenerateWithAI}
                    disabled={isGeneratingAI}
                    className="flex items-center gap-1 rounded-xl border border-brand-200 dark:border-brand-800 bg-white dark:bg-[#1A2938] px-2.5 py-1 text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-[#22364a] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isGeneratingAI ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin text-brand-500" />
                        <span>Generating Copy...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3 w-3 text-brand-500" />
                        <span>✨ Regenerate with AI</span>
                      </>
                    )}
                  </button>
                </div>
                <input
                  type="text"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="Custom prompt (e.g. 'Add suspense hook', 'Focus on career advice')"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            )}

            {/* Featured People & Channel Context Badge */}
            {!isMultiClip && effectiveClips[0]?.social_metadata && (
              (effectiveClips[0].social_metadata.featured_people && effectiveClips[0].social_metadata.featured_people.length > 0) ||
              effectiveClips[0].social_metadata.organization_or_channel
            ) && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 p-2.5 text-xs">
                {effectiveClips[0].social_metadata.featured_people && effectiveClips[0].social_metadata.featured_people.length > 0 && (
                  <div className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold">
                    <span>👤 Featured:</span>
                    <span className="font-bold">{effectiveClips[0].social_metadata.featured_people.join(', ')}</span>
                  </div>
                )}
                {effectiveClips[0].social_metadata.organization_or_channel && (
                  <div className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span>🏢 Channel / Org:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{effectiveClips[0].social_metadata.organization_or_channel}</span>
                  </div>
                )}
              </div>
            )}

            {/* Title / Hook Header */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {isMultiClip ? 'Batch Title Override (Optional)' : 'Post Title'}
                </label>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  {title.length}/100
                </span>
              </div>
              <input
                type="text"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isMultiClip ? 'Leave blank to use each clip’s AI-generated title' : 'Enter catchy short title'}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#162433] focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            {/* Description / Caption */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isMultiClip ? 'Batch Caption Override (Optional)' : 'Caption & Hashtags'}
              </label>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={isMultiClip ? 'Leave blank to use each clip’s AI-generated hook caption' : 'Write engaging caption with relevant hashtags...'}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#162433] focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            {/* Tags / Keywords */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Tags / Keywords</label>
              <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] p-2.5 min-h-11">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-xl bg-white dark:bg-[#1A2938] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 shadow-xs"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="+ add tag (Enter)"
                  className="bg-transparent px-2 py-0.5 text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Privacy & Upload Timing Settings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {/* Privacy Setting */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Privacy Status</label>
                <div className="flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1721] p-1">
                  <button
                    type="button"
                    onClick={() => setPrivacyStatus('public')}
                    className={`flex-1 flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      privacyStatus === 'public'
                        ? 'bg-white dark:bg-[#1A2938] text-slate-800 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Globe className="h-3 w-3" />
                    <span>Public</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyStatus('unlisted')}
                    className={`flex-1 flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      privacyStatus === 'unlisted'
                        ? 'bg-white dark:bg-[#1A2938] text-slate-800 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <EyeOff className="h-3 w-3" />
                    <span>Unlisted</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyStatus('private')}
                    className={`flex-1 flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      privacyStatus === 'private'
                        ? 'bg-white dark:bg-[#1A2938] text-slate-800 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Lock className="h-3 w-3" />
                    <span>Private</span>
                  </button>
                </div>
              </div>

              {/* Timing Toggle */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Upload Timing</label>
                <div className="flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1721] p-1">
                  <button
                    type="button"
                    onClick={() => setIsScheduled(false)}
                    className={`flex-1 flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      !isScheduled
                        ? 'bg-white dark:bg-[#1A2938] text-slate-800 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Send className="h-3 w-3" />
                    <span>Publish Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsScheduled(true)}
                    className={`flex-1 flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      isScheduled
                        ? 'bg-white dark:bg-[#1A2938] text-slate-800 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Calendar className="h-3 w-3" />
                    <span>Schedule</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Datetime picker if scheduled */}
            {isScheduled && (
              <div className="space-y-1.5 rounded-2xl border border-brand-200 dark:border-brand-900/50 bg-brand-50/50 dark:bg-brand-950/40 p-3.5 animate-in fade-in duration-200">
                <label className="text-xs font-bold text-brand-700 dark:text-brand-300 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Select Upload Date & Time (UTC/Local)</span>
                </label>
                <input
                  type="datetime-local"
                  required={isScheduled}
                  value={scheduleTime}
                  min={new Date().toISOString().slice(0, 16)}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            )}

            {/* Bottom Total Posts & Action Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              {/* Batch count pill */}
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-medium">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {effectiveClips.length} {effectiveClips.length === 1 ? 'clip' : 'clips'}
                </span>
                <span>×</span>
                <span className="font-bold text-brand-600 dark:text-brand-400">
                  {selectedPlatforms.length} {selectedPlatforms.length === 1 ? 'platform' : 'platforms'}
                </span>
                <span>=</span>
                <span className="rounded-full bg-brand-50 dark:bg-brand-950 px-2.5 py-0.5 font-bold text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-900/50">
                  {totalCalculatedPosts} {totalCalculatedPosts === 1 ? 'post' : 'posts'} queued
                </span>
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1A2938] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || selectedPlatforms.length === 0 || effectiveClips.length === 0}
                  className="flex items-center gap-2 rounded-2xl bg-brand-500 hover:bg-brand-600 px-6 py-2.5 text-xs font-bold text-white shadow-md shadow-brand-500/20 hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Queueing Uploads...</span>
                    </>
                  ) : isScheduled ? (
                    <>
                      <Calendar className="h-3.5 w-3.5" />
                      <span>Schedule {totalCalculatedPosts} Post(s)</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Publish {totalCalculatedPosts} Post(s) (Low-CPU)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
