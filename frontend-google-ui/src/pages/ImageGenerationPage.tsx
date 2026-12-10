import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type MouseEvent } from "react";
import {
  Loader2,
  Trash2,
  Download,
  AlertCircle,
  X,
  CheckCircle2,
  ChevronDown,
  Clock,
  FolderOpen,
  ImagePlus,
  Plus,
  PanelLeft,
  RotateCcw,
  Send,
  Sparkles,
  History,
  Brush,
  Layers,
  ZoomIn,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import ModuleQuickNav, { type ModuleId } from "@/src/components/ModuleQuickNav";
import NanoArtworkEditor from "@/src/components/NanoArtworkEditor";
import NanoLayerResult from "@/src/components/NanoLayerResult";
import { artworkResultUrl, downloadArtwork, getArtworkText, NANO_MODEL_ID, NANO_PRICES, NANO_UPSCALE_TIERS, nanoUpscaleOptions, nanoUpscaleQuote, nanoYuan, renderArtworkPng, type NanoTier, type NanoUpscaleTier } from "@/src/lib/nanoArtwork";
import HomeBackButton from "@/src/components/HomeBackButton";
import { cn } from "@/src/lib/utils";
import "./copy-transfer.css";
import {
  type ImageTask,
  type DownloadProgress,
  createImageTask,
  getImageTaskStatus,
  getImageTasks,
  deleteImageTask,
  getImageConfigStatus,
  replaceImageTaskSnapshot,
  saveImageTaskSnapshot,
  getImageTaskResultBlob,
  getImageTaskPreviewUrl,
  readResponseBlobWithProgress,
} from "@/src/lib/image";
import {
  saveUploadHistory,
  loadUploadHistorySummaries,
  getUploadHistoryItem,
  deleteUploadHistory,
  blobToFile,
  formatHistoryTime,
  type UploadHistorySummaryItem,
} from "@/src/lib/uploadHistory";
import {
  clearSavedImageDirectory,
  formatResolutionFolderName,
  loadSavedImageDirectory,
  pickImageSaveDirectory,
  saveImageToResolutionFolder,
  supportsLocalDirectorySave,
} from "@/src/lib/imageLocalSave";

interface ImageGenerationPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

type ImageModelFamily = 'gpt' | 'seedream' | 'nano';
type SeedreamResolution = '1K' | '1.5K' | '2K';

const SEEDREAM_MODEL_ID = 'doubao-seedream-5-5-261028';

const IMAGE_MODELS: Array<{
  value: ImageModelFamily;
  label: string;
  badge: string;
  description: string;
}> = [
  { value: 'gpt', label: 'ChatGPT 2.6', badge: '1K-4K', description: 'GPT Image 2.6 Sunburst，支持 5:4 等全比例与最高画质' },
  { value: 'nano', label: 'Nano Banana 3', badge: '1K–8K', description: '低成本草稿、圈选精修、文字排版与 8K 定稿' },
  { value: 'seedream', label: '豆包 Seedream 5.5', badge: '1K-2K', description: 'Doubao-Seedream-5.5（火山方舟），支持 1K / 1.5K / 2K PNG 与原生透明背景' },
];

const GPT_SIZE_OPTIONS = [
  { value: '1:1', label: '1:1' },
  { value: '3:2', label: '3:2' },
  { value: '2:3', label: '2:3' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '5:4', label: '5:4' },
  { value: '4:5', label: '4:5' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '2:1', label: '2:1' },
  { value: '1:2', label: '1:2' },
  { value: '21:9', label: '21:9' },
  { value: '9:21', label: '9:21' },
  { value: '3:1', label: '3:1' },
  { value: '1:3', label: '1:3' },
];

const NANO_SIZE_OPTIONS = [
  ...GPT_SIZE_OPTIONS.filter(({ value }) => !['2:1', '1:2', '9:21', '3:1', '1:3'].includes(value)),
  ...['1:4', '4:1', '1:8', '8:1'].map((value) => ({ value, label: value })),
];
const NANO_MAX_REFERENCES = 14;
const NANO_MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

const SEEDREAM_SIZE_OPTIONS = [
  { value: 'auto', label: '智能' },
  { value: '1:1', label: '1:1' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '3:2', label: '3:2' },
  { value: '2:3', label: '2:3' },
  { value: '21:9', label: '21:9' },
];

const SEEDREAM_RESOLUTIONS: Array<{
  value: SeedreamResolution;
  label: string;
  description: string;
}> = [
  { value: '1K', label: '1K', description: '1K 快速预览（默认，低成本，输出 PNG）' },
  { value: '1.5K', label: '1.5K', description: '1.5K 标准高清（均衡速度与画质，输出 PNG）' },
  { value: '2K', label: '2K', description: '2K 高清成品（最高官方预设，输出 PNG）' },
];

type GenerationMode = 'quick' | 'standard' | 'fine' | 'print';

const GENERATION_MODES: Array<{
  value: GenerationMode;
  label: string;
  description: string;
  resolution: string;
  quality: string;
}> = [
  { value: 'quick', label: '快速预览', description: '1K · 中质量，速度优先', resolution: '1k', quality: 'medium' },
  { value: 'standard', label: '标准出图', description: '2K · 高质量，日常出图', resolution: '2k', quality: 'high' },
  { value: 'fine', label: '精细成品', description: '4K · 极高质量，常规成品', resolution: '4k', quality: 'xhigh' },
  { value: 'print', label: '印刷顶配', description: '4K · 最高质量 (max)，适合画心精印', resolution: '4k', quality: 'max' },
];

const MODE_LABELS: Record<string, string> = {
  layers: 'AI 分层',
  quick: '快速预览',
  standard: '标准出图',
  fine: '精细成品',
  print: '印刷顶配',
  transparent: '透明底',
};

const MAX_REFERENCE_IMAGES_GPT = 16;
const MAX_REFERENCE_IMAGES_SEEDREAM = 10;
const MAX_REFERENCE_IMAGE_BYTES_GPT = 50 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_BYTES_SEEDREAM = 10 * 1024 * 1024;
const LARGE_REFERENCE_IMAGE_BYTES = 4 * 1024 * 1024;
const TARGET_REFERENCE_IMAGE_BYTES = 2.5 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_EDGE = 2048;
const SUPPORTED_REFERENCE_IMAGE_TYPES_GPT = new Set(['image/jpeg', 'image/png', 'image/webp']);

const EXAMPLE_PROMPTS = [
  '一只橘猫坐在窗台上，水彩画风格，温暖的午后阳光',
  '赛博朋克风格的城市夜景，霓虹灯，雨夜，电影感',
  '一片樱花林中的古典中式庭院，春天，粉色调',
  '未来主义的太空站内部，巨大舷窗外是地球',
];

const STATUS_META: Record<string, { label: string; color: string; icon: typeof Loader2 }> = {
  queued: { label: '排队中', color: 'text-slate-400', icon: Clock },
  submitted: { label: '已提交', color: 'text-slate-400', icon: Clock },
  pending: { label: '排队中', color: 'text-slate-400', icon: Clock },
  processing: { label: '生成中', color: 'text-indigo-600', icon: Loader2 },
  completed: { label: '已完成', color: 'text-emerald-600', icon: CheckCircle2 },
  failed: { label: '失败', color: 'text-rose-600', icon: AlertCircle },
};

function getTaskStatusMeta(status: string) {
  if (STATUS_META[status]) return STATUS_META[status];
  return STATUS_META.processing;
}

function getModelDisplayName(model?: string) {
  if (model === NANO_MODEL_ID) return 'Nano Banana 3';
  if (model?.includes('seedream')) return '豆包 Seedream 5.5';
  if (model?.includes('kling')) return 'Kling V4 Image';
  if (model?.includes('2.6-sunburst')) return 'GPT Image 2.6 Sunburst';
  if (model?.includes('sunburst')) return 'Image 2.5 Sunburst';
  if (model?.includes('flare')) return 'Image 2.5 Flare';
  return 'Image 2';
}

function formatSizeLabel(size: string) {
  return size === 'auto' ? '智能比例' : size;
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const IMAGE_REF_HISTORY_SCOPE = 'image-generation-ref' as const;

type RefHistoryPreviewItem = UploadHistorySummaryItem & { previewUrl?: string };

const USD_TO_CNY = 6.67;
const GPT_OUTPUT_TOKENS_BY_MODE: Record<GenerationMode, number> = {
  quick: 1450,
  standard: 3500,
  fine: 8700,
  print: 19100,
};
function getGptAspectTokenFactor(size: string): number {
  const [rw, rh] = size.split(':').map(Number);
  if (!rw || !rh) return 1;
  const ratio = Math.max(rw, rh) / Math.min(rw, rh);
  if (ratio >= 2) return 1.2;
  if (ratio >= 1.5) return 1.1;
  return 1;
}

const SEEDREAM_CNY_BY_RES: Record<SeedreamResolution, number> = {
  '1K': 0.15,
  '1.5K': 0.20,
  '2K': 0.25,
};

function estimateImageGenerationPrice(params: {
  modelFamily: ImageModelFamily;
  size: string;
  generationMode: GenerationMode;
  seedreamResolution: SeedreamResolution;
  refImageCount: number;
}) {
  const { modelFamily, size, generationMode, seedreamResolution, refImageCount } = params;
  if (modelFamily === 'seedream') {
    const cny = SEEDREAM_CNY_BY_RES[seedreamResolution] ?? SEEDREAM_CNY_BY_RES['2K'];
    const usd = cny / USD_TO_CNY;
    return {
      cny,
      usd,
      credits: 0,
      tooltip: `参考火山方舟 Doubao-Seedream-5.5（${seedreamResolution}）价格估算，实际以火山引擎账单为准`,
    };
  }
  const baseTokens = GPT_OUTPUT_TOKENS_BY_MODE[generationMode] ?? GPT_OUTPUT_TOKENS_BY_MODE.quick;
  const outputTokens = Math.round(baseTokens * getGptAspectTokenFactor(size));
  const outputCredits = (outputTokens * 240) / 1_000_000;
  const refCredits = refImageCount * 0.0768;
  const credits = outputCredits + refCredits;
  const usd = credits * 0.1;
  const cny = usd * USD_TO_CNY;
  return {
    cny,
    usd,
    credits,
    tooltip: `参考 APIMart 黄金会员价估算（约 $${usd.toFixed(3)} / ${credits.toFixed(2)} Credits，按 token 计费${refImageCount > 0 ? `，含 ${refImageCount} 张参考图` : ''}），实际以平台账单为准`,
  };
}

function getRatioPreviewDims(ratio: string): { w: number; h: number } {
  const [rw, rh] = ratio.split(':').map(Number);
  if (!rw || !rh) return { w: 12, h: 12 };
  if (rw >= rh) return { w: 14, h: Math.max(5, Math.round((14 * rh) / rw)) };
  return { w: Math.max(5, Math.round((14 * rw) / rh)), h: 14 };
}

export default function ImageGenerationPage({ onBack, onNavigate }: ImageGenerationPageProps) {
  const [prompt, setPrompt] = useState('');
  const [modelFamily, setModelFamily] = useState<ImageModelFamily>('gpt');
  const [size, setSize] = useState('1:1');
  const [generationMode, setGenerationMode] = useState<GenerationMode>(GENERATION_MODES[0].value);
  const [seedreamResolution, setSeedreamResolution] = useState<SeedreamResolution>('1K');
  const [seedreamTransparent, setSeedreamTransparent] = useState(false);
  const [nanoResolution, setNanoResolution] = useState<NanoTier>('1K');
  const [nanoTransparent, setNanoTransparent] = useState(false);
  const [isUploadingArtwork, setIsUploadingArtwork] = useState(false);
  const [uploadUpscaleTier, setUploadUpscaleTier] = useState<NanoUpscaleTier>('8K');
  const artworkUploadRef = useRef<HTMLInputElement>(null);
  const [editingArtwork, setEditingArtwork] = useState<{ task: ImageTask; index: number; initialExport?: boolean } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tasks, setTasks] = useState<ImageTask[]>([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);
  const [error, setError] = useState('');
  const [configStatus, setConfigStatus] = useState<{ reachable: boolean; gptImageApiKey: boolean; arkApiKey: boolean } | null>(null);
  const [referenceImages, setReferenceImages] = useState<string[]>([]);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [previewItem, setPreviewItem] = useState<{ url: string; originalUrl?: string; task?: ImageTask; index?: number } | null>(null);
  const [showSidebar, setShowSidebar] = useState(false);
  const [ratioMenuOpen, setRatioMenuOpen] = useState(false);
  const [isDraggingRefImage, setIsDraggingRefImage] = useState(false);
  const [saveDirHandle, setSaveDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [toastMessage, setToastMessage] = useState('');
  const [downloadingImageKey, setDownloadingImageKey] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{
    key: string;
    label: string;
    loaded: number;
    total: number;
    percent: number | null;
  } | null>(null);
  const [refHistoryOpen, setRefHistoryOpen] = useState(false);
  const [refHistoryItems, setRefHistoryItems] = useState<RefHistoryPreviewItem[]>([]);
  const [isLoadingRefHistory, setIsLoadingRefHistory] = useState(false);
  const [reusingHistoryId, setReusingHistoryId] = useState<number | null>(null);
  const [pushingImageKey, setPushingImageKey] = useState<string | null>(null);
  const [pushedImageKeys, setPushedImageKeys] = useState<Set<string>>(() => new Set());
  const pollingRefs = useRef<Map<number, number>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ratioMenuRef = useRef<HTMLDivElement>(null);
  const refHistoryMenuRef = useRef<HTMLDivElement>(null);
  const refHistoryUrlsRef = useRef<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ratioMenuOpen) return;
    const onOutside = (event: globalThis.MouseEvent) => {
      if (ratioMenuRef.current && !ratioMenuRef.current.contains(event.target as Node)) {
        setRatioMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRatioMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [ratioMenuOpen]);

  useEffect(() => {
    if (!refHistoryOpen) return;
    const onOutside = (event: globalThis.MouseEvent) => {
      if (refHistoryMenuRef.current && !refHistoryMenuRef.current.contains(event.target as Node)) {
        setRefHistoryOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRefHistoryOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [refHistoryOpen]);

  async function refreshRefHistory() {
    setIsLoadingRefHistory(true);
    try {
      const summaries = await loadUploadHistorySummaries('image', IMAGE_REF_HISTORY_SCOPE);
      const nextUrls: string[] = [];
      const mapped: RefHistoryPreviewItem[] = summaries.slice(0, 60).map((item) => {
        if (item.previewBlob) {
          const previewUrl = URL.createObjectURL(item.previewBlob);
          nextUrls.push(previewUrl);
          return { ...item, previewUrl };
        }
        return item;
      });
      refHistoryUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      refHistoryUrlsRef.current = nextUrls;
      setRefHistoryItems(mapped);
    } catch {
      // Ignore IndexedDB load errors
    } finally {
      setIsLoadingRefHistory(false);
    }
  }

  useEffect(() => {
    void refreshRefHistory();
    return () => {
      refHistoryUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      refHistoryUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!previewItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewItem(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [previewItem]);

  useEffect(() => {
    let cancelled = false;
    void loadSavedImageDirectory().then((handle) => {
      if (!cancelled && handle) setSaveDirHandle(handle);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    let cancelled = false;
    async function loadConfig() {
      const status = await getImageConfigStatus();
      if (!cancelled) setConfigStatus(status);
    }
    loadConfig();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    loadTasks();
  }, []);

  useEffect(() => {
    tasks.forEach((task) => {
      if (task.status !== 'completed' && task.status !== 'failed') {
        startPolling(task.id);
      }
    });

    return () => {
      pollingRefs.current.forEach((timerId) => clearInterval(timerId));
      pollingRefs.current.clear();
    };
  }, [tasks.map((t) => `${t.id}-${t.status}`).join(',')]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [tasks.length]);


  async function loadTasks() {
    setIsLoadingTasks(true);
    try {
      const data = await getImageTasks({ limit: 100, offset: 0 });
      setTasks(data.tasks);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载任务列表失败');
    } finally {
      setIsLoadingTasks(false);
    }
  }

  function startPolling(taskId: number) {
    if (taskId < 0) return; // skip optimistic tasks
    if (pollingRefs.current.has(taskId)) return;

    const timerId = window.setInterval(async () => {
      try {
        const task = await getImageTaskStatus(taskId);
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== taskId) return t;
            // Preserve reference_images from optimistic update if backend returns empty
            const mergedRefImages = t.reference_images?.length > 0 && (!task.reference_images || task.reference_images.length === 0)
              ? t.reference_images
              : task.reference_images;
            return { ...task, reference_images: mergedRefImages };
          })
        );
        if (task.status === 'completed' || task.status === 'failed') {
          const tid = pollingRefs.current.get(taskId);
          if (tid) {
            clearInterval(tid);
            pollingRefs.current.delete(taskId);
          }
        }
      } catch {
        // Ignore polling errors
      }
    }, 5000);

    pollingRefs.current.set(taskId, timerId);
  }

  function readFileAsDataUrl(file: Blob) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('图片读取失败'));
      reader.readAsDataURL(file);
    });
  }

  function loadImageFromObjectUrl(url: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片解析失败'));
      image.src = url;
    });
  }

  function handleSwitchModelFamily(nextFamily: ImageModelFamily) {
    if (nextFamily === modelFamily) return;
    setModelFamily(nextFamily);
    setRatioMenuOpen(false);
    const nextSizeOptions = nextFamily === 'seedream' ? SEEDREAM_SIZE_OPTIONS : nextFamily === 'nano' ? NANO_SIZE_OPTIONS : GPT_SIZE_OPTIONS;
    if (!nextSizeOptions.some((opt) => opt.value === size)) {
      setSize(nextFamily === 'seedream' ? 'auto' : '1:1');
    }
  }

  async function compressReferenceImage(file: File) {
    if (file.size <= LARGE_REFERENCE_IMAGE_BYTES) return readFileAsDataUrl(file);

    const objectUrl = URL.createObjectURL(file);
    try {
      const image = await loadImageFromObjectUrl(objectUrl);
      const scale = Math.min(1, MAX_REFERENCE_IMAGE_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        return readFileAsDataUrl(file);
      }
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);

      const mimeType = 'image/jpeg';
      let quality = 0.88;
      let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
      while (blob && blob.size > TARGET_REFERENCE_IMAGE_BYTES && quality > 0.62) {
        quality -= 0.08;
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
      }
      return readFileAsDataUrl(blob || file);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function processReferenceFiles(selectedFiles: File[], options?: { saveToHistory?: boolean }) {
    if (selectedFiles.length === 0) return;

    setError('');
    const shouldSaveToHistory = options?.saveToHistory !== false;

    const isSeedream = modelFamily === 'seedream';
    const isNano = modelFamily === 'nano';
    const maxCount = isSeedream ? MAX_REFERENCE_IMAGES_SEEDREAM : isNano ? NANO_MAX_REFERENCES : MAX_REFERENCE_IMAGES_GPT;
    const maxBytes = isSeedream ? MAX_REFERENCE_IMAGE_BYTES_SEEDREAM : isNano ? NANO_MAX_REFERENCE_BYTES : MAX_REFERENCE_IMAGE_BYTES_GPT;
    const maxMbLabel = isSeedream ? '10MB' : isNano ? '20MB' : '50MB';
    const supportedTypes = SUPPORTED_REFERENCE_IMAGE_TYPES_GPT;

    const remainingSlots = maxCount - referenceImages.length;
    if (remainingSlots <= 0) {
      setError(`当前模型参考图最多上传 ${maxCount} 张`);
      return;
    }

    const rejectedMessages: string[] = [];
    const toProcess = selectedFiles
      .slice(0, remainingSlots)
      .filter((file) => {
        if (!supportedTypes.has(file.type)) {
          rejectedMessages.push(`${file.name} 格式不支持`);
          return false;
        }
        if (file.size >= maxBytes) {
          rejectedMessages.push(`${file.name} 超过 ${maxMbLabel}`);
          return false;
        }
        return true;
      });

    if (selectedFiles.length > remainingSlots) {
      rejectedMessages.push(`已达到 ${maxCount} 张上限，多余图片未添加`);
    }

    setIsProcessingImages(true);
    try {
      const processedImages: string[] = [];
      const acceptedFiles: File[] = [];
      for (const file of toProcess) {
        try {
          processedImages.push(await compressReferenceImage(file));
          acceptedFiles.push(file);
        } catch (fileErr) {
          rejectedMessages.push(fileErr instanceof Error ? fileErr.message : `${file.name} 处理失败`);
        }
      }
      if (processedImages.length > 0) {
        setReferenceImages((prev) => [...prev, ...processedImages]);
      }
      if (shouldSaveToHistory && acceptedFiles.length > 0) {
        void Promise.all(
          acceptedFiles.map((file) => saveUploadHistory(file, 'image', IMAGE_REF_HISTORY_SCOPE).catch(() => {}))
        ).then(() => refreshRefHistory());
      }
      const processedLargeImage = toProcess.some((file) => file.size > LARGE_REFERENCE_IMAGE_BYTES);
      if (processedLargeImage) {
        rejectedMessages.push('大图已自动压缩后用于参考');
      }
      if (rejectedMessages.length > 0) {
        setError(rejectedMessages.slice(0, 3).join('；'));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '图片处理失败');
    } finally {
      setIsProcessingImages(false);
    }
  }

  async function handleReuseHistoryImage(item: RefHistoryPreviewItem) {
    if (isProcessingImages || reusingHistoryId !== null) return;
    setReusingHistoryId(item.id);
    setError('');
    try {
      const fullItem = await getUploadHistoryItem(item.id);
      if (!fullItem) {
        setError('该历史图片已不存在，正在刷新列表');
        await refreshRefHistory();
        return;
      }
      const file = blobToFile(fullItem);
      await processReferenceFiles([file], { saveToHistory: false });
      setToastMessage(`已复用参考图：${item.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '复用历史参考图失败');
    } finally {
      setReusingHistoryId(null);
    }
  }

  async function handleDeleteHistoryImage(id: number, e: MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    try {
      await deleteUploadHistory(id);
      await refreshRefHistory();
    } catch {
      setError('删除历史参考图失败');
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files) return;
    await processReferenceFiles(Array.from(files as Iterable<File>));
    event.target.value = '';
  }

  function handleComposerDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!isProcessingImages) setIsDraggingRefImage(true);
  }

  function handleComposerDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingRefImage(false);
  }

  function handleComposerDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingRefImage(false);
    if (isProcessingImages) return;
    const files = Array.from(event.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) {
      void processReferenceFiles(files);
    }
  }

  function removeReferenceImage(index: number) {
    setReferenceImages((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    const trimmed = prompt.trim();
    if (!trimmed || isSubmitting || isProcessingImages) return;

    const isSeedream = modelFamily === 'seedream';
    const isNano = modelFamily === 'nano';
    const currentRefImages = [...referenceImages];
    if (isNano && (currentRefImages.length > NANO_MAX_REFERENCES || currentRefImages.reduce((sum, url) => sum + url.length, 0) > 32 * 1024 * 1024)) {
      setError('Nano Banana 3 最多支持 14 张参考图，本平台单次参考图合计请控制在 24MB 以内');
      return;
    }
    if (isSeedream && currentRefImages.length > MAX_REFERENCE_IMAGES_SEEDREAM) {
      setError(`豆包 Seedream 5.5 最多支持 ${MAX_REFERENCE_IMAGES_SEEDREAM} 张参考图，请先移除多余图片`);
      return;
    }

    // Capture current input state before clearing
    const currentPrompt = trimmed;
    const currentSize = size;
    const currentMode = GENERATION_MODES.find((mode) => mode.value === generationMode) || GENERATION_MODES[0];
    const currentResolution = isNano ? nanoResolution.toLowerCase() : isSeedream ? seedreamResolution.toLowerCase() : currentMode.resolution;
    const currentQuality = isNano ? (nanoTransparent ? 'transparent' : '') : isSeedream ? (seedreamTransparent ? 'transparent' : '') : currentMode.quality;
    const currentModel = isNano ? NANO_MODEL_ID : isSeedream ? SEEDREAM_MODEL_ID : 'gpt-image-2.6-sunburst';
    const currentGenerationMode = isNano ? 'generate' : isSeedream
      ? (seedreamTransparent ? 'transparent' : seedreamResolution.toLowerCase())
      : currentMode.value;

    // Optimistic task: immediately show in chat
    const optimisticId = -Date.now();
    const optimisticTask: ImageTask = {
      id: optimisticId,
      prompt: currentPrompt,
      size: currentSize,
      resolution: currentResolution,
      quality: currentQuality,
      model: currentModel,
      generation_mode: currentGenerationMode,
      status: 'submitted',
      external_task_id: '',
      result_urls: [],
      reference_images: currentRefImages,
      error_message: '',
      created_at: Math.floor(Date.now() / 1000),
      completed_at: null,
    };
    if (!isNano) saveImageTaskSnapshot(optimisticTask);

    // Clear input immediately
    setPrompt('');
    setReferenceImages([]);
    setError('');
    setIsSubmitting(true);
    setTasks((prev) => [optimisticTask, ...prev]);

    try {
      const task = await createImageTask(
        currentPrompt,
        currentSize,
        currentGenerationMode,
        currentRefImages.length > 0 ? currentRefImages : undefined,
        optimisticId,
        isNano
          ? { model: NANO_MODEL_ID, resolution: nanoResolution, ...(nanoTransparent ? { background: 'transparent' as const } : {}) }
          : isSeedream
          ? {
              model: SEEDREAM_MODEL_ID,
              resolution: seedreamResolution,
              ...(seedreamTransparent ? { background: 'transparent' as const } : {}),
            }
          : undefined
      );

      // Replace optimistic task with real task, preserve reference_images if backend returns empty
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== optimisticId) return t;
          if (isNano) return task;
          const mergedRefImages = t.reference_images?.length > 0 && (!task.reference_images || task.reference_images.length === 0)
            ? t.reference_images
            : task.reference_images;
          return { ...task, reference_images: mergedRefImages };
        })
      );
      startPolling(task.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : '创建任务失败';
      const failedTask: ImageTask = { ...optimisticTask, status: 'failed', error_message: message };
      replaceImageTaskSnapshot(optimisticId, isNano ? { ...failedTask, reference_images: [] } : failedTask);
      // Mark optimistic task as failed
      setTasks((prev) =>
        prev.map((t) =>
          t.id === optimisticId
            ? failedTask
            : t
        )
      );
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUploadForUpscale(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || isUploadingArtwork) return;
    setError('');
    setIsUploadingArtwork(true);
    const objectUrl = URL.createObjectURL(file);
    try {
      if (!SUPPORTED_REFERENCE_IMAGE_TYPES_GPT.has(file.type) || file.size > NANO_MAX_REFERENCE_BYTES) {
        throw new Error('请上传 20MB 以内的 PNG、JPEG 或 WebP 原图');
      }
      const image = await loadImageFromObjectUrl(objectUrl);
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!nanoUpscaleOptions(width, height).includes(uploadUpscaleTier)) throw new Error('当前图片的像素尺寸不适合所选超分档位，请调整目标');
      const { price, intermediate } = nanoUpscaleQuote(uploadUpscaleTier, width, height);
      if (!window.confirm(`按原比例超分到 ${uploadUpscaleTier}，预计约 ¥${price.toFixed(2)}${intermediate ? '（含 2K 中间图）' : ''}。继续提交？`)) return;
      const uploadedSource = await readFileAsDataUrl(file);
      const task = await createImageTask('', 'auto', 'upscale', undefined, undefined, {
        model: NANO_MODEL_ID, nanoAction: 'upscale', resolution: uploadUpscaleTier, source: { width, height }, uploadedSource,
      });
      setTasks((previous) => [task, ...previous]);
      setToastMessage(`${uploadUpscaleTier} 定稿已加入后台队列`);
    } catch (error) {
      setError(error instanceof Error ? error.message : '上传失败');
    } finally {
      URL.revokeObjectURL(objectUrl);
      setIsUploadingArtwork(false);
    }
  }

  async function handleDelete(id: number, e?: MouseEvent<HTMLButtonElement>) {
    e?.stopPropagation();
    if (!confirm('确定要删除这个任务吗？')) return;
    try {
      await deleteImageTask(id);
      const tid = pollingRefs.current.get(id);
      if (tid) {
        clearInterval(tid);
        pollingRefs.current.delete(id);
      }
      await loadTasks();
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败');
    }
  }

  async function handlePickSaveDirectory() {
    if (!supportsLocalDirectorySave()) {
      setError('当前浏览器不支持直接写入本地文件夹，请使用 Chrome 或 Edge 浏览器');
      return;
    }
    try {
      const handle = await pickImageSaveDirectory();
      if (handle) {
        setSaveDirHandle(handle);
        setToastMessage(`已设置保存目录「${handle.name}」，下载时将自动按分辨率分文件夹`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '选择保存目录失败');
    }
  }

  async function handleClearSaveDirectory(e: MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    await clearSavedImageDirectory();
    setSaveDirHandle(null);
    setToastMessage('已取消固定保存目录，恢复默认浏览器下载');
  }

  async function handleDownload(url: string, task?: ImageTask, resultIndex?: number, includeFinalText = false) {
    const streamNanoOriginal = task && typeof resultIndex === 'number' && task.model === NANO_MODEL_ID && task.resolution.toLowerCase() === '8k';
    const finalText = includeFinalText && task && resultIndex !== undefined ? getArtworkText(task.id, resultIndex) : null;
    const hasFinalText = Boolean(finalText?.value.trim());
    const downloadKey = task && typeof resultIndex === 'number' ? `${task.id}-${resultIndex}` : url;
    if (downloadingImageKey === downloadKey) return;
    setError('');
    setDownloadingImageKey(downloadKey);
    try {
      let activeDirHandle = saveDirHandle;
      const canUseDirPicker = supportsLocalDirectorySave();

      // 首次下载未设置目录时，自动弹出目录选择框（选一次后永久记住，后续直接按分辨率写入）
      if (!activeDirHandle && canUseDirPicker) {
        try {
          activeDirHandle = await pickImageSaveDirectory();
          if (activeDirHandle) {
            setSaveDirHandle(activeDirHandle);
          }
        } catch (pickErr) {
          if (pickErr instanceof DOMException && pickErr.name === 'AbortError') {
            return;
          }
          // 若目录选择失败，继续走普通下载兜底
          activeDirHandle = null;
        }
      }

      const resUpper = String(task?.resolution || '').toUpperCase();
      const progressLabel = resUpper ? `${resUpper} 原图` : '原图';
      const handleProgress = (progress: DownloadProgress) => {
        setDownloadProgress({
          key: downloadKey,
          label: progressLabel,
          loaded: progress.loaded,
          total: progress.total,
          percent: progress.percent,
        });
      };

      setDownloadProgress({
        key: downloadKey,
        label: progressLabel,
        loaded: 0,
        total: 0,
        percent: null,
      });

      if (streamNanoOriginal && !hasFinalText && task && resultIndex !== undefined) {
        const original = artworkResultUrl(task.id, resultIndex);
        if (!activeDirHandle) {
          downloadArtwork(original + '?attachment=1');
          return;
        }
        const response = await fetch(original + '?download=1');
        if (!response.ok || !response.body) throw new Error('读取 8K 原图失败，请检查图片是否已过期');
        const total = Number(response.headers.get('content-length')) || 0;
        let loaded = 0;
        const contents = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            loaded += chunk.byteLength;
            handleProgress({ loaded, total, percent: total ? Math.min(100, Math.round(loaded * 100 / total)) : null });
            controller.enqueue(chunk);
          },
        }));
        const type = response.headers.get('content-type')?.split(';')[0];
        const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png';
        const name = `artwork-${task.id}-${resultIndex + 1}-${Date.now()}.${ext}`;
        const saved = await saveImageToResolutionFolder(activeDirHandle, '8K', name, contents);
        setToastMessage(`已保存到 ${saved.folderPath}/${saved.fileName}`);
        return;
      }

      let blob: Blob;
      if (hasFinalText && finalText && task && resultIndex !== undefined) {
        blob = await renderArtworkPng(artworkResultUrl(task.id, resultIndex) + '?download=1', finalText);
      } else if (task && typeof resultIndex === 'number' && task.id > 0) {
        try {
          blob = await getImageTaskResultBlob(task.id, resultIndex, {
            download: true,
            onProgress: handleProgress,
          });
        } catch {
          const response = await fetch(url);
          blob = await readResponseBlobWithProgress(response, handleProgress);
        }
      } else {
        const response = await fetch(url);
        blob = await readResponseBlobWithProgress(response, handleProgress);
      }

      const mimeType = blob.type.startsWith('image/') ? blob.type : 'image/png';
      const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
      const resLabel = formatResolutionFolderName(task?.resolution);
      const filePrefix = task?.model === NANO_MODEL_ID ? 'Nano-Banana-3' : task?.model?.includes('kling') ? 'Kling-V4' : 'GPT-Image';
      const fileName = task
        ? `${filePrefix}-${task.id}-${(resultIndex ?? 0) + 1}-${resLabel}-${Date.now()}.${ext}`
        : `generated-${resLabel}-${Date.now()}.${ext}`;

      if (activeDirHandle && canUseDirPicker) {
        const saved = await saveImageToResolutionFolder(activeDirHandle, task?.resolution, fileName, blob);
        setToastMessage(`已保存到 ${saved.folderPath}/${saved.fileName}`);
        return;
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      if (!canUseDirPicker) {
        setToastMessage('当前浏览器或非 HTTPS 环境不支持自动建文件夹，已直接下载');
      }
    } catch (err) {
      if (err instanceof Error && (hasFinalText || streamNanoOriginal || /权限/.test(err.message))) {
        setError(err.message);
        return;
      }
      // fallback: open in new tab
      window.open(url, '_blank');
    } finally {
      setDownloadingImageKey((current) => (current === downloadKey ? null : current));
      setDownloadProgress((current) => (current?.key === downloadKey ? null : current));
    }
  }

  async function handlePushToCreative(task: ImageTask, resultIndex: number) {
    const imageKey = `${task.id}-${resultIndex}`;
    if (pushingImageKey) return;

    setError('');
    setPushingImageKey(imageKey);
    try {
      const blob = await getImageTaskResultBlob(task.id, resultIndex);
      const mimeType = blob.type.startsWith('image/') ? blob.type : 'image/png';
      const extension = mimeType === 'image/jpeg'
        ? 'jpg'
        : mimeType === 'image/webp'
          ? 'webp'
          : 'png';
      const filePrefix = task.model === NANO_MODEL_ID ? 'Nano-Banana-3' : task.model?.includes('kling') ? 'Kling-V4' : 'GPT-Image';
      const file = new File(
        [blob],
        `${filePrefix}-${task.id}-${resultIndex + 1}.${extension}`,
        { type: mimeType, lastModified: Date.now() }
      );
      await saveUploadHistory(file, 'image');
      setPushedImageKeys((previous) => {
        const next = new Set(previous);
        next.add(imageKey);
        return next;
      });
    } catch (pushError) {
      setError(pushError instanceof Error ? pushError.message : '推送到创意创作失败');
    } finally {
      setPushingImageKey(null);
    }
  }

  function formatTime(timestamp: number | null) {
    if (!timestamp) return '-';
    return new Date(timestamp * 1000).toLocaleString('zh-CN');
  }

  function truncate(str: string, len: number) {
    return str.length > len ? str.slice(0, len) + '...' : str;
  }

  // ---- Render helpers ----

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Sidebar Header */}
      <div className="flex items-center gap-2 border-b border-slate-200/70 px-3 py-3">
        <button
          type="button"
          onClick={() => {
            setPrompt('');
            setReferenceImages([]);
            textareaRef.current?.focus();
            scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 text-xs font-semibold text-white shadow-[0_4px_12px_-4px_rgba(79,70,229,0.5)] transition-all hover:from-indigo-500 hover:to-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
        >
          <Plus className="size-3.5" />
          新建生成
        </button>
      </div>

      {/* Task List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5">
        <div className="mb-2 flex items-center justify-between px-1.5 text-[11px] font-semibold text-slate-400">
          <span>历史记录</span>
          <span className="tabular-nums">{tasks.length}</span>
        </div>
        {isLoadingTasks ? (
          <div className="flex justify-center py-6">
            <Loader2 className="size-4 animate-spin text-indigo-500 motion-reduce:animate-none" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">
            暂无记录
          </div>
        ) : (
          <div className="space-y-1">
            {tasks.map((task) => {
              const meta = getTaskStatusMeta(task.status);
              const StatusIcon = meta.icon;
              const rawThumb = task.result_urls?.[0];
              const thumb = rawThumb ? getImageTaskPreviewUrl(task, 0, rawThumb) : undefined;
              const isSpinning = task.status !== 'completed' && task.status !== 'failed' && task.status !== 'submitted';
              return (
                <div
                  key={task.id}
                  onClick={() => {
                    const el = document.getElementById(`task-${task.id}`);
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      const el = document.getElementById(`task-${task.id}`);
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 text-left transition-colors hover:border-slate-200/80 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-900/5"
                    />
                  ) : (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                      <StatusIcon className={cn('size-3.5', meta.color, isSpinning && 'animate-spin motion-reduce:animate-none')} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-800">{truncate(task.prompt, 28)}</p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                      <span className={cn('font-medium', meta.color)}>{meta.label}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-400 tabular-nums">{task.size}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="删除任务"
                    onClick={(e) => handleDelete(task.id, e)}
                    className="shrink-0 cursor-pointer rounded-md p-1 text-slate-400 opacity-0 transition-all hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const welcomeScreen = (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-10">
      <div className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-[0_10px_28px_-6px_rgba(99,102,241,0.5)]">
        <Sparkles className="size-7" strokeWidth={1.8} />
      </div>
      <h1 className="mb-6 text-xl font-semibold tracking-tight text-slate-900">图片生成</h1>

      <div className="grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
        {EXAMPLE_PROMPTS.map((p, i) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              setPrompt(p);
              textareaRef.current?.focus();
            }}
            className="group cursor-pointer rounded-xl border border-slate-200/80 bg-white/90 px-4 py-3.5 text-left text-xs leading-5 text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-indigo-300 hover:bg-white hover:text-slate-900 hover:shadow-[0_6px_18px_-8px_rgba(79,70,229,0.2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
          >
            <span className="line-clamp-2">{p}</span>
          </button>
        ))}
      </div>
    </div>
  );

  function renderTaskMessage(task: ImageTask) {
    const meta = getTaskStatusMeta(task.status);
    const StatusIcon = meta.icon;
    const isFailed = task.status === 'failed';
    const isLayered = task.nano?.action === 'layers';
    const outputResolution = (task.nano?.source_resolution || task.resolution).toUpperCase();
    const isCompleted = task.status === 'completed' && task.result_urls.length > 0;
    const isSpinning = !isCompleted && !isFailed && ['pending', 'processing'].includes(task.status);

    return (
      <div key={task.id} id={`task-${task.id}`} className="flex flex-col gap-5 py-5">
        {/* User Prompt Bubble */}
        <div className="flex justify-end">
          <div className="max-w-[85%] sm:max-w-[72%]">
            <div className="rounded-2xl rounded-tr-sm bg-gradient-to-br from-slate-900 to-indigo-950 px-4 py-3 text-sm leading-6 text-white shadow-[0_6px_20px_-8px_rgba(15,23,42,0.35)]">
              <p className="whitespace-pre-wrap">{task.prompt}</p>
              {task.reference_images && task.reference_images.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {task.reference_images.map((img, idx) => (
                    <img
                      key={idx}
                      src={img}
                      alt=""
                      className="size-14 cursor-zoom-in rounded-lg border border-white/20 object-cover transition-transform hover:scale-105"
                      onClick={() => setPreviewItem({ url: img })}
                    />
                  ))}
                </div>
              )}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-white/12 px-2 py-0.5 text-[10px] font-medium">
                  {getModelDisplayName(task.model)}
                </span>
                <span className="rounded-md bg-white/12 px-2 py-0.5 text-[10px] font-medium tabular-nums">
                  {formatSizeLabel(task.size)}
                </span>
                <span className="rounded-md bg-white/12 px-2 py-0.5 text-[10px] font-medium">
                  {outputResolution}
                </span>
                {task.generation_mode && MODE_LABELS[task.generation_mode] && (
                  <span className="rounded-md bg-white/12 px-2 py-0.5 text-[10px] font-medium">
                    {MODE_LABELS[task.generation_mode]}
                  </span>
                )}
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-end gap-2 px-1">
              {!isLayered && <button
                type="button"
                onClick={() => {
                  const reuseNano = task.model === NANO_MODEL_ID;
                  setModelFamily(reuseNano ? 'nano' : 'gpt');
                  setPrompt(task.prompt);
                  setSize((reuseNano ? NANO_SIZE_OPTIONS : GPT_SIZE_OPTIONS).some((opt) => opt.value === task.size) ? task.size : '1:1');
                  if (reuseNano) {
                    const tier = task.resolution.toUpperCase();
                    setNanoResolution(task.nano?.action === 'generate' && Object.hasOwn(NANO_PRICES, tier) ? tier as NanoTier : '1K');
                    setNanoTransparent(task.quality === 'transparent');
                  }
                  if (task.model?.includes('kling')) {
                    setGenerationMode('quick');
                    setToastMessage('可灵已下架，已将提示词带入 GPT');
                  } else if (
                    task.generation_mode === 'quick' ||
                    task.generation_mode === 'standard' ||
                    task.generation_mode === 'fine' ||
                    task.generation_mode === 'print'
                  ) {
                    setGenerationMode(task.generation_mode);
                  }
                  textareaRef.current?.focus();
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-indigo-600"
              >
                <RotateCcw className="size-3" />
                复用提示词
              </button>}
              <span className="text-[10px] text-slate-400 tabular-nums">{formatTime(task.created_at)}</span>
            </div>
          </div>
        </div>

        {/* AI Response */}
        <div className="flex justify-start">
          <div className="w-full max-w-[92%] sm:max-w-[78%]">
            <div className="mb-2.5 flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs">
                <Sparkles className="size-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-800">
                {getModelDisplayName(task.model)}
              </span>
              <span className={cn('inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium ring-1 ring-slate-200/80', meta.color)}>
                <StatusIcon className={cn('size-3', isSpinning && 'animate-spin motion-reduce:animate-none')} />
                {meta.label}
              </span>
            </div>

            {/* Result Content */}
            {isCompleted && isLayered ? <NanoLayerResult task={task} /> : isCompleted ? (
              <div className="space-y-2.5">
                <div
                  className={cn(
                    'grid gap-3',
                    task.result_urls.length === 1
                      ? 'max-w-md grid-cols-1'
                      : task.result_urls.length === 2
                        ? 'max-w-lg grid-cols-2'
                        : 'grid-cols-2 sm:grid-cols-3'
                  )}
                >
                  {task.result_urls.map((url, idx) => {
                    const imageKey = `${task.id}-${idx}`;
                    const isPushing = pushingImageKey === imageKey;
                    const isPushed = pushedImageKeys.has(imageKey);
                    const isDownloading = downloadingImageKey === imageKey;
                    const activeProgress = isDownloading && downloadProgress?.key === imageKey ? downloadProgress : null;
                    const displayUrl = getImageTaskPreviewUrl(task, idx, url);
                    const is8kImage = String(task.resolution || '').toLowerCase() === '8k';
                    const isUpscaled = task.nano?.action === 'upscale';
                    const cardAspectRatio = task.size && task.size.includes(':') ? task.size.replace(':', '/') : '1/1';
                    return (
                      <div
                        key={idx}
                        className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-100 shadow-[0_4px_16px_-8px_rgba(15,23,42,0.16)]"
                        style={{ aspectRatio: cardAspectRatio }}
                      >
                        <button
                          type="button"
                          aria-label={`放大查看生成结果 ${idx + 1}`}
                          className="block h-full w-full cursor-zoom-in"
                          onClick={() => setPreviewItem({ url: displayUrl, originalUrl: url, task, index: idx })}
                        >
                          <img src={displayUrl} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" loading="lazy" />
                        </button>
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/60 via-slate-950/20 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
                        <div className="absolute bottom-2.5 right-2.5 z-10 flex flex-wrap justify-end items-center gap-1.5">
                          {isUpscaled && <button type="button"
                            onClick={() => setEditingArtwork({ task, index: idx, initialExport: true })}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/95 px-2.5 text-[11px] font-semibold text-indigo-700 shadow-md hover:bg-white"
                          ><Layers className="size-3.5" />导出分层 PSD</button>}
                          {!isUpscaled && <button
                            type="button"
                            onClick={() => setEditingArtwork({ task, index: idx })}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/95 px-2.5 text-[11px] font-semibold text-indigo-700 shadow-md hover:bg-white"
                            title="圈选局部、改字、8K 定稿"
                          ><Brush className="size-3.5" />精修 / 定稿</button>}
                          {!isUpscaled && !is8kImage && task.model === NANO_MODEL_ID && <button type="button"
                            onClick={() => setEditingArtwork({ task, index: idx, initialExport: true })}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/95 px-2.5 text-[11px] font-semibold text-indigo-700 shadow-md hover:bg-white"
                          ><ZoomIn className="size-3.5" />超分</button>}
                          <button
                            type="button"
                            disabled={isDownloading}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDownload(url, task, idx, isUpscaled);
                            }}
                            className={cn(
                              'inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg bg-white/95 text-slate-700 shadow-md backdrop-blur-sm transition-all hover:bg-white hover:text-indigo-600 focus-visible:opacity-100 disabled:cursor-wait',
                              isDownloading || isUpscaled ? 'px-2.5 opacity-100 text-indigo-700' : 'w-8',
                              !isDownloading && (is8kImage || isUpscaled ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')
                            )}
                            title={
                              isDownloading
                                ? '正在下载原图…'
                                : saveDirHandle
                                  ? `下载原图并保存到 ${saveDirHandle.name}/${formatResolutionFolderName(task.resolution)}`
                                  : '下载原图'
                            }
                          >
                            {isDownloading ? (
                              <>
                                <Loader2 className="size-3.5 shrink-0 animate-spin text-indigo-600 motion-reduce:animate-none" />
                                <span className="text-[11px] font-semibold tabular-nums">
                                  {activeProgress?.percent !== null && activeProgress?.percent !== undefined
                                    ? `${activeProgress.percent}%`
                                    : activeProgress && activeProgress.loaded > 0
                                      ? formatByteSize(activeProgress.loaded)
                                      : '下载中'}
                                </span>
                              </>
                            ) : (
                              <><Download className="size-3.5" />{isUpscaled && <span className="text-[11px] font-semibold">下载 {task.resolution.toUpperCase()} PNG</span>}</>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handlePushToCreative(task, idx);
                            }}
                            disabled={Boolean(pushingImageKey) || isPushed}
                            className={cn(
                              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold shadow-md backdrop-blur-sm transition-all disabled:cursor-default',
                              isPushed
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white/95 text-indigo-700 hover:bg-white'
                            )}
                            title={isPushed ? '已推送到创意创作历史图片' : '推送到创意创作历史图片'}
                          >
                            {isPushing ? (
                              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                            ) : isPushed ? (
                              <CheckCircle2 className="size-3.5" />
                            ) : (
                              <ImagePlus className="size-3.5" />
                            )}
                            {isPushing ? '推送中' : isPushed ? '已推送' : '推送'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                  <span>
                    {formatSizeLabel(task.size)} · {task.resolution.toUpperCase()}
                    {task.generation_mode && MODE_LABELS[task.generation_mode] ? ` · ${MODE_LABELS[task.generation_mode]}` : ''}
                  </span>
                  {task.resolution.toLowerCase() === '8k' && (
                    <span className="text-indigo-500">· 8K PNG 原图较大，建议点击下载保存</span>
                  )}
                  {task.nano && <span>{task.nano.actual_cny == null ? `· 预计约 ¥${task.nano.estimated_cny.toFixed(2)}` : `· 实扣 ¥${task.nano.actual_cny.toFixed(2)}`}</span>}
                  {task.nano?.source_task_id && <button type="button" className="text-indigo-600 hover:underline" onClick={() => document.getElementById(`task-${task.nano?.source_task_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>查看来源 #{task.nano.source_task_id}</button>}
                  {task.completed_at && <span>· 完成于 {formatTime(task.completed_at)}</span>}
                </div>
              </div>
            ) : isFailed ? (
              <div className="inline-flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-3 text-xs font-medium text-rose-700">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <p>{task.error_message || '生成失败'}</p>
                  {task.nano?.actual_cny != null && <p className="mt-1">已完成步骤实扣 ¥{task.nano.actual_cny.toFixed(2)}</p>}
                  {task.result_urls.length > 0 && <a className="mt-1 inline-block underline" href={artworkResultUrl(task.id, 0) + '?attachment=1'}>下载 2K 中间图</a>}
                </div>
              </div>
            ) : (
              <div
                role="status"
                aria-busy="true"
                className="relative max-w-sm overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/55 via-white to-violet-50/45 p-4 shadow-[0_4px_16px_-8px_rgba(79,70,229,0.18)]"
              >
                <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent" />
                <div className="relative flex items-center gap-3">
                  <span className="flex size-9 shrink-0 items-end justify-center gap-[2.5px] rounded-xl bg-gradient-to-br from-indigo-50 to-violet-50 pb-2.5 ring-1 ring-indigo-200/60">
                    <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-indigo-500" />
                    <span className="ai-wave-bar h-4 w-[2.5px] rounded-full bg-violet-500" />
                    <span className="ai-wave-bar h-3 w-[2.5px] rounded-full bg-indigo-500" />
                    <span className="ai-wave-bar h-4 w-[2.5px] rounded-full bg-cyan-500" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      {task.status === 'queued' ? `${task.resolution.toUpperCase()} 定稿排队中…` : task.status === 'submitted' ? '已提交，正在连接模型…' : isLayered ? '正在识别背景和前景…' : task.nano?.action === 'upscale' ? `正在进行 ${task.nano.tier} 超分…` : task.nano?.action === 'mask' ? '正在修改圈选区域…' : '正在绘制图像…'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {formatSizeLabel(task.size)} · {outputResolution} · {task.nano ? `${isLayered ? '预扣约' : '预计约'} ¥${task.nano.estimated_cny.toFixed(2)}` : task.resolution.toLowerCase() === '8k' ? '约需 2–3 分钟' : '约需 30–60 秒'}
                    </p>
                  </div>
                </div>
                <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-indigo-100/80">
                  <div
                    className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500"
                    style={{ width: task.status === 'submitted' ? '22%' : '68%' }}
                  >
                    <div className="ai-progress-shimmer absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isSeedreamModel = modelFamily === 'seedream';
  const isNanoModel = modelFamily === 'nano';
  const activeSizeOptions = isSeedreamModel ? SEEDREAM_SIZE_OPTIONS : isNanoModel ? NANO_SIZE_OPTIONS : GPT_SIZE_OPTIONS;
  const activeMaxRefImages = isSeedreamModel ? MAX_REFERENCE_IMAGES_SEEDREAM : isNanoModel ? NANO_MAX_REFERENCES : MAX_REFERENCE_IMAGES_GPT;
  const activeRatioDims = getRatioPreviewDims(size);
  const priceEstimate = isNanoModel
    ? { cny: nanoYuan(nanoResolution), tooltip: '按 APIMart 黄金价和 1 美元兑 6.67 元估算，参考图等按实际账单结算' }
    : estimateImageGenerationPrice({
    modelFamily,
    size,
    generationMode,
    seedreamResolution,
    refImageCount: referenceImages.length,
  });

  const inputArea = (
    <div className="shrink-0 border-t border-slate-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-md">
      <div className="mx-auto max-w-4xl">
        {error && (
          <div
            role="alert"
            className="mb-2.5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/85 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            <AlertCircle className="size-3.5 shrink-0 text-rose-600" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setError('')}
              className="cursor-pointer rounded p-0.5 text-rose-400 hover:bg-rose-100 hover:text-rose-700"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* 紧凑参数条：模型切换 + 比例弹出选择器 + 分段出图模式/分辨率 + 已选参考图 */}
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
          {/* 模型切换 */}
          <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-slate-200/60" role="tablist" aria-label="选择生图模型">
            {IMAGE_MODELS.map((opt) => {
              const isSelected = modelFamily === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSwitchModelFamily(opt.value)}
                  title={opt.description}
                  className={cn(
                    'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-all',
                    isSelected
                      ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  <span>{opt.label}</span>
                  <span className="text-[10px] font-medium opacity-65">{opt.badge}</span>
                </button>
              );
            })}
          </div>

          {/* 比例弹出选择器 */}
          <div ref={ratioMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={ratioMenuOpen}
              onClick={() => setRatioMenuOpen((open) => !open)}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30',
                ratioMenuOpen
                  ? 'border-indigo-300 bg-indigo-50/70 text-indigo-700'
                  : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white'
              )}
            >
              <span
                className="inline-block shrink-0 rounded-[2px] border-[1.5px] border-current"
                style={{ width: activeRatioDims.w, height: activeRatioDims.h }}
                aria-hidden="true"
              />
              <span className="tabular-nums">{formatSizeLabel(size)}</span>
              <ChevronDown className={cn('size-3.5 text-slate-400 transition-transform', ratioMenuOpen && 'rotate-180 text-indigo-600')} />
            </button>

            {ratioMenuOpen && (
              <div
                role="listbox"
                aria-label="选择画面比例"
                className={cn(
                  'absolute bottom-full left-0 z-40 mb-2 rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-[0_14px_36px_-10px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/5',
                  modelFamily === 'gpt' ? 'w-72' : 'w-60'
                )}
              >
                <div className={cn('grid gap-1.5', modelFamily === 'gpt' ? 'grid-cols-5' : 'grid-cols-3')}>
                  {activeSizeOptions.map((opt) => {
                    const dims = getRatioPreviewDims(opt.value);
                    const isSelected = size === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSize(opt.value);
                          setRatioMenuOpen(false);
                        }}
                        className={cn(
                          'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium tabular-nums transition-colors',
                          isSelected
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                            : 'border-transparent bg-slate-50 text-slate-600 hover:border-slate-200 hover:bg-white'
                        )}
                      >
                        <span
                          className="inline-block rounded-[2px] border-[1.5px] border-current"
                          style={{ width: dims.w, height: dims.h }}
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 出图模式 / 分辨率分段切换 */}
          {isNanoModel ? (
            <div className="inline-flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-slate-200/60">
                {(Object.keys(NANO_PRICES) as NanoTier[]).map((tier) => (
                  <button key={tier} type="button" aria-pressed={nanoResolution === tier} onClick={() => setNanoResolution(tier)}
                    className={cn('h-7 rounded-lg px-2.5 text-xs font-medium', nanoResolution === tier ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                    {tier}{tier === '1K' ? ' 草稿' : ''}
                  </button>
                ))}
              </div>
              <button type="button" role="switch" aria-checked={nanoTransparent} onClick={() => setNanoTransparent((value) => !value)}
                className={cn('h-8 rounded-xl border px-2.5 text-xs font-medium', nanoTransparent ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600')}>透明底</button>
            </div>
          ) : isSeedreamModel ? (
            <div className="inline-flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-slate-200/60">
                {SEEDREAM_RESOLUTIONS.map((opt) => {
                  const isSelected = seedreamResolution === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSeedreamResolution(opt.value)}
                      title={opt.description}
                      className={cn(
                        'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-all',
                        isSelected
                          ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                          : 'text-slate-500 hover:text-slate-800'
                      )}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={seedreamTransparent}
                onClick={() => setSeedreamTransparent((prev) => !prev)}
                title="开启后输出原生透明背景 PNG（适合贴纸、图标、免抠素材）"
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors',
                  seedreamTransparent
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-white'
                )}
              >
                <span
                  className={cn(
                    'inline-block size-2 rounded-full',
                    seedreamTransparent ? 'bg-indigo-600' : 'bg-slate-300'
                  )}
                  aria-hidden="true"
                />
                <span>透明底</span>
              </button>
            </div>
          ) : (
            <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-slate-200/60">
              {GENERATION_MODES.map((opt) => {
                const isSelected = generationMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setGenerationMode(opt.value)}
                    title={`${opt.resolution.toUpperCase()} · ${opt.description}`}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-all',
                      isSelected
                        ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-indigo-100'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <span>{opt.label}</span>
                    <span className="text-[10px] opacity-65">{opt.resolution.toUpperCase()}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isNanoModel && (
            <>
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden ref={artworkUploadRef} onChange={(event) => void handleUploadForUpscale(event)} />
              <select aria-label="上传超分目标" value={uploadUpscaleTier} disabled={isUploadingArtwork}
                onChange={(event) => setUploadUpscaleTier(event.target.value as NanoUpscaleTier)}
                className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-700">
                {NANO_UPSCALE_TIERS.map(tier => <option key={tier} value={tier}>{tier}</option>)}
              </select>
              <button type="button" disabled={isUploadingArtwork} onClick={() => artworkUploadRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-indigo-200 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                {isUploadingArtwork ? <Loader2 className="size-3.5 animate-spin" /> : <ZoomIn className="size-3.5" />}上传图片超分
              </button>
            </>
          )}

          {/* 预计单张价格 */}
          <span
            title={priceEstimate.tooltip}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 text-xs font-medium text-amber-800 tabular-nums"
          >
            <span className="text-[11px] text-amber-600/90">预计</span>
            <span className="font-semibold">≈ ¥{priceEstimate.cny.toFixed(2)}/张</span>
          </span>

          {/* 已选参考图预览 */}
          {referenceImages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {referenceImages.map((img, idx) => (
                <div key={idx} className="group relative size-8 overflow-hidden rounded-lg border border-indigo-200/80">
                  <img src={img} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label="移除参考图"
                    onClick={() => removeReferenceImage(idx)}
                    className="absolute inset-0 flex cursor-pointer items-center justify-center bg-slate-900/60 text-white opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
              {referenceImages.length < activeMaxRefImages && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="继续添加参考图"
                  className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400 transition-colors hover:border-indigo-400 hover:text-indigo-600"
                >
                  <Plus className="size-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* 提示词输入盒（支持拖拽参考图） */}
        <div
          onDragOver={handleComposerDragOver}
          onDragLeave={handleComposerDragLeave}
          onDrop={handleComposerDrop}
          className={cn(
            'relative flex items-end gap-2 rounded-2xl border bg-slate-50/50 p-2 transition-all focus-within:border-indigo-400 focus-within:bg-white focus-within:shadow-[0_6px_24px_-10px_rgba(79,70,229,0.22)] focus-within:ring-2 focus-within:ring-indigo-500/15',
            isDraggingRefImage ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200/90'
          )}
        >
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="描述你想生成的画面…（支持拖拽参考图）"
            rows={4}
            className="min-h-[104px] max-h-56 flex-1 resize-y overflow-y-auto bg-transparent px-3.5 py-2.5 text-[15px] leading-relaxed text-slate-800 outline-none placeholder:text-slate-400"
          />
          <div className="flex items-center gap-1.5 pb-1 pr-0.5">
            {/* 历史上传参考图复用 */}
            <div ref={refHistoryMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !refHistoryOpen;
                  setRefHistoryOpen(nextOpen);
                  if (nextOpen) void refreshRefHistory();
                }}
                className={cn(
                  'relative flex size-9 cursor-pointer items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30',
                  refHistoryOpen
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-600'
                    : 'border-slate-200/80 bg-white text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-600'
                )}
                title="历史上传参考图（点击可直接复用）"
              >
                <History className="size-4" />
                {refHistoryItems.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white tabular-nums">
                    {refHistoryItems.length > 99 ? '99+' : refHistoryItems.length}
                  </span>
                )}
              </button>

              {refHistoryOpen && (
                <div className="absolute bottom-full right-0 z-40 mb-2 w-80 sm:w-96 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] ring-1 ring-slate-900/5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <History className="size-3.5 text-indigo-600" />
                      <span className="text-xs font-semibold text-slate-800">历史上传参考图</span>
                      <span className="text-[11px] text-slate-400 tabular-nums">({refHistoryItems.length})</span>
                    </div>
                    <span className="text-[10px] text-slate-400">点击即可添加到参考图</span>
                  </div>

                  {isLoadingRefHistory && refHistoryItems.length === 0 ? (
                    <div className="flex items-center justify-center py-8 text-slate-400">
                      <Loader2 className="size-4 animate-spin" />
                    </div>
                  ) : refHistoryItems.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-400">
                      上传过的参考图会自动保存在这里，方便下次一键复用
                    </div>
                  ) : (
                    <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto pr-0.5">
                      {refHistoryItems.map((item) => {
                        const isReusing = reusingHistoryId === item.id;
                        return (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => void handleReuseHistoryImage(item)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                void handleReuseHistoryImage(item);
                              }
                            }}
                            title={`${item.name} · ${formatHistoryTime(item.timestamp)}（点击复用）`}
                            className="group relative aspect-square cursor-pointer overflow-hidden rounded-xl border border-slate-200/80 bg-slate-100 transition-all hover:border-indigo-400 hover:ring-2 hover:ring-indigo-500/20"
                          >
                            {item.previewUrl ? (
                              <img
                                src={item.previewUrl}
                                alt={item.name}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">
                                图片
                              </div>
                            )}
                            {isReusing && (
                              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50 text-white">
                                <Loader2 className="size-4 animate-spin" />
                              </div>
                            )}
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/30 to-transparent px-1.5 pb-1 pt-3">
                              <p className="truncate text-[9px] font-medium text-white">{formatHistoryTime(item.timestamp)}</p>
                            </div>
                            <button
                              type="button"
                              aria-label="删除历史参考图"
                              title="从历史记录中删除"
                              onClick={(e) => void handleDeleteHistoryImage(item.id, e)}
                              className="absolute right-1 top-1 flex size-5 cursor-pointer items-center justify-center rounded-md bg-slate-900/70 text-white opacity-0 transition-opacity hover:bg-rose-600 group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
              title={`上传参考图（最多 ${activeMaxRefImages} 张）`}
            >
              {isProcessingImages ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <ImagePlus className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={isSubmitting || isProcessingImages || !prompt.trim()}
              className={cn(
                'flex size-9 cursor-pointer items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                isSubmitting || isProcessingImages || !prompt.trim()
                  ? 'cursor-not-allowed bg-slate-200/80 text-slate-400'
                  : 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-[0_4px_12px_-4px_rgba(79,70,229,0.55)] hover:from-indigo-500 hover:to-violet-500'
              )}
              title="发送生成（Enter）"
            >
              {isSubmitting ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Send className="size-4" />}
            </button>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />
    </div>
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#f7f8fc] text-slate-900">
      {/* 下载进度悬浮条 */}
      {downloadProgress && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-16 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-2xl border border-indigo-200/80 bg-white/95 px-4 py-3 shadow-[0_14px_36px_-10px_rgba(15,23,42,0.28)] backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Loader2 className="size-3.5 animate-spin text-indigo-600 motion-reduce:animate-none" />
              正在下载 {downloadProgress.label}
            </span>
            <span className="font-semibold text-indigo-700 tabular-nums">
              {downloadProgress.percent !== null ? `${downloadProgress.percent}%` : '传输中'}
              {downloadProgress.total > 0
                ? ` · ${formatByteSize(downloadProgress.loaded)} / ${formatByteSize(downloadProgress.total)}`
                : downloadProgress.loaded > 0
                  ? ` · ${formatByteSize(downloadProgress.loaded)}`
                  : ''}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-[width] duration-150"
              style={{ width: `${downloadProgress.percent !== null ? Math.max(3, downloadProgress.percent) : 35}%` }}
            />
          </div>
        </div>
      )}

      {/* 轻量悬浮 Toast */}
      {toastMessage && !downloadProgress && (
        <div
          role="status"
          aria-live="polite"
          className="ai-toast-in pointer-events-none fixed left-1/2 top-16 z-50 flex max-w-[min(92vw,480px)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-900/92 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.4)] backdrop-blur-md"
        >
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Top Header */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="image" onNavigate={onNavigate} />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            title={showSidebar ? '收起历史侧栏' : '展开历史侧栏'}
            className={cn(
              'flex size-8 cursor-pointer items-center justify-center rounded-lg border transition-colors',
              showSidebar
                ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            )}
          >
            <PanelLeft className="size-4" />
          </button>

          {supportsLocalDirectorySave() && (
            <div className="group flex items-center">
              <button
                type="button"
                onClick={() => void handlePickSaveDirectory()}
                title={saveDirHandle ? `下载时自动按分辨率归类到 ${saveDirHandle.name}/1K、2K、4K、8K（点击更换目录）` : '选择本地目录，下载时自动按分辨率创建 1K/2K/4K/8K 文件夹'}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                  saveDirHandle
                    ? 'border-emerald-200/90 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700'
                )}
              >
                {saveDirHandle ? (
                  <span className="ai-lamp-glow size-1.5 shrink-0 rounded-full bg-emerald-500" />
                ) : (
                  <FolderOpen className="size-3.5 text-slate-400" />
                )}
                <span className="max-w-[140px] truncate">
                  {saveDirHandle ? `目录：${saveDirHandle.name}` : '设置保存目录'}
                </span>
              </button>
              {saveDirHandle && (
                <button
                  type="button"
                  aria-label="取消固定保存目录"
                  title="取消固定保存目录"
                  onClick={handleClearSaveDirectory}
                  className="ml-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Config Warning */}
      {configStatus && (isSeedreamModel ? !configStatus.arkApiKey : !configStatus.gptImageApiKey) && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200/80 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800">
          <AlertCircle className="size-3.5 shrink-0" />
          {isSeedreamModel
            ? '未配置 ARK_API_KEY，请在服务端 .env 中设置'
            : '未配置 GPT_IMAGE_API_KEY，请在服务端 .env 中设置'}
        </div>
      )}

      {/* Main Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <AnimatePresence>
          {showSidebar && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 260, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="shrink-0 overflow-hidden border-r border-slate-200/80 bg-slate-50/70"
            >
              <div className="h-full w-[260px]">{sidebarContent}</div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Main Content */}
        <main className="flex flex-1 flex-col overflow-hidden bg-[#f7f8fc] bg-[radial-gradient(ellipse_75%_40%_at_50%_-10%,rgba(99,102,241,0.08),transparent)]">
          {/* Scrollable Area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-4 pb-6">
              {tasks.length === 0 ? (
                welcomeScreen
              ) : (
                <div className="flex flex-col divide-y divide-slate-200/60">
                  {[...tasks].reverse().map((task) => renderTaskMessage(task))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Input */}
          {inputArea}
        </main>
      </div>

      {editingArtwork && (
        <NanoArtworkEditor
          key={`${editingArtwork.task.id}-${editingArtwork.index}`}
          task={editingArtwork.task}
          index={editingArtwork.index}
          initialExport={editingArtwork.initialExport}
          onClose={() => setEditingArtwork(null)}
          onDownload={() => void handleDownload(editingArtwork.task.result_urls[editingArtwork.index], editingArtwork.task, editingArtwork.index)}
          onTask={(task) => {
            setEditingArtwork(null);
            setTasks((previous) => [task, ...previous]);
            setToastMessage(task.nano?.action === 'layers' ? 'AI 分层已提交，完成后可在生成记录中下载 PSD' :
              task.nano?.action === 'upscale' ? `${task.resolution.toUpperCase()} 定稿已加入后台队列` : '精修已提交，原图保留在历史记录');
          }}
        />
      )}

      {/* Image Preview Lightbox */}
      <AnimatePresence>
        {previewItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-4 backdrop-blur-sm"
            onClick={() => setPreviewItem(null)}
          >
            <motion.img
              initial={{ scale: 0.94 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.94 }}
              src={previewItem.url}
              alt="预览"
              className="max-h-[90vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
            <div className="absolute right-4 top-4 flex items-center gap-2">
              <button
                type="button"
                aria-label="下载原图"
                disabled={Boolean(downloadingImageKey)}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDownload(previewItem.originalUrl || previewItem.url, previewItem.task, previewItem.index);
                }}
                className="flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-white/12 px-3 text-white backdrop-blur-md transition-colors hover:bg-white/25 disabled:cursor-wait"
              >
                {downloadingImageKey ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span className="text-xs font-semibold tabular-nums">
                      {downloadProgress?.percent !== null && downloadProgress?.percent !== undefined
                        ? `${downloadProgress.percent}%`
                        : downloadProgress && downloadProgress.loaded > 0
                          ? formatByteSize(downloadProgress.loaded)
                          : '下载中'}
                    </span>
                  </>
                ) : (
                  <Download className="size-4.5" />
                )}
              </button>
              <button
                type="button"
                aria-label="关闭预览"
                onClick={() => setPreviewItem(null)}
                className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md transition-colors hover:bg-white/25"
              >
                <X className="size-4.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
