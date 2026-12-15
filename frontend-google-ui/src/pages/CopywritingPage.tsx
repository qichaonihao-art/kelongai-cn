import { loadSession, saveSession } from '../lib/taskRecovery';
import { pollOriginalTask, pollRewriteTask, WritingTaskEnded } from '../lib/copywriting';
import LearningReferenceReceipt, { type LearningReceipt } from '../components/LearningReferenceReceipt';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookOpenText,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Flame,
  Frame,
  History,
  Layers,
  Loader2,
  PenLine,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  SquareStack,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { type ModuleId } from '@/src/components/ModuleQuickNav';
import ModuleTopBar from '@/src/components/ModuleTopBar';
import GlacierFluidTabs from '@/src/components/GlacierFluidTabs';
import './copywriting.css';
import CreativeSubNav from '@/src/components/CreativeSubNav';
import { cn } from '@/src/lib/utils';
import {
  COPY_PRODUCT_TYPE_META,
  analyzeCopyPainting,
  countCopyChars,
  deleteCopyLibraryItem,
  feedCopyToModelLearning,
  fetchLearningContextPreview,
  generateOriginalCopies,
  listCopyLibrary,
  regenerateCopy,
  rewriteCopy,
  saveCopyLibraryItem,
  updateCopyLibraryItem,
  type CopyLibraryItem,
  type CopyOrigin,
  type CopyOriginalItem,
  type CopyProductType,
  type CopyProfile,
  type CopyRewriteAnalysis,
  type CopyRewriteVersion,
  type LearningContextPreview,
} from '@/src/lib/copywriting';
import {
  blobToFile,
  formatHistoryTime,
  getUploadHistoryItem,
  loadUploadHistorySummaries,
  saveUploadHistory,
  type UploadHistorySummaryItem,
} from '@/src/lib/uploadHistory';

function originOf({ taskId, candidateId, parentCandidateId, referenceUseId }: CopyOrigin) {
  return { taskId, candidateId, parentCandidateId, referenceUseId };
}

interface CopywritingPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToVideo?: () => void;
  onSwitchToClip?: () => void;
  onSwitchToVoiceTransfer?: () => void;
  onSwitchToCopyTransfer?: () => void;
}

interface OriginalResultItem extends CopyOriginalItem {
  initialDraft: string;
  isLiked: boolean;
  savedId: string | null;
  learnedState?: 'idle' | 'learned' | 'starred';
}

interface RewriteResultItem extends CopyRewriteVersion {
  initialDraft: string;
  isLiked: boolean;
  savedId: string | null;
  learnedState?: 'idle' | 'learned' | 'starred';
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

const EMPTY_DRAFT: ProfileDraft = {
  name: '',
  visualDescription: '',
  style: '',
  textCalligraphySeals: '',
  material: '',
  structure: '',
  colors: '',
  suitableScenes: '',
  targetAudiences: '',
  meanings: '',
  sellingPoints: '',
  uncertainClaims: '',
};

function valueToText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(valueToText).filter(Boolean).join('\n');
  if (value && typeof value === 'object') return Object.values(value).map(valueToText).filter(Boolean).join('\n');
  return '';
}

function linesToArray(value: string): string[] {
  return value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
}

function profileToDraft(profile: CopyProfile): ProfileDraft {
  return {
    name: valueToText(profile.name),
    visualDescription: valueToText(profile.visualDescription),
    style: valueToText(profile.style),
    textCalligraphySeals: valueToText(profile.textCalligraphySeals),
    material: valueToText(profile.material),
    structure: valueToText(profile.structure),
    colors: valueToText(profile.colors),
    suitableScenes: valueToText(profile.suitableScenes),
    targetAudiences: valueToText(profile.targetAudiences),
    meanings: valueToText(profile.meanings),
    sellingPoints: valueToText(profile.sellingPoints),
    uncertainClaims: valueToText(profile.uncertainClaims),
  };
}

function draftToProfile(draft: ProfileDraft, productType: CopyProductType): CopyProfile {
  return {
    productType,
    name: draft.name.trim(),
    visualDescription: draft.visualDescription.trim(),
    style: draft.style.trim(),
    textCalligraphySeals: draft.textCalligraphySeals.trim(),
    material: draft.material.trim(),
    structure: draft.structure.trim(),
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
  } catch { /* fallback */ }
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

function estimateSpeechSeconds(chars: number): number {
  return Math.max(1, Math.round(chars / 4.2));
}

const PRODUCT_TYPES: Array<{ id: CopyProductType; icon: typeof Frame }> = [
  { id: 'hanging', icon: Frame },
  { id: 'sticker', icon: SquareStack },
  { id: 'ornament', icon: Layers },
];

const TARGET_LENGTH_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '混合（350 / 250 字）' },
  { value: 150, label: '短口播（约 150 字）' },
  { value: 200, label: '精炼（约 200 字）' },
  { value: 250, label: '中短（约 250 字）' },
  { value: 350, label: '标准（约 350 字）' },
  { value: 500, label: '深度（约 500 字）' },
];

const REWRITE_ANALYSIS_LABELS: Array<{ key: keyof CopyRewriteAnalysis; label: string }> = [
  { key: 'hookMechanism', label: '开头钩子' },
  { key: 'targetAudience', label: '目标人群' },
  { key: 'coreSellingPoint', label: '核心卖点' },
  { key: 'emotionProgression', label: '情绪推进' },
  { key: 'narrativeStructure', label: '叙事结构' },
  { key: 'conversionMethod', label: '转化方式' },
  { key: 'keepableCore', label: '可保留核心' },
  { key: 'claimsToDrop', label: '需剔除虚构/夸大' },
];

