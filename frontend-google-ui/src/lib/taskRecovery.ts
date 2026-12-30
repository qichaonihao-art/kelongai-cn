// Per-tab isolation: a second operator/device must not inherit this tab's drafts.
export function loadSession<T>(key: string): T | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (value?.expires > Date.now()) return value.data;
    sessionStorage.removeItem(key);
  } catch { /* Private mode or a malformed old snapshot. */ }
  return null;
}

export function saveSession(key: string, data: unknown, ttl: number) {
  try {
    if (data == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({expires: Date.now()+ttl, data}));
    return true;
  } catch {
    try { sessionStorage.removeItem(key); } catch { /* unavailable */ }
    return false;
  }
}

// Persistent across browser refresh, page switch, and tab close until manually cleared or expired.
export function loadPersistent<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const value = JSON.parse(raw);
      if (value?.expires > Date.now()) return value.data;
      localStorage.removeItem(key);
    }
  } catch { /* Private mode or a malformed old snapshot. */ }
  return loadSession<T>(key);
}

export function savePersistent(key: string, data: unknown, ttl: number) {
  try {
    if (data == null) {
      localStorage.removeItem(key);
      try { sessionStorage.removeItem(key); } catch {}
    } else {
      localStorage.setItem(key, JSON.stringify({expires: Date.now()+ttl, data}));
    }
    return true;
  } catch {
    return saveSession(key, data, ttl);
  }
}

export class UnconfirmedJob extends Error {}

// Only retry status reads. Never reissue a paid POST when its reply is missing.
export async function pollCopyJob(id: string, update: (stage: string, percent: number) => void,
  onPark?: () => void, signal?: AbortSignal, delay = 2000) {
  let failures = 0;
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, delay));
    signal?.throwIfAborted();
    let job;
    try {
      const response = await fetch('/api/copy-transfer/job/' + encodeURIComponent(id), {
        credentials: 'include', cache:'no-store', signal,
      });
      if (!response.ok) throw new Error('查询失败');
      job = await response.json();
      if (!['queued','running','completed','failed'].includes(job.status)) throw new Error('无效状态');
    } catch {
      signal?.throwIfAborted();
      if (++failures >= 6) throw new UnconfirmedJob('暂时无法核实任务结果，请先查原任务，避免重复计费。');
      update('连接暂时中断，正在核对原任务', 0);
      continue;
    }
    failures = 0;
    if (job.status === 'running' && job.background) onPark?.();
    update(String(job.stage || '排队等待'), Number(job.percent || 0));
    if (job.status === 'completed') return job.result;
    if (job.status === 'failed') {
      if (job.errorCode === 'JOB_INTERRUPTED') throw new UnconfirmedJob(job.error);
      throw new Error(job.error || '任务失败');
    }
  }
}
