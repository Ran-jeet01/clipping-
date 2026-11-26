'use client';

import React, { useState, useEffect } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  AlertCircle,
  Radio,
  Loader2,
} from 'lucide-react';
import {
  ScheduledPost,
  SocialAccount,
  getScheduledPosts,
  getSocialAccounts,
  connectSocialAccount,
  deleteScheduledPost,
  disconnectSocialAccount,
  getOAuthUrl,
  getMetaOAuthUrl,
  getTikTokOAuthUrl,
} from '@/lib/api';

interface SocialQueueProps {
  onPostUpdated?: () => void;
}

export default function SocialQueue({ onPostUpdated }: SocialQueueProps) {
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [activeTab, setActiveTab] = useState<'queue' | 'history' | 'accounts'>('queue');
  const [refreshing, setRefreshing] = useState(false);
  const [connectingOAuth, setConnectingOAuth] = useState(false);

  // New account form
  const [showConnectForm, setShowConnectForm] = useState(false);
  const [newPlatform, setNewPlatform] = useState('youtube');
  const [newAccountName, setNewAccountName] = useState('');
  const [newChannelId, setNewChannelId] = useState('');
  const [isSubmittingAccount, setIsSubmittingAccount] = useState(false);

  const fetchData = async (showSpinner = true) => {
    try {
      if (showSpinner) setRefreshing(true);
      const [fetchedPosts, fetchedAccounts] = await Promise.all([
        getScheduledPosts(),
        getSocialAccounts(),
      ]);
      setPosts(fetchedPosts);
      setAccounts(fetchedAccounts);
    } catch (err) {
      console.error('Failed to load social publishing data:', err);
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Auto-poll every 2.5 seconds while posts are in queue or uploading
  const hasActiveUploads = posts.some(
    (p) => p.status === 'queued' || p.status === 'uploading'
  );

  useEffect(() => {
    if (!hasActiveUploads) return;
    const timer = setInterval(() => {
      fetchData(false);
      if (onPostUpdated) onPostUpdated();
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActiveUploads]);

  const handleRefresh = async () => {
    await fetchData(true);
    if (onPostUpdated) onPostUpdated();
  };

  const handleDeletePost = async (postId: string) => {
    const targetPost = posts.find((p) => p.id === postId);
    const confirmPrompt =
      targetPost?.status === 'uploading'
        ? 'This upload is marked as in-progress. Force cancel and remove it from the queue?'
        : 'Cancel and delete this post?';
    if (!confirm(confirmPrompt)) return;
    try {
      await deleteScheduledPost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (onPostUpdated) onPostUpdated();
    } catch {
      alert('Could not cancel post');
    }
  };

  const handleClearSandboxPosts = async () => {
    if (!confirm('Remove all simulated/test sandbox posts from history?')) return;
    try {
      const sandboxPosts = posts.filter(
        (p) =>
          p.platform_post_id?.startsWith('yt_') ||
          p.platform_post_id?.startsWith('ig_') ||
          p.platform_post_id?.startsWith('tt_')
      );
      await Promise.all(sandboxPosts.map((p) => deleteScheduledPost(p.id)));
      setPosts((prev) =>
        prev.filter(
          (p) =>
            !p.platform_post_id?.startsWith('yt_') &&
            !p.platform_post_id?.startsWith('ig_') &&
            !p.platform_post_id?.startsWith('tt_')
        )
      );
      if (onPostUpdated) onPostUpdated();
    } catch {
      alert('Could not remove sandbox posts');
    }
  };

  const handleConnectAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccountName.trim()) return;
    try {
      setIsSubmittingAccount(true);
      const created = await connectSocialAccount({
        platform: newPlatform,
        account_name: newAccountName.trim(),
        channel_id: newChannelId.trim() || undefined,
        mode: 'sandbox',
      });
      setAccounts((prev) => [...prev, created]);
      setNewAccountName('');
      setNewChannelId('');
      setShowConnectForm(false);
    } catch {
      alert('Failed to connect social account');
    } finally {
      setIsSubmittingAccount(false);
    }
  };

  const startOAuthFlow = async (
    fetchUrl: () => Promise<{ url: string; auth_url?: string; mode?: string; message?: string }>,
    label: string
  ) => {
    try {
      setConnectingOAuth(true);
      const res = await fetchUrl();
      if (res?.mode === 'unconfigured') {
        alert(
          res.message ||
            `${label} credentials are not configured yet. Paste App ID & App Secret into backend/meta_secret.json or .env.`
        );
        return;
      }
      const targetUrl = res?.auth_url || res?.url;
      if (targetUrl) {
        window.location.href = targetUrl;
      } else {
        alert(`Could not generate ${label} OAuth URL.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Failed to start ${label} OAuth flow`;
      alert(`${label} OAuth connection failed: ${msg}`);
    } finally {
      setConnectingOAuth(false);
    }
  };

  const handleOAuthConnect = () => startOAuthFlow(() => getOAuthUrl(), 'YouTube');
  const handleMetaOAuthConnect = () => startOAuthFlow(() => getMetaOAuthUrl(), 'Meta (Instagram & Facebook)');
  const handleTikTokOAuthConnect = () => startOAuthFlow(() => getTikTokOAuthUrl(), 'TikTok');

  const handleDisconnectAccount = async (accountId: string) => {
    if (!confirm('Disconnect this social profile?')) return;
    try {
      await disconnectSocialAccount(accountId);
      setAccounts((prev) => prev.filter((a) => a.id !== accountId));
    } catch {
      alert('Could not disconnect account');
    }
  };

  const scheduledPosts = posts.filter(
    (p) => p.status === 'scheduled' || p.status === 'queued' || p.status === 'uploading'
  );
  const publishedPosts = posts.filter((p) => p.status === 'published' || p.status === 'failed');

  const getPlatformMeta = (platform: string) => {
    const p = (platform || '').toLowerCase();
    if (p.includes('youtube')) {
      return {
        label: 'YouTube',
        code: 'YT',
        liveBadge: 'LIVE ON YOUTUBE',
        actionLabel: 'Watch Short',
        badgeClass: 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300',
        dotClass: 'bg-red-500',
        btnClass: 'border-red-200 dark:border-red-800/70 bg-red-600 hover:bg-red-700 text-white shadow-red-500/20',
      };
    }
    if (p.includes('instagram')) {
      return {
        label: 'Instagram',
        code: 'IG',
        liveBadge: 'LIVE ON INSTAGRAM',
        actionLabel: 'Watch Reel',
        badgeClass: 'bg-pink-50 dark:bg-pink-950/40 border-pink-200 dark:border-pink-900/50 text-pink-700 dark:text-pink-300',
        dotClass: 'bg-pink-500',
        btnClass: 'border-pink-200 dark:border-pink-800/70 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white shadow-pink-500/20',
      };
    }
    if (p.includes('facebook')) {
      return {
        label: 'Facebook',
        code: 'FB',
        liveBadge: 'LIVE ON FACEBOOK',
        actionLabel: 'Watch Reel',
        badgeClass: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/50 text-blue-700 dark:text-blue-300',
        dotClass: 'bg-blue-500',
        btnClass: 'border-blue-200 dark:border-blue-800/70 bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/20',
      };
    }
    if (p.includes('tiktok')) {
      return {
        label: 'TikTok',
        code: 'TT',
        liveBadge: 'LIVE ON TIKTOK',
        actionLabel: 'Watch TikTok',
        badgeClass: 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200',
        dotClass: 'bg-slate-900 dark:bg-white',
        btnClass: 'border-slate-300 dark:border-slate-700 bg-slate-900 hover:bg-black text-white dark:bg-slate-800 dark:hover:bg-slate-700 shadow-slate-900/20',
      };
    }
    return {
      label: 'Social',
      code: 'SOC',
      liveBadge: 'LIVE',
      actionLabel: 'View Post',
      badgeClass: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300',
      dotClass: 'bg-emerald-500',
      btnClass: 'border-brand-200 dark:border-brand-800/70 bg-brand-500 hover:bg-brand-600 text-white shadow-brand-500/20',
    };
  };

  const getPlatformIcon = (platform: string) => {
    const p = (platform || '').toLowerCase();
    if (p.includes('youtube')) {
      return (
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-900/60 shadow-2xs shrink-0" title="YouTube Shorts">
          <svg width="15" height="15" className="fill-current text-red-600" viewBox="0 0 24 24">
            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
          </svg>
        </div>
      );
    }
    if (p.includes('instagram')) {
      return (
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-pink-50 text-pink-600 border border-pink-200 dark:bg-pink-950/50 dark:text-pink-400 dark:border-pink-900/60 shadow-2xs shrink-0" title="Instagram Reels">
          <svg width="15" height="15" className="fill-current text-pink-600" viewBox="0 0 24 24">
            <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
          </svg>
        </div>
      );
    }
    if (p.includes('facebook')) {
      return (
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-900/60 shadow-2xs shrink-0" title="Facebook Reels">
          <svg width="15" height="15" className="fill-current text-blue-600" viewBox="0 0 24 24">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
        </div>
      );
    }
    if (p.includes('tiktok')) {
      return (
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-800 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 shadow-2xs shrink-0" title="TikTok">
          <svg width="15" height="15" className="fill-current text-slate-900 dark:text-white" viewBox="0 0 24 24">
            <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
          </svg>
        </div>
      );
    }
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 border border-brand-200 dark:bg-brand-950/50 dark:text-brand-400 dark:border-brand-900/60 shadow-2xs shrink-0">
        <Share2 className="h-4 w-4" />
      </div>
    );
  };

  return (
    <div className="rounded-3xl border border-brand-100 dark:border-slate-800/80 bg-white dark:bg-[#131E29] p-6 sm:p-7 shadow-xs space-y-6 transition-colors">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-xs shadow-brand-500/25">
            <Share2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-slate-100">
              Social Auto-Publisher & Schedule Queue
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Publish directly or queue automated uploads to YouTube Shorts, Instagram Reels, Facebook Reels & TikTok.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Connect Real YouTube Channel Button */}
          <button
            type="button"
            onClick={handleOAuthConnect}
            disabled={connectingOAuth}
            className="flex items-center gap-2 rounded-2xl border border-brand-200 dark:border-brand-900/60 bg-brand-50 dark:bg-brand-950/40 px-4 py-2 text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/70 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <span>🔗</span>
            <span>{connectingOAuth ? 'Connecting...' : 'Connect Real YouTube Channel'}</span>
          </button>

          {/* Connect Real Instagram & Facebook Button */}
          <button
            type="button"
            onClick={handleMetaOAuthConnect}
            disabled={connectingOAuth}
            className="flex items-center gap-2 rounded-2xl border border-pink-200 dark:border-pink-900/60 bg-pink-50 dark:bg-pink-950/40 px-4 py-2 text-xs font-bold text-pink-700 dark:text-pink-300 hover:bg-pink-100 dark:hover:bg-pink-950/70 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <span>📸</span>
            <span>{connectingOAuth ? 'Connecting...' : 'Connect Real Instagram & Facebook'}</span>
          </button>

          {/* Connect Real TikTok Button */}
          <button
            type="button"
            onClick={handleTikTokOAuthConnect}
            disabled={connectingOAuth}
            className="flex items-center gap-2 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <span>🎵</span>
            <span>{connectingOAuth ? 'Connecting...' : 'Connect Real TikTok'}</span>
          </button>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-brand-500' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Segmented Tabs Switcher */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'queue'
                ? 'bg-brand-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2938]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Active & Scheduled Queue ({scheduledPosts.length})</span>
            {hasActiveUploads && (
              <span className="flex h-2 w-2 relative ml-1">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'bg-brand-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2938]'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Published Feed ({publishedPosts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'accounts'
                ? 'bg-brand-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2938]'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Connected Channels ({accounts.length})</span>
          </button>
        </div>
      </div>

      {/* TAB CONTENT: Scheduled & Active Queue */}
      {activeTab === 'queue' && (
        <div className="space-y-3">
          {scheduledPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E1721]/50 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              <Calendar className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500 mb-2" />
              <p className="font-bold text-slate-700 dark:text-slate-200">No uploads currently queued or scheduled.</p>
              <p className="mt-1 text-slate-400 dark:text-slate-500">Click &ldquo;Publish / Schedule&rdquo; on any generated short to enqueue an automatic upload.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-[#0E1721]">
              {scheduledPosts.map((post) => (
                <div key={post.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs border-b border-slate-100 dark:border-slate-800/60 last:border-b-0 hover:bg-slate-50/60 dark:hover:bg-[#162330] transition-colors">
                  <div className="flex items-center gap-3">
                    {getPlatformIcon(post.platform)}
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-slate-100">{post.title}</h4>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3 text-amber-500" />
                          <span>
                            {post.scheduled_for
                              ? `Due: ${new Date(post.scheduled_for).toLocaleString()}`
                              : post.status === 'uploading'
                              ? 'Uploading to platform now...'
                              : 'Queued (Processing shortly)'}
                          </span>
                        </span>
                        <span>•</span>
                        <span className="capitalize font-semibold">{post.privacy_status}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {post.status === 'uploading' ? (
                      <span className="flex items-center gap-1.5 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900/50 px-3 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                        <Loader2 className="h-3 w-3 animate-spin text-sky-500" />
                        <span>UPLOADING</span>
                      </span>
                    ) : post.status === 'queued' ? (
                      <span className="flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/50 px-3 py-1 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
                        <span>QUEUED</span>
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-3 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        SCHEDULED
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeletePost(post.id)}
                      title={post.status === 'uploading' ? 'Force cancel upload' : 'Cancel post'}
                      className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: Published History */}
      {activeTab === 'history' && (
        <div className="space-y-3">
          {publishedPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E1721]/50 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500 mb-2" />
              <p className="font-bold text-slate-700 dark:text-slate-200">No published shorts recorded yet.</p>
              <p className="mt-1 text-slate-400 dark:text-slate-500">Completed uploads will appear here with direct platform links.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {/* History Toolbar */}
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  {publishedPosts.length} Uploaded Short{publishedPosts.length > 1 ? 's' : ''}
                </span>

                {publishedPosts.some(
                  (p) =>
                    p.platform_post_id?.startsWith('yt_') ||
                    p.platform_post_id?.startsWith('ig_') ||
                    p.platform_post_id?.startsWith('tt_') ||
                    p.platform_post_id?.startsWith('fb_')
                ) && (
                  <button
                    type="button"
                    onClick={handleClearSandboxPosts}
                    className="flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors cursor-pointer shadow-xs"
                    title="Remove mock uploads created before connecting your live channel"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear Sandbox Test Posts</span>
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-[#0E1721]">
                {publishedPosts.map((post) => {
                  const isSimulated =
                    post.platform_post_id?.startsWith('yt_') ||
                    post.platform_post_id?.startsWith('ig_') ||
                    post.platform_post_id?.startsWith('tt_') ||
                    post.platform_post_id?.startsWith('fb_');

                  const meta = getPlatformMeta(post.platform);

                  return (
                    <div key={post.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs border-b border-slate-100 dark:border-slate-800/60 last:border-b-0 hover:bg-slate-50/60 dark:hover:bg-[#162330] transition-colors">
                      <div className="flex items-center gap-3">
                        {getPlatformIcon(post.platform)}
                        <div>
                          <h4 className="font-bold text-slate-800 dark:text-slate-100">{post.title}</h4>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 font-medium">
                            {post.published_at ? `Published on ${new Date(post.published_at).toLocaleString()}` : 'Date unknown'}
                          </p>
                          {post.error_message && (
                            <p className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1 mt-1 font-semibold">
                              <AlertCircle className="h-3 w-3" />
                              <span>{post.error_message}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {post.status === 'published' ? (
                          isSimulated ? (
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300"
                              title={`Simulated test upload (created before real ${meta.label} account was connected)`}
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                              SANDBOX MOCK
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold shadow-xs ${meta.badgeClass}`}
                              title={`Verified live video uploaded to your real ${meta.label} account`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass} animate-pulse`} />
                              {meta.liveBadge}
                            </span>
                          )
                        ) : (
                          <span className="rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 px-3 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                            FAILED
                          </span>
                        )}

                        {post.platform_url && (
                          <a
                            href={post.platform_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1 text-[11px] font-bold transition-all shadow-xs ${
                              isSimulated
                                ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                : meta.btnClass
                            }`}
                            title={isSimulated ? `Simulated post identifier (not on ${meta.label})` : `Watch on ${meta.label}`}
                          >
                            <span>{isSimulated ? 'Mock Link' : meta.actionLabel}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          title="Delete record"
                          className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: Connected Accounts */}
      {activeTab === 'accounts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Authorized Channels & Social Profiles</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOAuthConnect}
                disabled={connectingOAuth}
                className="flex items-center gap-1.5 rounded-2xl border border-brand-200 dark:border-brand-900/60 bg-brand-50 dark:bg-brand-950/40 px-3.5 py-1.5 text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/70 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <span>🔗</span>
                <span>{connectingOAuth ? 'Connecting...' : 'Connect Real YouTube Channel'}</span>
              </button>
              <button
                type="button"
                onClick={handleMetaOAuthConnect}
                disabled={connectingOAuth}
                className="flex items-center gap-1.5 rounded-2xl border border-pink-200 dark:border-pink-900/60 bg-pink-50 dark:bg-pink-950/40 px-3.5 py-1.5 text-xs font-bold text-pink-700 dark:text-pink-300 hover:bg-pink-100 dark:hover:bg-pink-950/70 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <span>📸</span>
                <span>{connectingOAuth ? 'Connecting...' : 'Connect Real Instagram & Facebook'}</span>
              </button>
              <button
                type="button"
                onClick={handleTikTokOAuthConnect}
                disabled={connectingOAuth}
                className="flex items-center gap-1.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 px-3.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <span>🎵</span>
                <span>{connectingOAuth ? 'Connecting...' : 'Connect Real TikTok'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowConnectForm(!showConnectForm)}
                className="flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A2938] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22364a] transition-colors cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Add Channel</span>
              </button>
            </div>
          </div>

          {/* Connect Account Form */}
          {showConnectForm && (
            <form onSubmit={handleConnectAccount} className="rounded-2xl border border-brand-100 dark:border-slate-800 bg-brand-50/40 dark:bg-[#0E1721] p-4 space-y-3 animate-in fade-in duration-200">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Platform</label>
                  <select
                    value={newPlatform}
                    onChange={(e) => setNewPlatform(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131E29] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  >
                    <option value="youtube">YouTube</option>
                    <option value="instagram">Instagram</option>
                    <option value="facebook">Facebook Page</option>
                    <option value="tiktok">TikTok</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Account / Handle</label>
                  <input
                    type="text"
                    required
                    placeholder="@CreatorName"
                    value={newAccountName}
                    onChange={(e) => setNewAccountName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131E29] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Channel ID (Optional)</label>
                  <input
                    type="text"
                    placeholder="UC_xxx or username"
                    value={newChannelId}
                    onChange={(e) => setNewChannelId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131E29] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowConnectForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-3.5 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAccount}
                  className="rounded-xl bg-brand-500 hover:bg-brand-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
                >
                  {isSubmittingAccount ? 'Connecting...' : 'Save Account'}
                </button>
              </div>
            </form>
          )}

          {/* Accounts List */}
          <div className="overflow-hidden rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-[#0E1721]">
            {accounts.map((acc) => (
              <div key={acc.id} className="flex items-center justify-between p-4 text-xs border-b border-slate-100 dark:border-slate-800/60 last:border-b-0 hover:bg-slate-50/60 dark:hover:bg-[#162330] transition-colors">
                <div className="flex items-center gap-3">
                  {getPlatformIcon(acc.platform)}
                  <div>
                    <h4 className="font-bold text-slate-800 dark:text-slate-100">{acc.account_name}</h4>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                      Channel ID: {acc.channel_id || 'N/A'} • Connected {new Date(acc.connected_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-[10px] font-extrabold tracking-wide ${
                    acc.mode === 'live_oauth'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                  }`}>
                    {acc.mode === 'live_oauth' ? '● LIVE OAUTH' : 'SANDBOX MODE'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDisconnectAccount(acc.id)}
                    title="Disconnect account"
                    className="rounded-xl p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