function ScriptCard({
  index,
  badge,
  badgeTone,
  direction,
  title,
  fullText,
  learningUsage,
  initialDraft,
  isLiked,
  savedId,
  learnedState,
  onEditCommit,
  onToggleLike,
  onSave,
  onFeedLearning,
  onRegenerate,
  regenerateBusy,
  feedBusy,
}: {
  index: number;
  badge: string;
  badgeTone: 'zinc' | 'teal' | 'amber';
  direction: string;
  title?: string;
  fullText: string;
  learningUsage?: LearningReceipt;
  initialDraft: string;
  isLiked: boolean;
  savedId: string | null;
  learnedState?: 'idle' | 'learned' | 'starred';
  onEditCommit: (nextText: string) => void;
  onToggleLike: () => void;
  onSave: () => void;
  onFeedLearning: (starred: boolean) => void;
  onRegenerate?: () => void;
  regenerateBusy?: boolean;
  feedBusy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fullText);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft(fullText);
  }, [fullText]);

  const chars = countCopyChars(editing ? draft : fullText);
  const seconds = estimateSpeechSeconds(chars);
  const hasHumanEdit = fullText.trim() !== initialDraft.trim();

  const badgeClass =
    badgeTone === 'teal'
      ? 'bg-teal-50 text-teal-800 border-teal-200/80'
      : badgeTone === 'amber'
        ? 'bg-amber-50 text-amber-800 border-amber-200/80'
        : 'bg-zinc-100 text-zinc-700 border-zinc-200';

  async function handleCopy() {
    const ok = await copyToClipboard(editing ? draft : fullText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <article className="rounded-2xl border border-slate-200/85 bg-white p-5 transition-colors hover:border-slate-300">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums">#{String(index + 1).padStart(2, '0')}</span>
          <span className={cn('rounded-md border px-2 py-0.5 text-[11px] font-medium', badgeClass)}>{badge}</span>
          <span className="text-sm font-semibold text-slate-900">{direction}</span>
          {hasHumanEdit && (
            <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
              已手改（喂给学习将提炼去AI味偏好）
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-mono tabular-nums">{chars} 字</span>
          <span className="text-slate-300">|</span>
          <span className="font-mono tabular-nums">约 {seconds} 秒</span>
          <button
            type="button"
            onClick={onToggleLike}
            title={isLiked ? '取消星标' : '星标收藏'}
            aria-label={isLiked ? '取消星标' : '星标收藏'}
            className={cn(
              'ml-1 cursor-pointer rounded-lg p-1.5 transition-colors',
              isLiked ? 'bg-amber-50 text-amber-600' : 'text-slate-400 hover:bg-slate-100 hover:text-amber-500'
            )}
          >
            <Star className={cn('size-4', isLiked && 'fill-current')} />
          </button>
        </div>
      </div>

      {title && !editing && (
        <h3 className="mt-3 text-sm font-semibold text-slate-800">{title}</h3>
      )}

      <div className="mt-3">
        {editing ? (
          <div className="space-y-2.5">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={Math.max(5, Math.min(12, Math.ceil(draft.length / 36)))}
              className="w-full rounded-xl border border-slate-300 bg-[#FAFAFA] p-3.5 text-[15px] leading-7 text-slate-900 outline-none focus:border-zinc-900 focus:bg-white focus:ring-2 focus:ring-zinc-900/10"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(fullText);
                  setEditing(false);
                }}
                className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onEditCommit(draft.trim());
                  setEditing(false);
                }}
                className="cursor-pointer rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                完成修改
              </button>
            </div>
          </div>
        ) : (
          <div
            onClick={() => setEditing(true)}
            title="点击直接修改口播文案"
            className="cursor-text whitespace-pre-wrap rounded-xl px-1 py-1 text-[15px] leading-7 text-slate-800 transition-colors hover:bg-slate-50/90"
          >
            {fullText}
          </div>
        )}
      </div>

      <LearningReferenceReceipt receipt={learningUsage} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
            {copied ? '已复制' : '复制'}
          </button>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <PenLine className="size-3.5" />
            {editing ? '退出编辑' : '修改稿件'}
          </button>
          <button
            type="button"
            onClick={onSave}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
              savedId
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            <Save className="size-3.5" />
            {savedId ? '已存文案库' : '存文案库'}
          </button>
          {onRegenerate && (
            <button
              type="button"
              disabled={regenerateBusy}
              onClick={onRegenerate}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {regenerateBusy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              换一版
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={feedBusy}
            onClick={() => onFeedLearning(false)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-45',
              learnedState === 'learned'
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-teal-200/80 bg-teal-50/50 text-teal-800 hover:bg-teal-100/70'
            )}
          >
            <Brain className="size-3.5" />
            {learnedState === 'learned' ? '已喂给学习' : '喂给模型学习'}
          </button>
          <button
            type="button"
            disabled={feedBusy}
            onClick={() => onFeedLearning(true)}
            title="存入模型学习并标为爆款/跑量有效，后续创作最高权重参考"
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-45',
              learnedState === 'starred'
                ? 'border-amber-300 bg-amber-100 text-amber-900'
                : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/80'
            )}
          >
            <Flame className="size-3.5" />
            {learnedState === 'starred' ? '已标爆款学习' : '标爆款学习'}
          </button>
        </div>
      </div>
    </article>
  );
}

const WRITING_KEY = 'writing-work-v1';
interface WritingSnapshot {
  productType:CopyProductType; activeTab:'original'|'rewrite'|'library'; draft:ProfileDraft;
  extraInfo:string; forbidden:string; copyCount:5|10; targetLength:number; rewriteSource:string;
  originalResults:OriginalResultItem[]; rewriteResults:RewriteResultItem[]; rewriteAnalysis:CopyRewriteAnalysis|null;
  originalId?: string; rewriteId?: string;
}

