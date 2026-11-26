'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { 
  Film, 
  Trash2, 
  RefreshCw, 
  ExternalLink, 
  Share2,
  Square,
  Sparkles,
  Plus,
  Layers,
  ChevronDown,
  Clock,
  Play,
  CheckSquare,
  Send,
  Check
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import Header from '@/components/Header';
import JobForm from '@/components/JobForm';
import JobProgress from '@/components/JobProgress';
import ClipCard from '@/components/ClipCard';
import SocialQueue from '@/components/SocialQueue';
import BackendStatusModal from '@/components/BackendStatusModal';
import PublishModal from '@/components/PublishModal';
import { getJobs, deleteJob, Job, Clip, getJobById, stopJob, getHealth } from '@/lib/api';

interface DashboardProps {
  initialTab?: 'studio' | 'library' | 'social';
}

export default function Dashboard({ initialTab = 'studio' }: DashboardProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeDashboardTab, setActiveDashboardTab] = useState<'studio' | 'library' | 'social'>(initialTab);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Multi-clip selection states for batch publishing
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(new Set());
  const [isBatchPublishOpen, setIsBatchPublishOpen] = useState(false);

  // Responsive default: close sidebar on small screens on initial mount
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [backendStatus, setBackendStatus] = useState<'connected' | 'checking' | 'disconnected'>('checking');
  const [oauthBanner, setOauthBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Sync tab with URL pathname and search parameters
  useEffect(() => {
    if (pathname === '/library') {
      setActiveDashboardTab('library');
    } else if (pathname === '/social') {
      setActiveDashboardTab('social');
    } else if (pathname === '/' || pathname === '/studio') {
      setActiveDashboardTab('studio');
    }

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      if (tabParam === 'library') {
        setActiveDashboardTab('library');
      } else if (tabParam === 'social') {
        setActiveDashboardTab('social');
      } else if (tabParam === 'studio') {
        setActiveDashboardTab('studio');
      }
    }
  }, [pathname]);

  const handleTabChange = (tab: 'studio' | 'library' | 'social') => {
    setActiveDashboardTab(tab);
    const targetPath = tab === 'studio' ? '/' : `/${tab}`;
    if (pathname !== targetPath) {
      router.push(targetPath);
    }
  };

  // Initial load & OAuth detection
  useEffect(() => {
    let isMounted = true;

    // Detect OAuth redirect status
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const oauthParam = urlParams.get('oauth');
      if (oauthParam === 'youtube_connected') {
        setOauthBanner({
          type: 'success',
          message: '🎉 Real YouTube Channel successfully connected via OAuth 2.0! Ready for live publishing.',
        });
        handleTabChange('social');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (oauthParam === 'meta_connected') {
        const connectedSummary = urlParams.get('connected');
        setOauthBanner({
          type: 'success',
          message: connectedSummary
            ? `🎉 Meta OAuth connected: ${connectedSummary}. Ready for live Instagram & Facebook Reels publishing!`
            : '🎉 Real Instagram & Facebook accounts connected via Meta OAuth 2.0!',
        });
        handleTabChange('social');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (oauthParam === 'meta_error') {
        const msg = urlParams.get('msg') || 'Meta authentication failed';
        setOauthBanner({
          type: 'error',
          message: `Meta (Instagram/Facebook) connection error: ${msg}`,
        });
        window.history.replaceState({}, '', window.location.pathname);
      } else if (oauthParam === 'tiktok_connected') {
        const connectedSummary = urlParams.get('connected');
        setOauthBanner({
          type: 'success',
          message: connectedSummary
            ? `🎉 TikTok Creator '${connectedSummary}' connected via Login Kit v2! Ready for live TikTok publishing.`
            : '🎉 Real TikTok account connected via Login Kit OAuth 2.0!',
        });
        handleTabChange('social');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (oauthParam === 'tiktok_error') {
        const msg = urlParams.get('msg') || 'TikTok authentication failed';
        setOauthBanner({
          type: 'error',
          message: `TikTok connection error: ${msg}`,
        });
        handleTabChange('social');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (oauthParam === 'error') {
        const msg = urlParams.get('msg') || 'Authentication failed';
        setOauthBanner({
          type: 'error',
          message: `YouTube connection error: ${msg}`,
        });
        window.history.replaceState({}, '', window.location.pathname);
      }
    }

    // Health check
    getHealth()
      .then((health) => {
        if (!isMounted) return;
        setBackendStatus(health.status === 'ok' ? 'connected' : 'disconnected');
      })
      .catch(() => {
        if (!isMounted) return;
        setBackendStatus('disconnected');
      });

    // Fetch initial jobs
    getJobs()
      .then((data) => {
        if (!isMounted) return;
        setJobs(data);

        // Check if any job is currently in progress
        const ongoing = data.find(
          (j) => j.status !== 'completed' && j.status !== 'failed' && j.status !== 'cancelled'
        );
        if (ongoing) {
          setActiveJobId(ongoing.id);
        }

        if (data.length > 0) {
          setSelectedJobId(data[0].id);
        } else {
          setSelectedJobId(null);
        }
      })
      .catch((err) => {
        console.error('Failed to load jobs list:', err);
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const [data, health] = await Promise.all([getJobs(), getHealth().catch(() => null)]);
      setJobs(data);
      if (health) {
        setBackendStatus(health.status === 'ok' ? 'connected' : 'disconnected');
      }
      if (data.length > 0) {
        setSelectedJobId((prev) => (prev && data.some((j) => j.id === prev) ? prev : data[0].id));
      } else {
        setSelectedJobId(null);
      }
    } catch (err) {
      console.error('Failed to refresh jobs:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const handleJobCreated = (newJob: Job) => {
    setJobs((prev) => [newJob, ...prev.filter((j) => j.id !== newJob.id)]);
    setActiveJobId(newJob.id);
    setSelectedJobId(newJob.id);
    handleTabChange('studio');
  };

  const handleJobUpdated = (updatedJob: Job) => {
    setJobs((prev) =>
      prev.map((j) => (j.id === updatedJob.id ? { ...j, ...updatedJob } : j))
    );
    if (updatedJob.status === 'completed' || updatedJob.status === 'cancelled') {
      setSelectedJobId(updatedJob.id);
    }
  };

  const handleJobCompleted = async (completedJob: Job) => {
    setActiveJobId(null);
    try {
      const refreshed = await getJobById(completedJob.id);
      setJobs((prev) =>
        prev.map((j) => (j.id === refreshed.id ? refreshed : j))
      );
      setSelectedJobId(refreshed.id);
    } catch (err) {
      console.error('Failed to refresh completed job:', err);
    }
  };

  const handleClipUpdated = (updatedClip: Clip) => {
    setJobs((prevJobs) =>
      prevJobs.map((job) => ({
        ...job,
        clips: (job.clips || []).map((c) => (c.id === updatedClip.id ? updatedClip : c)),
      }))
    );
  };

  const handleDeleteJob = async (jobId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this clipping job and all its generated files?')) {
      return;
    }

    try {
      await deleteJob(jobId);
      const remaining = jobs.filter((j) => j.id !== jobId);
      setJobs(remaining);

      if (activeJobId === jobId) {
        setActiveJobId(null);
      }
      if (selectedJobId === jobId) {
        setSelectedJobId(remaining.length > 0 ? remaining[0].id : null);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      alert(`Could not delete job: ${message}`);
    }
  };

  const handleStopSelectedJob = async (jobId: string) => {
    if (!confirm('Stop processing this video job?')) {
      return;
    }

    try {
      const updatedJob = await stopJob(jobId);
      if (updatedJob) {
        handleJobUpdated(updatedJob);
      }
      if (activeJobId === jobId) {
        setActiveJobId(null);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      alert(`Could not stop job: ${message}`);
    }
  };

  const handleToggleClipSelect = (clipId: string) => {
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      if (next.has(clipId)) {
        next.delete(clipId);
      } else {
        next.add(clipId);
      }
      return next;
    });
  };

  const handleToggleSelectAllClips = () => {
    if (!selectedJob || !selectedJob.clips) return;
    if (selectedClipIds.size === selectedJob.clips.length) {
      setSelectedClipIds(new Set());
    } else {
      setSelectedClipIds(new Set(selectedJob.clips.map((c) => c.id)));
    }
  };

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || null;
  const isSelectedJobActive =
    selectedJob &&
    selectedJob.status !== 'completed' &&
    selectedJob.status !== 'failed' &&
    selectedJob.status !== 'cancelled';

  // Count total clips across all projects
  const totalClipsCount = jobs.reduce((acc, j) => acc + (j.clips?.length || 0), 0);

  return (
    <div className="min-h-screen bg-[#EAF8FA] dark:bg-[#0B131B] text-slate-800 dark:text-slate-100 flex transition-colors duration-200">
      {/* Left Sidebar */}
      <Sidebar
        activeTab={activeDashboardTab}
        setActiveTab={handleTabChange}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        backendStatus={backendStatus}
        clipCount={totalClipsCount}
        onOpenStatusModal={() => setStatusModalOpen(true)}
      />

      {/* Main Layout Area */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${
        sidebarOpen ? 'lg:pl-64' : 'lg:pl-0'
      }`}>
        {/* Top Header */}
        <Header
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          activeJobId={activeJobId}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          backendStatus={backendStatus}
          onOpenStatusModal={() => setStatusModalOpen(true)}
        />

        {/* Diagnostic Backend Status Modal */}
        <BackendStatusModal
          isOpen={statusModalOpen}
          onClose={() => setStatusModalOpen(false)}
        />

        {/* Content Body */}
        <main className="flex-1 px-4 sm:px-8 py-8 space-y-8 max-w-7xl w-full mx-auto">
          {/* OAuth Notification Banner */}
          {oauthBanner && (
            <div
              className={`flex items-center justify-between rounded-2xl p-4 text-xs font-semibold shadow-xs ${
                oauthBanner.type === 'success'
                  ? 'border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
              }`}
            >
              <span>{oauthBanner.message}</span>
              <button
                type="button"
                onClick={() => setOauthBanner(null)}
                className="font-bold underline text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Page Title & Action Ribbon */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
                {activeDashboardTab === 'studio' && 'Video Clipping Studio'}
                {activeDashboardTab === 'library' && 'Shorts Video Library'}
                {activeDashboardTab === 'social' && 'Social Publishing Hub'}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium">
                {activeDashboardTab === 'studio' && 'Transform long-form YouTube videos into high-retention 9:16 vertical shorts.'}
                {activeDashboardTab === 'library' && 'Browse, preview, and download your library of AI-generated vertical video clips.'}
                {activeDashboardTab === 'social' && 'Schedule and automatically publish your shorts to YouTube, Instagram, and TikTok.'}
              </p>
            </div>

            {/* Right Action Controls */}
            <div className="flex items-center gap-3">
              {/* Quick Status Pill */}
              <div className="hidden sm:flex items-center gap-2 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#131E29] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 shadow-xs">
                <span>{jobs.length} Projects</span>
                <span>•</span>
                <span className="text-brand-600 dark:text-brand-400">{totalClipsCount} Shorts</span>
              </div>

              {/* Action Button: Add Video */}
              <button
                type="button"
                onClick={() => {
                  handleTabChange('studio');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex items-center gap-1.5 rounded-full bg-brand-500 hover:bg-brand-600 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-brand-500/20 hover:scale-[1.01] active:scale-[0.99] transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Video</span>
              </button>
            </div>
          </div>

          {/* VIEW 1 & 2: STUDIO & LIBRARY */}
          {(activeDashboardTab === 'studio' || activeDashboardTab === 'library') && (
            <div className="space-y-8 animate-in fade-in duration-200">
              {/* Video Submission Dock (only shown in Studio) */}
              {activeDashboardTab === 'studio' && (
                <section>
                  <JobForm 
                    onJobCreated={handleJobCreated} 
                    isProcessing={!!activeJobId} 
                  />
                </section>
              )}

              {/* Active Job Real-Time Progress Tracker */}
              {activeJobId && (
                <section className="animate-in fade-in slide-in-from-top-4 duration-300">
                  <JobProgress
                    jobId={activeJobId}
                    onJobUpdated={handleJobUpdated}
                    onJobCompleted={handleJobCompleted}
                    onDismiss={() => setActiveJobId(null)}
                  />
                </section>
              )}

              {/* Main Surface Container */}
              <section className="rounded-3xl border border-brand-100 dark:border-slate-800/80 bg-white dark:bg-[#131E29] p-6 sm:p-8 shadow-xs space-y-6">
                {/* Project Selection Tabs */}
                {jobs.length > 0 && (
                  <div className="space-y-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                      <span>Recent Video Projects</span>
                      <span className="text-brand-600 dark:text-brand-400 font-mono">{jobs.length} loaded</span>
                    </div>

                    <div className="flex items-center gap-2.5 overflow-x-auto pb-2 scrollbar-none">
                      {jobs.map((job) => {
                        const isSelected = job.id === selectedJobId;
                        const isRunning = job.status !== 'completed' && job.status !== 'failed' && job.status !== 'cancelled';
                        return (
                          <div
                            key={job.id}
                            onClick={() => {
                              setSelectedJobId(job.id);
                              setSelectedClipIds(new Set());
                            }}
                            className={`group relative flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-2.5 text-xs font-bold transition-all whitespace-nowrap shadow-xs ${
                              isSelected
                                ? 'border-brand-500 bg-brand-500 text-white shadow-sm shadow-brand-500/25'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1721] text-slate-600 dark:text-slate-300 hover:border-brand-200 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-[#182635] hover:text-brand-700 dark:hover:text-brand-300'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span>
                                {job.id === 'seed-stanford-jobs-2005'
                                  ? 'Steve Jobs 2005 (Demo)'
                                  : `Video ${job.video_id || job.id.slice(0, 6)}`}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {job.clips?.length || 0} clips
                              </span>
                              {isRunning && (
                                <span className="h-2 w-2 rounded-full bg-amber-300 animate-ping" />
                              )}
                            </div>

                            {/* Delete button on hover */}
                            <button
                              type="button"
                              onClick={(e) => handleDeleteJob(job.id, e)}
                              title="Delete Project"
                              className={`p-1 transition-opacity cursor-pointer ${
                                isSelected ? 'text-white/70 hover:text-white' : 'text-slate-400 hover:text-rose-600 dark:hover:text-rose-400'
                              }`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Selected Job Info Ribbon */}
                {selectedJob && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1721] px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200">Source:</span>
                      <a
                        href={selectedJob.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-brand-600 dark:text-brand-400 hover:underline font-mono"
                      >
                        <span className="truncate max-w-xs sm:max-w-md">{selectedJob.source_url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>

                    <div className="flex items-center gap-3">
                      {selectedJob.status !== 'completed' && selectedJob.status !== 'failed' && selectedJob.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handleStopSelectedJob(selectedJob.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 px-3 py-1 text-xs font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                          title="Stop clipping this video"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          <span>Stop Clipping</span>
                        </button>
                      )}
                      <span>
                        Status:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400 uppercase font-bold">
                          {selectedJob.status}
                        </strong>
                      </span>
                      <span>•</span>
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {selectedJob.clips?.length || 0} Short(s) Ready
                      </span>
                    </div>
                  </div>
                )}

                {/* Batch Selection & Multi-Publish Toolbar */}
                {selectedJob && selectedJob.clips && selectedJob.clips.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-100 dark:border-slate-800 bg-brand-50/50 dark:bg-[#0E1721] p-3.5 text-xs animate-in fade-in duration-200">
                    <div className="flex items-center gap-3">
                      {/* Select All Button */}
                      <button
                        type="button"
                        onClick={handleToggleSelectAllClips}
                        className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#22364a] transition-colors cursor-pointer shadow-xs"
                      >
                        {selectedClipIds.size === selectedJob.clips.length ? (
                          <>
                            <CheckSquare className="h-4 w-4 text-brand-500" />
                            <span>Deselect All</span>
                          </>
                        ) : (
                          <>
                            <Square className="h-4 w-4 text-slate-400" />
                            <span>Select All ({selectedJob.clips.length})</span>
                          </>
                        )}
                      </button>

                      {/* Selected counter badge */}
                      <span className="font-semibold text-slate-600 dark:text-slate-400">
                        <strong className="text-brand-600 dark:text-brand-400">{selectedClipIds.size}</strong> of {selectedJob.clips.length} clip(s) selected
                      </span>
                    </div>

                    {/* Batch Actions */}
                    <div className="flex items-center gap-2">
                      {selectedClipIds.size > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => setSelectedClipIds(new Set())}
                            className="rounded-xl px-2.5 py-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-medium transition-colors cursor-pointer"
                          >
                            Clear Selection
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsBatchPublishOpen(true)}
                            className="flex items-center gap-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 px-4 py-2 font-bold text-white shadow-sm shadow-brand-500/25 hover:scale-[1.01] active:scale-[0.99] transition-all cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Publish Selected ({selectedClipIds.size})</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Clips Grid Area */}
                {loading ? (
                  <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0E1721]/50">
                    <RefreshCw className="h-6 w-6 animate-spin text-brand-500" />
                  </div>
                ) : selectedJob && selectedJob.clips && selectedJob.clips.length > 0 ? (
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {selectedJob.clips.map((clip, idx) => (
                      <ClipCard
                        key={clip.id || idx}
                        clip={clip}
                        index={idx}
                        isSelected={selectedClipIds.has(clip.id)}
                        onToggleSelect={handleToggleClipSelect}
                        onPostPublished={handleRefresh}
                        onClipUpdated={handleClipUpdated}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#0E1721]/40 p-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 mb-3 border border-brand-100 dark:border-brand-900/40">
                      <Film className="h-6 w-6" />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">No clips generated yet</h3>
                    <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                      {isSelectedJobActive
                        ? 'Your clips are actively processing. They will appear here one by one as they finish rendering!'
                        : 'Paste a YouTube video URL above to extract high-retention 9:16 shorts.'}
                    </p>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* VIEW 3: SOCIAL PUBLISHING HUB */}
          {activeDashboardTab === 'social' && (
            <div className="animate-in fade-in duration-200">
              <SocialQueue onPostUpdated={handleRefresh} />
            </div>
          )}
        </main>

        {/* Batch Publish Modal for Selected Clips */}
        <PublishModal
          clips={selectedJob?.clips?.filter((c) => selectedClipIds.has(c.id)) || []}
          isOpen={isBatchPublishOpen}
          onClose={() => setIsBatchPublishOpen(false)}
          onPublished={() => {
            handleRefresh();
            setSelectedClipIds(new Set());
          }}
        />

        {/* Footer */}
        <footer className="mt-auto border-t border-brand-100/60 dark:border-slate-800/80 bg-white dark:bg-[#0E1721] py-6 text-center text-xs text-slate-400 dark:text-slate-500 transition-colors">
          <p>AutoClip AI Studio • Powered by Gemini 2.5, yt-dlp, OpenCV, Faster-Whisper, and FFmpeg</p>
        </footer>
      </div>
    </div>
  );
}
