'use client';

import React, { useState, useEffect } from 'react';
import { 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  Activity, 
  RefreshCw, 
  X, 
  Server, 
  Database, 
  Clock, 
  ExternalLink,
  Terminal,
} from 'lucide-react';
import { getHealth, HealthInfo } from '@/lib/api';

interface BackendStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function BackendStatusModal({ isOpen, onClose }: BackendStatusModalProps) {
  const [checking, setChecking] = useState(false);
  const [healthData, setHealthData] = useState<HealthInfo | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const testConnection = async () => {
    setChecking(true);
    setErrorMsg(null);
    const start = performance.now();
    try {
      const data = await getHealth();
      const elapsed = Math.round(performance.now() - start);
      setLatencyMs(elapsed);
      setHealthData(data);
      setLastChecked(new Date());
    } catch (err: unknown) {
      const elapsed = Math.round(performance.now() - start);
      setLatencyMs(elapsed);
      setHealthData(null);
      const msg = err instanceof Error ? err.message : 'Connection refused / Offline';
      setErrorMsg(msg);
      setLastChecked(new Date());
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void testConnection();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isConnected = !!healthData && healthData.status === 'ok';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/40 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-brand-100 dark:border-slate-800 bg-white dark:bg-[#131E29] p-6 sm:p-7 text-slate-800 dark:text-slate-100 shadow-2xl space-y-6 transition-colors">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                isConnected
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : errorMsg
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60'
                  : 'bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-900/60'
              }`}
            >
              <Server className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Backend Connection Test
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live FastAPI server & render engine health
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

        {/* Status Card Hero */}
        <div
          className={`rounded-2xl p-5 border transition-all ${
            checking
              ? 'bg-brand-50/50 dark:bg-brand-950/40 border-brand-200 dark:border-brand-900/50 text-brand-800 dark:text-brand-300'
              : isConnected
              ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-300'
              : 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/50 text-rose-900 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              {checking ? (
                <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
              ) : isConnected ? (
                <CheckCircle2 className="h-8 w-8 text-emerald-500 shrink-0" />
              ) : (
                <XCircle className="h-8 w-8 text-rose-500 shrink-0" />
              )}
              <div>
                <h4 className="text-sm sm:text-base font-extrabold">
                  {checking
                    ? 'Probing Backend Server...'
                    : isConnected
                    ? 'Backend Connected & Responsive'
                    : 'Backend Disconnected / Offline'}
                </h4>
                <p className="text-xs opacity-80 mt-0.5">
                  {checking
                    ? 'Sending GET request to http://localhost:8000/api/health...'
                    : isConnected
                    ? 'FastAPI engine is running and accepting clipping requests.'
                    : 'Cannot establish connection to http://localhost:8000.'}
                </p>
              </div>
            </div>

            {latencyMs !== null && !checking && (
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold font-mono shrink-0 ${
                  isConnected
                    ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                }`}
              >
                {latencyMs} ms
              </span>
            )}
          </div>
        </div>

        {/* Detailed Metrics Table */}
        <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1721] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-slate-400" />
              Server Address:
            </span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">http://localhost:8000</span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-slate-400" />
              HTTP Status:
            </span>
            <span className="font-bold">
              {checking ? (
                <span className="text-slate-400">Testing...</span>
              ) : isConnected ? (
                <span className="text-emerald-600 dark:text-emerald-400">200 OK (Healthy)</span>
              ) : (
                <span className="text-rose-600 dark:text-rose-400">Connection Refused</span>
              )}
            </span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5 text-slate-400" />
              Database Engine:
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {healthData?.database || (isConnected ? 'connected' : 'Unknown')}
            </span>
          </div>

          {healthData && (
            <>
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Total Video Jobs:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{healthData.total_jobs ?? 0}</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Total Shorts Generated:</span>
                <span className="font-bold text-brand-600 dark:text-brand-400 font-mono">{healthData.total_clips ?? 0}</span>
              </div>
            </>
          )}

          <div className="flex items-center justify-between py-1">
            <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              Last Verified:
            </span>
            <span className="font-mono text-slate-600 dark:text-slate-400">
              {lastChecked ? lastChecked.toLocaleTimeString() : 'Not yet tested'}
            </span>
          </div>
        </div>

        {/* Troubleshooting Guide if offline */}
        {!isConnected && !checking && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/40 p-4 space-y-2 text-xs text-amber-900 dark:text-amber-300">
            <div className="font-extrabold flex items-center gap-1.5">
              <Terminal className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span>How to start the backend server:</span>
            </div>
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              Open a terminal inside the project directory and run:
            </p>
            <pre className="rounded-xl bg-amber-100/80 dark:bg-[#0B131B] border border-transparent dark:border-slate-800 p-2 font-mono text-[11px] text-amber-900 dark:text-amber-300 overflow-x-auto select-all">
              ./run_dev.sh
            </pre>
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Or start just the backend: <code className="bg-amber-100 dark:bg-[#1A2938] px-1 py-0.5 rounded font-mono">backend/venv/bin/uvicorn backend.main:app --port 8000 --reload</code>
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <a
            href="http://localhost:8000/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
          >
            <span>Open Swagger API Docs</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={testConnection}
              disabled={checking}
              className="flex items-center gap-1.5 rounded-2xl bg-brand-500 hover:bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Testing...' : 'Test Again'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A2938] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#22364a] transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
