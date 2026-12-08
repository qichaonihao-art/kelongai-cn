import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Minimize2, X } from 'lucide-react';
import { loadOrCreateDeviceId } from '../lib/voiceStorage';

export type BackgroundTaskTargetPage =
  | 'creative-video'
  | 'creative-copy-transfer'
  | 'creative-voice-transfer'
  | 'creative-copy'
  | 'video-library';

export interface BackgroundTaskItem {
  id: string;
  module: 'creative' | 'copy_transfer' | 'voice_transfer' | 'copywriting';
  label: string;
  title: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  activeCount?: number;
  completed: number;
  failed: number;
  total: number;
  percent: number;
  detail: string;
  targetPage: BackgroundTaskTargetPage;
  actionLabel: string;
  updatedAt: number;
}

interface BackgroundTasksSummary {
  now: number;
  deviceId: string;
  runningCount: number;
  failedCount: number;
  items: BackgroundTaskItem[];
}

interface GlobalTaskCapsuleProps {
  currentPage: string;
  onNavigate: (page: BackgroundTaskTargetPage) => void;
}

const MINIMIZED_STORAGE_KEY = 'kelongai.taskCapsule.minimized';

function formatPillSummary(items: BackgroundTaskItem[]): string {
  const running = items.filter((item) => item.status === 'running' || item.status === 'paused');
  if (running.length > 0) {
    const parts = running.slice(0, 2).map((item) => {
      if (item.module === 'creative') {
        return `视频 ${item.completed}/${item.total}`;
      }
      if (item.module === 'copy_transfer') {
        return `文案 ${item.activeCount || item.total}`;
      }
      if (item.module === 'voice_transfer') {
        return `音色 ${item.activeCount || item.total}`;
      }
      return `创作 ${item.activeCount || item.total}`;
    });
    if (running.length > 2) parts.push(`+${running.length - 2}`);
    return parts.join(' · ');
  }

  const first = items[0];
  if (!first) return '';
  if (first.module === 'creative' && first.status === 'completed') {
    return `视频 ${first.completed}/${first.total} 完成 · 去挑片`;
  }
  if (first.status === 'failed') {
    return `${first.label} 失败`;
  }
  return `${first.label} 已完成`;
}

