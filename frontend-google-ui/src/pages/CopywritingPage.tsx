import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertCircle,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileText,
  History,
  Loader2,
  PenLine,
  PencilLine,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import ModuleQuickNav, { type ModuleId } from "@/src/components/ModuleQuickNav";
import HomeBackButton from "@/src/components/HomeBackButton";
import CreativeSubNav from "@/src/components/CreativeSubNav";
import { cn } from "@/src/lib/utils";
import "./copy-transfer.css";
import {
  analyzeCopyPainting,
  deleteCopyLibraryItem,
  generateOriginalCopies,
  listCopyLibrary,
  regenerateCopy,
  rewriteCopy,
  saveCopyLibraryItem,
  updateCopyLibraryItem,
  countCopyChars,
  type CopyLibraryItem,
  type CopyOriginalItem,
  type CopyProfile,
  type CopyRewriteVersion,
} from "@/src/lib/copywriting";
import {
  compressImageToBlob,
  deletePainting,
  getPainting,
  listPaintings,
  savePainting,
  touchPainting,
  type SavedPaintingSummary,
} from '@/src/lib/paintingArchive';
import {
  blobToFile,
  formatHistoryTime,
  getUploadHistoryItem,
  loadUploadHistorySummaries,
  saveUploadHistory,
  type UploadHistorySummaryItem,
} from "@/src/lib/uploadHistory";

interface CopywritingPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToVideo?: () => void;
  onSwitchToClip?: () => void;
  onSwitchToVoiceTransfer?: () => void;
  onSwitchToCopyTransfer?: () => void;
}

interface OriginalResultItem extends CopyOriginalItem {
  isLiked: boolean;
  savedId: string | null;
}

interface RewriteResultItem extends CopyRewriteVersion {
  isLiked: boolean;
  savedId: string | null;
}

interface ProfileDraft {
  name: string;
  visualDescription: string;
  style: string;
  textCalligraphySeals: string;
  material: string;
  structure: string;
  colors: string;
  suitableScenes: string;
  targetAudiences: string;
  meanings: string;
  sellingPoints: string;
  uncertainClaims: string;
}

function valueToText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(valueToText).filter(Boolean).join('\n');
  if (value && typeof value === 'object') {
    return Object.values(value).map(valueToText).filter(Boolean).join('\n');
  }
  return '';
}

function valueToLines(value: unknown): string {
  if (Array.isArray(value)) return value.map(valueToText).filter(Boolean).join('\n');
  return valueToText(value);
}

