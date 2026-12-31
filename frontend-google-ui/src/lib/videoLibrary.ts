import { invalidateVideoLibraryCache, type VideoLibraryView } from './videoLibraryViewCache';
import type { VideoLibraryCategory } from './videoLibraryCategories';

export interface VideoLibraryItem {
  id: number;
  folderName: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  note: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  variant: 'original' | 'enhanced' | string;
  sourceItemId: number | null;
  shotRole: 0 | 1;
  enhancement: {
    id: number;
    status: string;
    targetResolution: string;
    errorMessage: string;
    outputItemId: number | null;
  } | null;
  createdAt: number;
  updatedAt: number;
  streamUrl: string;
  downloadUrl: string;
  downloadName: string;
  thumbnailUrl: string;
}

export interface VideoLibrarySummaryItem {
  id: number;
  folderName: string;
  createdAt: number;
}

interface VideoLibraryReadState {
  readKeys: string[];
}

export interface VideoLibraryUnreadState {
  total: number;
  unreadIds: Set<number>;
  byFolder: Map<string, number>;
}

export function sortVideoLibraryFoldersByCount(folders: string[], counts: ReadonlyMap<string, number>): string[] {
  return folders
    .map((folder, index) => ({ folder, index }))
    .sort((left, right) =>
      (counts.get(right.folder) || 0) - (counts.get(left.folder) || 0) || left.index - right.index)
    .map(({ folder }) => folder);
}

export const VIDEO_LIBRARY_READ_CHANGE_EVENT = 'kelongai:video-library-read-change';
export const VIDEO_LIBRARY_READ_STATE_KEY = 'kelongai.videoLibraryReadState.v2';
const LEGACY_VIDEO_LIBRARY_READ_STATE_KEY = 'kelongai.videoLibraryReadState.v1';

function videoLibraryReadKey(item: Pick<VideoLibrarySummaryItem, 'id' | 'folderName'>) {
  return `${encodeURIComponent(String(item.folderName || ''))}:${Number(item.id)}`;
}

function loadVideoLibraryReadState(): VideoLibraryReadState | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(VIDEO_LIBRARY_READ_STATE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      readKeys: Array.isArray(parsed.readKeys)
        ? parsed.readKeys.map(String).filter(Boolean)
        : [],
    };
  } catch {
    return null;
  }
}

function saveVideoLibraryReadState(state: VideoLibraryReadState, notify = false) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIDEO_LIBRARY_READ_STATE_KEY, JSON.stringify(state));
    if (notify) window.dispatchEvent(new Event(VIDEO_LIBRARY_READ_CHANGE_EVENT));
  } catch {
    // 浏览器禁用本地存储时，提醒失效不应影响视频素材库本身。
  }
}

function initializeVideoLibraryReadState(items: VideoLibrarySummaryItem[]): VideoLibraryReadState {
  if (typeof window === 'undefined') return { readKeys: [] };
  try {
    const legacy = JSON.parse(window.localStorage.getItem(LEGACY_VIDEO_LIBRARY_READ_STATE_KEY) || 'null');
    if (legacy && typeof legacy === 'object') {
      const baselineId = Number.isFinite(Number(legacy.baselineId)) ? Math.max(0, Number(legacy.baselineId)) : 0;
      const legacyReadIds = new Set(Array.isArray(legacy.readIds) ? legacy.readIds.map(Number) : []);
      const state = {
        readKeys: items
          .filter((item) => item.id <= baselineId || legacyReadIds.has(item.id))
          .map(videoLibraryReadKey),
      };
      saveVideoLibraryReadState(state);
      return state;
    }
  } catch {
    // 旧记录损坏时按新电脑首次进入处理，避免把全部历史素材突然标为新。
  }
  // 新电脑 / 新浏览器第一次进入：当时已有素材作为历史基线，之后新增的才显示“新”。
  const state = { readKeys: items.map(videoLibraryReadKey) };
  saveVideoLibraryReadState(state);
  return state;
}

export function calculateVideoLibraryUnread(items: VideoLibrarySummaryItem[]): VideoLibraryUnreadState {
  const validItems = items.filter((item) => Number.isInteger(item.id) && item.id > 0);
  const state = loadVideoLibraryReadState() || initializeVideoLibraryReadState(validItems);
  const currentKeys = new Set(validItems.map(videoLibraryReadKey));
  const readKeys = new Set(state.readKeys.filter((key) => currentKeys.has(key)));
  if (readKeys.size !== state.readKeys.length) saveVideoLibraryReadState({ readKeys: Array.from(readKeys) });

  const unreadIds = new Set<number>();
  const byFolder = new Map<string, number>();
  validItems.forEach((item) => {
    if (readKeys.has(videoLibraryReadKey(item))) return;
    unreadIds.add(item.id);
    byFolder.set(item.folderName, (byFolder.get(item.folderName) || 0) + 1);
  });
  return { total: unreadIds.size, unreadIds, byFolder };
}

