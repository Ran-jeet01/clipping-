'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, CheckCircle2, AlertTriangle, Clock, Film, Sparkles, Layers, Square, XCircle, Tag } from 'lucide-react';
import { getJobById, stopJob, Job, JobStatus, formatSecondsToTimestamp } from '@/lib/api';

interface JobProgressProps {
  jobId: string;
  onJobCompleted?: (job: Job) => void;
  onJobUpdated?: (job: Job) => void;
  onDismiss?: () => void;
}

const STATUS_LABELS: Record<JobStatus, { label: string; color: string; icon: React.ComponentType<{ className?: string }> }> = {
  queued: {
    label: 'Queued in Engine',
    color: 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
    icon: Clock,
  },
  extracting_transcript: {
    label: 'Extracting Transcript',
    color: 'border-brand-200 dark:border-brand-900/60 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300',
    icon: Film,
  },
  selecting_hooks: {
    label: 'Gemini Viral Analysis',
    color: 'border-purple-200 dark:border-purple-900/60 bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300',
    icon: Sparkles,
  },
  processing_clips: {
    label: 'Generating 9:16 Shorts',
    color: 'border-brand-200 dark:border-brand-900/60 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300',
    icon: Layers,
  },
  completed: {
    label: 'Clips Ready',
    color: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
    icon: CheckCircle2,
  },
  failed: {
    label: 'Processing Failed',
    color: 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
    icon: AlertTriangle,
  },
  cancelled: {
    label: 'Clipping Stopped',
    color: 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
    icon: XCircle,
  },
};

