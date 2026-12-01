import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  ImagePlus,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
} from 'lucide-react';
import HomeBackButton from '@/src/components/HomeBackButton';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import CreativeSubNav from '@/src/components/CreativeSubNav';
import { resolveCpExtract, type DouyinDownloadCandidate, type DouyinResolveResult } from '@/src/lib/douyin';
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
  key: string;
  file?: File;
  fileName: string;
  sourceType?: 'local' | 'online';
  stage: '待处理' | '上传中' | '分析中' | '待确认' | '待生成' | '生成中' | '已完成' | '失败';
  sourceId?: string;
  sourceUrl?: string;
  planId?: string;
  sentences?: Sentence[];
  speakers?: { speakerId: string | number; label: string; vocalUrl: string; durationSeconds: number }[];
  revisions?: string[];
  needsReview?: boolean;
  approved?: boolean;
  result?: { outputId: string; audioUrl: string; fileName: string };
  error?: string;
  detail?: string;
  progress?: number;
  startedAt?: number;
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
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled: boolean;
  readOnly?: boolean;
}) {
  const [preview, setPreview] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [note, setNote] = useState('');
  const [pickError, setPickError] = useState('');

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
      } catch (err) {
        setPickError(err instanceof Error ? err.message : '图片压缩失败，请重试');
      } finally {
        setCompressing(false);
      }
      return;
    }
    onChange(selected);
  }

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-amber-200/70 bg-white p-2.5">
      {preview ? (
        <img src={preview} alt={`${label}预览`} className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-black/[0.06]" />
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-amber-500/[0.09] text-amber-600">
          {compressing ? <LoaderCircle className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-800">{label}</p>
        <p className="mt-0.5 truncate text-xs text-slate-400">
          {compressing ? '图片超过 10MB，正在自动压缩…' : file ? `${file.name} (${formatFileSize(file.size)})` : '未选择（大于 10MB 自动压缩）'}
        </p>
        {note && <p className="mt-0.5 text-[11px] font-medium text-emerald-700">{note}</p>}
        {pickError && <p className="mt-0.5 text-[11px] font-medium text-red-600">{pickError}</p>}
      </div>
      {!readOnly && file && (
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => void handleFileSelect(null)}
          className="text-xs text-slate-400 transition-colors hover:text-red-600 disabled:opacity-40"
        >
          移除
        </button>
      )}
      {!readOnly && (
        <label className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100/80">
          选择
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
  );
}

function MiniThumb({ file, label }: { file: File; label: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  if (!url) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/80 bg-white px-2 py-1 text-[11px] font-medium text-amber-900">
      <img src={url} alt={label} className="size-5 rounded object-cover ring-1 ring-black/10" />
      {label}
    </span>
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

async function waitForJob(jobId: string, onUpdate: (stage: string, percent: number) => void) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const job = await parseResponse(await fetch(`/api/copy-transfer/job/${encodeURIComponent(jobId)}`, { credentials: 'include' }));
    onUpdate(String(job.stage || '排队等待'), Number(job.percent || 0));
    if (job.status === 'completed') return job.result;
    if (job.status === 'failed') throw new Error(job.error || '任务失败');
  }
}

function uploadFile(file: File, onProgress: (percent: number) => void): Promise<{ sourceId: string; url?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', '/api/copy-transfer/source');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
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

export default function CopyTransferPage({ onBack, onNavigate, onSwitchToVideo, onSwitchToClip, onSwitchToCopy, onSwitchToVoiceTransfer }: Props) {
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string>('');
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [profile, setProfile] = useState<Profile>(() => {
    try { return normalizeProfile(JSON.parse(localStorage.getItem('copy-transfer-profile') || '{}')); }
    catch { return emptyProfile(); }
  });
  const [sourceMode, setSourceMode] = useState<SourceInputMode>('upload');
  const [linkInput, setLinkInput] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineProgress, setOnlineProgress] = useState<OnlineLoadProgress | null>(null);
  const [onlineElapsedSeconds, setOnlineElapsedSeconds] = useState(0);

  const [rows, setRows] = useState<Row[]>([]);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState('');
  const [archive, setArchive] = useState<{ archiveUrl: string; fileName: string } | null>(null);
  const [paintingChanged, setPaintingChanged] = useState<boolean>(false);
  const [batchImages, setBatchImages] = useState<PaintingImages>({ source: null, target: null });
  const [requireConfirm, setRequireConfirm] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('copy-transfer-require-confirm');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const patch = (key: string, update: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...update } : row));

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
        if (list.length > 0) {
          let preferredId = '';
          try { preferredId = localStorage.getItem('copy-transfer-active-template-id') || ''; } catch {}
          const initial = list.find((item) => item.id === preferredId) || list[list.length - 1];
          await hydrateTemplate(initial, { announce: false });
          if (migratedCount > 0 && !cancelled) {
            setMessage(`已将本机原有的 ${migratedCount} 个旧模板自动同步到团队模板库`);
          }
        } else {
          setEditorOpen(true);
        }
      } catch {
        if (!cancelled) {
          setTemplatesLoaded(true);
          setEditorOpen(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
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
              key: crypto.randomUUID(),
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

  async function analyzeOne(row: Row, currentProfile: Profile, shouldRequireConfirm: boolean) {
    try {
      const images = row.imageMode === 'same' ? null : row.imageMode === 'custom' ? row.images : paintingChanged ? batchImages : null;
      if (row.imageMode === 'custom' && !images?.target) throw new Error('请上传这条素材的目标画心图片');
      if (images && !images.target) throw new Error('画面不同时，请上传目标画心图片');
      const painting = images?.target ? {
        target: await imageDataUrl(images.target),
        ...(images.source ? { source: await imageDataUrl(images.source) } : {}),
      } : undefined;
      let sourceId = row.sourceId;
      let sourceUrl = row.sourceUrl;
      if (!sourceId) {
        if (!row.file) throw new Error('缺少本地素材文件，请重新添加');
        patch(row.key, { stage: '上传中', detail: '上传本地素材', progress: 0, startedAt: Date.now(), error: '' });
        const source = await uploadFile(row.file, (percent) => patch(row.key, { detail: percent === 100 ? '上传完成，服务端正在校验音轨' : `上传本地素材 · ${percent}%`, progress: percent }));
        sourceId = source.sourceId;
        sourceUrl = source.url || `/uploads/${source.sourceId}_vt_source`;
        patch(row.key, { sourceId, sourceUrl });
      }
      patch(row.key, { stage: '分析中', detail: '进入分析队列', progress: 0, startedAt: Date.now(), error: '' });
      const task = await parseResponse(await fetch('/api/copy-transfer/analyze', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId, profile: currentProfile, painting }),
      }));
      const plan = await waitForJob(task.jobId, (detail, progress) => patch(row.key, { detail, progress }));
      const pauseForReview = shouldRequireConfirm;
      const reviewedRow: Row = {
        ...row, sourceId, sourceUrl, planId: plan.planId, sentences: plan.sentences, speakers: plan.speakers,
        revisions: plan.sentences.map((s: Sentence) => s.revised), needsReview: pauseForReview,
        approved: !pauseForReview, stage: pauseForReview ? '待确认' : '待生成', detail: pauseForReview ? '等待试听并核对文案' : '文案分析完成，自动生成 MP3', progress: 100,
      };
      patch(row.key, {
        planId: plan.planId, sentences: plan.sentences, speakers: plan.speakers, revisions: plan.sentences.map((s: Sentence) => s.revised), reviewImages: images?.target ? images : undefined,
        needsReview: pauseForReview, stage: pauseForReview ? '待确认' : '待生成', approved: !pauseForReview, detail: pauseForReview ? '等待试听并核对文案' : '文案分析完成，自动生成 MP3', progress: 100,
      });
      if (!pauseForReview) await renderOne(reviewedRow);
    } catch (error) {
      patch(row.key, { stage: '失败', detail: '处理遇到问题', error: error instanceof Error ? error.message : '分析失败' });
    }
  }

  async function analyzeAll() {
    if (busy || onlineLoading || !profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) { setMessage('请先填写原产品和目标产品的名称、使用方式'); return; }
    if (paintingChanged && !batchImages.target && rows.some((row) => row.stage === '待处理' && (!row.imageMode || row.imageMode === 'batch'))) { setMessage('画面不同时，请先上传本批次的目标画心，或为每条素材单独设置'); return; }
    setBusy(true);
    setMessage(
      requireConfirm
        ? '同时处理最多 2 条；一条等待人声分离时，另一条继续。分析完成后请核对文案。请保持页面打开。'
        : '同时处理最多 2 条；一条等待人声分离时，另一条继续。完成后自动生成 MP3，请保持页面打开。'
    );
    try {
      // Two bounded workers: a remote separation that waits for its result
      // leaves the other worker free to process the next file.
      let nextIndex = 0;
      const processNext = async () => {
        while (nextIndex < rows.length) {
          const row = rows[nextIndex++];
          if (row.stage === '待处理') {
            await analyzeOne(row, profile, requireConfirm);
          } else if (row.stage === '失败' && row.planId && row.revisions) {
            // Analysis already succeeded; only retry MP3 synthesis without re-charging ASR/LLM.
            await renderOne({ ...row, approved: true });
          } else if (!requireConfirm && (row.stage === '待确认' || row.stage === '待生成') && row.planId && row.revisions) {
            await renderOne({ ...row, approved: true });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, rows.length) }, () => processNext()));
    } finally { setBusy(false); }
  }

  async function renderOne(row: Row) {
    if (!row.planId || !row.revisions) return;
    patch(row.key, { approved: true, stage: '生成中', detail: '准备阿里云配音', progress: 0, startedAt: Date.now(), error: '' });
    try {
      const task = await parseResponse(await fetch('/api/copy-transfer/render', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: row.planId, revisions: row.revisions }),
      }));
      const result = await waitForJob(task.jobId, (detail, progress) => patch(row.key, { detail, progress }));
      patch(row.key, { result, approved: true, stage: '已完成', detail: 'MP3 已就绪', progress: 100 });
    } catch (error) {
      patch(row.key, { stage: '失败', detail: '音频生成遇到问题', error: error instanceof Error ? error.message : '生成失败' });
    }
  }

  async function retryAnalyzeOne(row: Row) {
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
    if (busy || onlineLoading || !row.planId || !row.revisions) return;
    setBusy(true);
    setMessage(`已确认「${row.fileName}」的文案，正在生成 MP3…`);
    try {
      await renderOne({ ...row, approved: true });
    } finally {
      setBusy(false);
    }
  }

  function markRowApproved(row: Row) {
    if (busy || onlineLoading) return;
    patch(row.key, {
      approved: true,
      stage: '待生成',
      detail: '已确认文案，点击“生成已确认的 MP3”或下方按钮即可生成',
      error: '',
    });
    setMessage(`已确认「${row.fileName}」的文案，可点击上方“生成已确认的 MP3”批量生成，或直接点击该条的“立即生成 MP3”。`);
  }

  async function renderAll() {
    if (busy || onlineLoading) return;
    setBusy(true);
    setMessage('正在按顺序生成音频。请保持页面打开。');
    try {
      for (const row of rows.filter((item) => item.planId && item.approved && item.stage !== '已完成')) await renderOne(row);
    } finally { setBusy(false); }
  }

  async function downloadAll() {
    if (busy || onlineLoading) return;
    setBusy(true);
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
    finally { setBusy(false); }
  }

  const sourceFieldInput =
    'w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-200/60 disabled:opacity-60';
  const targetFieldInput =
    'w-full rounded-xl border border-amber-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-500 focus:ring-4 focus:ring-amber-500/15 disabled:opacity-60';
  const input =
    'w-full rounded-xl border border-slate-200/90 bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400 focus:bg-white focus:ring-4 focus:ring-amber-500/10 disabled:opacity-60';
  const activeRows = rows.filter((row) => ['上传中', '分析中', '生成中'].includes(row.stage));
  const activeRow = activeRows[0];
  const doneCount = rows.filter((row) => row.stage === '已完成').length;
  const reviewCount = rows.filter((row) => row.stage === '待确认').length;
  const failedCount = rows.filter((row) => row.stage === '失败').length;

  async function saveTemplate() {
    if (templateSaving || busy || onlineLoading) return;
    if (!profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) {
      setMessage('先填写两边的产品名称与使用方式');
      return;
    }
    if (paintingChanged && !batchImages.target) {
      setMessage('勾选了“画心内容有变化”时，请先上传目标产品画心图片');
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
        setEditorOpen(true);
        setMessage(`已删除模板「${removedLabel}」`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '删除模板失败');
    } finally {
      setTemplateSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa] text-slate-900">
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-white/85 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="creative" onNavigate={onNavigate} />
          <CreativeSubNav
            current="copy-transfer"
            onSwitchVideo={onSwitchToVideo}
            onSwitchClip={onSwitchToClip}
            onSwitchCopy={onSwitchToCopy}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer}
            onSwitchCopyTransfer={() => {}}
          />
        </div>
        <div className="hidden items-center gap-2.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 sm:flex">
          {activeRow && (
            <span className="flex items-center gap-1.5 font-semibold text-amber-700">
              <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
              {activeRow.stage}
            </span>
          )}
          <span className="tabular-nums">已完成 {doneCount}/{rows.length}</span>
          {reviewCount > 0 && <span className="font-semibold text-orange-700">待确认 {reviewCount}</span>}
          {failedCount > 0 && <span className="font-semibold text-red-600">失败 {failedCount}</span>}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[74rem] flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 极简页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/[0.12] text-amber-600">
              <FileAudio className="size-5" strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-[-0.025em] text-slate-900">文案转移</h1>
              <p className="text-xs text-slate-500">对照产品信息，局部改文案并生成 MP3</p>
            </div>
          </div>
        </div>

        {/* 当前使用模板显眼横幅 + 可折叠配置区 */}
        <section className="overflow-hidden rounded-[22px] border border-amber-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)]">
          {/* 顶部常驻：当前模板显眼展示条 */}
          <div className="bg-gradient-to-r from-amber-50/90 via-white to-amber-50/40 p-4 sm:px-6 sm:py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white shadow-2xs">
                    当前模板
                  </span>
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                    团队同步
                  </span>
                  {!templatesLoaded ? (
                    <span className="text-sm font-medium text-slate-400">正在加载团队模板…</span>
                  ) : activeTemplateLabel ? (
                    <h2 className="truncate text-base font-bold tracking-[-0.02em] text-slate-950 sm:text-lg">
                      {activeTemplateLabel}
                    </h2>
                  ) : profile.source.name.trim() && profile.target.name.trim() ? (
                    <h2 className="truncate text-base font-bold tracking-[-0.02em] text-amber-900 sm:text-lg">
                      {profile.source.name.trim()} → {profile.target.name.trim()}
                      <span className="ml-2 text-xs font-medium text-amber-600">（未保存）</span>
                    </h2>
                  ) : (
                    <h2 className="text-base font-bold text-slate-500 sm:text-lg">
                      尚未选择模板，请先新建或选择一个模板
                    </h2>
                  )}
                </div>

                {/* 模板摘要 + 画心缩略图一眼确认 */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  {profile.source.usage.trim() || profile.target.usage.trim() ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100/90 px-2.5 py-1 font-medium text-slate-700">
                      {profile.source.usage.trim() || '原用法'} → {profile.target.usage.trim() || '目标用法'}
                    </span>
                  ) : null}

                  {paintingChanged ? (
                    <>
                      {batchImages.source && <MiniThumb file={batchImages.source} label="原画心" />}
                      {batchImages.target ? (
                        <MiniThumb file={batchImages.target} label="目标画心" />
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700">
                          待上传目标画心
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center rounded-lg bg-slate-100/80 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                      画面相同（不传图）
                    </span>
                  )}
                </div>
              </div>

              {/* 右侧模板切换与操作按钮 */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {templates.length > 0 && (
                  <select
                    aria-label="切换已保存模板"
                    className="h-9 max-w-[230px] rounded-xl border border-amber-300/90 bg-white px-3 text-xs font-semibold text-slate-800 outline-none transition-colors focus:border-amber-500 focus:ring-4 focus:ring-amber-500/15 disabled:opacity-50"
                    value={activeTemplateId}
                    disabled={busy || onlineLoading || templateSaving}
                    onChange={(e) => {
                      if (e.target.value) void applySavedTemplate(e.target.value);
                    }}
                  >
                    {!activeTemplateId && <option value="">切换团队模板…</option>}
                    {templates.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.hasImages ? `${item.label}（含画心图）` : item.label}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  disabled={busy || onlineLoading}
                  onClick={() => setEditorOpen((open) => !open)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50/70 hover:text-amber-800 disabled:opacity-50"
                >
                  {editorOpen ? <ChevronUp className="size-3.5" /> : <Pencil className="size-3.5" />}
                  {editorOpen ? '收起配置' : '编辑模板'}
                </button>

                <button
                  type="button"
                  disabled={busy || onlineLoading}
                  onClick={startNewTemplate}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white shadow-[0_6px_16px_-8px_rgba(217,119,6,0.65)] transition-colors hover:bg-amber-700 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  新建模板
                </button>
              </div>
            </div>
          </div>

          {/* 折叠展开区：产品信息对照 + 画心内容配置 */}
          {editorOpen && (
            <div className="border-t border-amber-100 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {activeTemplateLabel ? `编辑模板：${activeTemplateLabel}` : '新建模板配置'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">原产品与目标产品逐项对应；保存后自动折叠，下次直接选择使用</p>
                </div>
              </div>

              <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                {/* 左侧独立面板：原产品 */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75">
                  <div className="bg-slate-800 px-5 py-3 text-center">
                    <h4 className="text-sm font-bold tracking-wide text-white">原产品</h4>
                  </div>
                  <div className="space-y-3 p-4 sm:p-5">
                    {fields.map(({ key, label, sourceHint }) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
                        <input
                          className={sourceFieldInput}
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
                  <span className="flex size-9 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-600 shadow-2xs">
                    <ArrowRight className="size-4" strokeWidth={2.2} />
                  </span>
                </div>

                {/* 右侧独立面板：目标产品 */}
                <div className="overflow-hidden rounded-2xl border border-amber-200/90 bg-amber-50/45">
                  <div className="bg-amber-600 px-5 py-3 text-center">
                    <h4 className="text-sm font-bold tracking-wide text-white">目标产品</h4>
                  </div>
                  <div className="space-y-3 p-4 sm:p-5">
                    {fields.map(({ key, label, targetHint }) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-xs font-semibold text-amber-900/80">{label}</span>
                        <input
                          className={targetFieldInput}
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

              <label className="mt-4 block text-xs font-semibold text-slate-600">
                额外调整要求 <span className="font-normal text-slate-400">（可选）</span>
                <textarea
                  className={`${input} mt-1.5 min-h-[68px] resize-y`}
                  value={profile.instructions}
                  placeholder="例如：保留曾国藩的故事和寓意，只调整产品表述"
                  disabled={busy}
                  onChange={(e) => setProfile((value) => ({ ...value, instructions: e.target.value }))}
                />
              </label>

              {/* 画心内容配置（一并保存在模板内） */}
              <div className="mt-5 rounded-2xl border border-slate-200/80 bg-[#f8f9fb] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">画心内容（将随模板一并保存）</h4>
                    <p className="mt-0.5 text-xs text-slate-500">默认画面相同；只有画心内容不同，才需要上传 1 张或 2 张图片（超过 10MB 自动压缩）</p>
                  </div>
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      paintingChanged
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={paintingChanged}
                      disabled={busy}
                      onChange={(event) => setPaintingChanged(event.target.checked)}
                      className="size-3.5 accent-amber-600"
                    />
                    画心内容有变化
                  </label>
                </div>
                {paintingChanged && (
                  <div className="mt-3 rounded-xl border border-amber-200/70 bg-amber-50/40 p-3.5">
                    <p className="mb-2.5 text-xs text-amber-900/80">以下图片默认用于本模板；原画心选传，目标画心必传，大图会自动压缩至 10MB 以内。</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <PaintingPicker label="原产品画心（选填）" file={batchImages.source} disabled={busy} onChange={(source) => setBatchImages((images) => ({ ...images, source }))} />
                      <PaintingPicker label="目标产品画心（必填）" file={batchImages.target} disabled={busy} onChange={(target) => setBatchImages((images) => ({ ...images, target }))} />
                    </div>
                  </div>
                )}
              </div>

              {/* 编辑器底部操作栏 */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div>
                  {activeTemplateLabel && (
                    <button
                      type="button"
                      disabled={busy || onlineLoading}
                      onClick={() => void deleteActiveTemplate()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50/70 px-3 text-xs font-medium text-red-600 transition-colors hover:bg-red-100/80 disabled:opacity-40"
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
                    className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40"
                  >
                    收起
                  </button>
                  <button
                    type="button"
                    disabled={busy || onlineLoading || templateSaving}
                    onClick={() => void saveTemplate()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-600 px-5 text-xs font-semibold text-white shadow-[0_6px_16px_-8px_rgba(217,119,6,0.65)] transition-colors hover:bg-amber-700 disabled:opacity-40"
                  >
                    {templateSaving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    {templateSaving ? '正在同步保存…' : '保存模板并使用'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 上传与处理 */}
        <section className="rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">上传与处理</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {requireConfirm
                  ? '支持本地上传或在线解析；当前已开启人工确认，分析完成后会停下供你核对文案'
                  : '支持本地上传或在线解析；已关闭人工确认，分析完成后将全自动生成 MP3'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                  requireConfirm
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                )}
              >
                <input
                  type="checkbox"
                  checked={requireConfirm}
                  disabled={busy || onlineLoading}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setRequireConfirm(checked);
                    try {
                      localStorage.setItem('copy-transfer-require-confirm', String(checked));
                    } catch {}
                  }}
                  className="size-3.5 accent-amber-600"
                />
                {requireConfirm ? '生成前需确认文案' : '全自动生成（跳过确认）'}
              </label>
              <span className="text-xs text-slate-400 tabular-nums">
                {rows.length} 条素材 · {doneCount} 条完成
                {reviewCount > 0 && <span className="font-medium text-orange-600"> · {reviewCount} 条待确认</span>}
                {failedCount > 0 && <span className="font-semibold text-red-600"> · {failedCount} 条失败</span>}
              </span>
            </div>
          </div>

          {/* 来源切换：本地上传 / 在线链接解析 */}
          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/50">
            <div className="grid grid-cols-2 border-b border-slate-200/80 bg-gradient-to-r from-slate-100 via-white to-slate-100 p-1">
              <button
                type="button"
                disabled={busy || onlineLoading}
                onClick={() => setSourceMode('upload')}
                className={cn(
                  'flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition',
                  sourceMode === 'upload'
                    ? 'border-amber-200 bg-white text-amber-800 shadow-2xs'
                    : 'border-transparent text-slate-500 hover:bg-white/60 hover:text-slate-800'
                )}
              >
                <Upload className="size-3.5" />
                本地上传音视频
              </button>
              <button
                type="button"
                disabled={busy || onlineLoading}
                onClick={() => setSourceMode('link')}
                className={cn(
                  'flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition',
                  sourceMode === 'link'
                    ? 'border-cyan-200 bg-white text-cyan-700 shadow-2xs'
                    : 'border-transparent text-slate-500 hover:bg-white/60 hover:text-slate-800'
                )}
              >
                <Link2 className="size-3.5" />
                在线链接解析
              </button>
            </div>

            {sourceMode === 'upload' ? (
              <div className="flex flex-wrap items-center gap-2.5 p-4">
                <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-4 text-xs font-semibold text-amber-800 transition-colors hover:border-amber-400 hover:bg-amber-100/70">
                  <Upload className="size-3.5" />
                  添加本地音视频
                  <input
                    hidden
                    type="file"
                    multiple
                    accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.mov"
                    disabled={busy || onlineLoading}
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []).filter(
                        (file) => file.type.startsWith('audio/') || file.type.startsWith('video/') || /\.(mp3|wav|m4a|mp4|mov)$/i.test(file.name)
                      );
                      setRows((old) => [
                        ...old,
                        ...files.map((file) => ({
                          key: crypto.randomUUID(),
                          file,
                          fileName: file.name,
                          sourceType: 'local' as const,
                          stage: '待处理' as const,
                        })),
                      ]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <span className="text-xs text-slate-400">支持多选 MP4、MOV、MP3、WAV、M4A</span>
              </div>
            ) : (
              <div className="p-4">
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
                        placeholder={'支持批量粘贴多条链接，每行一条（支持抖音、快手、微信视频号链接或分享文案）\n例如：\nhttps://v.douyin.com/xxxx1/\nhttps://v.douyin.com/xxxx2/'}
                        className="min-h-[84px] w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium leading-5 text-slate-900 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100 disabled:opacity-60"
                      />
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-400">
                          {linkCount > 0 ? `已识别 ${linkCount} 条链接 · 将逐条解析并加入下方队列` : '每行粘贴一条链接，可一次性批量解析加入队列'}
                        </span>
                        <button
                          type="button"
                          disabled={busy || onlineLoading || linkCount === 0}
                          onClick={() => void parseAndAddOnlineVideos()}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-sky-600 px-4 text-xs font-semibold text-white transition hover:from-cyan-700 hover:to-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {onlineLoading ? <LoaderCircle className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}
                          {onlineLoading
                            ? '批量解析载入中…'
                            : linkCount > 1
                              ? `批量解析并加入队列（${linkCount} 条）`
                              : '解析并加入队列'}
                        </button>
                      </div>
                    </>
                  );
                })()}

                {onlineLoading && onlineProgress && (
                  <div
                    className="mt-3 rounded-xl border border-cyan-200/80 bg-gradient-to-br from-cyan-50 via-white to-sky-50 p-3 text-slate-700"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <LoaderCircle className="size-3.5 shrink-0 animate-spin text-cyan-600" />
                        <span className="truncate text-xs font-semibold text-slate-800">{onlineProgress.message}</span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold text-cyan-700">
                        {Math.round(onlineProgress.percent)}% · {onlineElapsedSeconds}s
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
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
                              'rounded-lg border px-1.5 py-1 text-center text-[10px] font-semibold',
                              done
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : active
                                  ? 'border-cyan-300 bg-cyan-100/80 text-cyan-800'
                                  : 'border-slate-200 bg-white/80 text-slate-400'
                            )}
                          >
                            {done ? '✓ ' : active ? '● ' : ''}
                            {label}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-cyan-100/80">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-500 transition-[width] duration-500"
                        style={{ width: `${onlineProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={
                busy ||
                onlineLoading ||
                !rows.some(
                  (row) =>
                    row.stage === '待处理' ||
                    (row.stage === '失败' && Boolean(row.planId)) ||
                    (!requireConfirm && (row.stage === '待确认' || row.stage === '待生成') && Boolean(row.planId))
                )
              }
              onClick={analyzeAll}
              className="h-10 rounded-xl bg-amber-600 px-5 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(217,119,6,0.5)] transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              开始批量处理
            </button>

            <button
              type="button"
              disabled={busy || onlineLoading || !rows.some((row) => row.approved && row.planId && row.stage !== '已完成')}
              onClick={renderAll}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:border-amber-200 hover:bg-amber-50/50 hover:text-amber-800 disabled:opacity-40"
            >
              生成已确认的 MP3
            </button>

            <button
              type="button"
              disabled={busy || onlineLoading || !rows.some((row) => row.result)}
              onClick={downloadAll}
              className="h-10 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100/80 disabled:opacity-40"
            >
              打包已完成音频
            </button>

            {archive && (
              <a
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-700"
                href={archive.archiveUrl}
                download={archive.fileName}
              >
                <Download className="size-3.5" />
                下载 MP3 合集
              </a>
            )}
          </div>

          {activeRows.map((row) => (
            <div key={row.key} role="status" aria-live="polite" className="relative mt-4 overflow-hidden rounded-2xl border border-amber-200/80 bg-amber-50/55 p-4">
              <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-amber-300/30 to-transparent" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-amber-600 shadow-2xs ring-1 ring-amber-200/70">
                    <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {row.stage} · {row.fileName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {row.detail || '正在准备'} · 已用时 {Math.floor(Math.max(0, now - (row.startedAt || now)) / 60000)}分
                      {String(Math.floor(Math.max(0, now - (row.startedAt || now)) / 1000) % 60).padStart(2, '0')}秒
                    </p>
                  </div>
                </div>
                <span className="font-mono text-lg font-bold tabular-nums text-amber-700">{row.progress ?? 0}%</span>
              </div>
              <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-amber-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-[width] duration-700"
                  style={{ width: `${row.progress ?? 0}%` }}
                />
              </div>
            </div>
          ))}

          {!activeRow && message && (
            <p className="mt-4 rounded-xl border border-amber-200/70 bg-amber-50/60 px-4 py-2.5 text-xs font-medium text-amber-900">{message}</p>
          )}

          <p className="mt-4 text-xs text-slate-400">
            单条最长 3 分钟；临时音轨保留约 2 小时，页面关闭会停止后续排队任务。
          </p>
        </section>

        {/* 素材队列与文案核对 */}
        {rows.length > 0 && (
          <div className="space-y-4">
            <h2 className="px-1 text-[15px] font-semibold tracking-[-0.015em] text-slate-900">素材队列与文案核对</h2>
            {rows.map((row) => {
              const isRowActive = ['上传中', '分析中', '生成中'].includes(row.stage);
              const previewUrl = row.sourceUrl || (row.sourceId ? `/uploads/${row.sourceId}_vt_source` : '');
              return (
                <article
                  key={row.key}
                  className={`overflow-hidden rounded-[22px] border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] transition-colors sm:p-6 ${
                    isRowActive ? 'border-amber-300' : 'border-black/[0.06]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                          row.stage === '已完成' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {row.stage === '已完成' ? <CheckCircle2 className="size-4" /> : <FileAudio className="size-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-slate-900">{row.fileName}</h3>
                          {row.sourceType === 'online' && (
                            <span className="shrink-0 rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-semibold text-cyan-700">
                              在线解析
                            </span>
                          )}
                          {row.approved && row.stage === '待生成' && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <Check className="size-3" />
                              已确认
                            </span>
                          )}
                        </div>
                        <p
                          className={`mt-0.5 text-xs ${
                            row.stage === '失败' ? 'text-red-600' : row.stage === '待确认' ? 'text-amber-700' : 'text-slate-500'
                          }`}
                        >
                          {row.stage}
                          {row.detail ? ` · ${row.detail}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {row.stage === '失败' && !row.planId && (
                        <button
                          type="button"
                          disabled={busy || onlineLoading}
                          onClick={() => void retryAnalyzeOne(row)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_-8px_rgba(217,119,6,0.65)] transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <RefreshCw className="size-3.5" />
                          重新处理这条
                        </button>
                      )}
                      {row.result && (
                        <a
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700"
                          href={row.result.audioUrl}
                          download={row.result.fileName}
                        >
                          <Download className="size-3.5" />
                          下载 MP3
                        </a>
                      )}
                      {!busy && !onlineLoading && (row.stage === '待处理' || (row.stage === '失败' && !row.planId)) && (
                        <button
                          type="button"
                          className="text-xs font-medium text-slate-400 transition-colors hover:text-red-600"
                          onClick={() => setRows((old) => old.filter((item) => item.key !== row.key))}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  </div>

                  {(row.stage === '待处理' || (row.stage === '失败' && !row.planId)) && (
                    <div className="mt-4 rounded-2xl border border-amber-100 bg-amber-50/35 p-3.5">
                      <label className="text-xs font-medium text-slate-600">
                        这条素材的画心
                        <select
                          value={row.imageMode || 'batch'}
                          disabled={busy}
                          className="ml-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none"
                          onChange={(event) => patch(row.key, { imageMode: event.target.value as Row['imageMode'] })}
                        >
                          <option value="batch">{paintingChanged ? '沿用本批次图片' : '画面相同（默认）'}</option>
                          <option value="same">画面相同，不传图</option>
                          <option value="custom">单独上传图片</option>
                        </select>
                      </label>
                      {row.imageMode === 'custom' && (
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <PaintingPicker
                            label="原画心（选填）"
                            file={row.images?.source || null}
                            disabled={busy}
                            onChange={(source) => patch(row.key, { images: { source, target: row.images?.target || null } })}
                          />
                          <PaintingPicker
                            label="目标画心（必填）"
                            file={row.images?.target || null}
                            disabled={busy}
                            onChange={(target) => patch(row.key, { images: { source: row.images?.source || null, target } })}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {isRowActive && (
                    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-amber-100">
                      <div className="h-full rounded-full bg-amber-500 transition-[width] duration-700" style={{ width: `${row.progress ?? 0}%` }} />
                    </div>
                  )}

                  {row.error && <p className="mt-3 text-xs font-medium text-red-600">{row.error}</p>}

                  {row.result && (
                    <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3">
                      <div className="mb-1.5 text-xs font-semibold text-emerald-800">生成的 MP3 试听</div>
                      <audio className="h-9 w-full" controls src={row.result.audioUrl} />
                    </div>
                  )}

                  {previewUrl && (
                    <label className="mt-3 block text-xs text-slate-500">
                      原素材试听
                      <audio className="mt-1 h-8 w-full max-w-sm" controls src={previewUrl} />
                    </label>
                  )}

                  {row.speakers && row.speakers.length > 1 && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {row.speakers.map((speaker) => (
                        <label key={speaker.vocalUrl} className="text-xs text-slate-600">
                          {speaker.label} · {speaker.durationSeconds.toFixed(1)} 秒
                          <audio className="mt-1 h-8 w-52" controls src={speaker.vocalUrl} />
                        </label>
                      ))}
                    </div>
                  )}

                  {row.reviewImages && (
                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                      {row.reviewImages.source && <PaintingPicker label="本条原画心" file={row.reviewImages.source} disabled readOnly onChange={() => {}} />}
                      <PaintingPicker label="本条目标画心" file={row.reviewImages.target} disabled readOnly onChange={() => {}} />
                    </div>
                  )}

                  {row.sentences && (() => {
                    const isExpanded = Boolean(expandedRows[row.key]);
                    const changedSentenceCount = row.sentences.filter(
                      (sentence, idx) => sentence.changes.length > 0 || row.revisions?.[idx] !== sentence.original
                    ).length;
                    return (
                      <div className="mt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-[#f8f9fb] px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedRows((prev) => ({ ...prev, [row.key]: !prev[row.key] }))}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 transition-colors hover:text-amber-700"
                          >
                            {isExpanded ? <ChevronUp className="size-4 text-slate-500" /> : <ChevronDown className="size-4 text-slate-500" />}
                            {isExpanded ? '收起文案修改记录' : '展开文案修改记录'}
                            <span className="font-normal text-slate-400">
                              （共 {row.sentences.length} 句 · 改动 {changedSentenceCount} 句）
                            </span>
                          </button>

                          {row.stage !== '已完成' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={busy || onlineLoading}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_-8px_rgba(217,119,6,0.65)] transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => void confirmAndRenderOne(row)}
                              >
                                {row.stage === '生成中' ? (
                                  <LoaderCircle className="size-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="size-3.5" />
                                )}
                                {row.stage === '生成中'
                                  ? '正在生成 MP3…'
                                  : row.stage === '失败' && row.planId
                                    ? '重新生成这条 MP3'
                                    : row.approved && row.stage === '待生成'
                                      ? '立即生成这条 MP3'
                                      : '确认文案并生成 MP3'}
                              </button>

                              {!row.approved && row.stage === '待确认' && (
                                <button
                                  type="button"
                                  disabled={busy || onlineLoading}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-emerald-200 hover:bg-emerald-50/50 hover:text-emerald-700 disabled:opacity-40"
                                  onClick={() => markRowApproved(row)}
                                >
                                  <Check className="size-3.5" />
                                  仅标记已确认
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="mt-3 space-y-3">
                            {row.sentences.map((sentence, index) => {
                              const changed = sentence.changes.length > 0 || row.revisions?.[index] !== sentence.original;
                              return (
                                <div
                                  key={index}
                                  className={`rounded-2xl border p-4 text-sm ${
                                    changed ? 'border-amber-200/80 bg-amber-50/45' : 'border-black/[0.05] bg-[#f8f9fb]'
                                  }`}
                                >
                                  <p className="text-xs text-slate-500">
                                    {sentence.start.toFixed(1)}–{sentence.end.toFixed(1)} 秒 · 说话人 {sentence.speakerId}
                                    {sentence.needsReview ? ' · 需检查长度' : ''}
                                  </p>
                                  <p className="mt-1.5 text-xs leading-5 text-slate-500">原文：{sentence.original}</p>
                                  <input
                                    className="mt-2 w-full rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-amber-400 focus:ring-4 focus:ring-amber-500/10 disabled:opacity-60"
                                    aria-label={`第 ${index + 1} 句新文案`}
                                    value={row.revisions?.[index] || ''}
                                    disabled={busy || row.stage === '已完成'}
                                    onChange={(e) => {
                                      const revisions = [...(row.revisions || [])];
                                      revisions[index] = e.target.value;
                                      patch(row.key, { revisions, approved: false, stage: '待确认', detail: '文案已修改，请重新确认' });
                                    }}
                                  />
                                  {sentence.changes.length > 0 && (
                                    <p className="mt-1.5 text-xs text-amber-800">
                                      修改：{sentence.changes.map((change) => `${change.from} → ${change.to}`).join('；')}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