export function markVideoLibraryItemsRead(items: Array<Pick<VideoLibrarySummaryItem, 'id' | 'folderName'>>) {
  const validItems = items.filter((item) => Number.isInteger(Number(item?.id)) && Number(item.id) > 0 && String(item.folderName || ''));
  if (!validItems.length || typeof window === 'undefined') return;
  const state = loadVideoLibraryReadState() || { readKeys: [] };
  const readKeys = new Set(state.readKeys);
  validItems.forEach((item) => readKeys.add(videoLibraryReadKey(item)));
  saveVideoLibraryReadState({ readKeys: Array.from(readKeys) }, true);
}

// 已读标记按“文件夹 + 视频编号”保存在本机；文件夹改名后同步迁移，
// 避免整个文件夹的视频突然全部变成“新”。
export function renameVideoLibraryReadFolder(previousFolderName: string, nextFolderName: string) {
  if (typeof window === 'undefined') return;
  const previous = encodeURIComponent(String(previousFolderName || ''));
  const next = encodeURIComponent(String(nextFolderName || ''));
  if (!previous || !next || previous === next) return;
  const state = loadVideoLibraryReadState();
  if (!state) return;
  const prefix = `${previous}:`;
  let changed = false;
  const readKeys = state.readKeys.map((key) => {
    if (!key.startsWith(prefix)) return key;
    changed = true;
    return `${next}:${key.slice(prefix.length)}`;
  });
  if (changed) saveVideoLibraryReadState({ readKeys }, true);
}

async function readJson(response: Response) {
  return response.json().catch(() => null);
}

function errorMessage(json: any, fallback: string) {
  return typeof json?.error === 'string' ? json.error : fallback;
}

// Apply the timeout through JSON consumption as well as connection setup.
async function fetchVideoLibraryJson(url: string, signal?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 20_000);
  try {
    const response = await fetch(url, { credentials: 'include', signal: controller.signal });
    if (response.status === 401 || response.status === 403) invalidateVideoLibraryCache();
    const json = await response.json();
    if (!response.ok) throw new Error(errorMessage(json, '读取视频库失败'));
    return json;
  } catch (error) {
    if (timedOut) throw new Error('读取视频库超时，请点击刷新重试');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function getVideoLibraryView(filters: { folder?: string; query?: string }, signal?: AbortSignal): Promise<VideoLibraryView> {
  if (!filters.folder && !filters.query?.trim()) {
    const json = await fetchVideoLibraryJson('/api/video-library/folders', signal);
    if (!json?.counts || typeof json.counts !== 'object') {
      throw new Error('请重启后台以启用素材库快速加载，再点击刷新');
    }
    return {
      items: [],
      folders: json.folders || ['通用素材'],
      counts: json.counts,
      recentFolders: Array.isArray(json.recentFolders) ? json.recentFolders : [],
    };
  }
  const result = await getVideoLibrary(filters, signal);
  return { ...result, counts: {} };
}

export async function getVideoLibrary(filters?: { folder?: string; query?: string }, signal?: AbortSignal) {
  const params = new URLSearchParams();
  if (filters?.folder) params.set('folder', filters.folder);
  if (filters?.query) params.set('q', filters.query);
  const query = params.toString();
  const json = await fetchVideoLibraryJson(`/api/video-library/videos${query ? `?${query}` : ''}`, signal);
  return {
    items: Array.isArray(json?.items) ? json.items as VideoLibraryItem[] : [],
    folders: Array.isArray(json?.folders) ? json.folders as string[] : ['通用素材'],
  };
}

type UploadCallback = (loaded: number, stage: string) => void;
let directUnavailableUntil = 0;

function sendVideo(url: string, body: File | FormData | null, headers: Record<string, string>, track: (ratio: number) => void) {
  return new Promise<{ status: number; data: any }>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = body ? 30 * 60_000 : 210_000;
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    let idle: ReturnType<typeof setTimeout>;
    function watchUpload() {
      clearTimeout(idle);
      idle = setTimeout(() => xhr.abort(), 90_000);
    }
    if (body) watchUpload();
    xhr.upload.onprogress = e => {
      watchUpload();
      if (e.lengthComputable && e.total) track(e.loaded / e.total);
    };
    xhr.upload.onload = () => clearTimeout(idle);
    xhr.onloadend = () => {
      clearTimeout(idle);
      let data;
      try { data = JSON.parse(xhr.responseText); } catch { /* OSS returns an empty body */ }
      resolve({ status: xhr.status, data });
    };
    xhr.send(body);
  });
}

