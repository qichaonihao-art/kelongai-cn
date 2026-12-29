import type { SeedanceReferenceFile } from './creative';

const KEY = 'kelongai.videoTaskDraft.v1';
const TTL = 7 * 86400_000;
type Asset = Omit<SeedanceReferenceFile, 'previewUrl'>;
type Header = { token: string; savedAt: number; prompt: string; count: number };
type Bundle = { token: string; assets: Asset[] };

async function access(write?: Bundle): Promise<Bundle | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(KEY, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<Bundle | undefined>((resolve, reject) => {
      const tx = db.transaction('assets', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('assets');
      const read = write ? undefined : store.get('latest');
      if (write) store.put(write, 'latest');
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Keep only the latest task. Never attach an earlier product's media to a new prompt.
export function createVideoDraftStore<T extends { prompt: string }>(storage: Storage, media = access) {
  let pending = Promise.resolve();
  function load(): (T & Header) | null {
    try {
      const value = JSON.parse(storage.getItem(KEY) || 'null');
      return typeof value?.prompt === 'string' && value.prompt.trim() && value.token &&
        Number.isInteger(value.count) && Number.isFinite(value.savedAt) && Date.now() - value.savedAt < TTL
        ? value : null;
    } catch { return null; }
  }
  function save(task: T, refs: SeedanceReferenceFile[]) {
    const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
    const header = { ...task, token, savedAt: Date.now(), count: refs.length };
    storage.setItem(KEY, JSON.stringify(header));
    const assets = refs.map(({ previewUrl, ...asset }) => asset);
    const result = pending.then(async () => {
      if (load()?.token === token) await media({ token, assets });
    });
    pending = result.catch(() => {});
    return result;
  }
  async function read(header: Header) {
    if (!header.count) return [];
    await pending;
    const bundle = await media().catch(() => undefined);
    if (bundle?.token !== header.token || bundle.assets.length !== header.count) return [];
    return bundle.assets;
  }
  return { load, save, read };
}
