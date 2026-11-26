'use client';

import React, { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';

interface ThemeToggleProps {
  className?: string;
}

export default function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('autoclip-theme') as 'light' | 'dark' | null;
      const isDark =
        stored === 'dark' ||
        (!stored && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      
      const current = isDark ? 'dark' : 'light';
      setTheme(current);
      if (isDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch {}
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    try {
      localStorage.setItem('autoclip-theme', nextTheme);
      if (nextTheme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch {}
  };

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`group flex items-center gap-2 rounded-2xl border px-3 sm:px-3.5 py-2 text-xs font-bold transition-all shadow-xs cursor-pointer ${
        isDark
          ? 'border-slate-800 bg-[#131E29] text-cyan-300 hover:border-cyan-500/50 hover:bg-[#1A2938]'
          : 'border-slate-200/80 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50/50'
      } ${className}`}
      title={isDark ? 'Active: Dark Mode (Click for Light Mode)' : 'Active: Light Mode (Click for Dark Mode)'}
      aria-label="Toggle theme mode"
    >
      {isDark ? (
        <>
          <Moon className="h-4 w-4 text-cyan-400 animate-in spin-in-90 duration-300" />
          <span>Dark</span>
        </>
      ) : (
        <>
          <Sun className="h-4 w-4 text-amber-500 animate-in spin-in-90 duration-300" />
          <span className="text-slate-700">Light</span>
        </>
      )}
    </button>
  );
}
