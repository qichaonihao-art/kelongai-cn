import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronRight, ChevronUp, CircleCheck, Film, ListChecks, Minimize2, X } from 'lucide-react';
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
  failed: { label: '失败', priority: 0, color: 'text-rose-300', border: 'border-rose-400/45', dot: 'bg-rose-400' },
  unconfirmed: { label: '待确认', priority: 1, color: 'text-amber-300', border: 'border-amber-400/45', dot: 'bg-amber-400' },
  running: { label: '进行中', priority: 2, color: 'text-cyan-200', border: 'border-cyan-400/40', dot: 'bg-cyan-300' },
  paused: { label: '已暂停', priority: 3, color: 'text-amber-300', border: 'border-amber-400/45', dot: 'bg-amber-400' },
  stopped: { label: '已停止', priority: 4, color: 'text-slate-300', border: 'border-slate-400/45', dot: 'bg-slate-400' },
  completed: { label: '已完成', priority: 5, color: 'text-emerald-300', border: 'border-emerald-400/40', dot: 'bg-emerald-400' },
} as const;

const actionStyle = 'inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-300/12 focus-visible:outline-2 focus-visible:outline-cyan-200';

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
    ? (first.module === 'creative' ? `视频批量 ${first.completed}/${first.total}` : first.detail)
    : [
        runningCount > 0 && `${runningCount} 项进行中`,
        pausedCount > 0 && `${pausedCount} 项已暂停`,
        !hasRunning && !attentionCount && stoppedCount > 0 && `${stoppedCount} 项已停止`,
        !hasRunning && !attentionCount && completedCount > 0 && `${completedCount} 项已完成`,
      ].filter(Boolean).join(' · ');
  const tone = STATUS[first.status];

  return (
    <div ref={rootRef} className="fixed bottom-3.5 right-4 z-30 flex w-max max-w-[calc(100vw-2rem)] flex-col items-end gap-2 text-slate-100">
      {expanded && !minimized && (
        <section
          id={panelId}
          aria-label="本机任务"
          className="flex max-h-[min(32rem,calc(100dvh-5rem))] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-cyan-400/40 bg-[#091a2b] shadow-[0_15px_42px_-12px_#020b18]"
        >
          <header className="flex flex-wrap items-center justify-between gap-1 border-b border-[#294255] bg-[#10263a] px-3 py-2">
            <div className="flex items-center gap-2">
              <ListChecks className="size-4 text-cyan-200" aria-hidden="true" />
              <h2 className="text-sm font-bold">本机任务</h2>
              <span className="text-[11px] text-slate-300">仅此设备</span>
            </div>
            <div className="flex items-center">
              <button type="button" className={actionStyle} onClick={() => { setMinimized(true); setExpanded(false); }}>
                <Minimize2 className="size-3" aria-hidden="true" /> 最小化
              </button>
              <button type="button" className={actionStyle} onClick={() => { setExpanded(false); triggerRef.current?.focus(); }}>
                <ChevronUp className="size-3" aria-hidden="true" /> 收起
              </button>
            </div>
          </header>

          <ul className="min-h-0 divide-y divide-[#243d50] overflow-y-auto px-3">
            {visibleItems.map((item) => {
              const status = STATUS[item.status];
              const isBatch = item.module === 'creative';
              const destination = item.destination ?? (isBatch && item.id.startsWith('creative:')
                ? { kind: 'batch' as const, id: item.id.slice('creative:'.length) }
                : undefined);
              const target = destination ? 'creative-video' : item.targetPage;
              const action = item.status === 'unconfirmed' ? '核对任务' : destination?.kind === 'batch' ? '查看批次'
                : item.status === 'failed' && destination ? '查看原因' : destination?.kind === 'analysis' ? '查看分析' : destination?.kind === 'video' ? '查看生成' : item.actionLabel;
              const progress = isBatch && item.total > 0 && isActive(item)
                ? Math.min(100, Math.round(item.completed / item.total * 100))
                : null;
              const detail = isBatch && item.total > 0
                ? `${item.title} · 已出片 ${item.completed}/${item.total}${item.failed ? ` · 失败 ${item.failed}` : ''}`
                : item.detail;

              return (
                <li key={item.id} className="flex gap-2.5 py-2.5">
                  {isBatch || destination?.kind === 'video'
                    ? <Film className={`mt-0.5 size-4 shrink-0 ${status.color}`} aria-hidden="true" />
                    : <Activity className={`mt-0.5 size-4 shrink-0 ${status.color}`} aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="text-xs font-bold">{item.label}</span>
                      <span className={`rounded border px-1.5 py-px text-[10px] font-semibold ${status.color} ${status.border}`}>
                        {status.label}
                      </span>
                      {!isBatch && item.failed > 0 && isActive(item) && <span className="text-[10px] text-rose-300">失败 {item.failed}</span>}
                    </div>
                    <p className="mt-1 break-words text-xs leading-5 text-slate-300">{detail}</p>
                    {progress !== null && (
                      <div className="mt-1 flex items-center gap-2">
                        <div role="progressbar" aria-label="视频出片进度" aria-valuenow={progress} className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#284055]">
                          <div className="h-full rounded-full bg-cyan-300 transition-[width] motion-reduce:transition-none" style={{ width: `${progress}%` }} />
                        </div>
                        <span className="text-[11px] tabular-nums text-slate-300">{progress}%</span>
                      </div>
                    )}
                  </div>
                  {(destination || currentPage !== target) && (
                    <button type="button" className={`${actionStyle} self-start`} onClick={() => {
                      setExpanded(false);
                      onNavigate(target, destination);
                    }}>
                      {action}<ChevronRight className="size-3" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {canDismiss && (
            <footer className="flex justify-end border-t border-[#294255] px-3 py-1">
              <button type="button" className={actionStyle} onClick={dismissFinished}>清除提示</button>
            </footer>
          )}
        </section>
      )}

      <div className={`flex max-w-full items-center rounded-full border bg-[#091a2b] shadow-[0_6px_20px_-7px_#020b18] ${tone.border}`}>
        <button
          ref={triggerRef}
          type="button"
          title={minimized ? '展开本机任务' : undefined}
          aria-label={minimized ? '展开本机任务' : undefined}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={() => { setMinimized(false); setExpanded(!expanded); }}
          className="flex min-h-9 min-w-0 items-center gap-2 rounded-full px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-cyan-200"
        >
          {first.status === 'completed'
            ? <CircleCheck className="size-4 shrink-0 text-emerald-300" aria-hidden="true" />
            : <span className={`size-2 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />}
          {minimized ? <span>{hasRunning ? runningCount + pausedCount : visibleItems.length}</span> : (
            <>
              <span role="status" className="min-w-0 truncate tabular-nums">
                {primaryText}
                {failedCount > 0 && <span className="text-rose-300">{primaryText ? ' · ' : ''}{failedCount} 项失败</span>}
                {unconfirmedCount > 0 && <span className="text-amber-300">{primaryText || failedCount ? ' · ' : ''}{unconfirmedCount} 项待确认</span>}
              </span>
              {expanded ? <ChevronDown className="size-3.5 shrink-0 text-cyan-200" aria-hidden="true" /> : <ChevronUp className="size-3.5 shrink-0 text-cyan-200" aria-hidden="true" />}
            </>
          )}
        </button>
        {!minimized && !hasRunning && canDismiss && (
          <button type="button" aria-label="清除任务提示" className="mr-1.5 rounded-full p-1.5 text-slate-300 hover:bg-cyan-300/12 focus-visible:outline-2 focus-visible:outline-cyan-200" onClick={dismissFinished}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
