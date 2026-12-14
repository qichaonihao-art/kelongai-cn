import { loadOrCreateDeviceId } from './voiceStorage';

const pageModules: Record<string, string> = {
  voice: 'voice',
  creative: 'creative',
  'creative-video': 'creative',
  'creative-clip': 'clips',
  'creative-copy': 'copywriting',
  'creative-copy-transfer': 'copy_transfer',
  'creative-voice-transfer': 'voice_transfer',
  image: 'image',
  douyin: 'douyin',
  universal: 'douyin',
  'video-library': 'library',
  feeding: 'feeding',
  learning: 'learning',
  timeline: 'timeline',
  collection: 'collection',
  stats: 'stats',
  topmodel: 'topmodel',
};
type Event = { module: string; kind: string; session: string; at: number; [key: string]: string | number };
let installed = false;
let enqueueAction: ((module: string, kind: string) => void) | undefined;
export function noteUsageAction(module: 'creative' | 'clips', kind: 'clip_handoff' | 'manual_save') {
  try { enqueueAction?.(module, kind); } catch { /* Never block editing. */ }
}
export function usageSession() {
  try {
    const key = 'usage-insights-session';
    let value = sessionStorage.getItem(key);
    if (!value) { value = crypto.randomUUID(); sessionStorage.setItem(key, value); }
    return value;
  } catch { return ''; }
}
export function installUsageTelemetry() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const session = usageSession();
  const deviceId = loadOrCreateDeviceId();
  const originalFetch = window.fetch.bind(window);
  let queue: Event[] = [], sending = false;
  let module = '', lastInteraction = Date.now(), lastTick = Date.now(), activeMs = 0;
  const readModule = () => pageModules[location.hash.replace(/^#\/?/, '')] || '';
  const add = (kind: string, data: Record<string, number | string> = {}, source = module) => {
    if (source) queue = [...queue.slice(-199), { module: source, kind, session, at: Date.now(), ...data }];
  };
  enqueueAction = (source, kind) => add(kind, {}, source);
  const flush = async () => {
    if (sending || !queue.length) return;
    sending = true;
    const batch = queue.splice(0, 50);
    try {
      const response = await originalFetch('/api/usage-insights/events', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events: batch }), keepalive: true });
      if (!response.ok) throw new Error('telemetry unavailable');
    } catch { queue = [...batch, ...queue].slice(-200); }
    finally { sending = false; }
  };
  window.fetch = (input, init) => {
    try {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
      const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (url.origin === location.origin && url.pathname.startsWith('/api/') && !/^\/api\/(?:usage-|auth|config)/.test(url.pathname) && ['POST', 'PUT'].includes(method)) {
        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('X-Usage-Session', session);
        if (deviceId && !headers.has('X-Device-Id')) headers.set('X-Device-Id', deviceId);
        const promise = originalFetch(input, { ...init, headers });
        if (method === 'POST' && /^\/api\/(?:painting\/batch-runs|copy-transfer\/(?:analyze|render|bundle)|voice-transfer\/separate|copy\/(?:generate|rewrite))$/.test(url.pathname)) {
          promise.then((res) => {
            if (res.ok) window.dispatchEvent(new Event('background-task-submitted'));
          }).catch(() => {});
        }
        return promise;
      }
    } catch { /* Monitoring must never prevent a business request. */ }
    return originalFetch(input, init);
  };
  let firstEnter = true;
  const enter = () => {
    if (readModule() === module) { firstEnter = false; return; }
    if (activeMs) add('active_time', { activeMs }); activeMs = 0;
    module = readModule(); lastTick = Date.now();
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    add('module_enter', { reload: firstEnter && navigation?.type === 'reload' ? 1 : 0 });
    firstEnter = false;
  };
  window.addEventListener('hashchange', enter); window.addEventListener('popstate', enter); window.addEventListener('usage-route-change', enter); enter();
  const interact = () => { lastInteraction = Date.now(); };
  document.addEventListener('pointerdown', interact, { passive: true });
  document.addEventListener('keydown', interact, { passive: true });
  document.addEventListener('play', e => { if (e.target instanceof HTMLMediaElement) add('play'); }, true);
  document.addEventListener('click', e => {
    if (e.target instanceof Element && e.target.closest('a[download]')) add('download');
  }, true);
  const isTrackableTextInput = (el: EventTarget | null): el is HTMLTextAreaElement | HTMLInputElement => {
    if (el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLInputElement) {
      const type = (el.type || 'text').toLowerCase();
      return type === 'text' || type === '';
    }
    return false;
  };
  const edited = new WeakSet<Element>();
  document.addEventListener('input', e => { if (isTrackableTextInput(e.target)) edited.add(e.target); }, true);
  const before = new WeakMap<Element, string>();
  document.addEventListener('focusin', e => { if (isTrackableTextInput(e.target)) before.set(e.target, e.target.value); });
  document.addEventListener('focusout', e => {
    if (!isTrackableTextInput(e.target)) return;
    const old = before.get(e.target), next = e.target.value; before.delete(e.target);
    if (!edited.delete(e.target)) return;
    if (old === undefined || old === next || !old.length) return;
    // Only aggregate lengths leave the page; no text, keystrokes or screenshots.
    let prefix = 0, suffix = 0;
    while (prefix < Math.min(old.length, next.length) && old[prefix] === next[prefix]) prefix++;
    while (suffix < Math.min(old.length, next.length) - prefix && old[old.length - suffix - 1] === next[next.length - suffix - 1]) suffix++;
    add('text_revision', { field: e.target.dataset.usageField || 'other', beforeChars: old.length, afterChars: next.length, changedChars: Math.max(old.length, next.length) - prefix - suffix });
  });
  window.setInterval(() => {
    const now = Date.now(), elapsed = Math.min(15000, now - lastTick); lastTick = now;
    if (!document.hidden && now - lastInteraction < 60000) activeMs += elapsed;
    if (activeMs) { add('active_time', { activeMs }); activeMs = 0; }
    void flush();
  }, 15000);
  window.addEventListener('pagehide', () => {
    if (activeMs) add('active_time', { activeMs });
    if (queue.length && navigator.sendBeacon('/api/usage-insights/events', new Blob([JSON.stringify({ events: queue.slice(0, 50) })], { type: 'application/json' }))) queue.splice(0, 50);
  });
}
