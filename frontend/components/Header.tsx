'use client';

import React from 'react';
import { Menu, RefreshCw, Activity } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

interface HeaderProps {
  sidebarOpen?: boolean;
  onToggleSidebar: () => void;
  activeJobId: string | null;
  onRefresh: () => void;
  refreshing: boolean;
  backendStatus: 'connected' | 'checking' | 'disconnected';
  onOpenStatusModal: () => void;
}

export default function Header({
  sidebarOpen = true,
  onToggleSidebar,
  activeJobId,
  onRefresh,
  refreshing,
  backendStatus,
  onOpenStatusModal,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-20 w-full items-center justify-between border-b border-brand-100/50 dark:border-slate-800/80 bg-[#EAF8FA]/80 dark:bg-[#0B131B]/85 px-4 sm:px-8 backdrop-blur-md transition-colors duration-200">
      {/* Left: Hamburger Button & Title */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          className={`flex h-10 w-10 items-center justify-center rounded-2xl border transition-all shadow-xs cursor-pointer ${
            sidebarOpen
              ? 'border-brand-200/60 bg-white text-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-800 dark:bg-[#131E29] dark:text-brand-400 dark:hover:bg-[#1A2938]'
              : 'border-brand-500 bg-brand-500 text-white shadow-brand-500/25 hover:bg-brand-600'
          }`}
          title={sidebarOpen ? 'Collapse Navigation Sidebar' : 'Expand Navigation Sidebar'}
          aria-label="Toggle sidebar menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="hidden sm:block">
          <span className="text-xs font-bold text-brand-600 dark:text-brand-400 uppercase tracking-wider">
            Workspace
          </span>
          <h1 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            AutoClip AI Studio
          </h1>
        </div>
      </div>

      {/* Right: Actions, Theme Toggle, & User Profile */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Backend Connection Check Button */}
        <button
          type="button"
          onClick={onOpenStatusModal}
          className={`flex items-center gap-2 rounded-2xl border px-3 sm:px-3.5 py-2 text-xs font-bold transition-all shadow-xs cursor-pointer ${
            backendStatus === 'connected'
              ? 'border-emerald-200 bg-white hover:bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-[#131E29] dark:text-emerald-400 dark:hover:bg-emerald-950/40'
              : backendStatus === 'checking'
              ? 'border-brand-200 bg-white hover:bg-brand-50 text-brand-700 dark:border-brand-900/60 dark:bg-[#131E29] dark:text-brand-300 dark:hover:bg-brand-950/40'
              : 'border-rose-200 bg-white hover:bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-[#131E29] dark:text-rose-400 dark:hover:bg-rose-950/40'
          }`}
          title="Click to test backend connection status"
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              backendStatus === 'connected'
                ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50 animate-pulse'
                : backendStatus === 'checking'
                ? 'bg-amber-500 animate-spin'
                : 'bg-rose-500'
            }`}
          />
          <span className="hidden md:inline text-slate-500 dark:text-slate-400 font-semibold">Backend:</span>
          <span>
            {backendStatus === 'connected'
              ? 'Connected'
              : backendStatus === 'checking'
              ? 'Testing...'
              : 'Offline'}
          </span>
          <Activity className="h-3 w-3 text-slate-400 ml-0.5" />
        </button>

        {/* Dark Mode / Light Mode Toggle Button with visible text label */}
        <ThemeToggle />

        {/* Refresh Button */}
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200/80 bg-white text-slate-600 shadow-xs hover:border-brand-200 hover:bg-brand-50 hover:text-brand-600 dark:border-slate-800 dark:bg-[#131E29] dark:text-slate-300 dark:hover:border-brand-500/50 dark:hover:bg-[#1A2938] dark:hover:text-brand-400 transition-colors disabled:opacity-50 cursor-pointer"
          title="Refresh Studio Data"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-brand-500' : ''}`} />
        </button>

        {/* Engine Status Badge */}
        <div className="hidden lg:flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#131E29] px-3.5 py-2 text-xs shadow-xs">
          <span
            className={`h-2 w-2 rounded-full ${
              activeJobId ? 'bg-amber-400 animate-ping' : 'bg-emerald-500'
            }`}
          />
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Engine: <strong className={activeJobId ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'}>
              {activeJobId ? 'Rendering' : 'Idle'}
            </strong>
          </span>
        </div>

        {/* User Profile */}
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#131E29] py-1.5 pl-3.5 pr-1.5 shadow-xs">
          <div className="text-right">
            <span className="block text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight">
              Ranjit (Admin)
            </span>
            <span className="block text-[10px] font-extrabold text-brand-500 uppercase tracking-wider leading-none">
              ADMIN
            </span>
          </div>

          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500 text-white font-extrabold text-sm shadow-xs shadow-brand-500/30">
            R
          </div>
        </div>
      </div>
    </header>
  );
}
