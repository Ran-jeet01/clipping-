'use client';

import React from 'react';
import Link from 'next/link';
import { 
  Video, 
  Package, 
  Share2, 
  BookOpen, 
  Activity,
  Sparkles,
  X
} from 'lucide-react';

interface SidebarProps {
  activeTab: 'studio' | 'library' | 'social';
  setActiveTab: (tab: 'studio' | 'library' | 'social') => void;
  isOpen: boolean;
  onClose: () => void;
  backendStatus: 'connected' | 'checking' | 'disconnected';
  clipCount: number;
  onOpenStatusModal?: () => void;
}

export default function Sidebar({
  activeTab,
  setActiveTab,
  isOpen,
  onClose,
  backendStatus,
  clipCount,
  onOpenStatusModal,
}: SidebarProps) {
  const navItems = [
    {
      id: 'studio' as const,
      label: 'Clips Studio',
      href: '/',
      icon: Video,
      badge: 'AI',
    },
    {
      id: 'library' as const,
      label: 'Video Library',
      href: '/library',
      icon: Package,
      count: clipCount,
    },
    {
      id: 'social' as const,
      label: 'Social Queue',
      href: '/social',
      icon: Share2,
      badge: 'Hub',
    },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div 
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-900/40 dark:bg-black/60 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 flex w-64 flex-col border-r border-brand-100/70 dark:border-slate-800/80 bg-white dark:bg-[#0E1721] transition-transform duration-300 ease-in-out shadow-lg lg:shadow-none ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-20 items-center justify-between px-6 border-b border-brand-50 dark:border-slate-800/60">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-md shadow-brand-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="text-xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
                AutoClip <span className="text-brand-500">AI</span>
              </span>
              <span className="block text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                Video Engine
              </span>
            </div>
          </div>

          {/* Close button for mobile */}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 space-y-1.5 px-4 py-6 overflow-y-auto">
          <div className="px-3 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Main Menu
          </div>

          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => {
                  setActiveTab(item.id);
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    onClose();
                  }
                }}
                className={`group flex w-full items-center justify-between rounded-2xl px-4 py-3 text-sm font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-[#131E29] hover:text-brand-700 dark:hover:text-brand-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`h-5 w-5 ${isActive ? 'text-white' : 'text-slate-400 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400'}`} />
                  <span>{item.label}</span>
                </div>

                {item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300 border border-brand-200/50 dark:border-brand-800/40'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}

                {item.count !== undefined && item.count > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold font-mono ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </Link>
            );
          })}

          <div className="pt-6 px-3 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            System
          </div>

          <a
            href="http://localhost:8000/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="group flex w-full items-center justify-between rounded-2xl px-4 py-3 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-[#131E29] hover:text-brand-700 dark:hover:text-brand-300 transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <BookOpen className="h-5 w-5 text-slate-400 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400" />
              <span>FastAPI Docs</span>
            </div>
            <span className="text-xs text-slate-400 group-hover:text-brand-600 dark:group-hover:text-brand-400">↗</span>
          </a>
        </nav>

        {/* Bottom Engine Status Card */}
        <div className="p-4 border-t border-brand-50 dark:border-slate-800/60">
          <button
            type="button"
            onClick={onOpenStatusModal}
            className="w-full text-left rounded-2xl border border-brand-100 dark:border-slate-800 bg-brand-50/60 dark:bg-[#131E29] p-3.5 hover:bg-brand-100/70 dark:hover:bg-[#182635] hover:border-brand-200 dark:hover:border-slate-700 transition-all cursor-pointer group shadow-xs"
            title="Click to test backend connection"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    backendStatus === 'connected'
                      ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50 animate-pulse'
                      : backendStatus === 'checking'
                      ? 'bg-amber-500 animate-spin'
                      : 'bg-rose-500'
                  }`}
                />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-brand-700 dark:group-hover:text-brand-400">
                  {backendStatus === 'connected'
                    ? 'Engine Online'
                    : backendStatus === 'checking'
                    ? 'Connecting...'
                    : 'Engine Offline'}
                </span>
              </div>
              <Activity className="h-3.5 w-3.5 text-brand-500" />
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{clipCount} clips ready</span>
              <span className="text-brand-600 dark:text-brand-400 font-bold group-hover:underline">Status ↗</span>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
