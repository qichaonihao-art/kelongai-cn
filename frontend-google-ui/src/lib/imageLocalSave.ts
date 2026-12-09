const DB_NAME = 'kelong-image-save-dir';
const DB_VERSION = 1;
const STORE_NAME = 'handles';
const HANDLE_KEY = 'default-image-dir';

interface DirectoryHandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function supportsLocalDirectorySave(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

function openDirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
}

export async function loadSavedImageDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!supportsLocalDirectorySave()) return null;
  try {
    const db = await openDirDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) || null);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function saveImageDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearSavedImageDirectory(): Promise<void> {
  try {
    const db = await openDirDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function pickImageSaveDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!supportsLocalDirectorySave()) return null;
  const picker = (window as unknown as { showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
  const handle = await picker({ mode: 'readwrite', id: 'kelong-image-downloads' });
  await saveImageDirectoryHandle(handle);
  return handle;
}

export function formatResolutionFolderName(resolution?: string): string {
  const clean = String(resolution || '').trim().toUpperCase().replace(/[^0-9A-Z_-]/g, '');
  return clean || '其他';
}

export async function ensureDirectoryWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const dir = handle as DirectoryHandleWithPermission;
  if (typeof dir.queryPermission === 'function') {
    const state = await dir.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (typeof dir.requestPermission === 'function') {
    const state = await dir.requestPermission({ mode: 'readwrite' });
    return state === 'granted';
  }
  return true;
}

export async function saveImageToResolutionFolder(
  rootHandle: FileSystemDirectoryHandle,
  resolution: string | undefined,
  fileName: string,
  contents: Blob | ReadableStream<Uint8Array>
): Promise<{ folderPath: string; fileName: string }> {
  const granted = await ensureDirectoryWritePermission(rootHandle);
  if (!granted) {
    throw new Error('未获得本地文件夹写入权限，请重新授权');
  }
  const subFolderName = formatResolutionFolderName(resolution);
  const subDir = await rootHandle.getDirectoryHandle(subFolderName, { create: true });
  const fileHandle = await subDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  if (contents instanceof Blob) {
    await writable.write(contents);
    await writable.close();
  } else {
    await contents.pipeTo(writable);
  }
  return {
    folderPath: `${rootHandle.name}/${subFolderName}`,
    fileName,
  };
}
