import { stat } from 'node:fs/promises';

// Files in the batch store are immutable. Replacements must miss even at the same path.
export function createReferenceCache({ maxBytes = 24 * 1024 * 1024, ttl = 600_000 } = {}) {
  const entries = new Map();
  const pending = new Map();
  let bytes = 0;
  function drop(key) {
    const entry = entries.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    bytes -= entry.size;
    entries.delete(key);
  }
  return async function prepare(spec, variant, load) {
    const info = await stat(spec.imagePath, {bigint:true});
    const key = JSON.stringify([variant, spec.imagePath, spec.baseName, spec.mimeType,
      String(info.ino), String(info.size), String(info.ctimeNs), String(info.mtimeNs)]);
    if (entries.has(key)) return entries.get(key).value;
    if (pending.has(key)) return pending.get(key);
    const task = Promise.resolve().then(load).then(value => {
      const size = typeof value === 'string' ? Buffer.byteLength(value) : value.size;
      if (size > 0 && size <= maxBytes) {
        while (bytes + size > maxBytes || entries.size >= 32) drop(entries.keys().next().value);
        const timer = setTimeout(() => drop(key), ttl);
        timer.unref();
        entries.set(key, { value, size, timer });
        bytes += size;
      }
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  };
}
