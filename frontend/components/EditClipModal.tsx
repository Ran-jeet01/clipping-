'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Save,
  Tag,
  Users,
  Building,
  Plus,
  Check,
  Hash,
  AlertCircle,
  Film,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Clip, updateClip, generateClipMetadata, SocialMetadata, formatSecondsToTimestamp } from '@/lib/api';

interface EditClipModalProps {
  clip: Clip | null;
  isOpen: boolean;
  onClose: () => void;
  onClipUpdated: (updatedClip: Clip) => void;
}

export default function EditClipModal({
  clip,
  isOpen,
  onClose,
  onClipUpdated,
}: EditClipModalProps) {
  const [title, setTitle] = useState('');
  const [hookText, setHookText] = useState('');

  // Platform copy states
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [youtubeDesc, setYoutubeDesc] = useState('');
  const [youtubeTags, setYoutubeTags] = useState<string[]>([]);
  const [instagramCaption, setInstagramCaption] = useState('');
  const [tiktokCaption, setTiktokCaption] = useState('');

  // Context & Hashtags
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [featuredPeople, setFeaturedPeople] = useState<string[]>([]);
  const [channelOrg, setChannelOrg] = useState('');

  // Interactive inputs
  const [newTagInput, setNewTagInput] = useState('');
  const [newPersonInput, setNewPersonInput] = useState('');
  const [newYtTagInput, setNewYtTagInput] = useState('');

  // UI state
  const [activeTab, setActiveTab] = useState<'all' | 'youtube' | 'instagram' | 'tiktok'>('all');
  const [aiPrompt, setAiPrompt] = useState('');
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync state when clip opens
  useEffect(() => {
    if (!isOpen || !clip) return;

    setTitle(clip.title || '');
    setHookText(clip.hook_text || '');

    const meta = clip.social_metadata;
    setYoutubeTitle(meta?.youtube_title || (clip.title ? `${clip.title.slice(0, 85)} #Shorts` : ''));
    setYoutubeDesc(meta?.youtube_description || clip.hook_text || '');
    setYoutubeTags(meta?.youtube_tags || []);
    setInstagramCaption(meta?.instagram_caption || `${clip.hook_text || ''}\n\n#Reels #Viral #Shorts`);
    setTiktokCaption(meta?.tiktok_caption || `${clip.hook_text || ''} #fyp #viral #trending`);

    setHashtags(meta?.hashtags || []);
    setFeaturedPeople(meta?.featured_people || []);
    setChannelOrg(meta?.organization_or_channel || '');

    setSuccessMessage(null);
    setErrorMessage(null);
    setAiPrompt('');
  }, [isOpen, clip]);

  if (!isOpen || !clip) return null;

  // Add a new hashtag
  const handleAddHashtag = () => {
    const raw = newTagInput.trim();
    if (!raw) return;
    const formatted = raw.startsWith('#') ? raw : `#${raw}`;
    if (!hashtags.includes(formatted)) {
      setHashtags([...hashtags, formatted]);
    }
    setNewTagInput('');
  };

  const handleRemoveHashtag = (tagToRemove: string) => {
    setHashtags(hashtags.filter((t) => t !== tagToRemove));
  };

  // Add a featured person
  const handleAddPerson = () => {
    const raw = newPersonInput.trim();
    if (!raw) return;
    if (!featuredPeople.includes(raw)) {
      const updated = [...featuredPeople, raw];
      setFeaturedPeople(updated);

      // Auto add their PascalCase hashtag if not already present
      const pTag = `#${raw.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')}`;
      if (!hashtags.includes(pTag)) {
        setHashtags([...hashtags, pTag]);
      }
    }
    setNewPersonInput('');
  };

  const handleRemovePerson = (personToRemove: string) => {
    setFeaturedPeople(featuredPeople.filter((p) => p !== personToRemove));
  };

  // Add a YouTube keyword tag
  const handleAddYtTag = () => {
    const raw = newYtTagInput.trim().replace(/^#/, '');
    if (raw && !youtubeTags.includes(raw)) {
      setYoutubeTags([...youtubeTags, raw]);
      setNewYtTagInput('');
    }
  };

  const handleRemoveYtTag = (tagToRemove: string) => {
    setYoutubeTags(youtubeTags.filter((t) => t !== tagToRemove));
  };

  // Sync current hashtags to all platform captions
  const handleSyncHashtagsToCaptions = () => {
    if (hashtags.length === 0) return;
    const tagString = hashtags.join(' ');

    // For YouTube description
    if (!youtubeDesc.includes(hashtags[0])) {
      setYoutubeDesc((prev) => (prev ? `${prev.trim()}\n\n${tagString}` : tagString));
    }

    // For Instagram caption
    if (!instagramCaption.includes(hashtags[0])) {
      setInstagramCaption((prev) => (prev ? `${prev.trim()}\n\n${tagString}` : tagString));
    }

    // For TikTok caption
    if (!tiktokCaption.includes(hashtags[0])) {
      setTiktokCaption((prev) => (prev ? `${prev.trim()} ${tagString}` : tagString));
    }

    setSuccessMessage('Hashtags synced to all captions!');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // AI Regeneration
  const handleRegenerateWithAI = async () => {
    try {
      setIsGeneratingAI(true);
      setErrorMessage(null);
      const res = await generateClipMetadata(clip.id, aiPrompt.trim() || undefined);
      if (res.social_metadata) {
        const m = res.social_metadata;
        if (m.youtube_title) setYoutubeTitle(m.youtube_title);
        if (m.youtube_description) setYoutubeDesc(m.youtube_description);
        if (m.youtube_tags) setYoutubeTags(m.youtube_tags);
        if (m.instagram_caption) setInstagramCaption(m.instagram_caption);
        if (m.tiktok_caption) setTiktokCaption(m.tiktok_caption);
        if (m.hashtags && m.hashtags.length > 0) setHashtags(m.hashtags);
        if (m.featured_people && m.featured_people.length > 0) setFeaturedPeople(m.featured_people);
        if (m.organization_or_channel) setChannelOrg(m.organization_or_channel);

        setSuccessMessage('AI regenerated new social captions and hashtags!');
        setTimeout(() => setSuccessMessage(null), 3500);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to regenerate with AI';
      setErrorMessage(msg);
    } finally {
      setIsGeneratingAI(false);
    }
  };

  // Save changes to backend
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSaving(true);
      setErrorMessage(null);

      const updatedSocialMetadata: SocialMetadata = {
        youtube_title: youtubeTitle.trim() || `${title.slice(0, 85)} #Shorts`,
        youtube_description: youtubeDesc.trim(),
        youtube_tags: youtubeTags,
        instagram_caption: instagramCaption.trim(),
        tiktok_caption: tiktokCaption.trim(),
        hashtags: hashtags,
        featured_people: featuredPeople,
        organization_or_channel: channelOrg.trim() || undefined,
      };

      const res = await updateClip(clip.id, {
        title: title.trim(),
        hook_text: hookText.trim(),
        social_metadata: updatedSocialMetadata,
      });

      if (res.clip) {
        onClipUpdated(res.clip);
        setSuccessMessage('Clip and captions updated successfully!');
        setTimeout(() => {
          onClose();
        }, 600);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save clip changes';
      setErrorMessage(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative flex flex-col w-full max-w-3xl max-h-[92vh] overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131E29] shadow-2xl transition-all">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 border border-brand-100 dark:border-brand-900/50">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                <span>Edit Clip Captions & Hashtags</span>
                <span className="rounded-lg bg-brand-100 dark:bg-brand-950 px-2 py-0.5 text-[10px] font-bold text-brand-700 dark:text-brand-300">
                  Clip #{clip.clip_index + 1}
                </span>
                <span className="rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-700 dark:text-amber-300">
                  ⏱️ {formatSecondsToTimestamp(clip.start_time)} - {formatSecondsToTimestamp(clip.end_time)} ({clip.duration.toFixed(1)}s)
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 max-w-md">
                {title || clip.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Notifications */}
          {successMessage && (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300 animate-in fade-in duration-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
              <span>{successMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-center gap-2 rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in duration-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* AI Regeneration Assistant Bar */}
          <div className="rounded-2xl border border-brand-100 dark:border-brand-900/50 bg-brand-50/50 dark:bg-[#121c27] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300">
                <Sparkles className="h-3.5 w-3.5 text-brand-500" />
                <span>AI Copy Assistant</span>
              </span>
              <button
                type="button"
                onClick={handleRegenerateWithAI}
                disabled={isGeneratingAI}
                className="flex items-center gap-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 px-3 py-1.5 text-xs font-bold text-white transition-all shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingAI ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Regenerating...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Regenerate with AI</span>
                  </>
                )}
              </button>
            </div>
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Custom instructions (e.g., 'Make caption shorter, emphasize Steve Jobs advice, add #Bounty')"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          {/* General Information */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Clip Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Clip title"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-[#162433] focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Opening Hook Sentence</label>
              <input
                type="text"
                value={hookText}
                onChange={(e) => setHookText(e.target.value)}
                placeholder="Opening hook"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E1721] px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-[#162433] focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {/* Context, Featured People & Channel Owner */}
          <div className="rounded-2xl border border-indigo-100 dark:border-indigo-950/60 bg-indigo-50/40 dark:bg-[#121927] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                <Users className="h-4 w-4 text-indigo-500" />
                <span>Featured People & Video Owner / Channel</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Channel / Organization */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <Building className="h-3 w-3 text-slate-400" />
                  <span>Channel / Owner Organization</span>
                </div>
                <input
                  type="text"
                  value={channelOrg}
                  onChange={(e) => setChannelOrg(e.target.value)}
                  placeholder="e.g. Stanford University, Lex Fridman"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Featured People in this Clip */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <Users className="h-3 w-3 text-slate-400" />
                  <span>People in this Clip</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPersonInput}
                    onChange={(e) => setNewPersonInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddPerson();
                      }
                    }}
                    placeholder="Type name (e.g. Steve Jobs) + Enter"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddPerson}
                    className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-[#1A2938] px-2.5 py-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* People Pills */}
                {featuredPeople.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {featuredPeople.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#1A2938] border border-indigo-200 dark:border-indigo-900/60 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:text-indigo-300"
                      >
                        <span>👤 {p}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePerson(p)}
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Master Hashtag Cloud & Sync */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0E1721]/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Hash className="h-4 w-4 text-brand-500" />
                <span>Clip Hashtags ({hashtags.length})</span>
              </div>
              <button
                type="button"
                onClick={handleSyncHashtagsToCaptions}
                className="text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>Sync to all captions 👇</span>
              </button>
            </div>

            {/* Add Hashtag Bar */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddHashtag();
                  }
                }}
                placeholder="Type tag (e.g. #LifeAdvice or LifeAdvice) and press Enter"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-brand-500"
              />
              <button
                type="button"
                onClick={handleAddHashtag}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-3 py-2 text-xs font-bold text-brand-600 dark:text-brand-400 hover:bg-brand-50 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Hashtags Cloud */}
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
              {hashtags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-xl bg-white dark:bg-[#1A2938] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-2xs"
                >
                  <span>{tag.startsWith('#') ? tag : `#${tag}`}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveHashtag(tag)}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Platform Captions Tabs */}
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All Platforms' },
                    { id: 'youtube', label: 'YouTube Shorts' },
                    { id: 'instagram', label: 'Instagram / FB Reels' },
                    { id: 'tiktok', label: 'TikTok' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-brand-500 text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182635]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* YouTube Shorts Box */}
            {(activeTab === 'all' || activeTab === 'youtube') && (
              <div className="rounded-2xl border border-red-200/80 dark:border-red-900/40 bg-red-50/30 dark:bg-[#161317] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                    <svg width="14" height="14" className="fill-current text-red-600" viewBox="0 0 24 24">
                      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                    </svg>
                    <span>YouTube Shorts Settings</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">{youtubeTitle.length}/95</span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Shorts Title (ends with #Shorts)</label>
                  <input
                    type="text"
                    maxLength={95}
                    value={youtubeTitle}
                    onChange={(e) => setYoutubeTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Description & Hashtags</label>
                  <textarea
                    rows={3}
                    value={youtubeDesc}
                    onChange={(e) => setYoutubeDesc(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] p-3 text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                  />
                </div>

                {/* YouTube SEO Keyword Tags */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">YouTube SEO Tags (no #)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newYtTagInput}
                      onChange={(e) => setNewYtTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddYtTag();
                        }
                      }}
                      placeholder="Add SEO tag keyword and hit Enter"
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleAddYtTag}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {youtubeTags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#1A2938] border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        <span>{t}</span>
                        <button type="button" onClick={() => handleRemoveYtTag(t)} className="text-slate-400 hover:text-rose-500">
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Instagram / FB Reels Box */}
            {(activeTab === 'all' || activeTab === 'instagram') && (
              <div className="rounded-2xl border border-pink-200/80 dark:border-pink-900/40 bg-pink-50/30 dark:bg-[#191319] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-pink-700 dark:text-pink-300 flex items-center gap-1.5">
                    <svg width="14" height="14" className="fill-current text-pink-600" viewBox="0 0 24 24">
                      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                    </svg>
                    <span>Instagram & Facebook Reels Caption</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">{instagramCaption.length} chars</span>
                </div>
                <textarea
                  rows={4}
                  value={instagramCaption}
                  onChange={(e) => setInstagramCaption(e.target.value)}
                  placeholder="Instagram hook, body, engagement question, and hashtags"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] p-3 text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </div>
            )}

            {/* TikTok Box */}
            {(activeTab === 'all' || activeTab === 'tiktok') && (
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#12161f] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <svg width="14" height="14" className="fill-current text-slate-900 dark:text-white" viewBox="0 0 24 24">
                      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
                    </svg>
                    <span>TikTok Caption</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">{tiktokCaption.length} chars</span>
                </div>
                <textarea
                  rows={3}
                  value={tiktokCaption}
                  onChange={(e) => setTiktokCaption(e.target.value)}
                  placeholder="Short, punchy TikTok caption with trending tags"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1721] p-3 text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 px-5 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 rounded-2xl bg-brand-500 hover:bg-brand-600 px-6 py-2.5 text-xs font-bold text-white shadow-md shadow-brand-500/25 hover:scale-[1.01] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>Save Captions & Hashtags</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

