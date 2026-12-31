import {saveSeedanceVideoToLibrary} from './videoLibrary';

type SaveInput = Parameters<typeof saveSeedanceVideoToLibrary>[0];
export type AutoState = 'pending' | 'manual' | 'failed';
type Outcome = {libraryFolder: string; autoSave?: undefined} | {autoSave: 'manual' | 'failed'; libraryFolder?: undefined};

export function autoSaveLabel(state?: AutoState) {
  if (state === 'pending') return '正在自动入库…';
  if (state === 'manual') return '请选择保存文件夹';
  if (state === 'failed') return '自动入库未确认 · 手动核对';
  return '保存到视频素材库';
}

// A refresh during a POST must never initiate another automatic import. Keep a small
// receipt independent of the history list, which can be rewritten by another tab.
export async function autoSaveVideo(input: Omit<SaveInput,'folderName'>, chooseFolder: () => Promise<string>,
  storage: Storage, save = saveSeedanceVideoToLibrary): Promise<Outcome> {
  const key = 'kelongai.videoImport.' + input.taskId;
  const run = async (): Promise<Outcome> => {
    const previous = storage.getItem(key);
    if (previous) {
      const folder = JSON.parse(previous).folder;
      return folder ? {libraryFolder: folder} : {autoSave:'failed'};
    }
    const folderName = await chooseFolder();
    if (!folderName) return {autoSave:'manual'};
    // Browsers without Web Locks may have started another lookup while we waited.
    if (storage.getItem(key)) return {autoSave:'failed'};
    storage.setItem(key, JSON.stringify({at:Date.now()}));
    const result = await save({...input, folderName, autoEnhance480p:true});
    if (!result.item?.folderName || !result.sourceBytes || result.sourceBytes !== result.savedBytes) return {autoSave:'failed'};
    const folder = result.item.folderName;
    storage.setItem(key, JSON.stringify({at:Date.now(), folder}));
    return {libraryFolder:folder};
  };
  try {
    return await (globalThis.navigator?.locks ? navigator.locks.request(key, run) : run());
  } catch { return {autoSave:'failed'}; }
}

export function pruneVideoReceipts(maxAge: number) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('kelongai.videoImport.')) continue;
      const at = JSON.parse(localStorage.getItem(key) || '{}').at;
      if (at < Date.now() - maxAge) localStorage.removeItem(key);
    }
  } catch { /* unavailable browser storage must not prevent loading history */ }
}
