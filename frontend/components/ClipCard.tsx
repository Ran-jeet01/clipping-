'use client';

import React, { useState, useEffect } from 'react';
import {
  Download,
  Flame,
  Clock,
  FileText,
  ChevronDown,
  ChevronUp,
  Share2,
  Sparkles,
  Check,
  Zap,
  Layers,
  Users,
  ZoomIn,
  Send,
  CheckCircle2,
  ExternalLink,
  Crop,
  Pencil,
  Mic,
} from 'lucide-react';
import { Clip, resolveMediaUrl, formatSecondsToTimestamp } from '@/lib/api';
import PublishModal from '@/components/PublishModal';
import EditClipModal from '@/components/EditClipModal';

interface ClipCardProps {
  clip: Clip;
  index?: number;
  isSelected?: boolean;
  onToggleSelect?: (clipId: string) => void;
  onPostPublished?: () => void;
  onClipUpdated?: (updatedClip: Clip) => void;
}

export default function ClipCard({
  clip,
  isSelected = false,
  onToggleSelect,
  onPostPublished,
  onClipUpdated,
}: ClipCardProps) {
  const [currentClip, setCurrentClip] = useState<Clip>(clip);
  const [showReasoning, setShowReasoning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);

  useEffect(() => {
    setCurrentClip(clip);
  }, [clip]);

  const handleClipUpdated = (updated: Clip) => {
    setCurrentClip(updated);
    if (onClipUpdated) onClipUpdated(updated);
  };

  const videoUrl = resolveMediaUrl(currentClip.video_url);
  const previewUrl = resolveMediaUrl(currentClip.preview_url);
  const subtitlesUrl = currentClip.subtitles_url ? resolveMediaUrl(currentClip.subtitles_url) : null;
  const publishedPlatforms = currentClip.published_platforms || [];

  const videoId =
    currentClip.video_id ||
    (currentClip.source_url
      ? currentClip.source_url.match(/(?:v=|\/shorts\/|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/)?.[1]
      : null);
  const startSecFloor = Math.max(0, Math.floor(currentClip.start_time));
  const youtubeJumpUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}&t=${startSecFloor}s` : null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(videoUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const getScoreBadge = (score: number) => {
    if (score >= 95) {
      return {
        bg: 'bg-brand-500 text-white shadow-xs',
        text: 'Ultra Viral',
      };
    }
    if (score >= 90) {
      return {
        bg: 'bg-teal-500 text-white shadow-xs',
        text: 'High Viral',
      };
    }
    return {
      bg: 'bg-sky-500 text-white shadow-xs',
      text: 'Good Reach',
    };
  };

  const scoreBadge = getScoreBadge(clip.virality_score);

  return (
    <div
      className={`group flex flex-col overflow-hidden rounded-3xl border bg-white dark:bg-[#131E29] shadow-xs transition-all duration-300 hover:shadow-md ${
        isSelected
          ? 'border-brand-500 ring-2 ring-brand-500/40 shadow-brand-500/10'
          : 'border-brand-100 dark:border-slate-800/80 hover:border-brand-200 dark:hover:border-brand-500/50'
      }`}
    >
      {/* 9:16 Video Player Preview Container */}
      <div className="relative aspect-9/16 w-full overflow-hidden bg-slate-950">
        <video
          controls
          playsInline
          preload="metadata"
          poster={previewUrl}
          src={videoUrl}
          className="h-full w-full object-cover"
        />

        {/* Top Floating Badges */}
        <div className="pointer-events-none absolute left-3 top-3 right-3 flex items-center justify-between z-10">
          <div className="flex items-center gap-2">
            {/* Multi-Selection Checkbox */}
            {onToggleSelect && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(clip.id);
                }}
                title={isSelected ? 'Deselect Clip' : 'Select Clip for Batch Publishing'}
                className={`pointer-events-auto flex h-7 w-7 items-center justify-center rounded-xl transition-all cursor-pointer backdrop-blur-md shadow-sm ${
                  isSelected
                    ? 'bg-brand-500 text-white ring-2 ring-white/80 scale-105'
                    : 'bg-slate-900/75 text-white/80 hover:bg-slate-900 hover:text-white border border-white/20'
                }`}
              >
                {isSelected ? (
                  <Check className="h-4 w-4 stroke-[3]" />
                ) : (
                  <span className="h-3 w-3 rounded-xs border border-white/70 block" />
                )}
              </button>
            )}

            {/* Virality Score Pill */}
            <div className={`flex items-center gap-1.5 rounded-full ${scoreBadge.bg} px-3 py-1 text-xs font-extrabold shadow-sm backdrop-blur-md`}>
              <Flame className="h-3.5 w-3.5 fill-current" />
              <span>{clip.virality_score}/100</span>
            </div>
          </div>

          {/* Top-Right: Published Platforms & Duration Badges */}
          <div className="flex items-center gap-1.5">
            {publishedPlatforms.length > 0 && (
              <div
                title={`Uploaded to: ${publishedPlatforms.map((p) => p.platform.replace('_', ' ')).join(', ')}`}
                className="pointer-events-auto flex items-center gap-1 rounded-full bg-slate-900/85 backdrop-blur-md border border-emerald-500/40 px-2 py-1 text-[11px] font-bold text-emerald-300 shadow-xs"
              >
                <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                <div className="flex items-center gap-1 text-[10px] tracking-tight">
                  {publishedPlatforms.map((p) => {
                    const plat = p.platform.toLowerCase();
                    const isYt = plat.includes('youtube');
                    const isIg = plat.includes('instagram');
                    const isFb = plat.includes('facebook');
                    const isTt = plat.includes('tiktok');
                    return (
                      <span key={p.id || p.platform} className="font-extrabold">
                        {isYt && <span className="text-red-400">YT</span>}
                        {isIg && <span className="text-pink-400">IG</span>}
                        {isFb && <span className="text-blue-400">FB</span>}
                        {isTt && <span className="text-slate-200">TT</span>}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Duration Pill */}
            <div className="flex items-center gap-1 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/20 px-2.5 py-1 text-xs font-bold text-white shadow-xs">
              <Clock className="h-3 w-3 text-slate-300" />
              <span>{clip.duration.toFixed(1)}s</span>
            </div>
          </div>
        </div>
      </div>

      {/* Clip Content Details */}
      <div className="flex flex-1 flex-col p-4 sm:p-5 space-y-3.5">
        {/* Smart Edit Badges */}
        {clip.edit_stats && (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Jump Cuts Pill */}
            {clip.edit_stats.jump_cuts_count > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                <Zap className="h-3 w-3 fill-current text-amber-500" />
                <span>{clip.edit_stats.jump_cuts_count} Cuts (-{clip.edit_stats.dead_air_removed_sec}s)</span>
              </span>
            )}

            {/* Narrative Stitch Pill */}
            {clip.edit_stats.segments_count > 1 && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-900/50 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                <Layers className="h-3 w-3 text-purple-500" />
                <span>{clip.edit_stats.segments_count}-Part Stitch</span>
              </span>
            )}

            {/* Hook Strategy Pill */}
            {(clip.edit_stats?.hook_strategy || clip.hook_strategy) && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-900/50 px-2 py-0.5 text-[10px] font-bold text-brand-700 dark:text-brand-300">
                <Sparkles className="h-3 w-3 text-brand-500" />
                <span>{clip.edit_stats?.hook_strategy || clip.hook_strategy}</span>
              </span>
            )}

            {/* Layout Mode Pill */}
            {clip.edit_stats.layout_mode === 'full_crop' ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                <Crop className="h-3 w-3 text-indigo-500" />
                <span>Full 9:16 Crop</span>
              </span>
            ) : clip.edit_stats.layout_mode === 'podcast_headline' || clip.edit_stats.layout_mode === 'podcast_frame' ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                <Mic className="h-3 w-3 text-amber-500" />
                <span>🎙️ Podcast Frame</span>
              </span>
            ) : clip.edit_stats.layout_mode === 'podcast_split' || clip.edit_stats.layout_mode === 'split_screen' ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900/50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                <Users className="h-3 w-3 text-sky-500" />
                <span>👥 2-Speaker Split</span>
              </span>
            ) : clip.edit_stats.dynamic_zooms_count && clip.edit_stats.dynamic_zooms_count > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                <ZoomIn className="h-3 w-3 text-rose-500" />
                <span>Dynamic Zooms</span>
              </span>
            ) : null}
          </div>
        )}

        {/* Small Social Media Uploaded Indicator */}
        {publishedPlatforms.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Live on:</span>
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              {publishedPlatforms.map((pub) => {
                const p = pub.platform.toLowerCase();
                const isYoutube = p.includes('youtube');
                const isInstagram = p.includes('instagram');
                const isFacebook = p.includes('facebook');
                const isTiktok = p.includes('tiktok');

                const label = isYoutube ? 'YouTube' : isInstagram ? 'Instagram' : isFacebook ? 'Facebook' : isTiktok ? 'TikTok' : pub.platform;

                const badgeClasses = isYoutube
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70'
                  : isInstagram
                  ? 'bg-pink-50 dark:bg-pink-950/40 border-pink-200 dark:border-pink-900/50 text-pink-700 dark:text-pink-300 hover:bg-pink-100 dark:hover:bg-pink-950/70'
                  : isFacebook
                  ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700';

                const content = (
                  <span
                    title={`Uploaded to ${label}${pub.platform_url ? ' • Click to view live' : ''}`}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-all shadow-2xs ${badgeClasses}`}
                  >
                    {isYoutube && (
                      <svg width="11" height="11" className="fill-current text-red-600 shrink-0" viewBox="0 0 24 24">
                        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                      </svg>
                    )}
                    {isInstagram && (
                      <svg width="11" height="11" className="fill-current text-pink-600 shrink-0" viewBox="0 0 24 24">
                        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                      </svg>
                    )}
                    {isFacebook && (
                      <svg width="11" height="11" className="fill-current text-blue-600 shrink-0" viewBox="0 0 24 24">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                      </svg>
                    )}
                    {isTiktok && (
                      <svg width="11" height="11" className="fill-current text-slate-900 dark:text-white shrink-0" viewBox="0 0 24 24">
                        <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
                      </svg>
                    )}
                    <span>{label}</span>
                    {pub.platform_url && <ExternalLink className="h-2.5 w-2.5 opacity-60" />}
                  </span>
                );

                if (pub.platform_url) {
                  return (
                    <a
                      key={pub.id || pub.platform}
                      href={pub.platform_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:scale-105 transition-transform cursor-pointer"
                    >
                      {content}
                    </a>
                  );
                }
                return <span key={pub.id || pub.platform}>{content}</span>;
              })}
            </div>
          </div>
        )}

        {/* Clip Title & Index */}
        <div>
          <div className="flex items-center justify-between text-[10px] font-bold tracking-wider text-brand-600 dark:text-brand-400 uppercase">
            <span>Clip #{currentClip.clip_index + 1}</span>
            <span className="text-slate-400 dark:text-slate-500 font-mono font-semibold">{currentClip.file_size_mb ? `${currentClip.file_size_mb} MB` : '1080x1920'}</span>
          </div>
          <h4 className="mt-1 text-sm font-extrabold text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
            {currentClip.title}
          </h4>
        </div>

        {/* Source Video Timestamp & Jump Link */}
        <div className="flex items-center justify-between rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0E1721] px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400">
              <Clock className="h-3.5 w-3.5" />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-slate-700 dark:text-slate-300">Source:</span>
              <span className="font-mono font-extrabold text-brand-600 dark:text-brand-400">
                {formatSecondsToTimestamp(currentClip.start_time)} - {formatSecondsToTimestamp(currentClip.end_time)}
              </span>
              <span className="text-[11px] text-slate-400">({currentClip.duration.toFixed(1)}s)</span>
            </div>
          </div>
          {youtubeJumpUrl && (
            <a
              href={youtubeJumpUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Watch from ${formatSecondsToTimestamp(currentClip.start_time)} on YouTube`}
              className="inline-flex items-center gap-1 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/40 hover:bg-red-100 dark:hover:bg-red-900/60 px-2 py-1 text-[11px] font-bold text-red-600 dark:text-red-400 transition-colors cursor-pointer"
            >
              <span>Watch on YT</span>
              <ExternalLink className="h-2.5 w-2.5 opacity-80" />
            </a>
          )}
        </div>

        {/* Opening Hook Snippet */}
        <div className="rounded-2xl border border-brand-100 dark:border-slate-800 bg-brand-50/60 dark:bg-[#0E1721] p-3">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-brand-700 dark:text-brand-300">
              <Sparkles className="h-3 w-3 text-brand-500" />
              <span>Opening Hook</span>
            </div>
            <button
              type="button"
              onClick={() => setIsEditOpen(true)}
              className="text-[10px] font-bold text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 flex items-center gap-0.5 cursor-pointer"
            >
              <Pencil className="h-2.5 w-2.5" />
              <span>Edit</span>
            </button>
          </div>
          <p className="text-xs italic text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
            &ldquo;{currentClip.hook_text}&rdquo;
          </p>
        </div>

        {/* Peak Moment Banner */}
        {(currentClip.edit_stats?.peak_moment || currentClip.peak_moment) && (
          <div className="rounded-2xl border border-rose-100 dark:border-rose-950/50 bg-rose-50/70 dark:bg-rose-950/20 px-3 py-2 text-xs leading-relaxed">
            <span className="font-bold text-rose-700 dark:text-rose-300">Peak Moment: </span>
            <span className="text-slate-600 dark:text-slate-400">{currentClip.edit_stats?.peak_moment || currentClip.peak_moment}</span>
          </div>
        )}

        {/* Hashtags, Featured People & Channel Context */}
        {((currentClip.social_metadata?.hashtags && currentClip.social_metadata.hashtags.length > 0) ||
          currentClip.social_metadata?.organization_or_channel ||
          (currentClip.social_metadata?.featured_people && currentClip.social_metadata.featured_people.length > 0) ||
          (currentClip.social_metadata?.youtube_tags && currentClip.social_metadata.youtube_tags.length > 0)) && (
          <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1721] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <span>🏷️ Hashtags & Context</span>
              </span>
              <div className="flex items-center gap-2">
                {currentClip.social_metadata?.organization_or_channel && (
                  <span className="text-brand-600 dark:text-brand-400 font-semibold truncate max-w-[130px]" title={currentClip.social_metadata.organization_or_channel}>
                    {currentClip.social_metadata.organization_or_channel}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setIsEditOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 hover:underline cursor-pointer"
                >
                  <Pencil className="h-2.5 w-2.5" />
                  <span>Edit</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1">
              {/* Featured people badges */}
              {currentClip.social_metadata?.featured_people?.map((person, pIdx) => (
                <span
                  key={`person-${pIdx}`}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900/60 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300"
                >
                  <span>👤</span>
                  <span>#{person.replace(/\s+/g, '')}</span>
                </span>
              ))}

              {/* Channel / Organization badge if not shown in header */}
              {currentClip.social_metadata?.organization_or_channel && !currentClip.social_metadata?.hashtags?.some(h => h.toLowerCase().includes(currentClip.social_metadata!.organization_or_channel!.toLowerCase().replace(/\s+/g, ''))) && (
                <span className="inline-flex items-center gap-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  <span>🏢</span>
                  <span>#{currentClip.social_metadata.organization_or_channel.replace(/\s+/g, '')}</span>
                </span>
              )}

              {/* Hashtag chips */}
              {(currentClip.social_metadata?.hashtags || currentClip.social_metadata?.youtube_tags || []).slice(0, 6).map((tag, tIdx) => {
                const displayTag = tag.startsWith('#') ? tag : `#${tag}`;
                return (
                  <span
                    key={`tag-${tIdx}`}
                    className="inline-flex items-center rounded-lg bg-white dark:bg-[#1A2938] border border-slate-200/80 dark:border-slate-700/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    {displayTag}
                  </span>
                );
              })}

              {((currentClip.social_metadata?.hashtags?.length || currentClip.social_metadata?.youtube_tags?.length || 0) > 6) && (
                <span className="text-[10px] text-slate-400 self-center font-medium pl-0.5">
                  +{((currentClip.social_metadata?.hashtags?.length || currentClip.social_metadata?.youtube_tags?.length || 0) - 6)} more
                </span>
              )}
            </div>
          </div>
        )}

        {/* Virality Analysis Accordion */}
        {currentClip.reasoning && (
          <div>
            <button
              type="button"
              onClick={() => setShowReasoning(!showReasoning)}
              className="flex w-full items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1721] px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2938] hover:text-slate-800 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              <span>Why this will go viral</span>
              {showReasoning ? <ChevronUp className="h-3.5 w-3.5 text-slate-500" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-500" />}
            </button>
            {showReasoning && (
              <p className="mt-2 rounded-xl bg-slate-50 dark:bg-[#0E1721] p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 animate-in fade-in duration-200">
                {currentClip.reasoning}
              </p>
            )}
          </div>
        )}

        {/* Action Buttons Footer */}
        <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            {/* Primary Action: Publish / Schedule */}
            <button
              type="button"
              onClick={() => setIsPublishOpen(true)}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs shadow-brand-500/25 transition-all cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Publish / Schedule</span>
            </button>

            {/* Edit Caption / Metadata Button */}
            <button
              type="button"
              onClick={() => setIsEditOpen(true)}
              title="Edit captions, hashtags, and title"
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5 text-brand-500" />
              <span>Edit</span>
            </button>

            {/* Download Video Button */}
            <a
              href={videoUrl}
              download={`viral_clip_${currentClip.clip_index + 1}.mp4`}
              target="_blank"
              rel="noopener noreferrer"
              title="Download 9:16 Video"
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>MP4</span>
            </a>

            {/* Subtitles Link if available */}
            {subtitlesUrl && (
              <a
                href={subtitlesUrl}
                download={`clip_${currentClip.clip_index + 1}.ass`}
                target="_blank"
                rel="noopener noreferrer"
                title="Download .ass Subtitles"
                className="flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <FileText className="h-3.5 w-3.5" />
              </a>
            )}

            {/* Copy Video Link Button */}
            <button
              type="button"
              onClick={handleCopyLink}
              title="Copy Video URL"
              className="flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Share2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Edit Clip Captions & Hashtags Modal */}
      <EditClipModal
        clip={currentClip}
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        onClipUpdated={handleClipUpdated}
      />

      {/* Publish / Schedule Modal */}
      <PublishModal
        clip={currentClip}
        isOpen={isPublishOpen}
        onClose={() => setIsPublishOpen(false)}
        onPublished={() => {
          if (onPostPublished) onPostPublished();
        }}
      />
    </div>
  );
}