export default function GlobalTaskCapsule({ currentPage, onNavigate }: GlobalTaskCapsuleProps) {
  const [summary, setSummary] = useState<BackgroundTasksSummary | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [minimized, setMinimized] = useState(() => {
    try {
      return sessionStorage.getItem(MINIMIZED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [dismissedKeys, setDismissedKeys] = useState<Record<string, number>>({});
  const rootRef = useRef<HTMLDivElement | null>(null);
  const deviceIdRef = useRef<string>('');

  const fetchSummary = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!deviceIdRef.current) deviceIdRef.current = loadOrCreateDeviceId();
    const deviceId = deviceIdRef.current;
    if (!deviceId) return;
    try {
      const res = await fetch('/api/background-tasks/summary', {
        method: 'GET',
        credentials: 'include',
        headers: { 'X-Device-Id': deviceId },
      });
      if (!res.ok) return;
      const data = (await res.json()) as BackgroundTasksSummary;
      if (data && Array.isArray(data.items)) {
        setSummary(data);
      }
    } catch {
      // Silent: never disrupt foreground work on transient poll errors.
    }
  }, []);

  const visibleItems = useMemo(() => {
    const items = summary?.items || [];
    return items.filter((item) => {
      if (item.status === 'running' || item.status === 'paused') return true;
      const dismissedAt = dismissedKeys[item.id];
      return !dismissedAt || item.updatedAt > dismissedAt;
    });
  }, [summary, dismissedKeys]);

  const runningItems = useMemo(
    () => visibleItems.filter((item) => item.status === 'running' || item.status === 'paused'),
    [visibleItems],
  );
  const hasRunning = runningItems.length > 0;
  const totalFailed = useMemo(
    () => visibleItems.reduce((sum, item) => sum + (item.failed || 0), 0),
    [visibleItems],
  );

  useEffect(() => {
    void fetchSummary();
    const intervalMs = hasRunning ? 4000 : 25000;
    const timer = window.setInterval(() => {
      void fetchSummary();
    }, intervalMs);

    const onVisible = () => {
      if (!document.hidden) void fetchSummary();
    };
    const onTaskSubmitted = () => {
      window.setTimeout(() => { void fetchSummary(); }, 250);
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('background-task-submitted', onTaskSubmitted);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('background-task-submitted', onTaskSubmitted);
    };
  }, [fetchSummary, hasRunning]);

  // Collapse card on outside click or Escape.
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const updateMinimized = (next: boolean) => {
    setMinimized(next);
    if (next) setExpanded(false);
    try {
      if (next) sessionStorage.setItem(MINIMIZED_STORAGE_KEY, '1');
      else sessionStorage.removeItem(MINIMIZED_STORAGE_KEY);
    } catch { /* ignore */ }
  };

  const dismissCompleted = () => {
    const next: Record<string, number> = { ...dismissedKeys };
    for (const item of visibleItems) {
      if (item.status !== 'running' && item.status !== 'paused') {
        next[item.id] = item.updatedAt || Date.now();
      }
    }
    setDismissedKeys(next);
    setExpanded(false);
  };

  if (visibleItems.length === 0) return null;

  const isAllDone = !hasRunning && visibleItems.every((item) => item.status === 'completed');
  const isAllFailed = !hasRunning && visibleItems.every((item) => item.status === 'failed');
  const pillText = formatPillSummary(visibleItems);

  return (
    <div
      ref={rootRef}
      className="fixed bottom-3.5 right-4 z-30 flex flex-col items-end gap-2 select-none"
      aria-live="polite"
    >
      {expanded && !minimized && (
        <div className="w-[276px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 shadow-[0_14px_38px_-10px_rgba(15,23,42,0.18)] backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-3 py-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-800">本机后台任务</span>
              <span className="text-[11px] text-slate-400">仅此电脑</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updateMinimized(true)}
                title="缩成小圆点"
                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                <Minimize2 className="size-3" />
                最小化
              </button>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                收起
              </button>
            </div>
          </div>

          <div className="max-h-64 space-y-1.5 overflow-y-auto p-2">
            {visibleItems.map((item) => {
              const isItemRunning = item.status === 'running';
              const isItemCompleted = item.status === 'completed';
              const isItemFailed = item.status === 'failed';
              const dotClass = isItemRunning
                ? 'bg-indigo-500'
                : isItemCompleted
                  ? 'bg-emerald-500'
                  : isItemFailed
                    ? 'bg-rose-500'
                    : 'bg-amber-500';
              const barClass = isItemCompleted
                ? 'bg-emerald-500'
                : isItemFailed
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-indigo-500 to-violet-500';
              const isAlreadyHere = currentPage === item.targetPage;

              return (
                <div
                  key={item.id}
                  className={`space-y-1.5 rounded-xl border p-2.5 ${
                    isItemCompleted
                      ? 'border-emerald-100 bg-emerald-50/55'
                      : isItemFailed
                        ? 'border-rose-100 bg-rose-50/50'
                        : 'border-slate-100 bg-slate-50/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className={`size-2 shrink-0 rounded-full ${dotClass}`} />
                      <span className="truncate text-xs font-bold text-slate-800">{item.label}</span>
                      {item.module === 'creative' && (
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-indigo-600">
                          {item.completed}/{item.total}
                        </span>
                      )}
                      {item.failed > 0 && (
                        <span className="shrink-0 rounded-full bg-rose-50 px-1.5 text-[11px] font-semibold text-rose-600">
                          {item.failed} 败
                        </span>
                      )}
                    </div>
                    {!isAlreadyHere && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpanded(false);
                          onNavigate(item.targetPage);
                        }}
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold transition ${
                          isItemCompleted
                            ? 'border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-100'
                            : 'text-indigo-600 hover:bg-indigo-50 hover:text-indigo-800'
                        }`}
                      >
                        {item.actionLabel} →
                      </button>
                    )}
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barClass}`}
                      style={{ width: `${Math.max(4, Math.min(100, item.percent || 0))}%` }}
                    />
                  </div>

                  <div className="truncate text-[11px] text-slate-500" title={item.detail}>
                    {item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {minimized ? (
        <button
          type="button"
          onClick={() => updateMinimized(false)}
          title="展开本机后台任务状态"
          className={`relative flex size-9 items-center justify-center rounded-full border bg-white/95 shadow-md backdrop-blur-md transition hover:scale-105 ${
            isAllDone
              ? 'border-emerald-300 text-emerald-600'
              : isAllFailed
                ? 'border-rose-300 text-rose-600'
                : 'border-indigo-200 text-indigo-700'
          }`}
        >
          {hasRunning && (
            <span className="absolute inline-flex size-5 animate-ping rounded-full bg-indigo-400 opacity-30" />
          )}
          <span className="relative text-xs font-extrabold tabular-nums">
            {hasRunning ? runningItems.length : isAllDone ? '✓' : '!'}
          </span>
        </button>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setExpanded((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setExpanded((prev) => !prev);
            }
          }}
          className={`flex h-8 cursor-pointer items-center gap-2 rounded-full border pl-2.5 pr-2 backdrop-blur-md transition-all ${
            isAllDone
              ? 'border-emerald-300/90 bg-emerald-50/95 shadow-[0_6px_20px_-6px_rgba(16,185,129,0.28)] hover:border-emerald-400'
              : isAllFailed
                ? 'border-rose-200/90 bg-rose-50/95 shadow-[0_6px_20px_-6px_rgba(244,63,94,0.24)] hover:border-rose-300'
                : 'border-indigo-200/90 bg-white/92 shadow-[0_6px_20px_-6px_rgba(79,70,229,0.24)] hover:border-indigo-300 hover:bg-white'
          }`}
        >
          {hasRunning ? (
            <span className="relative flex size-2 shrink-0">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-indigo-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-indigo-600" />
            </span>
          ) : isAllDone ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
          ) : (
            <span className="size-2 shrink-0 rounded-full bg-rose-500" />
          )}

          <span className={`whitespace-nowrap text-xs font-semibold tabular-nums ${
            isAllDone ? 'text-emerald-800' : isAllFailed ? 'text-rose-700' : 'text-slate-700'
          }`}>
            {pillText}
          </span>

          {totalFailed > 0 && hasRunning && (
            <span className="whitespace-nowrap rounded-full border border-rose-200/80 bg-rose-50 px-1.5 text-[11px] font-bold text-rose-600">
              {totalFailed} 败
            </span>
          )}

          {expanded ? (
            <ChevronDown className="size-3.5 text-slate-400" />
          ) : (
            <ChevronUp className="size-3.5 text-slate-400" />
          )}

          {!hasRunning && (
            <button
              type="button"
              title="关闭提示"
              onClick={(e) => {
                e.stopPropagation();
                dismissCompleted();
              }}
              className="rounded-full p-0.5 text-slate-400 transition hover:bg-black/5 hover:text-slate-700"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
