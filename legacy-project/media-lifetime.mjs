import path from 'node:path';
import { unlink } from 'node:fs/promises';

// Shared across voice/copy services and HTTP cleanup timers in this process.
const leases = new Map();
const cleanups = new Map();
const keyFor = file => file ? path.resolve(file) : '';

// A timer also protects idle, resumable tasks until their retention deadline.
export function isMediaProtected(file) {
  const key = keyFor(file);
  return leases.has(key) || cleanups.has(key);
}

export function retainMediaFiles(files) {
  const keys = [...new Set(files.filter(Boolean).map(keyFor))];
  for (const key of keys) leases.set(key, (leases.get(key) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const key of keys) {
      const count = (leases.get(key) || 1) - 1;
      if (count) leases.set(key, count);
      else {
        leases.delete(key);
        const entry = cleanups.get(key);
        if (entry) {
          clearTimeout(entry.timer);
          arm(key, entry, entry.explicit ? 0 : entry.ttlMs);
        }
      }
    }
  };
}

function arm(key, entry, delay) {
  entry.timer = setTimeout(async () => {
    if (cleanups.get(key) !== entry) return;
    if (leases.has(key)) return; // Last release rearms; no repeated polling.
    cleanups.delete(key);
    await unlink(key).catch(() => {});
  }, Math.max(0, delay));
  entry.timer.unref?.();
}

export function scheduleProtectedCleanup(file, ttlMs) {
  const key = keyFor(file);
  if (!key) return;
  const previous = cleanups.get(key);
  if (previous?.explicit) return;
  if (previous) clearTimeout(previous.timer);
  const entry = { ttlMs, explicit: false, timer: null };
  cleanups.set(key, entry);
  arm(key, entry, ttlMs);
}

export async function removeMediaWhenUnused(file) {
  const key = keyFor(file);
  if (!key) return;
  const previous = cleanups.get(key);
  if (previous) clearTimeout(previous.timer);
  if (leases.has(key)) {
    cleanups.set(key, { ttlMs: 0, explicit: true, timer: null });
  } else {
    cleanups.delete(key);
    await unlink(key).catch(() => {});
  }
}
