import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Activity, AudioLines, ChevronDown, ChevronRight, ChevronUp, CircleCheck, FileText, Film, ListChecks, Minimize2, ScanSearch, X } from 'lucide-react';
import type { CreativeTaskDestination } from '../lib/taskCapsuleNavigation';
import { loadOrCreateDeviceId } from '../lib/voiceStorage';
import { getKelongDeviceId, querySeedanceTask } from '../lib/creative';
import { CREATIVE_TASK_ACTIVITY_EVENT, readCreativeActivities, VIDEO_ACTIVITY_PREFIX } from '../lib/creativeTaskActivity';

export type BackgroundTaskTargetPage =
  | 'creative-video'
  | 'creative-copy-transfer'
  | 'creative-voice-transfer'
  | 'creative-copy'
  | 'video-library';

export interface BackgroundTaskItem {
  id: string;
  module: 'creative' | 'creative_manual' | 'copy_transfer' | 'voice_transfer' | 'copywriting';
  label: string;
  title: string;
  status: 'running' | 'paused' | 'completed' | 'failed' | 'unconfirmed' | 'stopped';
  activeCount?: number;
  completed: number;
  failed: number;
  total: number;
  percent: number;
  detail: string;
  targetPage: BackgroundTaskTargetPage;
  actionLabel: string;
  updatedAt: number;
  destination?: CreativeTaskDestination;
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
  onNavigate: (page: BackgroundTaskTargetPage, destination?: CreativeTaskDestination) => void;
}

const STATUS = {
  failed: {
    label: '失败',
    priority: 0,
    color: 'text-rose-600',
    badge: 'bg-rose-50 text-rose-600 border-rose-200',
    iconBg: 'bg-rose-50 text-rose-600 ring-rose-100',
    capsuleBorder: 'border-rose-200/95',
    dot: 'bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.16)]',
  },
  unconfirmed: {
    label: '待确认',
    priority: 1,
    color: 'text-amber-600',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    iconBg: 'bg-amber-50 text-amber-600 ring-amber-100',
    capsuleBorder: 'border-amber-200/95',
    dot: 'bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.16)]',
  },
  running: {
    label: '进行中',
    priority: 2,
    color: 'text-blue-600',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    iconBg: 'bg-blue-50 text-blue-600 ring-blue-100',
    capsuleBorder: 'border-blue-200/95',
    dot: 'bg-blue-600 shadow-[0_0_0_3px_rgba(37,99,235,0.18)]',
  },
  paused: {
    label: '已暂停',
    priority: 3,
    color: 'text-amber-600',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    iconBg: 'bg-amber-50 text-amber-600 ring-amber-100',
    capsuleBorder: 'border-amber-200/95',
    dot: 'bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.16)]',
  },
  stopped: {
    label: '已停止',
    priority: 4,
    color: 'text-slate-500',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    iconBg: 'bg-slate-100 text-slate-500 ring-slate-200/80',
    capsuleBorder: 'border-slate-200/95',
    dot: 'bg-slate-400',
  },
  completed: {
    label: '已完成',
    priority: 5,
    color: 'text-emerald-600',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    iconBg: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    capsuleBorder: 'border-emerald-200/95',
    dot: 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.16)]',
  },
} as const;

const headerActionStyle =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600';

const rowActionStyle =
  'inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg border border-blue-200/80 bg-blue-50/80 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition-all hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-600';

function isActive(item: BackgroundTaskItem) {
  return item.status === 'running' || item.status === 'paused';
}

