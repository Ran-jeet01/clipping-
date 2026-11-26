'use client';

import React, { useState } from 'react';
import { Sparkles, Loader2, ArrowRight, AlertCircle, Layers, Crop, Tag, ChevronDown, ChevronUp, Award, Mic, Users, Clock, Check } from 'lucide-react';
import { createJob, Job, formatSecondsToTimestamp, parseTimestampInput } from '@/lib/api';

function YoutubeIcon({ className }: { className?: string }) {
  return (
    <svg width="24" height="24" className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

interface JobFormProps {
  onJobCreated: (job: Job) => void;
  isProcessing?: boolean;
}

const DEMO_URL = 'https://www.youtube.com/watch?v=UF8uR6Z6KLc';

export default function JobForm({ onJobCreated, isProcessing }: JobFormProps) {
  const [url, setUrl] = useState('');
  const [numClips, setNumClips] = useState(3);
  const [addSubtitles, setAddSubtitles] = useState(true);
  const [removeSilence, setRemoveSilence] = useState(true);
  const [reframeMode, setReframeMode] = useState<'blur_fill' | 'full_crop' | 'podcast_headline' | 'podcast_split'>('blur_fill');
  const [customPrompt, setCustomPrompt] = useState('');
  const [showRequirements, setShowRequirements] = useState(false);
  const [enableTimeRange, setEnableTimeRange] = useState(false);
  const [timeRangeStart, setTimeRangeStart] = useState('');
  const [timeRangeEnd, setTimeRangeEnd] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startSec = enableTimeRange ? parseTimestampInput(timeRangeStart) : null;
  const endSec = enableTimeRange ? parseTimestampInput(timeRangeEnd) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Please enter a valid YouTube video URL');
      return;
    }

    if (enableTimeRange) {
      if (startSec === null || endSec === null) {
        setError('Please enter both valid start and end timestamps (e.g. 02:30 or 150s) or turn off the custom range toggle.');
        return;
      }
      if (endSec <= startSec) {
        setError(`End timestamp (${timeRangeEnd}) must be greater than start timestamp (${timeRangeStart}).`);
        return;
      }
      if (endSec - startSec < 5) {
        setError('Selected time window must be at least 5 seconds long.');
        return;
      }
    }

    try {
      setLoading(true);
      setError(null);
      const newJob = await createJob(
        url,
        numClips,
        addSubtitles,
        removeSilence,
        reframeMode,
        customPrompt,
        enableTimeRange,
        enableTimeRange ? timeRangeStart.trim() : null,
        enableTimeRange ? timeRangeEnd.trim() : null
      );
      onJobCreated(newJob);
      setUrl('');
      setCustomPrompt('');
      setShowRequirements(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to submit clipping job. Please check backend connection.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleUseDemo = () => {
    setUrl(DEMO_URL);
    setNumClips(3);
    setError(null);
  };

  return (
    <div className="relative overflow-hidden rounded-3xl border border-brand-100 dark:border-slate-800/80 bg-white dark:bg-[#131E29] p-6 sm:p-8 shadow-xs transition-colors">
      <div className="relative z-10 max-w-3xl mx-auto space-y-6">
        {/* Header Block */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 dark:border-brand-900/50 bg-brand-50 dark:bg-brand-950/50 px-3 py-1 text-xs font-semibold text-brand-700 dark:text-brand-300">
            <Sparkles className="h-3.5 w-3.5 text-brand-500" />
            <span>AI Viral Engine • Smart 9:16 Reframing & Subtitles</span>
          </div>
          <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
            Create High-Retention{' '}
            <span className="text-brand-500">
              Shorts from Any Video
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Zero full video downloads. AI finds retention hooks, face-tracks speakers into 9:16 vertical, and generates dynamic karaoke subtitles.
          </p>
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* URL Input Bar */}
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400">
              <YoutubeIcon className="h-5 w-5 text-rose-500" />
            </div>
            <input
              type="text"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Paste YouTube link (e.g. https://www.youtube.com/watch?v=UF8uR6Z6KLc)..."
              disabled={loading || isProcessing}
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] py-3.5 pl-12 pr-28 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#162433] focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 focus:outline-none disabled:opacity-60 transition-all shadow-xs"
            />
            <button
              type="button"
              onClick={handleUseDemo}
              disabled={loading || isProcessing}
              className="absolute right-2.5 top-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-brand-200 dark:hover:border-slate-600 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50/50 dark:hover:bg-[#203347] transition-colors cursor-pointer"
            >
              Demo URL
            </button>
          </div>

          {/* Expandable Bounty & Custom Requirements Section */}
          <div className="pt-0.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowRequirements(!showRequirements)}
                disabled={loading || isProcessing}
                className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${showRequirements || customPrompt.trim()
                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182635] border border-transparent'
                  }`}
              >
                <Tag className="h-3.5 w-3.5 text-amber-500" />
                <span>
                  {customPrompt.trim()
                    ? `Requirements Active (${customPrompt.trim().length} chars)`
                    : '+ Add Bounty & Platform Requirements (Tags, Mentions, Focus)'}
                </span>
                {showRequirements ? (
                  <ChevronUp className="h-3.5 w-3.5 ml-0.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 ml-0.5" />
                )}
              </button>

              {customPrompt.trim() && !showRequirements && (
                <button
                  type="button"
                  onClick={() => setCustomPrompt('')}
                  className="text-[11px] text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 underline cursor-pointer"
                >
                  Clear requirements
                </button>
              )}
            </div>

            {/* Expandable Input Card */}
            {showRequirements && (
              <div className="mt-2.5 rounded-2xl border border-amber-500/30 dark:border-amber-500/20 bg-amber-500/5 dark:bg-[#121c27] p-3.5 sm:p-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                      <Award className="h-4 w-4 text-amber-500" />
                      <span>Clipping Bounty & Platform Requirements</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Paste guidelines from Whop, Kick, TikTok Shop, or creator reward programs. The AI will prioritize matching scenes and auto-insert mandatory @tags, mentions, and hashtags in social descriptions.
                    </p>
                  </div>
                  {customPrompt.trim() && (
                    <button
                      type="button"
                      onClick={() => setCustomPrompt('')}
                      className="text-[11px] font-semibold text-rose-500 hover:text-rose-600 dark:text-rose-400 px-2 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Quick insertion chips */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] font-medium text-slate-400">Quick inserts:</span>
                  <button
                    type="button"
                    onClick={() => setCustomPrompt((prev) => (prev ? `${prev} Must tag @` : 'Must tag @'))}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition-colors"
                  >
                    🏷️ Tag Creator (@...)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPrompt((prev) => (prev ? `${prev} Focus on: ` : 'Focus on: '))}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition-colors"
                  >
                    🎯 Focus Topic
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPrompt((prev) => (prev ? `${prev} Mandatory hashtags: #bounty ` : 'Mandatory hashtags: #bounty '))}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition-colors"
                  >
                    💰 Bounty Tags (#...)
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    rows={3}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    disabled={loading || isProcessing}
                    placeholder="e.g. Must tag @mrbeast and mention 'Feastables' in caption. Select funny moments or challenge reactions. Include #bounty #mrbeast."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] p-3 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 focus:outline-none transition-all resize-y"
                  />
                  <div className="flex justify-end pt-1">
                    <span className="text-[10px] text-slate-400">
                      {customPrompt.length} characters
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Custom Timestamp Range Toggle & Input Card */}
          <div className="pt-0.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setEnableTimeRange(!enableTimeRange)}
                disabled={loading || isProcessing}
                className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${enableTimeRange
                    ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/30'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182635] border border-transparent'
                  }`}
              >
                <Clock className="h-3.5 w-3.5 text-brand-500" />
                <span>
                  {enableTimeRange
                    ? `Time Range: ${timeRangeStart && timeRangeEnd ? `${timeRangeStart} - ${timeRangeEnd}` : 'Active (Enter Times)'}`
                    : '+ Clip Specific Time Range (Start & End Timestamps)'}
                </span>
                {enableTimeRange ? (
                  <ChevronUp className="h-3.5 w-3.5 ml-0.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 ml-0.5" />
                )}
              </button>

              {enableTimeRange && (
                <div className="flex items-center gap-2">
                  {(timeRangeStart || timeRangeEnd) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTimeRangeStart('');
                        setTimeRangeEnd('');
                      }}
                      className="text-[11px] text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 underline cursor-pointer"
                    >
                      Clear times
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEnableTimeRange(false);
                      setTimeRangeStart('');
                      setTimeRangeEnd('');
                    }}
                    className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                  >
                    Disable
                  </button>
                </div>
              )}
            </div>

            {/* Expandable Time Range Card */}
            {enableTimeRange && (
              <div className="mt-2.5 rounded-2xl border border-brand-500/30 dark:border-brand-500/20 bg-brand-500/5 dark:bg-[#121c27] p-3.5 sm:p-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300">
                      <Clock className="h-4 w-4 text-brand-500" />
                      <span>Custom Video Slicing Range</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      The AI will clip exclusively between these two timestamps. Format as <span className="font-mono text-brand-600 dark:text-brand-400 font-bold">MM:SS</span> (e.g. 02:30), <span className="font-mono text-brand-600 dark:text-brand-400 font-bold">HH:MM:SS</span>, or raw seconds (e.g. 150s).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Start Timestamp Input */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Start Timestamp (From):
                    </label>
                    <input
                      type="text"
                      value={timeRangeStart}
                      onChange={(e) => setTimeRangeStart(e.target.value)}
                      placeholder="e.g. 02:30 or 150s"
                      disabled={loading || isProcessing}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] py-2 px-3 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none transition-all font-mono"
                    />
                  </div>

                  {/* End Timestamp Input */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      End Timestamp (To):
                    </label>
                    <input
                      type="text"
                      value={timeRangeEnd}
                      onChange={(e) => setTimeRangeEnd(e.target.value)}
                      placeholder="e.g. 03:15 or 195s"
                      disabled={loading || isProcessing}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] py-2 px-3 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none transition-all font-mono"
                    />
                  </div>
                </div>

                {/* Quick Offset Helpers & Live Status */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/60">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold text-slate-400">Quick end offset:</span>
                    {[30, 45, 60, 90].map((offset) => (
                      <button
                        key={offset}
                        type="button"
                        onClick={() => {
                          const s = parseTimestampInput(timeRangeStart) ?? 0;
                          setTimeRangeEnd(formatSecondsToTimestamp(s + offset));
                        }}
                        className="text-[10px] font-bold px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:text-brand-600 transition-colors cursor-pointer"
                      >
                        +{offset}s
                      </button>
                    ))}
                  </div>

                  {/* Live Validation & Calculation Status */}
                  {startSec !== null && endSec !== null && (
                    <div className="text-[11px]">
                      {endSec > startSec ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3 stroke-[3]" />
                          <span>
                            Window: {formatSecondsToTimestamp(startSec)} - {formatSecondsToTimestamp(endSec)} ({Math.round(endSec - startSec)}s duration)
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-bold text-rose-500 dark:text-rose-400">
                          <AlertCircle className="h-3 w-3" />
                          <span>End timestamp must be greater than start</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Options & Action Row */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 pt-1">
            {/* Controls Group */}
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              {/* Target Clips Selector */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Clips:</span>
                <div className="flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1721] p-1">
                  {[1, 3, 5, 10, 15].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setNumClips(n)}
                      disabled={loading || isProcessing}
                      className={`h-7 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${numClips === n
                          ? 'bg-brand-500 text-white shadow-xs shadow-brand-500/30'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-[#182635]'
                        }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subtitles / Captions ON/OFF Mode Switch */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Captions:</span>
                <button
                  type="button"
                  onClick={() => setAddSubtitles(!addSubtitles)}
                  disabled={loading || isProcessing}
                  className={`group flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer shadow-xs ${addSubtitles
                      ? 'border-brand-500/60 bg-brand-500 text-white shadow-brand-500/25 hover:bg-brand-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0E1721] text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  title={
                    addSubtitles
                      ? 'Captions ON: Dynamic karaoke subtitles will be burned into each clip'
                      : 'Captions OFF: Clean 9:16 vertical video without burned-in text'
                  }
                >
                  <span
                    className={`h-2 w-2 rounded-full ${addSubtitles ? 'bg-white animate-pulse' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                  />
                  <span>{addSubtitles ? 'Captions ON' : 'Captions OFF'}</span>
                </button>
              </div>

              {/* Jump Cuts / Dead-Air Silence Removal ON/OFF Mode Switch */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Jump Cuts:</span>
                <button
                  type="button"
                  onClick={() => setRemoveSilence(!removeSilence)}
                  disabled={loading || isProcessing}
                  className={`group flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer shadow-xs ${removeSilence
                      ? 'border-brand-500/60 bg-brand-500 text-white shadow-brand-500/25 hover:bg-brand-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0E1721] text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  title={
                    removeSilence
                      ? 'Jump Cuts ON: Dead air and pauses >0.35s will be automatically trimmed for high retention'
                      : 'Jump Cuts OFF: Natural pauses and uncut original audio timing preserved'
                  }
                >
                  <span
                    className={`h-2 w-2 rounded-full ${removeSilence ? 'bg-white animate-pulse' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                  />
                  <span>{removeSilence ? 'Jump Cuts ON' : 'Jump Cuts OFF'}</span>
                </button>
              </div>

              {/* 9:16 Video Layout Mode Switch */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">9:16 Mode:</span>
                <div className="flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1721] p-1">
                  <button
                    type="button"
                    onClick={() => setReframeMode('blur_fill')}
                    disabled={loading || isProcessing}
                    className={`h-7 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${reframeMode === 'blur_fill'
                        ? 'bg-brand-500 text-white shadow-xs shadow-brand-500/30'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-[#182635]'
                      }`}
                    title="Blur Fill: 16:9 video centered with ambient blurred background bars top and bottom, captions in bottom bar"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Blur Fill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReframeMode('full_crop')}
                    disabled={loading || isProcessing}
                    className={`h-7 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${reframeMode === 'full_crop'
                        ? 'bg-brand-500 text-white shadow-xs shadow-brand-500/30'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-[#182635]'
                      }`}
                    title="Full 9:16 Crop: Real 9:16 vertical crop filling the whole screen with zero quality loss and dynamic captions overlaid directly on top"
                  >
                    <Crop className="h-3.5 w-3.5" />
                    <span>Full 9:16 Crop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReframeMode('podcast_headline');
                      setRemoveSilence(true);
                      setAddSubtitles(true);
                    }}
                    disabled={loading || isProcessing}
                    className={`h-7 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${reframeMode === 'podcast_headline'
                        ? 'bg-brand-500 text-white shadow-xs shadow-brand-500/30'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-[#182635]'
                      }`}
                    title="Podcast Frame (The Diary of a CEO format): Top Hook Headline Card + Cinematic 16:9 Center Window + Ambient Studio Blur. Perfect for podcasts that switch camera angles between host and guest!"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>Podcast Frame</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReframeMode('podcast_split');
                      setRemoveSilence(true);
                      setAddSubtitles(true);
                    }}
                    disabled={loading || isProcessing}
                    className={`h-7 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${reframeMode === 'podcast_split'
                        ? 'bg-brand-500 text-white shadow-xs shadow-brand-500/30'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-[#182635]'
                      }`}
                    title="2-Speaker Split: Dual Host & Guest stacked frames (top/bottom) + Top Hook Headline Bar + Center Divider Subtitles (For wide desk shots where both people appear on screen together)"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>2-Speaker Split</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Submit Action */}
            <button
              type="submit"
              disabled={loading || isProcessing || !url.trim()}
              className="w-full lg:w-auto flex items-center justify-center gap-2 rounded-2xl bg-brand-500 hover:bg-brand-600 px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-md shadow-brand-500/25 hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Submitting Project...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Generate Viral Clips</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          {/* Error Message */}
          {error && (
            <div className="flex items-center gap-2 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in duration-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
              <span>{error}</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