export async function uploadVideoLibraryVideo(file: File, folderName: string, update: UploadCallback = () => {}) {
  const headers = { 'X-Library-Background': '1' };
  const type = file.type || 'application/octet-stream';
  const params = new URLSearchParams({ folderName, fileName: file.name });
  let ticket = '';
  if (file.size >= 4 * 1024 ** 2 && file.size <= 1024 ** 3 && Date.now() >= directUnavailableUntil) {
    update(0, '准备直传');
    const query = new URLSearchParams({ fileName: file.name, type, size: String(file.size) });
    const info = await fetch('/api/video-library/upload-ticket?' + query, {
      method: 'POST', headers, signal: AbortSignal.timeout(5000),
    }).then(readJson).catch(() => null);
    if (info?.ticket) {
      const form = new FormData();
      for (const [k, v] of Object.entries(info.ticket.fields)) form.append(k, String(v));
      form.append('file', file, 'video');
      let sent = false;
      const result = await sendVideo(info.ticket.url, form, {}, ratio => {
        sent = ratio === 1;
        update(file.size * ratio, 'OSS 直传');
      });
      // A CORS failure can conceal a successful POST. Verify before retransmission.
      if ((result.status >= 200 && result.status < 300) || (!result.status && sent)) ticket = info.ticket.id;
    }
    if (!ticket) directUnavailableUntil = Date.now() + 300_000;
  }
  for (let attempt = 0; ; attempt++) {
    const stage = attempt ? '第 ' + attempt + ' 次重试' : '上传中';
    update(ticket ? file.size : 0, ticket ? '校验入库' : stage);
    const result = await sendVideo('/api/video-library/videos?' + params, ticket ? null : file,
      { ...headers, 'Content-Type': type, ...(ticket ? { 'X-Library-Ticket': ticket } : {}) },
      ratio => update(file.size * ratio, ratio === 1 ? '校验入库' : stage));
    const json = result.data;
    if (result.status >= 200 && result.status < 300 && json?.item?.id) {
      invalidateVideoLibraryCache();
      return { item: json.item as VideoLibraryItem, duplicate: Boolean(json.duplicate) };
    }
    if (ticket && json?.retryViaServer) {
      ticket = '';
      directUnavailableUntil = Date.now() + 300_000;
      attempt--;
      continue;
    }
    if (attempt >= 2 || ![0, 408, 429, 500, 502, 503, 504].includes(result.status)) {
      throw new Error(errorMessage(json, result.status ? '上传失败 HTTP ' + result.status : '网络中断，请重试'));
    }
    update(0, '等待重试');
    await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1500 + Math.random() * 500));
  }
}


export async function createVideoLibraryFolder(folderName: string) {
  const response = await fetch('/api/video-library/folders', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderName }),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '新建文件夹失败'));
  invalidateVideoLibraryCache();
  return String(json?.folder || folderName);
}

export async function deleteVideoLibraryFolder(folderName: string) {
  const response = await fetch(`/api/video-library/folders/${encodeURIComponent(folderName)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '删除文件夹失败'));
  invalidateVideoLibraryCache();
}

export async function renameVideoLibraryFolder(folderName: string, newFolderName: string) {
  const response = await fetch(`/api/video-library/folders/${encodeURIComponent(folderName)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newFolderName }),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '重命名文件夹失败'));
  invalidateVideoLibraryCache();
  return String(json?.folder || newFolderName);
}

export async function getVideoLibraryFolders() {
  const response = await fetch('/api/video-library/folders', { credentials: 'include' });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '读取视频素材库文件夹失败'));
  if (!Array.isArray(json?.folders) || !json.folders.every((name: unknown) => typeof name === 'string' && name.trim())) {
    throw new Error('文件夹列表返回异常，请重新读取。');
  }
  return json.folders as string[];
}

export async function getVideoLibrarySummary(signal?: AbortSignal) {
  const json = await fetchVideoLibraryJson('/api/video-library/summary', signal);
  return Array.isArray(json?.items) ? json.items as VideoLibrarySummaryItem[] : [];
}