export default function GlobalTaskCapsule({ currentPage, onNavigate }: GlobalTaskCapsuleProps) {
  const [summary, setSummary] = useState<BackgroundTasksSummary | null>(null);
  const [creativeItems, setCreativeItems] = useState<BackgroundTaskItem[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<Record<string, number>>({});
  const rootRef = useRef<HTMLDivElement | null>(null);
  const deviceIdRef = useRef<string>('');

  const fetchSummary = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!deviceIdRef.current) deviceIdRef.current = loadOrCreateDeviceId();
    const deviceId = deviceIdRef.current;
    if (!deviceId) return;
    try {
      const batchDeviceId = getKelongDeviceId();
      const res = await fetch('/api/background-tasks/summary', {
        method: 'GET',
        credentials: 'include',
        headers: {
          'X-Device-Id': deviceId,
          ...(batchDeviceId ? { 'X-Painting-Device-Id': batchDeviceId } : {}),
        },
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
    const items = [...(summary?.items || []), ...creativeItems];
    return items.filter((item) => isActive(item) || item.updatedAt > (dismissedKeys[item.id] ?? 0))
      .sort((a, b) => STATUS[a.status].priority - STATUS[b.status].priority || b.updatedAt - a.updatedAt);
  }, [summary, creativeItems, dismissedKeys]);

  const runningCount = visibleItems.filter((item) => item.status === 'running').length;
  const pausedCount = visibleItems.filter((item) => item.status === 'paused').length;
  const hasRunning = runningCount + pausedCount > 0;
  const failedCount = visibleItems.filter((item) => item.status === 'failed').length;
  const unconfirmedCount = visibleItems.filter((item) => item.status === 'unconfirmed').length;
  const stoppedCount = visibleItems.filter((item) => item.status === 'stopped').length;
  const completedCount = visibleItems.filter((item) => item.status === 'completed').length;

  useEffect(() => {
    if (visibleItems.length === 0) {
      setExpanded(false);
      setMinimized(false);
    }
  }, [visibleItems.length]);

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

  useEffect(() => {
    let polling = false;
    const refresh = () => {
      if (document.hidden) return;
      const { items, dueVideoIds } = readCreativeActivities();
      setCreativeItems(items.map((item) => ({
        ...item,
        module: 'creative_manual',
        title: item.label,
        completed: Number(item.status === 'completed'),
        failed: Number(item.status === 'failed'),
        total: 1,
        percent: item.status === 'running' ? 0 : 100,
        targetPage: 'creative-video',
        actionLabel: '查看',
      })));
      if (!polling && dueVideoIds.length > 0) {
        polling = true;
        // The video page already polls its selected task. Only query tasks whose last check is stale.
        void Promise.allSettled(dueVideoIds.slice(0, 2).map((id) => querySeedanceTask(id))).finally(() => {
          polling = false;
        });
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key?.startsWith(VIDEO_ACTIVITY_PREFIX)) refresh();
    };
    refresh();
    const timer = window.setInterval(refresh, 4000);
    window.addEventListener(CREATIVE_TASK_ACTIVITY_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CREATIVE_TASK_ACTIVITY_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  // Collapse card on outside click or Escape.
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const dismissFinished = () => {
    setDismissedKeys((previous) => ({
      ...previous,
      ...Object.fromEntries(visibleItems.filter((item) => !isActive(item)).map((item) => [item.id, item.updatedAt])),
    }));
    setExpanded(false);
    triggerRef.current?.focus();
  };

  const first = visibleItems[0];
  if (!first) return null;

  const attentionCount = failedCount + unconfirmedCount;
  const canDismiss = completedCount + stoppedCount + attentionCount > 0;
  const singleActive = visibleItems.length === 1 && first.status === 'running';
  const primaryText = singleActive
    ? (first.module === 'creative' && first.total > 0 ? `视频批量 ${first.completed}/${first.total}` : first.detail || `${first.label}进行中`)
    : [
        runningCount > 0 && `${runningCount} 项进行中`,
        pausedCount > 0 && `${pausedCount} 项已暂停`,
        !hasRunning && !attentionCount && stoppedCount > 0 && `${stoppedCount} 项已停止`,
        !hasRunning && !attentionCount && completedCount > 0 && `${completedCount} 项已完成`,
      ].filter(Boolean).join(' · ');
  const tone = STATUS[first.status];
  const summaryText = [
    primaryText,
    failedCount > 0 && `${failedCount} 项失败`,
    unconfirmedCount > 0 && `${unconfirmedCount} 项待确认`,
  ].filter(Boolean).join('，');
  const minimizedCount = hasRunning ? runningCount + pausedCount : visibleItems.length;

  return (
    <div ref={rootRef} className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex w-max max-w-[calc(100vw-2rem)] flex-col items-end gap-2.5 text-slate-900">
      {expanded && !minimized && (
        <section
          id={panelId}
          aria-label="本机任务"
          className="flex max-h-[min(32rem,calc(100dvh-5.5rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/95 bg-white/90 shadow-[0_22px_54px_-16px_rgba(37,99,235,0.24),0_0_0_1px_rgba(191,219,254,0.85)] backdrop-blur-2xl"
        >
          <header className="flex flex-wrap items-center justify-between gap-1.5 border-b border-blue-100/90 bg-gradient-to-r from-[#EFF6FF]/95 to-[#F8FBFF]/95 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#2563EB] text-white shadow-[0_4px_10px_-4px_rgba(37,99,235,0.6)]">
                <ListChecks className="size-3.5" aria-hidden="true" />
              </span>
              <h2 className="text-xs font-bold tracking-tight text-slate-900">本机任务</h2>
              <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-blue-100">
                仅此设备
              </span>
            </div>
            <div className="flex items-center gap-0.5">
              <button type="button" className={headerActionStyle} onClick={() => { setMinimized(true); setExpanded(false); triggerRef.current?.focus(); }}>
                <Minimize2 className="size-3" aria-hidden="true" /> 最小化
              </button>
              <button type="button" className={headerActionStyle} onClick={() => { setExpanded(false); triggerRef.current?.focus(); }}>
                <ChevronDown className="size-3" aria-hidden="true" /> 收起
              </button>
            </div>
          </header>

          <ul className="min-h-0 divide-y divide-blue-100/70 overflow-y-auto overscroll-contain px-3.5">
            {visibleItems.map((item) => {
              const status = STATUS[item.status];
              const isBatch = item.module === 'creative';
              const destination = item.destination ?? (isBatch && item.id.startsWith('creative:')
                ? { kind: 'batch' as const, id: item.id.slice('creative:'.length) }
                : undefined);
              const target = destination ? 'creative-video' : item.targetPage;
              const action = item.status === 'unconfirmed' ? '核对任务' : destination?.kind === 'batch' ? '查看批次'
                : item.status === 'failed' && destination ? '查看原因' : destination?.kind === 'analysis' ? '查看分析' : destination?.kind === 'video' ? '查看生成' : item.actionLabel;
              const TaskIcon = isBatch || destination?.kind === 'video' ? Film
                : destination?.kind === 'analysis' ? ScanSearch
                : item.module === 'voice_transfer' ? AudioLines
                : item.module === 'copy_transfer' || item.module === 'copywriting' ? FileText : Activity;
              const progress = isBatch && item.total > 0 && isActive(item)
                ? Math.min(100, Math.round(item.completed / item.total * 100))
                : null;
              const detail = isBatch && item.total > 0
                ? `${item.title} · 已出片 ${item.completed}/${item.total}${item.failed ? ` · 失败 ${item.failed}` : ''}`
                : item.detail || item.title;

              return (
                <li key={item.id} className="flex items-start gap-2.5 py-3 transition-colors">
                  <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl ring-1 ${status.iconBg}`}>
                    <TaskIcon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="text-xs font-bold text-slate-900">{item.label}</span>
                      <span className={`rounded-full border px-1.5 py-px text-[10px] font-semibold ${status.badge}`}>
                        {status.label}
                      </span>
                      {!isBatch && item.failed > 0 && isActive(item) && (
                        <span className="text-[10px] font-semibold text-rose-600">失败 {item.failed}</span>
                      )}
                    </div>
                    <p className="mt-1 [overflow-wrap:anywhere] text-xs leading-5 text-slate-600">{detail}</p>
                    {progress !== null && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div role="progressbar" aria-label="视频出片进度" aria-valuenow={progress} className="h-1.5 flex-1 overflow-hidden rounded-full bg-blue-100/90">
                          <div className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#38BDF8] transition-[width] motion-reduce:transition-none" style={{ width: `${progress}%` }} />
                        </div>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-blue-700">{progress}%</span>
                      </div>
                    )}
                  </div>
                  {(destination || currentPage !== target) && (
                    <button
                      type="button"
                      className={`${rowActionStyle} self-start`}
                      onClick={() => {
                        setExpanded(false);
                        onNavigate(target, destination);
                      }}
                    >
                      {action}<ChevronRight className="size-3" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {canDismiss && (
            <footer className="flex justify-end border-t border-blue-100/80 bg-[#F8FBFF]/90 px-3 py-1.5">
              <button type="button" className={headerActionStyle} onClick={dismissFinished}>清除已结束提示</button>
            </footer>
          )}
        </section>
      )}

      <div
        className={`flex max-w-full items-center rounded-full border bg-white/88 shadow-[0_12px_32px_-12px_rgba(37,99,235,0.24),0_2px_6px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.96)] backdrop-blur-xl transition-all duration-200 hover:bg-white ${tone.capsuleBorder}`}
      >
        <button
          ref={triggerRef}
          type="button"
          title={minimized ? '展开本机任务' : undefined}
          aria-label={minimized
            ? `展开本机任务（${minimizedCount} 项）`
            : `${expanded ? '收起' : '展开'}本机任务：${summaryText}`}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={() => { setMinimized(false); setExpanded(value => !value); }}
          className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full px-3.5 text-xs font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {first.status === 'completed'
            ? <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            : <span className={`size-2 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />}
          {minimized ? (
            <span className="font-mono font-bold text-blue-700">{minimizedCount}</span>
          ) : (
            <>
              <span role="status" className="min-w-0 truncate tabular-nums">
                {primaryText}
                {failedCount > 0 && <span className="font-bold text-rose-600">{primaryText ? ' · ' : ''}{failedCount} 项失败</span>}
                {unconfirmedCount > 0 && <span className="font-bold text-amber-600">{primaryText || failedCount ? ' · ' : ''}{unconfirmedCount} 项待确认</span>}
              </span>
              {expanded
                ? <ChevronDown className="size-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                : <ChevronUp className="size-3.5 shrink-0 text-blue-600" aria-hidden="true" />}
            </>
          )}
        </button>
        {!minimized && !hasRunning && canDismiss && (
          <button
            type="button"
            aria-label="清除任务提示"
            className="mr-1.5 cursor-pointer rounded-full p-1.5 text-slate-400 transition-colors hover:bg-blue-50 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600"
            onClick={dismissFinished}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
