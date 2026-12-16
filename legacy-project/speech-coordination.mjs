import { AsyncLocalStorage } from 'node:async_hooks';
import { toBeijingDateString } from './usage-stats.mjs';

export function createRenderQueue() {
  let tail = Promise.resolve();
  return async function schedule(run) {
    let release;
    async function resume() {
      if (release) return;
      const previous = tail;
      let unlock;
      tail = new Promise(resolve => { unlock = resolve; });
      await previous;
      release = unlock;
    }
    function park() {
      release?.();
      release = undefined;
    }
    await resume();
    try { return await run({ park, resume }); }
    finally { park(); }
  };
}

// Limits new starts only while both workflows are present and contention is observed.
export function createSpeechCoordinator({ record = () => {}, now = Date.now, gapMs = 600, cooldownMs = 15000 } = {}) {
  const context = new AsyncLocalStorage();
  const lanes = new Map();
  function lane(resource) {
    if (!lanes.has(resource)) lanes.set(resource, {
      active: new Set(), waiting: [], until: 0, next: 0, last: '', timer: null, slow: 0,
    });
    return lanes.get(resource);
  }
  function overlap(state) {
    return new Set(Array.from(state.active, item => item.source)).size > 1;
  }
  function drain(state) {
    clearTimeout(state.timer);
    state.timer = null;
    if (!overlap(state) || now() >= state.until) {
      state.until = state.next = state.slow = 0;
      for (const item of state.waiting.splice(0)) item.resolve();
      return;
    }
    if (!state.waiting.length) return;
    if (state.next > now()) {
      state.timer = setTimeout(() => drain(state), Math.min(state.next, state.until) - now());
      return;
    }
    const other = state.waiting.findIndex(item => item.source !== state.last);
    const [item] = state.waiting.splice(Math.max(0, other), 1);
    state.last = item.source;
    state.next = now() + gapMs;
    item.resolve();
    if (state.waiting.length) drain(state);
  }
  async function scope(resource, source, work, extra = {}) {
    const state = lane(resource);
    const entry = { source, resource, ...extra };
    state.active.add(entry);
    if (overlap(state)) for (const item of state.active) item.overlap = true;
    try { return await context.run(entry, work); }
    finally { state.active.delete(entry); drain(state); }
  }
  async function request(action, work, { recordHealthy = true } = {}) {
    const entry = context.getStore();
    if (!entry) return work();
    const { resource, source } = entry;
    const state = lane(resource);
    const queued = now();
    const paced = overlap(state) && state.until > queued;
    if (paced) await new Promise(resolve => {
      state.waiting.push({ source, resolve });
      drain(state);
    });
    const started = now();
    let status = 'ok';
    let code = '';
    try {
      const result = await work();
      if (result?.output?.status === 'DEPLOYING') status = 'deploying';
      return result;
    } catch (error) {
      code = String(error?.statusCode || error?.name || 'error').slice(0, 32);
      status = code === '429' || /限流|too many requests|rate.?limit|quota exceeded/i.test(error?.message) ? 'limited' : 'failed';
      throw error;
    } finally {
      const ms = now() - started;
      const waitMs = started - queued;
      const both = overlap(state);
      if (both) {
        state.slow = ms >= 5000 ? state.slow + 1 : 0;
        if (status === 'limited' || state.slow >= 2) {
          state.until = now() + cooldownMs;
          state.next = Math.max(state.next, now() + gapMs);
          state.last = source;
        }
      }
      const avoidance = both && state.until > now();
      const hasOverlap = !!entry.overlap;
      if (recordHealthy || status !== 'ok' || paced || avoidance || hasOverlap || waitMs > 0 || ms >= 5000) {
        record({ resource, source, action, status, code, ms, waitMs,
          overlap: hasOverlap, paced, avoidance, job: entry.job });
      }
    }
  }
  return { scope, request, current: () => context.getStore() };
}

export function speechLog(getDb) {
  let initialized;
  function db() {
    const store = getDb();
    if (initialized === store) return store;
    store.exec('CREATE TABLE IF NOT EXISTS speech_events (id INTEGER PRIMARY KEY, day TEXT, data TEXT)');
    initialized = store;
    return store;
  }
  return {
    record(event) {
      try {
        const at = Date.now();
        const store = db();
        const { lastInsertRowid } = store.prepare('INSERT INTO speech_events(day,data) VALUES (?,?)')
          .run(toBeijingDateString(at), JSON.stringify({ at, ...event }));
        if (Number(lastInsertRowid) % 500 === 0) store.prepare('DELETE FROM speech_events WHERE id <= ?').run(Number(lastInsertRowid) - 30000);
      } catch (error) { console.warn('[speech-log]', error.message); }
    },
    read({ from, to }) {
      try {
        // Keep whole-operation outcomes even if high-frequency status checks fill the detail budget.
        const rows = db().prepare(`SELECT data FROM speech_events WHERE day BETWEEN ? AND ?
          ORDER BY (json_extract(data,'$.action') = 'query' AND json_extract(data,'$.status') IN ('ok','deploying')
            AND NOT json_extract(data,'$.paced') AND NOT json_extract(data,'$.avoidance')), id DESC LIMIT 2001`).all(from, to);
        const events = rows.slice(0, 2000).map(row => JSON.parse(row.data)).sort((a, b) => b.at - a.at);
        return { truncated: rows.length > 2000, events };
      } catch { return { unavailable: true }; }
    },
  };
}

// A suspended render keeps its stack and completed sentences, but not the MP3 slot.
export function deploymentWait({ slot, timeoutMs, now = Date.now, notify }) {
  const start = now();
  let parked = false;
  let ready = false;
  const remaining = () => timeoutMs - (now() - start);
  function report(status) {
    slot?.record({ action: 'deployment', status, ms: now() - start, overlap: !!slot.overlap, parked });
  }
  function park() {
    if (slot && !parked && !ready) {
      slot.park();
      parked = true;
      notify('background');
      report('background');
    }
  }
  const timer = slot ? setTimeout(park, 60000) : null;
  timer?.unref();
  return {
    close() { clearTimeout(timer); },
    queryTimeout() { return ready ? 120000 : Math.max(1, Math.min(120000, remaining())); },
    isReady: () => ready,
    isParked: () => parked,
    async beforeSpeech() {
      if (ready) return;
      ready = true;
      clearTimeout(timer);
      report('ready');
      if (parked) {
        notify('queued');
        await slot.resume();
        notify('resumed');
      }
    },
    delay() {
      const elapsed = now() - start;
      if (elapsed >= 60000) park();
      const interval = elapsed < 30000 ? 2000 : elapsed < 60000 ? 4000 : 8000;
      return Math.max(0, Math.min(interval, remaining(), parked || !slot ? Infinity : Math.max(1, 60000 - elapsed)));
    },
    expired() { return !ready && remaining() <= 0; },
    report,
  };
}