export default function JobProgress({ jobId, onJobCompleted, onJobUpdated, onDismiss }: JobProgressProps) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);

  const onJobUpdatedRef = useRef(onJobUpdated);
  const onJobCompletedRef = useRef(onJobCompleted);

  useEffect(() => {
    onJobUpdatedRef.current = onJobUpdated;
    onJobCompletedRef.current = onJobCompleted;
  }, [onJobUpdated, onJobCompleted]);

  useEffect(() => {
    let isMounted = true;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    async function fetchStatus() {
      try {
        const data = await getJobById(jobId);
        if (!isMounted) return;
        setJob(data);
        if (onJobUpdatedRef.current) onJobUpdatedRef.current(data);

        if (data.status === 'completed') {
          if (onJobCompletedRef.current) onJobCompletedRef.current(data);
          if (pollInterval) clearInterval(pollInterval);
        } else if (data.status === 'failed') {
          setError(data.error_message || 'Job failed during execution.');
          if (pollInterval) clearInterval(pollInterval);
        } else if (data.status === 'cancelled') {
          if (onJobCompletedRef.current) onJobCompletedRef.current(data);
          if (pollInterval) clearInterval(pollInterval);
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        const msg = err instanceof Error ? err.message : 'Failed to retrieve progress status';
        console.error('Job polling error:', msg);
      }
    }

    fetchStatus();
    pollInterval = setInterval(fetchStatus, 2000);

    return () => {
      isMounted = false;
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [jobId]);

  const handleStop = async () => {
    if (!job || stopping) return;
    const confirmStop = confirm(
      'Are you sure you want to stop this clipping job? Completed clips will be preserved.'
    );
    if (!confirmStop) return;

    try {
      setStopping(true);
      const updatedJob = await stopJob(job.id);
      if (updatedJob) {
        setJob(updatedJob);
        if (onJobUpdatedRef.current) onJobUpdatedRef.current(updatedJob);
        if (onJobCompletedRef.current) onJobCompletedRef.current(updatedJob);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to stop job';
      alert(msg);
    } finally {
      setStopping(false);
    }
  };

  if (!job) {
    return (
      <div className="flex items-center justify-center p-6 rounded-3xl border border-brand-100 dark:border-slate-800 bg-white dark:bg-[#131E29] shadow-xs">
        <Loader2 className="h-5 w-5 animate-spin text-brand-500 mr-3" />
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Connecting to render engine for Job #{jobId.slice(0, 8)}...</span>
      </div>
    );
  }

  const statusMeta = STATUS_LABELS[job.status] || STATUS_LABELS.queued;
  const StatusIcon = statusMeta.icon;
  const isFinished = job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled';

  return (
    <div className="relative overflow-hidden rounded-3xl border border-brand-100 dark:border-slate-800/80 bg-white dark:bg-[#131E29] p-5 sm:p-7 shadow-xs transition-colors">
      {/* Top Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 font-bold">
              PIPELINE JOB #{job.id.slice(0, 8)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
              Target: {job.num_clips} {job.num_clips === 1 ? 'Short' : 'Shorts'}
            </span>
          </div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100 mt-1.5 flex items-center gap-2">
            {!isFinished && <span className="h-2.5 w-2.5 rounded-full bg-brand-500 animate-ping" />}
            <span>{job.current_step || 'Processing video stream...'}</span>
          </h3>
        </div>

        {/* Action Controls & Status Badge */}
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          {!isFinished && (
            <button
              type="button"
              onClick={handleStop}
              disabled={stopping}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 px-3.5 py-1 text-xs font-bold text-rose-600 dark:text-rose-400 transition-colors disabled:opacity-50 cursor-pointer"
              title="Stop clipping and save completed clips"
            >
              {stopping ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Stopping...</span>
                </>
              ) : (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop Clipping</span>
                </>
              )}
            </button>
          )}

          {/* Status Badge */}
          <div className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.color}`}>
            {!isFinished ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <StatusIcon className="h-3.5 w-3.5" />
            )}
            <span>{statusMeta.label}</span>
          </div>

          {isFinished && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-full px-3 py-1 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              title="Dismiss progress view"
            >
              Dismiss
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar Container */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs font-bold">
          <span className="text-slate-500 dark:text-slate-400">Rendering Pipeline Progress</span>
          <span className="text-brand-600 dark:text-brand-400 font-mono">{job.progress_pct}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full transition-all duration-500 ease-out ${
              job.status === 'failed'
                ? 'bg-rose-500'
                : job.status === 'cancelled'
                ? 'bg-amber-500'
                : job.status === 'completed'
                ? 'bg-emerald-500'
                : 'bg-brand-500'
            }`}
            style={{ width: `${Math.max(5, Math.min(100, job.progress_pct))}%` }}
          />
        </div>
      </div>

      {/* Custom Bounty / Requirements Badge if present */}
      {job.custom_prompt && (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <Tag className="h-3.5 w-3.5 shrink-0 text-amber-500 mt-0.5" />
          <div className="truncate">
            <span className="font-bold">Bounty / Requirements: </span>
            <span className="text-slate-600 dark:text-slate-300 font-normal">{job.custom_prompt}</span>
          </div>
        </div>
      )}

      {/* Custom Time Range Window Badge if present */}
      {job.time_range_start !== null && job.time_range_start !== undefined && job.time_range_end !== null && job.time_range_end !== undefined && (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-brand-500/25 bg-brand-500/5 px-3 py-2 text-xs text-brand-800 dark:text-brand-200">
          <Clock className="h-3.5 w-3.5 shrink-0 text-brand-500 mt-0.5" />
          <div className="truncate">
            <span className="font-bold">Custom Time Window: </span>
            <span className="font-mono font-semibold text-brand-700 dark:text-brand-300">
              {formatSecondsToTimestamp(job.time_range_start)} - {formatSecondsToTimestamp(job.time_range_end)}
            </span>
            <span className="text-slate-400 font-normal ml-1">
              ({Math.round(job.time_range_end - job.time_range_start)}s duration)
            </span>
          </div>
        </div>
      )}

      {/* Pipeline Steps Tracker */}
      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: '1. Transcript', key: 'extracting_transcript' },
          { label: '2. Gemini Hooks', key: 'selecting_hooks' },
          { label: '3. Face Tracking', key: 'processing_clips' },
          { label: '4. Subtitles & Finish', key: 'completed' },
        ].map((step, idx) => {
          const isDone =
            job.status === 'completed' ||
            (idx === 0 && job.status !== 'queued') ||
            (idx === 1 && job.status === 'processing_clips') ||
            (idx === 2 && job.progress_pct >= 60);

          const isCurrent =
            job.status === step.key ||
            (idx === 0 && job.status === 'queued') ||
            (idx === 2 && job.status === 'processing_clips' && job.progress_pct < 60);

          return (
            <div
              key={step.label}
              className={`flex items-center gap-2 rounded-2xl border p-2.5 text-xs font-bold transition-all ${
                isDone
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : isCurrent
                  ? 'border-brand-300 dark:border-brand-700/60 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300'
                  : 'border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E1721] text-slate-400 dark:text-slate-500'
              }`}
            >
              <div
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                  isDone
                    ? 'bg-emerald-500 text-white'
                    : isCurrent
                    ? 'bg-brand-500 text-white animate-pulse'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                {isDone ? '✓' : idx + 1}
              </div>
              <span className="truncate">{step.label}</span>
            </div>
          );
        })}
      </div>

      {/* Error Message Box */}
      {error && (
        <div className="mt-4 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          <div className="font-bold flex items-center gap-1.5 mb-1">
            <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
            <span>Pipeline Execution Error:</span>
          </div>
          <p className="font-mono text-[11px] whitespace-pre-wrap break-all">{error}</p>
        </div>
      )}
    </div>
  );
}
