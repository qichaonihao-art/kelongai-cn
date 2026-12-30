import { flushSync } from 'react-dom';
import { openCopyQueue, QueueConflict } from '../lib/copyQueueStore';
import { loadSession, saveSession, pollCopyJob as waitForJob, UnconfirmedJob } from '../lib/taskRecovery';
import { createCopyId, runCopyBatch, serializeRenderAttempt } from '../lib/copyBatch';
import LearningReferenceReceipt, { type LearningReceipt } from '../components/LearningReferenceReceipt';
import { usageSession } from '../lib/usageTelemetry';
import { useLayoutEffect, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  History,
  ImagePlus,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  WandSparkles,
  X,
} from 'lucide-react';
import HomeBackButton from '@/src/components/HomeBackButton';
import { type ModuleId } from '@/src/components/ModuleQuickNav';
import ModuleTopBar from '@/src/components/ModuleTopBar';
import CreativeSubNav from '@/src/components/CreativeSubNav';
import BatchSoundFilter from '../components/BatchSoundFilter';
import { resolveCpExtract, type DouyinDownloadCandidate, type DouyinResolveResult } from '@/src/lib/douyin';
import {
  blobToFile,
  deleteUploadHistory,
  getUploadHistoryItem,
  loadUploadHistorySummaries,
  saveUploadHistory,
  type UploadHistoryScope,
} from '@/src/lib/uploadHistory';
import { cn } from '@/src/lib/utils';
import './copy-transfer.css';

interface Props {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToVideo: () => void;
  onSwitchToClip: () => void;
  onSwitchToCopy: () => void;
  onSwitchToVoiceTransfer: () => void;
}

type ProductField = 'name' | 'usage' | 'material' | 'structure' | 'scenes';
type Product = Record<ProductField, string>;
type Profile = { source: Product; target: Product; instructions: string };
interface Sentence {
  original: string;
  revised: string;
  speakerId: string;
  start: number;
  end: number;
  changes: { from: string; to: string }[];
  needsReview: boolean;
}
interface Row {
  jobId?: string;
  uncertain?: boolean;
  expiresAt?: number;
  requiresImage?: boolean;
  learningUsage?: LearningReceipt;
  key: string;
  file?: File;
  fileName: string;
  sourceType?: 'local' | 'online';
  stage: '待处理' | '上传中' | '分析中' | '待确认' | '待生成' | '生成中' | '已完成' | '失败';
  sourceId?: string;
  sourceUrl?: string;
  planId?: string;
  draftHash?: string;
  inspected?: boolean;
  confirmation?: { mode: 'quick_confirm' | 'inspected_confirm'; snapshot: string };
  sentences?: Sentence[];
  speakers?: { speakerId: string | number; label: string; vocalUrl: string; durationSeconds: number }[];
  revisions?: string[];
  needsReview?: boolean;
  approved?: boolean;
  humanConfirmed?: boolean;
  result?: { reusedCount?: number; outputId: string; audioUrl: string; fileName: string };
  error?: string;
  detail?: string;
  progress?: number;
  startedAt?: number;
  analyzeElapsedMs?: number;
  renderElapsedMs?: number;
  totalElapsedMs?: number;
  imageMode?: 'batch' | 'same' | 'custom';
  images?: PaintingImages;
  reviewImages?: PaintingImages;
}

type PaintingImages = { source: File | null; target: File | null };
interface SavedTemplate {
  id: string;
  label: string;
  profile: Profile;
  paintingChanged: boolean;
  sourceImageUrl?: string;
  sourceImageName?: string;
  targetImageUrl?: string;
  targetImageName?: string;
  hasImages: boolean;
  updatedAt?: string;
}
type SourceInputMode = 'upload' | 'link';
type OnlineLoadStage = 'parsing' | 'downloading' | 'checking' | 'loading';
interface OnlineLoadProgress {
  stage: OnlineLoadStage;
  percent: number;
  message: string;
}

const MAX_IMAGE_PICK_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_PAYLOAD_BYTES = 1.8 * 1024 * 1024;

async function fetchTemplateImageAsFile(url: string, fileName: string, fallbackName: string): Promise<File | null> {
  if (!url) return null;
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) return null;
  const blob = await response.blob();
  if (!blob.size) return null;
  return new File([blob], fileName || fallbackName, { type: blob.type || 'image/jpeg', lastModified: Date.now() });
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatElapsedDuration(ms?: number): string {
  if (!Number.isFinite(ms) || !ms || ms < 0) return '';
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)} 秒`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  return secs > 0 ? `${mins} 分 ${secs} 秒` : `${mins} 分钟`;
}

function assessSentenceLengthRisk(
  sentence: Sentence,
  currentText: string
): { level: 'ok' | 'tight' | 'over'; label: string; hint: string } {
  const revised = String(currentText || '').trim();
  if (!revised || revised === sentence.original) {
    return { level: 'ok', label: '', hint: '' };
  }
  const countSpoken = (s: string) =>
    s.replace(/[\s，,。！？!?；;：:、“”"'‘’（）()【】[\]《》<>—\-…·]/g, '').length;
  const origChars = countSpoken(sentence.original);
  const revChars = countSpoken(revised);
  const slot = Math.max(0, Number(sentence.end) - Number(sentence.start));
  const diff = revChars - origChars;

  if (revised.length > 300 || revised.length > sentence.original.length * 1.35 + 5) {
    return {
      level: 'over',
      label: `超出字数上限${diff > 0 ? `（+${diff} 字）` : ''}`,
      hint: `当前 ${revChars} 字（原句 ${origChars} 字），会触发配音拦截，请精简后再生成`,
    };
  }

  const pauseCount = (revised.match(/[，,、；;：:。！？!?]/g) || []).length;
  const estimatedSec = revChars / 4.3 + pauseCount * 0.12;
  const estimatedTempo = slot >= 0.4 ? estimatedSec / slot : 0;
  const charsPerSec = slot >= 0.4 ? revChars / slot : 0;

  if (
    (slot >= 0.4 && estimatedTempo > 1.18 && (diff >= 0 || charsPerSec > 4.4)) ||
    (origChars > 0 && revChars > origChars * 1.22)
  ) {
    const safeBudget = slot >= 0.4 ? Math.min(origChars + 1, Math.floor(slot * 4.2)) : origChars;
    const suggestCut = Math.max(1, revChars - Math.max(1, safeBudget));
    return {
      level: 'tight',
      label: `配音偏紧（建议减约 ${suggestCut} 字）`,
      hint: `原句 ${slot.toFixed(1)} 秒 / ${origChars} 字，当前 ${revChars} 字，合成后容易超时长报错`,
    };
  }

  return { level: 'ok', label: '', hint: '' };
}

function collectOnlineVideoCandidates(result: DouyinResolveResult) {
  const seen = new Set<string>();
  const candidates: DouyinDownloadCandidate[] = [];
  const add = (value: string | DouyinDownloadCandidate | undefined, source = 'copy-transfer') => {
    const url = typeof value === 'string' ? value : value?.url;
    if (!url || seen.has(url)) return;
    seen.add(url);
    candidates.push(typeof value === 'string' ? { url, source } : value);
  };
  add(result.downloadUrl, 'downloadUrl');
  for (const candidate of result.downloadUrlCandidates || []) add(candidate);
  for (const candidate of result.videoUrlCandidates || []) add(candidate);
  add(result.previewUrl, 'previewUrl');
  for (const url of result.videoUrls || []) add(url, 'videoUrls');
  return candidates;
}

function isSupportedImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|bmp|gif|avif)$/i.test(file.name);
}

function splitOnlineLinkLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function decodeImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片压缩失败，请重新选择'))),
      'image/jpeg',
      quality
    );
  });
}

async function compressPaintingFileIfNeeded(file: File): Promise<{ file: File; compressedNote?: string }> {
  if (!isSupportedImageFile(file)) {
    throw new Error('请选择 JPG、PNG、WebP 等常见格式的图片');
  }
  const needsCompress = file.size > MAX_IMAGE_PICK_BYTES || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
  if (!needsCompress) return { file };

  const image = await decodeImage(file);
  const attempts: [number, number][] = [
    [2400, 0.88],
    [1920, 0.82],
    [1440, 0.76],
    [1200, 0.7],
  ];
  let bestBlob: Blob | null = null;
  for (const [maxEdge, quality] of attempts) {
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('图片压缩失败，请重新选择');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, quality);
    bestBlob = blob;
    if (blob.size <= MAX_IMAGE_PICK_BYTES) break;
  }
  if (!bestBlob || bestBlob.size > MAX_IMAGE_PICK_BYTES) {
    throw new Error('图片过大，自动压缩后仍超过 10 MB，请换一张分辨率更低的图片');
  }
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'painting';
  const compressedFile = new File([bestBlob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  return {
    file: compressedFile,
    compressedNote: `已自动压缩 ${formatFileSize(file.size)} → ${formatFileSize(compressedFile.size)}`,
  };
}

async function imageDataUrl(file: File): Promise<string> {
  if (!isSupportedImageFile(file)) {
    throw new Error('画心图片请使用 JPG、PNG 或 WebP 格式');
  }
  const image = await decodeImage(file);
  const attempts: [number, number][] = [
    [1200, 0.82],
    [1024, 0.72],
    [800, 0.62],
    [640, 0.55],
  ];
  for (const [maxEdge, quality] of attempts) {
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('图片处理失败，请重新选择');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64Length = dataUrl.length - dataUrl.indexOf(',') - 1;
    const approxBytes = Math.ceil((base64Length * 3) / 4);
    if (approxBytes <= MAX_IMAGE_PAYLOAD_BYTES) return dataUrl;
  }
  throw new Error('画心图片压缩后仍过大，请换一张图片重试');
}

function PaintingPicker({
  label,
  file,
  onChange,
  disabled,
  readOnly = false,
  historyScope,
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled: boolean;
  readOnly?: boolean;
  historyScope?: UploadHistoryScope;
}) {
  const [preview, setPreview] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [note, setNote] = useState('');
  const [pickError, setPickError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<Array<{ id: number; name: string; previewUrl: string }>>([]);
  const [historyTick, setHistoryTick] = useState(0);

  useEffect(() => {
    if (!file) {
      setPreview('');
      setNote('');
      setPickError('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!historyScope || readOnly) return;
    let cancelled = false;
    let createdUrls: string[] = [];
    void (async () => {
      try {
        const summaries = await loadUploadHistorySummaries('image', historyScope);
        if (cancelled) return;
        const mapped = summaries
          .filter((item) => item.previewBlob)
          .slice(0, 24)
          .map((item) => ({
            id: item.id,
            name: item.name,
            previewUrl: URL.createObjectURL(item.previewBlob as Blob),
          }));
        createdUrls = mapped.map((item) => item.previewUrl);
        setHistoryItems(mapped);
      } catch {
        if (!cancelled) setHistoryItems([]);
      }
    })();
    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [historyScope, readOnly, historyTick]);

  async function recordToHistory(targetFile: File) {
    if (!historyScope || readOnly) return;
    try {
      await saveUploadHistory(targetFile, 'image', historyScope);
      setHistoryTick((n) => n + 1);
    } catch {}
  }

  async function handleFileSelect(selected: File | null) {
    setPickError('');
    setNote('');
    if (!selected) {
      onChange(null);
      return;
    }
    if (selected.size > MAX_IMAGE_PICK_BYTES || !['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setCompressing(true);
      try {
        const result = await compressPaintingFileIfNeeded(selected);
        setNote(result.compressedNote || '');
        onChange(result.file);
        void recordToHistory(result.file);
      } catch (err) {
        setPickError(err instanceof Error ? err.message : '图片压缩失败，请重试');
      } finally {
        setCompressing(false);
      }
      return;
    }
    onChange(selected);
    void recordToHistory(selected);
  }

  async function handlePickHistory(id: number) {
    if (disabled || compressing) return;
    setPickError('');
    setNote('');
    try {
      const item = await getUploadHistoryItem(id);
      if (!item) return;
      const restored = blobToFile(item);
      onChange(restored);
      setHistoryOpen(false);
      void recordToHistory(restored);
    } catch {
      setPickError('读取历史图片失败，请重新选择');
    }
  }

  async function handleDeleteHistory(id: number) {
    try {
      await deleteUploadHistory(id);
      setHistoryTick((n) => n + 1);
    } catch {}
  }

  return (
    <div className="min-w-0 rounded-xl border border-slate-200/90 bg-white p-3 transition-colors hover:border-slate-300">
      <div className="flex min-w-0 items-center gap-3">
        {preview ? (
          <img src={preview} alt={`${label}预览`} className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-slate-900/5" />
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
            {compressing ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <ImagePlus className="size-4" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-900">{label}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {compressing ? '图片超过 10MB，正在自动压缩…' : file ? `${file.name} (${formatFileSize(file.size)})` : '未选择'}
          </p>
          {note && <p className="mt-0.5 text-[11px] font-medium text-emerald-700">{note}</p>}
          {pickError && <p className="mt-0.5 text-[11px] font-medium text-rose-600">{pickError}</p>}
        </div>
        {!readOnly && file && (
          <button
            type="button"
            disabled={disabled || compressing}
            onClick={() => void handleFileSelect(null)}
            className="cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40"
          >
            移除
          </button>
        )}
        {!readOnly && historyScope && (
          <button
            type="button"
            disabled={disabled || compressing}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-40',
              historyOpen
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700'
            )}
          >
            <History className="size-3.5" />
            <span>历史</span>
            {historyItems.length > 0 && (
              <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-500 tabular-nums">
                {historyItems.length}
              </span>
            )}
          </button>
        )}
        {!readOnly && (
          <label className="shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700">
            {file ? '更换' : '选择'}
            <input
              hidden
              type="file"
              accept="image/*,.jpg,.jpeg,.png,.webp"
              disabled={disabled || compressing}
              onChange={(event) => {
                void handleFileSelect(event.target.files?.[0] || null);
                event.target.value = '';
              }}
            />
          </label>
        )}
      </div>

      {!readOnly && historyScope && historyOpen && (
        <div className="mt-3 border-t border-slate-100 pt-2.5">
          {historyItems.length === 0 ? (
            <p className="py-2 text-center text-xs text-slate-400">暂无历史图片，上传后将自动记录</p>
          ) : (
            <div className="grid max-h-36 grid-cols-5 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-6">
              {historyItems.map((item) => (
                <div key={item.id} className="group relative aspect-square">
                  <button
                    type="button"
                    disabled={disabled || compressing}
                    onClick={() => void handlePickHistory(item.id)}
                    title={item.name}
                    className="h-full w-full cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-50 transition-all hover:border-indigo-400 hover:ring-2 hover:ring-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                  >
                    <img src={item.previewUrl} alt={item.name} className="h-full w-full object-cover" />
                  </button>
                  <button
                    type="button"
                    aria-label={`删除历史图片 ${item.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleDeleteHistory(item.id);
                    }}
                    className="absolute -right-1 -top-1 hidden size-4 cursor-pointer items-center justify-center rounded-full bg-slate-800/85 text-white shadow-xs transition-colors hover:bg-rose-600 group-hover:flex"
                  >
                    <X className="size-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const fields: { key: ProductField; label: string; sourceHint: string; targetHint: string }[] = [
  { key: 'name', label: '产品名称 / 形态 *', sourceHint: '曾国藩无纺布挂画', targetHint: '曾国藩铝合金边框摆台' },
  { key: 'usage', label: '使用 / 安装方式 *', sourceHint: '挂在墙上', targetHint: '摆放在桌面上' },
  { key: 'material', label: '材质', sourceHint: '无纺布画面', targetHint: '木板画芯' },
  { key: 'structure', label: '结构 / 配件', sourceHint: '无边框、挂绳', targetHint: '铝合金边框、一体支撑' },
  { key: 'scenes', label: '适用场景', sourceHint: '卧室床头墙、客厅墙面', targetHint: '床头柜、书桌、玄关柜' },
];
const emptyProduct = (): Product => ({ name: '', usage: '', material: '', structure: '', scenes: '' });
const emptyProfile = (): Profile => ({ source: emptyProduct(), target: emptyProduct(), instructions: '' });