function linesToArray(value: unknown): string[] {
  return valueToLines(value)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function profileToDraft(profile: CopyProfile): ProfileDraft {
  return {
    name: valueToText(profile.name),
    visualDescription: valueToText(profile.visualDescription),
    style: valueToText(profile.style),
    textCalligraphySeals: valueToText(profile.textCalligraphySeals),
    material: valueToText(profile.material),
    structure: valueToText(profile.structure),
    colors: valueToLines(profile.colors),
    suitableScenes: valueToLines(profile.suitableScenes),
    targetAudiences: valueToLines(profile.targetAudiences),
    meanings: valueToLines(profile.meanings),
    sellingPoints: valueToLines(profile.sellingPoints),
    uncertainClaims: valueToLines(profile.uncertainClaims),
  };
}

function draftToProfile(draft: ProfileDraft): CopyProfile {
  return {
    name: valueToText(draft.name),
    visualDescription: valueToText(draft.visualDescription),
    style: valueToText(draft.style),
    textCalligraphySeals: valueToText(draft.textCalligraphySeals),
    material: valueToText(draft.material),
    structure: valueToText(draft.structure),
    colors: linesToArray(draft.colors),
    suitableScenes: linesToArray(draft.suitableScenes),
    targetAudiences: linesToArray(draft.targetAudiences),
    meanings: linesToArray(draft.meanings),
    sellingPoints: linesToArray(draft.sellingPoints),
    uncertainClaims: linesToArray(draft.uncertainClaims),
  };
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function fileToThumbnailDataUrl(file: File, maxDim = 480, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(image.naturalWidth || maxDim, image.naturalHeight || maxDim));
      const width = Math.max(1, Math.round((image.naturalWidth || maxDim) * scale));
      const height = Math.max(1, Math.round((image.naturalHeight || maxDim) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.drawImage(image, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片缩略图处理失败'));
    };
    image.src = url;
  });
}

const PROFILE_TEXT_FIELDS: Array<{ key: keyof ProfileDraft; label: string; rows?: number }> = [
  { key: 'name', label: '挂画名称' },
  { key: 'visualDescription', label: '画面主体和内容', rows: 3 },
  { key: 'style', label: '视觉风格' },
  { key: 'textCalligraphySeals', label: '文字、书法、印章', rows: 2 },
  { key: 'material', label: '材质与形态' },
  { key: 'structure', label: '边框、木条、挂轴挂绳', rows: 2 },
];

const PROFILE_LIST_FIELDS: Array<{ key: keyof ProfileDraft; label: string; rows?: number }> = [
  { key: 'colors', label: '主要颜色（每行一个）' },
  { key: 'suitableScenes', label: '适合悬挂空间（每行一个）', rows: 3 },
  { key: 'targetAudiences', label: '适合人群（每行一个）', rows: 3 },
  { key: 'meanings', label: '核心寓意/情绪价值（每行一个）', rows: 3 },
  { key: 'sellingPoints', label: '产品卖点（每行一个）', rows: 3 },
  { key: 'uncertainClaims', label: '不确定/不可编造信息（每行一个）', rows: 3 },
];

// 统一 AI-Native 极简工作台令牌（对齐文案转移 / 音色转移视觉体系）
const UI = {
  card: 'border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(79,70,229,0.08)]',
  text: 'text-slate-900',
  sub: 'text-slate-500',
  accent: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-[0_6px_16px_-6px_rgba(79,70,229,0.5)] hover:from-indigo-500 hover:to-violet-500',
  accentRing: 'border-indigo-300',
  chip: 'bg-slate-100/90 text-slate-600',
  input: 'w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60',
};

function ResultCard({
  index,
  badge,
  badgeClass,
  direction,
  fullText,
  wordCount,
  isLiked,
  savedId,
  onEditCommit,
  onToggleLike,
  onSave,
  onRegenerate,
  regenerateBusy,
}: {
  index: number;
  badge: string;
  badgeClass: string;
  direction: string;
  fullText: string;
  wordCount: number;
  isLiked: boolean;
  savedId: string | null;
  onEditCommit: (newText: string) => void;
  onToggleLike: () => void;
  onSave: () => void;
  onRegenerate?: () => void;
  regenerateBusy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fullText);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(fullText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const startEdit = () => {
    setDraft(fullText);
    setEditing(true);
  };

  const commitEdit = () => {
    onEditCommit(draft);
    setEditing(false);
  };

  return (
    <article className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 hover:border-indigo-200/80 hover:shadow-[0_6px_20px_-10px_rgba(79,70,229,0.16)]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-xs font-bold text-indigo-700 ring-1 ring-indigo-200/70 tabular-nums">
            {index}
          </span>
          <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium', badgeClass)}>{badge}</span>
          {direction && (
            <span className="truncate rounded-lg bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200/70">
              {direction}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleLike}
          aria-pressed={isLiked}
          className={cn(
            'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30',
            isLiked
              ? 'border-amber-200 bg-amber-50 text-amber-500'
              : 'border-slate-200/80 bg-white text-slate-300 hover:border-amber-200 hover:bg-amber-50/40 hover:text-amber-500'
          )}
          title={isLiked ? '取消星标' : '标记为精选'}
        >
          <Star className={cn('size-4', isLiked && 'fill-current')} />
        </button>
      </div>

      {editing ? (
        <div>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={8}
            className="w-full resize-y rounded-xl border border-indigo-200 bg-white p-3.5 text-[15px] leading-7 text-slate-800 outline-none focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20"
          />
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={commitEdit}
              className={cn('h-8 cursor-pointer rounded-lg px-3.5 text-xs font-semibold transition-all', UI.accent)}
            >
              保存修改
            </button>
          </div>
        </div>
      ) : (
        <p
          className="cursor-text whitespace-pre-wrap text-[15px] leading-7 text-slate-800"
          title="双击可直接编辑文案"
          onDoubleClick={startEdit}
        >
          {fullText}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <span className="text-xs text-slate-400 tabular-nums">共 {wordCount} 字 · 双击正文可编辑</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30',
              copied
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
            )}
          >
            {copied ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? '已复制' : '复制'}
          </button>
          <button
            type="button"
            onClick={startEdit}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
          >
            <Edit3 className="size-3.5" />
            编辑
          </button>
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={regenerateBusy}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={cn('size-3.5', regenerateBusy && 'animate-spin motion-reduce:animate-none')} />
              重生成
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
              savedId
                ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                : UI.accent
            )}
          >
            {savedId ? <Check className="size-3.5" /> : <Save className="size-3.5" />}
            {savedId ? '已入库' : '存文案库'}
          </button>
        </div>
      </div>
    </article>
  );
}

export default function CopywritingPage({ onBack, onNavigate, onSwitchToVideo, onSwitchToClip, onSwitchToVoiceTransfer, onSwitchToCopyTransfer }: CopywritingPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [paintingFile, setPaintingFile] = useState<File | null>(null);
  const [paintingPreviewUrl, setPaintingPreviewUrl] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [extraInfo, setExtraInfo] = useState('');
  const [sellingPoints, setSellingPoints] = useState('');
  const [forbidden, setForbidden] = useState('');

  const [profile, setProfile] = useState<CopyProfile | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>(profileToDraft({}));
  const [profileConfirmed, setProfileConfirmed] = useState(false);
  const [imageThumb, setImageThumb] = useState<string | null>(null);

  const [originalItems, setOriginalItems] = useState<OriginalResultItem[]>([]);
  const [rewriteItems, setRewriteItems] = useState<RewriteResultItem[]>([]);
  const [rewriteOriginalText, setRewriteOriginalText] = useState('');

  const [library, setLibrary] = useState<CopyLibraryItem[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [rewriteOpen, setRewriteOpen] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateProgress, setGenerateProgress] = useState('');
  const [rewriting, setRewriting] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draggingPainting, setDraggingPainting] = useState(false);
  const [originalFilter, setOriginalFilter] = useState<'all' | 'stable' | 'explore' | 'liked'>('all');
  const [copiedLibraryId, setCopiedLibraryId] = useState<string | null>(null);

  const [historyImages, setHistoryImages] = useState<Array<{ id: number; name: string; previewUrl: string }>>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [archiveItems, setArchiveItems] = useState<SavedPaintingSummary[]>([]);
  const [activePaintingId, setActivePaintingId] = useState<number | null>(null);
  const [archiveUnavailable, setArchiveUnavailable] = useState(false);
  /** 当前挂画的图片 blob 来源：新上传的 File 或从档案恢复的 Blob，确认档案时用于存档 */
  const currentImageBlobRef = useRef<Blob | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const analyzingRef = useRef(false);
  const generatingRef = useRef(false);
  const rewritingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const items = await listCopyLibrary();
        if (!cancelled) setLibrary(items);
      } catch {
        // 文案库读取失败不阻塞主流程
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let historyUrls: string[] = [];
    (async () => {
      try {
        const summaries = await loadUploadHistorySummaries('image');
        if (cancelled) return;
        const mapped = summaries
          .filter((s) => s.previewBlob)
          .map((s: UploadHistorySummaryItem) => ({
            id: s.id,
            name: s.name,
            previewUrl: URL.createObjectURL(s.previewBlob as Blob),
          }));
        historyUrls = mapped.map((m) => m.previewUrl);
        setHistoryImages(mapped);
      } catch {
        // 历史图片读取失败不影响主流程
      }
    })();
    return () => {
      cancelled = true;
      historyUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    (async () => {
      try {
        const items = await listPaintings();
        if (cancelled) return;
        setArchiveItems(items);
        if (items.length === 0) return;
        const latest = await getPainting(items[0].id);
        if (!latest || cancelled) return;
        objectUrl = URL.createObjectURL(latest.imageBlob);
        currentImageBlobRef.current = latest.imageBlob;
        setActivePaintingId(latest.id);
        setProfile(latest.profile);
        setProfileDraft(profileToDraft(latest.profile));
        setProfileConfirmed(true);
        void fileToThumbnailDataUrl(new File([latest.imageBlob], 'painting.jpg', { type: latest.imageBlob.type }))
          .then((dataUrl) => {
            if (!cancelled) setImageThumb(dataUrl);
          })
          .catch(() => {});
        setPaintingPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objectUrl;
        });
        setExtraInfo(latest.extraInfo || '');
        setForbidden(latest.forbidden || '');
        void touchPainting(latest.id);
      } catch {
        if (!cancelled) setArchiveUnavailable(true);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);

  const applyPaintingFile = useCallback((file: File | null) => {
    if (paintingPreviewUrl) URL.revokeObjectURL(paintingPreviewUrl);
    setPaintingFile(file);
    currentImageBlobRef.current = file;
    setPaintingPreviewUrl(file ? URL.createObjectURL(file) : null);
    setProfile(null);
    setProfileConfirmed(false);
    setImageThumb(null);
    setOriginalItems([]);
    setRewriteItems([]);
  }, [paintingPreviewUrl]);

  const handleFileChange = (file: File | null) => {
    applyPaintingFile(file);
  };

  const handlePickHistory = async (id: number) => {
    try {
      const item = await getUploadHistoryItem(id);
      if (!item) return;
      applyPaintingFile(blobToFile(item));
      setHistoryOpen(false);
    } catch {
      setError('读取历史图片失败，请重新上传。');
    }
  };

  const refreshArchive = async () => {
    try {
      setArchiveItems(await listPaintings());
    } catch {
      setArchiveUnavailable(true);
    }
  };

  const handleSelectPainting = async (id: number) => {
    if (id === activePaintingId || generatingRef.current) return;
    try {
      const item = await getPainting(id);
      if (!item) return;
      if (paintingPreviewUrl) URL.revokeObjectURL(paintingPreviewUrl);
      const objectUrl = URL.createObjectURL(item.imageBlob);
      currentImageBlobRef.current = item.imageBlob;
      setActivePaintingId(item.id);
      setPaintingFile(null);
      setPaintingPreviewUrl(objectUrl);
      setProfile(item.profile);
      setProfileDraft(profileToDraft(item.profile));
      setProfileConfirmed(true);
      try {
        setImageThumb(await fileToThumbnailDataUrl(new File([item.imageBlob], 'painting.jpg', { type: item.imageBlob.type })));
      } catch {
        setImageThumb(null);
      }
      setName(item.name || '');
      setExtraInfo(item.extraInfo || '');
      setForbidden(item.forbidden || '');
      setOriginalItems([]);
      setRewriteItems([]);
      setError('');
      void touchPainting(item.id).then(refreshArchive);
    } catch {
      setError('读取本机档案失败，请重试。');
    }
  };

  const handleDeletePainting = async (id: number) => {
    try {
      await deletePainting(id);
      const items = await listPaintings();
      setArchiveItems(items);
      if (id === activePaintingId) {
        if (items.length > 0) {
          await handleSelectPainting(items[0].id);
        } else {
          handleFileChange(null);
          setActivePaintingId(null);
        }
      }
      setNotice('已删除本机档案');
      window.setTimeout(() => setNotice(''), 2200);
    } catch {
      setError('删除本机档案失败');
    }
  };

  const handleNewPainting = () => {
    handleFileChange(null);
    setActivePaintingId(null);
    setName('');
    setExtraInfo('');
    setForbidden('');
    setSellingPoints('');
    setOriginalItems([]);
    setRewriteItems([]);
    setRewriteOriginalText('');
  };

  const handleAnalyze = async () => {
    if (!paintingFile || analyzingRef.current) return;
    analyzingRef.current = true;
    setAnalyzing(true);
    setError('');
    try {
      const result = await analyzeCopyPainting(paintingFile, { name, extraInfo, sellingPoints, forbidden });
      setProfile(result);
      setProfileDraft(profileToDraft(result));
      setProfileConfirmed(false);
      setOriginalItems([]);
      setRewriteItems([]);
      // 分析成功即自动存档到本机：重进页面可直接恢复并点选，无需先手动确认
      const archiveName = name.trim() || valueToText(result.name) || valueToText(result.visualDescription).slice(0, 12) || '未命名挂画';
      void (async () => {
        try {
          const blob = currentImageBlobRef.current
            ? await compressImageToBlob(currentImageBlobRef.current).catch(() => currentImageBlobRef.current as Blob)
            : null;
          if (!blob) return;
          const saved = await savePainting({
            name: archiveName,
            imageBlob: blob,
            profile: result,
            extraInfo,
            forbidden,
          });
          setActivePaintingId(saved.id);
          setArchiveItems(await listPaintings());
        } catch {
          setArchiveUnavailable(true);
        }
      })();
      try {
        setImageThumb(await fileToThumbnailDataUrl(paintingFile));
      } catch {
        setImageThumb(null);
      }
      void saveUploadHistory(paintingFile, 'image');
    } catch (err) {
      setError(err instanceof Error ? err.message : '挂画分析失败');
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleConfirmProfile = () => {
    try {
      const next = draftToProfile(profileDraft);
      if (!next.name && !next.visualDescription) {
        setError('档案缺少挂画名称和画面内容，请至少补充一项后再继续。');
        return;
      }
      const paintingIdToSave = activePaintingId;
      void (async () => {
        try {
          const blob = currentImageBlobRef.current
            ? await compressImageToBlob(currentImageBlobRef.current).catch(() => currentImageBlobRef.current as Blob)
            : null;
          if (!blob) return;
          const saved = await savePainting({
            id: paintingIdToSave ?? undefined,
            name: next.name || next.visualDescription?.slice(0, 12) || '未命名挂画',
            imageBlob: blob,
            profile: next,
            extraInfo,
            forbidden,
          });
          setActivePaintingId(saved.id);
          setArchiveItems(await listPaintings());
        } catch {
          setArchiveUnavailable(true);
        }
      })();
      setProfile(next);
      setProfileDraft(profileToDraft(next));
      setProfileConfirmed(true);
      setError('');
      setNotice('挂画档案已确认，可以开始生成文案了');
      window.setTimeout(() => setNotice(''), 3200);
    } catch (err) {
      setError(err instanceof Error ? `档案确认失败：${err.message}` : '档案确认失败，请检查档案内容后重试。');
    }
  };

  const handleEditProfile = () => {
    setProfileConfirmed(false);
  };

  const buildLibraryPayload = (item: { mode?: string; version?: string; direction: string; fullText: string; isLiked: boolean }, type: 'original' | 'rewrite') => {
    return {
      type,
      profile: profile || {},
      imageThumb: imageThumb || undefined,
      extraInfo,
      forbidden,
      originalText: type === 'rewrite' ? rewriteOriginalText : undefined,
      mode: type === 'original' ? (item.mode as 'stable' | 'explore') : undefined,
      version: type === 'rewrite' ? item.version : undefined,
      direction: item.direction,
      fullText: item.fullText,
      wordCount: countCopyChars(item.fullText),
      isLiked: item.isLiked,
    };
  };

  const handleGenerateOriginal = async () => {
    if (!profileConfirmed || !profile || generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setGenerateProgress('');
    setError('');
    try {
      const copies = await generateOriginalCopies(profile, {
        extraInfo,
        forbidden,
        onProgress: (completed, total) => setGenerateProgress(`${completed}/${total}`),
      });
      setOriginalItems(copies.map((c) => ({ ...c, isLiked: false, savedId: null })));
    } catch (err) {
      setError(err instanceof Error ? err.message : '原创文案生成失败');
    } finally {
      generatingRef.current = false;
      setGenerating(false);
      setGenerateProgress('');
      setConfirmRegenerate(false);
    }
  };

  const handleConfirmRegenerateBatch = () => {
    if (confirmRegenerate) {
      void handleGenerateOriginal();
    } else {
      setConfirmRegenerate(true);
    }
  };

  const handleRewrite = async () => {
    if (!profileConfirmed || !profile || !rewriteOriginalText.trim() || rewritingRef.current) return;
    rewritingRef.current = true;
    setRewriting(true);
    setError('');
    try {
      const { versions } = await rewriteCopy(rewriteOriginalText.trim(), profile, { extraInfo, forbidden });
      setRewriteItems(versions.map((v) => ({ ...v, isLiked: false, savedId: null })));
    } catch (err) {
      setError(err instanceof Error ? err.message : '爆款文案仿写失败');
    } finally {
      rewritingRef.current = false;
      setRewriting(false);
    }
  };

  const handleEditOriginal = (id: string, newText: string) => {
    setOriginalItems((prev) => prev.map((item) => (item.id === id ? { ...item, fullText: newText } : item)));
  };

  const handleEditRewrite = (index: number, newText: string) => {
    setRewriteItems((prev) => prev.map((item, i) => (i === index ? { ...item, content: newText } : item)));
  };

  const handleToggleLike = (kind: 'original' | 'rewrite', idOrIndex: string | number) => {
    if (kind === 'original') {
      setOriginalItems((prev) =>
        prev.map((item) => (item.id === idOrIndex ? { ...item, isLiked: !item.isLiked } : item))
      );
    } else {
      setRewriteItems((prev) =>
        prev.map((item, i) => (i === idOrIndex ? { ...item, isLiked: !item.isLiked } : item))
      );
    }
  };

  const handleSaveItem = async (item: { mode?: string; version?: string; direction: string; fullText: string; isLiked: boolean }, type: 'original' | 'rewrite', idOrIndex: string | number) => {
    setError('');
    try {
      const saved = await saveCopyLibraryItem(buildLibraryPayload(item, type));
      const savedId = saved?.id || null;
      if (type === 'original') {
        setOriginalItems((prev) => prev.map((x) => (x.id === idOrIndex ? { ...x, savedId } : x)));
      } else {
        setRewriteItems((prev) => prev.map((x, i) => (i === idOrIndex ? { ...x, savedId } : x)));
      }
      const refreshed = await listCopyLibrary();
      setLibrary(refreshed);
      setNotice('已保存到文案库');
      window.setTimeout(() => setNotice(''), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存到文案库失败');
    }
  };

  const handleRegenerateOne = async (item: OriginalResultItem) => {
    if (!profile || regeneratingId) return;
    setRegeneratingId(item.id);
    setError('');
    try {
      const excludeTexts = originalItems.filter((x) => x.id !== item.id).map((x) => x.fullText);
      const fresh = await regenerateCopy(profile, { mode: item.mode, direction: item.direction, targetLength: item.targetLength }, { extraInfo, forbidden, excludeTexts });
      setOriginalItems((prev) => prev.map((x) => (x.id === item.id ? { ...fresh, isLiked: x.isLiked, savedId: null } : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '单独重新生成失败');
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleToggleLibraryLike = async (item: CopyLibraryItem) => {
    try {
      await updateCopyLibraryItem(item.id, { isLiked: !item.isLiked });
      setLibrary((prev) => prev.map((x) => (x.id === item.id ? { ...x, isLiked: !item.isLiked } : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新标记失败');
    }
  };

  const handleDeleteLibraryItem = async (id: string) => {
    try {
      await deleteCopyLibraryItem(id);
      setLibrary((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除文案失败');
    }
  };

  const view = !profile ? 'setup' : !profileConfirmed ? 'profile' : 'workspace';
  const generateDisabled = !profileConfirmed || generating;
  const rewriteDisabled = !profileConfirmed || rewriting || !rewriteOriginalText.trim();

  const confirmedSummary = useMemo(() => {
    if (!profileConfirmed || !profile) return null;
    const chips = [
      profileDraft.name,
      profileDraft.style,
      ...linesToArray(profileDraft.meanings),
      ...linesToArray(profileDraft.sellingPoints),
    ].filter(Boolean).slice(0, 5);
    return chips;
  }, [profileConfirmed, profile, profileDraft]);

  const filteredOriginalItems = useMemo(() => {
    if (originalFilter === 'stable') return originalItems.filter((item) => item.mode === 'stable');
    if (originalFilter === 'explore') return originalItems.filter((item) => item.mode === 'explore');
    if (originalFilter === 'liked') return originalItems.filter((item) => item.isLiked);
    return originalItems;
  }, [originalItems, originalFilter]);

  const handlePaintingDragOver = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDraggingPainting(true);
  };

  const handlePaintingDragLeave = () => {
    setDraggingPainting(false);
  };

  const handlePaintingDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDraggingPainting(false);
    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      handleFileChange(file);
    }
  };

  const handleCopyLibraryItem = async (item: CopyLibraryItem) => {
    const ok = await copyToClipboard(item.fullText);
    if (ok) {
      setCopiedLibraryId(item.id);
      window.setTimeout(() => setCopiedLibraryId((prev) => (prev === item.id ? null : prev)), 1800);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fc] bg-[radial-gradient(ellipse_75%_40%_at_50%_-10%,rgba(99,102,241,0.09),transparent)] text-slate-900">
      {/* 顶部导航栏 */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="creative" onNavigate={onNavigate} />
          <CreativeSubNav
            current="copy"
            onSwitchVideo={onSwitchToVideo ?? (() => {})}
            onSwitchClip={onSwitchToClip ?? (() => {})}
            onSwitchCopy={() => {}}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer ?? (() => {})}
            onSwitchCopyTransfer={onSwitchToCopyTransfer ?? (() => {})}
          />
        </div>

        {/* 右侧状态胶囊 */}
        <div className="hidden items-center gap-2 rounded-full border border-indigo-200/70 bg-indigo-50/60 px-3 py-1 text-xs font-medium text-indigo-900/80 sm:flex">
          <span
            className={cn(
              'size-1.5 rounded-full',
              analyzing || generating || rewriting
                ? 'animate-pulse bg-indigo-500 motion-reduce:animate-none'
                : view === 'workspace'
                  ? 'bg-emerald-500'
                  : 'bg-indigo-400'
            )}
          />
          <span className="tabular-nums">
            {analyzing
              ? '正在分析挂画'
              : generating
                ? `正在创作文案${generateProgress ? ` ${generateProgress}` : ''}`
                : rewriting
                  ? '正在仿写文案'
                  : view === 'workspace'
                    ? `档案已就绪 · 文案库 ${library.length} 条`
                    : view === 'profile'
                      ? '待确认挂画档案'
                      : '等待上传挂画'}
          </span>
        </div>
      </header>

      {/* 轻量悬浮 Toast（不撑开页面，自动消失） */}
      {notice && !error && (
        <div
          role="status"
          aria-live="polite"
          className="ai-toast-in pointer-events-none fixed left-1/2 top-16 z-50 flex max-w-[min(92vw,440px)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-900/92 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.4)] backdrop-blur-md"
        >
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">{notice}</span>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 极简页头 + 步骤指示 */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-[0_6px_16px_-4px_rgba(99,102,241,0.45)]">
              <FileText className="size-5" strokeWidth={1.8} />
            </span>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">文案创作</h1>
              <p className="text-xs text-slate-500">挂画多模态识别、原创口播批量创作与爆款文案仿写</p>
            </div>
          </div>

          <div className="hidden items-center gap-2 rounded-full border border-slate-200/70 bg-white/80 px-3 py-1 text-xs text-slate-400 md:flex">
            <span className={cn('font-medium', view !== 'setup' ? 'text-emerald-700' : 'text-indigo-700')}>1. 上传识别</span>
            <span className="text-slate-300">→</span>
            <span className={cn('font-medium', view === 'workspace' ? 'text-emerald-700' : view === 'profile' ? 'text-indigo-700' : 'text-slate-400')}>
              2. 确认档案
            </span>
            <span className="text-slate-300">→</span>
            <span className={cn('font-medium', view === 'workspace' ? 'text-indigo-700' : 'text-slate-400')}>3. 创作与仿写</span>
          </div>
        </div>

        {/* 移动端档案横条（<lg） */}
        <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {archiveItems.map((p) => {
            const isActive = p.id === activePaintingId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void handleSelectPainting(p.id)}
                className={cn(
                  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                  isActive
                    ? 'border-indigo-300 bg-indigo-50/80 text-indigo-900 shadow-2xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                )}
              >
                {isActive && <span className="size-1.5 rounded-full bg-emerald-500" />}
                {p.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleNewPainting}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:text-indigo-600"
          >
            <Plus className="size-3.5" />
            新挂画
          </button>
        </div>

        <div className="flex items-start gap-5">
          {/* 左侧挂画档案栏（≥lg） */}
          <aside className="hidden w-60 shrink-0 lg:sticky lg:top-20 lg:flex lg:flex-col">
            <div className={cn('rounded-2xl p-3.5', UI.card)}>
              <div className="mb-3 flex items-center justify-between px-1">
                <span className="text-xs font-semibold tracking-wide text-slate-800">本机挂画档案</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                  {archiveItems.length}
                </span>
              </div>

              <div className="flex max-h-[calc(100vh-16rem)] flex-col gap-1 overflow-y-auto pr-0.5">
                {archiveUnavailable && (
                  <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] leading-4 text-slate-500">
                    本机存储不可用，档案不会保留
                  </p>
                )}
                {!archiveUnavailable && archiveItems.length === 0 && (
                  <p className="rounded-lg bg-slate-50/80 p-3 text-xs leading-5 text-slate-400">
                    还没有档案，分析第一张挂画后会自动保存于此
                  </p>
                )}
                {archiveItems.map((p) => {
                  const isActive = p.id === activePaintingId;
                  return (
                    <div
                      key={p.id}
                      className={cn(
                        'group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                        isActive
                          ? 'border-indigo-200/90 bg-indigo-50/70 text-indigo-950'
                          : 'border-transparent text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          isActive ? 'ai-lamp-glow bg-emerald-500' : 'bg-slate-300'
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => void handleSelectPainting(p.id)}
                        className={cn(
                          'min-w-0 flex-1 cursor-pointer truncate text-left text-xs transition-colors',
                          isActive ? 'font-semibold text-indigo-950' : 'font-medium text-slate-600 group-hover:text-slate-900'
                        )}
                      >
                        {p.name}
                      </button>
                      {confirmDeleteId === p.id ? (
                        <span className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeletePainting(p.id)}
                            className="cursor-pointer rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-100"
                          >
                            删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="cursor-pointer text-[10px] font-medium text-slate-400 hover:text-slate-600"
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="hidden shrink-0 cursor-pointer rounded p-0.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 group-hover:block"
                          title="删除档案"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleNewPainting}
                className="mt-3 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-200/90 bg-indigo-50/30 text-xs font-medium text-indigo-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
              >
                <Plus className="size-3.5" />
                新建挂画档案
              </button>
            </div>
          </aside>

          {/* 右侧主工作区 */}
          <div className="min-w-0 flex-1 space-y-5">
            {/* 错误提示（内联可关闭） */}
            {error && (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-3 text-xs font-medium text-rose-800"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <span className="leading-5">{error}</span>
                </div>
                <button
                  type="button"
                  aria-label="关闭错误提示"
                  onClick={() => setError('')}
                  className="cursor-pointer rounded-md p-0.5 text-slate-400 transition-colors hover:bg-black/5 hover:text-slate-700"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            {/* setup 视图：上传与识别挂画 */}
            {view === 'setup' && (
              <section className={cn('rounded-2xl p-5 sm:p-6', UI.card)}>
                <div className="mb-5 flex items-center gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200/70">
                    1
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">上传挂画并识别档案</h2>
                    <p className="text-xs text-slate-500">上传产品图，豆包多模态自动提取画面、寓意与核心卖点</p>
                  </div>
                </div>

                <div className="flex flex-col gap-5 md:flex-row">
                  {/* 图片上传区 */}
                  <div className="flex shrink-0 flex-col items-center gap-2.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => handleFileChange(event.target.files?.[0] || null)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={handlePaintingDragOver}
                      onDragLeave={handlePaintingDragLeave}
                      onDrop={handlePaintingDrop}
                      className={cn(
                        'group flex h-48 w-48 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                        paintingPreviewUrl
                          ? 'border-indigo-300 bg-white p-1.5 shadow-xs'
                          : draggingPainting
                            ? 'border-indigo-500 bg-indigo-50/70 shadow-inner'
                            : 'border-indigo-200/90 bg-gradient-to-b from-indigo-50/35 to-white hover:border-indigo-400 hover:from-indigo-50/60'
                      )}
                    >
                      {paintingPreviewUrl ? (
                        <img src={paintingPreviewUrl} alt="挂画预览" className="h-full w-full rounded-xl object-contain" />
                      ) : (
                        <>
                          <span className="flex size-10 items-center justify-center rounded-xl border border-indigo-100 bg-white text-indigo-600 shadow-2xs transition-colors group-hover:border-indigo-200 group-hover:bg-indigo-50/70">
                            <Upload className="size-4" />
                          </span>
                          <span className="text-xs font-medium text-slate-800">点击或拖拽上传挂画</span>
                          <span className="text-[11px] text-slate-400">JPG / PNG / WebP</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryOpen((v) => !v)}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors',
                        historyOpen
                          ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      <History className="size-3.5" />
                      历史图片
                    </button>

                    {historyOpen && historyImages.length > 0 && (
                      <div className="flex max-h-40 w-48 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
                        {historyImages.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => void handlePickHistory(img.id)}
                            className="h-14 w-14 cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-50 transition-all hover:border-indigo-400 hover:ring-2 hover:ring-indigo-500/20"
                            title={img.name}
                          >
                            <img src={img.previewUrl} alt={img.name} className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                    {historyOpen && historyImages.length === 0 && (
                      <div className="w-48 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-center text-[11px] text-slate-400">
                        暂无历史图片
                      </div>
                    )}
                  </div>

                  {/* 可选补充字段 */}
                  <div className="grid flex-1 grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">
                        挂画名称 <span className="font-normal text-slate-400">（可选）</span>
                      </span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="例如：家和万事兴书法挂画"
                        className={cn(UI.input, 'h-10')}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">
                        核心寓意或卖点 <span className="font-normal text-slate-400">（可选）</span>
                      </span>
                      <input
                        value={sellingPoints}
                        onChange={(event) => setSellingPoints(event.target.value)}
                        placeholder="例如：家和万事兴、适合乔迁送礼"
                        className={cn(UI.input, 'h-10')}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">
                        补充产品信息 <span className="font-normal text-slate-400">（可选）</span>
                      </span>
                      <textarea
                        value={extraInfo}
                        onChange={(event) => setExtraInfo(event.target.value)}
                        rows={2}
                        placeholder="材质、尺寸、工艺、销售场景等补充说明"
                        className={cn(UI.input, 'resize-none py-2.5')}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">
                        禁止出现的内容 <span className="font-normal text-slate-400">（可选）</span>
                      </span>
                      <textarea
                        value={forbidden}
                        onChange={(event) => setForbidden(event.target.value)}
                        rows={2}
                        placeholder="例如：不得出现风水、招财、治病等夸大表述"
                        className={cn(UI.input, 'resize-none py-2.5')}
                      />
                    </label>
                  </div>
                </div>

                {analyzing && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="relative mt-5 overflow-hidden rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/55 via-white to-violet-50/45 p-4"
                  >
                    <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent" />
                    <div className="relative flex items-center gap-3">
                      <span className="flex size-8 shrink-0 items-end justify-center gap-[2.5px] rounded-lg bg-gradient-to-br from-indigo-50 to-violet-50 pb-2 ring-1 ring-indigo-200/60">
                        <span className="ai-wave-bar h-3 w-[2.5px] rounded-full bg-indigo-500" />
                        <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-violet-500" />
                        <span className="ai-wave-bar h-2.5 w-[2.5px] rounded-full bg-indigo-500" />
                        <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-cyan-500" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-slate-900">豆包多模态正在识别挂画信息…</p>
                        <p className="mt-0.5 text-xs text-slate-500">正在提取画面主体、材质结构、适用场景与核心卖点</p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-5 flex items-center justify-end border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleAnalyze()}
                    disabled={!paintingFile || analyzing}
                    className={cn(
                      'inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
                      UI.accent
                    )}
                  >
                    {analyzing ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Wand2 className="size-4" />}
                    {analyzing ? '豆包分析中…' : '分析产品并生成档案'}
                  </button>
                </div>
              </section>
            )}

            {/* profile 视图：核对挂画档案 */}
            {view === 'profile' && (
              <section className={cn('rounded-2xl p-5 sm:p-6', UI.card)}>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200/70">
                      2
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">核对并确认挂画档案</h2>
                      <p className="text-xs text-slate-500">
                        {profileConfirmed ? '档案已锁定，生成文案时将严格以此为准' : '请核对并微调产品事实，确认后进入创作工作台'}
                      </p>
                    </div>
                  </div>
                  {profileConfirmed && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/70">
                      <CheckCircle2 className="size-3.5" />
                      已确认
                    </span>
                  )}
                </div>

                {profileConfirmed ? (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="ai-lamp-glow size-2 rounded-full bg-emerald-500" />
                      <span className="text-sm font-semibold text-slate-900">
                        {profileDraft.name || '挂画档案'} 已确认
                      </span>
                    </div>
                    {confirmedSummary && confirmedSummary.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {confirmedSummary.map((chip) => (
                          <span key={chip} className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200/80">
                            {chip}
                          </span>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleEditProfile}
                      className="mt-3 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      <PencilLine className="size-3.5" />
                      修改档案
                    </button>
                  </motion.div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      {PROFILE_TEXT_FIELDS.map((field) => (
                        <label key={field.key} className={cn('block', field.rows && field.rows >= 2 && 'sm:col-span-2')}>
                          <span className="mb-1.5 block text-xs font-medium text-slate-700">{field.label}</span>
                          {field.rows ? (
                            <textarea
                              value={profileDraft[field.key]}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, [field.key]: event.target.value }))}
                              rows={field.rows}
                              className={cn(UI.input, 'resize-y py-2.5')}
                            />
                          ) : (
                            <input
                              value={profileDraft[field.key]}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, [field.key]: event.target.value }))}
                              className={cn(UI.input, 'h-10')}
                            />
                          )}
                        </label>
                      ))}
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3.5 border-t border-slate-100 pt-4 sm:grid-cols-2">
                      {PROFILE_LIST_FIELDS.map((field) => (
                        <label key={field.key} className="block">
                          <span className="mb-1.5 block text-xs font-medium text-slate-700">{field.label}</span>
                          <textarea
                            value={profileDraft[field.key]}
                            onChange={(event) => setProfileDraft((prev) => ({ ...prev, [field.key]: event.target.value }))}
                            rows={field.rows || 2}
                            className={cn(UI.input, 'resize-y py-2.5')}
                          />
                        </label>
                      ))}
                    </div>

                    <div className="mt-5 flex items-center justify-end border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={handleConfirmProfile}
                        className={cn(
                          'inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                          UI.accent
                        )}
                      >
                        <Check className="size-4" />
                        确认档案并进入创作
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* workspace 视图：原创文案 + 爆款仿写 + 文案库 */}
            {view === 'workspace' && (
              <>
                {/* 当前挂画档案摘要条 */}
                <div className={cn('flex flex-wrap items-center gap-3.5 rounded-2xl p-3.5 sm:px-4', UI.card)}>
                  {paintingPreviewUrl && (
                    <img
                      src={paintingPreviewUrl}
                      alt={profileDraft.name}
                      className="h-14 w-12 shrink-0 rounded-xl object-cover ring-1 ring-slate-900/5"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="ai-lamp-glow size-2 shrink-0 rounded-full bg-emerald-500" />
                      <h2 className="truncate text-sm font-semibold text-slate-900">
                        {profileDraft.name || '挂画档案'}
                      </h2>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(confirmedSummary || []).map((chip) => (
                        <span
                          key={chip}
                          className="rounded-md bg-slate-100/90 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleEditProfile}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                  >
                    <PencilLine className="size-3.5" />
                    编辑档案
                  </button>
                </div>

                {/* 功能一：AI 原创 10 条 */}
                <section className={cn('rounded-2xl p-5 sm:p-6', UI.card)}>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-[0_4px_12px_-4px_rgba(79,70,229,0.5)]">
                        <PenLine className="size-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">AI 原创 10 条口播文案</h3>
                        <p className="text-xs text-slate-500">7×350 字 + 3×250 字 · 6 条稳定型 + 4 条探索型</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleGenerateOriginal}
                      disabled={generateDisabled}
                      className={cn(
                        'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
                        UI.accent
                      )}
                    >
                      {generating ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-3.5" />}
                      {generating ? (generateProgress ? `生成中 ${generateProgress}` : '生成中…') : originalItems.length ? '重新生成一批' : '生成 10 条文案'}
                    </button>
                  </div>

                  {!profileConfirmed ? (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                      请先确认挂画档案，再生成原创文案。
                    </div>
                  ) : generating ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="relative overflow-hidden rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/55 via-white to-violet-50/45 p-5 shadow-[0_4px_16px_-8px_rgba(79,70,229,0.2)]"
                    >
                      <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent" />
                      <div className="relative flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-end justify-center gap-[2.5px] rounded-xl bg-gradient-to-br from-indigo-50 to-violet-50 pb-2.5 ring-1 ring-indigo-200/60">
                            <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-indigo-500" />
                            <span className="ai-wave-bar h-4 w-[2.5px] rounded-full bg-violet-500" />
                            <span className="ai-wave-bar h-3 w-[2.5px] rounded-full bg-indigo-500" />
                            <span className="ai-wave-bar h-4 w-[2.5px] rounded-full bg-cyan-500" />
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-slate-900">豆包正在批量创作 10 条口播文案…</p>
                            <p className="mt-0.5 text-xs text-slate-500">预计需要 1～3 分钟，完成后可直接编辑、复制或入库</p>
                          </div>
                        </div>
                        {generateProgress && (
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-700 ring-1 ring-indigo-200/70 tabular-nums">
                            {generateProgress}
                          </span>
                        )}
                      </div>
                      <div className="relative mt-3.5 h-1.5 overflow-hidden rounded-full bg-indigo-100/80">
                        <div
                          className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-[width] duration-500"
                          style={{
                            width: (() => {
                              const parts = generateProgress.split('/').map(Number);
                              if (parts.length === 2 && parts[1] > 0) {
                                return `${Math.max(8, Math.round((parts[0] / parts[1]) * 100))}%`;
                              }
                              return '32%';
                            })(),
                          }}
                        >
                          <div className="ai-progress-shimmer absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                        </div>
                      </div>
                    </div>
                  ) : originalItems.length > 0 ? (
                    <div className="space-y-3.5">
                      {/* 筛选与重新生成控制条 */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-slate-50/80 px-3 py-2 ring-1 ring-slate-200/60">
                        <div className="inline-flex flex-wrap items-center gap-1">
                          {([
                            ['all', `全部 (${originalItems.length})`],
                            ['stable', `稳定型 (${originalItems.filter((item) => item.mode === 'stable').length})`],
                            ['explore', `探索型 (${originalItems.filter((item) => item.mode === 'explore').length})`],
                            ['liked', `星标 (${originalItems.filter((item) => item.isLiked).length})`],
                          ] as const).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setOriginalFilter(key)}
                              className={cn(
                                'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors tabular-nums',
                                originalFilter === key
                                  ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                                  : 'text-slate-500 hover:text-slate-800'
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={handleConfirmRegenerateBatch}
                          disabled={generating}
                          className={cn(
                            'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                            confirmRegenerate
                              ? 'border-rose-200 bg-rose-50 text-rose-600'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                          )}
                        >
                          <RefreshCw className={cn('size-3', generating && 'animate-spin motion-reduce:animate-none')} />
                          {confirmRegenerate ? '再次点击确认覆盖' : '重新生成一批'}
                        </button>
                      </div>

                      {filteredOriginalItems.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                          当前筛选下暂无文案
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredOriginalItems.map((item) => {
                            const realIndex = originalItems.findIndex((x) => x.id === item.id) + 1;
                            return (
                              <ResultCard
                                key={item.id}
                                index={realIndex}
                                badge={item.mode === 'stable' ? '稳定型' : '探索型'}
                                badgeClass={
                                  item.mode === 'stable'
                                    ? 'bg-slate-100 text-slate-700'
                                    : 'bg-violet-50 text-violet-700 ring-1 ring-violet-200/60'
                                }
                                direction={item.direction}
                                fullText={item.fullText}
                                wordCount={countCopyChars(item.fullText)}
                                isLiked={item.isLiked}
                                savedId={item.savedId}
                                onEditCommit={(newText) => handleEditOriginal(item.id, newText)}
                                onToggleLike={() => handleToggleLike('original', item.id)}
                                onSave={() => void handleSaveItem(item, 'original', item.id)}
                                onRegenerate={() => void handleRegenerateOne(item)}
                                regenerateBusy={regeneratingId === item.id}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 px-6 py-10 text-center">
                      <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-500">
                        <Sparkles className="size-5" />
                      </span>
                      <p className="mt-3 text-sm font-medium text-slate-700">档案已就绪，点击右上角「生成 10 条文案」</p>
                      <p className="mt-1 text-xs text-slate-400">将结合当前挂画事实，自动输出 6 条稳定转化 + 4 条探索角度口播</p>
                    </div>
                  )}
                </section>

                {/* 功能二：爆款文案仿写 */}
                <section className={cn('overflow-hidden rounded-2xl', UI.card)}>
                  <button
                    type="button"
                    onClick={() => setRewriteOpen((v) => !v)}
                    aria-expanded={rewriteOpen}
                    className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left transition-colors hover:bg-slate-50/60 sm:px-6"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-200/70">
                        <Wand2 className="size-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">爆款文案仿写</h3>
                        <p className="text-xs text-slate-500">拆解优秀短视频原文结构，结合当前挂画仿写 3 个版本</p>
                      </div>
                    </div>
                    {rewriteOpen ? <ChevronUp className="size-4 text-slate-400" /> : <ChevronDown className="size-4 text-slate-400" />}
                  </button>

                  {rewriteOpen && (
                    <div className="border-t border-slate-100 p-5 sm:p-6">
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-medium text-slate-700">
                          粘贴一条已在短视频平台取得较好效果的原文
                        </span>
                        <textarea
                          value={rewriteOriginalText}
                          onChange={(event) => setRewriteOriginalText(event.target.value)}
                          rows={5}
                          placeholder="粘贴爆款口播原文…"
                          className={cn(UI.input, 'resize-y py-3 leading-relaxed')}
                        />
                      </label>
                      <div className="mt-3 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => void handleRewrite()}
                          disabled={rewriteDisabled}
                          className={cn(
                            'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
                            UI.accent
                          )}
                        >
                          {rewriting ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-3.5" />}
                          {rewriting ? '正在仿写 3 个版本…' : '仿写 3 个版本'}
                        </button>
                      </div>

                      {rewriteItems.length > 0 && (
                        <div className="mt-4 space-y-3">
                          {rewriteItems.map((item, index) => (
                            <ResultCard
                              key={index}
                              index={index + 1}
                              badge={item.version}
                              badgeClass="bg-violet-50 text-violet-700 ring-1 ring-violet-200/60"
                              direction="仿写版本"
                              fullText={item.content}
                              wordCount={countCopyChars(item.content)}
                              isLiked={item.isLiked}
                              savedId={item.savedId}
                              onEditCommit={(newText) => handleEditRewrite(index, newText)}
                              onToggleLike={() => handleToggleLike('rewrite', index)}
                              onSave={() =>
                                void handleSaveItem(
                                  { version: item.version, direction: item.version, fullText: item.content, isLiked: item.isLiked },
                                  'rewrite',
                                  index
                                )
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 功能三：文案库 */}
                <section className={cn('overflow-hidden rounded-2xl', UI.card)}>
                  <button
                    type="button"
                    onClick={() => setLibraryOpen((v) => !v)}
                    aria-expanded={libraryOpen}
                    className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left transition-colors hover:bg-slate-50/60 sm:px-6"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70">
                        <BookOpenText className="size-4" />
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">文案库</h3>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                            {library.length}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">已保存的精选文案，支持多设备同步查阅</p>
                      </div>
                    </div>
                    {libraryOpen ? <ChevronUp className="size-4 text-slate-400" /> : <ChevronDown className="size-4 text-slate-400" />}
                  </button>

                  {libraryOpen && (
                    <div className="space-y-3 border-t border-slate-100 p-5 sm:p-6">
                      {library.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-400">
                          还没有保存的文案。生成后点击「存文案库」即可在此同步管理。
                        </div>
                      ) : (
                        library.map((item) => (
                          <div key={item.id} className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 transition-colors hover:bg-white">
                            <div className="mb-2.5 flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={cn(
                                    'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                                    item.type === 'original'
                                      ? item.mode === 'explore'
                                        ? 'bg-violet-50 text-violet-700 ring-1 ring-violet-200/60'
                                        : 'bg-slate-100 text-slate-700'
                                      : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/60'
                                  )}
                                >
                                  {item.type === 'original' ? (item.mode === 'explore' ? '探索型' : '稳定型') : item.version}
                                </span>
                                {item.direction && <span className="truncate text-xs font-medium text-slate-600">{item.direction}</span>}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyLibraryItem(item)}
                                  className={cn(
                                    'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors',
                                    copiedLibraryId === item.id
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                  )}
                                >
                                  {copiedLibraryId === item.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                                  {copiedLibraryId === item.id ? '已复制' : '复制'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleLibraryLike(item)}
                                  className={cn(
                                    'flex size-7 cursor-pointer items-center justify-center rounded-lg border transition-colors',
                                    item.isLiked
                                      ? 'border-amber-200 bg-amber-50 text-amber-500'
                                      : 'border-slate-200 bg-white text-slate-400 hover:text-amber-500'
                                  )}
                                  title="标记精选"
                                >
                                  <Star className={cn('size-3.5', item.isLiked && 'fill-current')} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteLibraryItem(item.id)}
                                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                                  title="删除"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </div>
                            <p className="whitespace-pre-wrap text-sm leading-7 text-slate-800">{item.fullText}</p>
                            <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400 tabular-nums">
                              <span>{item.wordCount} 字</span>
                              <span>{formatHistoryTime(new Date(item.createdAt).getTime())}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