export async function saveSeedanceVideoToLibrary(input: {
  taskId: string;
  model?: string;
  folderName: string;
  createdAt?: number;
  paintingDirectionNumber?: number;
  paintingVariationRound?: number;
  autoEnhance480p?: boolean;
}) {
  const response = await fetch('/api/video-library/import-seedance', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readSavedVideoLibraryResult(response);
}

export async function savePersonReplacementVideoToLibrary(input: { taskId: string; folderName: string; deviceId: string }) {
  if (!input.deviceId) throw new Error('无法识别当前设备，请允许浏览器保存本地数据后重试');
  const response = await fetch(`/api/person-replacement/tasks/${encodeURIComponent(input.taskId)}/save`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': input.deviceId },
    body: JSON.stringify({ folderName: input.folderName }),
  });
  return readSavedVideoLibraryResult(response);
}

async function readSavedVideoLibraryResult(response: Response) {
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '保存到视频素材库失败'));
  invalidateVideoLibraryCache();
  return {
    item: json?.item as VideoLibraryItem,
    duplicate: Boolean(json?.duplicate),
    sourceBytes: Number(json?.sourceBytes || 0),
    savedBytes: Number(json?.savedBytes || 0),
    message: typeof json?.message === 'string' ? json.message : '已保存到视频素材库',
    enhancement: json?.enhancement || null,
  };
}

export async function retryVideoEnhancement(id: number) {
  const response = await fetch(`/api/video-library/enhancements/${id}/retry`, {
    method: 'POST', credentials: 'include',
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '重新启动画质增强失败'));
  invalidateVideoLibraryCache();
  return json?.task;
}

export async function startVideoEnhancement(id: number) {
  const response = await fetch(`/api/video-library/videos/${id}/enhance`, {
    method: 'POST', credentials: 'include',
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '启动画质增强失败'));
  invalidateVideoLibraryCache();
  return json?.item as VideoLibraryItem;
}

export async function updateVideoLibraryItem(id: number, input: { note?: string; originalName?: string; folderName?: string; shotRole?: 0 | 1 }) {
  const response = await fetch(`/api/video-library/videos/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '更新视频信息失败'));
  invalidateVideoLibraryCache();
  return json?.item as VideoLibraryItem;
}

export async function setVideoLibraryShotRole(ids: number[], folderName: string, shotRole: 0 | 1) {
  const targets = [...new Set(ids.map(Number))];
  if (!targets.length || targets.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new Error('请先选择视频素材');
  const response = await fetch('/api/video-library/videos/shot-role', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: targets, folderName, shotRole }),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '移动镜头素材失败'));
  invalidateVideoLibraryCache();
  return Array.isArray(json?.items) ? json.items as VideoLibraryItem[] : [];
}

export async function deleteVideoLibraryVideo(id: number) {
  const response = await fetch(`/api/video-library/videos/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '删除视频失败'));
  invalidateVideoLibraryCache();
}

export async function getVideoLibraryCategories(signal?: AbortSignal): Promise<VideoLibraryCategory[]> {
  const response = await fetch('/api/video-library/categories', {
    credentials: 'include',
    signal,
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '读取款式类别失败'));
  return Array.isArray(json?.categories) ? json.categories as VideoLibraryCategory[] : [];
}

export async function createVideoLibraryCategory(name: string, keywords?: string | string[]): Promise<VideoLibraryCategory> {
  const response = await fetch('/api/video-library/categories', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, keywords }),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '新增款式类别失败'));
  return json?.category as VideoLibraryCategory;
}

export async function renameVideoLibraryCategory(id: string, name: string, keywords?: string | string[]): Promise<VideoLibraryCategory> {
  const response = await fetch(`/api/video-library/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, ...(keywords !== undefined ? { keywords } : {}) }),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '重命名款式类别失败'));
  return json?.category as VideoLibraryCategory;
}

export async function deleteVideoLibraryCategory(id: string): Promise<void> {
  const response = await fetch(`/api/video-library/categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(json, '删除款式类别失败'));
}

// Snapshot explicit IDs only; a failed item must not stop the remaining selection.
export async function deleteVideoLibrarySelection(ids: number[], onProgress?: (completed: number, total: number) => void) {
  const targets = [...new Set(ids)];
  if (targets.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new Error('素材编号无效，请刷新后重新选择');
  const deletedIds: number[] = [];
  const failures: { id: number; message: string }[] = [];
  for (const id of targets) {
    try {
      await deleteVideoLibraryVideo(id);
      deletedIds.push(id);
    } catch (error) {
      failures.push({ id, message: error instanceof Error ? error.message : '删除失败' });
    }
    onProgress?.(deletedIds.length + failures.length, targets.length);
  }
  return { deletedIds, failures };
}

export function formatVideoLibrarySize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function formatVideoLibraryTime(timestamp: number) {
  if (!timestamp) return '';
  return new Date(timestamp * 1000).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
