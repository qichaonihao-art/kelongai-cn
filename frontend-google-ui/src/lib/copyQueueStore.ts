import { createCopyId } from './copyBatch';

// Keep media separate so a progress tick never rewrites a batch of video files.
type Images = { source: File | null; target: File | null };
type Draft = {
  rows: { sourceId?: string; file?: File; images?: Images; reviewImages?: Images }[];
  batchImages: Images;
};
type RecordSet = { revision: string; data: Draft | null; keys: string[] };

export class QueueConflict extends Error {}

function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('保存中断'));
  });
}

export async function openCopyQueue<T extends Draft>() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('kelong-copy-transfer-v2', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('queue');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  const files = new WeakMap<File, string>();
  const tx = db.transaction('queue');
  const store = tx.objectStore('queue');
  const request = store.get('draft');
  const done = complete(tx);
  request.onsuccess = () => {
    const data = (request.result as RecordSet | undefined)?.data;
    if (!data) return;
    function hydrate(obj: object | undefined, field: string) {
      if (!obj) return;
      const key = Reflect.get(obj, field);
      if (!key) return;
      const read = store.get(key);
      read.onsuccess = () => {
        Reflect.set(obj, field, read.result);
        if (read.result) files.set(read.result, key);
      };
    }
    function images(pair?: Images) {
      hydrate(pair, 'source');
      hydrate(pair, 'target');
    }
    images(data.batchImages);
    for (const row of data.rows) {
      hydrate(row, 'file');
      images(row.images);
      images(row.reviewImages);
    }
  };
  await done;
  let revision = request.result?.revision;
  // Serialize commits and reject stale tabs, including a tab left open after clear.
  let tail = Promise.resolve();
  async function commit(snapshot: T | null) {
    const tx = db.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    const read = store.get('draft');
    const next = createCopyId();
    let conflict = false;
    const done = complete(tx);
    read.onsuccess = () => {
      const old: RecordSet | undefined = read.result;
      if (old?.revision !== revision) {
        conflict = true;
        tx.abort();
        return;
      }
      const existing = new Set(old?.keys);
      const keys = new Set<string>();
      function media(file?: File | null) {
        if (!file) return null;
        const key = files.get(file) || createCopyId();
        files.set(file, key);
        if (!existing.has(key) && !keys.has(key)) store.put(file, key);
        keys.add(key);
        return key;
      }
      const images = (pair?: Images) => pair && ({ source: media(pair.source), target: media(pair.target) });
      const data = snapshot && {
        ...snapshot, batchImages: images(snapshot.batchImages),
        rows: snapshot.rows.map(row => ({
          ...row, file: row.sourceId ? null : media(row.file),
          images: images(row.images), reviewImages: images(row.reviewImages),
        })),
      };
      for (const key of existing) if (!keys.has(key)) store.delete(key);
      store.put({ revision: next, data, keys: [...keys] }, 'draft');
    };
    try { await done; } catch (error) {
      if (conflict) throw new QueueConflict();
      throw error;
    }
    revision = next;
  }
  return {
    initial: (request.result?.data ?? null) as T | null,
    save(snapshot: T | null) {
      const result = tail.then(() => commit(snapshot));
      tail = result.catch(() => {});
      return result;
    },
    close() { void tail.then(() => db.close()); },
  };
}