function normalizeProfile(saved: any): Profile {
  const empty = emptyProfile();
  if (!saved || typeof saved !== 'object') return empty;
  // Keep an earlier browser-saved conversion usable after the paired-field upgrade.
  const source = saved.source || { name: saved.sourceProduct };
  const target = saved.target || saved;
  return {
    source: Object.fromEntries(fields.map(({ key }) => [key, String(source?.[key] || '')])) as Product,
    target: Object.fromEntries(fields.map(({ key }) => [key, String(target?.[key] || '')])) as Product,
    instructions: String(saved.instructions || ''),
  };
}

async function parseResponse(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（HTTP ${response.status}）`);
  return data;
}

const QUEUE_KEY = 'copy-transfer-queue-v1';
const DAY = 86_400_000;
type QueueDraft = {
  rows: Row[]; profile: Profile; activeTemplateId: string; paintingChanged: boolean;
  batchImages: PaintingImages; requireConfirm: boolean; outputVolume: number;
};
type QueueStore = Awaited<ReturnType<typeof openCopyQueue<QueueDraft>>>;

function restoreQueue(rows: Row[] | null): Row[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => row?.key && (row.expiresAt ?? 0) > Date.now()).map(row => {
    if (row.requiresImage && !row.planId) row = { ...row, imageMode:'custom', requiresImage:false };
    if (row.sourceId && row.stage === '上传中' && !row.jobId)
      return { ...row, stage:'待处理', progress:0, detail:'已恢复上传素材' };
    if (row.file && !row.sourceId && !row.jobId && ['待处理','上传中'].includes(row.stage))
      return { ...row, stage:'待处理', progress:0, detail:'本地素材已恢复' };
    if (!row.sourceId && !row.planId && !row.jobId) return { ...row, stage:'失败', error:'本地文件尚未上传完成，请重新选择文件。' };
    if (row.jobId) return { ...row, stage:row.planId ? '生成中' : '分析中', detail:'正在核对原任务' };
    if (['上传中','分析中','生成中'].includes(row.stage)) return { ...row, stage:'失败', error:'提交被中断，请核对后继续。', uncertain:true };
    return row;
  });
}

async function submitJob(kind: 'analyze' | 'render', workflow: string, body: string, id: string, retry = false) {
  let response;
  try {
    response = await fetch('/api/copy-transfer/'+kind, {
      method:'POST', credentials:'include', headers:{'Content-Type':'application/json','X-Usage-Workflow':workflow, ...(retry ? {'X-Usage-Retry':'manual'} : {})}, body,
    });
  } catch { return id; }
  if (response.status >= 500) return id;
  if (!response.ok) await parseResponse(response);
  return (await response.json().catch(()=>null))?.jobId || id;
}

function uploadFile(file: File, onProgress: (percent: number) => void, workflow?: string): Promise<{ sourceId: string; url?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', '/api/copy-transfer/source');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Usage-Session', usageSession());
    if (workflow) xhr.setRequestHeader('X-Usage-Workflow', workflow);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => reject(new Error('上传连接中断，请重试'));
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status < 200 || xhr.status >= 300) throw new Error(data.error || `上传失败（HTTP ${xhr.status}）`);
        resolve(data);
      } catch (error) { reject(error); }
    };
    xhr.send(file);
  });
}

export default function CopyTransferPage(props: Props) {
  const [store, setStore] = useState<QueueStore | null>();
  useEffect(() => {
    let disposed = false;
    let opened: QueueStore | undefined;
    openCopyQueue<QueueDraft>().then(value => {
      if (disposed) return value.close();
      opened = value;
      setStore(value);
    }).catch(() => { if (!disposed) setStore(null); });
    return () => { disposed = true; opened?.close(); };
  }, []);
  if (store === undefined) return <div className="p-8 text-sm text-slate-500">正在恢复文案转移队列…</div>;
  return <CopyTransferWorkspace {...props} store={store} />;
}

function CopyTransferWorkspace({ store, onBack, onNavigate, onSwitchToVideo, onSwitchToClip, onSwitchToCopy, onSwitchToVoiceTransfer }: Props & { store: QueueStore | null }) {
  const [rows, setRows] = useState<Row[]>(() => restoreQueue(store?.initial?.rows ?? loadSession<Row[]>(QUEUE_KEY)));
  const initialRows = useRef(rows);
  const draft = initialRows.current.length ? store?.initial : null;
  const saved = useRef(Promise.resolve(true));
  const untouched = useRef(true);
  const hadQueue = useRef(Boolean(store?.initial));

  const [saving, setSaving] = useState(false);
  const [restored, setRestored] = useState(rows.length > 0);
  const [conflict, setConflict] = useState(false);
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string>(draft?.activeTemplateId || '');
  const [templateMenuOpen, setTemplateMenuOpen] = useState<boolean>(false);
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [profile, setProfile] = useState<Profile>(() => {
    if (draft) return draft.profile;
    try { return normalizeProfile(JSON.parse(localStorage.getItem('copy-transfer-profile') || '{}')); }
    catch { return emptyProfile(); }
  });
  const [sourceMode, setSourceMode] = useState<SourceInputMode>('upload');
  const [linkInput, setLinkInput] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineProgress, setOnlineProgress] = useState<OnlineLoadProgress | null>(null);
  const [onlineElapsedSeconds, setOnlineElapsedSeconds] = useState(0);

  const [storageFailed, setStorageFailed] = useState(false);
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);
  const [onlyChangedByRow, setOnlyChangedByRow] = useState<Record<string, boolean>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isRenderBatchRunning, setIsRenderBatchRunning] = useState(false);
  const [isBundling, setIsBundling] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [stoppingBatch, setStoppingBatch] = useState(false);
  const stopRequestedRef = useRef(false);
  const renderingRowKeysRef = useRef<Set<string>>(new Set());
  const [batchStartedAt, setBatchStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState(rows.length ? '已恢复上次队列。正在执行的任务将继续查询，未提交的步骤请核对后手动继续。' : '');
  const [archive, setArchive] = useState<{ archiveUrl: string; fileName: string } | null>(null);
  const [paintingChanged, setPaintingChanged] = useState<boolean>(draft?.paintingChanged ?? false);
  const [batchImages, setBatchImages] = useState<PaintingImages>(draft?.batchImages ?? { source: null, target: null });
  const [requireConfirm, setRequireConfirm] = useState<boolean>(() => {
    try {
      if (draft) return draft.requireConfirm;
      const saved = localStorage.getItem('copy-transfer-require-confirm');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [outputVolume, setOutputVolume] = useState<number>(() => {
    try {
      if (draft) return draft.outputVolume;
      const raw = Number(localStorage.getItem('copy-transfer-output-volume'));
      if (Number.isFinite(raw) && raw >= 50 && raw <= 250) return Math.round(raw);
    } catch {}
    return 100;
  });
  const outputVolumeRef = useRef<number>(outputVolume);
  const [volumeMenuOpen, setVolumeMenuOpen] = useState<boolean>(false);
  const volumeMenuRef = useRef<HTMLDivElement>(null);

  function updateOutputVolume(nextValue: number) {
    const clamped = Math.round(Math.min(250, Math.max(50, nextValue)));
    outputVolumeRef.current = clamped;
    setOutputVolume(clamped);
    try {
      localStorage.setItem('copy-transfer-output-volume', String(clamped));
    } catch {}
  }

  useEffect(() => {
    outputVolumeRef.current = outputVolume;
  }, [outputVolume]);

  useEffect(() => {
    if (!volumeMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (volumeMenuRef.current && !volumeMenuRef.current.contains(event.target as Node)) {
        setVolumeMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setVolumeMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [volumeMenuOpen]);
  const patch = (key: string, update: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...update } : row));

  useLayoutEffect(() => {
    if (!rows.length && !hadQueue.current) return;
    if (untouched.current && draft && rows === initialRows.current && rows.length === draft.rows.length &&
        profile === draft.profile && activeTemplateId === draft.activeTemplateId &&
        batchImages === draft.batchImages && paintingChanged === draft.paintingChanged &&
        outputVolume === draft.outputVolume && requireConfirm === draft.requireConfirm) return;
    untouched.current = false;
    hadQueue.current = rows.length > 0;
    if (!store) {
      const snapshot = rows.map(({ file, images, reviewImages, ...row }) => ({
        ...row, requiresImage: Boolean(images?.target || row.imageMode === 'custom' ||
          (paintingChanged && row.imageMode !== 'same')),
      }));
      saveSession(QUEUE_KEY, snapshot.length ? snapshot : null, DAY);
      setStorageFailed(Boolean(rows.length));
      return;
    }
    if (!rows.length) setRestored(false);
    setSaving(true);

    const write = store.save(rows.length ? {
      rows, profile, activeTemplateId, paintingChanged, batchImages, requireConfirm, outputVolume,
    } : null).then(() => {
      try { sessionStorage.removeItem(QUEUE_KEY); } catch {}
      return true;
    }, error => {
      if (error instanceof QueueConflict) setConflict(true);
      return false;
    });
    saved.current = write;
    void write.then(ok => {
      if (saved.current !== write) return;
      setStorageFailed(!ok);
      setSaving(false);

    });
  }, [rows, profile, activeTemplateId, paintingChanged, batchImages, requireConfirm, outputVolume, store]);

  useEffect(() => {
    if (!saving && !storageFailed && !onlineLoading) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saving, storageFailed, onlineLoading]);

  // Commit the operation ID before a paid request can leave the browser.
  async function recordAttempt(key: string, update: Partial<Row>) {
    flushSync(() => patch(key, update));
    if (!await saved.current) {
      stopRequestedRef.current = true;
      throw new Error('队列未保存，已暂停提交。请检查浏览器存储空间或其他标签页。');
    }
  }

  function jobFailed(row: Row, error: unknown) {
    const uncertain = error instanceof UnconfirmedJob;
    patch(row.key, {stage:'失败', detail:uncertain ? '请核对原任务' : '处理遇到问题',
      uncertain, ...(!uncertain ? {jobId:undefined} : {}),
      error:error instanceof Error ? error.message : '生成失败'});
  }

  async function reconnect(row: Row, signal?: AbortSignal) {
    if (!row.jobId) return;
    patch(row.key,{stage:row.planId ? '生成中' : '分析中', error:'',detail:'正在核对原任务'});
    try {
      const data = await waitForJob(row.jobId,(detail,progress)=>{
        if (!signal?.aborted) patch(row.key,{detail,progress});
      },undefined,signal);
      if (signal?.aborted) return;
      if (row.planId) {
        patch(row.key,{jobId:undefined,uncertain:false,result:data,stage:'已完成',detail:'MP3 已就绪',progress:100});
      } else {
        // A reload only observes accepted work. Do not initiate an additional paid stage.
        patch(row.key,{jobId:undefined,uncertain:false,planId:data.planId,draftHash:data.draftHash,
          learningUsage:data.learningUsage,sentences:data.sentences,speakers:data.speakers,
          revisions:data.sentences.map((s:Sentence)=>s.revised),approved:false,humanConfirmed:false,
          confirmation:undefined,inspected:false,needsReview:true,stage:'待确认',detail:'已恢复分析结果，请核对后继续',progress:100});
      }
    } catch (e) { if (!signal?.aborted) jobFailed(row,e); }
  }

  useEffect(() => {
    const controller = new AbortController();
    for (const row of initialRows.current) if (row.jobId) void reconnect(row,controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!expandedRowKey) return;
    function handleOutsideMouseDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      const insideCard = target?.closest('[data-copy-transfer-row-key]');
      if (insideCard?.getAttribute('data-copy-transfer-row-key') === expandedRowKey) return;
      setExpandedRowKey(null);
    }
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
    };
  }, [expandedRowKey]);

  useEffect(() => {
    if (!templateMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (templateMenuRef.current && !templateMenuRef.current.contains(event.target as Node)) {
        setTemplateMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setTemplateMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [templateMenuOpen]);

  const activeTemplate = templates.find((t) => t.id === activeTemplateId) || null;
  const activeTemplateLabel = activeTemplate?.label || '';

  async function hydrateTemplate(item: SavedTemplate, { announce = false } = {}) {
    setActiveTemplateId(item.id);
    setProfile(normalizeProfile(item.profile));
    const shouldUsePainting = Boolean(item.paintingChanged);
    setPaintingChanged(shouldUsePainting);
    setEditorOpen(false);
    try {
      localStorage.setItem('copy-transfer-active-template-id', item.id);
      localStorage.setItem('copy-transfer-profile', JSON.stringify(item.profile));
    } catch {}

    if (shouldUsePainting && (item.sourceImageUrl || item.targetImageUrl)) {
      const [sourceFile, targetFile] = await Promise.all([
        item.sourceImageUrl ? fetchTemplateImageAsFile(item.sourceImageUrl, item.sourceImageName || '', '原画心.jpg').catch(() => null) : Promise.resolve(null),
        item.targetImageUrl ? fetchTemplateImageAsFile(item.targetImageUrl, item.targetImageName || '', '目标画心.jpg').catch(() => null) : Promise.resolve(null),
      ]);
      setBatchImages({ source: sourceFile, target: targetFile });
      if (announce) {
        setMessage(
          sourceFile || targetFile
            ? `已切换模板「${item.label}」（已自动加载保存的画心图片）`
            : `已切换模板「${item.label}」`
        );
      }
    } else {
      setBatchImages({ source: null, target: null });
      if (announce) setMessage(`已切换模板「${item.label}」`);
    }
  }

  // Load team-shared templates from server on mount, and silently migrate any legacy local templates once.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await parseResponse(await fetch('/api/copy-transfer/templates', { credentials: 'include' }));
        if (cancelled) return;
        let list: SavedTemplate[] = Array.isArray(data.templates) ? data.templates : [];

        // One-time silent migration from legacy browser localStorage templates to the team server.
        let migratedCount = 0;
        try {
          const alreadyMigrated = localStorage.getItem('copy-transfer-templates-migrated-v1') === '1';
          const legacyRaw = !alreadyMigrated ? localStorage.getItem('copy-transfer-templates') : null;
          if (!alreadyMigrated && legacyRaw) {
            const legacyItems = JSON.parse(legacyRaw);
            if (Array.isArray(legacyItems) && legacyItems.length > 0) {
              const existingLabels = new Set(list.map((item) => item.label));
              for (const rawItem of legacyItems) {
                const p = normalizeProfile(rawItem?.profile);
                if (!p.source.name.trim() || !p.source.usage.trim() || !p.target.name.trim() || !p.target.usage.trim()) continue;
                const label = `${p.source.name.trim()} → ${p.target.name.trim()}`;
                if (existingLabels.has(label)) continue;
                try {
                  const res = await parseResponse(
                    await fetch('/api/copy-transfer/templates', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ profile: p, paintingChanged: false }),
                    })
                  );
                  if (Array.isArray(res.templates)) list = res.templates;
                  existingLabels.add(label);
                  migratedCount += 1;
                } catch {}
              }
            }
            localStorage.setItem('copy-transfer-templates-migrated-v1', '1');
          } else if (!alreadyMigrated) {
            localStorage.setItem('copy-transfer-templates-migrated-v1', '1');
          }
        } catch {}

        if (cancelled) return;
        setTemplates(list);
        setTemplatesLoaded(true);
        if (!draft && list.length > 0) {
          let preferredId = '';
          try { preferredId = localStorage.getItem('copy-transfer-active-template-id') || ''; } catch {}
          const initial = list.find((item) => item.id === preferredId) || list[list.length - 1];
          await hydrateTemplate(initial, { announce: false });
          if (migratedCount > 0 && !cancelled) {
            setMessage(`已将本机原有的 ${migratedCount} 个旧模板自动同步到团队模板库`);
          }
        }
      } catch {
        if (!cancelled) {
          setTemplatesLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!busy) {
      setBatchStartedAt(null);
      return;
    }
    const start = Date.now();
    setBatchStartedAt(start);
    setNow(start);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (!onlineLoading) return;
    const timer = window.setInterval(() => {
      setOnlineElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [onlineLoading]);

  async function parseSingleOnlineLink(
    inputText: string,
    index: number,
    total: number
  ): Promise<{ sourceId: string; url: string; fileName: string }> {
    const prefix = total > 1 ? `第 ${index + 1}/${total} 条 · ` : '';
    setOnlineProgress({ stage: 'parsing', percent: 4, message: `${prefix}正在识别平台并解析视频地址…` });

    const parsed = await resolveCpExtract(inputText);
    const candidates = collectOnlineVideoCandidates(parsed);
    if (candidates.length === 0) throw new Error('没有解析到可用视频');
    setOnlineProgress({ stage: 'downloading', percent: 25, message: `${prefix}链接解析成功，正在下载视频…` });

    const response = await fetch('/api/clips/import-url-stream', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        downloadUrl: candidates[0]?.url,
        downloadUrlCandidates: candidates,
        videoUrls: parsed.videoUrls || [],
        title: parsed.title || `${parsed.authorName || '在线'}视频`,
        sourceUrl: parsed.sourceUrl || inputText,
        platform: parsed.platform || '',
      }),
    });
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.error || '在线视频载入失败');
    }
    if (!response.body) throw new Error('浏览器无法读取载入进度，请刷新后重试');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let imported: any = null;

    const handleEvent = (event: any) => {
      if (event?.type === 'error') throw new Error(String(event.message || '在线视频载入失败'));
      if (event?.type === 'done' && event.source) {
        imported = event.source;
        setOnlineProgress({ stage: 'loading', percent: 100, message: `${prefix}视频已加入队列` });
        return;
      }
      if (event?.type !== 'progress') return;
      const progressStage: OnlineLoadStage =
        event.stage === 'checking' ? 'checking' : event.stage === 'loading' ? 'loading' : 'downloading';
      setOnlineProgress((current) => ({
        stage: progressStage,
        percent: Math.max(
          current?.percent || 0,
          Math.max(0, Math.min(99, Number(event.percent) || (progressStage === 'checking' ? 84 : 25)))
        ),
        message: `${prefix}${String(event.message || '正在载入视频…')}`,
      }));
    };

    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) if (line.trim()) handleEvent(JSON.parse(line));
      if (done) break;
    }
    if (buffer.trim()) handleEvent(JSON.parse(buffer));
    if (!imported?.sourceId) throw new Error('视频载入未完成');

    const fileName = String(imported.fileName || parsed.title || `在线视频_${index + 1}.mp4`);
    return {
      sourceId: String(imported.sourceId),
      url: String(imported.url || `/uploads/${imported.sourceId}_clip_source`),
      fileName,
    };
  }

  async function parseAndAddOnlineVideos() {
    const entries = splitOnlineLinkLines(linkInput);
    if (entries.length === 0) {
      setMessage('请先粘贴视频链接或分享文字（支持多条，每行一条）');
      return;
    }
    setOnlineLoading(true);
    setOnlineElapsedSeconds(0);
    setMessage('');

    let succeeded = 0;
    const failedLines: string[] = [];
    const failedReasons: string[] = [];

    try {
      for (let i = 0; i < entries.length; i++) {
        const line = entries[i];
        try {
          const imported = await parseSingleOnlineLink(line, i, entries.length);
          succeeded += 1;
          setRows((old) => [
            ...old,
            {
              key: createCopyId(), expiresAt: Date.now()+DAY,
              fileName: imported.fileName,
              sourceType: 'online',
              sourceId: imported.sourceId,
              sourceUrl: imported.url,
              stage: '待处理',
              detail: '在线视频已载入，等待处理',
            },
          ]);
        } catch (err) {
          failedLines.push(line);
          failedReasons.push(`第 ${i + 1} 条：${err instanceof Error ? err.message : '解析失败'}`);
        }
      }

      if (failedLines.length === 0) {
        setLinkInput('');
        setMessage(
          entries.length === 1
            ? '已解析并加入 1 条在线视频，点击“开始批量处理”即可处理。'
            : `已批量解析并加入 ${succeeded} 条在线视频，点击“开始批量处理”即可统一处理。`
        );
      } else {
        setLinkInput(failedLines.join('\n'));
        setMessage(
          `成功加入 ${succeeded}/${entries.length} 条；${failedLines.length} 条失败已保留在输入框（${failedReasons.slice(0, 2).join('；')}${failedReasons.length > 2 ? '…' : ''}）`
        );
      }
    } finally {
      setOnlineLoading(false);
    }
  }

  const mapStageProgress = (raw: number, min: number, max: number) =>
    Math.round(min + (Math.max(0, Math.min(100, Number(raw) || 0)) / 100) * (max - min));

  async function analyzeOne(row: Row, currentProfile: Profile, shouldRequireConfirm: boolean, onPark?: () => void) {
    try {
      const images = row.imageMode === 'same' ? null : row.imageMode === 'custom' ? row.images : paintingChanged ? batchImages : null;
      if (row.imageMode === 'custom' && !images?.target) throw new Error('请上传这条素材的目标画心图片');
      if (images && !images.target) throw new Error('画面不同时，请上传目标画心图片');
      const painting = images?.target ? {
        target: await imageDataUrl(images.target),
        ...(images.source ? { source: await imageDataUrl(images.source) } : {}),
      } : undefined;
      const analyzeStartedAt = Date.now();
      const autoRender = !shouldRequireConfirm;
      const uploadMax = autoRender ? 10 : 15;
      const analyzeMax = autoRender ? 55 : 100;
      let highestProgress = 0;
      const advanceProgress = (next: number) => {
        highestProgress = Math.max(highestProgress, Math.max(0, Math.min(100, Math.round(next))));
        return highestProgress;
      };
      let sourceId = row.sourceId;
      let sourceUrl = row.sourceUrl;
      const needsUpload = !sourceId;
      if (needsUpload) {
        if (!row.file) throw new Error('缺少本地素材文件，请重新添加');
        patch(row.key, { stage: '上传中', detail: '上传本地素材', progress: 0, startedAt: analyzeStartedAt, error: '' });
        const source = await uploadFile(row.file, (percent) => patch(row.key, {
          detail: percent === 100 ? '上传完成，服务端正在校验音轨' : `上传本地素材 · ${percent}%`,
          progress: advanceProgress(mapStageProgress(percent, 0, uploadMax)),
        }), row.key);
        sourceId = source.sourceId;
        sourceUrl = source.url || `/uploads/${source.sourceId}_vt_source`;
        patch(row.key, { sourceId, sourceUrl });
        if (stopRequestedRef.current) {
          patch(row.key, { stage: '待处理', detail: '已停止后续处理（素材已上传，下次可直接分析）', progress: 0 });
          return;
        }
      }
      const analyzeMin = needsUpload ? uploadMax : 0;
      const operationId = createCopyId();
      const attempt = operationId.replaceAll('-','');
      await recordAttempt(row.key, { jobId:attempt, uncertain:false, stage: '分析中', detail: '进入分析队列', progress: advanceProgress(analyzeMin), startedAt: analyzeStartedAt, error: '' });
      const jobId = await submitJob('analyze',row.key,JSON.stringify({ sourceId,profile:currentProfile,painting,operationId }),attempt, row.stage === '失败');
      patch(row.key,{jobId});
      const plan = await waitForJob(jobId, (detail, progress) => patch(row.key, {
        detail,
        progress: advanceProgress(mapStageProgress(progress, analyzeMin, analyzeMax)),
      }));
      const analyzeElapsedMs = Math.max(0, Date.now() - analyzeStartedAt);
      const pauseForReview = shouldRequireConfirm;
      const stoppedAfterAnalyze = stopRequestedRef.current;
      const doneAnalyzeProgress = advanceProgress(analyzeMax);
      const reviewedRow: Row = {
        ...row, sourceId, sourceUrl, planId: plan.planId, draftHash: plan.draftHash, inspected: false, confirmation: undefined, learningUsage: plan.learningUsage, sentences: plan.sentences, speakers: plan.speakers,
        revisions: plan.sentences.map((s: Sentence) => s.revised), needsReview: pauseForReview,
        humanConfirmed: false, approved: !pauseForReview, stage: pauseForReview ? '待确认' : '待生成', detail: stoppedAfterAnalyze ? '已停止后续生成（文案分析已保留，可随时继续）' : pauseForReview ? '等待试听并核对文案' : '文案分析完成，自动生成 MP3', progress: doneAnalyzeProgress,
        analyzeElapsedMs,
      };
      patch(row.key, {
        jobId:undefined, planId: plan.planId, draftHash: plan.draftHash, inspected: false, confirmation: undefined, learningUsage: plan.learningUsage, sentences: plan.sentences, speakers: plan.speakers, revisions: plan.sentences.map((s: Sentence) => s.revised), reviewImages: images?.target ? images : undefined,
        needsReview: pauseForReview, humanConfirmed: false, stage: pauseForReview ? '待确认' : '待生成', approved: !pauseForReview, detail: stoppedAfterAnalyze ? '已停止后续生成（文案分析已保留，可随时继续）' : pauseForReview ? '等待试听并核对文案' : '文案分析完成，自动生成 MP3', progress: doneAnalyzeProgress,
        analyzeElapsedMs,
      });
      if (!pauseForReview && !stoppedAfterAnalyze) await renderOne(reviewedRow, { progressStart: doneAnalyzeProgress, onPark });
    } catch (error) {
      jobFailed(row,error);
    }
  }

  function requestStopBatch() {
    if (!isBatchRunning || stopRequestedRef.current) return;
    stopRequestedRef.current = true;
    setStoppingBatch(true);
    setMessage('已请求停止：当前正在处理的任务完成本步骤后即停止，不再开始后续任务。');
  }

  async function analyzeAll() {
    if (busy || onlineLoading || !profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) { setMessage('请先填写原产品和目标产品的名称、使用方式'); return; }
    if (paintingChanged && !batchImages.target && rows.some((row) => row.stage === '待处理' && (!row.imageMode || row.imageMode === 'batch'))) { setMessage('画面不同时，请先上传本批次的目标画心，或为每条素材单独设置'); return; }
    const targetRows = rows.filter(
      (row) =>
        row.stage === '待处理' ||
        (row.stage === '失败' && !row.uncertain && Boolean(row.planId && row.revisions)) ||
        (!row.uncertain && !requireConfirm && (row.stage === '待确认' || row.stage === '待生成') && Boolean(row.planId && row.revisions))
    );
    if (targetRows.length === 0) return;
    stopRequestedRef.current = false;
    setStoppingBatch(false);
    setBusy(true);
    setIsBatchRunning(targetRows.length >= 2);
    setMessage(
      requireConfirm
        ? '同时处理最多 2 条；分析完一条即可立即展开试听、修改并确认生成 MP3，无需等全部完成。请保持页面打开。'
        : '同时处理最多 2 条；一条等待人声分离时，另一条继续。完成后自动生成 MP3。关页后未提交的步骤需重进继续。'
    );
    try {
      await runCopyBatch(targetRows, 2, () => stopRequestedRef.current, async (row, onPark) => {
        if (row.stage === '待处理') {
          await analyzeOne(row, profile, requireConfirm, onPark);
        } else if (row.planId && row.revisions && (row.stage === '失败' || !requireConfirm)) {
          await renderOne({ ...row, approved: true }, { onPark });
        }
      });
      if (stopRequestedRef.current) {
        setMessage('已停止后续任务，未处理的素材仍保留在队列中，随时可继续。');
      }
    } finally {
      stopRequestedRef.current = false;
      setStoppingBatch(false);
      setIsBatchRunning(false);
      setBusy(false);
    }
  }

  function confirmVersion(row: Row): Row['confirmation'] {
    return {
      mode: row.inspected || expandedRowKey === row.key ? 'inspected_confirm' : 'quick_confirm',
      snapshot: JSON.stringify(row.revisions?.map(v => v.trim())),
    };
  }

  async function renderOne(row: Row, options: { progressStart?: number; onPark?: () => void } = {}) {
    if (!row.planId || !row.revisions) return;
    if (renderingRowKeysRef.current.has(row.key)) return;
    renderingRowKeysRef.current.add(row.key);
    const renderStartedAt = Date.now();
    const progressStart = Math.max(0, Math.min(95, Math.round(options.progressStart ?? 0)));
    let highestProgress = progressStart;
    const operationId = createCopyId();
    const attempt = operationId.replaceAll('-','');
    try {
      let confirmedHash: string | undefined;
      if (row.humanConfirmed && row.confirmation && crypto.subtle) {
        try {
          const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.confirmation.snapshot));
          confirmedHash = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
        } catch { /* Missing proof must not interfere with audio production. */ }
      }
      await recordAttempt(row.key, { jobId:attempt, uncertain:false, approved: true, confirmation: row.confirmation, humanConfirmed: Boolean(row.humanConfirmed), stage: '生成中', detail: '准备阿里云配音', progress: progressStart, startedAt: renderStartedAt, error: '' });
      const jobId = await submitJob('render',row.key,serializeRenderAttempt({
          planId: row.planId, revisions: row.revisions, humanConfirmed: Boolean(row.humanConfirmed),
          draftHash: row.draftHash, confirmedHash,
          confirmedSnapshot: row.humanConfirmed && row.confirmation ? row.confirmation.snapshot : undefined,
          confirmMode: row.confirmation?.mode || 'auto',
          outputVolume: outputVolumeRef.current,
        },operationId),attempt, row.stage === '失败');
      patch(row.key,{jobId});
      const result = await waitForJob(jobId, (detail, progress) => {
        highestProgress = Math.max(highestProgress, mapStageProgress(progress, progressStart, 100));
        patch(row.key, { detail, progress: highestProgress });
      }, options.onPark);
      const renderElapsedMs = Math.max(0, Date.now() - renderStartedAt);
      const totalElapsedMs = (row.analyzeElapsedMs || 0) + renderElapsedMs;
      patch(row.key, { jobId:undefined, result, approved: true, stage: '已完成', detail: 'MP3 已就绪', progress: 100, renderElapsedMs, totalElapsedMs });
    } catch (error) {
      jobFailed(row,error);
    } finally {
      renderingRowKeysRef.current.delete(row.key);
    }
  }

  async function retryAnalyzeOne(row: Row) {
    if (row.uncertain && !window.confirm('上次请求可能已计费，确认重新分析？')) return;
    if (busy || onlineLoading) return;
    if (!profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) {
      setMessage('请先填写原产品和目标产品的名称、使用方式');
      return;
    }
    setBusy(true);
    setMessage(`正在重新处理「${row.fileName}」…`);
    try {
      await analyzeOne(row, profile, requireConfirm);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAndRenderOne(row: Row) {
    if (row.uncertain && !window.confirm('上次请求可能已计费。确认继续生成？已保存的有效配音会复用。')) return;
    if (['上传中', '分析中', '生成中'].includes(row.stage) || !row.planId || !row.revisions) return;
    if (renderingRowKeysRef.current.has(row.key)) return;
    setMessage(`已确认「${row.fileName}」的文案，正在后台生成 MP3，其他任务不受影响…`);
    await renderOne({ ...row, approved: true, humanConfirmed: true, confirmation: confirmVersion(row) });
  }

  function markRowApproved(row: Row) {
    if (['上传中', '分析中', '生成中'].includes(row.stage) || !row.planId || !row.revisions) return;
    patch(row.key, {
      approved: true,
      humanConfirmed: true, confirmation: confirmVersion(row),
      stage: '待生成',
      detail: '已确认文案，点击“生成已确认”或“立即生成 MP3”即可生成',
      error: '',
    });
    setMessage(`已确认「${row.fileName}」的文案，可随时点击“立即生成 MP3”或上方“生成已确认”。`);
  }

  async function renderAll() {
    if (isRenderBatchRunning || onlineLoading) return;
    const targetRows = rows.filter(
      (item) => item.planId && item.approved && !item.uncertain && item.stage !== '已完成' && item.stage !== '生成中' && !renderingRowKeysRef.current.has(item.key)
    );
    if (targetRows.length === 0) return;
    stopRequestedRef.current = false;
    setStoppingBatch(false);
    setIsRenderBatchRunning(true);
    setIsBatchRunning((prev) => prev || targetRows.length >= 2);
    setMessage('正在按顺序生成已确认的音频。请保持页面打开。');
    try {
      await runCopyBatch(targetRows, 1, () => stopRequestedRef.current, (row, onPark) => renderOne(row, { onPark }));
      if (stopRequestedRef.current) {
        setMessage('已停止后续音频生成，未生成的素材保留在队列中，随时可继续。');
      }
    } finally {
      setIsRenderBatchRunning(false);
      if (!busy) {
        stopRequestedRef.current = false;
        setStoppingBatch(false);
        setIsBatchRunning(false);
      }
    }
  }

  async function downloadAll() {
    if (isBundling || onlineLoading) return;
    setIsBundling(true);
    setMessage('正在打包已完成的 MP3…');
    try {
      const task = await parseResponse(await fetch('/api/copy-transfer/bundle', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputIds: rows.map((row) => row.result?.outputId).filter(Boolean) }),
      }));
      const result = await waitForJob(task.jobId, (detail) => setMessage(`正在打包 · ${detail}`));
      setArchive(result);
      setMessage('打包完成，可以下载 MP3 合集。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '打包失败'); }
    finally { setIsBundling(false); }
  }

  const fieldInputClass =
    'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60';
  const targetFieldInputClass =
    'w-full rounded-xl border border-indigo-200/80 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-indigo-300 focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60';

  const activeRows = rows.filter((row) => ['上传中', '分析中', '生成中'].includes(row.stage));
  const activeRow = activeRows[0];
  const doneCount = rows.filter((row) => row.stage === '已完成').length;
  const reviewCount = rows.filter((row) => row.stage === '待确认').length;
  const readyToRenderCount = rows.filter((row) => row.approved && row.planId && !row.uncertain && row.stage !== '生成中' && row.stage !== '已完成').length;
  const failedCount = rows.filter((row) => row.stage === '失败').length;
  const canStartBatch = rows.some(
    (row) =>
      row.stage === '待处理' ||
      (row.stage === '失败' && !row.uncertain && Boolean(row.planId)) ||
      (!row.uncertain && !requireConfirm && (row.stage === '待确认' || row.stage === '待生成') && Boolean(row.planId))
  );
  const profileReady = Boolean(
    profile.source.name.trim() && profile.source.usage.trim() && profile.target.name.trim() && profile.target.usage.trim()
  );

  function addLocalFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter(
      (file) => file.type.startsWith('audio/') || file.type.startsWith('video/') || /\.(mp3|wav|m4a|mp4|mov)$/i.test(file.name)
    );
    if (files.length === 0) {
      setMessage('请选择 MP4、MOV、MP3、WAV 或 M4A 格式的音视频文件');
      return;
    }
    setRows((old) => [
      ...old,
      ...files.map((file) => ({
        key: createCopyId(), expiresAt: Date.now()+DAY,
        file,
        fileName: file.name,
        sourceType: 'local' as const,
        stage: '待处理' as const,
      })),
    ]);
    setMessage('');
  }

  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    if (!busy && !onlineLoading) setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (busy || onlineLoading) return;
    if (event.dataTransfer.files?.length) {
      addLocalFiles(event.dataTransfer.files);
    }
  }

  async function saveTemplate() {
    if (templateSaving || busy || onlineLoading) return;
    if (!profileReady) {
      setMessage('请先填写原产品与目标产品的名称和使用方式（带 * 为必填项）');
      return;
    }
    if (paintingChanged && !batchImages.target) {
      setMessage('开启“画心内容有变化”时，请先上传目标产品画心图片');
      return;
    }
    setTemplateSaving(true);
    try {
      const painting = paintingChanged
        ? {
            target: batchImages.target ? await imageDataUrl(batchImages.target) : null,
            source: batchImages.source ? await imageDataUrl(batchImages.source) : null,
          }
        : undefined;
      const data = await parseResponse(
        await fetch('/api/copy-transfer/templates', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: activeTemplateId || undefined,
            profile,
            paintingChanged,
            painting,
            sourceImageName: batchImages.source?.name || '',
            targetImageName: batchImages.target?.name || '',
          }),
        })
      );
      const nextList: SavedTemplate[] = Array.isArray(data.templates) ? data.templates : templates;
      const saved: SavedTemplate | undefined = data.template;
      setTemplates(nextList);
      if (saved) {
        setActiveTemplateId(saved.id);
        setEditorOpen(false);
        try {
          localStorage.setItem('copy-transfer-active-template-id', saved.id);
          localStorage.setItem('copy-transfer-profile', JSON.stringify(saved.profile));
        } catch {}
        setMessage(
          saved.hasImages
            ? `已同步保存模板「${saved.label}」（含画心图片，全团队可见）`
            : `已同步保存模板「${saved.label}」（全团队可见）`
        );
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存模板失败，请重试');
    } finally {
      setTemplateSaving(false);
    }
  }

  async function applySavedTemplate(id: string) {
    const item = templates.find((t) => t.id === id);
    if (!item) return;
    await hydrateTemplate(item, { announce: true });
  }

  function startNewTemplate() {
    if (busy || onlineLoading || templateSaving) return;
    setActiveTemplateId('');
    setProfile(emptyProfile());
    setPaintingChanged(false);
    setBatchImages({ source: null, target: null });
    setEditorOpen(true);
    setMessage('请填写新模板的产品对照信息与画心设置，点击“保存模板并使用”即可同步给团队。');
  }

  async function deleteActiveTemplate() {
    if (busy || onlineLoading || templateSaving || !activeTemplateId) return;
    const removedLabel = activeTemplateLabel;
    setTemplateSaving(true);
    try {
      const data = await parseResponse(
        await fetch(`/api/copy-transfer/templates/${encodeURIComponent(activeTemplateId)}`, {
          method: 'DELETE',
          credentials: 'include',
        })
      );
      const next: SavedTemplate[] = Array.isArray(data.templates) ? data.templates : [];
      setTemplates(next);
      if (next.length > 0) {
        const fallback = next[next.length - 1];
        await hydrateTemplate(fallback, { announce: false });
        setMessage(`已删除模板「${removedLabel}」，已自动切换至「${fallback.label}」`);
      } else {
        setActiveTemplateId('');
        setProfile(emptyProfile());
        setPaintingChanged(false);
        setBatchImages({ source: null, target: null });
        try { localStorage.removeItem('copy-transfer-active-template-id'); } catch {}
        setEditorOpen(false);
        setMessage(`已删除模板「${removedLabel}」`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '删除模板失败');
    } finally {
      setTemplateSaving(false);
    }
  }

  const isErrorMessage = /失败|请先|缺少|遇到问题|无法|过大/.test(message);

  // 普通状态提示 3 秒后自动消失，避免常驻顶栏遮挡或撑开页面
  useEffect(() => {
    if (!message || isErrorMessage) return;
    const timer = window.setTimeout(() => setMessage(''), 3000);
    return () => window.clearTimeout(timer);
  }, [message, isErrorMessage]);

  return (
    <div className="copy-transfer flex min-h-screen flex-col">
      {/* 顶部导航栏 */}
      <ModuleTopBar
        current="creative"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <CreativeSubNav
            current="copy-transfer"
            onSwitchVideo={onSwitchToVideo}
            onSwitchClip={onSwitchToClip}
            onSwitchCopy={onSwitchToCopy}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer}
            onSwitchCopyTransfer={() => {}}
          />
        }
        subRight={
          <div className="glacier-bar-pill hidden sm:inline-flex">
            {activeRow ? (
              <span className="flex items-center gap-1.5 font-semibold text-[#105ec6]">
                <span className="size-1.5 animate-pulse rounded-full bg-[#105ec6] motion-reduce:animate-none" />
                {activeRow.stage}
              </span>
            ) : (
              <span className="size-1.5 rounded-full bg-sky-400" />
            )}
            <span className="tabular-nums">已完成 {doneCount}/{rows.length}</span>
            {reviewCount > 0 && <span className="font-semibold text-amber-700 tabular-nums">· 待确认 {reviewCount}</span>}
            {failedCount > 0 && <span className="font-semibold text-rose-700 tabular-nums">· 失败 {failedCount}</span>}
          </div>
        }
      />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 极简页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="transfer-icon flex shrink-0 items-center justify-center">
              <FileAudio className="size-4.5" strokeWidth={1.8} />
            </span>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">文案转移</h1>
          </div>
        </div>

        {/* 轻量悬浮 Toast（普通成功/切换提示，不撑开页面，3秒自动消失） */}
        {!activeRow && message && !isErrorMessage && (
          <div
            role="status"
            aria-live="polite"
            className="ai-toast-in pointer-events-none fixed left-1/2 top-16 z-50 flex max-w-[min(92vw,440px)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-900/92 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.4)] backdrop-blur-md"
          >
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">{message}</span>
          </div>
        )}

        {/* 错误提示保留内联展示，便于排查并手动关闭 */}
        {!activeRow && message && isErrorMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-3 text-xs font-medium text-rose-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
              <span className="leading-5">{message}</span>
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setMessage('')}
              className="cursor-pointer rounded-md p-0.5 text-slate-400 transition-colors hover:bg-black/5 hover:text-slate-700"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* Step 1: 转换模板配置 */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="transfer-step flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums">
                1
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="shrink-0 text-[13px] font-semibold text-[#234365]">产品模板</span>
                  {!templatesLoaded ? (
                    <span className="text-xs text-slate-400">加载中…</span>
                  ) : (() => {
                    const fallbackParts = activeTemplateLabel ? activeTemplateLabel.split(/\s*→\s*/) : [];
                    const sourceName = (activeTemplate?.profile?.source?.name || profile.source.name || fallbackParts[0] || '').trim();
                    const targetName = (activeTemplate?.profile?.target?.name || profile.target.name || fallbackParts[1] || '').trim();
                    const hasTemplatePair = Boolean(sourceName || targetName);
                    const isSaved = Boolean(activeTemplateLabel);
                    const canSwitch = templates.length > 0 && !busy && !onlineLoading && !templateSaving;

                    return (
                      <div ref={templateMenuRef} className="relative min-w-0 max-w-full">
                        <button
                          type="button"
                          disabled={!canSwitch}
                          aria-haspopup="listbox"
                          aria-expanded={templateMenuOpen}
                          aria-label="切换或查看当前产品模板"
                          onClick={() => {
                            if (canSwitch) setTemplateMenuOpen((open) => !open);
                          }}
                          className={cn(
                            'group inline-flex min-w-0 max-w-full items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                            hasTemplatePair
                              ? 'border-indigo-200/75 bg-gradient-to-r from-slate-50 via-white to-indigo-50/80 shadow-[0_2px_10px_-4px_rgba(79,70,229,0.18)]'
                              : 'border-dashed border-slate-200 bg-slate-50/70',
                            canSwitch
                              ? 'cursor-pointer hover:border-indigo-300 hover:shadow-[0_4px_14px_-4px_rgba(79,70,229,0.28)]'
                              : 'cursor-default opacity-80',
                            templateMenuOpen && 'border-indigo-400 ring-2 ring-indigo-500/20'
                          )}
                        >
                          {hasTemplatePair ? (
                            <>
                              {/* 原产品 */}
                              <span title={sourceName} className="max-w-[160px] truncate text-xs font-medium text-slate-500">
                                {sourceName}
                              </span>

                              {/* 三连递进流光箭头 */}
                              <span className="inline-flex shrink-0 items-center -space-x-1 text-indigo-500" aria-hidden="true">
                                <svg className="ai-chev-1 size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="m9 18 6-6-6-6" />
                                </svg>
                                <svg className="ai-chev-2 size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="m9 18 6-6-6-6" />
                                </svg>
                                <svg className="ai-chev-3 size-3.5 text-violet-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="m9 18 6-6-6-6" />
                                </svg>
                              </span>

                              {/* 目标产品 + 呼吸点亮灯 */}
                              <span title={targetName} className="inline-flex min-w-0 max-w-[185px] items-center gap-1.5 text-xs font-semibold text-indigo-950">
                                <span
                                  className={cn(
                                    'size-2 shrink-0 rounded-full',
                                    isSaved ? 'ai-lamp-glow bg-emerald-500' : 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]'
                                  )}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{targetName}</span>
                                {!isSaved && (
                                  <span className="shrink-0 rounded bg-amber-100/90 px-1 py-0.5 text-[10px] font-medium text-amber-800">
                                    未保存
                                  </span>
                                )}
                              </span>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                              <span className="size-1.5 rounded-full bg-slate-300" />
                              {templates.length > 0 ? '点击选择产品模板' : '尚未配置模板'}
                            </span>
                          )}

                          {templates.length > 0 && (
                            <ChevronDown
                              className={cn(
                                'ml-0.5 size-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-indigo-600',
                                templateMenuOpen && 'rotate-180 text-indigo-600'
                              )}
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        {/* 合并后的下拉选择面板 */}
                        {templateMenuOpen && templates.length > 0 && (
                          <div
                            role="listbox"
                            aria-label="已保存的产品模板"
                            className="absolute left-0 top-full z-40 mt-2 w-[min(90vw,380px)] overflow-hidden rounded-xl border border-slate-200/90 bg-white py-1.5 shadow-[0_14px_36px_-10px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/5"
                          >
                            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-400">
                              <span>切换团队模板（共 {templates.length} 个）</span>
                              <span>点击即生效</span>
                            </div>
                            <div className="max-h-64 overflow-y-auto py-1">
                              {templates.map((item) => {
                                const isCurrent = item.id === activeTemplateId;
                                const itemParts = item.label.split(/\s*→\s*/);
                                const itemSource = (item.profile?.source?.name || itemParts[0] || '').trim();
                                const itemTarget = (item.profile?.target?.name || itemParts[1] || '').trim();
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isCurrent}
                                    onClick={() => {
                                      setTemplateMenuOpen(false);
                                      void applySavedTemplate(item.id);
                                    }}
                                    className={cn(
                                      'flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors focus-visible:bg-indigo-50 focus-visible:outline-none',
                                      isCurrent
                                        ? 'bg-indigo-50/75 text-indigo-950'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    )}
                                  >
                                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                      <span
                                        className={cn(
                                          'size-1.5 shrink-0 rounded-full',
                                          isCurrent ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-slate-300'
                                        )}
                                      />
                                      <span className="max-w-[125px] truncate text-slate-500">{itemSource}</span>
                                      <ArrowRight className="size-3 shrink-0 text-indigo-400" aria-hidden="true" />
                                      <span className={cn('truncate', isCurrent ? 'font-semibold text-indigo-950' : 'font-medium text-slate-900')}>
                                        {itemTarget}
                                      </span>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      {item.paintingChanged && (
                                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600">
                                          含画心
                                        </span>
                                      )}
                                      {isCurrent && <Check className="size-3.5 text-indigo-600" />}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                            <div className="border-t border-slate-100 px-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setTemplateMenuOpen(false);
                                  startNewTemplate();
                                }}
                                className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50"
                              >
                                <Plus className="size-3.5" />
                                新建产品模板
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {(activeTemplateLabel || profile.source.name.trim()) && (
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                        paintingChanged
                          ? batchImages.target
                            ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/60'
                            : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/60'
                          : 'bg-slate-100/90 text-slate-500'
                      )}
                    >
                      {paintingChanged ? (batchImages.target ? '画心不同 · 已配图' : '画心不同 · 待传目标图') : '画面相同'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || onlineLoading}
                onClick={() => setEditorOpen((open) => !open)}
                aria-expanded={editorOpen}
                className={cn(
                  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50',
                  editorOpen
                    ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                )}
              >
                {editorOpen ? <ChevronUp className="size-3.5" /> : <Pencil className="size-3.5" />}
                {editorOpen ? '收起配置' : '编辑模板'}
              </button>

              <button
                type="button"
                disabled={busy || onlineLoading}
                onClick={startNewTemplate}
                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 text-xs font-medium text-white shadow-[0_4px_12px_-4px_rgba(79,70,229,0.5)] transition-all hover:from-indigo-500 hover:to-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="size-3.5" />
                新建
              </button>
            </div>
          </div>

          {/* 展开区：产品对照 + 画心配置 */}
          {editorOpen && (
            <div className="rounded-b-2xl border-t border-slate-100 bg-slate-50/40 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {activeTemplateLabel ? `编辑模板：${activeTemplateLabel}` : '新建产品对照模板'}
                </h3>
              </div>

              <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                {/* 原产品 */}
                <div className="overflow-hidden rounded-xl border border-slate-200/90 border-t-2 border-t-slate-700 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <h4 className="text-xs font-semibold tracking-wide text-slate-800">原产品（视频中提到的）</h4>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">源</span>
                  </div>
                  <div className="space-y-3 p-4">
                    {fields.map(({ key, label, sourceHint }) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
                        <input
                          className={fieldInputClass}
                          aria-label={`原产品${label}`}
                          value={profile.source[key]}
                          placeholder={sourceHint}
                          disabled={busy}
                          onChange={(e) => setProfile((value) => ({ ...value, source: { ...value.source, [key]: e.target.value } }))}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* 中间流向指示 */}
                <div className="hidden items-center justify-center lg:flex">
                  <span className="flex size-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-2xs">
                    <ArrowRight className="size-4" strokeWidth={2} />
                  </span>
                </div>

                {/* 目标产品 */}
                <div className="overflow-hidden rounded-xl border border-indigo-200/80 border-t-2 border-t-indigo-600 bg-white">
                  <div className="flex items-center justify-between border-b border-indigo-100/70 bg-indigo-50/30 px-4 py-3">
                    <h4 className="text-xs font-semibold tracking-wide text-indigo-950">目标产品（要转换成的）</h4>
                    <span className="rounded-md bg-indigo-100/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700">目标</span>
                  </div>
                  <div className="space-y-3 p-4">
                    {fields.map(({ key, label, targetHint }) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-700">{label}</span>
                        <input
                          className={targetFieldInputClass}
                          aria-label={`目标产品${label}`}
                          value={profile.target[key]}
                          placeholder={targetHint}
                          disabled={busy}
                          onChange={(e) => setProfile((value) => ({ ...value, target: { ...value.target, [key]: e.target.value } }))}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <label className="mt-4 block">
                <span className="mb-1.5 block text-xs font-medium text-slate-700">
                  额外调整要求 <span className="font-normal text-slate-400">（可选）</span>
                </span>
                <textarea
                  className={`${fieldInputClass} min-h-[68px] resize-y`}
                  value={profile.instructions}
                  placeholder="例如：保留曾国藩的故事和寓意，只调整产品形态与摆放场景表述"
                  disabled={busy}
                  onChange={(e) => setProfile((value) => ({ ...value, instructions: e.target.value }))}
                />
              </label>

              {/* 画心内容配置 */}
              <div className="mt-4 rounded-xl border border-slate-200/80 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="text-xs font-semibold text-slate-900">画心内容配置</h4>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={paintingChanged}
                    disabled={busy}
                    onClick={() => setPaintingChanged((v) => !v)}
                    className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-0.5 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200',
                        paintingChanged ? 'bg-indigo-600' : 'bg-slate-200'
                      )}
                    >
                      <span
                        className={cn(
                          'inline-block size-3.5 rounded-full bg-white shadow-xs transition-transform duration-200',
                          paintingChanged ? 'translate-x-[18px]' : 'translate-x-[3px]'
                        )}
                      />
                    </span>
                    画心内容有变化
                  </button>
                </div>

                {paintingChanged && (
                  <div className="mt-3.5 grid gap-3 border-t border-slate-100 pt-3.5 md:grid-cols-2">
                    <PaintingPicker
                      label="原产品画心（选填）"
                      file={batchImages.source}
                      disabled={busy}
                      historyScope="copy-transfer-source"
                      onChange={(source) => setBatchImages((images) => ({ ...images, source }))}
                    />
                    <PaintingPicker
                      label="目标产品画心（必填）"
                      file={batchImages.target}
                      disabled={busy}
                      historyScope="copy-transfer-target"
                      onChange={(target) => setBatchImages((images) => ({ ...images, target }))}
                    />
                  </div>
                )}
              </div>

              {/* 编辑器底部操作栏 */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
                <div>
                  {activeTemplateLabel && (
                    <button
                      type="button"
                      disabled={busy || onlineLoading || templateSaving}
                      onClick={() => void deleteActiveTemplate()}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" />
                      删除当前模板
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || onlineLoading}
                    onClick={() => setEditorOpen(false)}
                    className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={busy || onlineLoading || templateSaving}
                    onClick={() => void saveTemplate()}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {templateSaving ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Check className="size-3.5" />}
                    {templateSaving ? '正在同步保存…' : '保存模板并使用'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Step 2: 空闲时导入素材，批量处理时自动切换为全局任务总览看板，完成后自动恢复 */}
        <section className="transfer-import p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="transfer-step flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums">
                2
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                {busy && rows.length > 0 ? '全局任务进度' : '导入素材'}
              </h2>
            </div>

            {busy && rows.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50/80 px-3 py-1 text-xs font-semibold text-indigo-700">
                <span className="size-1.5 rounded-full bg-indigo-500" />
                批量运行中
              </span>
            ) : (
              /* 统一克制的分段切换 */
              <div className="inline-flex rounded-xl bg-slate-100/90 p-1 ring-1 ring-slate-200/60" role="tablist" aria-label="素材来源">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'upload'}
                  disabled={busy || onlineLoading}
                  onClick={() => setSourceMode('upload')}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50',
                    sourceMode === 'upload'
                      ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  <Upload className="size-3.5" />
                  本地上传
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'link'}
                  disabled={busy || onlineLoading}
                  onClick={() => setSourceMode('link')}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50',
                    sourceMode === 'link'
                      ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  <Link2 className="size-3.5" />
                  在线链接
                </button>
              </div>
            )}
          </div>

          <div className="mt-4">
            {busy && rows.length > 0 ? (() => {
              const totalCount = rows.length;
              const settledUnits = rows.reduce((sum, r) => {
                if (r.stage === '已完成' || r.stage === '待确认' || r.stage === '待生成' || r.stage === '失败') return sum + 100;
                if (['上传中', '分析中', '生成中'].includes(r.stage)) return sum + Math.max(5, Math.min(99, r.progress ?? 0));
                return sum;
              }, 0);
              const overallPercent = Math.round(settledUnits / Math.max(1, totalCount));
              const activeNames = activeRows.map((r) => r.fileName).slice(0, 2).join('、');

              return (
                <div
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className="transfer-overview border p-4 sm:p-5"
                >
                  {/* 顶部实时动态 + 全局百分比 */}
                  <div className="relative flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/70">
                        <Sparkles className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {activeRows.length > 0
                            ? `正在处理 ${activeRows.length} 条任务${activeNames ? ` · ${activeNames}` : ''}`
                            : '正在推进批量任务…'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {activeRow
                            ? `${activeRow.stage} · ${activeRow.detail || '处理中'} · 总耗时 ${Math.floor(Math.max(0, now - (batchStartedAt || now)) / 60000)}分${String(Math.floor(Math.max(0, now - (batchStartedAt || now)) / 1000) % 60).padStart(2, '0')}秒`
                            : '请保持页面打开，完成后自动恢复上传区'}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-2xl font-bold tracking-tight tabular-nums text-indigo-600">
                      {overallPercent}%
                    </span>
                  </div>

                  <BatchSoundFilter />
                  {/* 全局总进度条 */}
                  <div className="relative h-1.5 overflow-hidden rounded-full bg-indigo-100/80">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-[width] duration-700"
                      style={{ width: `${Math.max(4, overallPercent)}%` }}
                    />
                  </div>

                  {/* 全局状态指标卡 */}
                  <div className="relative mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200/80 bg-white/90 px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-slate-400">总任务</span>
                      <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">{totalCount}</p>
                    </div>
                    <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-600">
                        <span className="size-1.5 rounded-full bg-indigo-500" />
                        进行中
                      </span>
                      <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-indigo-700">{activeRows.length}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/45 px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-emerald-700">
                        {reviewCount > 0 && doneCount === 0 ? '待确认' : '已完成'}
                      </span>
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <p className="font-mono text-lg font-bold tabular-nums text-emerald-700">
                          {reviewCount > 0 && doneCount === 0 ? reviewCount : doneCount}
                        </p>
                        {reviewCount > 0 && doneCount > 0 && (
                          <span className="text-[11px] font-medium text-amber-600 tabular-nums">待确认 {reviewCount}</span>
                        )}
                      </div>
                    </div>
                    <div
                      className={cn(
                        'rounded-xl border px-3.5 py-2.5',
                        failedCount > 0
                          ? 'border-rose-200/90 bg-rose-50/60'
                          : 'border-slate-200/80 bg-white/90'
                      )}
                    >
                      <span className={cn('text-[11px] font-medium', failedCount > 0 ? 'text-rose-600' : 'text-slate-400')}>
                        失败
                      </span>
                      <p className={cn('mt-0.5 font-mono text-lg font-bold tabular-nums', failedCount > 0 ? 'text-rose-600' : 'text-slate-400')}>
                        {failedCount}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })() : sourceMode === 'upload' ? (
              <label
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={cn(
                  'transfer-drop group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition-all',
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50/70 shadow-inner'
                    : 'border-indigo-200/90 bg-gradient-to-b from-indigo-50/35 to-white hover:border-indigo-400 hover:from-indigo-50/60',
                  (busy || onlineLoading) && 'cursor-not-allowed opacity-60'
                )}
              >
                <span
                  className={cn(
                    'flex size-10 items-center justify-center rounded-xl border bg-white text-indigo-600 shadow-2xs transition-all',
                    isDragging
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-indigo-100 group-hover:border-indigo-200 group-hover:bg-indigo-50/70'
                  )}
                >
                  <Upload className="size-4" />
                </span>
                <p className="mt-3 text-sm font-medium text-slate-800">
                  点击选择文件，或将音视频拖拽到此处
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  支持多选 · MP4、MOV、MP3、WAV、M4A
                </p>
                <input
                  hidden
                  type="file"
                  multiple
                  accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.mov"
                  disabled={busy || onlineLoading}
                  onChange={(e) => {
                    if (e.target.files?.length) addLocalFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            ) : (
              <div>
                {(() => {
                  const linkCount = splitOnlineLinkLines(linkInput).length;
                  return (
                    <>
                      <textarea
                        rows={3}
                        value={linkInput}
                        disabled={busy || onlineLoading}
                        onChange={(event) => setLinkInput(event.target.value)}
                        onKeyDown={(event) => {
                          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && linkCount > 0 && !busy && !onlineLoading) {
                            void parseAndAddOnlineVideos();
                          }
                        }}
                        placeholder={'每行粘贴一条链接或分享文案（支持抖音、快手、微信视频号）\n例如：https://v.douyin.com/xxxx/'}
                        className="min-h-[92px] w-full resize-y rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2.5 text-xs leading-5 text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-500 tabular-nums">
                          {linkCount > 0 ? `已识别 ${linkCount} 条链接` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={busy || onlineLoading || linkCount === 0}
                          onClick={() => void parseAndAddOnlineVideos()}
                          className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {onlineLoading ? (
                            <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <WandSparkles className="size-3.5" />
                          )}
                          {onlineLoading
                            ? '解析载入中…'
                            : linkCount > 1
                              ? `批量解析加入队列 (${linkCount})`
                              : '解析并加入队列'}
                        </button>
                      </div>
                    </>
                  );
                })()}

                {onlineLoading && onlineProgress && (
                  <div
                    className="mt-3.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <LoaderCircle className="size-3.5 shrink-0 animate-spin text-indigo-600 motion-reduce:animate-none" />
                        <span className="truncate text-xs font-medium text-slate-800">{onlineProgress.message}</span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-indigo-700">
                        {Math.round(onlineProgress.percent)}% · {onlineElapsedSeconds}s
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                      {([
                        ['parsing', '解析链接'],
                        ['downloading', '下载视频'],
                        ['checking', '校验素材'],
                        ['loading', '加入队列'],
                      ] as const).map(([stageKey, label], index, stages) => {
                        const activeIndex = stages.findIndex(([value]) => value === onlineProgress.stage);
                        const done = index < activeIndex;
                        const active = stageKey === onlineProgress.stage;
                        return (
                          <div
                            key={stageKey}
                            className={cn(
                              'rounded-lg border px-2 py-1 text-center text-[11px] font-medium transition-colors',
                              done
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : active
                                  ? 'border-indigo-300 bg-white text-indigo-700 shadow-2xs'
                                  : 'border-slate-200/70 bg-white/60 text-slate-400'
                            )}
                          >
                            {label}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-indigo-100">
                      <div
                        className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-[width] duration-500"
                        style={{ width: `${Math.max(4, onlineProgress.percent)}%` }}
                      >
                        <div className="ai-progress-shimmer absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Step 3: 队列与批量处理 */}
        <section>
          {/* 队列顶栏：统计 + 人工确认开关 + 批量主操作 */}
          <div className="transfer-queue-header flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="transfer-step flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums">
                3
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">处理队列与文案核对</h2>
                  <span className="rounded-full bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 tabular-nums">
                    {rows.length} 条
                  </span>
                </div>
                {rows.length > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    已完成 {doneCount} 条{reviewCount > 0 ? ` · 待确认 ${reviewCount} 条` : ''}
                    {failedCount > 0 ? ` · 失败 ${failedCount} 条` : ''}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {conflict ? <span role="alert" className="text-xs text-rose-700">其他标签页已更新队列，请在原页面继续，或刷新同步。</span>
                : storageFailed ? <span role="alert" className="text-xs text-amber-700">未能保存到本机，请保持页面打开并检查浏览器存储空间</span>
                : rows.length > 0 && <span className="text-xs text-slate-500">{saving ? '正在保存，请暂勿关页' : '本机保留 24 小时 · 重进后可继续'}</span>}
              {rows.length > 0 && !busy && !activeRows.length && !onlineLoading && !isRenderBatchRunning && (
                <button type="button" className="text-xs text-slate-500 hover:text-rose-600" onClick={()=>{
                  if (window.confirm('清空本页队列和恢复记录？请先下载需要的成品。')) {
                    setRows([]); setArchive(null); setMessage('');
                  }
                }}>清空队列</button>
              )}
              {/* 输出音量全局调节（自动记住，批量任务统一生效） */}
              <div ref={volumeMenuRef} className="relative">
                <button
                  type="button"
                  disabled={busy || onlineLoading}
                  aria-expanded={volumeMenuOpen}
                  onClick={() => setVolumeMenuOpen((prev) => !prev)}
                  title="调节输出 MP3 的整体音量（自动记住，批量任务统一生效）"
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50',
                    outputVolume !== 100
                      ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/70'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/40'
                  )}
                >
                  <Volume2 className="size-3.5 shrink-0" />
                  <span>输出音量</span>
                  <span className="font-mono font-bold tabular-nums">{outputVolume}%</span>
                </button>

                {volumeMenuOpen && (
                  <div className="absolute right-0 top-11 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">MP3 输出音量</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-indigo-600 tabular-nums">{outputVolume}%</span>
                        {outputVolume !== 100 && (
                          <button
                            type="button"
                            onClick={() => updateOutputVolume(100)}
                            className="cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            重置
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-3">
                      <input
                        type="range"
                        min={50}
                        max={250}
                        step={5}
                        aria-label="MP3 输出音量百分比"
                        value={outputVolume}
                        onChange={(event) => updateOutputVolume(Number(event.target.value))}
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-indigo-600"
                      />
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                        <span>50%</span>
                        <span>100%</span>
                        <span>150%</span>
                        <span>200%</span>
                        <span>250%</span>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-5 gap-1.5">
                      {[
                        { value: 100, label: '100%' },
                        { value: 130, label: '130%' },
                        { value: 150, label: '150%' },
                        { value: 180, label: '180%' },
                        { value: 200, label: '200%' },
                      ].map((preset) => {
                        const active = outputVolume === preset.value;
                        return (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => updateOutputVolume(preset.value)}
                            className={cn(
                              'cursor-pointer rounded-lg border py-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors',
                              active
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700'
                            )}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    <p className="mt-3 text-[11px] leading-4 text-slate-400">
                      调好后本机自动记住，批量任务统一按此音量输出（已内置防破音限幅）。
                    </p>
                  </div>
                )}
              </div>

              {/* 人工确认开关 */}
              <button
                type="button"
                role="switch"
                aria-checked={requireConfirm}
                disabled={busy || onlineLoading}
                onClick={() => {
                  const next = !requireConfirm;
                  setRequireConfirm(next);
                  try {
                    localStorage.setItem('copy-transfer-require-confirm', String(next));
                  } catch {}
                }}
                title={requireConfirm ? '分析完成后暂停，等待你核对文案再生成 MP3' : '分析完成后自动合成 MP3'}
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span
                  className={cn(
                    'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-200',
                    requireConfirm ? 'bg-indigo-600' : 'bg-slate-300'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block size-3 rounded-full bg-white shadow-2xs transition-transform duration-200',
                      requireConfirm ? 'translate-x-[14px]' : 'translate-x-[2px]'
                    )}
                  />
                </span>
                <span>{requireConfirm ? '生成前确认文案' : '全自动生成'}</span>
              </button>

              <button
                type="button"
                disabled={busy || onlineLoading || conflict || !canStartBatch}
                onClick={analyzeAll}
                className="btn-light-sweep inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(79,70,229,0.55)] transition-all hover:from-indigo-500 hover:to-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {busy ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-3.5" />}
                {restored && canStartBatch ? '继续批量处理' : '开始批量处理'}
              </button>

              {isBatchRunning && (
                <button
                  type="button"
                  disabled={stoppingBatch}
                  onClick={requestStopBatch}
                  title="当前正在执行的任务完成本步骤后停止，不再处理队列中剩余的任务"
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Square className="size-3 fill-current" />
                  {stoppingBatch ? '正在停止…' : '停止后续任务'}
                </button>
              )}

              {readyToRenderCount > 0 && (
                <button
                  type="button"
                  disabled={isRenderBatchRunning || onlineLoading}
                  onClick={renderAll}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  生成已确认 ({readyToRenderCount})
                </button>
              )}

              {doneCount > 0 && (
                <button
                  type="button"
                  disabled={isBundling || onlineLoading}
                  onClick={downloadAll}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Download className="size-3.5" />
                  打包已完成 ({doneCount})
                </button>
              )}

              {archive && (
                <a
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                  href={`${archive.archiveUrl}?download=1&filename=${encodeURIComponent(archive.fileName)}`}
                  download={archive.fileName}
                >
                  <Download className="size-3.5" />
                  下载合集
                </a>
              )}
            </div>
          </div>

          {/* 队列内容 */}
          {rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <FileAudio className="size-4.5" strokeWidth={1.6} />
              </span>
              <p className="mt-2.5 text-xs font-medium text-slate-500">当前队列为空</p>
            </div>
          ) : (
            <div className="space-y-4 bg-slate-100/80 p-4 sm:p-5">
              {rows.map((row, rowIndex) => {
                const isRowActive = ['上传中', '分析中', '生成中'].includes(row.stage);
                const previewUrl = row.sourceUrl || (row.sourceId ? `/uploads/${row.sourceId}_vt_source` : '');
                const isDetailsExpanded = expandedRowKey === row.key;
                const onlyChanged = Boolean(onlyChangedByRow[row.key]);
                const changedSentenceCount = row.sentences
                  ? row.sentences.filter(
                      (sentence, idx) => sentence.changes.length > 0 || row.revisions?.[idx] !== sentence.original
                    ).length
                  : 0;
                const tightSentenceCount = row.sentences
                  ? row.sentences.filter(
                      (sentence, idx) =>
                        assessSentenceLengthRisk(sentence, row.revisions?.[idx] || '').level !== 'ok'
                    ).length
                  : 0;
                const hasCollapsibleDetails = Boolean(
                  previewUrl || (row.speakers && row.speakers.length > 1) || row.reviewImages || row.sentences
                );
                const stageAccentBar =
                  row.stage === '已完成'
                    ? 'border-l-emerald-500'
                    : row.stage === '失败'
                      ? 'border-l-rose-500'
                      : row.stage === '待确认'
                        ? 'border-l-amber-500'
                        : isRowActive
                          ? 'border-l-indigo-500'
                          : 'border-l-slate-300';
                const indexBadgeClass =
                  row.stage === '已完成'
                    ? 'bg-emerald-600 text-white'
                    : row.stage === '失败'
                      ? 'bg-rose-600 text-white'
                      : row.stage === '待确认'
                        ? 'bg-amber-500 text-white'
                        : isRowActive
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-700 text-white';
                const stageBadgeClass =
                  row.stage === '已完成'
                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/70'
                    : row.stage === '失败'
                      ? 'bg-rose-50 text-rose-700 ring-rose-200/70'
                      : row.stage === '待确认'
                        ? 'bg-amber-50 text-amber-700 ring-amber-200/70'
                        : isRowActive
                          ? 'bg-indigo-50 text-indigo-700 ring-indigo-200/70'
                          : 'bg-slate-100 text-slate-600 ring-slate-200/70';

                const detailSummaryParts: string[] = [];
                if (row.sentences) detailSummaryParts.push(`文案共 ${row.sentences.length} 句 · 改动 ${changedSentenceCount} 句`);
                if (previewUrl) detailSummaryParts.push('原素材试听');
                if (row.speakers && row.speakers.length > 1) detailSummaryParts.push(`${row.speakers.length} 个分轨`);
                if (row.reviewImages) detailSummaryParts.push('画心图');

                return (
                  <article
                    key={row.key}
                    data-copy-transfer-row-key={row.key}
                    className={cn(
                      'relative overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 bg-white p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5',
                      stageAccentBar,
                      isRowActive && 'ring-1 ring-indigo-200/70'
                    )}
                  >
                    {/* 单条顶栏：清晰任务序号 + 文件名 + 状态 + 主操作 */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            'inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-bold tabular-nums shadow-2xs',
                            indexBadgeClass
                          )}
                        >
                          任务 {rowIndex + 1}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-bold text-slate-900">{row.fileName}</h3>
                            <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset', stageBadgeClass)}>
                              {isRowActive && <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />}
                              {row.stage === '已完成' && <CheckCircle2 className="size-3" />}
                              {row.stage === '失败' && <AlertCircle className="size-3" />}
                              {row.stage}
                            </span>
                            {row.sourceType === 'online' && (
                              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                在线链接
                              </span>
                            )}
                            {row.approved && row.stage === '待生成' && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                <Check className="size-3" />
                                已确认
                              </span>
                            )}
                            {row.stage === '已完成' && row.totalElapsedMs !== undefined && (
                              <span
                                title={
                                  row.analyzeElapsedMs && row.renderElapsedMs
                                    ? `分析 ${formatElapsedDuration(row.analyzeElapsedMs)} + 配音 ${formatElapsedDuration(row.renderElapsedMs)}`
                                    : undefined
                                }
                                className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums"
                              >
                                耗时 {formatElapsedDuration(row.totalElapsedMs)}
                              </span>
                            )}
                            {(row.stage === '待确认' || row.stage === '待生成') && row.analyzeElapsedMs !== undefined && (
                              <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                                分析耗时 {formatElapsedDuration(row.analyzeElapsedMs)}
                              </span>
                            )}
                          </div>
                          <LearningReferenceReceipt receipt={row.learningUsage} />
                          {!!row.result?.reusedCount && <p className="text-xs text-emerald-700">已复用 {row.result.reusedCount} 句配音</p>}
                          {row.detail && row.stage !== '已完成' && (
                            <p className={cn('mt-0.5 text-xs', row.stage === '失败' ? 'text-rose-600' : 'text-slate-500')}>
                              {row.detail}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {row.uncertain && row.jobId && !isRowActive && (
                          <button type="button" className="text-xs text-indigo-600" onClick={()=>void reconnect(row)}>查原任务</button>
                        )}
                        {row.stage === '失败' && !row.sourceId && !row.file && (
                          <label className="cursor-pointer rounded-lg border px-3 py-2 text-xs text-indigo-600">
                            重新选择文件
                            <input type="file" accept="audio/*,video/*" className="hidden" disabled={busy || onlineLoading}
                              onChange={e=>{
                                const file = e.currentTarget.files?.[0];
                                if (file) patch(row.key,{file,fileName:file.name,stage:'待处理',detail:'已重新选择素材',error:'',progress:0});
                              }}/>
                          </label>
                        )}
                        {row.stage === '失败' && !row.planId && (row.sourceId || row.file) && (
                          <button
                            type="button"
                            disabled={busy || onlineLoading}
                            onClick={() => void retryAnalyzeOne(row)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <RefreshCw className="size-3.5" />
                            重新处理
                          </button>
                        )}
                        {row.sentences && row.stage !== '已完成' && (
                          <>
                            {!row.uncertain && !row.approved && row.stage === '待确认' && (
                              <button
                                type="button"
                                disabled={isRowActive}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => markRowApproved(row)}
                              >
                                <Check className="size-3.5" />
                                仅标记已确认
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isRowActive}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                              onClick={() => void confirmAndRenderOne(row)}
                            >
                              {row.stage === '生成中' ? (
                                <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
                              ) : (
                                <Sparkles className="size-3.5" />
                              )}
                              {row.stage === '生成中'
                                ? '正在生成 MP3…'
                                : row.stage === '失败' && row.planId
                                  ? '重新生成 MP3'
                                  : row.approved && row.stage === '待生成'
                                    ? '立即生成 MP3'
                                    : '确认并生成 MP3'}
                            </button>
                          </>
                        )}
                        {row.result && (
                          <a
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                            href={`${row.result.audioUrl}?download=1&filename=${encodeURIComponent(row.result.fileName)}`}
                            download={row.result.fileName}
                          >
                            <Download className="size-3.5" />
                            下载 MP3
                          </a>
                        )}
                        {!busy && !onlineLoading && (row.stage === '待处理' || (row.stage === '失败' && !row.planId)) && (
                          <button
                            type="button"
                            className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30"
                            onClick={() => setRows((old) => old.filter((item) => item.key !== row.key))}
                          >
                            移除
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 单条画心覆盖设置（仅待处理/失败无方案时显示） */}
                    {(row.stage === '待处理' || (row.stage === '失败' && !row.planId)) && (
                      <div className="mt-3 rounded-xl border border-slate-200/70 bg-slate-50/60 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <SlidersHorizontal className="size-3.5 text-slate-400" />
                            画心设置
                          </span>
                          <select
                            aria-label={`${row.fileName} 的画心设置`}
                            value={row.imageMode || 'batch'}
                            disabled={busy}
                            className="h-7 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none transition-colors hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20"
                            onChange={(event) => patch(row.key, { imageMode: event.target.value as Row['imageMode'] })}
                          >
                            <option value="batch">{paintingChanged ? '沿用当前模板画心' : '画面相同（默认）'}</option>
                            <option value="same">画面相同，不传图</option>
                            <option value="custom">为此条单独上传画心</option>
                          </select>
                        </div>
                        {row.imageMode === 'custom' && (
                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <PaintingPicker
                              label="原画心（选填）"
                              file={row.images?.source || null}
                              disabled={busy}
                              historyScope="copy-transfer-source"
                              onChange={(source) => patch(row.key, { images: { source, target: row.images?.target || null } })}
                            />
                            <PaintingPicker
                              label="目标画心（必填）"
                              file={row.images?.target || null}
                              disabled={busy}
                              historyScope="copy-transfer-target"
                              onChange={(target) => patch(row.key, { images: { source: row.images?.source || null, target } })}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* 单条进度条 */}
                    {isRowActive && (
                      <div role="status" aria-live="polite" className="transfer-row-progress">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="text-slate-500">
                            {(() => {
                              const liveElapsedMs =
                                (row.stage === '生成中' ? row.analyzeElapsedMs || 0 : 0) +
                                Math.max(0, now - (row.startedAt || now));
                              return (
                                <>
                                  已用时 {Math.floor(liveElapsedMs / 60000)}分
                                  {String(Math.floor(liveElapsedMs / 1000) % 60).padStart(2, '0')}秒
                                </>
                              );
                            })()}
                          </span>
                          <span className="font-mono font-bold text-indigo-600">{row.progress ?? 0}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-indigo-100/80">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-[width] duration-700"
                            style={{ width: `${Math.max(4, row.progress ?? 0)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* 错误详情 */}
                    {row.error && (
                      <p className="mt-3 rounded-lg border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-700">
                        {row.error}
                      </p>
                    )}

                    {/* 核心成品：仅直接展示生成的 MP3 试听条 */}
                    {row.result && (
                      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                        <span className="shrink-0 text-xs font-semibold text-emerald-800">生成结果试听</span>
                        <audio className="h-8 w-full flex-1" controls src={row.result.audioUrl} />
                      </div>
                    )}

                    {/* 统一可折叠详情区：原素材试听、分轨、画心图、文案核对默认全部折叠 */}
                    {hasCollapsibleDetails && (
                      <div className="mt-3 border-t border-slate-100 pt-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!isDetailsExpanded && row.sentences) patch(row.key, { inspected: true });
                              setExpandedRowKey(prev => prev === row.key ? null : row.key);
                            }}
                            className="inline-flex flex-wrap cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                          >
                            {isDetailsExpanded ? <ChevronUp className="size-4 text-slate-400" /> : <ChevronDown className="size-4 text-slate-400" />}
                            <span>{isDetailsExpanded ? '收起详情' : '展开详情'}</span>
                            {detailSummaryParts.length > 0 && (
                              <span className="font-normal text-slate-400 tabular-nums">
                                （{detailSummaryParts.join(' · ')}）
                              </span>
                            )}
                            {tightSentenceCount > 0 && row.stage !== '已完成' && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 tabular-nums">
                                {tightSentenceCount} 句配音偏紧
                              </span>
                            )}
                          </button>

                          {isDetailsExpanded && row.sentences && changedSentenceCount > 0 && changedSentenceCount < row.sentences.length && (
                            <button
                              type="button"
                              onClick={() => setOnlyChangedByRow((prev) => ({ ...prev, [row.key]: !prev[row.key] }))}
                              className={cn(
                                'cursor-pointer rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors',
                                onlyChanged
                                  ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                              )}
                            >
                              {onlyChanged ? '仅看改动句 ✓' : '只看改动句'}
                            </button>
                          )}
                        </div>

                        {isDetailsExpanded && (
                          <div className="mt-3 space-y-3">
                            {/* 原素材试听 */}
                            {previewUrl && (
                              <div className="flex flex-col gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                                <span className="shrink-0 text-xs font-medium text-slate-600">原素材试听</span>
                                <audio className="h-8 w-full flex-1" controls src={previewUrl} />
                              </div>
                            )}

                            {/* 多说话人分轨试听 */}
                            {row.speakers && row.speakers.length > 1 && (
                              <div className="flex flex-wrap gap-2.5">
                                {row.speakers.map((speaker) => (
                                  <div key={speaker.vocalUrl} className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-xs text-slate-600">
                                    <div className="mb-1 font-medium tabular-nums">
                                      {speaker.label} · {speaker.durationSeconds.toFixed(1)} 秒
                                    </div>
                                    <audio className="h-8 w-52" controls src={speaker.vocalUrl} />
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* 本条使用的画心缩略图 */}
                            {row.reviewImages && (
                              <div className="grid gap-3 md:grid-cols-2">
                                {row.reviewImages.source && <PaintingPicker label="本条原画心" file={row.reviewImages.source} disabled readOnly onChange={() => {}} />}
                                <PaintingPicker label="本条目标画心" file={row.reviewImages.target} disabled readOnly onChange={() => {}} />
                              </div>
                            )}

                            {/* 文案逐句核对 */}
                            {row.sentences && (() => {
                              const indexedSentences = row.sentences.map((sentence, index) => ({
                                sentence,
                                index,
                                changed: sentence.changes.length > 0 || row.revisions?.[index] !== sentence.original,
                              }));
                              const visibleSentences = onlyChanged ? indexedSentences.filter((item) => item.changed) : indexedSentences;

                                return (
                                <div className="space-y-2.5">
                                  {visibleSentences.map(({ sentence, index, changed }) => {
                                    const lengthRisk = assessSentenceLengthRisk(sentence, row.revisions?.[index] || '');
                                    return (
                                    <div
                                      key={index}
                                      className={cn(
                                        'rounded-xl border p-3.5 transition-colors',
                                        lengthRisk.level === 'over'
                                          ? 'border-rose-300 bg-rose-50/35'
                                          : lengthRisk.level === 'tight'
                                            ? 'border-amber-300/90 bg-amber-50/30'
                                            : changed
                                              ? 'border-indigo-200/80 bg-indigo-50/25'
                                              : 'border-slate-200/70 bg-slate-50/40'
                                      )}
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-mono font-medium text-slate-600">
                                            {sentence.start.toFixed(1)}–{sentence.end.toFixed(1)}s
                                          </span>
                                          <span>·</span>
                                          <span>说话人 {sentence.speakerId}</span>
                                          {changed && (
                                            <span className="rounded bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                              已改写
                                            </span>
                                          )}
                                          {lengthRisk.level === 'over' ? (
                                            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                              {lengthRisk.label}
                                            </span>
                                          ) : lengthRisk.level === 'tight' ? (
                                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                              {lengthRisk.label}
                                            </span>
                                          ) : sentence.needsReview ? (
                                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                              需检查时长
                                            </span>
                                          ) : null}
                                        </div>
                                        <span className="text-slate-400">#{index + 1}</span>
                                      </div>

                                      <p className="mt-1.5 text-xs leading-5 text-slate-500">
                                        <span className="mr-1.5 font-medium text-slate-400">原文</span>
                                        {sentence.original}
                                      </p>

                                      <input
                                        className={cn(
                                          'mt-2 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60',
                                          lengthRisk.level === 'over'
                                            ? 'border-rose-300 hover:border-rose-400 focus-visible:border-rose-500 focus-visible:ring-rose-500/20'
                                            : lengthRisk.level === 'tight'
                                              ? 'border-amber-300 hover:border-amber-400 focus-visible:border-amber-500 focus-visible:ring-amber-500/20'
                                              : 'border-slate-200 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:ring-indigo-500/20'
                                        )}
                                        aria-label={`第 ${index + 1} 句新文案`}
                                        data-usage-field="copy_sentence"
                                        value={row.revisions?.[index] || ''}
                                        disabled={isRowActive || row.stage === '已完成'}
                                        onChange={(e) => {
                                          const revisions = [...(row.revisions || [])];
                                          revisions[index] = e.target.value;
                                          patch(row.key, { revisions, confirmation: undefined, humanConfirmed: false, approved: false, stage: '待确认', detail: '文案已修改，请重新确认' });
                                        }}
                                      />

                                      {lengthRisk.level !== 'ok' && (
                                        <p
                                          className={cn(
                                            'mt-1.5 flex items-center gap-1 text-[11px] font-medium',
                                            lengthRisk.level === 'over' ? 'text-rose-600' : 'text-amber-700'
                                          )}
                                        >
                                          <AlertCircle className="size-3.5 shrink-0" />
                                          <span>{lengthRisk.hint}</span>
                                        </p>
                                      )}

                                      {sentence.changes.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                          {sentence.changes.map((change, cIdx) => (
                                            <span
                                              key={cIdx}
                                              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-700 ring-1 ring-indigo-200/70"
                                            >
                                              <span className="text-slate-400 line-through">{change.from}</span>
                                              <ArrowRight className="size-3 text-indigo-500" />
                                              <span className="font-medium text-indigo-700">{change.to}</span>
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
