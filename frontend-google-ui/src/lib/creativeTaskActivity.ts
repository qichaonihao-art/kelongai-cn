import type { CreativeTaskDestination } from './taskCapsuleNavigation';
import type { SeedanceTaskResult } from './creative';

export const CREATIVE_TASK_ACTIVITY_EVENT = 'creative-task-activity';
export const VIDEO_ACTIVITY_PREFIX = 'kelongai.videoActivity.';
const RECENT_MS = 3 * 60_000;
const VIDEO_MAX_AGE_MS = 24 * 60 * 60_000;
export const VIDEO_STATUS_INTERVAL_MS = 15_000;

type TaskState = 'running' | 'completed' | 'failed' | 'unconfirmed' | 'stopped';

type CreativeActivity = {
  id: string;
  label: string;
  detail: string;
  status: TaskState;
  updatedAt: number;
  destination?: CreativeTaskDestination;
};

type VideoActivity = CreativeActivity & {
  taskId: string;
  startedAt: number;
};

const analyses = new Map<string, CreativeActivity>();
const videos = new Map<string, VideoActivity>();
const lastVideoQuery = new Map<string, number>();
let analysisSequence = 0;

function notify() {
  window.dispatchEvent(new Event(CREATIVE_TASK_ACTIVITY_EVENT));
}

export function startReverseActivity(mode: 'direct' | 'replace', messageId?: string) {
  const id = `reverse:${Date.now()}:${++analysisSequence}`;
  const label = mode === 'replace' ? '元素替换' : '直接反推';
  const destination = { kind: 'analysis' as const, id: messageId, mode };
  analyses.set(id, { id, label, destination, detail: '正在分析原视频', status: 'running', updatedAt: Date.now() });
  notify();

  return (succeeded: boolean, errorMessage?: string) => {
    analyses.set(id, {
      id, label, destination,
      detail: succeeded ? '提示词分析完成' : errorMessage || '提示词分析失败',
      status: succeeded ? 'completed' : 'failed',
      updatedAt: Date.now(),
    });
    notify();
  };
}

export function recordVideoSubmissionIssue(status: 'unconfirmed' | 'failed', detail: string) {
  const now = Date.now();
  const id = `video-submission:${now}:${++analysisSequence}`;
  analyses.set(id, { id, label: '视频提交', detail, status, updatedAt: now, destination: { kind: 'video' } });
  notify();
}

function readVideoActivity(taskId: string) {
  try {
    const raw = localStorage.getItem(VIDEO_ACTIVITY_PREFIX + taskId);
    const saved = raw ? JSON.parse(raw) as VideoActivity : undefined;
    const inMemory = videos.get(taskId);
    if (saved?.taskId === taskId && (!inMemory || saved.updatedAt >= inMemory.updatedAt)) return saved;
    return inMemory;
  } catch {
    return videos.get(taskId);
  }
}

export function observeVideoActivity(task: SeedanceTaskResult, register = false) {
  const previous = readVideoActivity(task.taskId);
  if ((!register && !previous) || (previous && previous.status !== 'running')) return;
  const normalized = task.status?.trim().toLowerCase() || '';
  let status: TaskState = 'running';
  let detail = '等待模型更新状态';
  if (task.videoUrl || ['succeeded', 'success', 'completed', 'done'].includes(normalized)) {
    status = 'completed';
    detail = '生成完成 · 可返回创意创作查看';
  } else if (['cancelled', 'canceled'].includes(normalized)) {
    status = 'stopped';
    detail = '任务已取消';
  } else if (['failed', 'error', 'expired'].includes(normalized)) {
    status = 'failed';
    detail = normalized === 'expired' ? '任务已过期' : (task.errorMessage?.slice(0, 240) || '生成失败 · 可返回创意创作查看');
  } else if (['queued', 'pending', 'created'].includes(normalized)) {
    detail = '等待模型排队';
  } else if (['running', 'processing', 'in_progress'].includes(normalized)) {
    detail = '正在生成视频';
  }

  if (previous?.status === status && previous.detail === detail) return;
  const now = Date.now();
  const activity: VideoActivity = {
    id: `manual-video:${task.taskId}`, taskId: task.taskId, label: '单条视频生成',
    status, detail, destination: { kind: 'video', id: task.taskId }, startedAt: previous?.startedAt ?? now, updatedAt: now,
  };
  videos.set(task.taskId, activity);
  try {
    localStorage.setItem(VIDEO_ACTIVITY_PREFIX + task.taskId, JSON.stringify(activity));
  } catch { /* Keep tracking in memory when storage is unavailable. */ }
  notify();
}

export function noteVideoStatusQuery(taskId: string) {
  lastVideoQuery.set(taskId, Date.now());
}

export function readCreativeActivities() {
  const now = Date.now();
  const knownVideoIds = new Set(videos.keys());
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(VIDEO_ACTIVITY_PREFIX)) knownVideoIds.add(key.slice(VIDEO_ACTIVITY_PREFIX.length));
    }
  } catch { /* In-memory records are still available. */ }

  const items: CreativeActivity[] = [];
  const dueVideoIds: string[] = [];
  for (const taskId of knownVideoIds) {
    const item = readVideoActivity(taskId);
    if (!item || (item.status === 'running' ? now - item.startedAt > VIDEO_MAX_AGE_MS : now - item.updatedAt > RECENT_MS)) {
      videos.delete(taskId);
      lastVideoQuery.delete(taskId);
      try { localStorage.removeItem(VIDEO_ACTIVITY_PREFIX + taskId); } catch { /* ignore */ }
      continue;
    }
    items.push(item);
    if (item.status === 'running' && now - (lastVideoQuery.get(taskId) ?? 0) >= VIDEO_STATUS_INTERVAL_MS) {
      dueVideoIds.push(taskId);
    }
  }
  for (const [id, item] of analyses) {
    if (item.status !== 'running' && now - item.updatedAt > RECENT_MS) analyses.delete(id);
    else items.push(item);
  }
  return { items, dueVideoIds };
}