export default function CopywritingPage({
  onBack,
  onNavigate,
  onSwitchToVideo,
  onSwitchToClip,
  onSwitchToVoiceTransfer,
  onSwitchToCopyTransfer,
}: CopywritingPageProps) {
  const [saved] = useState(()=>loadSession<WritingSnapshot>(WRITING_KEY));
  const [originalId,setOriginalId] = useState(saved?.originalId);
  const [rewriteId,setRewriteId] = useState(saved?.rewriteId);
  const [productType, setProductType] = useState<CopyProductType>(saved?.productType ?? 'hanging');
  const [activeTab, setActiveTab] = useState<'original' | 'rewrite' | 'library'>(saved?.activeTab ?? 'original');

  // Image & profile state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [imageThumb, setImageThumb] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<ProfileDraft>(saved?.draft ?? EMPTY_DRAFT);
  const [extraInfo, setExtraInfo] = useState(saved?.extraInfo ?? '');
  const [forbidden, setForbidden] = useState(saved?.forbidden ?? '');
  const [copyCount, setCopyCount] = useState<5 | 10>(saved?.copyCount ?? 10);
  const [targetLength, setTargetLength] = useState<number>(saved?.targetLength ?? 0);
  const [profileExpanded, setProfileExpanded] = useState(false);

  // History picker
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<UploadHistorySummaryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyPreviewUrls, setHistoryPreviewUrls] = useState<Map<number, string>>(() => new Map());
  const historyTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const urls = new Map<number, string>();
    if (historyOpen) {
      for (const item of historyItems) {
        if (item.previewBlob) urls.set(item.id, URL.createObjectURL(item.previewBlob));
      }
    }
    setHistoryPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [historyItems, historyOpen]);

  function closeHistoryPicker() {
    setHistoryOpen(false);
    historyTrigger.current?.focus({ preventScroll: true });
  }

  // Model learning live preview
  const [learningPreview, setLearningPreview] = useState<LearningContextPreview | null>(null);

  // Work state
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<{ completed: number; total: number } | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [feedingKey, setFeedingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Original copies
  const [originalResults, setOriginalResults] = useState<OriginalResultItem[]>(saved?.originalResults ?? []);
  const [modeFilter, setModeFilter] = useState<'all' | 'stable' | 'explore'>('all');

  // Rewrite state
  const [rewriteSource, setRewriteSource] = useState(saved?.rewriteSource ?? '');
  const [rewriting, setRewriting] = useState(false);
  const [rewriteAnalysis, setRewriteAnalysis] = useState<CopyRewriteAnalysis | null>(saved?.rewriteAnalysis ?? null);
  const [rewriteResults, setRewriteResults] = useState<RewriteResultItem[]>(saved?.rewriteResults ?? []);

  useEffect(()=>{
    saveSession(WRITING_KEY,{productType,activeTab,draft,extraInfo,forbidden,copyCount,targetLength,rewriteSource,
      originalResults,rewriteResults,rewriteAnalysis,originalId,rewriteId},30*60_000);
  },[productType,activeTab,draft,extraInfo,forbidden,copyCount,targetLength,rewriteSource,
    originalResults,rewriteResults,rewriteAnalysis,originalId,rewriteId]);

  useEffect(()=>{
    let disposed = false;
    if (saved?.originalId) void handleGenerateOriginal(saved.originalId,()=>disposed);
    if (saved?.rewriteId) void handleRewrite(saved.rewriteId,()=>disposed);
    return ()=>{ disposed=true; };
  },[]);

  // Library state
  const [libraryItems, setLibraryItems] = useState<CopyLibraryItem[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryLikedOnly, setLibraryLikedOnly] = useState(false);
  const [libraryLoading, setLibraryLoading] = useState(false);

  const meta = COPY_PRODUCT_TYPE_META[productType];

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  // Debounced preview of what team learning memory is active for the current product
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchLearningContextPreview({
        name: draft.name,
        productType,
        theme: `${draft.visualDescription} ${draft.meanings}`.trim(),
        scenes: draft.suitableScenes,
      }).then((res) => {
        if (!cancelled) setLearningPreview(res);
      });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft.name, draft.visualDescription, draft.meanings, draft.suitableScenes, productType]);

  const refreshLibrary = useCallback(async (q?: string) => {
    setLibraryLoading(true);
    try {
      const items = await listCopyLibrary(q);
      setLibraryItems(items);
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取文案库失败');
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'library') {
      const timer = setTimeout(() => {
        void refreshLibrary(librarySearch.trim());
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [activeTab, librarySearch, refreshLibrary]);

  async function selectImageFile(file: File, remember = true) {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    const url = URL.createObjectURL(file);
    setImageFile(file);
    setImagePreviewUrl(url);
    setError('');
    try {
      const thumb = await fileToThumbnailDataUrl(file);
      setImageThumb(thumb);
    } catch {
      setImageThumb('');
    }
    if (remember) {
      try {
        await saveUploadHistory(file, 'image', 'copywriting-product');
      } catch { /* non-blocking */ }
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void selectImageFile(file);
    }
  }

  async function openHistoryPicker() {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const [current, general] = await Promise.all([
        loadUploadHistorySummaries('image', 'copywriting-product'),
        loadUploadHistorySummaries(),
      ]);
      const legacy = general.filter((item) => String(item.kind) === 'creative-painting-image');
      setHistoryItems([...current, ...legacy].sort((a, b) => b.timestamp - a.timestamp).slice(0, 24));
    } catch {
      setHistoryError('读取历史图库失败，请重试。');
    } finally {
      setHistoryLoading(false);
    }
  }

  async function pickFromHistory(id: number) {
    try {
      const item = await getUploadHistoryItem(id);
      if (!item) throw new Error('历史图片已过期，请重新上传原图。');
      await selectImageFile(blobToFile(item), false);
      closeHistoryPicker();
    } catch (historyReadError) {
      setHistoryError(historyReadError instanceof Error ? historyReadError.message : '读取历史图片失败。');
    }
  }

  async function handleAnalyze() {
    if (!imageFile) {
      setError(`请先上传一张${meta.shortLabel}图片，或者直接在下方填写产品名称后直接生成。`);
      return;
    }
    setAnalyzing(true);
    setError('');
    setNotice('');
    try {
      const profile = await analyzeCopyPainting(imageFile, {
        productType,
        name: draft.name,
        extraInfo,
        sellingPoints: draft.sellingPoints,
        forbidden,
      });
      setDraft(profileToDraft(profile));
      setProfileExpanded(true);
      setNotice(`已识别「${profile.name || meta.shortLabel}」档案，可微调后直接生成口播文案。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '图片分析失败');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleGenerateOriginal(resumeId?:string, disposed=()=>false) {
    if (!resumeId && originalId && !window.confirm('上次任务结果尚未确认，建议先查原任务。确定重新生成并可能再次计费？')) return;
    const profile = draftToProfile(draft, productType);
    if (!resumeId && !profile.name && !profile.visualDescription && !extraInfo.trim()) {
      setError('请至少上传图片识别，或在左侧填写「产品名称」或「卖点/补充说明」。');
      return;
    }
    setGenerating(true);
    setGenProgress({ completed: 0, total: copyCount });
    setError('');
    setNotice('');
    if (!resumeId) setActiveTab('original');
    try {
      const copies = resumeId ? await pollOriginalTask(resumeId) : await generateOriginalCopies(profile, {
        onAccepted:setOriginalId,
        productType,
        extraInfo,
        forbidden,
        count: copyCount,
        targetLength: targetLength || null,
        onProgress: (completed, total) => setGenProgress({ completed, total }),
      });
      if (disposed()) return;
      setOriginalId(undefined);
      setOriginalResults(
        copies.map((item) => ({
          ...item,
          initialDraft: item.fullText,
          isLiked: false,
          savedId: null,
          learnedState: 'idle',
        }))
      );
      if (copies.length < copyCount) setError(`任务未全部完成，已保留 ${copies.length}/${copyCount} 条文案，请先查看已有成果。`);
      else setNotice(`已生成 ${copies.length} 条${meta.shortLabel}口播文案。点击正文即可直接修改。`);
    } catch (e) {
      if (disposed()) return;
      if (e instanceof WritingTaskEnded) setOriginalId(undefined);
      setError(e instanceof Error ? e.message : '原创文案生成失败');
    } finally {
      if (disposed()) return;
      setGenerating(false);
      setGenProgress(null);
    }
  }

  async function handleRegenerateOne(item: OriginalResultItem) {
    setRegeneratingId(item.id);
    setError('');
    try {
      const profile = draftToProfile(draft, productType);
      const excludeTexts = originalResults.filter((r) => r.id !== item.id).map((r) => r.fullText);
      const next = await regenerateCopy(
        profile,
        { taskId: item.taskId, parentCandidateId: item.candidateId, mode: item.mode, direction: item.direction, targetLength: item.targetLength },
        { productType, extraInfo, forbidden, excludeTexts }
      );
      setOriginalResults((prev) =>
        prev.map((row) =>
          row.id === item.id && row.candidateId === item.candidateId
            ? { ...next, id: item.id, initialDraft: next.fullText, isLiked: false, savedId: null, learnedState: 'idle' }
            : row
        )
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '重新生成失败');
    } finally {
      setRegeneratingId(null);
    }
  }

  async function handleRewrite(resumeId?:string, disposed=()=>false) {
    if (!resumeId && !rewriteSource.trim()) {
      setError('请先粘贴需要仿写的爆款参考文案。');
      return;
    }
    if (!resumeId && rewriteId && !window.confirm('上次任务结果尚未确认，建议先查原任务。确定重新生成并可能再次计费？')) return;
    const profile = draftToProfile(draft, productType);
    if (!resumeId && !profile.name && !profile.visualDescription && !extraInfo.trim()) {
      setError('请先在左侧填写产品名称或上传图片识别，否则模型不知道要改写成哪款产品。');
      return;
    }
    setRewriting(true);
    setError('');
    setNotice('');
    try {
      const res = resumeId ? await pollRewriteTask(resumeId) : await rewriteCopy(rewriteSource.trim(), profile, {
        onAccepted:setRewriteId,
        productType,
        extraInfo,
        forbidden,
      });
      if (disposed()) return;
      setRewriteId(undefined);
      setRewriteAnalysis(res.analysis);
      setRewriteResults(
        res.versions.map((v) => ({
          ...v,
          initialDraft: v.content,
          isLiked: false,
          savedId: null,
          learnedState: 'idle',
        }))
      );
      setNotice(`已完成结构拆解并结合团队风格生成 ${res.versions.length} 个仿写版本。`);
    } catch (e) {
      if (disposed()) return;
      if (e instanceof WritingTaskEnded) setRewriteId(undefined);
      setError(e instanceof Error ? e.message : '爆款仿写失败');
    } finally {
      if (disposed()) return;
      setRewriting(false);
    }
  }

  async function handleSaveOriginal(item: OriginalResultItem) {
    try {
      const profile = draftToProfile(draft, productType);
      if (item.savedId) {
        await updateCopyLibraryItem(item.savedId, {
          fullText: item.fullText,
          wordCount: countCopyChars(item.fullText),
          isLiked: item.isLiked,
        });
        setNotice('已更新文案库中的稿件');
      } else {
        const saved = await saveCopyLibraryItem({
          ...originOf(item),
          type: 'original',
          profile,
          imageThumb,
          extraInfo,
          forbidden,
          mode: item.mode,
          direction: item.direction,
          fullText: item.fullText,
          wordCount: countCopyChars(item.fullText),
          isLiked: item.isLiked,
          model: 'doubao',
        });
        setOriginalResults((prev) => prev.map((r) => (r.id === item.id && r.candidateId === item.candidateId ? { ...r, savedId: saved.id } : r)));
        setNotice('已存入文案库');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    }
  }

  async function handleSaveRewrite(item: RewriteResultItem, idx: number) {
    try {
      const profile = draftToProfile(draft, productType);
      if (item.savedId) {
        await updateCopyLibraryItem(item.savedId, {
          fullText: item.content,
          wordCount: countCopyChars(item.content),
          isLiked: item.isLiked,
        });
        setNotice('已更新文案库中的仿写稿件');
      } else {
        const saved = await saveCopyLibraryItem({
          ...originOf(item),
          type: 'rewrite',
          profile,
          imageThumb,
          extraInfo,
          forbidden,
          originalText: rewriteSource,
          version: item.version,
          direction: item.version,
          fullText: item.content,
          wordCount: countCopyChars(item.content),
          isLiked: item.isLiked,
          model: 'doubao',
        });
        setRewriteResults((prev) => prev.map((r, i) => (i === idx && r.candidateId === item.candidateId ? { ...r, savedId: saved.id } : r)));
        setNotice('已存入文案库');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    }
  }

  async function handleFeedToLearning(
    key: string,
    payload: CopyOrigin & { text: string; draft: string; original?: string; starred: boolean },
    onSuccess: (state: 'learned' | 'starred') => void
  ) {
    setFeedingKey(key);
    setError('');
    try {
      await feedCopyToModelLearning({
        ...originOf(payload),
        text: payload.text,
        draft: payload.draft !== payload.text ? payload.draft : undefined,
        original: payload.original,
        product: { name: draft.name.trim() || undefined, category: meta.shortLabel },
        starred: payload.starred,
      });
      onSuccess(payload.starred ? 'starred' : 'learned');
      setNotice(
        payload.starred
          ? '已存入「模型学习」并标为爆款/跑量有效，后续创作将最高权重参考。'
          : payload.draft !== payload.text
            ? '已存入「模型学习」，后台空闲时将同时提炼你的手改去 AI 味偏好。'
            : '已存入「模型学习」，后台空闲时将自动提炼并供后续创作参考。'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '存入模型学习失败');
    } finally {
      setFeedingKey(null);
    }
  }

  const filteredOriginals = useMemo(() => {
    if (modeFilter === 'all') return originalResults;
    return originalResults.filter((item) => item.mode === modeFilter);
  }, [originalResults, modeFilter]);

  const filteredLibrary = useMemo(() => {
    if (!libraryLikedOnly) return libraryItems;
    return libraryItems.filter((item) => item.isLiked);
  }, [libraryItems, libraryLikedOnly]);

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-[#FAFAFA] px-3 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-zinc-900 focus:bg-white focus:ring-2 focus:ring-zinc-900/10';

  const hasBrainMemory = Boolean(
    learningPreview &&
      (learningPreview.teamWritingCount > 0 ||
        learningPreview.avoidCount > 0 ||
        learningPreview.examplesCount > 0 ||
        learningPreview.crossCategoryCount > 0)
  );

  return (
    <div className="copywriting-v2 flex min-h-screen flex-col bg-[#F6F7F9] text-slate-900">
      {/* Sticky Minimal Top Bar */}
      <ModuleTopBar
        current="creative"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <CreativeSubNav
            current="copy"
            onSwitchVideo={onSwitchToVideo}
            onSwitchClip={onSwitchToClip}
            onSwitchCopy={() => {}}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer}
            onSwitchCopyTransfer={onSwitchToCopyTransfer}
          />
        }
        subRight={
          <button
            type="button"
            onClick={() => onNavigate('learning')}
            className="glacier-bar-btn glacier-bar-btn-tint"
          >
            <Brain className="size-3.5" />
            <span>团队大脑：{learningPreview?.totalReady || 0} 条记忆</span>
            <ArrowUpRight className="size-3.5 opacity-70" />
          </button>
        }
      />

      <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 md:px-6">
        {/* Editorial Header + Product Type Switcher */}
        <section className="cw-card mb-5 flex flex-col gap-4 rounded-2xl border border-slate-200/85 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-(--g2-ink)">文案创作</h1>
            <p className="mt-1 text-sm text-(--g2-muted)">
              接入「模型学习」团队记忆与去 AI 味偏好，按产品形态自动锁定物理事实，写出自然活人感口播。
            </p>
          </div>

          <GlacierFluidTabs activeKey={productType} className="cw-tabs inline-flex flex-wrap items-center gap-1" role="tablist" aria-label="选择产品形态">
            {PRODUCT_TYPES.map(({ id, icon: Icon }) => {
              const info = COPY_PRODUCT_TYPE_META[id];
              const active = productType === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-fluid-active={active ? 'true' : undefined}
                  onClick={() => {
                    setProductType(id);
                    setError('');
                  }}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-transparent px-3.5 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'text-(--g2-secondary) hover:text-(--g2-ink)'
                  )}
                >
                  <Icon className="size-4" />
                  <span>{info.shortLabel}</span>
                </button>
              );
            })}
          </GlacierFluidTabs>
        </section>

        {/* Live Team Brain Status Strip */}
        <section className="cw-brain-strip mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/75 bg-teal-50/45 px-4 py-3 text-xs text-teal-950">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-teal-900">
              <Brain className="size-4 text-teal-700" />
              当前可匹配的团队记忆（生成前预览）
            </span>
            {hasBrainMemory && learningPreview ? (
              <>
                <span className="rounded-md bg-white/90 px-2 py-0.5 text-teal-800">
                  通用写法 {learningPreview.teamWritingCount} 条
                </span>
                <span className="rounded-md bg-white/90 px-2 py-0.5 text-orange-800">
                  去AI味偏好 {learningPreview.avoidCount} 条
                </span>
                <span className="rounded-md bg-white/90 px-2 py-0.5 text-slate-700">
                  同形态产品参考 {learningPreview.examplesCount} 条
                  {learningPreview.starredCount > 0 ? `（含爆款 ${learningPreview.starredCount}）` : ''}
                </span>
                {learningPreview.crossCategoryCount > 0 && (
                  <span className="rounded-md bg-white/90 px-2 py-0.5 text-teal-800">
                    跨形态同主题思路 {learningPreview.crossCategoryCount} 条
                  </span>
                )}
              </>
            ) : (
              <span className="text-teal-800/80">
                已启用基础活人感口播规范。填写产品名或在「模型学习」积累记录后，这里会自动命中团队专属表达。
              </span>
            )}
          </div>
          <span className="text-[11px] text-teal-800/80">物理事实锁定：{meta.materialSummary}</span>
        </section>

        {/* Alerts */}
        {error && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            <span className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              {error}
              {originalId && !generating && <button type="button" className="underline" onClick={()=>void handleGenerateOriginal(originalId)}>查原创任务</button>}
              {rewriteId && !rewriting && <button type="button" className="underline" onClick={()=>void handleRewrite(rewriteId)}>查仿写任务</button>}
            </span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer text-red-500 hover:text-red-800" aria-label="关闭错误">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {notice && !error && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer text-emerald-600 hover:text-emerald-900" aria-label="关闭提示">
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* 12-Col Asymmetric Studio Workspace */}
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* LEFT RAIL: Product Setup & Optional Image Analysis */}
          <aside className="space-y-4 lg:sticky lg:top-28 lg:col-span-4">
            <section className="cw-card rounded-2xl border border-slate-200/85 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">产品资料（{meta.shortLabel}）</h2>
                <button
                  type="button"
                  ref={historyTrigger}
                  onClick={() => void openHistoryPicker()}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  <History className="size-3.5" />历史图库
                </button>
              </div>

              {/* Compact Image Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  'cw-dropzone mt-3 rounded-xl border border-dashed p-3 transition-colors',
                  isDragging ? 'border-[#105ec6] bg-[#e9f4ff]' : 'border-slate-300 bg-[#FAFAFA]'
                )}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void selectImageFile(f);
                    e.target.value = '';
                  }}
                />
                {imagePreviewUrl ? (
                  <div className="flex items-center gap-3">
                    <img
                      src={imagePreviewUrl}
                      alt="产品图预览"
                      className="size-16 shrink-0 rounded-lg border border-slate-200 object-cover"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="truncate text-xs font-medium text-slate-700">{imageFile?.name || '已选择产品图'}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={analyzing}
                          onClick={() => void handleAnalyze()}
                          className="cw-primary-btn inline-flex cursor-pointer items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                        >
                          {analyzing ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                          {analyzing ? '识别中…' : '识别画面档案'}
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          换图
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <Upload className="size-4 text-slate-400" />
                    <span>上传{meta.shortLabel}图片自动识别（可选，也可直接手填开写）</span>
                  </button>
                )}
              </div>

              {/* Core Inputs */}
              <div className="mt-4 space-y-3">
                <label className="block text-xs font-medium text-slate-700">
                  产品名称
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder={meta.namePlaceholder}
                    className={`${inputClass} mt-1`}
                  />
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  本次想突出的卖点 / 补充要求
                  <textarea
                    value={extraInfo}
                    onChange={(e) => setExtraInfo(e.target.value)}
                    rows={3}
                    placeholder="例如：主打送父母或书房自用，强调每天抬头看一眼心能静下来，不要太夸张"
                    className={`${inputClass} mt-1 resize-y`}
                  />
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  禁说词 / 避雷项（可选）
                  <input
                    value={forbidden}
                    onChange={(e) => setForbidden(e.target.value)}
                    placeholder="例如：不要提价格、不要说限量"
                    className={`${inputClass} mt-1`}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs font-medium text-slate-700">
                    生成条数
                    <select
                      value={copyCount}
                      onChange={(e) => setCopyCount(Number(e.target.value) === 5 ? 5 : 10)}
                      className={`${inputClass} mt-1`}
                    >
                      <option value={5}>5 条（快速出稿）</option>
                      <option value={10}>10 条（全方向）</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    目标字数
                    <select
                      value={targetLength}
                      onChange={(e) => setTargetLength(Number(e.target.value))}
                      className={`${inputClass} mt-1`}
                    >
                      {TARGET_LENGTH_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {/* Collapsible Detailed Profile */}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setProfileExpanded((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  <span>详细画面与产品档案（画面内容 / 寓意 / 场景）</span>
                  {profileExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>

                {profileExpanded && (
                  <div className="mt-3 space-y-2.5">
                    <label className="block text-xs text-slate-500">
                      画面主体与内容
                      <textarea
                        rows={2}
                        value={draft.visualDescription}
                        onChange={(e) => setDraft({ ...draft, visualDescription: e.target.value })}
                        className={`${inputClass} mt-1 resize-y`}
                      />
                    </label>
                    <label className="block text-xs text-slate-500">
                      文字、书法与印章
                      <input
                        value={draft.textCalligraphySeals}
                        onChange={(e) => setDraft({ ...draft, textCalligraphySeals: e.target.value })}
                        className={`${inputClass} mt-1`}
                      />
                    </label>
                    <label className="block text-xs text-slate-500">
                      {meta.structureLabel}
                      <input
                        value={draft.structure}
                        onChange={(e) => setDraft({ ...draft, structure: e.target.value })}
                        className={`${inputClass} mt-1`}
                      />
                    </label>
                    <label className="block text-xs text-slate-500">
                      {meta.sceneLabel}
                      <textarea
                        rows={2}
                        placeholder={meta.scenePlaceholder}
                        value={draft.suitableScenes}
                        onChange={(e) => setDraft({ ...draft, suitableScenes: e.target.value })}
                        className={`${inputClass} mt-1 resize-y`}
                      />
                    </label>
                    <label className="block text-xs text-slate-500">
                      核心寓意 / 情绪价值（每行一个）
                      <textarea
                        rows={2}
                        value={draft.meanings}
                        onChange={(e) => setDraft({ ...draft, meanings: e.target.value })}
                        className={`${inputClass} mt-1 resize-y`}
                      />
                    </label>
                    <label className="block text-xs text-slate-500">
                      产品卖点（每行一个）
                      <textarea
                        rows={2}
                        value={draft.sellingPoints}
                        onChange={(e) => setDraft({ ...draft, sellingPoints: e.target.value })}
                        className={`${inputClass} mt-1 resize-y`}
                      />
                    </label>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={generating || analyzing}
                onClick={() => void handleGenerateOriginal()}
                className="cw-primary-btn mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
                <span>
                  {generating
                    ? `正在结合团队记忆生成（${genProgress?.completed ?? 0}/${genProgress?.total ?? copyCount}）…`
                    : `生成 ${copyCount} 条${meta.shortLabel}口播文案`}
                </span>
              </button>
            </section>
          </aside>

          {/* RIGHT CANVAS: Script Generation, Rewrite & Library */}
          <section className="space-y-4 lg:col-span-8">
            {/* Mode Tabs */}
            <div className="cw-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white px-4 py-3">
              <GlacierFluidTabs activeKey={activeTab} className="cw-tabs inline-flex flex-wrap items-center gap-1" role="tablist" aria-label="文案创作模式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'original'}
                  data-fluid-active={activeTab === 'original' ? 'true' : undefined}
                  onClick={() => setActiveTab('original')}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors',
                    activeTab === 'original' ? 'bg-zinc-900 text-white' : 'text-(--g2-secondary) hover:text-(--g2-ink)'
                  )}
                >
                  <FileText className="size-4" />
                  原创口播
                  {originalResults.length > 0 && <span className="font-mono text-xs opacity-80">({originalResults.length})</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'rewrite'}
                  data-fluid-active={activeTab === 'rewrite' ? 'true' : undefined}
                  onClick={() => setActiveTab('rewrite')}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors',
                    activeTab === 'rewrite' ? 'bg-zinc-900 text-white' : 'text-(--g2-secondary) hover:text-(--g2-ink)'
                  )}
                >
                  <Sparkles className="size-4" />
                  爆款仿写
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'library'}
                  data-fluid-active={activeTab === 'library' ? 'true' : undefined}
                  onClick={() => setActiveTab('library')}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors',
                    activeTab === 'library' ? 'bg-zinc-900 text-white' : 'text-(--g2-secondary) hover:text-(--g2-ink)'
                  )}
                >
                  <BookOpenText className="size-4" />
                  文案库
                </button>
              </GlacierFluidTabs>

              {activeTab === 'original' && originalResults.length > 0 && (
                <div className="flex items-center gap-1 text-xs">
                  {(['all', 'stable', 'explore'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModeFilter(m)}
                      className={cn(
                        'cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors',
                        modeFilter === m ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
                      )}
                    >
                      {m === 'all' ? '全部' : m === 'stable' ? '稳定型' : '探索型'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* TAB 1: ORIGINAL COPIES */}
            {activeTab === 'original' && (
              <div className="space-y-4">
                {generating && genProgress && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                      <span className="flex items-center gap-2">
                        <Loader2 className="size-4 animate-spin text-teal-700" />
                        正在按「{meta.shortLabel}」事实与团队写法逐条创作…
                      </span>
                      <span className="font-mono tabular-nums">
                        {genProgress.completed} / {genProgress.total}
                      </span>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-teal-700 transition-all duration-300"
                        style={{ width: `${Math.max(8, Math.round((genProgress.completed / Math.max(1, genProgress.total)) * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                {!generating && filteredOriginals.length === 0 && (
                  <div className="cw-card rounded-2xl border border-dashed border-[#b6d3ee] bg-white px-6 py-16 text-center">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                      <FileText className="size-5" />
                    </div>
                    <h3 className="mt-3 text-base font-semibold text-slate-900">从左侧选择形态并开始创作</h3>
                    <p className="mx-auto mt-1.5 max-w-md text-xs leading-6 text-slate-500">
                      支持挂画、贴画、摆件三种形态。上传图片识别或直接输入产品名即可生成口播；手改后点「喂给模型学习」，平台会越写越像你们自己人。
                    </p>
                  </div>
                )}

                {filteredOriginals.map((item, idx) => (
                  <ScriptCard
                    key={item.id}
                    index={idx}
                    badge={item.mode === 'explore' ? '探索视角' : '稳定转化'}
                    badgeTone={item.mode === 'explore' ? 'amber' : 'teal'}
                    direction={item.direction}
                    title={item.title}
                    fullText={item.fullText}
                    learningUsage={item.learningUsage}
                    initialDraft={item.initialDraft}
                    isLiked={item.isLiked}
                    savedId={item.savedId}
                    learnedState={item.learnedState}
                    regenerateBusy={regeneratingId === item.id}
                    feedBusy={feedingKey === `orig-${item.id}`}
                    onEditCommit={(nextText) =>
                      setOriginalResults((prev) =>
                        prev.map((r) => (r.id === item.id ? { ...r, fullText: nextText, learnedState: 'idle' } : r))
                      )
                    }
                    onToggleLike={() =>
                      setOriginalResults((prev) =>
                        prev.map((r) => (r.id === item.id ? { ...r, isLiked: !r.isLiked } : r))
                      )
                    }
                    onSave={() => void handleSaveOriginal(item)}
                    onRegenerate={() => void handleRegenerateOne(item)}
                    onFeedLearning={(starred) =>
                      void handleFeedToLearning(
                        `orig-${item.id}`,
                        { ...originOf(item), text: item.fullText, draft: item.initialDraft, starred },
                        (state) =>
                          setOriginalResults((prev) =>
                            prev.map((r) => (r.id === item.id && r.candidateId === item.candidateId ? { ...r, learnedState: state } : r))
                          )
                      )
                    }
                  />
                ))}
              </div>
            )}

            {/* TAB 2: REWRITE */}
            {activeTab === 'rewrite' && (
              <div className="space-y-4">
                <div className="cw-card rounded-2xl border border-slate-200/85 bg-white p-5">
                  <label className="block text-sm font-semibold text-slate-900">
                    粘贴参考爆款文案
                    <textarea
                      value={rewriteSource}
                      onChange={(e) => setRewriteSource(e.target.value)}
                      rows={5}
                      placeholder="粘贴抖音/视频号里跑量好的同行口播文案，模型会先拆解结构，再按当前「挂画 / 贴画 / 摆件」事实与我们团队的口语风格重写 3 个版本"
                      className={`${inputClass} mt-2 resize-y leading-6`}
                    />
                  </label>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-xs text-slate-400">当前字数：{countCopyChars(rewriteSource)} 字</span>
                    <button
                      type="button"
                      disabled={rewriting || !rewriteSource.trim()}
                      onClick={() => void handleRewrite()}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {rewriting ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                      {rewriting ? '正在拆解并重写 3 个版本…' : `用团队风格仿写为${meta.shortLabel}`}
                    </button>
                  </div>
                </div>

                {rewriteAnalysis && (
                  <div className="cw-card rounded-2xl border border-slate-200/85 bg-white p-5">
                    <h3 className="text-sm font-semibold text-slate-900">原爆款结构拆解</h3>
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      {REWRITE_ANALYSIS_LABELS.map(({ key, label }) => {
                        const val = valueToText(rewriteAnalysis[key]);
                        if (!val) return null;
                        return (
                          <div key={key} className="rounded-xl bg-[#FAFAFA] px-3.5 py-2.5 text-xs">
                            <div className="font-medium text-slate-500">{label}</div>
                            <div className="mt-1 leading-5 text-slate-800">{val}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {rewriteResults.map((item, idx) => (
                  <ScriptCard
                    key={`${item.version}-${idx}`}
                    index={idx}
                    badge="爆款仿写"
                    badgeTone="zinc"
                    direction={item.version}
                    fullText={item.content}
                    learningUsage={item.learningUsage}
                    initialDraft={item.initialDraft}
                    isLiked={item.isLiked}
                    savedId={item.savedId}
                    learnedState={item.learnedState}
                    feedBusy={feedingKey === `rew-${idx}`}
                    onEditCommit={(nextText) =>
                      setRewriteResults((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, content: nextText, learnedState: 'idle' } : r))
                      )
                    }
                    onToggleLike={() =>
                      setRewriteResults((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, isLiked: !r.isLiked } : r))
                      )
                    }
                    onSave={() => void handleSaveRewrite(item, idx)}
                    onFeedLearning={(starred) =>
                      void handleFeedToLearning(
                        `rew-${idx}`,
                        { ...originOf(item), text: item.content, draft: item.initialDraft, original: rewriteSource, starred },
                        (state) =>
                          setRewriteResults((prev) =>
                            prev.map((r, i) => (i === idx && r.candidateId === item.candidateId ? { ...r, learnedState: state } : r))
                          )
                      )
                    }
                  />
                ))}
              </div>
            )}

            {/* TAB 3: LIBRARY */}
            {activeTab === 'library' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/85 bg-white p-4">
                  <label className="relative min-w-52 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
                    <input
                      value={librarySearch}
                      onChange={(e) => setLibrarySearch(e.target.value)}
                      placeholder="搜索产品名或文案内容"
                      className={`${inputClass} pl-9`}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setLibraryLikedOnly((v) => !v)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                      libraryLikedOnly
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    )}
                  >
                    <Star className={cn('size-3.5', libraryLikedOnly && 'fill-current')} />
                    只看星标
                  </button>
                </div>

                {libraryLoading ? (
                  <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
                    <Loader2 className="mr-2 size-4 animate-spin" />读取文案库…
                  </div>
                ) : filteredLibrary.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-sm text-slate-500">
                    暂无已保存文案。在原创口播或爆款仿写中点击「存文案库」即可归档。
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredLibrary.map((item) => (
                      <article key={item.id} className="rounded-2xl border border-slate-200/85 bg-white p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{item.profile?.name || '未命名产品'}</span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {item.type === 'rewrite' ? `仿写 · ${item.version || ''}` : item.direction || '原创'}
                            </span>
                            <span className="font-mono text-xs text-slate-400 tabular-nums">{item.wordCount} 字</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void copyToClipboard(item.fullText).then(() => setNotice('已复制文案'))}
                              className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                            >
                              复制
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void feedCopyToModelLearning({
                                  text: item.fullText,
                                  product: { name: item.profile?.name },
                                  ...originOf(item),
                                  starred: false,
                                }).then(() => setNotice('已存入「模型学习」'))
                              }
                              className="cursor-pointer rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                            >
                              喂给学习
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteCopyLibraryItem(item.id);
                                setLibraryItems((prev) => prev.filter((x) => x.id !== item.id));
                              }}
                              aria-label="删除文案"
                              className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">{item.fullText}</p>
                        <p className="mt-2 text-[11px] text-slate-400">{new Date(item.updatedAt).toLocaleString('zh-CN')}</p>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* History Picker Modal */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4" onClick={closeHistoryPicker}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择历史上传的产品图"
            className="max-h-[80dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border bg-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeHistoryPicker();
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">历史上传的产品图</h3>
              <button type="button" autoFocus onClick={closeHistoryPicker} className="cursor-pointer text-slate-400 hover:text-slate-700" aria-label="关闭">
                <X className="size-5" />
              </button>
            </div>
            {!!historyError && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{historyError}</p>}
            {historyLoading ? (
              <p role="status" className="py-8 text-center text-sm text-slate-600">正在读取历史图库…</p>
            ) : historyItems.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">暂无历史上传记录。</p>
            ) : (
              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {historyItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void pickFromHistory(item.id)}
                    className="group cursor-pointer overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition-colors hover:border-zinc-900"
                  >
                    {historyPreviewUrls.get(item.id) ? (
                      <img src={historyPreviewUrls.get(item.id)} alt={item.name} className="aspect-square w-full object-cover" />
                    ) : (
                      <div className="flex aspect-square items-center justify-center text-xs text-slate-400">无预览</div>
                    )}
                    <div className="p-2">
                      <div className="truncate text-xs font-medium text-slate-700">{item.name}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">{formatHistoryTime(item.timestamp)}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
