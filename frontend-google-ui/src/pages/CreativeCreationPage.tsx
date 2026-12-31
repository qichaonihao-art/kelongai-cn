import { autoSaveLabel, autoSaveVideo, pruneVideoReceipts, type AutoState } from '../lib/videoAutoSave';
import { createVideoDraftStore } from '../lib/videoTaskDraft';
import { imageIntentRules, intentGroups, toggleImageChoice, type ImageChoice } from '../lib/imageVideoIntent';
import { noteUsageAction } from '../lib/usageTelemetry';
import type { CreativeTaskDestination } from '../lib/taskCapsuleNavigation';
import { observeVideoActivity, readCreativeActivities, startReverseActivity } from '../lib/creativeTaskActivity';
import { ORNAMENT_MARKER, ORNAMENT_STRUCTURE_VERSION, ornamentVideoReferenceGuide } from '../../../legacy-project/ornament-creative.mjs';
import { extractProductHintFromFileName, folderOptions, type FolderOption, productImageHint, resolvePaintingVideoLibraryFolder, type VideoLibraryFolderChoiceSource, type VideoFolderTarget } from '@/src/lib/paintingVideoLibraryFolder';
import PersonReplacementPanel from '@/src/components/PersonReplacementPanel';
import Resolution720pConfirmModal from '@/src/components/Resolution720pConfirmModal';
import UploadHistoryPreview from '@/src/components/UploadHistoryPreview';
import HistoryVideoThumbnail from '@/src/components/HistoryVideoThumbnail';
import { BorderBeam } from '@/src/components/LightBeamEffects';
import { ornamentSizeRule } from '../../../legacy-project/ornament-size.mjs';
import { resolveClipProductType, type IncomingCreativeClip } from '@/src/lib/clipCreative';
import { replacementProductRules, wrapReplacementPrompt, replacementElementLabel, replacementProductLabel, type ReplacementProductType } from '@/src/lib/productReplacement';
import { useState, useRef, useEffect, useMemo, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import {
  Send,
  ImagePlus,
  AlertTriangle,
  Film,
  Sparkles,
  Loader2,
  X,
  History,
  Plus,
  Image as ImageIcon,
  Music,
  Download,
  SlidersHorizontal,
  Volume2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Replace,
  Trash2,
  BookText,
  Search,
  Clock,
  FolderOpen,
  Pause,
  Play,
  Square,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { type ModuleId } from "@/src/components/ModuleQuickNav";
import ModuleTopBar from "@/src/components/ModuleTopBar";
import HomeBackButton from "@/src/components/HomeBackButton";
import CreativeSubNav from "@/src/components/CreativeSubNav";
import SiteFooter from "@/src/components/SiteFooter";
import { cn } from "@/src/lib/utils";
import {
  createMediaPreviewUrl,
  createSeedanceTask,
  waitVideoReceipt,
  getCreativeConfigStatus,
  getKelongDeviceId,
  querySeedanceTask,
  sendCreativeMessage,
  analyzePainting,
  getPaintingProductType,
  getPaintingProductLabel,
  type PaintingProductType,
  generatePaintingIdeas,
  generatePaintingIdeaPrompt,
  createPaintingBatchRun,
  getPaintingBatchRun,
  getPaintingBatchRunByRequest,
  listPaintingBatchRuns,
  deletePaintingBatchRun,
  pausePaintingBatchRun,
  resumePaintingBatchRun,
  stopPaintingBatchRun,
  retryPaintingBatchTask,
  resubmitPaintingBatchTask,
  describePaintingNetworkError,
  generatePaintingRequestId,
  isPaintingCreationOutcomeUnknown,
  getSeedanceRatePerSecond,
  getVideoGenerationDurationLimits,
  normalizeVideoGenerationDuration,
  extractVideoGenerationDurationFromPrompt,
  extractExplicitAudioPreference,
  extractRequestedDialogueLines,
  ensureRequestedDialogueInFinalPrompt,
  removeInferredDialogueForExternalAudio,
  removeSpokenDialogueForSilentVideo,
  hasRequestedDialogueIntent,
  findDialogueOccurrencesInFinalPrompt,
  extractRequestedVideoDurationFromText,
  getPaintingBatchResolutionOptions,
  getPaintingBatchDefaultResolution,
  SEEDANCE_2_6_FLASH_MODEL,
  getSeedance26FlashPromoStatus,
  SEEDANCE_BATCH_MODEL,
  SEEDANCE_BATCH_MODEL_OPTIONS,
  SEEDANCE_BATCH_RESOLUTION,
  SEEDANCE_PRICING_NOTE,
  getPaintingFolderBinding,
  setPaintingFolderBinding,
  getPaintingUsedDirections,
  HUMAN_SPEECH_MARKER_TOKENS,
  DIALOGUE_MARKER_TOKENS,
  extractHumanSpeechMarker,
  stripHumanSpeechMarker,
  extractDialogueLines,
  stripReverseMarkers,
  resolveAutoAudioSetting,
  isWanVideoModel,
  sha256File,
  type CreativeReverseModel,
  type CreativeHistoryItem,
  type SeedanceReferenceFile,
  type OrnamentView,
  type SeedanceTaskResult,
  type SelectedCreativeMedia,
  type PaintingProfile,
  type PaintingIdeaSummary,
  type PaintingMaterialPlan,
  type PaintingBatchRun,
  type PaintingBatchRunDetail,
  type PaintingBatchTask,
  type PaintingBatchTaskStatus,
} from "@/src/lib/creative";
import { motion, AnimatePresence } from "motion/react";
import {
  saveUploadHistory,
  classifyUploadHistory,
  loadUploadHistorySummaries,
  getUploadHistoryItem,
  deleteUploadHistory,
  blobToFile,
  formatHistoryTime,
} from "@/src/lib/uploadHistory";
import {
  getVideoLibraryFolders,
  markVideoLibraryItemsRead,
  saveSeedanceVideoToLibrary,
  savePersonReplacementVideoToLibrary,
} from "@/src/lib/videoLibrary";

interface Message {
  id: string;
  role: 'user' | 'assistant';
  type: 'text' | 'image' | 'video';
  content: string;
  timestamp: Date;
  pending?: boolean;
  mediaUrl?: string;
  mediaKind?: 'image' | 'video';
  fileName?: string;
}

interface CreativeCreationPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToCopy?: () => void;
  onSwitchToClip?: () => void;
  onSwitchToVoiceTransfer?: () => void;
  onSwitchToCopyTransfer?: () => void;
  incomingClip?: IncomingCreativeClip | null;
  taskDestination?: CreativeTaskDestination | null;
  onIncomingClipConsumed?: () => void;
}

type ClipAudioMode = 'none' | 'original' | 'voice';

interface PersistedCreativeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface SavedCreativeSession {
  id: string;
  title: string;
  updatedAt: string;
  messages: PersistedCreativeMessage[];
  customTitle?: boolean;
}

interface SeedanceHistoryItem {
  autoSave?: AutoState;
  id: string;
  taskId: string;
  model: SeedanceModelId;
  taskMode?: SeedanceTaskMode;
  prompt: string;
  status?: string;
  videoUrl?: string;
  createdAt?: number;
  updatedAt?: number;
  errorMessage?: string;
  savedAt: string;
  resolution?: SeedanceResolution;
  ratio: string;
  duration: number;
  generateAudio: boolean;
  watermark: boolean;
  elapsedSeconds?: number;
  isGood?: boolean;
  libraryFolder?: string;
  directionNumber?: number;
  variationRound?: number;
  paintingImageHash?: string;
  paintingName?: string;
  paintingSubject?: string;
  folderTarget?: VideoFolderTarget;
  paintingUploadHistoryId?: number;
}

interface SeedanceLibrarySaveTarget {
  taskId: string;
  personReplacementId?: string;
  onSaved?: (folder: string) => void;
  model: SeedanceModelId;
  prompt?: string;
  createdAt?: number;
  directionNumber?: number;
  variationRound?: number;
  paintingImageHash?: string;
  paintingName?: string;
  paintingSubject?: string;
  folderTarget?: VideoFolderTarget;
  paintingUploadHistoryId?: number;
}

interface PaintingHistoryItem {
  id: string;
  savedAt: string;
  title: string;
  profile: PaintingProfile;
  ideas: PaintingIdeaSummary[];
  fullPrompt: string;
  thumbnail?: string;
  uploadHistoryId?: number;
  imageFileName?: string;
  ornamentReferenceHistoryIds?: Partial<Record<'side' | 'back', number>>;
  upperWoodUploadHistoryId?: number;
  upperWoodImageFileName?: string;
  lowerWoodUploadHistoryId?: number;
  lowerWoodImageFileName?: string;
  ratio: string;
  duration: number;
  stylePreset?: string;
  plan?: PaintingMaterialPlan;
  ideaBatchCache?: Record<string, PaintingIdeaSummary[]>;
  ideaUsageCounts?: Record<string, number>;
  ideaLastPrompts?: Record<string, string>;
  frameworkBatch?: number;
  totalBatches?: number;
  variationRound?: number;
  creativeSessionId?: string;
}

interface UploadHistoryPreviewItem {
  id: number;
  name: string;
  timestamp: number;
  previewUrl: string;
  duration?: number;
}

interface AdditionalChangeHistoryItem {
  text: string;
  createdAt: number;
}

type TextHighlightTone = 'replace' | 'dialogue';

interface TextHighlightState {
  text: string;
  ranges: Array<{ start: number; end: number; tone: TextHighlightTone }>;
}

type HistoryPreviewItem = UploadHistoryPreviewItem & {
  kind: 'video' | 'image';
  source: 'video' | 'image-creative' | 'image-seedance' | 'video-edit-video' | 'video-edit-image';
  ownedPreviewUrl?: boolean;
};

const MAX_VIDEO_SIZE_BYTES = 150 * 1024 * 1024;
const MAX_SAVED_CREATIVE_SESSIONS = 8;
const MAX_SEEDANCE_HISTORY_ITEMS = 120;
const SEEDANCE_HISTORY_MAX_AGE_DAYS = 30;
const SEEDANCE_HISTORY_MAX_AGE_MS = SEEDANCE_HISTORY_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
const SEEDANCE_POLL_INTERVAL_MS = 15000;
const CREATIVE_SESSIONS_STORAGE_KEY = 'kelongai.creativeSessions';
const SEEDANCE_HISTORY_STORAGE_KEY = 'kelongai.seedanceHistory';
const SEEDANCE_MANUAL_PREFERENCE_STORAGE_KEY = 'kelongai.seedanceManualPreference';
const ORNAMENT_REPLACEMENT_DRAFT_KEY = 'kelongai.ornamentReplacementDraft';
const SEEDANCE_COST_KEY = 'kelongai.seedanceCost';
const PAINTING_HISTORY_STORAGE_KEY = 'kelongai.paintingHistory';
const PAINTING_HISTORY_MAX_AGE_DAYS = 30;
const PAINTING_HISTORY_MAX_AGE_MS = PAINTING_HISTORY_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
const MAX_PAINTING_HISTORY_ITEMS = 100;
const PAINTING_STYLE_OPTIONS = [
  { value: 'new-chinese', label: '新中式雅致', description: '实木、茶席与东方文化感' },
  { value: 'oriental-luxury', label: '东方轻奢雅居', description: '胡桃木格栅、暖灰石材与柔和射灯' },
  { value: 'modern-minimal', label: '现代简约', description: '简洁家具、自然生活感' },
  { value: 'modern-luxury', label: '现代轻奢', description: '石材、金属与高级样板间' },
  { value: 'cream-warm', label: '奶油温馨', description: '柔和布艺与家庭氛围' },
  { value: 'natural-wood', label: '原木自然', description: '浅木、棉麻与绿植' },
  { value: 'nordic-fresh', label: '北欧清新', description: '明快配色与轻盈空间' },
  { value: 'vintage-home', label: '复古雅居', description: '深木、皮质与故事感' },
  { value: 'gallery-display', label: '高端展陈', description: '展厅、酒店与艺术灯光' },
  { value: 'everyday-life', label: '烟火生活', description: '真实住宅与自然日常' },
  { value: 'new-year', label: '新年主题', description: '节日着装、春节软装与年节氛围' },
] as const;

function getPaintingStyleLabel(stylePreset?: string): string {
  const option = PAINTING_STYLE_OPTIONS.find((item) => item.value === stylePreset);
  return option ? option.label : (stylePreset || '未设置');
}
const ADDITIONAL_CHANGE_HISTORY_KEY = 'kelongai.additionalChangeHistory';
const ADDITIONAL_CHANGE_HISTORY_RETENTION_DAYS = 180;
const ADDITIONAL_CHANGE_HISTORY_RETENTION_MS = ADDITIONAL_CHANGE_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const NOTEBOOK_STORAGE_KEY = 'kelongai.notebook';
const VIDEO_LIBRARY_LAST_FOLDER_KEY = 'kelongai.videoLibraryLastFolder';

function getPaintingIdeaUsageKey(batch: number, variationRound: number, ideaId: string) {
  return `round:${variationRound}:batch:${batch}:idea:${ideaId}`;
}

const PAINTING_BATCH_STATUS_LABELS: Record<string, string> = {
  queued: '排队中',
  generating_prompt: '生成提示词',
  prompt_ready: '提示词就绪',
  submitting_seedance: '提交生成',
  seedance_submitted: '生成中',
  rendering: '渲染中',
  video_succeeded: '生成完成',
  saving_to_library: '存入素材库',
  completed: '已完成',
  retry_waiting: '重试等待',
  failed: '失败',
  paused: '已暂停',
  stopped: '已停止',
  needs_review: '待复核',
  running: '运行中',
  stopping: '停止中',
};

const PAINTING_BATCH_TERMINAL_STATUSES = ['completed', 'failed', 'stopped', 'needs_review'];

function getPaintingBatchStatusLabel(status?: string): string {
  if (!status) return '未知';
  return PAINTING_BATCH_STATUS_LABELS[status] || status;
}

function getPaintingBatchStatusTone(status?: string): string {
  if (status === 'completed' || status === 'video_succeeded') return 'bg-emerald-50 text-emerald-600';
  if (status === 'failed') return 'bg-red-50 text-red-600';
  if (status === 'needs_review') return 'bg-amber-50 text-amber-600';
  if (status === 'stopped' || status === 'paused') return 'bg-slate-100 text-slate-500';
  return 'bg-blue-50 text-blue-600';
}

function loadLastVideoLibraryFolder(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(VIDEO_LIBRARY_LAST_FOLDER_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

function saveLastVideoLibraryFolder(folder: string) {
  if (typeof window === 'undefined' || !folder.trim()) return;
  try {
    window.localStorage.setItem(VIDEO_LIBRARY_LAST_FOLDER_KEY, folder.trim());
  } catch {
    // 浏览器禁止本地存储时，仍允许本次保存流程正常进行。
  }
}

function FolderChoiceName({ folder, recommended }: FolderOption) {
  return (
    <>
      <FolderOpen className="size-4 shrink-0" />
      <span className="min-w-0 break-all">
        {recommended && (
          <span className="mb-1 flex w-fit items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            <Sparkles className="size-3" aria-hidden="true" />智能推荐
          </span>
        )}
        {folder}
      </span>
    </>
  );
}

function getVideoLibraryFolderChoiceLabel(source: VideoLibraryFolderChoiceSource): string {
  if (source === 'remembered') return '已按这幅画的历史记录选择';
  if (source === 'matched') return '已根据本次视频内容自动匹配';
  if (source === 'last-used') return '已沿用你上次实际保存的文件夹';
  if (source === 'manual') return '已手动更换，保存后会记住';
  return '暂未找到明确匹配，已放入默认文件夹';
}

function formatDoubaoMultimodalModelName(modelId: string): string {
  if (modelId === 'doubao-seed-2-1-pro-260628') return '豆包 Seed 2.1 Pro';
  if (modelId === 'doubao-seed-2-0-pro-260215') return '豆包 Seed 2.0 Pro';
  if (!modelId) return '豆包多模态';
  return modelId;
}

function formatVideoDuration(seconds?: number): string {
  if (!Number.isFinite(seconds) || !seconds || seconds <= 0) return '未知时长';
  const totalSeconds = Math.round(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const restSeconds = totalSeconds % 60;
  if (minutes <= 0) return `${restSeconds}秒`;
  return `${minutes}分${String(restSeconds).padStart(2, '0')}秒`;
}

function HistoryImageThumbnail({
  src,
  name,
}: {
  src: string;
  name: string;
}) {
  return src ? (
    <img
      src={src}
      alt={name}
      className="aspect-square w-full object-cover"
    />
  ) : (
    <div className="flex aspect-square w-full items-center justify-center bg-slate-900 text-white/50">
      <ImageIcon className="size-5" />
    </div>
  );
}

interface NotebookItem {
  id: string;
  content: string;
  createdAt: number;
}

function loadNotebookItems(): NotebookItem[] {
  try {
    const raw = window.localStorage.getItem(NOTEBOOK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // ignore
  }
  return [];
}

function saveNotebookItems(items: NotebookItem[]) {
  try {
    window.localStorage.setItem(NOTEBOOK_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function normalizeAdditionalChangeHistory(rawItems: unknown): AdditionalChangeHistoryItem[] {
  if (!Array.isArray(rawItems)) return [];
  const now = Date.now();
  const oldestAllowed = now - ADDITIONAL_CHANGE_HISTORY_RETENTION_MS;
  const seen = new Set<string>();
  const normalized: AdditionalChangeHistoryItem[] = [];

  for (const item of rawItems) {
    const text = typeof item === 'string'
      ? item.trim()
      : item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string'
        ? String((item as { text: string }).text).trim()
        : '';
    if (!text || seen.has(text)) continue;

    const createdAt = item && typeof item === 'object' && Number.isFinite((item as { createdAt?: unknown }).createdAt)
      ? Number((item as { createdAt: number }).createdAt)
      : now;
    if (createdAt < oldestAllowed) continue;

    seen.add(text);
    normalized.push({ text, createdAt });
  }

  return normalized.sort((a, b) => b.createdAt - a.createdAt);
}

function persistAdditionalChangeHistory(items: AdditionalChangeHistoryItem[]) {
  const normalized = normalizeAdditionalChangeHistory(items);
  try {
    window.localStorage.setItem(ADDITIONAL_CHANGE_HISTORY_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  return normalized;
}

function replaceAllWithHighlightRanges(source: string, search: string, replacement: string) {
  if (!search) return { text: source, count: 0, ranges: [] as TextHighlightState['ranges'] };

  let cursor = 0;
  let count = 0;
  let text = '';
  const ranges: TextHighlightState['ranges'] = [];

  while (cursor < source.length) {
    const index = source.indexOf(search, cursor);
    if (index === -1) {
      text += source.slice(cursor);
      break;
    }

    text += source.slice(cursor, index);
    const start = text.length;
    text += replacement;
    if (replacement) {
      ranges.push({ start, end: start + replacement.length, tone: 'replace' });
    }
    count += 1;
    cursor = index + search.length;
  }

  if (cursor >= source.length && source.endsWith(search)) {
    // The loop already appended the final replacement; this branch only keeps
    // the intent explicit for exact trailing matches.
  }

  return { text, count, ranges };
}

const HIGHLIGHT_TONE_CLASS: Record<TextHighlightTone, string> = {
  replace: 'rounded-sm bg-amber-200/80 text-slate-900',
  dialogue: 'rounded-sm bg-emerald-200/80 font-black text-emerald-950 underline decoration-2 underline-offset-2',
};

function renderHighlightedText(state: TextHighlightState | null) {
  if (!state) return null;
  if (state.ranges.length === 0) return state.text;

  const parts: Array<{ text: string; tone: TextHighlightTone | null; key: string }> = [];
  let cursor = 0;
  state.ranges.forEach((range, index) => {
    if (range.start > cursor) {
      parts.push({ text: state.text.slice(cursor, range.start), tone: null, key: `plain_${index}` });
    }
    parts.push({ text: state.text.slice(range.start, range.end), tone: range.tone, key: `hit_${index}` });
    cursor = range.end;
  });
  if (cursor < state.text.length) {
    parts.push({ text: state.text.slice(cursor), tone: null, key: 'plain_tail' });
  }

  return parts.map((part) => (
    part.tone ? (
      <mark
        key={part.key}
        className={HIGHLIGHT_TONE_CLASS[part.tone]}
        data-dialogue-highlight={part.tone === 'dialogue' ? 'true' : undefined}
      >
        {part.text}
      </mark>
    ) : (
      <span key={part.key}>{part.text}</span>
    )
  ));
}

function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getYearKey() {
  return String(new Date().getFullYear());
}

function roundCost(value: number) {
  return Math.round((value || 0) * 100) / 100;
}

function formatVideoRate(rate: number): string {
  return rate.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

function recordSeedanceCost(durationSeconds: number, model: SeedanceModelId, resolution = '720p') {
  // 复用统一的按秒价格来源，仅用于右上角本地消耗统计；未确认价格的组合直接跳过。
  const ratePerSecond = getSeedanceRatePerSecond(model, resolution);
  if (ratePerSecond == null) return;
  const cost = roundCost(Math.max(0, durationSeconds) * ratePerSecond);
  const today = getTodayKey();
  const month = getMonthKey();
  const year = getYearKey();
  try {
    const raw = window.localStorage.getItem(SEEDANCE_COST_KEY);
    const data: Record<string, number> = raw ? JSON.parse(raw) : {};
    data[today] = roundCost((data[today] || 0) + cost);
    data[month] = roundCost((data[month] || 0) + cost);
    data[year] = roundCost((data[year] || 0) + cost);
    window.localStorage.setItem(SEEDANCE_COST_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function getSeedanceCostStats(): { daily: number; monthly: number; yearly: number } {
  try {
    const raw = window.localStorage.getItem(SEEDANCE_COST_KEY);
    const data: Record<string, number> = raw ? JSON.parse(raw) : {};
    return {
      daily: roundCost(data[getTodayKey()] || 0),
      monthly: roundCost(data[getMonthKey()] || 0),
      yearly: roundCost(data[getYearKey()] || 0),
    };
  } catch {
    return { daily: 0, monthly: 0, yearly: 0 };
  }
}

const VIDEO_REVERSE_FORMAT_SUFFIX = '\n\n除开头的机器标记区外，只输出“一、最终可直接用于视频生成模型的完整复刻提示词”和“二、负面提示词”两个正文部分，不要输出观察笔记、分析过程、摘要、关键约束复述或第三份提示词。两个部分之间空一行。第一部分的最后必须单独使用标准格式写一行“总时长：X秒”，X必须与本条任务已经锁定的整数时长完全一致，不得另行估算。';
const IMAGE_REVERSE_FORMAT_SUFFIX = '\n\n除开头标记区的人声判定与台词标记外，请严格按照以上十二个部分输出，每个部分之间必须空一行。最终完整提示词的最后必须单独使用标准格式写一行“总时长：X秒”，X必须与本条任务已经锁定的整数时长完全一致，不得另行估算。';
const VIDEO_CONTEXT_ISOLATION_RULE = '本次任务是完全独立的一次视频分析。只能基于当前上传的视频、当前上传的参考图片（如有）、本条指令中的替换要求、额外调整、人物改造要求和字幕选项进行判断。不得引用、继承、延续或假设任何历史会话、上一次视频、上一次替换目标、上一次参考图、旧提示词中的主体、道具、场景、动作、挂画、海报、装饰物、文字内容或风格要求。所有主体、道具、动作和场景元素必须来自当前视频可见内容或当前指令明确要求；如果当前视频中没有明确出现某元素，不得写入分析和最终提示词。';
const VIDEO_SHOT_FIDELITY_RULE = '【画面与台词分离／镜头强制复刻】先逐段观察原视频的真实画面，明确原片有几个镜头、有没有剪辑点、机位是否固定、景别和构图是否变化。台词、口播、旁白只用于还原声音和口型，不是新增画面、道具、人物动作或转场的指令；某件物品只在话里被提到但从未出现在画面中，就绝不能让它上镜。原片若是全程固定机位的一镜到底，最终生成指令必须明确写出从0秒到结束始终同一机位、同一构图、同一背景、同一人物连续说话，禁止切镜、插入特写、横移、推近、摇镜或转向台词提到的物品。元素替换只允许修改原片画面中实际可见的指定元素及其原有位置，不得为了展示替换物而新增镜头或改变取景。镜头数量、机位、剪辑点和“台词提及但画面不可见”的边界必须直接写进最终复刻提示词及其负面提示词。';
const SEEDANCE_SHOT_FIDELITY_LOCK = '【原片复刻优先】严格执行下文锁定的镜头数量、切点、机位、景别、构图、动作顺序和时间轴。台词只控制声音与口型，台词提到但原片未拍到的内容不得进入画面。除下文明确列出的允许变化外，禁止新增镜头、物体、动作、人物或运镜。';
const VIDEO_LIVE_EYE_GAZE_RULE = '如果视频中出现人物，且正面或偏正面机位能明显看到人物眼神，必须重点描述人物眼神的真人感：眼睛不能一直僵硬睁着不动，需根据原视频状态写出自然眨眼、视线轻微移动、眼神聚焦变化、看向镜头或看向道具/画面的真实互动感，避免眼珠固定、空洞呆滞、假人感和 AI 式凝视。';
const PAINTING_WOOD_BAR_RULE = '挂画上下两端的木条、挂轴或压杆必须严格以当前视频和参考图片中实际可见的结构为准，完整保持其形状、颜色、材质、粗细、长度、截面和两端轮廓，不得重新设计。滚动展开只改变画布的卷起与释放状态，不得把原有扁平或方形木条改成传统圆柱形卷轴、圆杆或转轴；不得在木条左右两端擅自增加圆球、葫芦头、轴头、端帽、把手或任何参考素材中不存在的圆柱形及装饰性构件。';
const PAINTING_WOOD_BAR_OUTPUT_RULE = `${PAINTING_WOOD_BAR_RULE} 仅当当前视觉素材中实际出现挂画或卷轴时，才把这项要求写入最终提示词；如果只在台词里提到，不得因此添加挂画镜头。`;
// 「人声判定」标记是横跨三方的契约：这里的规则文案、creative.ts 里的解析正则、
// 以及 AI 实际输出的格式。措辞和正则一旦对不上，解析会返回 null，而 null 的语义恰好是
// 「旧记录，不要碰开关」——功能于是静默失效：没有异常、没有日志，现象酷似历史兼容逻辑
// 正常生效。所以标记文字只能插值 HUMAN_SPEECH_MARKER_TOKENS，不得另抄字面量；
// test-creative-speech-marker.ts 用源码断言钉住了这一点，手抄会直接测试失败。
// 判定标准随模式而异：视频看音轨里有没有人声，图片没有音轨，只能看画面里人物的说话状态。
const HUMAN_SPEECH_MARKER_RULE = (criterion: string) => `【标记区】必须在输出最开头、且在第一个正文标题之前，连续若干行，每行一个机器可读标记，标记区中间不得夹带任何其他文字。第一行固定是：${HUMAN_SPEECH_MARKER_TOKENS.yes}或${HUMAN_SPEECH_MARKER_TOKENS.no}。判定标准：${criterion}第一行之后，如果素材里有人物说出口的台词（含旁白、画外音），就另起若干行、每句一行，逐句照抄台词原文，格式为${DIALOGUE_MARKER_TOKENS.prefix}台词原文${DIALOGUE_MARKER_TOKENS.suffix}；只写台词原文，不要写说话人、不要写语气、不要写动作描述，也不要把同一句拆成多行；没有台词就一行都不写，不要输出空标记。台词原文必须逐字照抄，不得改写、不得翻译、不得省略。标记区这些行是给程序读取的，必须严格使用上述格式，不得改写措辞、不得添加其他字符。`;

const HUMAN_SPEECH_CRITERION_VIDEO = '只要素材中存在人声开口，包括人物台词、对话、口播、独白、旁白、画外音，无论画面中是否能看到人物张嘴，一律写“是”；只有纯背景音乐、纯环境音效、完全无声的素材才写“否”。';

const HUMAN_SPEECH_CRITERION_IMAGE = '只要图片中的人物处于说话状态（张嘴说话、手持话筒、口播或演唱姿态等），或者用户在本条任务的其他调整要求（如有）里明确要求出现人声——包括人物开口说话、旁白、口播、配音等，一律写“是”；纯风景、纯静物、人物只是静止看向镜头等没有说话意图的图片，且用户未要求出现人声的，一律写“否”。';

function buildRequestedDialogueLock(additionalChange?: string) {
  const lines = extractRequestedDialogueLines(additionalChange || '');
  if (lines.length === 0) return '';
  return `\n\n【用户指定台词逐字锁定】以下是用户在额外调整中明确指定的原话，最终视频生成提示词必须逐字包含，不得同义改写、增删字、替换近义词或改变字序：\n${lines.map((line, index) => `${index + 1}. “${line}”`).join('\n')}\n若原视频中的台词与这些原话冲突，以用户指定原话为准。`;
}

function buildCharacterRemixClause(characterRemix?: string) {
  const text = characterRemix?.trim();
  if (!text) return '';
  return `\n\n人物改造要求：${text}\n如果启用了人物改造要求，只允许改变人物设定本身，不得改变原视频中的场景、道具、构图、镜头运动、动作流程、光影、节奏、卷轴/挂画等非人物元素。必须在保持原视频镜头、构图、动作节奏和场景关系不变的前提下，根据用户指定的人物年龄、性别或身份重新设计人物设定。不能只替换年龄或性别标签，也不能机械保留原人物的服装、发型、妆容和气质。必须根据新人物的年龄、性别、身份气质以及当前视频场景，重新合理设计服装、发型、体态、配饰和整体气质；服装要与场景协调，例如书房、客厅、茶室、办公室、展厅、讲台、家居环境等，应选择符合人物年龄身份和场景氛围的自然着装。最终提示词中必须明确写出改造后人物的年龄段、性别、气质、服装、发型、体态，以及这些人物设定如何与当前场景协调，同时保留原视频中可复刻的镜头语言、动作流程、构图、光影和节奏。`;
}

const buildReverseDurationRule = (durationSeconds: number, sourceDurationSeconds: number) => sourceDurationSeconds === durationSeconds
  ? `【视频时长强制锁定】当前源视频真实时长经四舍五入后为 ${sourceDurationSeconds} 秒，本次复刻视频的目标总时长为 ${durationSeconds} 秒。动作和镜头时间轴必须从0秒连续安排到${durationSeconds}秒；最终完整提示词的最后必须单独写一行“总时长：${durationSeconds}秒”。`
  : `【视频时长强制锁定】当前源视频真实时长经四舍五入后为 ${sourceDurationSeconds} 秒，但用户在“额外调整”中明确要求新视频改为 ${durationSeconds} 秒，因此目标总时长必须以 ${durationSeconds} 秒为准，禁止恢复成源视频时长。保持原片镜头数量、机位、取景、核心动作和事件顺序不变，在同一镜头与同一行为语义内自然补足过程：可以增加与原动作直接相连的起手、过渡、收势，以及自然眨眼、呼吸、视线变化、口播停连、细微手势和合理的物体接触过程；不得新增主体、道具、场景、独立剧情事件、镜头或转场，也不得根据台词联想补画面。延长必须依靠真实连续表演，禁止把原动作整体机械慢放、循环重复、定格或长时间静止等待。时间轴必须从0秒连续安排到${durationSeconds}秒；最终完整提示词的最后必须单独写一行“总时长：${durationSeconds}秒”。`;

interface VideoClonePromptOptions {
  durationSeconds: number;
  sourceDurationSeconds: number;
  additionalChange?: string;
  includeSubtitles?: boolean;
  characterRemix?: string;
  clipAudioMode?: ClipAudioMode;
  replacementProductType?: ReplacementProductType;
}

function buildClipAudioReverseAuthority(mode: ClipAudioMode, requestedDialogueLines: string[]) {
  if (mode === 'none') return '';
  if (mode === 'original') {
    return '\n\n【外部原音频是唯一台词来源·高于前文台词规则】最终成片将直接使用单独提供的 MP3 作为完整音轨。前文关于“逐字保留原片台词”或输出台词标记的通用要求在本模式下不执行，只需判断是否有人声。不要根据画面字幕、标题、贴纸、横幅、说明文字、水印或人物口型猜测、补写、改写台词；这些画面文字只能作为视觉元素，绝不能变成人声。最终提示词只描述人物自然说话、口型和表演需与外部音频同步，不得写任何推测出的具体台词原文，也不得让人物朗读画面文字。';
  }
  return `\n\n【用户输入是唯一台词来源·高于前文台词规则】外部 MP3 只提供音色，不提供要说的内容。前文关于“逐字保留原片台词”或从素材输出台词标记的通用要求在本模式下不执行。人物只允许逐字说出下面由用户在“额外调整”中输入的原话：\n${requestedDialogueLines.map((line, index) => `${index + 1}. “${line}”`).join('\n')}\n不得根据原音频、画面字幕、标题、贴纸、横幅、说明文字、水印或人物口型增加、补全、改写任何字；这些画面文字只能作为视觉元素，绝不能变成人声。`;
}

function buildVideoClonePrompt(options: VideoClonePromptOptions, replacement?: { target: string; value: string }) {
  const additionalChange = options?.additionalChange;
  const includeSubtitles = options?.includeSubtitles ?? false;
  const characterRemix = options?.characterRemix?.trim();
  const characterRemixClause = buildCharacterRemixClause(characterRemix);
  const requestedDialogueLines = extractRequestedDialogueLines(additionalChange || '');
  const clipAudioAuthority = buildClipAudioReverseAuthority(options.clipAudioMode ?? 'none', requestedDialogueLines);
  const subtitleClause = includeSubtitles
    ? '字幕规则：逐字识别并保留原片实际出现的有效字幕，锁定内容、位置、字号、颜色、出现与消失时段；水印、平台标识和 AI 生成标记仍必须去除。'
    : '字幕规则：去除原片字幕、文字叠加、水印、平台标识和 AI 生成标记；不得生成新的画面文字。';
  const taskRule = replacement
    ? `这是“元素替换复刻”。第一个素材是唯一的镜头与时序基准视频；第二个素材只用于提供【${replacement.value}】的具体画面内容、造型、颜色、风格、材质、纹理和可见细节。仅把原视频中实际可见的【${replacement.target}】替换为【${replacement.value}】，保持原目标的出现时段、位置、尺寸占比、宽高比、透视、朝向、运动轨迹、遮挡关系和受光关系。参考图片不得改变人物、背景、构图、镜头、动作、整体色调或引入图片里的其他物体。`
    : '这是“直接反推复刻”。当前视频是唯一的视觉、镜头和时序基准。除用户明确提出的调整外，画面中任何主体、物体、动作、背景、构图和镜头都不得改变。';
  const allowedChangeItems = [
    replacement ? `把【${replacement.target}】替换为【${replacement.value}】` : '',
    characterRemix ? '执行本次人物改造要求，只改变人物设定及与新设定直接相关的外观' : '',
    additionalChange?.trim() ? '执行用户在本次额外调整中明确提出的变化' : '',
    options.durationSeconds !== options.sourceDurationSeconds ? `将原片时序自然重排为 ${options.durationSeconds} 秒，但保持镜头数量、核心动作和事件顺序` : '',
    includeSubtitles ? '保留有效字幕并去除水印、平台标识和 AI 生成标记' : '去除字幕、文字叠加、水印、平台标识和 AI 生成标记',
  ].filter(Boolean);
  const allowedChanges = `只允许以下变化：${allowedChangeItems.join('；')}。除此之外，原片内容全部冻结。`;
  const userAdjustments = `${additionalChange?.trim()
    ? `${options.clipAudioMode === 'original' ? '' : buildRequestedDialogueLock(additionalChange)}\n\n【本次额外调整】\n${additionalChange.trim()}`
    : ''}${clipAudioAuthority}`;

  return `请把当前视频当作“待复刻样片”，先在内部逐帧核对，再输出一份可直接交给视频生成模型执行的单一复刻规格。目标是几何、镜头、时序和内容尽可能 1:1，不是改编、润色或根据台词再创作。不要输出你的观察过程，也不要把同一内容先分析后复述。\n\n${taskRule}\n\n【证据与变更优先级】\n1. 原视频实际可见画面与真实剪辑点，是镜头、构图、人物、场景、动作和时间轴的最高依据。\n2. 用户本次明确要求的变化，只覆盖被明确点名的内容。\n3. ${replacement ? '参考图片只决定替换元素本身的内容和视觉特征，不得覆盖原视频的镜头与布局。' : '不得使用历史任务或常识补充原片没拍到的内容。'}\n4. 台词与旁白只决定声音和口型，不能作为新增物体、插镜、特写、运镜或动作的依据。\n5. 看不清的细节写成中性、不扩张画面的约束，不得猜测或补拍。\n\n${buildReverseDurationRule(options.durationSeconds, options.sourceDurationSeconds)}\n\n${HUMAN_SPEECH_MARKER_RULE(HUMAN_SPEECH_CRITERION_VIDEO)}\n\n${VIDEO_CONTEXT_ISOLATION_RULE}\n\n${VIDEO_SHOT_FIDELITY_RULE}\n\n【内部核对清单，不要单独输出】\n- 逐段确认真实镜头数、每个切点、是否一镜到底；区分真实运镜与人物运动、画面抖动。目标时长变化时，保持镜头数量和先后顺序，按原片各镜头及关键动作的相对时长比例重排目标时间轴，不得死守已经失效的原始秒点。\n- 锁定原片画幅方向和宽高比，以及每个镜头的机位高度与方向、俯仰角、景别、主体边界框位置和占比、留白、透视、焦段观感、景深；无法测量时用相对关系准确表达。\n- 列全人物身份与外观、服装发型、姿态视线、表情、手指和道具接触，及背景物体的数量、位置、尺寸和遮挡；保持跨帧连续。\n- 按原片事件顺序覆盖 0-${options.durationSeconds} 秒，时间段连续、不重叠、不留空。目标时长变长时，保持核心动作与事件顺序，在同一镜头内补全直接相连的起手、过渡、收势和自然微动作，不得机械慢放、循环或新增独立剧情；目标时长缩短时，只压缩动作间隙，不得删除核心动作。\n- 精确分离画面事实与声音内容，逐字保留人声台词；台词提到但画面未出现的物体必须写入禁止生成项。分别核对原片的人声、背景音乐、环境音和动作音效，只写实际存在的声音及其出现时段，不得擅自增加配乐或音效。\n- 核对动作快慢、停顿、情绪、气质和环境氛围，以及主光方向、软硬、色温、曝光、对比、材质和环境动态，全部以原片为准，避免自动电影化和美化。\n- ${allowedChanges}\n- ${subtitleClause}\n- ${VIDEO_LIVE_EYE_GAZE_RULE}\n- 人物手部可见时，写清手指、手腕、手掌与物体的接触位置、发力方向和动作先后，避免笼统写“展示”或“操作”。\n- 挂画、海报、屏幕等平面元素保持原始比例、边界框、透视和空间占比，不得拉伸。仅当本次替换产品为挂画且原片实际发生卷轴滚动展开时，写清沿轴旋转、画布逐步释放；${PAINTING_WOOD_BAR_OUTPUT_RULE}\n- 明确抑制塑料感、过度磨皮、虚假光泽、僵硬表情、异常肢体、穿模、物体漂移、过度电影化和其他明显 AI 痕迹。\n${characterRemixClause}${userAdjustments}\n\n【唯一允许的输出结构】\n一、最终可直接用于视频生成模型的完整复刻提示词\n生成指令：按“复刻目标与允许变化、镜头硬锁、画面与空间、逐秒时间轴、人物动作与表演、节奏情绪与氛围、声音与逐字台词、光影材质与连续性”的顺序写成一份完整规格。必须使用具体、可执行的描述，避免“高级感、电影感、氛围感”等无法复刻原片的空泛词。必须包含目标时间轴上的准确镜头数和切点；固定机位一镜到底必须在镜头硬锁中明确，并在时间轴中落实为连续动作。除必要的镜头硬锁在时间轴中的落实外，每项事实只写一次，不要附加分析摘要或再次复述。第一部分最后单独写“总时长：${options.durationSeconds}秒”。\n\n二、负面提示词\n只集中列出会破坏本片 1:1 复刻的禁项，包括擅自新增或删除的镜头、运镜、人物、物体、独立动作或剧情事件、台词联想画面、构图漂移、比例透视错误、时序错误、连续性错误和 AI 瑕疵；自然补时所需的连续过渡与微动作不属于禁项。不要复制第一部分的正向描述。`;
}

const VIDEO_REVERSE_PROMPT = (options: VideoClonePromptOptions) => buildVideoClonePrompt(options);

const VIDEO_REPLACE_PROMPT = (target: string, replacement: string, options: VideoClonePromptOptions) => (
  buildVideoClonePrompt(options, { target, value: replacement })
);


const IMAGE_TO_VIDEO_PROMPT = (options: {
  choices: ImageChoice[];
  durationSeconds: number;
  addPainting?: boolean;
  paintingPlacement?: string;
  additionalChange?: string;
  includeSubtitles?: boolean;
}) => {
  const durationSeconds = options.durationSeconds;
  const addPainting = options?.addPainting ?? false;
  const paintingPlacement = options?.paintingPlacement?.trim();
  const additionalChange = options?.additionalChange?.trim();
  const subtitleRule = options?.includeSubtitles
    ? '保留画面中需要呈现的字幕或文字内容；如果图片中存在文字，先准确识别，再在视频提示词中说明其位置、内容和保持清晰的要求。'
    : '不得添加字幕、标题、贴纸、水印、平台标识或额外文字叠加；图片中原本存在的文字也只能在用户明确要求保留时出现。';
  const optionalRules = [
    addPainting
      ? `我上传的第二张图片是要插入的挂画/装饰画参考图。${paintingPlacement ? `请将它放置在：${paintingPlacement}。` : '请根据基础图片中适合的墙面或空间位置合理放置。'} 在不破坏原图片主体、构图和场景关系的前提下，加入这幅挂画；必须保持参考图的画面内容、宽高比、材质和主要颜色，并自然融入墙面透视、光影和空间比例。${PAINTING_WOOD_BAR_RULE}`
      : '',
    imageIntentRules(additionalChange || '', options.choices),
  ].filter(Boolean).join('\n');

  const speechCriterion = additionalChange || options.choices.length
    ? '按最终视频判断，人物发声、对话或旁白均为是，无人声为否。手写要求优先于快捷选项。两者都未涉及声音时沿用图片判定规则：' + HUMAN_SPEECH_CRITERION_IMAGE
    : HUMAN_SPEECH_CRITERION_IMAGE;
  const imageIsolationRule = `本次任务只基于当前上传的图片${addPainting ? '和当前上传的挂画参考图片' : ''}以及本条指令进行判断。不得引用、继承、延续或假设任何历史会话、旧图片、旧提示词中的主体、道具、场景、挂画、装饰物、文字内容或风格要求；如果图片中没有明确出现某元素，除非用户在本条指令中明确要求，否则不得写入分析和最终提示词。`;
  return `请把我上传的这张图片作为唯一的视觉基准，生成一份可以直接交给 Seedance 图生视频模型使用的完整视频提示词。目标视频总时长必须严格为 ${durationSeconds} 秒。不是简单描述图片，而是要在尽量保持图片内容一致的基础上，补全合理、真实、可执行的视频动作、镜头、时间顺序和动态细节。\n\n${HUMAN_SPEECH_MARKER_RULE(speechCriterion)}\n\n${imageIsolationRule}\n\n请严格按以下结构输出：\n\n一、核心主体信息\n二、场景与背景环境\n三、构图与机位\n四、镜头运动\n五、动作设计与时间顺序\n六、节奏与动态风格\n七、光影与色彩\n八、情绪与气质\n九、图片生视频关键约束（提炼 8 条最关键因素）\n十、负面约束（列出应避免的问题）\n十一、最终可直接用于视频生成模型的完整提示词\n十二、负面提示词\n\n必须遵守以下规则：\n1. 先完整识别图片中的主体、人物年龄和性别（仅在确实可判断时）、服装、发型、姿态、道具、背景、空间层次、构图、景别、光线方向和色彩，再设计动态；不确定的内容不要臆造。\n2. 图片是本次唯一基准。除用户明确提出的调整外，主体身份、人物外观、场景、道具、画面布局、空间比例、色彩和氛围都要保持一致，不得凭借历史对话增加以前出现过的挂画、家具、人物或其他元素。\n3. 生成的视频动作必须从静态图片自然延伸出来，并围绕 ${durationSeconds} 秒总时长设计。所有时间段必须从 0 秒开始，连续且不重叠，按先后顺序排列，最后一个时间段必须准确结束于 ${durationSeconds} 秒；禁止时间倒置、区间交叉、时间断层或超过总时长。\n4. 镜头运动要克制、真实并服务于主体，不要凭空添加复杂运镜；同时明确固定机位、推近、横移、跟拍或轻微环绕等动作的起止时间。\n5. 如果有人物，正面或偏正面能看见眼睛时，必须表现出真人感：适当自然眨眼、视线轻微移动和真实聚焦变化，避免眼睛一直睁着、眼珠固定、空洞凝视和 AI 呆滞感。人物手部可见时，重点描述手指、手腕、手掌的自然动作、接触位置、发力方向和动作先后，避免手部畸形和穿模。\n6. 如果出现卷轴式挂画、卷筒挂画或挂画需要打开，必须明确写成沿轴向旋转的滚动展开，画布从卷筒中逐步释放；禁止滑动、平移、平铺或直接弹开。挂画、海报和其他平面元素必须保持原始宽高比、透视、边界和文字内容，不得拉伸变形。${PAINTING_WOOD_BAR_OUTPUT_RULE}\n7. ${subtitleRule}\n8. 画面要减少 AI 感，保持自然的动作惯性、真实材质、合理接触、柔和光影和生活化节奏，避免塑料感、过度磨皮、虚假高光、僵硬表情、异常肢体和过度电影化。\n${optionalRules ? `\n本次可选调整：\n${optionalRules}\n` : ''}${buildRequestedDialogueLock(additionalChange)}\n最终提示词必须以“生成指令”开头，明确写出总时长 ${durationSeconds} 秒，内容完整、具体、可直接复制使用；不要把分析过程写成空泛建议。`;
};
const SEEDANCE_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'] as const;
const SEEDANCE_RESOLUTIONS_2_0 = ['480p', '720p', '1080p', '4k'] as const;
const SEEDANCE_RESOLUTIONS_2_0_MINI = ['480p', '720p'] as const;
const SEEDANCE_RESOLUTIONS_2_5 = ['480p', '720p'] as const;
const MINIMAX_H3_RESOLUTIONS = ['768p'] as const;
const WAN3_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
const SEEDANCE_DURATIONS = Array.from({ length: 12 }, (_, index) => index + 4);
const SEEDANCE_DURATIONS_2_5 = Array.from({ length: 27 }, (_, index) => index + 4);
const WAN3_DURATIONS = Array.from({ length: 29 }, (_, index) => index + 2);
type SeedanceModelId = 'doubao-seedance-2-0-260128' | 'doubao-seedance-2-0-fast-260128' | 'doubao-seedance-2-0-mini-260615' | 'doubao-seedance-2-5-260628' | 'doubao-seedance-2-6-flash-261215' | 'MiniMax-H3' | 'wan3.0-video' | 'apimart-wan3.0-video';
function isMiniMaxModel(model: unknown): boolean {
  return model === 'MiniMax-H3';
}
// Temporarily retired; retain existing task playback, polling and library saving.
const VIDEO_DIRECT_PAINTING_ENABLED = false;
type SeedanceTaskMode = 'generate' | 'video-edit-painting';
type SeedanceResolution = '480p' | '720p' | '768p' | '1080p' | '4k';

interface SeedanceManualPreference {
  model: SeedanceModelId;
  resolution: SeedanceResolution;
  ratio: string;
  duration: number;
  generateAudio: boolean;
  watermark: boolean;
}
type ReverseMode = 'direct' | 'replace' | 'image' | 'painting';
type PaintingBatchStartOrder = 'group1' | 'group2' | 'group3' | 'group4' | 'group5' | 'random';

const PAINTING_BATCH_START_OPTIONS: Array<{ value: PaintingBatchStartOrder; label: string }> = [
  { value: 'group1', label: '从第1组开始' },
  { value: 'group2', label: '从第2组开始' },
  { value: 'group3', label: '从第3组开始' },
  { value: 'group4', label: '从第4组开始' },
  { value: 'group5', label: '从第5组开始（新增摆件方向）' },
  { value: 'random', label: '随机顺序' },
];

function createRandomPaintingDirectionOrder(count = 40): number[] {
  const directions = Array.from({ length: count }, (_, index) => index + 1);
  for (let index = directions.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [directions[index], directions[swapIndex]] = [directions[swapIndex], directions[index]];
  }
  return directions;
}

function parsePaintingBatchRequestedCount(value: string, max = 40): number | null {
  if (!value.trim()) return max;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : null;
}

interface ReverseSeedanceSyncSnapshot {
  folderTarget?: VideoFolderTarget;
  ornamentSize?: { widthCm: number; heightCm: number };
  mode: Exclude<ReverseMode, 'painting'>;
  referenceImages: SelectedCreativeMedia[];
  requestedDuration?: number;
  replacementProductType?: ReplacementProductType;
  additionalChange?: string;
  clipAudioMode?: ClipAudioMode;
}

type PaintingTaskSource = {
  productType?: PaintingProductType;
  prompt: string;
  directionNumber: number;
  variationRound: number;
  creativeSessionId?: string;
  imageHash?: string;
  paintingName?: string;
  paintingSubject?: string;
  uploadHistoryId?: number;
};
interface VideoTaskDraft extends SeedanceManualPreference {
  folderTarget?: VideoFolderTarget;
  prompt: string;
  dialogue: string[];
  audioMode: ClipAudioMode;
  audioSeconds: number | null;
  painting: PaintingTaskSource | null;
}

// Read the previous seven-day ornament record until the first general task is saved.
interface OrnamentReplacementDraft {
  prompt: string;
  duration: number;
  savedAt: number;
  referenceIds: { front?: number; back?: number; side?: number };
}

function loadOrnamentReplacementDraft(): OrnamentReplacementDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const draft = JSON.parse(window.localStorage.getItem(ORNAMENT_REPLACEMENT_DRAFT_KEY) || 'null');
    if (!draft || typeof draft.prompt !== 'string' || !draft.prompt.includes('【产品元素替换：ornament】')
      || !Number.isInteger(draft.duration) || !Number.isFinite(draft.savedAt)
      || Date.now() - draft.savedAt > 7 * 24 * 60 * 60 * 1000
      || !draft.referenceIds || typeof draft.referenceIds !== 'object') return null;
    return draft as OrnamentReplacementDraft;
  } catch {
    return null;
  }
}

const CLIP_AUDIO_DIRECTIVE_START = '【镜头截取音频要求】';
const CLIP_AUDIO_DIRECTIVE_END = '【/镜头截取音频要求】';

function appendClipAudioDirective(prompt: string, mode: ClipAudioMode, dialogueLines: string[]) {
  const cleanPrompt = prompt
    .replace(new RegExp(`\\n*${CLIP_AUDIO_DIRECTIVE_START}[\\s\\S]*?${CLIP_AUDIO_DIRECTIVE_END}`, 'g'), '')
    .trim();
  if (mode === 'none') return cleanPrompt;
  const instruction = mode === 'original'
    ? '最终视频必须使用 @音频1 作为完整成片音轨，@音频1 是人物说话内容的唯一依据。人物说话内容、语速、停顿、情绪和节奏完全以 @音频1 为准，人物口型与音频精准同步。忽略提示词其他位置可能残留的任何台词原文；屏幕字幕、标题、贴纸、横幅、说明文字、水印都只属于画面，禁止朗读。不得改写、重新配音、增删、补充或替换音频中的任何字。'
    : `仅参考 @音频1 中说话人的音色、音质和说话特征，不得复用其中原有台词。唯一允许说出的内容是用户指定原话：“${dialogueLines.join('；')}”。必须逐字使用该原话生成声音，不得增加、删减、改写或补全；忽略提示词其他位置可能残留的任何台词，屏幕字幕、标题、贴纸、横幅、说明文字、水印都只属于画面，禁止朗读。人物口型与新台词精准同步。`;
  return `${cleanPrompt}\n\n${CLIP_AUDIO_DIRECTIVE_START}\n${instruction}\n${CLIP_AUDIO_DIRECTIVE_END}`;
}

function getSeedanceModelLabel(model: SeedanceModelId) {
  if (model === 'MiniMax-H3') return 'MiniMax H3 试验版';
  if (model === 'apimart-wan3.0-video') return '万相3（第三方测试）';
  if (isWanVideoModel(model)) return '千问 Wan3.0 Video（官方）';
  if (model === SEEDANCE_2_6_FLASH_MODEL) return 'Seedance 2.6 Flash';
  if (model === 'doubao-seedance-2-5-260628') return 'Seedance 2.5 测试版';
  if (model === 'doubao-seedance-2-0-mini-260615') return 'Seedance 2.0 mini';
  if (model === 'doubao-seedance-2-0-fast-260128') return 'Seedance 2.0 Fast';
  return 'Seedance 2.0 稳定版';
}

function getSeedanceResolutions(model: SeedanceModelId) {
  if (model === 'MiniMax-H3') return MINIMAX_H3_RESOLUTIONS;
  if (isWanVideoModel(model)) return WAN3_RESOLUTIONS;
  if (model === 'doubao-seedance-2-5-260628') return SEEDANCE_RESOLUTIONS_2_5;
  if (model === SEEDANCE_2_6_FLASH_MODEL || model === 'doubao-seedance-2-0-mini-260615' || model === 'doubao-seedance-2-0-fast-260128') return SEEDANCE_RESOLUTIONS_2_0_MINI;
  return SEEDANCE_RESOLUTIONS_2_0;
}

function getDefaultSeedanceResolution(model: SeedanceModelId): SeedanceResolution {
  if (model === 'MiniMax-H3') return '768p';
  return '480p';
}

function isSeedanceModelId(value: unknown): value is SeedanceModelId {
  return [
    'doubao-seedance-2-0-260128',
    'doubao-seedance-2-5-260628',
    SEEDANCE_2_6_FLASH_MODEL,
    'wan3.0-video',
    'apimart-wan3.0-video',
  ].includes(String(value));
}

function loadSeedanceManualPreference(): SeedanceManualPreference {
  const fallback: SeedanceManualPreference = {
    model: 'doubao-seedance-2-0-260128',
    resolution: '480p',
    ratio: '9:16',
    duration: 5,
    generateAudio: false,
    watermark: false,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SEEDANCE_MANUAL_PREFERENCE_STORAGE_KEY) || '{}');
    const rawModel = parsed?.model === 'doubao-seedance-2-0-fast-260128' || parsed?.model === 'doubao-seedance-2-0-mini-260615'
      ? SEEDANCE_2_6_FLASH_MODEL
      : parsed?.model;
    if (!isSeedanceModelId(rawModel)) return fallback;
    const duration = Number(parsed?.duration);
    return {
      model: rawModel,
      // 每次进入创意创作页面始终默认 480P，不从历史缓存恢复 720P，除非用户当次手动切换。
      resolution: getDefaultSeedanceResolution(rawModel),
      ratio: SEEDANCE_RATIOS.includes(parsed?.ratio) ? parsed.ratio : fallback.ratio,
      duration: Number.isInteger(duration) && duration >= 2 && duration <= 30 ? duration : fallback.duration,
      generateAudio: typeof parsed?.generateAudio === 'boolean' ? parsed.generateAudio : fallback.generateAudio,
      watermark: typeof parsed?.watermark === 'boolean' ? parsed.watermark : fallback.watermark,
    };
  } catch {
    return fallback;
  }
}

function saveSeedanceManualPreference(preference: SeedanceManualPreference) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEDANCE_MANUAL_PREFERENCE_STORAGE_KEY, JSON.stringify(preference));
  } catch {
    // 浏览器禁用本地存储时，只保留当前页面内的选择。
  }
}

function getSeedanceHistoryModeLabel(item: SeedanceHistoryItem) {
  return item.taskMode === 'video-edit-painting' ? '2.5 视频编辑' : getSeedanceModelLabel(item.model);
}

function getSeedanceHistoryDurationLabel(item: SeedanceHistoryItem) {
  return item.taskMode === 'video-edit-painting' || item.duration === -1 ? '原视频时长' : `${item.duration} 秒`;
}

function getSeedanceHistoryRatioLabel(item: SeedanceHistoryItem) {
  return item.taskMode === 'video-edit-painting' ? '原视频比例' : item.ratio;
}

function buildVideoEditPaintingPrompt(target: string, adjustments: string) {
  const targetDescription = target.trim() || '原视频中出现的挂画或装饰画';
  const adjustmentText = adjustments.trim();
  return `视频编辑：自动识别 @视频1 中的${targetDescription}，并将其完整替换为 @图片1 中的目标挂画或装饰画。

严格保留 @视频1 的镜头角度、构图、人物姿态、手部动作、动作顺序、运镜、场景布局、光影、声音和整体节奏。除目标挂画以及下方明确写出的额外调整外，不得修改其他人物、道具和场景元素。

严格保持 @图片1 中挂画的画面内容、文字、颜色、宽高比例、挂轴、边框和材质，不得改字、拉伸、变形、模糊或重新设计。替换后的挂画必须逐帧自然跟随原视频中的透视、遮挡、手部接触、运动轨迹、光影和运动模糊，不能漂浮、穿模或与人物手部脱离。

${PAINTING_WOOD_BAR_RULE}

先逐帧识别原挂画在整个视频中的位置、形态、状态和变化过程，再让替换后的挂画严格复刻同样的状态与动作。原挂画静止时，替换后的挂画保持相同位置和静止状态；原挂画被拿起、移动、悬挂、卷起、展开、翻转或遮挡时，替换后的挂画必须复刻相同的动作轨迹、时间节奏、形态变化、手部接触和先后顺序。如果原挂画是卷轴结构并发生展开，必须按照原视频中的动作沿卷轴轴向旋转并滚动展开，禁止滑动展开、平铺、直接弹开或擅自增加原视频没有的动作。

如果人物仅为背影或侧面，必须保持原朝向，不得主动转向镜头，不得凭空生成清晰正脸。人物可见的手部动作必须自然、稳定并与挂画正确接触。整体保持真人实拍质感，减少 AI 感。

${adjustmentText ? `本次额外调整：${adjustmentText}` : '本次没有额外调整，除替换挂画外，其余内容严格保持原视频。'}`;
}

function readVideoDuration(file: File, existingPreviewUrl?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const shouldCreateUrl = !existingPreviewUrl;
    const previewUrl = existingPreviewUrl || URL.createObjectURL(file);
    const video = document.createElement('video');
    const cleanup = () => { if (shouldCreateUrl) URL.revokeObjectURL(previewUrl); };
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = video.duration;
      cleanup();
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error('无法读取原视频时长，请更换视频后重试。'));
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('无法读取原视频，请确认文件可以正常播放。'));
    };
    video.src = previewUrl;
  });
}

function createMessageId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function createSessionId() {
  return `creative_session_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function getSeedanceReferenceKind(file: File): SeedanceReferenceFile['kind'] | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}

function getSeedanceRatioLabel(ratio: string) {
  return ratio === 'adaptive' ? '智能比例' : ratio;
}

function isSeedanceTerminalStatus(status?: string) {
  const normalized = String(status || '').toLowerCase();
  return ['succeeded', 'success', 'completed', 'done', 'failed', 'error', 'cancelled', 'canceled', 'expired', 'creating', 'creation_interrupted'].includes(normalized);
}

function isSeedanceFailureStatus(status?: string) {
  const normalized = String(status || '').toLowerCase();
  return ['failed', 'error', 'cancelled', 'canceled', 'expired', 'creation_interrupted'].includes(normalized);
}

function getSeedanceStatusLabel(status?: string, hasVideo?: boolean) {
  if (hasVideo) return '生成完成';
  const normalized = String(status || '').toLowerCase();
  if (['queued', 'pending', 'created'].includes(normalized)) return '排队中';
  if (['running', 'processing', 'in_progress'].includes(normalized)) return '生成中';
  if (['succeeded', 'success', 'completed', 'done'].includes(normalized)) return '生成完成';
  if (['failed', 'error'].includes(normalized)) return '生成失败';
  if (['cancelled', 'canceled'].includes(normalized)) return '已取消';
  if (normalized === 'expired') return '已过期';
  if (normalized === 'creation_interrupted') return '提交待核实';
  if (normalized === 'creating') return '正在创建任务';
  return status || '等待查询';
}

function formatSeedanceWait(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  if (minutes <= 0) return `${remainder} 秒`;
  if (remainder === 0) return `${minutes} 分钟`;
  return `${minutes} 分 ${remainder} 秒`;
}

function formatElapsedDuration(seconds?: number) {
  if (!seconds || seconds <= 0) return '';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}小时${mins}分${secs}秒`;
  if (mins > 0) return `${mins}分${secs}秒`;
  return `${secs}秒`;
}

function getSeedanceElapsedSeconds(task: SeedanceTaskResult | null, nowMs = Date.now()) {
  if (!task) return 0;
  if (task.createdAt && task.createdAt > 0) {
    return Math.max(0, Math.floor(nowMs / 1000) - task.createdAt);
  }
  return 0;
}

function createWelcomeMessage(): Message {
  return {
    id: 'creative_welcome',
    role: 'assistant',
    type: 'text',
    content: '你好！我是您的创意助手。今天我能帮您进行头脑风暴或生成内容吗？',
    timestamp: new Date(),
  };
}

function getDefaultMessages() {
  return [createWelcomeMessage()];
}

function buildSessionTitle(messages: PersistedCreativeMessage[]) {
  const firstUserMessage = messages.find((message) => message.role === 'user' && message.content.trim());
  if (!firstUserMessage) {
    return '新会话';
  }

  const compact = firstUserMessage.content.replace(/\s+/g, ' ').trim();
  return compact.length > 18 ? `${compact.slice(0, 18)}...` : compact;
}

function serializeMessagesForStorage(messages: Message[]): PersistedCreativeMessage[] {
  return messages
    .filter((message) => message.type === 'text' && !message.pending && message.content.trim())
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      timestamp: message.timestamp.toISOString(),
    }));
}

function inflateSavedMessages(messages: PersistedCreativeMessage[]): Message[] {
  if (!messages.length) {
    return getDefaultMessages();
  }

  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    type: 'text',
    content: message.content,
    timestamp: new Date(message.timestamp),
  }));
}

function loadSavedCreativeSessions(): SavedCreativeSession[] {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(CREATIVE_SESSIONS_STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as SavedCreativeSession[];
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter((session) =>
        session &&
        typeof session.id === 'string' &&
        typeof session.title === 'string' &&
        typeof session.updatedAt === 'string' &&
        Array.isArray(session.messages)
      )
      .slice(0, MAX_SAVED_CREATIVE_SESSIONS);
  } catch {
    window.localStorage.removeItem(CREATIVE_SESSIONS_STORAGE_KEY);
    return [];
  }
}

function formatSessionTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toISODate(value: string | number | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatHistoryDate(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;

  const now = new Date();
  const today = toISODate(now);
  const yesterday = toISODate(new Date(now.getTime() - 86400000));

  if (dateString === today) return '今天';
  if (dateString === yesterday) return '昨天';

  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function getSeedanceHistoryByDate(items: SeedanceHistoryItem[]) {
  const groups = new Map<string, SeedanceHistoryItem[]>();
  items.forEach((item) => {
    const date = toISODate(item.savedAt);
    if (!date) return;
    const existing = groups.get(date) || [];
    existing.push(item);
    groups.set(date, existing);
  });
  groups.forEach((list) => {
    list.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  });
  return groups;
}

function getLast30Days(): { date: string; label: string; dayName: string; dayNumber: number }[] {
  const days: { date: string; label: string; dayName: string; dayNumber: number }[] = [];
  const dayNames = ['日', '一', '二', '三', '四', '五', '六'];
  const now = new Date();
  for (let i = 0; i < 30; i++) {
    const date = new Date(now.getTime() - i * 86400000);
    const dateString = toISODate(date);
    days.push({
      date: dateString,
      label: formatHistoryDate(dateString),
      dayName: dayNames[date.getDay()],
      dayNumber: date.getDate(),
    });
  }
  return days;
}

function isSeedanceVideoExpired(savedAt: string): boolean {
  const savedTime = new Date(savedAt).getTime();
  return Date.now() - savedTime > 24 * 60 * 60 * 1000;
}

function getSeedanceTaskTime(task: SeedanceTaskResult) {
  return task.createdAt && task.createdAt > 0 ? task.createdAt : Math.floor(Date.now() / 1000);
}

function formatSeedanceLibraryFileName(createdAt?: number) {
  const timestampMs = createdAt && createdAt > 1e12 ? createdAt : Number(createdAt || 0) * 1000;
  const date = new Date(timestampMs > 0 ? timestampMs : Date.now());
  const month = date.toLocaleString('zh-CN', { month: 'numeric', timeZone: 'Asia/Shanghai' });
  const day = date.toLocaleString('zh-CN', { day: 'numeric', timeZone: 'Asia/Shanghai' });
  const time = date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
    timeZone: 'Asia/Shanghai',
  });
  return `${month}${day} ${time}.mp4`;
}

function createSeedanceHistoryItem(
  task: SeedanceTaskResult,
  options: {
    prompt: string;
    model: SeedanceModelId;
    taskMode?: SeedanceTaskMode;
    resolution: SeedanceResolution;
    ratio: string;
    duration: number;
    generateAudio: boolean;
    watermark: boolean;
    elapsedSeconds?: number;
    directionNumber?: number;
    variationRound?: number;
    paintingImageHash?: string;
    paintingName?: string;
    paintingSubject?: string;
    folderTarget?: VideoFolderTarget;
    paintingUploadHistoryId?: number;
  }
): SeedanceHistoryItem {
  const createdAt = getSeedanceTaskTime(task);

  return {
    id: task.taskId || createMessageId('seedance_history'),
    taskId: task.taskId,
    model: options.model,
    taskMode: options.taskMode || 'generate',
    autoSave: options.taskMode === 'video-edit-painting' ? undefined : 'pending',
    prompt: options.prompt,
    status: task.status,
    videoUrl: task.videoUrl,
    createdAt,
    updatedAt: task.updatedAt,
    errorMessage: task.errorMessage,
    savedAt: new Date().toISOString(),
    resolution: options.resolution,
    ratio: options.ratio,
    duration: options.duration,
    generateAudio: options.generateAudio,
    watermark: options.watermark,
    elapsedSeconds: options.elapsedSeconds,
    directionNumber: options.directionNumber,
    variationRound: options.variationRound,
    paintingImageHash: options.paintingImageHash,
    paintingName: options.paintingName,
    paintingSubject: options.paintingSubject,
    folderTarget: options.folderTarget,
    paintingUploadHistoryId: options.paintingUploadHistoryId,
    isGood: false,
  };
}

function mergeSeedanceHistoryItem(
  previous: SeedanceHistoryItem[],
  item: SeedanceHistoryItem
) {
  const next = [
    item,
    ...previous.filter((historyItem) => historyItem.taskId !== item.taskId),
  ];
  return next
    .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
    .slice(0, MAX_SEEDANCE_HISTORY_ITEMS);
}

function compactStoredPaintingHistoryForQuota() {
  try {
    const raw = window.localStorage.getItem(PAINTING_HISTORY_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const seenAssets = new Set<string>();
    const compacted = parsed
      .filter((item) => item && typeof item === 'object')
      .filter((item) => {
        const assetKey = getPaintingProductType(item.profile) + ':' + (item.uploadHistoryId
          ? `upload:${item.uploadHistoryId}`
          : item.thumbnail
            ? `legacy:${String(item.thumbnail).slice(0, 160)}`
            : `record:${item.id}`);
        if (seenAssets.has(assetKey)) return false;
        seenAssets.add(assetKey);
        return true;
      })
      .slice(0, MAX_PAINTING_HISTORY_ITEMS)
      .map((item) => {
        if (!item.uploadHistoryId || !item.thumbnail) return item;
        const { thumbnail: _duplicateThumbnail, ...rest } = item;
        return rest;
      });
    window.localStorage.setItem(PAINTING_HISTORY_STORAGE_KEY, JSON.stringify(compacted));
  } catch {
    // 只做容量释放；失败时交给 Seedance 历史自身继续裁剪。
  }
}

function persistSeedanceHistorySafely(items: SeedanceHistoryItem[]): SeedanceHistoryItem[] {
  let candidates = items.slice(0, MAX_SEEDANCE_HISTORY_ITEMS);
  const tryWrite = () => {
    try {
      window.localStorage.setItem(SEEDANCE_HISTORY_STORAGE_KEY, JSON.stringify(candidates));
      return true;
    } catch {
      return false;
    }
  };

  if (tryWrite()) return candidates;
  compactStoredPaintingHistoryForQuota();
  if (tryWrite()) return candidates;

  // 容量仍不足时始终保留最新记录，分批丢弃最旧记录，绝不把异常抛给页面。
  while (candidates.length > 1) {
    candidates = candidates.slice(0, Math.max(1, candidates.length - 10));
    if (tryWrite()) return candidates;
  }

  // 最后只清理本模块自己的旧 Seedance 历史，并立即重写最新一条。
  try {
    window.localStorage.removeItem(SEEDANCE_HISTORY_STORAGE_KEY);
    candidates = items.slice(0, 1);
    if (tryWrite()) return candidates;
  } catch {
    // 浏览器完全禁用本地存储时，仅放弃持久化，不影响当前页面运行。
  }

  return [];
}

function loadSeedanceHistory() {
  if (typeof window === 'undefined') return [];

  try {
    const raw = window.localStorage.getItem(SEEDANCE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const maxAgeMs = SEEDANCE_HISTORY_MAX_AGE_MS;
    const now = Date.now();

    const filtered = parsed
      .filter((item): item is SeedanceHistoryItem => (
        item &&
        typeof item === 'object' &&
        typeof item.taskId === 'string' &&
        typeof item.prompt === 'string'
      ))
      .filter((item) => {
        const savedTime = new Date(item.savedAt).getTime();
        return now - savedTime < maxAgeMs;
      });

    const normalized = filtered
      .map((item) => ({
        ...item,
        // Records created before model switching were all Seedance 2.0.
        model: item.model === SEEDANCE_2_6_FLASH_MODEL || item.model === 'doubao-seedance-2-5-260628' || item.model === 'doubao-seedance-2-0-fast-260128' || item.model === 'doubao-seedance-2-0-mini-260615' || isMiniMaxModel(item.model) || isWanVideoModel(item.model)
          ? item.model as SeedanceModelId
          : 'doubao-seedance-2-0-260128' as SeedanceModelId,
        taskMode: item.taskMode === 'video-edit-painting'
          ? 'video-edit-painting' as SeedanceTaskMode
          : 'generate' as SeedanceTaskMode,
        status: item.status === 'creating' && (!item.taskId.startsWith('submit_') || now - Date.parse(item.savedAt) > 86_400_000)
          ? 'creation_interrupted' : item.status,
      }))
      .slice(0, MAX_SEEDANCE_HISTORY_ITEMS);
    if (filtered.length < parsed.length || normalized.some((item) => item.status === 'creation_interrupted')) {
      persistSeedanceHistorySafely(normalized);
    }
    return normalized;
  } catch {
    return [];
  }
}

function thumbnailDataUrlToFile(dataUrl: string, fileName: string): File | null {
  try {
    const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!match) return null;
    const bytes = window.atob(match[2]);
    const buffer = new Uint8Array(bytes.length);
    for (let index = 0; index < bytes.length; index += 1) {
      buffer[index] = bytes.charCodeAt(index);
    }
    return new File([buffer], fileName, { type: match[1] || 'image/jpeg' });
  } catch {
    return null;
  }
}

function loadPaintingHistory() {
  if (typeof window === 'undefined') return [];

  try {
    const raw = window.localStorage.getItem(PAINTING_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const maxAgeMs = PAINTING_HISTORY_MAX_AGE_MS;
    const now = Date.now();

    const filtered = parsed
      .filter((item): item is PaintingHistoryItem => (
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.savedAt === 'string' &&
        item.profile &&
        typeof item.profile === 'object'
      ))
      .filter((item) => {
        const savedTime = new Date(item.savedAt).getTime();
        return now - savedTime < maxAgeMs;
      })
      .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
      .slice(0, MAX_PAINTING_HISTORY_ITEMS);

    const seenAssets = new Set<string>();
    const compacted = filtered
      .filter((item) => {
        const assetKey = getPaintingProductType(item.profile) + ':' + (item.uploadHistoryId
          ? `upload:${item.uploadHistoryId}`
          : item.thumbnail
            ? `legacy:${item.thumbnail.slice(0, 160)}`
            : `record:${item.id}`);
        if (seenAssets.has(assetKey)) return false;
        seenAssets.add(assetKey);
        return true;
      })
      .map((item) => item.uploadHistoryId && item.thumbnail
        ? { ...item, thumbnail: undefined }
        : item);

    if (compacted.length < parsed.length || compacted.some((item, index) => item !== filtered[index])) {
      persistPaintingHistory(compacted);
    }

    return compacted;
  } catch {
    window.localStorage.removeItem(PAINTING_HISTORY_STORAGE_KEY);
    return [];
  }
}

function paintingProductTypeFromPrompt(prompt: string): PaintingProductType {
  return prompt.includes('【固定一体摆件物理锁定】') ? 'ornament' : prompt.includes('【PVC背胶贴画物理锁定】') ? 'sticker' : 'hanging';
}

function mergePaintingHistoryItem(previous: PaintingHistoryItem[], item: PaintingHistoryItem) {
  const next = [
    item,
    ...previous.filter((historyItem) => (
      historyItem.id !== item.id
      && (!item.uploadHistoryId || historyItem.uploadHistoryId !== item.uploadHistoryId || getPaintingProductType(historyItem.profile) !== getPaintingProductType(item.profile))
    )),
  ];
  return next
    .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
    .slice(0, MAX_PAINTING_HISTORY_ITEMS);
}

function persistPaintingHistory(items: PaintingHistoryItem[]) {
  if (typeof window === 'undefined') return;
  try {
    const compacted = items.map((item) => item.uploadHistoryId && item.thumbnail
      ? { ...item, thumbnail: undefined }
      : item);
    window.localStorage.setItem(PAINTING_HISTORY_STORAGE_KEY, JSON.stringify(compacted));
  } catch {
    // 浏览器禁止本地存储时，仍允许本次流程正常进行。
  }
}

function seedanceTaskToHistoryPatch(task: SeedanceTaskResult) {
  return {
    status: task.status,
    videoUrl: task.videoUrl,
    ...(task.createdAt ? { createdAt: task.createdAt } : {}),
    ...(task.updatedAt ? { updatedAt: task.updatedAt } : {}),
    ...(task.errorMessage ? { errorMessage: task.errorMessage } : {}),
    savedAt: new Date().toISOString(),
  };
}

function seedanceHistoryItemToTask(item: SeedanceHistoryItem): SeedanceTaskResult {
  return {
    ok: true,
    taskId: item.taskId,
    status: item.status,
    videoUrl: item.videoUrl,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    errorMessage: item.errorMessage,
    directionNumber: item.directionNumber,
    variationRound: item.variationRound,
    response: {
      id: item.taskId,
      status: item.status,
      content: item.videoUrl ? { video_url: item.videoUrl } : undefined,
    },
  };
}

function findLatestActiveSeedanceHistoryItem(items: SeedanceHistoryItem[]) {
  return items.find((item) => item.taskId && !item.videoUrl && !isSeedanceTerminalStatus(item.status)) || null;
}

function stripMarkdownMarks(value: string) {
  return value
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function renderInlineContent(value: string) {
  const parts = value.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g);

  return parts.map((part, index) => {
    if (!part) return null;

    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return (
        <strong key={index} className="font-bold text-slate-950">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={index} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[0.92em] font-semibold text-slate-700">
          {part.slice(1, -1)}
        </code>
      );
    }

    return part;
  });
}

function renderListItemContent(value: string) {
  const titleMatch = value.match(/^([^：:，,。；;]{2,18}[：:])\s*(.*)$/);

  if (!titleMatch) {
    return renderInlineContent(value);
  }

  return (
    <>
      <strong className="font-bold text-slate-950">{stripMarkdownMarks(titleMatch[1])}</strong>
      {titleMatch[2] ? renderInlineContent(titleMatch[2]) : null}
    </>
  );
}

function getInlineNumberedParts(block: string) {
  const markerPattern = /(\d{1,2}[.、]\s*|[一二三四五六七八九十]{1,3}[、.]\s*)/g;
  const matches = Array.from(block.matchAll(markerPattern));

  if (matches.length < 2) {
    return null;
  }

  const markers = matches.map((match) => {
    const raw = match[0];
    const start = match.index || 0;
    const marker = raw.trim();

    return {
      start,
      contentStart: start + raw.length,
      marker,
      isChinese: /^[一二三四五六七八九十]/.test(marker),
    };
  });
  const intro = block.slice(0, markers[0].start).trim();
  const items = markers
    .map((marker, index) => ({
      marker: marker.marker.replace(/\s+$/g, ''),
      isChinese: marker.isChinese,
      text: block.slice(marker.contentStart, markers[index + 1]?.start ?? block.length).trim(),
    }))
    .filter((item) => item.text);

  if (items.length < 2) {
    return null;
  }

  return { intro, items };
}

function renderAssistantMessageContent(content: string) {
  const normalized = content.replace(/\r\n/g, '\n').trim();

  if (!normalized) {
    return null;
  }

  let rawBlocks = normalized.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);

  // 合并相邻的中文序号段落，否则 split 后每个 block 只有一个序号，
  // getInlineNumberedParts 无法跨 block 匹配，导致中文序号内容变成一整段。
  const chineseNumberPattern = /^[一二三四五六七八九十]+[、.]\s*/;
  const mergedBlocks: string[] = [];
  for (const block of rawBlocks) {
    const lastBlock = mergedBlocks[mergedBlocks.length - 1];
    if (lastBlock && chineseNumberPattern.test(block)) {
      mergedBlocks[mergedBlocks.length - 1] = lastBlock + '\n' + block;
    } else {
      mergedBlocks.push(block);
    }
  }
  const blocks = mergedBlocks;

  return (
    <div className="creative-answer">
      {blocks.map((block, blockIndex) => {
        const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
        const firstLine = lines[0] || '';
        const orderedLines = lines.filter((line) => /^\d+[.、]\s+/.test(line));
        const unorderedLines = lines.filter((line) => /^[-*]\s+/.test(line));
        const inlineNumberedParts = getInlineNumberedParts(lines.join(' '));

        if (/^#{1,6}\s+/.test(firstLine)) {
          return (
            <div key={blockIndex} className="creative-answer-section">
              <h3>{renderInlineContent(stripMarkdownMarks(firstLine))}</h3>
              {lines.slice(1).map((line, lineIndex) => (
                <p key={lineIndex}>{renderInlineContent(line)}</p>
              ))}
            </div>
          );
        }

        if (/^[一二三四五六七八九十]+[、.]\s*/.test(firstLine) && lines.length === 1) {
          // 如果单行文本里包含多个中文序号，不要在这里提前返回，
          // 让后续 inlineNumberedParts / fallback 做分段卡片渲染。
          const chineseMarkerCount = (lines.join(' ').match(/[一二三四五六七八九十]{1,3}[、.]/g) || []).length;
          if (chineseMarkerCount < 2) {
            return <h3 key={blockIndex}>{renderInlineContent(stripMarkdownMarks(firstLine))}</h3>;
          }
        }

        if (inlineNumberedParts) {
          const hasChineseMarkers = inlineNumberedParts.items.some((item) => item.isChinese);

          return (
            <div key={blockIndex} className="creative-answer-section">
              {inlineNumberedParts.intro ? <p>{renderInlineContent(inlineNumberedParts.intro)}</p> : null}
              {hasChineseMarkers ? (
                <div className="creative-answer-numbered-sections">
                  {inlineNumberedParts.items.map((item, itemIndex) => {
                    const titleMatch = item.text.match(/^([^：:，,。；;]{2,18}[：:])\s*(.*)$/);
                    const titleText = titleMatch ? stripMarkdownMarks(titleMatch[1]) : '';
                    const bodyText = titleMatch ? titleMatch[2] : item.text;
                    return (
                      <section key={`${item.marker}-${itemIndex}`} className="creative-answer-item">
                        <div className="creative-answer-item-title">
                          {stripMarkdownMarks(item.marker)} {titleText}
                        </div>
                        <div className="creative-answer-item-body">
                          {renderInlineContent(bodyText)}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <ol className="creative-answer-split-list">
                  {inlineNumberedParts.items.map((item, itemIndex) => (
                    <li key={`${item.marker}-${itemIndex}`}>{renderListItemContent(item.text)}</li>
                  ))}
                </ol>
              )}
            </div>
          );
        }

        if (orderedLines.length === lines.length) {
          return (
            <ol key={blockIndex}>
              {lines.map((line, lineIndex) => (
                <li key={lineIndex}>{renderListItemContent(stripMarkdownMarks(line.replace(/^\d+[.、]\s+/, '')))}</li>
              ))}
            </ol>
          );
        }

        if (unorderedLines.length === lines.length) {
          return (
            <ul key={blockIndex}>
              {lines.map((line, lineIndex) => (
                <li key={lineIndex}>{renderInlineContent(line.replace(/^[-*]\s+/, ''))}</li>
              ))}
            </ul>
          );
        }

        const fallbackChinesePattern = /([一二三四五六七八九十]{1,3}[、.]\s*)/g;
        const fallbackMatches = Array.from(block.matchAll(fallbackChinesePattern));
        if (fallbackMatches.length >= 2) {
          const intro = block.slice(0, fallbackMatches[0].index || 0).trim();
          const parts = fallbackMatches.map((match, index) => {
            const start = match.index || 0;
            const end = fallbackMatches[index + 1]?.index ?? block.length;
            const partText = block.slice(start, end).trim();
            const markerMatch = partText.match(/^([一二三四五六七八九十]{1,3}[、.]\s*)/);
            const marker = markerMatch ? markerMatch[1].trim() : '';
            const content = partText.slice(marker.length).trim();
            const titleMatch = content.match(/^([^：:，,。；;]{2,18}[：:])\s*(.*)$/);
            const titleText = titleMatch ? stripMarkdownMarks(titleMatch[1]) : '';
            const bodyText = titleMatch ? titleMatch[2] : content;
            return { marker, titleText, bodyText };
          }).filter((p) => p.marker && p.bodyText);

          if (parts.length >= 2) {
            return (
              <div key={blockIndex} className="creative-answer-section">
                {intro ? <p>{renderInlineContent(intro)}</p> : null}
                <div className="creative-answer-numbered-sections">
                  {parts.map((part, partIndex) => (
                    <section key={partIndex} className="creative-answer-item">
                      <div className="creative-answer-item-title">
                        {part.marker} {part.titleText}
                      </div>
                      <div className="creative-answer-item-body">
                        {renderInlineContent(part.bodyText)}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            );
          }
        }

        return (
          <p key={blockIndex}>
            {renderInlineContent(lines.join('\n'))}
          </p>
        );
      })}
    </div>
  );
}

export default function CreativeCreationPage({ onBack, onNavigate, onSwitchToCopy, onSwitchToClip, onSwitchToVoiceTransfer, onSwitchToCopyTransfer, incomingClip, onIncomingClipConsumed, taskDestination }: CreativeCreationPageProps) {
  const initialSessionState = useMemo(() => {
    const sessions = loadSavedCreativeSessions();
    return {
      sessions,
      activeSessionId: sessions[0]?.id || createSessionId(),
      messages: sessions[0] ? inflateSavedMessages(sessions[0].messages) : getDefaultMessages(),
    };
  }, []);
  const [savedSessions, setSavedSessions] = useState<SavedCreativeSession[]>(initialSessionState.sessions);
  const [activeSessionId, setActiveSessionId] = useState(initialSessionState.activeSessionId);
  const [messages, setMessages] = useState<Message[]>(initialSessionState.messages);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [configReachable, setConfigReachable] = useState(true);
  const [arkApiConfigured, setArkApiConfigured] = useState(true);
  const [dashscopeApiConfigured, setDashscopeApiConfigured] = useState(true);
  const [seedanceApiConfigured, setSeedanceApiConfigured] = useState(true);
  const [minimaxApiConfigured, setMinimaxApiConfigured] = useState(true);
  const [apimartApiConfigured, setApimartApiConfigured] = useState(true);
  const [publicBaseUrlConfigured, setPublicBaseUrlConfigured] = useState(false);
  const [doubaoMultimodalModel, setDoubaoMultimodalModel] = useState('doubao-seed-2-1-pro-260628');
  const [qwenMultimodalModel, setQwenMultimodalModel] = useState('qwen3.8-max');
  const [reverseModel, setReverseModel] = useState<CreativeReverseModel>('doubao');
  const [selectedMedia, setSelectedMedia] = useState<SelectedCreativeMedia | null>(null);
  const [showPersonReplacement, setShowPersonReplacement] = useState(false);
  const [seedanceTaskMode, setSeedanceTaskMode] = useState<SeedanceTaskMode>('generate');
  const seedanceManualPreferenceRef = useRef<SeedanceManualPreference>(loadSeedanceManualPreference());
  const [seedanceModel, setSeedanceModel] = useState<SeedanceModelId>(() => seedanceManualPreferenceRef.current.model);
  const [seedancePrompt, setSeedancePrompt] = useState("");
  const [seedanceResolution, setSeedanceResolution] = useState<SeedanceResolution>(() => seedanceManualPreferenceRef.current.resolution);
  const [seedanceRatio, setSeedanceRatio] = useState(() => seedanceManualPreferenceRef.current.ratio);
  const [seedanceDuration, setSeedanceDuration] = useState(() => seedanceManualPreferenceRef.current.duration);
  const [seedanceGenerateAudio, setSeedanceGenerateAudio] = useState(() => seedanceManualPreferenceRef.current.generateAudio);
  const [seedanceWatermark, setSeedanceWatermark] = useState(() => seedanceManualPreferenceRef.current.watermark);
  const [seedanceReferences, setSeedanceReferences] = useState<SeedanceReferenceFile[]>([]);
  const [draftStore] = useState(() => {
    try { return createVideoDraftStore<VideoTaskDraft>(window.localStorage); }
    catch { return null; }
  });
  const [hasVideoDraft, setHasVideoDraft] = useState(() => Boolean(draftStore?.load() || loadOrnamentReplacementDraft()));
  const [restoringVideoDraft, setRestoringVideoDraft] = useState(false);
  const [syncRevision, setSyncRevision] = useState(0);
  const [clipAudioMode, setClipAudioMode] = useState<ClipAudioMode>('none');
  const [clipAudioDurationSeconds, setClipAudioDurationSeconds] = useState<number | null>(null);
  const [playingAudioReferenceId, setPlayingAudioReferenceId] = useState<string | null>(null);
  const [audioReferenceDurations, setAudioReferenceDurations] = useState<Record<string, number>>({});
  const [videoEditTarget, setVideoEditTarget] = useState('人物手中或场景中出现的原挂画/装饰画');
  const [videoEditAdjustments, setVideoEditAdjustments] = useState('');
  const [videoEditSourceDuration, setVideoEditSourceDuration] = useState<number | null>(null);
  const [isSeedanceLoading, setIsSeedanceLoading] = useState(false);
  const [isSeedancePolling, setIsSeedancePolling] = useState(false);
  const [seedanceError, setSeedanceError] = useState("");
  const [seedanceTask, setSeedanceTask] = useState<SeedanceTaskResult | null>(null);
  const [seedanceHistory, setSeedanceHistory] = useState<SeedanceHistoryItem[]>([]);
  const seedanceHistoryHydratedRef = useRef(false);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string>(() => toISODate(new Date()));
  const [showSeedanceSettings, setShowSeedanceSettings] = useState(false);
  const [materialConfirm, setMaterialConfirm] = useState<{
    audioOnly: boolean;
    detail: string;
    proceed: () => void;
  } | null>(null);
  const materialDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = materialDialog.current;
    if (!dialog || !materialConfirm) return;
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('[data-add-material]')?.focus();
    return () => dialog.close();
  }, [materialConfirm]);
  const [resolution720pConfirm, setResolution720pConfirm] = useState<{
    sceneLabel: string;
    detail?: string;
    onConfirm: () => void;
    onSwitchTo480p?: () => void;
  } | null>(null);
  const [seedanceClock, setSeedanceClock] = useState(Date.now());
  const [seedanceVideoModal, setSeedanceVideoModal] = useState(false);
  const [seedanceModalItem, setSeedanceModalItem] = useState<SeedanceHistoryItem | null>(null);
  const folderRequest = useRef(0);
  const folderContext = useRef<{prompt: string; target?: VideoFolderTarget; file?: File} | null>(null);
  const [seedanceLibrarySaveTarget, setSeedanceLibrarySaveTarget] = useState<SeedanceLibrarySaveTarget | null>(null);
  const [videoLibraryFolders, setVideoLibraryFolders] = useState<FolderOption[]>([]);
  const [selectedVideoLibraryFolder, setSelectedVideoLibraryFolder] = useState(loadLastVideoLibraryFolder);
  const [videoLibraryFolderChoiceSource, setVideoLibraryFolderChoiceSource] = useState<VideoLibraryFolderChoiceSource>('fallback');
  const [showVideoLibraryFolderChoices, setShowVideoLibraryFolderChoices] = useState(false);
  const [isVideoLibraryFolderLoading, setIsVideoLibraryFolderLoading] = useState(false);
  const [isSavingToVideoLibrary, setIsSavingToVideoLibrary] = useState(false);
  const [videoLibrarySaveError, setVideoLibrarySaveError] = useState('');
  const [videoLibrarySaveNotice, setVideoLibrarySaveNotice] = useState('');
  const [showAtMenu, setShowAtMenu] = useState(false);
  const [atMenuFilter, setAtMenuFilter] = useState("");
  const [atMenuSelectedIndex, setAtMenuSelectedIndex] = useState(0);
  const [reverseMode, setReverseMode] = useState<ReverseMode>('direct');
  const [paintingImage, setPaintingImage] = useState<SelectedCreativeMedia | null>(null);
  const [paintingUploadHistoryId, setPaintingUploadHistoryId] = useState<number | null>(null);
  const [ornamentReferences, setOrnamentReferences] = useState<Record<'side' | 'back', SelectedCreativeMedia | null>>({ side: null, back: null });
  const [ornamentReferenceHistoryIds, setOrnamentReferenceHistoryIds] = useState<Partial<Record<'side' | 'back', number>>>({});
  const [ornamentReferenceUploading, setOrnamentReferenceUploading] = useState(false);
  const ornamentSideInputRef = useRef<HTMLInputElement>(null);
  const ornamentBackInputRef = useRef<HTMLInputElement>(null);
  const [paintingUpperWoodImage, setPaintingUpperWoodImage] = useState<SelectedCreativeMedia | null>(null);
  const [paintingUpperWoodUploadHistoryId, setPaintingUpperWoodUploadHistoryId] = useState<number | null>(null);
  const [paintingLowerWoodImage, setPaintingLowerWoodImage] = useState<SelectedCreativeMedia | null>(null);
  const [paintingLowerWoodUploadHistoryId, setPaintingLowerWoodUploadHistoryId] = useState<number | null>(null);
  const [paintingProfile, setPaintingProfile] = useState<PaintingProfile | null>(null);
  const [paintingProductType, setPaintingProductType] = useState<PaintingProductType>('hanging');
  const [ornamentWidthCm, setOrnamentWidthCm] = useState(20);
  const [ornamentHeightCm, setOrnamentHeightCm] = useState(20);
  const [replacementOrnamentWidthCm, setReplacementOrnamentWidthCm] = useState(20);
  const [replacementOrnamentHeightCm, setReplacementOrnamentHeightCm] = useState(20);
  const [stickerWidthCm, setStickerWidthCm] = useState(180);
  const [stickerHeightCm, setStickerHeightCm] = useState(60);
  const isSticker = paintingProductType === 'sticker';
  const isOrnament = paintingProductType === 'ornament';
  const isHanging = paintingProductType === 'hanging';
  const [paintingPlan, setPaintingPlan] = useState<PaintingMaterialPlan>({
    count: 10,
    durationMin: 5,
    durationMax: 10,
    stylePreset: 'modern-minimal',
    newYearBaseStyle: 'modern-minimal',
    character: '',
    audio: '',
    ratio: '9:16',
    scene: '',
    extraRequirements: '',
  });
  const [paintingIdeas, setPaintingIdeas] = useState<PaintingIdeaSummary[]>([]);
  const [paintingIdeaBatchCache, setPaintingIdeaBatchCache] = useState<Record<string, PaintingIdeaSummary[]>>({});
  const [paintingSelectedIdea, setPaintingSelectedIdea] = useState<PaintingIdeaSummary | null>(null);
  const [paintingIdeaUsageCounts, setPaintingIdeaUsageCounts] = useState<Record<string, number>>({});
  const [paintingIdeaLastPrompts, setPaintingIdeaLastPrompts] = useState<Record<string, string>>({});
  const [paintingFrameworkBatch, setPaintingFrameworkBatch] = useState(0);
  const [paintingTotalBatches, setPaintingTotalBatches] = useState(4);
  const [paintingVariationRound, setPaintingVariationRound] = useState(0);
  const [paintingCreativeSessionId, setPaintingCreativeSessionId] = useState(() => generatePaintingRequestId('session'));
  const [paintingFullPrompt, setPaintingFullPrompt] = useState('');
  const [paintingLoading, setPaintingLoading] = useState<'idle' | 'analyze' | 'ideas' | 'prompt'>('idle');
  const [paintingHistoryRestoring, setPaintingHistoryRestoring] = useState(false);
  const [paintingHistory, setPaintingHistory] = useState<PaintingHistoryItem[]>([]);
  const [paintingError, setPaintingError] = useState('');
  const paintingFileInputRef = useRef<HTMLInputElement>(null);
  const paintingUpperWoodFileInputRef = useRef<HTMLInputElement>(null);
  const paintingLowerWoodFileInputRef = useRef<HTMLInputElement>(null);
  const paintingSeedanceSourceRef = useRef<PaintingTaskSource | null>(null);

  // 挂画全自动批量生成状态
  const [paintingBatchConfirmOpen, setPaintingBatchConfirmOpen] = useState(false);
  const [paintingBatchPreparing, setPaintingBatchPreparing] = useState(false);
  const [paintingBatchIdeas, setPaintingBatchIdeas] = useState<PaintingIdeaSummary[]>([]);
  const [paintingBatchOnlyUnused, setPaintingBatchOnlyUnused] = useState(true);
  const [paintingBatchFolder, setPaintingBatchFolder] = useState(loadLastVideoLibraryFolder);
  const [paintingBatchFolderId, setPaintingBatchFolderId] = useState<number | null>(null);
  const [paintingBatchFolderChoiceSource, setPaintingBatchFolderChoiceSource] = useState<VideoLibraryFolderChoiceSource>('fallback');
  const [showPaintingBatchFolderChoices, setShowPaintingBatchFolderChoices] = useState(false);
  const [paintingWanGenerateAudio, setPaintingWanGenerateAudio] = useState(false);
  const [paintingBatchModel, setPaintingBatchModel] = useState<string>(SEEDANCE_BATCH_MODEL);
  const [paintingBatchResolution, setPaintingBatchResolution] = useState<string>(SEEDANCE_BATCH_RESOLUTION);
  const paintingBatchPreferenceRef = useRef<Record<PaintingProductType, { model: string; resolution: string }>>({
    hanging: { model: SEEDANCE_BATCH_MODEL, resolution: SEEDANCE_BATCH_RESOLUTION },
    sticker: { model: 'wan3.0-video', resolution: '480p' },
    ornament: { model: SEEDANCE_BATCH_MODEL, resolution: SEEDANCE_BATCH_RESOLUTION },
  });
  const [paintingBatchStartOrder, setPaintingBatchStartOrder] = useState<PaintingBatchStartOrder>('group1');
  const [paintingBatchRequestedCount, setPaintingBatchRequestedCount] = useState('');
  const [paintingBatchRandomOrder, setPaintingBatchRandomOrder] = useState<number[]>(createRandomPaintingDirectionOrder);
  const [paintingBatchFolderList, setPaintingBatchFolderList] = useState<FolderOption[]>([]);
  const [paintingUsedDirections, setPaintingUsedDirections] = useState<number[]>([]);
  const [paintingBatchActiveRunId, setPaintingBatchActiveRunId] = useState<string | null>(null);
  const [paintingBatchDetail, setPaintingBatchDetail] = useState<PaintingBatchRunDetail | null>(null);
  const [paintingBatchRuns, setPaintingBatchRuns] = useState<PaintingBatchRun[]>([]);
  const [paintingBatchListError, setPaintingBatchListError] = useState('');
  const [paintingBatchDeletingRunId, setPaintingBatchDeletingRunId] = useState<string | null>(null);
  const [paintingBatchActionLoading, setPaintingBatchActionLoading] = useState<'pause' | 'resume' | 'stop' | null>(null);
  const [paintingBatchCreating, setPaintingBatchCreating] = useState(false);
  const paintingBatchPollVersion = useRef(0);
  const paintingBatchPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paintingBatchModuleRef = useRef<HTMLDivElement | null>(null);
  const paintingBatchScrollRequestedRef = useRef(false);
  const [paintingBatchClock, setPaintingBatchClock] = useState(Date.now());
  // 断点继续：创意方案实时工作缓存（不依赖 React setState 异步生效）+ 每个“轮次+批次”稳定的幂等请求编号。
  const paintingIdeaBatchCacheRef = useRef<Record<string, PaintingIdeaSummary[]>>({});
  const paintingIdeaClientRequestIdsRef = useRef<Record<string, string>>({});
  // 正式付费批次的创建幂等编号：同一次确认操作的所有重试复用，只有用户主动取消/改图/换轮/换方向才重新生成。
  const batchCreationRequestIdRef = useRef<string | null>(null);
  // 分阶段状态 + 断点继续错误。
  const [paintingBatchPrepareStage, setPaintingBatchPrepareStage] = useState('');
  const [paintingBatchPreparedBatches, setPaintingBatchPreparedBatches] = useState(0);
  const [paintingBatchPrepareFailed, setPaintingBatchPrepareFailed] = useState(false);
  const [paintingBatchPrepareError, setPaintingBatchPrepareError] = useState('');
  const [paintingBatchConfirming, setPaintingBatchConfirming] = useState(false);
  const [paintingBatchUnconfirmed, setPaintingBatchUnconfirmed] = useState(false);
  const [paintingBatchSubmitError, setPaintingBatchSubmitError] = useState('');
  const [replacementProductType, setReplacementProductType] = useState<ReplacementProductType>('hanging');
  const [replacementReferences, setReplacementReferences] = useState<Record<'side' | 'back', SelectedCreativeMedia | null>>({ side: null, back: null });
  const [replacementReferenceUploading, setReplacementReferenceUploading] = useState(false);
  const [ornamentHistoryTarget, setOrnamentHistoryTarget] = useState<'painting' | 'replacement'>('painting');
  const [replaceImage, setReplaceImage] = useState<SelectedCreativeMedia | null>(null);
  const [replaceTarget, setReplaceTarget] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [imageChoices, setImageChoices] = useState<ImageChoice[]>([]);
  const [imageToVideoAddPainting, setImageToVideoAddPainting] = useState(false);
  const [imageToVideoDuration, setImageToVideoDuration] = useState('');
  const [imageToVideoPainting, setImageToVideoPainting] = useState<SelectedCreativeMedia | null>(null);
  const [imageToVideoPaintingPlacement, setImageToVideoPaintingPlacement] = useState('');
  const [additionalChange, setAdditionalChange] = useState('');
  const [enableCharacterRemix, setEnableCharacterRemix] = useState(false);
  const [characterRemix, setCharacterRemix] = useState('');
  const [includeSubtitles, setIncludeSubtitles] = useState(false);
  const [additionalChangeHistory, setAdditionalChangeHistory] = useState<AdditionalChangeHistoryItem[]>([]);
  const [videoHistory, setVideoHistory] = useState<UploadHistoryPreviewItem[]>([]);
  const [imageHistory, setImageHistory] = useState<UploadHistoryPreviewItem[]>([]);
  const [ornamentImageHistory, setOrnamentImageHistory] = useState<Record<'side' | 'back', UploadHistoryPreviewItem[]>>({ side: [], back: [] });
  const videoHistoryRef = useRef<UploadHistoryPreviewItem[]>([]);
  const imageHistoryRef = useRef<UploadHistoryPreviewItem[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyModalKind, setHistoryModalKind] = useState<'video' | 'image-creative' | 'image-seedance' | 'video-edit-video' | 'video-edit-image' | 'ornament-side' | 'ornament-back'>('video');
  const [historyPreviewItem, setHistoryPreviewItem] = useState<HistoryPreviewItem | null>(null);
  const [historyVideoDurations, setHistoryVideoDurations] = useState<Record<number, number>>({});
  const [isUploadHistoryLoading, setIsUploadHistoryLoading] = useState(true);
  const uploadHistoryLoadedRef = useRef(false);
  const uploadHistoryLoadPromiseRef = useRef<Promise<void> | null>(null);
  const ownedHistoryPreviewUrlRef = useRef<string | null>(null);
  const hoverPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seedanceCostStats = getSeedanceCostStats();
  const currentSeedanceLibraryFolder = seedanceTask?.taskId
    ? seedanceHistory.find((item) => item.taskId === seedanceTask.taskId)?.libraryFolder || ''
    : '';
  const [notebookItems, setNotebookItems] = useState<NotebookItem[]>(loadNotebookItems);
  const [isNotebookOpen, setIsNotebookOpen] = useState(false);
  const [notebookDraft, setNotebookDraft] = useState("");
  const [copiedNotebookId, setCopiedNotebookId] = useState<string | null>(null);
  const [isAdditionalHistoryOpen, setIsAdditionalHistoryOpen] = useState(false);
  const [copiedAdditionalId, setCopiedAdditionalId] = useState<string | null>(null);
  const [additionalHistorySearch, setAdditionalHistorySearch] = useState("");
  const [seedancePromptHighlight, setSeedancePromptHighlight] = useState(false);
  const [isManualInputOpen, setIsManualInputOpen] = useState(false);
  const [showSearchReplaceModal, setShowSearchReplaceModal] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [replaceResult, setReplaceResult] = useState<string | null>(null);
  const [seedanceReplaceHighlight, setSeedanceReplaceHighlight] = useState<TextHighlightState | null>(null);
  const [isSeedancePromptEditing, setIsSeedancePromptEditing] = useState(false);
  // 台词只存文本本身，位置每次从当前提示词重新计算。
  // 元素替换存的是 text+ranges 快照、一改即清，两者语义不同所以分开存。
  const [seedanceDialogueLines, setSeedanceDialogueLines] = useState<string[]>([]);

  function clearSeedanceDialogueReview() {
    setSeedanceDialogueLines([]);
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const analysisScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);
  const imageToVideoPaintingInputRef = useRef<HTMLInputElement>(null);
  const seedanceFileInputRef = useRef<HTMLInputElement>(null);
  const ornamentRecoveryFrontInputRef = useRef<HTMLInputElement>(null);
  const ornamentRecoveryBackInputRef = useRef<HTMLInputElement>(null);
  const videoEditVideoInputRef = useRef<HTMLInputElement>(null);
  const videoEditImageInputRef = useRef<HTMLInputElement>(null);
  const seedanceSettingsRef = useRef<HTMLDivElement>(null);
  const seedancePanelRef = useRef<HTMLDivElement>(null);
  const seedanceTaskStatusRef = useRef<HTMLDivElement>(null);
  const paintingPlanRef = useRef<HTMLDivElement>(null);
  const paintingIdeasRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const seedancePromptRef = useRef<HTMLTextAreaElement>(null);
  const seedancePromptPreviewRef = useRef<HTMLDivElement>(null);
  const seedanceAudioPreviewRef = useRef<HTMLAudioElement>(null);
  const additionalChangeRef = useRef<HTMLTextAreaElement>(null);
  const videoEditTargetRef = useRef<HTMLTextAreaElement>(null);
  const videoEditAdjustmentsRef = useRef<HTMLTextAreaElement>(null);
  const notebookRef = useRef<HTMLDivElement>(null);
  const additionalHistoryRef = useRef<HTMLDivElement>(null);
  const autoSyncToSeedanceRef = useRef(false);
  const pendingReverseSeedanceSyncRef = useRef<ReverseSeedanceSyncSnapshot | null>(null);
  const replacementInputRevisionRef = useRef(0);
  const lastReplacementSyncedRef = useRef(false);
  const lastReplacementSyncSnapshotRef = useRef<ReverseSeedanceSyncSnapshot | null>(null);
  // 自动同步消费快照后，手动再次同步仍以当次提交的原话为准。
  const lastReverseDialogueInputRef = useRef('');
  const normalSeedanceSettingsRef = useRef({
    ...seedanceManualPreferenceRef.current,
  });
  const consumedIncomingClipTokenRef = useRef<number | null>(null);
  const [incomingEditClip, setIncomingEditClip] = useState<IncomingCreativeClip | null>(null);

  useEffect(() => {
    if (!incomingClip || consumedIncomingClipTokenRef.current === incomingClip.token) return;
    consumedIncomingClipTokenRef.current = incomingClip.token;
    if (!incomingClip.file.type.startsWith('video/')) {
      setRequestError('镜头截取结果不是有效的视频文件。');
      onIncomingClipConsumed?.();
      return;
    }
    if (incomingClip.mode === 'video-edit') {
      setIncomingEditClip(incomingClip);
      setShowPersonReplacement(true);
      onIncomingClipConsumed?.();
      return;
    }
    // 每次新剪裁片段都从干净的创作输入开始，同模式跳转也不能沿用上一款。
    lastReplacementSyncedRef.current = false;
    lastReplacementSyncSnapshotRef.current = null;
    pendingReverseSeedanceSyncRef.current = null;
    autoSyncToSeedanceRef.current = false;
    paintingSeedanceSourceRef.current = null;
    clearReplaceImage();
    setSeedancePrompt('');
    setSeedanceTaskMode('generate');
    if (incomingClip.mode === 'replace') {
      const productType = resolveClipProductType(incomingClip.productType, incomingClip.mode);
      setReplacementProductType(productType);
      setReplaceTarget(productType === 'generic' ? '' : `视频中的${replacementElementLabel(productType)}`);
      setReplaceWith(productType === 'generic' ? '' : `图片中的${replacementElementLabel(productType)}`);
    }
    switchReverseMode(incomingClip.mode);
    setClipAudioMode(incomingClip.audioMode);
    setClipAudioDurationSeconds(Number(incomingClip.audioDurationSeconds) > 0 ? Number(incomingClip.audioDurationSeconds) : null);
    const previewUrl = incomingClip.previewUrl;
    setSelectedMedia((previous) => {
      if (previous) URL.revokeObjectURL(previous.previewUrl);
      return {
        kind: 'video',
        file: incomingClip.file,
        previewUrl,
        fileName: incomingClip.file.name,
        serverMediaToken: incomingClip.serverMediaToken,
      };
    });
    // 镜头截取结果使用服务器令牌秒开创作页；历史视频在后台补存真实文件，
    // 不等待下载完成，也不保存用于满足模型附件要求的辅助图片。
    const historyPreviewUrl = `${previewUrl}${previewUrl.includes('?') ? '&' : '?'}direct=1`;
    void fetch(historyPreviewUrl, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new Error('截取视频历史文件读取失败');
        const blob = await response.blob();
        const historyFile = new File([blob], incomingClip.file.name, {
          type: blob.type || 'video/mp4',
          lastModified: Date.now(),
        });
        await saveUploadHistory(historyFile, 'video');
        await refreshUploadHistories();
      })
      .catch((error) => console.warn('[clip history] background save failed', error));
    setSeedanceReferences((previous) => {
      previous.forEach(reference => { if (reference.previewUrl) URL.revokeObjectURL(reference.previewUrl); });
      if (incomingClip.audioMode === 'none' || !incomingClip.audioFile || !incomingClip.requiredImageFile) return [];
      return [
        {
          id: createMessageId('clip_required_image'),
          kind: 'image',
          file: incomingClip.requiredImageFile,
          previewUrl: createMediaPreviewUrl(incomingClip.requiredImageFile),
          fileName: incomingClip.requiredImageFile.name,
          source: 'clip-required-image',
        },
        {
          id: createMessageId('clip_audio'),
          kind: 'audio',
          file: incomingClip.audioFile,
          previewUrl: createMediaPreviewUrl(incomingClip.audioFile),
          fileName: incomingClip.audioFile.name,
          source: 'clip-audio',
        },
      ];
    });
    if (incomingClip.audioMode !== 'none') {
      setSeedanceTaskMode('generate');
      setSeedanceGenerateAudio(true);
      if (!String(seedanceModel).startsWith('doubao-seedance-')) {
        setSeedanceModel('doubao-seedance-2-0-260128');
        setSeedanceResolution('480p');
      }
    }
    setRequestError('');
    onIncomingClipConsumed?.();
  }, [incomingClip?.token]);

  useEffect(() => {
    const pending = seedanceReferences.filter((reference) => (
      reference.kind === 'audio'
      && reference.previewUrl
      && !audioReferenceDurations[reference.id]
    ));
    if (pending.length === 0) return;
    const probes = pending.map((reference) => {
      const audio = document.createElement('audio');
      const onLoaded = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setAudioReferenceDurations((previous) => ({ ...previous, [reference.id]: audio.duration }));
        }
        audio.removeAttribute('src');
      };
      audio.preload = 'metadata';
      audio.addEventListener('loadedmetadata', onLoaded, { once: true });
      audio.src = reference.previewUrl || '';
      return audio;
    });
    return () => probes.forEach((audio) => {
      audio.removeAttribute('src');
      audio.load();
    });
  }, [seedanceReferences, audioReferenceDurations]);

  function stopSeedanceAudioPreview(reset = true) {
    const player = seedanceAudioPreviewRef.current;
    if (player) {
      player.pause();
      if (reset) player.currentTime = 0;
    }
    setPlayingAudioReferenceId(null);
  }

  function playSeedanceAudioPreview(reference: SeedanceReferenceFile, restart = true) {
    if (reference.kind !== 'audio' || !reference.previewUrl) return;
    const player = seedanceAudioPreviewRef.current;
    if (!player) return;
    if (player.src !== reference.previewUrl) player.src = reference.previewUrl;
    if (restart) player.currentTime = 0;
    void player.play().then(() => setPlayingAudioReferenceId(reference.id)).catch(() => {
      setPlayingAudioReferenceId(null);
    });
  }

  function toggleSeedanceAudioPreview(reference: SeedanceReferenceFile) {
    if (playingAudioReferenceId === reference.id) {
      stopSeedanceAudioPreview(false);
      return;
    }
    playSeedanceAudioPreview(reference);
  }

  function rememberManualSeedancePreference(patch: Partial<SeedanceManualPreference>) {
    const preference = { ...seedanceManualPreferenceRef.current, ...patch };
    seedanceManualPreferenceRef.current = preference;
    normalSeedanceSettingsRef.current = { ...normalSeedanceSettingsRef.current, ...patch };
    saveSeedanceManualPreference(preference);
  }

  const filteredAdditionalChangeHistory = useMemo(() => {
    const keyword = additionalHistorySearch.trim().toLowerCase();
    return additionalChangeHistory
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !keyword || item.text.toLowerCase().includes(keyword));
  }, [additionalChangeHistory, additionalHistorySearch]);

  function scrollToRef(ref: RefObject<HTMLElement | null>) {
    requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  useEffect(() => {
    const textarea = additionalChangeRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [additionalChange]);

  useEffect(() => {
    const textareas = [videoEditTargetRef.current, videoEditAdjustmentsRef.current];
    textareas.forEach((textarea) => {
      if (!textarea) return;
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.max(40, textarea.scrollHeight)}px`;
    });
  }, [videoEditTarget, videoEditAdjustments, seedanceTaskMode]);

  useEffect(() => {
    if (seedanceReplaceHighlight && seedanceReplaceHighlight.text !== seedancePrompt) {
      setSeedanceReplaceHighlight(null);
    }
  }, [seedancePrompt, seedanceReplaceHighlight]);

  useEffect(() => {
    if (!seedancePrompt.trim()) clearSeedanceDialogueReview();
  }, [seedancePrompt]);

  // 查看状态直接渲染带标记的正文；编辑状态只保留原生 textarea。
  // 两者不叠加，局部高亮不会再干扰光标、输入法、换行或滚动。
  const matchedSeedanceDialogueLines = useMemo(() => {
    if (seedanceDialogueLines.length === 0 || !seedancePrompt) return [];
    return [...new Set(
      findDialogueOccurrencesInFinalPrompt(seedancePrompt, seedanceDialogueLines).map(({ line }) => line),
    )];
  }, [seedanceDialogueLines, seedancePrompt]);
  const unmatchedSeedanceDialogueLines = useMemo(() => {
    const matched = new Set(matchedSeedanceDialogueLines);
    return [...new Set(seedanceDialogueLines.filter((line) => !matched.has(line)))];
  }, [matchedSeedanceDialogueLines, seedanceDialogueLines]);

  const seedancePromptPreviewHighlight = useMemo<TextHighlightState>(() => {
    const ranges: TextHighlightState['ranges'] = [];
    if (seedanceReplaceHighlight?.text === seedancePrompt) ranges.push(...seedanceReplaceHighlight.ranges);
    ranges.push(...findDialogueOccurrencesInFinalPrompt(seedancePrompt, seedanceDialogueLines)
      .map(({ start, end }) => ({ start, end, tone: 'dialogue' as const })));
    ranges.sort((left, right) => left.start - right.start || right.end - left.end);
    const nonOverlapping: TextHighlightState['ranges'] = [];
    for (const range of ranges) {
      const previous = nonOverlapping[nonOverlapping.length - 1];
      if (previous && range.start < previous.end) continue;
      nonOverlapping.push(range);
    }
    return { text: seedancePrompt, ranges: nonOverlapping };
  }, [seedanceDialogueLines, seedancePrompt, seedanceReplaceHighlight]);

  const showSeedancePromptPreview = seedanceTaskMode === 'generate'
    && seedanceDialogueLines.length > 0
    && !isSeedancePromptEditing;
  const canRemoveSeedanceDialogue = seedanceTaskMode === 'generate'
    && clipAudioMode === 'none'
    && !seedanceReferences.some((reference) => reference.kind === 'audio')
    && !isMiniMaxModel(seedanceModel)
    && !seedancePrompt.includes('【本条视频静音要求】')
    && /(?:台词|对白|旁白|口播|配音|说话|说出|说道|开口说)/.test(seedancePrompt);

  useEffect(() => {
    if (!showSeedancePromptPreview) return;
    requestAnimationFrame(() => {
      const preview = seedancePromptPreviewRef.current;
      const dialogue = preview?.querySelector<HTMLElement>('[data-dialogue-highlight="true"]');
      if (preview && dialogue) preview.scrollTop = Math.max(0, dialogue.offsetTop - preview.clientHeight / 3);
    });
  }, [showSeedancePromptPreview, seedancePrompt]);

  function scrollAnalysisToBottom() {
    requestAnimationFrame(() => {
      if (analysisScrollRef.current) {
        analysisScrollRef.current.scrollTop = analysisScrollRef.current.scrollHeight;
      }
    });
  }

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(CREATIVE_SESSIONS_STORAGE_KEY, JSON.stringify(savedSessions));
    } catch {
      // 对话历史空间不足不能影响视频任务页面继续运行。
    }
  }, [savedSessions]);

  useEffect(() => {
    scrollAnalysisToBottom();
  }, [messages.length]);

  async function refreshUploadHistories() {
    const knownReferences = loadPaintingHistory().flatMap(item => Object.entries(item.ornamentReferenceHistoryIds || {}));
    for (const [kind, id] of knownReferences) {
      if (id && (kind === 'side' || kind === 'back')) await classifyUploadHistory(id, `ornament-${kind}`);
    }
    const [videos, images, sideImages, backImages] = await Promise.all([
      loadUploadHistorySummaries('video'),
      loadUploadHistorySummaries('image'),
      loadUploadHistorySummaries('image', 'ornament-side'),
      loadUploadHistorySummaries('image', 'ornament-back'),
    ]);

    setVideoHistory((previous) => {
      previous.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return videos.map((item) => ({
        id: item.id,
        name: item.name,
        timestamp: item.timestamp,
        previewUrl: item.previewBlob ? URL.createObjectURL(item.previewBlob) : '',
        duration: item.duration,
      }));
    });
    setHistoryVideoDurations((previous) => {
      const next = { ...previous };
      videos.forEach((item) => {
        if (Number.isFinite(item.duration) && item.duration && item.duration > 0) {
          next[item.id] = item.duration;
        }
      });
      return next;
    });
    setImageHistory((previous) => {
      previous.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return images.map((item) => ({
        id: item.id,
        name: item.name,
        timestamp: item.timestamp,
        previewUrl: item.previewBlob ? URL.createObjectURL(item.previewBlob) : '',
      }));
    });
    setOrnamentImageHistory(previous => {
      Object.values(previous).flat().forEach(item => URL.revokeObjectURL(item.previewUrl));
      const previews = (items: typeof sideImages) => items.map(item => ({ id: item.id, name: item.name, timestamp: item.timestamp, previewUrl: item.previewBlob ? URL.createObjectURL(item.previewBlob) : '' }));
      return { side: previews(sideImages), back: previews(backImages) };
    });
    uploadHistoryLoadedRef.current = true;
  }

  function ensureUploadHistoriesLoaded() {
    if (uploadHistoryLoadedRef.current) return Promise.resolve();
    if (uploadHistoryLoadPromiseRef.current) return uploadHistoryLoadPromiseRef.current;

    setIsUploadHistoryLoading(true);
    const loadingPromise = refreshUploadHistories()
      .catch(() => undefined)
      .finally(() => {
        setIsUploadHistoryLoading(false);
        uploadHistoryLoadPromiseRef.current = null;
      });
    uploadHistoryLoadPromiseRef.current = loadingPromise;
    return loadingPromise;
  }

  useEffect(() => {
    void ensureUploadHistoriesLoaded();
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ADDITIONAL_CHANGE_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const normalized = persistAdditionalChangeHistory(parsed);
        setAdditionalChangeHistory(normalized);
      }
    } catch {
      // ignore parse errors
    }

  }, []);

  useEffect(() => {
    if (showHistoryModal) void ensureUploadHistoriesLoaded();
  }, [showHistoryModal]);

  useEffect(() => {
    replacementInputRevisionRef.current += 1;
    const hadReplacementSync = lastReplacementSyncedRef.current;
    lastReplacementSyncSnapshotRef.current = null;
    if (pendingReverseSeedanceSyncRef.current?.mode === 'replace') pendingReverseSeedanceSyncRef.current = null;
    setSeedancePrompt(previous => hadReplacementSync || previous.includes('【产品元素替换：') ? '' : previous);
    setSeedanceReferences(previous => {
      // 当前替换输入变化后，旧参考图必须重新分析再同步。
      if (!lastReplacementSyncedRef.current) return previous;
      previous.forEach(item => URL.revokeObjectURL(item.previewUrl));
      lastReplacementSyncedRef.current = false;
      return [];
    });
  }, [selectedMedia, replaceImage, replacementReferences, replacementProductType, replacementOrnamentWidthCm, replacementOrnamentHeightCm]);

  useEffect(() => () => {
    Object.values(ornamentImageHistory).flat().forEach(item => URL.revokeObjectURL(item.previewUrl));
  }, [ornamentImageHistory]);

  useEffect(() => {
    videoHistoryRef.current = videoHistory;
  }, [videoHistory]);

  useEffect(() => {
    imageHistoryRef.current = imageHistory;
  }, [imageHistory]);

  useEffect(() => {
    if (!showHistoryModal) {
      setHistoryPreviewItem(null);
    }
  }, [showHistoryModal]);

  useEffect(() => {
    const ownedUrl = historyPreviewItem?.ownedPreviewUrl ? historyPreviewItem.previewUrl : null;
    if (ownedHistoryPreviewUrlRef.current && ownedHistoryPreviewUrlRef.current !== ownedUrl) {
      URL.revokeObjectURL(ownedHistoryPreviewUrlRef.current);
    }
    ownedHistoryPreviewUrlRef.current = ownedUrl;
    return () => {
      if (ownedHistoryPreviewUrlRef.current) {
        URL.revokeObjectURL(ownedHistoryPreviewUrlRef.current);
        ownedHistoryPreviewUrlRef.current = null;
      }
    };
  }, [historyPreviewItem]);

  useEffect(() => {
    return () => {
      videoHistoryRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      imageHistoryRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  useEffect(() => {
    const recovery = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      pruneVideoReceipts(SEEDANCE_HISTORY_MAX_AGE_MS);
      const history = loadSeedanceHistory();
      seedanceHistoryHydratedRef.current = true;
      if (!cancelled) setSeedanceHistory(history);
      for (const item of history) {
        if (Date.now() - Date.parse(item.savedAt) > 86_400_000 || !/^submit_[a-f0-9]{32}$/.test(item.taskId) || !['creating','creation_interrupted'].includes(item.status || '')) continue;
        void waitVideoReceipt(item.taskId.slice(7), recovery.signal).then(async response => {
          const data = await response.json();
          if (cancelled) return;
          if (!response.ok || !data.taskId) {
            setSeedanceHistory(prev => prev.map(row => row.taskId === item.taskId
              ? {...row, status: data.uncertain ? 'creation_interrupted' : 'failed', errorMessage: data.error} : row));
            return;
          }
          const restored = {...item, id:data.taskId, taskId:data.taskId, status:'queued', errorMessage:undefined};
          setSeedanceHistory(prev => prev.map(row => row.taskId === item.taskId ? restored : row));
          const task = seedanceHistoryItemToTask(restored);
          observeVideoActivity(task, true);
          setSeedanceTask(prev => !prev || prev.taskId === item.taskId ? task : prev);
        }).catch(() => {
          if (!cancelled) setSeedanceHistory(prev => prev.map(row => row.taskId === item.taskId
            ? {...row, status:'creation_interrupted', errorMessage:'请核对提交记录，避免重复计费'} : row));
        });
      }
    }, 0);

    return () => {
      recovery.abort();
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const history = loadPaintingHistory();
      if (!cancelled) setPaintingHistory(history);
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (!seedanceHistoryHydratedRef.current) return;

    const persisted = persistSeedanceHistorySafely(seedanceHistory);
    if (persisted.length !== seedanceHistory.length) {
      setSeedanceHistory(persisted);
      setSeedanceError('浏览器历史空间接近上限，系统已自动清理最旧的视频记录，当前任务不受影响。');
    }
  }, [seedanceHistory]);

  useEffect(() => {
    if (seedanceTask?.taskId) return;
    const activeItem = findLatestActiveSeedanceHistoryItem(seedanceHistory);
    if (!activeItem) return;

    setSeedanceTask(seedanceHistoryItemToTask(activeItem));
    setSeedanceTaskMode(activeItem.taskMode || 'generate');
    setSeedanceModel(activeItem.model);
    folderContext.current = { prompt: activeItem.prompt.trim(), target: activeItem.folderTarget };
    setSeedancePrompt(activeItem.prompt);
    clearSeedanceDialogueReview();
    setSeedanceRatio(activeItem.ratio);
    setSeedanceDuration(activeItem.duration);
    setSeedanceGenerateAudio(activeItem.generateAudio);
    setSeedanceWatermark(activeItem.watermark);
  }, [seedanceHistory, seedanceTask?.taskId]);

  useEffect(() => {
    if (selectedHistoryDate) return;
    const grouped = getSeedanceHistoryByDate(seedanceHistory);
    const firstDate = Array.from(grouped.keys())[0];
    if (firstDate) {
      setSelectedHistoryDate(firstDate);
    }
  }, [seedanceHistory, selectedHistoryDate]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    saveNotebookItems(notebookItems);
  }, [notebookItems]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!showAtMenu) return;
      const target = event.target as HTMLElement;
      if (seedancePromptRef.current && seedancePromptRef.current.contains(target)) return;
      const menuEl = seedancePromptRef.current?.parentElement?.querySelector('[data-at-menu]');
      if (menuEl && menuEl.contains(target)) return;
      setShowAtMenu(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAtMenu]);

  useEffect(() => {
    function handleNotebookClickOutside(event: MouseEvent) {
      if (!isNotebookOpen) return;
      const target = event.target as HTMLElement;
      if (notebookRef.current && notebookRef.current.contains(target)) return;
      if (notebookDraft.trim()) {
        addNotebookItem();
      }
      setIsNotebookOpen(false);
    }
    document.addEventListener('mousedown', handleNotebookClickOutside);
    return () => document.removeEventListener('mousedown', handleNotebookClickOutside);
  }, [isNotebookOpen, notebookDraft]);

  useEffect(() => {
    function handleAdditionalHistoryClickOutside(event: MouseEvent) {
      if (!isAdditionalHistoryOpen) return;
      const target = event.target as HTMLElement;
      if (additionalHistoryRef.current && additionalHistoryRef.current.contains(target)) return;
      setIsAdditionalHistoryOpen(false);
    }
    document.addEventListener('mousedown', handleAdditionalHistoryClickOutside);
    return () => document.removeEventListener('mousedown', handleAdditionalHistoryClickOutside);
  }, [isAdditionalHistoryOpen]);

  useEffect(() => {
    let cancelled = false;

    async function loadConfig() {
      const status = await getCreativeConfigStatus();
      if (cancelled) return;
      setConfigReachable(status.reachable);
      setArkApiConfigured(status.arkApiKey);
      setDashscopeApiConfigured(status.dashscopeApiKey);
      setSeedanceApiConfigured(status.seedanceApiKey);
      setMinimaxApiConfigured(status.minimaxApiKey);
      setApimartApiConfigured(status.gptImageApiKey);
      setPublicBaseUrlConfigured(status.publicBaseUrl);
      setDoubaoMultimodalModel(status.doubaoMultimodalModel || '');
      setQwenMultimodalModel(status.qwenMultimodalModel || 'qwen3.8-max');
    }

    loadConfig();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!showSeedanceSettings) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (seedanceSettingsRef.current?.contains(target)) return;
      setShowSeedanceSettings(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setShowSeedanceSettings(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSeedanceSettings]);

  useEffect(() => {
    if (!seedanceVideoModal) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSeedanceVideoModal(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [seedanceVideoModal]);

  useEffect(() => {
    const taskId = seedanceTask?.taskId;
    if (!taskId || seedanceTask?.videoUrl || isSeedanceTerminalStatus(seedanceTask?.status)) {
      return;
    }

    let cancelled = false;
    let timer: number | undefined;

    async function pollTask() {
      setIsSeedancePolling(true);
      try {
        const nextTask = await querySeedanceTask(taskId);
        if (cancelled) return;
        updateSeedanceHistoryTask(nextTask);

        setSeedanceTask((previous) =>
          previous?.taskId === taskId
            ? {
                ...previous,
                ...nextTask,
                createdAt: nextTask.createdAt || previous.createdAt,
              }
            : previous
        );

        if (nextTask.videoUrl || isSeedanceTerminalStatus(nextTask.status)) {
          return;
        }
      } catch (error) {
        if (!cancelled) {
          setSeedanceError(error instanceof Error ? error.message : 'Seedance 查询任务失败');
        }
      } finally {
        if (!cancelled) {
          setIsSeedancePolling(false);
        }
      }

      if (!cancelled) {
        timer = window.setTimeout(pollTask, SEEDANCE_POLL_INTERVAL_MS);
      }
    }

    timer = window.setTimeout(pollTask, 1500);

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [seedanceTask?.taskId, seedanceTask?.status, seedanceTask?.videoUrl]);

  useEffect(() => {
    if (!seedanceTask?.taskId || seedanceTask.videoUrl || isSeedanceTerminalStatus(seedanceTask.status)) {
      return;
    }

    const timer = window.setInterval(() => setSeedanceClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [seedanceTask?.taskId, seedanceTask?.status, seedanceTask?.videoUrl]);

  // 批量生成运行中每秒刷新计时，用于显示「已运行多久」。
  useEffect(() => {
    const status = paintingBatchDetail?.run.status;
    if (!status || PAINTING_BATCH_TERMINAL_STATUSES.includes(status)) {
      return;
    }
    setPaintingBatchClock(Date.now());
    const timer = window.setInterval(() => setPaintingBatchClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [paintingBatchDetail?.run.status]);

  // 点击「确认生成」创建批次后，自动下滑到全自动批量生成模块。
  useEffect(() => {
    if (paintingBatchScrollRequestedRef.current && paintingBatchDetail && paintingBatchModuleRef.current) {
      paintingBatchScrollRequestedRef.current = false;
      window.setTimeout(() => {
        paintingBatchModuleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  }, [paintingBatchDetail]);

  // 图片 / 方案 / 轮次 / 方向集合发生变化后，废弃旧创建幂等编号，避免把新批次错误恢复到旧批次。
  useEffect(() => {
    batchCreationRequestIdRef.current = null;
  }, [paintingImage, ornamentReferences, paintingUpperWoodImage, paintingLowerWoodImage, paintingVariationRound, paintingBatchOnlyUnused, paintingPlan, paintingBatchIdeas, paintingBatchStartOrder, paintingBatchRequestedCount, paintingBatchRandomOrder]);

  useEffect(() => {
    const persistedMessages = serializeMessagesForStorage(messages);

    setSavedSessions((previous) => {
      const existingSession = previous.find((session) => session.id === activeSessionId) || null;
      const filtered = previous.filter((session) => session.id !== activeSessionId);

      if (persistedMessages.length <= 1) {
        return filtered;
      }

      const nextSession: SavedCreativeSession = {
        id: activeSessionId,
        title: existingSession?.customTitle ? existingSession.title : buildSessionTitle(persistedMessages),
        updatedAt: new Date().toISOString(),
        messages: persistedMessages,
        customTitle: existingSession?.customTitle === true,
      };

      return [nextSession, ...filtered]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, MAX_SAVED_CREATIVE_SESSIONS);
    });
  }, [activeSessionId, messages]);

  function updateMessage(messageId: string, updater: (message: Message) => Message) {
    setMessages((previous) =>
      previous.map((message) => (message.id === messageId ? updater(message) : message))
    );
  }

  function handleCreateNewSession() {
    lastReverseDialogueInputRef.current = '';
    pendingReverseSeedanceSyncRef.current = null;
    resetClipAudioState();
    if (selectedMedia) {
      URL.revokeObjectURL(selectedMedia.previewUrl);
    }

    setSelectedMedia(null);
    setInput("");
    setEditingSessionId(null);
    setEditingTitle("");
    setRequestError("");
    setIsLoading(false);
    setIsSeedancePolling(false);
    setSeedancePrompt("");
    setSeedanceReplaceHighlight(null);
    setSeedanceError("");
    setSeedanceTask(null);
    setSeedanceReferences((previous) => {
      previous.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
    setActiveSessionId(createSessionId());
    setMessages(getDefaultMessages());

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleSwitchSession(sessionId: string) {
    if (sessionId === activeSessionId) {
      return;
    }

    const targetSession = savedSessions.find((session) => session.id === sessionId);
    if (!targetSession) {
      return;
    }
    lastReverseDialogueInputRef.current = '';
    pendingReverseSeedanceSyncRef.current = null;
    resetClipAudioState();

    if (selectedMedia) {
      URL.revokeObjectURL(selectedMedia.previewUrl);
    }

    setSelectedMedia(null);
    setInput("");
    setEditingSessionId(null);
    setEditingTitle("");
    setRequestError("");
    setIsLoading(false);
    setIsSeedancePolling(false);
    setSeedancePrompt("");
    setSeedanceReplaceHighlight(null);
    setSeedanceError("");
    setSeedanceTask(null);
    setSeedanceReferences((previous) => {
      previous.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
    setActiveSessionId(sessionId);
    setMessages(inflateSavedMessages(targetSession.messages));

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    scrollAnalysisToBottom();
  }

  function handleStartRenameSession() {
    const currentSession = savedSessions.find((session) => session.id === activeSessionId);
    if (!currentSession) {
      return;
    }

    setEditingSessionId(currentSession.id);
    setEditingTitle(currentSession.title);
  }

  function handleSaveSessionTitle() {
    const nextTitle = editingTitle.trim();
    if (!editingSessionId || !nextTitle) {
      setEditingSessionId(null);
      setEditingTitle("");
      return;
    }

    setSavedSessions((previous) =>
      previous.map((session) =>
        session.id === editingSessionId
          ? {
              ...session,
              title: nextTitle,
              customTitle: true,
              updatedAt: session.id === activeSessionId ? new Date().toISOString() : session.updatedAt,
            }
          : session
      )
    );
    setEditingSessionId(null);
    setEditingTitle("");
  }

  function handleDeleteSession(sessionId: string) {
    const remainingSessions = savedSessions.filter((session) => session.id !== sessionId);
    setSavedSessions(remainingSessions);

    if (editingSessionId === sessionId) {
      setEditingSessionId(null);
      setEditingTitle("");
    }

    if (sessionId !== activeSessionId) {
      return;
    }
    lastReverseDialogueInputRef.current = '';
    pendingReverseSeedanceSyncRef.current = null;
    resetClipAudioState();

    const fallbackSession = remainingSessions[0] || null;

    if (selectedMedia) {
      URL.revokeObjectURL(selectedMedia.previewUrl);
    }

    setSelectedMedia(null);
    setInput("");
    setRequestError("");
    setIsLoading(false);
    setIsSeedancePolling(false);
    setSeedancePrompt("");
    setSeedanceReplaceHighlight(null);
    setSeedanceError("");
    setSeedanceTask(null);
    setSeedanceReferences((previous) => {
      previous.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });

    if (fallbackSession) {
      setActiveSessionId(fallbackSession.id);
      setMessages(inflateSavedMessages(fallbackSession.messages));
    } else {
      setActiveSessionId(createSessionId());
      setMessages(getDefaultMessages());
    }
  }

  const activeSavedSession = savedSessions.find((session) => session.id === activeSessionId) || null;
  const isEditingActiveSession = editingSessionId === activeSessionId;
  const latestAssistantText = [...messages]
    .reverse()
    .find((message) => message.id !== 'creative_welcome' && message.role === 'assistant' && message.type === 'text' && !message.pending && message.content.trim())
    ?.content.trim() || '';

  useEffect(() => {
    if (!isLoading && autoSyncToSeedanceRef.current && latestAssistantText) {
      autoSyncToSeedanceRef.current = false;
      if (latestAssistantText.startsWith('生成失败：')) {
        pendingReverseSeedanceSyncRef.current = null;
        return;
      }
      syncLatestPromptToSeedance();
      scrollToRef(seedancePromptRef);
    }
  }, [isLoading, latestAssistantText]);

  function updateSeedanceHistoryTask(task: SeedanceTaskResult) {
    if (!task.taskId) return;
    setSeedanceHistory((previous) =>
      previous.map((item) => {
        if (item.taskId !== task.taskId) return item;
        const isNowTerminal = !!task.videoUrl || isSeedanceTerminalStatus(task.status);
        const wasAlreadyTerminal = !!item.videoUrl || isSeedanceTerminalStatus(item.status);
        const elapsedSeconds =
          isNowTerminal && !wasAlreadyTerminal && item.createdAt
            ? Math.max(0, Math.floor(Date.now() / 1000) - item.createdAt)
            : item.elapsedSeconds;
        return {
          ...item,
          ...seedanceTaskToHistoryPatch(task),
          elapsedSeconds,
        };
      })
    );
  }

  function buildHistory(): CreativeHistoryItem[] {
    return messages
      .filter((message) => message.type === 'text' && !message.pending && message.content.trim())
      .map((message) => ({
        role: message.role,
        content: message.content,
      }));
  }

  function validateMediaFile(file: File) {
    const isImageMode = reverseMode === 'image';
    if (isImageMode && !file.type.startsWith('image/')) {
      throw new Error('图片生视频提示词模式请上传图片文件。');
    }
    if (!isImageMode && !file.type.startsWith('video/')) {
      throw new Error('这里请上传视频文件，用来反推 Seedance 视频提示词。');
    }

    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      throw new Error(`${isImageMode ? '图片' : '视频'}请控制在 150MB 以内，方便稳定上传和分析。`);
    }
  }

  function saveAdditionalChangeHistory(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setAdditionalChangeHistory((previous) => {
      const next = persistAdditionalChangeHistory([
        { text: trimmed, createdAt: Date.now() },
        ...previous.filter((item) => item.text !== trimmed),
      ]);
      return next;
    });
  }

  function deleteAdditionalChangeHistory(text: string) {
    setAdditionalChangeHistory((previous) => {
      const next = persistAdditionalChangeHistory(previous.filter((item) => item.text !== text));
      return next;
    });
  }

  async function prepareVideoReversePrompt() {
    const replacementRevision = replacementInputRevisionRef.current;
    if (reverseMode === 'image') {
      if (selectedMedia?.kind !== 'image') {
        setRequestError('请先上传一张图片，作为生成视频提示词的视觉基准。');
        return;
      }
      const durationSeconds = Number(imageToVideoDuration);
      const { min: minDuration, max: maxDuration } = getVideoGenerationDurationLimits(seedanceModel);
      if (!imageToVideoDuration.trim()) {
        setRequestError('请填写图片生成视频的时长。');
        return;
      }
      if (!Number.isInteger(durationSeconds) || durationSeconds < minDuration || durationSeconds > maxDuration) {
        setRequestError(`请输入 ${minDuration}-${maxDuration} 之间的整数秒数。`);
        return;
      }
      if (imageToVideoAddPainting && !imageToVideoPainting) {
        setRequestError('勾选加入挂画后，请先上传一张挂画或装饰画参考图。');
        return;
      }
      if (imageToVideoAddPainting && !imageToVideoPaintingPlacement.trim()) {
        setRequestError('请填写挂画或装饰画要插入的位置。');
        return;
      }
      const prompt = IMAGE_TO_VIDEO_PROMPT({
        choices: imageChoices,
        durationSeconds,
        addPainting: imageToVideoAddPainting,
        paintingPlacement: imageToVideoPaintingPlacement,
        additionalChange,
        includeSubtitles,
      });
      setInput(prompt);
      setSeedanceDuration(durationSeconds);
      setRequestError("");
      saveAdditionalChangeHistory(additionalChange);
      pendingReverseSeedanceSyncRef.current = {
        mode: 'image',
        folderTarget: { addedPainting: imageToVideoAddPainting },
        referenceImages: [selectedMedia, imageToVideoAddPainting ? imageToVideoPainting : null]
          .filter((media): media is SelectedCreativeMedia => Boolean(media?.kind === 'image')),
        requestedDuration: durationSeconds,
        additionalChange,
      };
      lastReverseDialogueInputRef.current = additionalChange;
      autoSyncToSeedanceRef.current = true;
      scrollToRef(textareaRef);
      handleSend(prompt);
      return;
    }

    const characterRemixText = enableCharacterRemix ? characterRemix.trim() : '';
    if (enableCharacterRemix && !characterRemixText) {
      setRequestError('请填写人物改造要求，例如：把人物改成80岁左右的女性，服装要符合茶室环境。');
      return;
    }

    if (reverseMode === 'replace' && replacementProductType === 'ornament' && ![replacementOrnamentWidthCm, replacementOrnamentHeightCm].every(value => Number.isFinite(value) && value > 0 && value <= 500)) {
      setRequestError('摆台宽、高请填写大于0且不超过500的厘米数。');
      return;
    }

    if (reverseMode === 'replace' && replacementProductType === 'ornament' && !replacementReferences.back) {
      setRequestError('请上传本款摆件背面图片。');
      return;
    }
    if (reverseMode === 'replace' && (!replaceImage || !replaceTarget.trim() || !replaceWith.trim())) {
      setRequestError('请填写需要替换的元素和目标元素');
      return;
    }

    const sourceVideo = selectedMedia?.kind === 'video' ? selectedMedia : null;
    if (!sourceVideo) {
      setRequestError('请先上传需要反推的视频。');
      return;
    }
    const activeClipAudioMode: ClipAudioMode = sourceVideo.serverMediaToken ? clipAudioMode : 'none';
    if (activeClipAudioMode === 'voice' && extractRequestedDialogueLines(additionalChange).length === 0) {
      setRequestError('你选择了“参考原音色说新台词”，请在额外调整里明确写出人物要说的具体原话。');
      scrollToRef(additionalChangeRef);
      return;
    }
    let sourceDurationSeconds: number;
    let durationSeconds: number;
    try {
      // 画幅不按源视频自适应：产品要求输出固定 9:16（用户明确指示比例不用管），
      // 同步只取时长，不碰 seedanceRatio。
      const sourceDuration = await readVideoDuration(sourceVideo.file, sourceVideo.serverMediaToken ? sourceVideo.previewUrl : undefined);
      sourceDurationSeconds = Math.round(sourceDuration);
      const requestedDuration = extractRequestedVideoDurationFromText(additionalChange);
      durationSeconds = activeClipAudioMode === 'original' && clipAudioDurationSeconds
        ? Math.max(1, Math.ceil(clipAudioDurationSeconds))
        : requestedDuration ?? sourceDurationSeconds;
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : '无法读取源视频时长，请更换视频后重试。');
      return;
    }

    if (reverseMode === 'replace' && replacementRevision !== replacementInputRevisionRef.current) { setRequestError('视频或参考图已更换，请重新点击分析。'); return; }
    const replacementImages: SelectedCreativeMedia[] = [];
    if (reverseMode === 'replace' && replaceImage) {
      if (replacementProductType === 'ornament') {
        replacementImages.push({ ...replaceImage, ornamentView: 'front' });
        const { back, side } = replacementReferences;
        if (back) replacementImages.push({ ...back, ornamentView: 'back' });
        if (side) replacementImages.push({ ...side, ornamentView: 'side' });
      } else {
        replacementImages.push(replaceImage);
      }
    }
    // 先确定唯一权威时长；AI提示词和右侧生成参数始终共用这个整数值。
    setSeedanceDuration(durationSeconds);
    pendingReverseSeedanceSyncRef.current = {
      mode: reverseMode === 'replace' ? 'replace' : 'direct',
      referenceImages: reverseMode === 'replace' ? replacementImages : [],
      folderTarget: reverseMode === 'replace' ? {
        replaceWith: replaceWith.trim(), replaceFrom: replaceTarget.trim(),
        productType: replacementProductType === 'generic' ? undefined : replacementProductType,
      } : { directName: extractProductHintFromFileName(sourceVideo.fileName) },
      replacementProductType: reverseMode === 'replace' ? replacementProductType : undefined,
      ornamentSize: reverseMode === 'replace' && replacementProductType === 'ornament' ? { widthCm: replacementOrnamentWidthCm, heightCm: replacementOrnamentHeightCm } : undefined,
      requestedDuration: durationSeconds,
      additionalChange,
      clipAudioMode: activeClipAudioMode,
    };
    if (reverseMode === 'replace') lastReplacementSyncSnapshotRef.current = pendingReverseSeedanceSyncRef.current;
    lastReverseDialogueInputRef.current = additionalChange;

    if (reverseMode === 'replace') {
      const prompt = replacementProductRules(replacementProductType) + '\n' + (replacementProductType === 'ornament' ? ornamentSizeRule({ widthCm: replacementOrnamentWidthCm, heightCm: replacementOrnamentHeightCm }) + '\n' : '') + (replacementProductType === 'ornament' ? `第一个素材是原视频，以下图号只对后续产品照片计数。\n${ornamentVideoReferenceGuide(Boolean(replacementReferences.side), 0)}\n` : '') + VIDEO_REPLACE_PROMPT(replaceTarget.trim(), replaceWith.trim(), { durationSeconds, sourceDurationSeconds, additionalChange, includeSubtitles, characterRemix: characterRemixText, clipAudioMode: activeClipAudioMode });
      setInput(prompt);
      setRequestError("");
      saveAdditionalChangeHistory(additionalChange);
      autoSyncToSeedanceRef.current = true;
      scrollToRef(textareaRef);
      handleSend(prompt);
    } else {
      const prompt = VIDEO_REVERSE_PROMPT({ durationSeconds, sourceDurationSeconds, additionalChange, includeSubtitles, characterRemix: characterRemixText, clipAudioMode: activeClipAudioMode });
      setInput(prompt);
      setRequestError("");
      saveAdditionalChangeHistory(additionalChange);
      autoSyncToSeedanceRef.current = true;
      scrollToRef(textareaRef);
      handleSend(prompt);
    }
  }

  function syncLatestPromptToSeedance() {
    if (!latestAssistantText) {
      setRequestError('请先让创意助手完成一次视频提示词反推。');
      return;
    }

    // 快照在这里读一次并就地清空：syncReverseMediaToSeedance() 消费同一个快照，
    // 两边都从这一个值推导 activeMode，所以既没有「当前是哪个模块」的第二套口径，
    // 也没有读写顺序错位导致判定到别的模块的余地。
    // 这中间没有 await，提前清空不会漏掉任何重新赋值的时机。
    const snapshot = pendingReverseSeedanceSyncRef.current || (reverseMode === 'replace' ? lastReplacementSyncSnapshotRef.current : null);
    if (reverseMode === 'replace' && replacementProductType === 'ornament' && !snapshot?.referenceImages.some(image => image.ornamentView === 'back')) {
      setRequestError('请使用本款摆件正面和背面图重新分析后再同步。');
      return;
    }
    pendingReverseSeedanceSyncRef.current = null;
    const activeMode = snapshot?.mode || reverseMode;
    let checkedReplacementPrompt: string | null = null;
    if (activeMode === 'replace') {
      if (!snapshot) { setRequestError('参考图或视频已更换，请重新分析后再同步提示词。'); return; }
      try { checkedReplacementPrompt = wrapReplacementPrompt(latestAssistantText, snapshot?.replacementProductType || replacementProductType, snapshot?.ornamentSize || { widthCm: replacementOrnamentWidthCm, heightCm: replacementOrnamentHeightCm }); }
      catch (error) { setRequestError(error instanceof Error ? error.message : '替换动作不兼容'); setSeedancePrompt(''); setSeedanceReferences(previous => { previous.forEach(item => URL.revokeObjectURL(item.previewUrl)); return []; }); return; }
    }

    const activeClipAudioMode: ClipAudioMode = snapshot?.clipAudioMode
      ?? (selectedMedia?.serverMediaToken ? clipAudioMode : 'none');
    // 人声标记必须从原始文本里取，不能用 strip 之后的输出——strip 已经把它删掉了。
    const hasSpeech = extractHumanSpeechMarker(latestAssistantText);
    // 台词同样从原始文本取（strip 之后标记就没了），供右侧框标绿用。
    const userAdjustments = snapshot?.additionalChange ?? lastReverseDialogueInputRef.current;
    const requestedDialogueLines = extractRequestedDialogueLines(userAdjustments);
    // 只有用户自己写的声音要求能覆盖人声标记。AI 生成的最终提示词可能写“保留环境音”
    // 或“背景音乐”，这些都不代表有人说话，不能让无人声标记被误判为开声音。
    const explicitAudio = extractExplicitAudioPreference(userAdjustments)
      ?? (requestedDialogueLines.length > 0 ? true : null);
    const needsDialogueClarification = requestedDialogueLines.length === 0
      && hasRequestedDialogueIntent(userAdjustments);
    const dialogueLines = activeClipAudioMode === 'original'
      ? []
      : activeClipAudioMode === 'voice'
        ? requestedDialogueLines
        : requestedDialogueLines.length > 0
          ? requestedDialogueLines
          : needsDialogueClarification ? [] : extractDialogueLines(latestAssistantText);

    // 格式化：在每个章节标题前插入一个空行，标题后紧跟正文不空行
    const formatted = (checkedReplacementPrompt || latestAssistantText)
      .replace(/\n{2,}/g, '\n')
      .replace(/(\d+[.、]\s*|第?[一二三四五六七八九十]+[、.]?\s*)(核心主体信息|场景与背景环境|构图与机位|镜头运动|动作设计与时间顺序|节奏与动态风格|光影与色彩|情绪与气质|复刻关键约束|负面约束|最终可直接用于|负面提示词)/g, '\n\n$1$2')
      .replace(/(最终可直接用于[^\n]*)/g, '\n\n$1')
      .replace(/(负面提示词[^\n]*)/g, '\n\n$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const cleanPrompt = stripReverseMarkers(formatted);
    const audioAuthorityPrompt = activeClipAudioMode === 'none'
      ? cleanPrompt
      : removeInferredDialogueForExternalAudio(cleanPrompt, activeClipAudioMode);
    const promptWithRequiredDialogue = (activeMode === 'direct' || activeMode === 'replace')
      ? activeClipAudioMode === 'original'
        ? audioAuthorityPrompt
        : ensureRequestedDialogueInFinalPrompt(audioAuthorityPrompt, requestedDialogueLines)
      : audioAuthorityPrompt;
    // 常规生成没有自动上传原视频；把镜头锁明确放在 Seedance 实际收到的提示词最前面。
    const syncedPrompt = activeMode === 'direct' || activeMode === 'replace'
      ? `${SEEDANCE_SHOT_FIDELITY_LOCK}\n\n${promptWithRequiredDialogue}`
      : promptWithRequiredDialogue;
    const finalPrompt = appendClipAudioDirective(syncedPrompt, activeClipAudioMode, requestedDialogueLines);
    folderContext.current = {
      prompt: finalPrompt.trim(), target: snapshot?.folderTarget,
      file: snapshot?.referenceImages[snapshot.folderTarget?.addedPainting ? 1 : 0]?.file,
    };
    setSeedancePrompt(finalPrompt);
    setSeedanceDialogueLines(dialogueLines);
    if (dialogueLines.length > 0) setIsSeedancePromptEditing(false);
    setSeedanceReplaceHighlight(null);
    if (seedancePromptRef.current) seedancePromptRef.current.scrollTop = 0;
    setRequestError("");
    if (activeMode !== 'painting') setSeedanceError("");
    setSeedancePromptHighlight(true);
    setTimeout(() => setSeedancePromptHighlight(false), 2000);

    // 按素材里有没有人声开口自动设置「生成声音」，自动判定只改当前开关，不写入本地记忆。
    // 【明确不调用 rememberManualSeedancePreference()】那个函数会把设置写进 localStorage
    // 并覆盖 normalSeedanceSettingsRef；自动判定一旦写进去，一条恰好有人声的提示词就会把
    // 用户的全局默认永久改成「开声音」。
    // nextGenerateAudio 为 null 表示不表态（历史记录、AI 未按格式输出、该模式不适用、H3 模型），
    // 保持用户设置；false 是明确的「关」。所以这里必须判 !== null，不能简写成 if (x)。
    const nextGenerateAudio = resolveAutoAudioSetting({ hasSpeech, explicitPreference: explicitAudio ?? (isWanVideoModel(seedanceModel) ? extractExplicitAudioPreference(latestAssistantText) : null), mode: activeMode, model: seedanceModel });
    if (activeClipAudioMode !== 'none') {
      setSeedanceGenerateAudio(true);
    } else if (nextGenerateAudio !== null) {
      setSeedanceGenerateAudio(nextGenerateAudio);
    } else if (activeMode !== 'painting' && !isMiniMaxModel(seedanceModel)) {
      setSeedanceError('未能明确判断本条视频是否需要声音，已保留当前声音设置，请在生成前确认。');
    }
    if (needsDialogueClarification) {
      const warning = '检测到“额外调整”里有台词要求，但没有识别出具体原话。提示词已同步，请在生成前确认台词是否完整；建议写成“人物台词是：具体原话”。';
      setRequestError(warning);
      setSeedanceError(warning);
    }

    // 反推完成自动带出：时长，以及参考图（元素替换 / 图片生视频）。输出比例遵循业务默认的 9:16。
    syncReverseMediaToSeedance(snapshot);
    lastReplacementSyncedRef.current = activeMode === 'replace';
    if (activeMode !== 'painting') setSyncRevision(value => value + 1);
  }

  // Wait for the synchronized duration, audio switch and ordered reference list to commit together.
  // Merely typing, clearing the editor or browsing history must not replace the last task.
  useEffect(() => {
    if (syncRevision && seedancePrompt.trim()) saveVideoDraft(seedancePrompt, seedanceReferences);
  }, [syncRevision]);

  function currentFolderTarget(prompt: string, references: SeedanceReferenceFile[]) {
    const context = folderContext.current;
    if (!context) return undefined;
    if (context.target?.addedPainting && context.file && references.some(ref => ref.file === context.file)) return context.target;
    if (context.prompt !== prompt.trim()) return undefined;
    if (context.file && !references.some(ref => ref.file === context.file)) return undefined;
    return context.target;
  }

  function saveVideoDraft(prompt: string, references: SeedanceReferenceFile[], overrides: Partial<VideoTaskDraft> = {}) {
    const hasClip = references.some(item => item.source === 'clip-audio');
    const source = paintingSeedanceSourceRef.current;
    try {
      if (!draftStore) throw new Error();
      const writing = draftStore.save({
        folderTarget: currentFolderTarget(prompt, references),
        prompt, duration: seedanceDuration, model: seedanceModel, ratio: seedanceRatio,
        resolution: seedanceResolution, generateAudio: seedanceGenerateAudio, watermark: seedanceWatermark,
        dialogue: seedanceDialogueLines, audioMode: hasClip ? clipAudioMode : 'none',
        audioSeconds: hasClip ? clipAudioDurationSeconds : null,
        painting: source?.prompt.trim() === prompt.trim() ? source : null,
        ...overrides,
      }, references);
      setHasVideoDraft(true);
      void writing.catch(() => {
        if (references.length && draftStore.load()?.prompt === prompt)
          setSeedanceError('提示词已保存，但本机未能保存参考素材，恢复时请重新添加。');
      });
    } catch {
      setSeedanceError('浏览器无法保存本次任务，请先复制提示词。');
    }
  }

  async function restoreVideoDraft() {
    if (restoringVideoDraft || isSeedanceLoading) return;
    const draft = draftStore?.load();
    const legacy = draft ? null : loadOrnamentReplacementDraft();
    const task = draft || legacy;
    if (!task) {
      setHasVideoDraft(false);
      setSeedanceError('没有可恢复的任务，本机仅保留最近 7 天内的最后一次任务。');
      return;
    }
    setRestoringVideoDraft(true);
    try {
      let assets: SeedanceReferenceFile[] = [];
      let missing = false;
      if (draft && draftStore) {
        assets = await draftStore.read(draft);
        if (draftStore.load()?.token !== draft.token) {
          setSeedanceError('最近任务已更新，请重新点击恢复上次任务。');
          return;
        }
        missing = assets.length !== draft.count;
      } else if (legacy) {
        for (const view of ['front', 'back', 'side'] as const) {
          const id = legacy.referenceIds[view];
          const item = id ? await getUploadHistoryItem(id).catch(() => null) : null;
          if (!item || item.kind !== 'image' || (view !== 'front' && item.scope !== `ornament-${view}`)) {
            if (id || view !== 'side') missing = true;
            continue;
          }
          const file = blobToFile(item);
          assets.push({ id: view, kind: 'image', file, fileName: file.name, source: 'reverse-image', ornamentView: view });
        }
      }
      // Never shift @图片 / @视频 numbering by silently dropping an unreadable file.
      const recovered: SeedanceReferenceFile[] = [];
      try {
        for (const item of assets) {
          recovered.push({ ...item, id: createMessageId('seedance_ref'), previewUrl: createMediaPreviewUrl(item.file) });
        }
      } catch {
        for (const item of recovered) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        recovered.length = 0;
        missing = true;
      }
      clearSeedanceReferences();
      setSeedanceReferences(recovered);
      lastReplacementSyncedRef.current = false;
      paintingSeedanceSourceRef.current = draft?.painting ?? null;
      folderContext.current = { prompt: task.prompt.trim(), target: draft?.folderTarget,
        file: recovered[draft?.folderTarget?.addedPainting ? 1 : 0]?.file };
      setSeedancePrompt(task.prompt);
      setSeedanceDuration(task.duration);
      setSeedanceTaskMode('generate');
      setSeedanceDialogueLines(draft?.dialogue ?? []);
      setIsSeedancePromptEditing(false);
      setSeedanceReplaceHighlight(null);
      setShowAtMenu(false);
      if (draft) {
        setSeedanceModel(draft.model);
        setSeedanceResolution(draft.resolution);
        setSeedanceRatio(draft.ratio);
        setSeedanceGenerateAudio(draft.generateAudio);
        setSeedanceWatermark(draft.watermark);
        if (!missing) {
          setClipAudioMode(draft.audioMode);
          setClipAudioDurationSeconds(draft.audioSeconds);
        }
      }
      setSeedanceError(missing ? '已恢复提示词和参数，参考素材未完整保存，请按提示词中的编号补齐后再生成。' : '');
      if (seedancePromptRef.current) seedancePromptRef.current.scrollTop = 0;
    } finally {
      setRestoringVideoDraft(false);
    }
  }

  function addOrnamentRecoveryImage(view: 'front' | 'back', file: File | null) {
    if (!file || !file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      setSeedanceError('请选择 10MB 以内的本款摆件图片。');
      return;
    }
    setSeedanceReferences(previous => {
      previous.filter(item => item.ornamentView === view).forEach(item => URL.revokeObjectURL(item.previewUrl));
      return [...previous.filter(item => item.ornamentView !== view), {
        id: createMessageId('seedance_ref'), kind: 'image' as const, file,
        previewUrl: createMediaPreviewUrl(file), fileName: file.name,
        source: 'reverse-image' as const, ornamentView: view,
      }];
    });
    setSeedanceError('');
  }

  function syncReverseMediaToSeedance(snapshot: ReverseSeedanceSyncSnapshot | null) {
    const activeMode = snapshot?.mode || reverseMode;

    // 挂画创意素材走自己的自动填充流程，这里不处理。
    if (activeMode === 'painting') return;

    // 使用提交分析前保存的素材快照，避免 AI 返回时上传区已被清空。
    const referenceImages = snapshot?.referenceImages || (
      activeMode === 'replace'
        ? (replaceImage ? [replaceImage] : [])
        : activeMode === 'image' && selectedMedia?.kind === 'image'
          ? [selectedMedia]
          : []
    );
    // 自动同步必须完整反映本次左侧任务，不能把上一条任务的参考图继续带到下一条。
    // 直接反推本身没有参考图，因此这里也要明确清空；否则做完一次元素替换后再做直接反推，
    // 上一次的替换图仍会随 Seedance 请求提交，复刻结果会被无关图片带偏。
    replaceSeedanceReferencesWithImages(referenceImages);

    const promptDuration = extractVideoGenerationDurationFromPrompt(latestAssistantText);
    const applyDuration = (duration: number | null | undefined) => {
      const normalizedDuration = normalizeVideoGenerationDuration(duration, seedanceModel);
      if (!normalizedDuration) return false;
      setSeedanceDuration(normalizedDuration);
      return true;
    };

    // 提交前的目标时长是权威值；若 AI 最终提示词写错，保留目标参数并明确提醒核对。
    if (snapshot?.requestedDuration && promptDuration !== null && promptDuration !== snapshot.requestedDuration) {
      applyDuration(snapshot.requestedDuration);
      const warning = `AI 最终提示词写的是 ${promptDuration} 秒，与本次目标 ${snapshot.requestedDuration} 秒不一致。右侧已保留目标时长，请先核对提示词中的动作时间轴。`;
      setRequestError(warning);
      setSeedanceError(warning);
      return;
    }

    // 一致时采用最终提示词；AI 漏写标准时长时回退到提交前锁定的目标值。
    if (applyDuration(promptDuration)) {
      return;
    }

    if (applyDuration(snapshot?.requestedDuration)) {
      return;
    }

    if (activeMode === 'direct' || activeMode === 'replace') {
      setRequestError('提示词和参考图片已自动同步，但没有识别到有效视频时长，请手动选择时长。');
    }
  }

  function getAtReferenceLabel(ref: SeedanceReferenceFile, index: number) {
    const kindPrefix = ref.kind === 'image' ? '图片' : ref.kind === 'video' ? '视频' : '音频';
    const kindIndex = seedanceReferences.filter((r, i) => r.kind === ref.kind && i <= index).length;
    return `@${kindPrefix}${kindIndex}`;
  }

  function handleSeedancePromptChange(event: { target: { value: string; selectionStart: number | null } }) {
    const value = event.target.value;
    setSeedancePrompt(value);
    if (isWanVideoModel(seedanceModel) && paintingSeedanceSourceRef.current?.prompt.trim() !== seedancePrompt.trim()) {
      const audio = extractExplicitAudioPreference(value);
      if (audio !== null) setSeedanceGenerateAudio(audio);
    }
    setSeedanceReplaceHighlight(null);

    const cursorPosition = event.target.selectionStart;
    const textBeforeCursor = value.slice(0, cursorPosition);
    const atIndex = textBeforeCursor.lastIndexOf('@');

    if (atIndex !== -1) {
      const textAfterAt = textBeforeCursor.slice(atIndex + 1);
      if (!textAfterAt.includes(' ') && !textAfterAt.includes('\n')) {
        setAtMenuFilter(textAfterAt.toLowerCase());
        setAtMenuSelectedIndex(0);
        setShowAtMenu(true);
        return;
      }
    }

    setShowAtMenu(false);
    setAtMenuFilter("");
    setAtMenuSelectedIndex(0);
  }

  function handleSearchReplace() {
    if (!searchText) return;
    const { text: newText, count, ranges } = replaceAllWithHighlightRanges(seedancePrompt, searchText, replaceText);
    if (count === 0) {
      setReplaceResult(`未找到 "${searchText}"`);
      setTimeout(() => {
        setReplaceResult(null);
        setShowSearchReplaceModal(false);
      }, 1200);
      return;
    }
    setSeedancePrompt(newText);
    setSeedanceReplaceHighlight(ranges.length > 0 ? { text: newText, ranges } : null);
    setReplaceResult(`成功替换 ${count} 处`);
    setTimeout(() => {
      setReplaceResult(null);
      setShowSearchReplaceModal(false);
    }, 1200);
  }

  function handleRemoveSeedanceDialogue() {
    if (!canRemoveSeedanceDialogue) return;
    const nextPrompt = removeSpokenDialogueForSilentVideo(seedancePrompt, seedanceDialogueLines);
    setSeedancePrompt(nextPrompt);
    clearSeedanceDialogueReview();
    setSeedanceReplaceHighlight(null);
    setIsSeedancePromptEditing(false);
    // 这是当前视频的特殊处理，不写入全局偏好，下一次复刻仍按原素材自动判断声音。
    setSeedanceGenerateAudio(false);
    setSeedanceError('');
    setSeedancePromptHighlight(true);
    setTimeout(() => setSeedancePromptHighlight(false), 1200);
  }

  function handleSeedanceKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!showAtMenu || event.nativeEvent.isComposing || event.keyCode === 229) return;

    const filtered = seedanceReferences
      .map((ref, i) => ({ ref, index: i, label: getAtReferenceLabel(ref, i) }))
      .filter(({ label }) => label.toLowerCase().includes(atMenuFilter));

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setAtMenuSelectedIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setAtMenuSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = filtered[atMenuSelectedIndex];
      if (item) insertAtReference(item.index);
    } else if (event.key === 'Escape') {
      setShowAtMenu(false);
      setAtMenuFilter("");
      setAtMenuSelectedIndex(0);
    }
  }

  function insertAtReference(index: number) {
    const ref = seedanceReferences[index];
    if (!ref || !seedancePromptRef.current) return;

    const cursorPosition = seedancePromptRef.current.selectionStart;
    const value = seedancePrompt;

    const textBeforeCursor = value.slice(0, cursorPosition);
    const atIndex = textBeforeCursor.lastIndexOf('@');
    if (atIndex === -1) return;

    const placeholder = getAtReferenceLabel(ref, index);
    const before = value.slice(0, atIndex);
    const after = value.slice(cursorPosition);
    const newValue = before + placeholder + after;

    setSeedancePrompt(newValue);
    setSeedanceReplaceHighlight(null);
    setShowAtMenu(false);
    setAtMenuFilter("");
    setAtMenuSelectedIndex(0);

    requestAnimationFrame(() => {
      if (seedancePromptRef.current) {
        const newCursorPos = atIndex + placeholder.length;
        seedancePromptRef.current.selectionStart = newCursorPos;
        seedancePromptRef.current.selectionEnd = newCursorPos;
        seedancePromptRef.current.focus();
      }
    });
  }

  function clearSeedanceReferences() {
    stopSeedanceAudioPreview();
    setClipAudioMode('none');
    setClipAudioDurationSeconds(null);
    setAudioReferenceDurations({});
    setSeedanceReferences((previous) => {
      previous.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
    setVideoEditSourceDuration(null);
  }

  function switchSeedanceTaskMode(nextMode: SeedanceTaskMode) {
    if (!VIDEO_DIRECT_PAINTING_ENABLED && nextMode === 'video-edit-painting') { setShowPersonReplacement(true); return; }
    if (nextMode === seedanceTaskMode || isSeedanceLoading) return;
    if ((seedancePrompt.trim() || seedanceReferences.length > 0) && !window.confirm('切换模式会清空当前提示词和参考素材，确定继续吗？')) {
      return;
    }

    clearSeedanceReferences();
    clearSeedanceDialogueReview();
    setSeedanceTask(null);
    setSeedanceError('');
    setSeedanceReplaceHighlight(null);
    setShowAtMenu(false);
    setSeedanceTaskMode(nextMode);

    if (nextMode === 'video-edit-painting') {
      const preference = seedanceManualPreferenceRef.current;
      normalSeedanceSettingsRef.current = {
        model: preference.model,
        resolution: preference.resolution,
        ratio: seedanceRatio,
        duration: seedanceDuration,
        generateAudio: seedanceGenerateAudio,
        watermark: seedanceWatermark,
      };
      setSeedanceModel('doubao-seedance-2-5-260628');
      setSeedanceResolution('480p');
      setSeedanceRatio('adaptive');
      setSeedanceDuration(-1);
      setSeedanceGenerateAudio(true);
      setSeedanceWatermark(false);
      setSeedancePrompt(buildVideoEditPaintingPrompt(videoEditTarget, videoEditAdjustments));
      return;
    }

    const previous = normalSeedanceSettingsRef.current;
    setSeedanceModel(previous.model);
    setSeedanceResolution(previous.resolution);
    setSeedanceRatio(previous.ratio);
    setSeedanceDuration(previous.duration);
    setSeedanceGenerateAudio(previous.generateAudio);
    setSeedanceWatermark(previous.watermark);
    setSeedancePrompt('');
  }

  async function handleVideoEditReference(file: File | null, expectedKind: 'video' | 'image') {
    if (!file) return;
    setSeedanceError('');

    const actualKind = getSeedanceReferenceKind(file);
    if (actualKind !== expectedKind) {
      setSeedanceError(expectedKind === 'video' ? '这里请上传原视频文件。' : '这里请上传目标挂画图片。');
      return;
    }
    if (expectedKind === 'video') {
      if (!/\.(mp4|mov)$/i.test(file.name) && !['video/mp4', 'video/quicktime'].includes(file.type)) {
        setSeedanceError('Seedance 2.5 视频编辑仅支持 MP4 或 MOV 原视频。');
        return;
      }
      if (!publicBaseUrlConfigured) {
        setSeedanceError('视频直接换画仅线上环境可提交，本地预览环境没有公网素材地址。');
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        setSeedanceError('原视频不能超过 50MB。');
        return;
      }
      try {
        const duration = await readVideoDuration(file);
        if (duration < 4 || duration > 30) {
          setSeedanceError(`原视频时长为 ${duration.toFixed(1)} 秒，Seedance 2.5 视频编辑只支持 4-30 秒。`);
          return;
        }
        setVideoEditSourceDuration(duration);
      } catch (error) {
        setSeedanceError(error instanceof Error ? error.message : '无法读取原视频时长。');
        return;
      }
    }

    const nextReference: SeedanceReferenceFile = {
      id: createMessageId('seedance_edit_ref'),
      kind: expectedKind,
      file,
      previewUrl: createMediaPreviewUrl(file),
      fileName: file.name,
    };
    setSeedanceReferences((previous) => {
      previous.forEach((item) => {
        if (item.kind === expectedKind && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      const retained = previous.filter((item) => item.kind !== expectedKind && (item.kind === 'video' || item.kind === 'image'));
      const combined = [...retained, nextReference];
      return combined.sort((left, right) => (left.kind === 'video' ? -1 : right.kind === 'video' ? 1 : 0));
    });
    try {
      await saveUploadHistory(file, expectedKind);
      await refreshUploadHistories();
    } catch {
      // The selected file remains usable even if local upload history cannot be updated.
    }
  }

  async function handleCreateSeedanceVideo(overrides?: {
    prompt?: string;
    duration?: number;
    references?: SeedanceReferenceFile[];
    focusTaskStatus?: boolean;
    imageHash?: string;
    directionNumber?: number;
    variationRound?: number;
    creativeSessionId?: string;
    confirmedNoVisual?: boolean;
    confirmed720p?: boolean;
  }) {
    const isVideoEdit = seedanceTaskMode === 'video-edit-painting';
    if (isVideoEdit && !VIDEO_DIRECT_PAINTING_ENABLED) {
      setSeedanceError('视频直接换画已暂时下线，请使用“视频局部编辑”。');
      return;
    }
    // 右侧面板当前显示什么，手动和单条自动生成就提交什么；不再回读另一套旧偏好覆盖界面。
    const generationModel: SeedanceModelId = isVideoEdit ? 'doubao-seedance-2-5-260628' : seedanceModel;
    const generationResolution: SeedanceResolution = isVideoEdit ? '480p' : seedanceResolution;
    const isMiniMaxH3 = !isVideoEdit && isMiniMaxModel(generationModel);
    const isWan3 = !isVideoEdit && isWanVideoModel(generationModel);
    const prompt = isVideoEdit
      ? buildVideoEditPaintingPrompt(videoEditTarget, videoEditAdjustments)
      : (overrides?.prompt ?? seedancePrompt.trim());
    if (!prompt || isSeedanceLoading) return;
    if (seedanceHistory.some(item => item.prompt === prompt && item.taskId.startsWith('submit_')
      && Date.now() - Date.parse(item.savedAt) < 86_400_000 && ['creating','creation_interrupted'].includes(item.status || ''))
      && !window.confirm('相同文案还有未确认的提交，继续可能重复计费。确定另建任务？')) return;

    // “生成完整提示词后再手动点击 C 区生成”也要保留挂画方向来源；提示词不一致时不误标其他模块。
    const matchedPaintingSource = paintingSeedanceSourceRef.current?.prompt.trim() === prompt.trim()
      ? paintingSeedanceSourceRef.current
      : null;
    const paintingDirectionNumber = overrides?.directionNumber ?? matchedPaintingSource?.directionNumber;
    const paintingSourceVariationRound = overrides?.variationRound ?? matchedPaintingSource?.variationRound;
    const paintingSourceImageHash = overrides?.imageHash || matchedPaintingSource?.imageHash;
    const paintingSourceCreativeSessionId = overrides?.creativeSessionId ?? matchedPaintingSource?.creativeSessionId;
    const references = overrides?.references ?? seedanceReferences;
    const folderTarget = matchedPaintingSource?.productType
      ? { productType: matchedPaintingSource.productType }
      : currentFolderTarget(prompt, references);
    // 只取本次实际提交的产品图，不读左栏此刻的素材、原视频或摆件背面。
    const inferredProductHint = productImageHint(references, folderTarget);
    const paintingSourceName = matchedPaintingSource?.paintingName
      || (paintingDirectionNumber ? String(paintingProfile?.name || '') : '')
      || inferredProductHint;
    const paintingSourceSubject = matchedPaintingSource?.paintingSubject
      || (paintingDirectionNumber ? String(paintingProfile?.subject || '') : '');
    const paintingSourceUploadHistoryId = matchedPaintingSource?.uploadHistoryId
      || (paintingDirectionNumber ? paintingUploadHistoryId || undefined : undefined);
    const isOrnamentPrompt = prompt.includes(ORNAMENT_MARKER) || prompt.includes('【产品元素替换：ornament】');
    const ornamentImages = references.filter(item => item.ornamentView);
    if (!isVideoEdit && (isOrnamentPrompt || ornamentImages.length)) {
      if (!isOrnamentPrompt || !['front', 'back'].every(view => ornamentImages.some(image => image.ornamentView === view))) {
        setSeedanceError('摆件提示词需要本款正面和背面参考图；请在右侧补齐对应图片后重试，无需重新反推。');
        return;
      }
      if (references.some(item => item.kind === 'image' && !item.ornamentView)) {
        setSeedanceError('请移除额外的图片，只保留本款摆件正面、背面和选传侧面。');
        return;
      }
    }
    const requestedDuration = overrides?.duration ?? seedanceDuration;
    const { min: minGenerationDuration, max: maxGenerationDuration } = getVideoGenerationDurationLimits(generationModel);
    const duration = isVideoEdit ? -1 : Math.round(requestedDuration);

    if (!isVideoEdit && !(getSeedanceResolutions(generationModel) as readonly string[]).includes(generationResolution)) {
      setSeedanceError(`${getSeedanceModelLabel(generationModel)} 不支持当前的 ${generationResolution.toUpperCase()}，系统没有自动修改。请在参数设置中手动选择该模型支持的分辨率。`);
      return;
    }
    if (!isVideoEdit && (!Number.isInteger(duration) || duration < minGenerationDuration || duration > maxGenerationDuration)) {
      setSeedanceError(`${getSeedanceModelLabel(generationModel)} 支持 ${minGenerationDuration}-${maxGenerationDuration} 秒，当前 ${requestedDuration} 秒未被自动修改，请手动选择有效时长。`);
      return;
    }

    if (isMiniMaxH3 && !minimaxApiConfigured) {
      setSeedanceError('服务端尚未配置 MINIMAX_API_KEY，暂时不能使用 MiniMax H3。');
      return;
    }
    if (isWan3 && !(generationModel === 'apimart-wan3.0-video' ? apimartApiConfigured : dashscopeApiConfigured)) {
      setSeedanceError(generationModel === 'apimart-wan3.0-video' ? '服务端尚未配置图片API凭证，暂时不能使用第三方万相3。' : '服务端尚未配置 DASHSCOPE_API_KEY，暂时不能使用 Wan3.0 Video。');
      return;
    }
    if (isMiniMaxH3 && references.some((item) => item.kind !== 'image')) {
      setSeedanceError('H3试验版当前只接入参考图片，请先移除视频或音频素材。');
      return;
    }
    if (isMiniMaxH3 && references.length > 5) {
      setSeedanceError('H3试验版最多使用5张免费参考图片，请减少图片数量后重试。');
      return;
    }

    if (isVideoEdit) {
      const videoReferences = references.filter((item) => item.kind === 'video');
      const imageReferences = references.filter((item) => item.kind === 'image');
      if (videoReferences.length !== 1 || imageReferences.length !== 1 || references.length !== 2) {
        setSeedanceError('请分别上传 1 个原视频和 1 张目标挂画图片后再提交。');
        return;
      }
      if (!videoEditSourceDuration || videoEditSourceDuration < 4 || videoEditSourceDuration > 30) {
        setSeedanceError('原视频时长必须在 4-30 秒之间。');
        return;
      }
      if (!videoEditTarget.trim()) {
        setSeedanceError('请写清楚原视频中需要被替换的挂画位置。');
        return;
      }
      setSeedancePrompt(prompt);
    }

    if (!isVideoEdit && !overrides?.confirmedNoVisual &&
        !references.some(ref => ref.kind === 'image' || ref.kind === 'video')) {
      setMaterialConfirm({
        audioOnly: references.some(ref => ref.kind === 'audio'),
        detail: `${getSeedanceModelLabel(generationModel)} · ${duration === -1 ? '智能时长' : duration + ' 秒'} · ${String(generationResolution).toUpperCase()}`,
        proceed: () => {
          setMaterialConfirm(null);
          void handleCreateSeedanceVideo({ ...overrides, confirmedNoVisual: true });
        },
      });
      return;
    }

    const lastPrompt = seedanceHistory[0]?.prompt;
    if (lastPrompt && lastPrompt.trim() === prompt) {
      const confirmed = window.confirm('检测到本次提示词与上次完全相同，确定要再次生成一模一样的内容吗？');
      if (!confirmed) return;
    }

    if (String(generationResolution).toLowerCase() === '720p' && overrides?.confirmed720p !== true) {
      const sceneLabel = overrides?.directionNumber
        ? `${getPaintingProductLabel(paintingProfile)}单条全自动生成`
        : reverseMode === 'replace'
          ? '元素替换视频生成'
          : reverseMode === 'direct'
            ? '反推 / 手动视频生成'
            : '创意视频生成';
      setResolution720pConfirm({
        sceneLabel,
        detail: `模型：${getSeedanceModelLabel(generationModel)} · 分辨率：720P`,
        onConfirm: () => {
          setResolution720pConfirm(null);
          void handleCreateSeedanceVideo({ ...overrides, confirmed720p: true });
        },
        onSwitchTo480p: () => {
          setResolution720pConfirm(null);
          setSeedanceResolution('480p');
          rememberManualSeedancePreference({ resolution: '480p' });
        },
      });
      return;
    }

    if (!isVideoEdit) saveVideoDraft(prompt, references, { duration, model: generationModel, resolution: generationResolution });

    const submissionId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    const pendingTaskId = 'submit_' + submissionId;
    const pendingCreatedAt = Math.floor(Date.now() / 1000);
    const pendingHistoryItem = createSeedanceHistoryItem(
      {
        ok: true,
        taskId: pendingTaskId,
        status: 'creating',
        createdAt: pendingCreatedAt,
        response: { id: pendingTaskId, status: 'creating' },
      },
      {
        model: generationModel,
        taskMode: seedanceTaskMode,
        prompt,
        resolution: generationResolution,
        ratio: isVideoEdit ? 'adaptive' : seedanceRatio,
        duration,
        generateAudio: seedanceGenerateAudio,
        watermark: seedanceWatermark,
        directionNumber: paintingDirectionNumber,
        variationRound: paintingSourceVariationRound,
        paintingImageHash: paintingSourceImageHash,
        folderTarget,
        paintingName: paintingSourceName || undefined,
        paintingSubject: paintingSourceSubject || undefined,
        paintingUploadHistoryId: paintingSourceUploadHistoryId,
      }
    );
    const historyWithPendingTask = mergeSeedanceHistoryItem(seedanceHistory, pendingHistoryItem);
    setSeedanceHistory(historyWithPendingTask);
    persistSeedanceHistorySafely(historyWithPendingTask);

    setIsSeedanceLoading(true);
    setSeedanceError("");
    setSeedanceTask(null);
    if (overrides?.focusTaskStatus) {
      setTimeout(() => scrollToRef(seedanceTaskStatusRef), 50);
    }

    try {
      const task = await createSeedanceTask({
        submissionId,
        productType: matchedPaintingSource?.productType,
        model: generationModel,
        taskMode: isVideoEdit ? 'video_edit' : 'generate',
        prompt,
        resolution: generationResolution,
        ratio: isVideoEdit ? 'adaptive' : seedanceRatio,
        duration,
        generateAudio: seedanceGenerateAudio,
        watermark: seedanceWatermark,
        references,
        imageHash: paintingSourceImageHash,
        directionNumber: paintingDirectionNumber,
        variationRound: paintingSourceVariationRound,
        creativeSessionId: paintingSourceCreativeSessionId,
      });
      setSeedanceTask({
        ...task,
        createdAt: task.createdAt || Math.floor(Date.now() / 1000),
      });
      if (overrides?.focusTaskStatus) {
        setTimeout(() => scrollToRef(seedanceTaskStatusRef), 50);
      }
      setSeedanceHistory((previous) => {
        const withoutPendingTask = previous.filter((item) => item.taskId !== pendingTaskId);
        return mergeSeedanceHistoryItem(
          withoutPendingTask,
          createSeedanceHistoryItem(
            {
              ...task,
              createdAt: task.createdAt || Math.floor(Date.now() / 1000),
            },
            {
              model: generationModel,
              taskMode: seedanceTaskMode,
              prompt,
              resolution: generationResolution,
              ratio: isVideoEdit ? 'adaptive' : seedanceRatio,
              duration,
              generateAudio: seedanceGenerateAudio,
              watermark: seedanceWatermark,
              directionNumber: paintingDirectionNumber,
              variationRound: paintingSourceVariationRound,
              paintingImageHash: paintingSourceImageHash,
              folderTarget,
              paintingName: paintingSourceName || undefined,
              paintingSubject: paintingSourceSubject || undefined,
              paintingUploadHistoryId: paintingSourceUploadHistoryId,
            }
          )
        );
      });
      recordSeedanceCost(
        isVideoEdit ? Math.ceil(videoEditSourceDuration || 0) : duration,
        generationModel,
        generationResolution
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Seedance 创建任务失败';
      const rejected = error instanceof Error && 'submissionRejected' in error && error.submissionRejected;
      setSeedanceError(message);
      setSeedanceHistory((previous) => previous.map((item) => item.taskId === pendingTaskId
        ? { ...item, status: rejected ? 'failed' : 'creation_interrupted', errorMessage: message, savedAt: new Date().toISOString() }
        : item));
    } finally {
      setIsSeedanceLoading(false);
    }
  }

  async function handleRefreshSeedanceTask() {
    const taskId = seedanceTask?.taskId;
    if (!taskId || isSeedancePolling) return;

    setIsSeedancePolling(true);
    setSeedanceError("");

    try {
      const nextTask = await querySeedanceTask(taskId);
      updateSeedanceHistoryTask(nextTask);
      setSeedanceTask((previous) =>
        previous?.taskId === taskId
          ? {
              ...previous,
              ...nextTask,
              createdAt: nextTask.createdAt || previous.createdAt,
            }
          : previous
      );
    } catch (error) {
      setSeedanceError(error instanceof Error ? error.message : 'Seedance 查询任务失败');
    } finally {
      setIsSeedancePolling(false);
    }
  }

  async function handleRefreshSeedanceHistoryItem(item: SeedanceHistoryItem) {
    if (!item.taskId || isSeedancePolling) return;

    setIsSeedancePolling(true);
    setSeedanceError("");

    try {
      const nextTask = await querySeedanceTask(item.taskId);
      updateSeedanceHistoryTask(nextTask);
      setSeedanceTask((previous) =>
        previous?.taskId === item.taskId
          ? {
              ...previous,
              ...nextTask,
              createdAt: nextTask.createdAt || previous.createdAt,
            }
          : previous
      );
    } catch (error) {
      setSeedanceError(error instanceof Error ? error.message : 'Seedance 查询任务失败');
    } finally {
      setIsSeedancePolling(false);
    }
  }

  function handleViewSeedanceHistoryItem(item: SeedanceHistoryItem) {
    if (item.videoUrl) {
      setSeedanceModalItem(item);
      setSeedanceVideoModal(true);
    }
    setSeedanceTask(seedanceHistoryItemToTask(item));
    setSeedanceTaskMode(item.taskMode || 'generate');
    folderContext.current = { prompt: item.prompt.trim(), target: item.folderTarget };
    setSeedancePrompt(item.prompt);
    clearSeedanceDialogueReview();
    setSeedanceReplaceHighlight(null);
    setSeedanceModel(item.model);
    setSeedanceResolution(item.resolution || '480p');
    setSeedanceRatio(item.ratio);
    setSeedanceDuration(item.duration);
    setSeedanceGenerateAudio(item.generateAudio);
    setSeedanceWatermark(item.watermark);
  }

  async function chooseLibraryFolder(target: SeedanceLibrarySaveTarget, folders: string[]) {
    return resolvePaintingVideoLibraryFolder({
      folders,
      lastFolder: loadLastVideoLibraryFolder(),
      requireMatch: true, target: target.folderTarget,
      painting: { name: target.paintingName, subject: target.paintingSubject, prompt: target.prompt },
      loadBinding: target.paintingImageHash
        ? () => getPaintingFolderBinding(target.paintingImageHash!, '', target.folderTarget?.productType || paintingProductTypeFromPrompt(target.prompt))
        : undefined,
    });
  }

  // The main player polls only the selected task. Reconcile other finished tasks
  // with the existing task capsule, without starting a second polling loop per video.
  const historyForImport = useRef(seedanceHistory);
  useEffect(() => { historyForImport.current = seedanceHistory; }, [seedanceHistory]);
  useEffect(() => {
    let checking = false;
    let disposed = false;
    const timer = window.setInterval(async () => {
      if (checking) return;
      const pending = historyForImport.current.filter(item => item.autoSave === 'pending'
        && !item.libraryFolder && !item.videoUrl && item.taskId !== seedanceTask?.taskId
        && !isSeedanceFailureStatus(item.status) && item.status !== 'creating'
        && Date.now() - (item.createdAt ? item.createdAt * (item.createdAt > 1e12 ? 1 : 1000) : Date.parse(item.savedAt)) < 86400000);
      if (!pending.length) return;
      const running = new Set(readCreativeActivities().items.filter(a => a.status === 'running').map(a => a.id));
      checking = true;
      try {
        for (const item of pending.filter(row => !running.has('manual-video:' + row.taskId)).slice(0, 2)) {
          if (disposed) break;
          const result = await querySeedanceTask(item.taskId).catch(() => null);
          if (!disposed && result) updateSeedanceHistoryTask(result);
        }
      } finally { checking = false; }
    }, 10000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [seedanceTask?.taskId]);

  const importing = useRef(false);
  useEffect(() => {
    if (importing.current) return;
    const item = seedanceHistory.find(row => row.autoSave === 'pending' && row.videoUrl && !row.libraryFolder);
    if (!item) return;
    importing.current = true;
    const run = async () => autoSaveVideo({
      taskId: item.taskId, model: item.model, createdAt: item.createdAt,
      paintingDirectionNumber: item.directionNumber, paintingVariationRound: item.variationRound,
    }, async () => (await chooseLibraryFolder(item, await getVideoLibraryFolders())).folder, window.localStorage);
    void run().catch(() => ({ autoSave: 'failed' as const })).then(outcome => {
      importing.current = false;
      setSeedanceHistory(previous => previous.map(row => row.taskId === item.taskId && !row.libraryFolder
        ? { ...row, autoSave: undefined, ...outcome } : row));
    });
  }, [seedanceHistory]);

  async function openSeedanceLibrarySave(target: SeedanceLibrarySaveTarget) {
    const request = ++folderRequest.current;
    setSelectedVideoLibraryFolder('');
    setVideoLibraryFolders([]);
    setSeedanceLibrarySaveTarget(target);
    setVideoLibrarySaveError('');
    setVideoLibrarySaveNotice('');
    setShowVideoLibraryFolderChoices(false);
    setIsVideoLibraryFolderLoading(true);
    try {
      const availableFolders = await getVideoLibraryFolders();
      if (!availableFolders.length) throw new Error('请先在视频素材库创建文件夹，再重新读取。');
      const choice = await chooseLibraryFolder(target, availableFolders);
      if (folderRequest.current !== request) return;
      setShowVideoLibraryFolderChoices(!choice.folder);
      setVideoLibraryFolders(folderOptions(availableFolders, choice.recommendations));
      setSelectedVideoLibraryFolder(choice.folder);
      setVideoLibraryFolderChoiceSource(choice.source);
    } catch (error) {
      if (folderRequest.current === request) setVideoLibrarySaveError(error instanceof Error ? error.message : '读取视频素材库文件夹失败');
    } finally {
      if (folderRequest.current === request) setIsVideoLibraryFolderLoading(false);
    }
  }

  async function handleSaveSeedanceToLibrary() {
    const target = seedanceLibrarySaveTarget;
    if (!target || isSavingToVideoLibrary || isVideoLibraryFolderLoading || !selectedVideoLibraryFolder || !videoLibraryFolders.some(item => item.folder === selectedVideoLibraryFolder)) return;
    setIsSavingToVideoLibrary(true);
    setVideoLibrarySaveError('');
    try {
      const result = target.personReplacementId ? await savePersonReplacementVideoToLibrary({
        taskId: target.personReplacementId,
        folderName: selectedVideoLibraryFolder,
        deviceId: getKelongDeviceId(),
      }) : await saveSeedanceVideoToLibrary({
        taskId: target.taskId,
        model: target.model,
        folderName: selectedVideoLibraryFolder,
        createdAt: target.createdAt,
        paintingDirectionNumber: target.directionNumber,
        paintingVariationRound: target.variationRound,
        autoEnhance480p: true,
      });
      if (result.sourceBytes !== result.savedBytes) {
        throw new Error('保存后文件大小校验失败，请重试');
      }
      saveLastVideoLibraryFolder(result.item.folderName || selectedVideoLibraryFolder);
      if (result.item?.id) markVideoLibraryItemsRead([result.item]);
      if (target.paintingImageHash) {
        try {
          await setPaintingFolderBinding({
            productType: target.folderTarget?.productType || paintingProductTypeFromPrompt(target.prompt),
            paintingName: target.paintingName,
            uploadHistoryId: target.paintingUploadHistoryId,
            imageHash: target.paintingImageHash,
            folderName: result.item.folderName || selectedVideoLibraryFolder,
          });
        } catch {
          // 视频已经成功保存；偏好记忆失败不应把本次入库显示为失败。
        }
      }
      setSeedanceHistory((previous) => previous.map((item) => (
        item.taskId === target.taskId
          ? { ...item, libraryFolder: result.item.folderName, autoSave: undefined }
          : item
      )));
      const enhancementSuffix = result.enhancement?.queued
        ? '；480P画质增强已在后台启动'
        : result.enhancement?.reason === 'not_480p'
          ? ''
          : result.enhancement?.reason === 'not_configured'
            ? '；原片已保存，但服务器尚未配置画质增强密钥'
            : result.enhancement?.reason === 'public_base_url_missing'
              ? '；原片已保存，但服务器尚未配置公网地址，画质增强未启动'
              : '；原片已保存，画质增强暂未启动';
      setVideoLibrarySaveNotice(`${result.message}：${result.item.originalName}${enhancementSuffix}`);
      noteUsageAction('creative', 'manual_save');
      target.onSaved?.(result.item.folderName);
      setSeedanceLibrarySaveTarget(null);
    } catch (error) {
      setVideoLibrarySaveError(error instanceof Error ? error.message : '保存到视频素材库失败');
    } finally {
      setIsSavingToVideoLibrary(false);
    }
  }

  function removeSeedanceHistoryItem(taskId: string) {
    setSeedanceHistory((previous) => previous.filter((item) => item.taskId !== taskId));
    setSeedanceTask((previous) => previous?.taskId === taskId ? null : previous);
  }

  function toggleSeedanceHistoryGood(taskId: string) {
    setSeedanceHistory((previous) =>
      previous.map((item) =>
        item.taskId === taskId
          ? { ...item, isGood: !item.isGood }
          : item
      )
    );
  }

  async function handleMediaChange(file: File | null) {
    setRequestError("");

    if (!file) {
      return;
    }

    try {
      validateMediaFile(file);
      clearClipAudioFlow();
      const isVideo = file.type.startsWith('video/');
      const kind: 'image' | 'video' = isVideo ? 'video' : 'image';
      const previewUrl = createMediaPreviewUrl(file);
      const nextFileName = file.name;

      if (selectedMedia) {
        URL.revokeObjectURL(selectedMedia.previewUrl);
        setSelectedMedia({
          kind,
          file,
          previewUrl,
          fileName: nextFileName,
        });
        return;
      }

      setSelectedMedia({
        kind,
        file,
        previewUrl,
        fileName: nextFileName,
      });

      await saveUploadHistory(file, kind);
      await refreshUploadHistories();
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : '媒体文件读取失败，请换一个文件再试。');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleSeedanceReferenceChange(files: FileList | null) {
    setSeedanceError("");
    if (!files?.length) return;

    const nextReferences: SeedanceReferenceFile[] = [];
    let imageCount = seedanceReferences.filter((item) => item.kind === 'image').length;
    let videoCount = seedanceReferences.filter((item) => item.kind === 'video').length;
    let audioCount = seedanceReferences.filter((item) => item.kind === 'audio').length;
    const isSeedance25 = seedanceModel === 'doubao-seedance-2-5-260628';
    const isWan3 = isWanVideoModel(seedanceModel);
    const maxImageCount = isWan3 ? 10 : isSeedance25 ? 30 : 9;
    const maxVideoCount = isWan3 ? 5 : isSeedance25 ? 10 : 3;
    const maxAudioCount = isWan3 ? 5 : isSeedance25 ? 10 : 3;
    const maxReferenceCount = isWan3 ? 10 : isSeedance25 ? 50 : 13;

    for (const file of Array.from(files)) {
      const kind = getSeedanceReferenceKind(file);
      if (!kind) {
        setSeedanceError(`不支持的素材格式：${file.name}`);
        continue;
      }
      if (imageCount + videoCount + audioCount >= maxReferenceCount) {
        setSeedanceError(`${getSeedanceModelLabel(seedanceModel)}最多添加 ${maxReferenceCount} 个参考素材。`);
        continue;
      }

      if (kind === 'image') {
        imageCount += 1;
        if (imageCount > maxImageCount) {
          imageCount -= 1;
          setSeedanceError(`参考图片最多上传 ${maxImageCount} 张。`);
          continue;
        }
      }

      if (kind === 'video') {
        if (!publicBaseUrlConfigured) {
          setSeedanceError('视频参考功能仅线上环境可用，本地开发不支持上传视频参考素材。');
          continue;
        }
        videoCount += 1;
        if (videoCount > maxVideoCount) {
          videoCount -= 1;
          setSeedanceError(`参考视频最多上传 ${maxVideoCount} 个。`);
          continue;
        }
        if (file.size > 50 * 1024 * 1024) {
          videoCount -= 1;
          setSeedanceError('参考视频单个文件不能超过 50MB。');
          continue;
        }
      }

      if (kind === 'audio') {
        audioCount += 1;
        if (audioCount > maxAudioCount) {
          audioCount -= 1;
          setSeedanceError(`参考音频最多上传 ${maxAudioCount} 段。`);
          continue;
        }
        if (file.size > 15 * 1024 * 1024) {
          audioCount -= 1;
          setSeedanceError('参考音频单个文件不能超过 15MB。');
          continue;
        }
      }

      nextReferences.push({
        id: createMessageId('seedance_ref'),
        kind,
        file,
        previewUrl: createMediaPreviewUrl(file),
        fileName: file.name,
        source: 'manual',
      });
    }

    if (nextReferences.length) {
      setSeedanceReferences((previous) => [...previous, ...nextReferences]);
      for (const ref of nextReferences) {
        await saveUploadHistory(ref.file, ref.kind);
      }
      await refreshUploadHistories();
    }

    if (seedanceFileInputRef.current) {
      seedanceFileInputRef.current.value = '';
    }
  }

  function resetClipAudioState() {
    stopSeedanceAudioPreview();
    setClipAudioMode('none');
    setClipAudioDurationSeconds(null);
  }

  function clearClipAudioFlow() {
    resetClipAudioState();
    setSeedancePrompt((previous) => appendClipAudioDirective(previous, 'none', []));
    setSeedanceReferences((previous) => previous.filter((item) => {
      const managed = item.source === 'clip-audio' || item.source === 'clip-required-image';
      if (managed && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return !managed;
    }));
  }

  function removeSeedanceReference(referenceId: string) {
    const target = seedanceReferences.find((item) => item.id === referenceId);
    if (target?.ornamentView && !seedancePrompt.includes('【产品元素替换：ornament】')) {
      setSeedanceError('请在左侧摆件流程更换或移除参考图，并重新分析。');
      return;
    }
    if (target?.source === 'clip-audio' || target?.source === 'clip-required-image') {
      clearClipAudioFlow();
      return;
    }
    if (target?.id === playingAudioReferenceId) stopSeedanceAudioPreview();
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    if (target?.kind === 'video' && seedanceTaskMode === 'video-edit-painting') {
      setVideoEditSourceDuration(null);
    }
    setSeedanceReferences((previous) => previous.filter((item) => item.id !== referenceId));
  }

  function clearSelectedMedia() {
    if (selectedMedia) {
      URL.revokeObjectURL(selectedMedia.previewUrl);
    }
    setSelectedMedia(null);
    clearClipAudioFlow();
    setRequestError("");
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function switchReverseMode(nextMode: ReverseMode) {
    if (nextMode === reverseMode) return;
    lastReverseDialogueInputRef.current = '';
    clearSelectedMedia();
    clearReplaceImage();
    clearImageToVideoPainting();
    clearPaintingImage();
    setRequestError('');
    setPaintingError('');
    setImageChoices([]);
    setReverseMode(nextMode);
  }

  function resetPaintingProductDraft() {
    setPaintingProfile(null);
    setPaintingIdeas([]);
    setPaintingIdeaBatchCache({});
    paintingIdeaBatchCacheRef.current = {};
    paintingIdeaClientRequestIdsRef.current = {};
    setPaintingSelectedIdea(null);
    setPaintingFullPrompt('');
    setPaintingIdeaUsageCounts({});
    setPaintingIdeaLastPrompts({});
    setPaintingFrameworkBatch(0);
    setPaintingVariationRound(0);
    setPaintingCreativeSessionId(generatePaintingRequestId('session'));
    setPaintingUsedDirections([]);
    setPaintingBatchIdeas([]);
    setPaintingBatchConfirmOpen(false);
    setPaintingBatchPrepareFailed(false);
    setPaintingBatchPrepareError('');
    setPaintingBatchSubmitError('');
    setPaintingBatchPreparedBatches(0);
    batchCreationRequestIdRef.current = null;
    if (paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim() || seedancePrompt.includes(ORNAMENT_MARKER)) {
      setSeedancePrompt('');
      setSeedanceReferences((previous) => {
        previous.forEach((ref) => URL.revokeObjectURL(ref.previewUrl));
        return [];
      });
    }
    paintingSeedanceSourceRef.current = null;
    setPaintingError('');
  }

  const paintingDraftBusy = ornamentReferenceUploading || paintingLoading !== 'idle' || paintingHistoryRestoring || paintingBatchPreparing || paintingBatchCreating || paintingBatchConfirming || paintingBatchUnconfirmed;

  function switchPaintingProduct(type: PaintingProductType) {
    if (paintingDraftBusy || type === paintingProductType) return;
    paintingBatchPreferenceRef.current[paintingProductType] = {
      model: paintingBatchModel,
      resolution: paintingBatchResolution,
    };
    resetPaintingProductDraft();
    clearOrnamentReferences();
    clearPaintingWoodReference('upper');
    clearPaintingWoodReference('lower');
    setPaintingProductType(type);
    setPaintingTotalBatches(type === 'ornament' ? 5 : 4);
    setPaintingBatchStartOrder('group1');
    setPaintingBatchRandomOrder(createRandomPaintingDirectionOrder(type === 'ornament' ? 44 : 40));
    const batchPreference = paintingBatchPreferenceRef.current[type];
    setPaintingBatchModel(batchPreference.model);
    setPaintingBatchResolution(batchPreference.resolution);
    setPaintingPlan((previous) => ({ ...previous, scene: '', extraRequirements: '' }));
  }

  function changeOrnamentDimension(axis: 'width' | 'height', value: number) {
    if (paintingDraftBusy) return;
    resetPaintingProductDraft();
    if (axis === 'width') setOrnamentWidthCm(value);
    else setOrnamentHeightCm(value);
  }

  function changeStickerDimension(axis: 'width' | 'height', value: number) {
    if (paintingDraftBusy) return;
    resetPaintingProductDraft();
    if (axis === 'width') setStickerWidthCm(value);
    else setStickerHeightCm(value);
  }

  function clearPaintingImage() {
    resetPaintingProductDraft();
    if (paintingImage) {
      URL.revokeObjectURL(paintingImage.previewUrl);
    }
    setPaintingImage(null);
    setPaintingUploadHistoryId(null);
    clearOrnamentReferences();
    clearPaintingWoodReference('upper');
    clearPaintingWoodReference('lower');
    if (paintingFileInputRef.current) {
      paintingFileInputRef.current.value = '';
    }
  }

  function clearOrnamentReference(kind: 'side' | 'back') {
    const current = ornamentReferences[kind];
    if (current) URL.revokeObjectURL(current.previewUrl);
    setOrnamentReferences(previous => ({ ...previous, [kind]: null }));
    resetPaintingProductDraft();
    setOrnamentReferenceHistoryIds(previous => ({ ...previous, [kind]: undefined }));
    const input = kind === 'side' ? ornamentSideInputRef.current : ornamentBackInputRef.current;
    if (input) input.value = '';
  }

  function clearOrnamentReferences() {
    for (const image of Object.values(ornamentReferences)) {
      if (image) URL.revokeObjectURL(image.previewUrl);
    }
    setOrnamentReferences({ back: null, side: null });
    setOrnamentReferenceHistoryIds({});
    if (ornamentBackInputRef.current) ornamentBackInputRef.current.value = '';
    if (ornamentSideInputRef.current) ornamentSideInputRef.current.value = '';
  }

  async function handleOrnamentReferenceChange(kind: 'side' | 'back', file: File | null) {
    if (paintingDraftBusy || !isOrnament || !paintingImage || !file) return;
    setPaintingError('');
    setOrnamentReferenceUploading(true);
    try {
      if (!file.type.startsWith('image/')) throw new Error('摆件辅助参考必须是图片格式。');
      if (file.size > 10 * 1024 * 1024) throw new Error('辅助参考图请控制在10MB以内。');
      const historyId = await saveUploadHistory(file, 'image', `ornament-${kind}`);
      const current = ornamentReferences[kind];
      if (current) URL.revokeObjectURL(current.previewUrl);
      const nextReference: SelectedCreativeMedia = { kind: 'image', file, previewUrl: createMediaPreviewUrl(file), fileName: file.name };
      setOrnamentReferences(previous => ({ ...previous, [kind]: nextReference }));
      resetPaintingProductDraft();
      setOrnamentReferenceHistoryIds(previous => ({ ...previous, [kind]: historyId || undefined }));
      await refreshUploadHistories();
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '辅助参考图读取失败，请重新上传。');
    } finally {
      setOrnamentReferenceUploading(false);
      const input = kind === 'side' ? ornamentSideInputRef.current : ornamentBackInputRef.current;
      if (input) input.value = '';
    }
  }

  function clearReplacementReferences() {
    Object.values(replacementReferences).forEach(image => { if (image) URL.revokeObjectURL(image.previewUrl); });
    setReplacementReferences({ side: null, back: null });
  }

  function switchReplacementProduct(type: ReplacementProductType) {
    if (isLoading || replacementReferenceUploading || type === replacementProductType) return;
    clearReplaceImage();
    setReplacementProductType(type);
    setReplaceTarget(type === 'generic' ? '' : `视频中的${replacementElementLabel(type)}`);
    setReplaceWith(type === 'generic' ? '' : `图片中的${replacementElementLabel(type)}`);
    pendingReverseSeedanceSyncRef.current = null;
    setSeedancePrompt('');
    setSeedanceReferences(previous => { previous.forEach(item => URL.revokeObjectURL(item.previewUrl)); return []; });
  }

  async function handleReplacementReferenceChange(kind: 'side' | 'back', file: File | null) {
    if (isLoading || replacementReferenceUploading || !replaceImage || replacementProductType !== 'ornament' || !file) return;
    setReplacementReferenceUploading(true);
    try {
      if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) throw new Error('辅助图必须是10MB以内的图片。');
      await saveUploadHistory(file, 'image', `ornament-${kind}`);
      const previous = replacementReferences[kind];
      if (previous) URL.revokeObjectURL(previous.previewUrl);
      setReplacementReferences(current => ({ ...current, [kind]: { kind: 'image', file, fileName: file.name, previewUrl: createMediaPreviewUrl(file) } }));
      await refreshUploadHistories();
    } catch (error) { setRequestError(error instanceof Error ? error.message : '辅助图读取失败'); }
    finally { setReplacementReferenceUploading(false); }
  }

  async function selectOrnamentReferenceHistory(kind: 'side' | 'back', id: number) {
    if (ornamentHistoryTarget === 'painting' ? (paintingDraftBusy || !isOrnament || !paintingImage) : (isLoading || replacementReferenceUploading || !replaceImage)) return;
    try {
      const item = await getUploadHistoryItem(id);
      if (!item || item.kind !== 'image' || item.scope !== `ornament-${kind}`) throw new Error('辅助参考图已不存在，请重新上传。');
      if (ornamentHistoryTarget === 'replacement') await handleReplacementReferenceChange(kind, blobToFile(item));
      else await handleOrnamentReferenceChange(kind, blobToFile(item));
      setShowHistoryModal(false);
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '历史参考图读取失败');
    }
  }

  function clearPaintingWoodReference(kind: 'upper' | 'lower') {
    const current = kind === 'upper' ? paintingUpperWoodImage : paintingLowerWoodImage;
    if (current) URL.revokeObjectURL(current.previewUrl);
    if (kind === 'upper') {
      setPaintingUpperWoodImage(null);
      setPaintingUpperWoodUploadHistoryId(null);
      if (paintingUpperWoodFileInputRef.current) paintingUpperWoodFileInputRef.current.value = '';
    } else {
      setPaintingLowerWoodImage(null);
      setPaintingLowerWoodUploadHistoryId(null);
      if (paintingLowerWoodFileInputRef.current) paintingLowerWoodFileInputRef.current.value = '';
    }
  }

  async function handlePaintingWoodReferenceChange(kind: 'upper' | 'lower', file: File | null) {
    setPaintingError('');
    if (!file) return;
    try {
      if (!file.type.startsWith('image/')) throw new Error('木条参考图必须是图片格式。');
      if (file.size > MAX_VIDEO_SIZE_BYTES) throw new Error('木条参考图请控制在150MB以内，建议单张4-8MB。');
      const previewUrl = createMediaPreviewUrl(file);
      const current = kind === 'upper' ? paintingUpperWoodImage : paintingLowerWoodImage;
      if (current) URL.revokeObjectURL(current.previewUrl);
      const selected = { kind: 'image' as const, file, previewUrl, fileName: file.name };
      const historyId = await saveUploadHistory(file, 'image');
      if (kind === 'upper') {
        setPaintingUpperWoodImage(selected);
        setPaintingUpperWoodUploadHistoryId(historyId || null);
      } else {
        setPaintingLowerWoodImage(selected);
        setPaintingLowerWoodUploadHistoryId(historyId || null);
      }
      await refreshUploadHistories();
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '木条参考图读取失败，请换一张再试。');
    } finally {
      const input = kind === 'upper' ? paintingUpperWoodFileInputRef.current : paintingLowerWoodFileInputRef.current;
      if (input) input.value = '';
    }
  }

  async function handlePaintingImageChange(file: File | null) {
    if (paintingDraftBusy) return;
    setPaintingError('');
    if (!file) return;
    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('产品主图必须是图片格式。');
      }
      if (file.size > MAX_VIDEO_SIZE_BYTES) {
        throw new Error('产品主图请控制在 150MB 以内。');
      }
      const previewUrl = createMediaPreviewUrl(file);
      if (paintingImage) {
        URL.revokeObjectURL(paintingImage.previewUrl);
      }
      clearOrnamentReferences();
      clearPaintingWoodReference('upper');
      clearPaintingWoodReference('lower');
      resetPaintingProductDraft();
      setPaintingImage({ kind: 'image', file, previewUrl, fileName: file.name });
      setPaintingProfile(null);
      setPaintingIdeas([]);
      setPaintingIdeaBatchCache({});
      paintingIdeaBatchCacheRef.current = {};
      paintingIdeaClientRequestIdsRef.current = {};
      setPaintingSelectedIdea(null);
      setPaintingFullPrompt('');
      setPaintingIdeaUsageCounts({});
      setPaintingIdeaLastPrompts({});
      setPaintingVariationRound(0);
      const savedHistoryId = await saveUploadHistory(file, 'image');
      setPaintingUploadHistoryId(savedHistoryId || null);
      await refreshUploadHistories();
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '产品主图读取失败，请换一张再试。');
    } finally {
      if (paintingFileInputRef.current) {
        paintingFileInputRef.current.value = '';
      }
    }
  }

  async function handlePaintingAnalyze() {
    if (paintingDraftBusy) return;
    if (isOrnament && ![ornamentWidthCm, ornamentHeightCm].every(value => Number.isFinite(value) && value > 0 && value <= 500)) {
      setPaintingError('摆台宽、高请填写大于0且不超过500的厘米数。');
      return;
    }
    if (isSticker && (![stickerWidthCm, stickerHeightCm].every((value) => Number.isFinite(value) && value >= 10 && value <= 500))) {
      setPaintingError('请填写10至500厘米之间的贴画宽度和高度。');
      return;
    }
    if (!paintingImage) {
      setPaintingError('请先上传一张产品正面图。');
      return;
    }
    if (isOrnament && !ornamentReferences.back) {
      setPaintingError('请上传本款摆件背面图片。');
      return;
    }
    setPaintingError('');
    setPaintingLoading('analyze');
    try {
      const profile = await analyzePainting(paintingImage.file, paintingProductType, isOrnament ? ornamentWidthCm : stickerWidthCm, isOrnament ? ornamentHeightCm : stickerHeightCm, isOrnament ? { back: ornamentReferences.back?.file, side: ornamentReferences.side?.file } : undefined);
      setPaintingProfile(profile);
      setPaintingIdeas([]);
      setPaintingIdeaBatchCache({});
      paintingIdeaBatchCacheRef.current = {};
      paintingIdeaClientRequestIdsRef.current = {};
      setPaintingSelectedIdea(null);
      setPaintingFullPrompt('');
      setPaintingIdeaUsageCounts({});
      setPaintingIdeaLastPrompts({});
      setPaintingVariationRound(0);
      // 每次重新分析都是一份新创作；只有从历史恢复才沿用原创作批次。
      setPaintingCreativeSessionId(generatePaintingRequestId('session'));
      setTimeout(() => scrollToRef(paintingPlanRef), 80);
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '产品分析失败，请稍后重试。');
    } finally {
      setPaintingLoading('idle');
    }
  }

  function getRecentPaintingIdeasToAvoid() {
    const currentName = String(paintingProfile?.name || '').trim();
    const historicalIdeas = paintingHistory
      .filter((item) => getPaintingProductType(item.profile) === paintingProductType)
      .filter((item) => !currentName || String(item.profile?.name || '').trim() === currentName)
      .slice(0, 8)
      .flatMap((item) => item.ideas || []);
    return Array.from(new Set(
      [...paintingIdeas, ...historicalIdeas]
        .map((idea) => [idea.title, idea.summary].filter(Boolean).join('：').trim())
        .filter(Boolean)
    )).slice(0, 12);
  }

  function getPaintingBatchCacheKey(batch: number, variationRound: number) {
    return JSON.stringify({
      batch,
      variationRound,
      creativeSessionId: paintingCreativeSessionId,
      styleVersion: 2,
      ornamentFrameworkVersion: isOrnament ? 9 : undefined,
      profile: {
        structureVersion: isOrnament ? ORNAMENT_STRUCTURE_VERSION : undefined,
        productType: paintingProductType,
        widthCm: paintingProfile?.widthCm,
        heightCm: paintingProfile?.heightCm,
        name: paintingProfile?.name || '',
        style: paintingProfile?.style || '',
        subject: paintingProfile?.subject || '',
      },
      plan: paintingPlan,
      // 图片变化后不得复用旧缓存：用文件标识（名称+大小+修改时间）区分。
      image: paintingImage
        ? `${paintingImage.file.name}:${paintingImage.file.size}:${paintingImage.file.lastModified}`
        : '',
      ornamentReferences: isOrnament ? Object.fromEntries(Object.entries(ornamentReferences).map(([kind, image]) => [kind, image ? `${image.file.name}:${image.file.size}:${image.file.lastModified}` : ''])) : undefined,
      upperWoodImage: paintingUpperWoodImage
        ? `${paintingUpperWoodImage.file.name}:${paintingUpperWoodImage.file.size}:${paintingUpperWoodImage.file.lastModified}`
        : '',
      lowerWoodImage: paintingLowerWoodImage
        ? `${paintingLowerWoodImage.file.name}:${paintingLowerWoodImage.file.size}:${paintingLowerWoodImage.file.lastModified}`
        : '',
    });
  }

  // 创意方案工作缓存：同时写入实时 ref（供断点继续同步读取）与 React state（供界面展示）。
  function cachePaintingIdeaBatch(cacheKey: string, ideas: PaintingIdeaSummary[]) {
    paintingIdeaBatchCacheRef.current = { ...paintingIdeaBatchCacheRef.current, [cacheKey]: ideas };
    setPaintingIdeaBatchCache((previous) => ({ ...previous, [cacheKey]: ideas }));
  }

  // 每个“轮次+批次”的稳定幂等请求编号：同一次准备操作重试时复用，不会重复创建豆包后台任务。
  function getPaintingIdeaClientRequestId(cacheKey: string): string {
    const existing = paintingIdeaClientRequestIdsRef.current[cacheKey];
    if (existing) return existing;
    const id = generatePaintingRequestId('idea');
    paintingIdeaClientRequestIdsRef.current = { ...paintingIdeaClientRequestIdsRef.current, [cacheKey]: id };
    return id;
  }

  function getCurrentPaintingRequestProfile(): PaintingProfile {
    if (!paintingProfile) return {};
    return paintingProductType === 'sticker'
      ? { ...paintingProfile, productType: 'sticker', widthCm: stickerWidthCm, heightCm: stickerHeightCm }
      : { ...paintingProfile, productType: paintingProductType, ...(isOrnament ? { supportStructure: 'fixed', widthCm: ornamentWidthCm, heightCm: ornamentHeightCm } : {}) };
  }

  async function runPaintingIdeas(batch: number, variationRound = paintingVariationRound) {
    if (!paintingProfile) {
      setPaintingError('请先完成产品分析。');
      return;
    }
    const cacheKey = getPaintingBatchCacheKey(batch, variationRound);
    const cachedIdeas = paintingIdeaBatchCacheRef.current[cacheKey];
    if (cachedIdeas?.length) {
      setPaintingIdeas(cachedIdeas);
      setPaintingFrameworkBatch(batch);
      setPaintingSelectedIdea(null);
      setPaintingFullPrompt('');
      setPaintingError('');
      setTimeout(() => scrollToRef(paintingIdeasRef), 80);
      return;
    }
    setPaintingError('');
    setPaintingLoading('ideas');
    try {
      const result = await generatePaintingIdeas(getCurrentPaintingRequestProfile(), paintingPlan, batch, {
        variationRound,
        avoidIdeas: getRecentPaintingIdeasToAvoid(),
        clientRequestId: getPaintingIdeaClientRequestId(cacheKey),
      });
      if (result.ideas.some((item) => item.productType && item.productType !== paintingProductType)) {
        throw new Error('系统拦截了错误方案：后台返回的产品类型与当前选择不一致，请重新生成。');
      }
      result.ideas = result.ideas.map((item) => ({ ...item, productType: paintingProductType }));
      setPaintingIdeas(result.ideas);
      cachePaintingIdeaBatch(cacheKey, result.ideas);
      setPaintingFrameworkBatch(result.batch);
      if (result.totalBatches > 0) setPaintingTotalBatches(result.totalBatches);
      setPaintingSelectedIdea(null);
      setPaintingFullPrompt('');
      setTimeout(() => scrollToRef(paintingIdeasRef), 80);
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '创意方案生成失败，请稍后重试。');
    } finally {
      setPaintingLoading('idle');
    }
  }

  // 生成创意方案：从第一批框架开始。
  async function handlePaintingGenerateIdeas() {
    const nextRound = paintingIdeas.length > 0 ? paintingVariationRound + 1 : paintingVariationRound;
    setPaintingVariationRound(nextRound);
    setPaintingFrameworkBatch(0);
    await runPaintingIdeas(0, nextRound);
  }

  // 重新生成一批：轮换到下一批框架（循环）。
  async function handlePaintingRegenerateIdeas() {
    const next = (paintingFrameworkBatch + 1) % Math.max(1, paintingTotalBatches);
    const nextRound = next === 0 ? paintingVariationRound + 1 : paintingVariationRound;
    if (nextRound !== paintingVariationRound) setPaintingVariationRound(nextRound);
    setPaintingFrameworkBatch(next);
    await runPaintingIdeas(next, nextRound);
  }

  async function handlePaintingPreviousIdeas() {
    if (paintingFrameworkBatch <= 0) return;
    const previous = paintingFrameworkBatch - 1;
    setPaintingFrameworkBatch(previous);
    await runPaintingIdeas(previous, paintingVariationRound);
  }

  async function handlePaintingGeneratePrompt(
    idea: PaintingIdeaSummary,
    options?: { skipSeedanceScroll?: boolean; remixElements?: boolean }
  ) {
    if (!paintingProfile) return;
    if (getPaintingProductType(paintingProfile) !== paintingProductType || (idea.productType && idea.productType !== paintingProductType)) {
      setPaintingError('产品类型与创意方案不匹配，请重新生成方案。');
      return;
    }
    const usageKey = getPaintingIdeaUsageKey(paintingFrameworkBatch, paintingVariationRound, idea.id);
    const previousUsageCount = paintingIdeaUsageCounts[usageKey] || 0;
    const isContentDetailIdea = isHanging && Number(idea.directionNumber) === 29;
    const isWoodDetailIdea = isHanging && Number(idea.directionNumber) === 30;
    const isRotatingDetailIdea = isContentDetailIdea || isWoodDetailIdea;
    // 方向29每次复用都轮换“摆放×机位×路径”；其他方向仍只在用户点击换元素时变化。
    const elementVariationIndex = options?.remixElements
      ? previousUsageCount + 1
      : (isRotatingDetailIdea ? previousUsageCount : 0);
    const shouldAvoidPreviousPrompt = options?.remixElements || (isRotatingDetailIdea && previousUsageCount > 0);
    const woodReferenceRequirement = isWoodDetailIdea
      ? `本次Seedance参考图顺序：图1为挂画正面主图${paintingUpperWoodImage ? '，图2为上方实木压条高清图' : ''}${paintingLowerWoodImage ? `，图${paintingUpperWoodImage ? '3' : '2'}为下方实木压条高清图` : ''}。正面主图决定整体外观，木条细节图只决定对应木条的木纹、颜色、形状、粗细、截面、两端和画布连接。细节图里的背景、桌面、手或工具不属于产品，禁止复制。`
      : '';
    setPaintingError('');
    setPaintingSelectedIdea(idea);
    setPaintingFullPrompt('');
    setPaintingLoading('prompt');
    try {
      const requestProfile = getCurrentPaintingRequestProfile();
      const requestIdea = { ...idea, productType: paintingProductType };
      const { prompt, duration } = await generatePaintingIdeaPrompt(requestProfile, requestIdea, {
        productType: paintingProductType,
        durationMin: idea.durationMin || paintingPlan.durationMin,
        durationMax: idea.durationMax || paintingPlan.durationMax,
        ratio: paintingPlan.ratio,
        stylePreset: paintingPlan.stylePreset,
        newYearBaseStyle: paintingPlan.newYearBaseStyle,
        character: paintingPlan.character,
        audio: paintingPlan.audio,
        scene: paintingPlan.scene,
        extraRequirements: [paintingPlan.extraRequirements, woodReferenceRequirement, isOrnament ? ornamentVideoReferenceGuide(Boolean(ornamentReferences.side), 0) : ''].filter(Boolean).join('\n'),
        elementVariationIndex,
        previousPrompt: shouldAvoidPreviousPrompt ? paintingIdeaLastPrompts[usageKey] || '' : '',
      });
      const returnedType = prompt.trimStart().startsWith('【固定一体摆件物理锁定】') ? 'ornament' : prompt.trimStart().startsWith('【PVC背胶贴画物理锁定】') ? 'sticker' : 'hanging';
      if (returnedType !== paintingProductType) {
        throw new Error(`系统拦截了错误文案：当前选择的是${getPaintingProductLabel({ productType: paintingProductType })}，但后台返回了另一类产品规则。请重新分析产品后再生成。`);
      }
      setPaintingFullPrompt(prompt);
      const nextUsageCounts = {
        ...paintingIdeaUsageCounts,
        [usageKey]: previousUsageCount + 1,
      };
      const nextLastPrompts = {
        ...paintingIdeaLastPrompts,
        [usageKey]: prompt,
      };
      setPaintingIdeaUsageCounts(nextUsageCounts);
      setPaintingIdeaLastPrompts(nextLastPrompts);

      // 生成后自动填入右侧 Seedance 面板：提示词、时长、比例、挂画参考图。
      const ratio = paintingPlan.ratio || '9:16';
      const maxDuration = seedanceModel === 'doubao-seedance-2-5-260628' ? 30 : 15;
      const durationSeconds = Math.min(maxDuration, Math.max(4, Math.round(duration)));
      folderContext.current = null;
      setSeedancePrompt(prompt.trim());
      if (isWanVideoModel(seedanceModel)) setSeedanceGenerateAudio(paintingWanGenerateAudio);
      clearSeedanceDialogueReview();
      setSeedanceRatio(ratio);
      setSeedanceDuration(durationSeconds);
      const nextReferences = computeNextSeedanceReferencesWithPainting(Number(idea.directionNumber) || 0);
      setSeedanceReferences(nextReferences);
      setSeedancePromptHighlight(true);
      setTimeout(() => setSeedancePromptHighlight(false), 2000);
      if (!options?.skipSeedanceScroll) scrollToRef(seedancePromptRef);

      const historyItem: PaintingHistoryItem = {
        id: createMessageId('painting_history'),
        savedAt: new Date().toISOString(),
        title: [paintingProfile.name, idea.title].filter(Boolean).join(' · ') || idea.title,
        profile: paintingProfile,
        ideas: paintingIdeas,
        fullPrompt: prompt,
        uploadHistoryId: paintingUploadHistoryId || undefined,
        imageFileName: paintingImage?.fileName,
        ornamentReferenceHistoryIds: isOrnament ? ornamentReferenceHistoryIds : undefined,
        upperWoodUploadHistoryId: paintingUpperWoodUploadHistoryId || undefined,
        upperWoodImageFileName: paintingUpperWoodImage?.fileName,
        lowerWoodUploadHistoryId: paintingLowerWoodUploadHistoryId || undefined,
        lowerWoodImageFileName: paintingLowerWoodImage?.fileName,
        ratio,
        duration: durationSeconds,
        stylePreset: paintingPlan.stylePreset,
        plan: paintingPlan,
        ideaBatchCache: paintingIdeaBatchCache,
        ideaUsageCounts: nextUsageCounts,
        ideaLastPrompts: nextLastPrompts,
        frameworkBatch: paintingFrameworkBatch,
        totalBatches: paintingTotalBatches,
        variationRound: paintingVariationRound,
        creativeSessionId: paintingCreativeSessionId,
      };
      setPaintingHistory((previous) => {
        const next = mergePaintingHistoryItem(previous, historyItem);
        persistPaintingHistory(next);
        return next;
      });

      const directionNumber = Number(idea.directionNumber) || 0;
      let sourceImageHash: string | undefined;
      if (paintingImage?.file) {
        try {
          sourceImageHash = await sha256File(paintingImage.file);
        } catch {
          sourceImageHash = undefined;
        }
      }
      paintingSeedanceSourceRef.current = directionNumber > 0
        ? {
            prompt: prompt.trim(),
            productType: paintingProductType,
            directionNumber,
            variationRound: paintingVariationRound,
            creativeSessionId: paintingCreativeSessionId,
            imageHash: sourceImageHash,
            paintingName: String(paintingProfile.name || ''),
            paintingSubject: String(paintingProfile.subject || ''),
            uploadHistoryId: paintingUploadHistoryId || undefined,
          }
        : null;
      saveVideoDraft(prompt.trim(), nextReferences, {
        duration: durationSeconds, ratio, dialogue: [],
        generateAudio: isWanVideoModel(seedanceModel) ? paintingWanGenerateAudio : seedanceGenerateAudio,
      });
      return { prompt: prompt.trim(), duration: durationSeconds, references: nextReferences };
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '完整提示词生成失败，请稍后重试。');
    } finally {
      setPaintingLoading('idle');
    }
  }

  async function handlePaintingAutoGenerateVideo(
    idea: PaintingIdeaSummary,
    options?: { remixElements?: boolean }
  ) {
    if (paintingLoading !== 'idle' || isSeedanceLoading) return;
    const result = await handlePaintingGeneratePrompt(idea, {
      skipSeedanceScroll: true,
      remixElements: options?.remixElements,
    });
    if (!result) return;
    // 全自动流程必须带挂画参考图：无图直接终止，避免生成无画面的视频。
    const hasImage = result.references.some((ref) => ref.kind === 'image');
    if (!hasImage) {
      window.alert('提示词没有包含图片，已终止自动生成视频，请先加载产品正面参考图。');
      return;
    }
    // 手动生成 / 换元素再生成也写入方向使用记录，供“仅生成未使用方向”服务端持久化识别。
    let imageHash: string | undefined;
    if (paintingImage?.file) {
      try {
        imageHash = await sha256File(paintingImage.file);
      } catch {
        imageHash = undefined;
      }
    }
    await handleCreateSeedanceVideo({
      prompt: result.prompt,
      duration: result.duration,
      references: result.references,
      focusTaskStatus: true,
      imageHash,
      directionNumber: idea.directionNumber ? Number(idea.directionNumber) : undefined,
      variationRound: paintingVariationRound,
      creativeSessionId: paintingCreativeSessionId,
    });
  }

  // ---- 挂画全自动批量生成 ----

  function isPaintingBatchIdeaUsed(idea: PaintingIdeaSummary, variationRound: number): boolean {
    const directionNumber = Number(idea.directionNumber) > 0 ? Number(idea.directionNumber) : 0;
    return directionNumber > 0 && paintingUsedDirections.includes(directionNumber);
  }

  function orderPaintingBatchIdeas(ideas: PaintingIdeaSummary[]): PaintingIdeaSummary[] {
    const count = ideas.length;
    const directionOrder = paintingBatchStartOrder === 'random'
      ? paintingBatchRandomOrder
      : (() => {
          const startDirection = (Number(paintingBatchStartOrder.replace('group', '')) - 1) * 10 + 1;
          return Array.from({ length: count }, (_, index) => ((startDirection - 1 + index) % count) + 1);
        })();
    const orderIndex = new Map(directionOrder.map((direction, index) => [direction, index]));
    return [...ideas].sort((left, right) => {
      const leftDirection = Number(left.directionNumber) || 0;
      const rightDirection = Number(right.directionNumber) || 0;
      return (orderIndex.get(leftDirection) ?? 999) - (orderIndex.get(rightDirection) ?? 999);
    });
  }

  function selectPaintingBatchIdeas(ideas: PaintingIdeaSummary[]): PaintingIdeaSummary[] {
    const requestedCount = parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40);
    if (requestedCount === null) return [];
    const ordered = orderPaintingBatchIdeas(ideas);
    const available = paintingBatchOnlyUnused
      ? ordered.filter((idea) => !isPaintingBatchIdeaUsed(idea, paintingVariationRound))
      : ordered;
    return available.slice(0, requestedCount);
  }

  async function collectPaintingBatchIdeas(variationRound: number): Promise<PaintingIdeaSummary[]> {
    if (!paintingProfile) return [];
    const collected: PaintingIdeaSummary[] = [];
    const avoidIdeas = getRecentPaintingIdeasToAvoid();
    for (let batch = 0; batch < paintingTotalBatches; batch += 1) {
      setPaintingBatchPrepareStage(`正在准备第 ${batch + 1}/${paintingTotalBatches} 批`);
      const cacheKey = getPaintingBatchCacheKey(batch, variationRound);
      // 实时工作缓存：已成功的批次绝不重新调用豆包。
      let ideas = paintingIdeaBatchCacheRef.current[cacheKey];
      if (!ideas?.length) {
        const clientRequestId = getPaintingIdeaClientRequestId(cacheKey);
        try {
          const result = await generatePaintingIdeas(getCurrentPaintingRequestProfile(), paintingPlan, batch, {
            variationRound,
            avoidIdeas,
            clientRequestId,
          });
          if (result.ideas.some((item) => item.productType && item.productType !== paintingProductType)) {
            throw new Error('系统拦截了错误方案：后台返回的产品类型与当前选择不一致，请重新生成。');
          }
          result.ideas = result.ideas.map((item) => ({ ...item, productType: paintingProductType }));
          ideas = result.ideas;
          cachePaintingIdeaBatch(cacheKey, ideas);
          if (result.totalBatches > 0) setPaintingTotalBatches(result.totalBatches);
        } catch (error) {
          if (error instanceof Error && error.message.includes('任务已失效')) {
            // 幂等编号对应后台任务已失效：丢弃旧编号与旧缓存，下次“继续准备”重新生成当前批次。
            delete paintingIdeaClientRequestIdsRef.current[cacheKey];
            delete paintingIdeaBatchCacheRef.current[cacheKey];
          }
          setPaintingBatchPreparedBatches(batch);
          throw error;
        }
      }
      collected.push(...ideas);
      setPaintingBatchPreparedBatches(batch + 1);
    }
    // 校验方向编号完整且不重复：每条都有编号，且编号无重复。
    const directionNumbers = collected.map((idea) => Number(idea.directionNumber));
    const unique = new Set(directionNumbers);
    if (directionNumbers.some((n) => !Number.isFinite(n) || n <= 0) || unique.size !== directionNumbers.length) {
      throw new Error('创意方向编号不完整或存在重复，请重新准备创意方案。');
    }
    return collected;
  }

  function clearPaintingBatchPoll() {
    paintingBatchPollVersion.current += 1;
    if (paintingBatchPollTimerRef.current) {
      clearTimeout(paintingBatchPollTimerRef.current);
      paintingBatchPollTimerRef.current = null;
    }
  }

  async function pollPaintingBatch(runId: string) {
    clearPaintingBatchPoll();
    const version = paintingBatchPollVersion.current;
    try {
      const detail = await getPaintingBatchRun(runId);
      if (version !== paintingBatchPollVersion.current) return;
      setPaintingBatchDetail(detail);
      setPaintingBatchActiveRunId(runId);
      setPaintingBatchListError('');
      if (!PAINTING_BATCH_TERMINAL_STATUSES.includes(detail.run.status)) {
        paintingBatchPollTimerRef.current = setTimeout(() => void pollPaintingBatch(runId), 3000);
      }
    } catch (error) {
      if (version !== paintingBatchPollVersion.current) return;
      setPaintingBatchListError(error instanceof Error ? error.message : '读取批量任务进度失败');
      paintingBatchPollTimerRef.current = setTimeout(() => void pollPaintingBatch(runId), 5000);
    }
  }

  async function loadPaintingBatchRuns() {
    try {
      const runs = await listPaintingBatchRuns();
      setPaintingBatchRuns(runs);
      setPaintingBatchListError('');
      const active = runs.find((run) => ['running', 'paused', 'stopping'].includes(run.status));
      if (active && !paintingBatchActiveRunId) {
        setPaintingBatchActiveRunId(active.batchRunId);
        void pollPaintingBatch(active.batchRunId);
      }
    } catch (error) {
      setPaintingBatchListError(error instanceof Error ? error.message : '读取批量任务历史失败');
    }
  }

  async function handleDeletePaintingBatchRun(run: PaintingBatchRun) {
    if (!PAINTING_BATCH_TERMINAL_STATUSES.includes(run.status)) {
      setPaintingBatchListError('正在运行、暂停或停止收尾中的批次不能删除，请先终止并等待任务结束。');
      return;
    }
    const confirmed = window.confirm(
      `确定删除“${run.paintingName || '未命名挂画'}”的这条批量生成历史吗？\n\n只删除批次历史和任务明细，已经存入素材库的视频不会被删除。`
    );
    if (!confirmed) return;
    setPaintingBatchDeletingRunId(run.batchRunId);
    setPaintingBatchListError('');
    try {
      await deletePaintingBatchRun(run.batchRunId);
      setPaintingBatchRuns((previous) => previous.filter((item) => item.batchRunId !== run.batchRunId));
      if (paintingBatchActiveRunId === run.batchRunId) {
        clearPaintingBatchPoll();
        setPaintingBatchActiveRunId(null);
        setPaintingBatchDetail(null);
      }
    } catch (error) {
      setPaintingBatchListError(error instanceof Error ? error.message : '删除批量生成历史失败');
    } finally {
      setPaintingBatchDeletingRunId(null);
    }
  }

  async function handlePaintingContinueBatchRun(run: PaintingBatchRun) {
    if (paintingDraftBusy || !PAINTING_BATCH_TERMINAL_STATUSES.includes(run.status)) return;
    setPaintingHistoryRestoring(true);
    setPaintingError('');
    try {
      const response = await fetch(`/api/painting/history-images/${encodeURIComponent(run.imageHash)}/file`, { credentials: 'include' });
      if (!response.ok) throw new Error('历史原图无法恢复，请重新上传图片开启新任务。');
      const blob = await response.blob();
      const mimeType = blob.type || 'image/jpeg';
      const extension = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : mimeType.includes('gif') ? 'gif' : 'jpg';
      const file = new File([blob], `历史原图.${extension}`, { type: mimeType });
      if (await sha256File(file) !== run.imageHash) throw new Error('历史原图校验失败，无法安全续做。');
      const previewUrl = createMediaPreviewUrl(file);
      if (paintingImage) URL.revokeObjectURL(paintingImage.previewUrl);
      resetPaintingProductDraft();
      setPaintingImage({ kind: 'image', file, previewUrl, fileName: file.name });
      setPaintingUploadHistoryId(null);
      setPaintingProductType(getPaintingProductType(run.profile));
      const restoredBatchModel = SEEDANCE_BATCH_MODEL_OPTIONS.some((option) => option.value === run.model)
        ? run.model
        : SEEDANCE_BATCH_MODEL;
      setPaintingBatchModel(restoredBatchModel);
      setPaintingBatchResolution('480p');
      paintingBatchPreferenceRef.current[getPaintingProductType(run.profile)] = { model: restoredBatchModel, resolution: '480p' };
      if (run.profile.productType !== 'ornament') setPaintingProfile(run.profile);
      setPaintingPlan({ ...run.plan, newYearBaseStyle: run.plan.newYearBaseStyle || 'modern-minimal' });
      if (run.profile.productType === 'ornament') {
        setOrnamentWidthCm(Number(run.profile.widthCm) || 20);
        setOrnamentHeightCm(Number(run.profile.heightCm) || 20);
      }
      if (run.profile.productType === 'sticker') {
        setStickerWidthCm(Number(run.profile.widthCm) || 180);
        setStickerHeightCm(Number(run.profile.heightCm) || 60);
      }
      setPaintingVariationRound(run.variationRound);
      setPaintingCreativeSessionId(typeof run.options?.creativeSessionId === 'string' ? run.options.creativeSessionId : '');
      clearOrnamentReferences();
      clearPaintingWoodReference('upper');
      clearPaintingWoodReference('lower');
      if (getPaintingProductType(run.profile) === 'ornament') {
        const refs = run.options?.ornamentReferences as Partial<Record<'side' | 'back', { imageHash?: string; fileName?: string }>> | undefined;
        const restoredViews = await Promise.all((['back', 'side'] as const).map(async kind => {
          const reference = refs?.[kind];
          if (!reference?.imageHash) return kind === 'side';
          try {
            const query = new URLSearchParams({ batchRunId: run.batchRunId, ornamentView: kind });
            const response = await fetch(`/api/painting/history-images/${encodeURIComponent(reference.imageHash)}/file?${query}`, { credentials: 'include' });
            if (!response.ok) return false;
            const blob = await response.blob();
            const file = new File([blob], reference.fileName || '摆件参考图.jpg', { type: blob.type || 'image/jpeg' });
            if (await sha256File(file) !== reference.imageHash) return false;
            const historyId = await saveUploadHistory(file, 'image', `ornament-${kind}`);
            const nextReference: SelectedCreativeMedia = { kind: 'image', file, previewUrl: createMediaPreviewUrl(file), fileName: file.name };
            setOrnamentReferences(previous => ({ ...previous, [kind]: nextReference }));
            setOrnamentReferenceHistoryIds(previous => ({ ...previous, [kind]: historyId || undefined }));
            return true;
          } catch {
            return false;
          }
        }));
        if (run.profile.structureVersion === ORNAMENT_STRUCTURE_VERSION && restoredViews.every(Boolean)) {
          setPaintingProfile(run.profile);
        } else {
          setPaintingError('此批次缺少可用的本款参考图，请补齐本款正面和背面后重新分析。');
        }
      }
      setPaintingBatchOnlyUnused(true);
      setPaintingBatchRequestedCount('');
      setTimeout(() => scrollToRef(paintingPlanRef), 80);
    } catch (error) {
      setPaintingError(error instanceof Error ? error.message : '恢复批量任务失败。');
    } finally {
      setPaintingHistoryRestoring(false);
    }
  }

  async function handlePaintingOpenBatchConfirm(variationRoundOverride?: number) {
    if (!paintingProfile) {
      setPaintingError('请先完成产品分析。');
      return;
    }
    if (!paintingImage) {
      setPaintingError('请先上传产品正面图。');
      return;
    }
    setPaintingError('');
    setPaintingBatchPrepareFailed(false);
    setPaintingBatchPrepareError('');
    setPaintingBatchSubmitError('');
    setPaintingBatchPreparing(true);
    setPaintingBatchPrepareStage('正在检查已有创意方向');
    try {
      const variationRound = variationRoundOverride ?? paintingVariationRound;
      const ideas = await collectPaintingBatchIdeas(variationRound);
      const requiredIdeas = isOrnament ? 44 : 40;
      if (ideas.length < requiredIdeas) {
        throw new Error(`创意方向数量不足，已获取 ${ideas.length} 条，需要 ${requiredIdeas} 条。请先分批生成创意方案。`);
      }
      setPaintingBatchIdeas(ideas);
      setPaintingVariationRound(variationRound);

      setPaintingBatchPrepareStage('正在读取素材库文件夹');
      setPaintingBatchFolder('');
      setPaintingBatchFolderId(null);
      setPaintingBatchFolderList([]);
      const folders = await getVideoLibraryFolders();
      if (!folders.length) throw new Error('请先在视频素材库创建文件夹，再开始批量生成。');
      const availableFolders = folders;
      let imageHash = '';
      try {
        imageHash = await sha256File(paintingImage.file);
      } catch {
        // 图片哈希计算失败时，只按本次作品内容匹配。
      }
      const batchPaintingHint = paintingProfile.name || extractProductHintFromFileName(paintingImage?.fileName);
      const choice = await resolvePaintingVideoLibraryFolder({
        folders: availableFolders,
        lastFolder: loadLastVideoLibraryFolder(),
        requireMatch: true,
        painting: batchPaintingHint ? { ...paintingProfile, name: batchPaintingHint } : paintingProfile,
        productType: paintingProductType,
        loadBinding: imageHash
          ? () => getPaintingFolderBinding(imageHash, '', paintingProductType)
          : undefined,
      });
      setPaintingBatchPrepareStage('正在读取已使用方向');
      if (imageHash) {
        try {
          const used = await getPaintingUsedDirections(imageHash, variationRound, paintingProductType, paintingCreativeSessionId);
          setPaintingUsedDirections(Array.isArray(used) ? used : []);
        } catch {
          setPaintingUsedDirections([]);
        }
      } else {
        setPaintingUsedDirections([]);
      }
      setPaintingBatchFolderList(folderOptions(availableFolders, choice.recommendations));
      setPaintingBatchFolder(choice.folder);
      setPaintingBatchFolderId(choice.folderId);
      setPaintingBatchFolderChoiceSource(choice.source);
      setShowPaintingBatchFolderChoices(!choice.folder);
      if (paintingBatchStartOrder === 'random') {
        setPaintingBatchRandomOrder(createRandomPaintingDirectionOrder(isOrnament ? 44 : 40));
      }
      setPaintingBatchPrepareStage('');
      setPaintingBatchConfirmOpen(true);
    } catch (error) {
      const friendly = describePaintingNetworkError(error, '准备批量生成失败，请稍后重试。');
      setPaintingError(friendly);
      setPaintingBatchPrepareError(friendly);
      setPaintingBatchPrepareFailed(true);
    } finally {
      setPaintingBatchPreparing(false);
      setPaintingBatchPrepareStage('');
    }
  }

  async function handlePaintingStartNextBatchRound() {
    if (paintingBatchPreparing || paintingBatchCreating || paintingBatchConfirming) return;
    const nextRound = paintingVariationRound + 1;
    setPaintingBatchConfirmOpen(false);
    setPaintingVariationRound(nextRound);
    setPaintingUsedDirections([]);
    setPaintingBatchIdeas([]);
    batchCreationRequestIdRef.current = null;
    await handlePaintingOpenBatchConfirm(nextRound);
  }

  function buildPaintingBatchCreateOptions(ideas: PaintingIdeaSummary[], creationRequestId: string) {
    const requestedCount = parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) ?? (isOrnament ? 44 : 40);
    return {
      file: paintingImage!.file,
      upperWoodFile: !isHanging ? null : paintingUpperWoodImage?.file || null,
      lowerWoodFile: !isHanging ? null : paintingLowerWoodImage?.file || null,
      ornamentSideFile: isOrnament ? ornamentReferences.side?.file || null : null,
      ornamentBackFile: isOrnament ? ornamentReferences.back?.file || null : null,
      profile: getCurrentPaintingRequestProfile(),
      plan: paintingPlan,
      ideas,
      totalDirections: requestedCount,
      startOrder: paintingBatchStartOrder,
      requestedCount,
      model: paintingBatchModel,
      resolution: paintingBatchResolution,
      ratio: paintingPlan.ratio || seedanceRatio,
      variationRound: paintingVariationRound,
      creativeSessionId: paintingCreativeSessionId,
      generateAudio: isWanVideoModel(paintingBatchModel) ? paintingWanGenerateAudio : seedanceGenerateAudio,
      watermark: seedanceWatermark,
      stylePreset: paintingPlan.stylePreset,
      uploadHistoryId: paintingUploadHistoryId,
      targetFolderId: paintingBatchFolderId,
      targetFolderName: paintingBatchFolder,
      onlyUnused: paintingBatchOnlyUnused,
      autoEnhance480p: true,
      creationRequestId,
    };
  }

  function enterPaintingBatchProgress(batchRunId: string, recovered = false) {
    // 已明确拿到批次编号，本次幂等请求已完成；下一次主动创建必须使用新编号。
    batchCreationRequestIdRef.current = null;
    setPaintingBatchConfirmOpen(false);
    setPaintingBatchCreating(false);
    setPaintingBatchConfirming(false);
    setPaintingBatchUnconfirmed(false);
    setPaintingBatchSubmitError('');
    setPaintingBatchPrepareStage('');
    setPaintingBatchDetail(null);
    setPaintingBatchActiveRunId(batchRunId);
    setPaintingBatchListError('');
    if (recovered) {
      setPaintingError('批次已创建，已恢复进度。');
    }
    paintingBatchScrollRequestedRef.current = true;
    void pollPaintingBatch(batchRunId);
  }

  // 创建批次 POST 响应丢失后的自动确认：保留同一幂等编号，先用 by-request 查询，查不到再用同一编号重试创建。
  async function confirmPaintingBatchCreation(ideas: PaintingIdeaSummary[], creationRequestId: string) {
    setPaintingBatchConfirming(true);
    setPaintingBatchPrepareStage('正在确认批次是否已经创建');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
      try {
        const found = await getPaintingBatchRunByRequest(creationRequestId);
        if (found.found && found.detail) {
          setPaintingBatchDetail(found.detail);
          enterPaintingBatchProgress(found.detail.run.batchRunId, true);
          return;
        }
      } catch {
        // 查询失败继续下一轮。
      }
      // 暂未查到：用同一个幂等编号安全重试创建 POST（后端幂等，不会重复扣费）。
      try {
        const result = await createPaintingBatchRun(buildPaintingBatchCreateOptions(ideas, creationRequestId));
        saveLastVideoLibraryFolder(paintingBatchFolder);
        enterPaintingBatchProgress(result.batchRunId);
        return;
      } catch (error) {
        if (!isPaintingCreationOutcomeUnknown(error)) {
          // 明确的业务/鉴权错误不再盲试。
          const message = describePaintingNetworkError(error, '创建批量任务失败，请稍后重试。');
          setPaintingError(message);
          setPaintingBatchSubmitError(message);
          setPaintingBatchConfirming(false);
          setPaintingBatchPrepareStage('');
          return;
        }
      }
    }
    // 仍无法确认：绝不自动生成新编号再次创建 40 条。
    setPaintingBatchConfirming(false);
    setPaintingBatchPrepareStage('');
    setPaintingBatchUnconfirmed(true);
    const message = '暂时无法确认批次是否创建成功。请先查看批量生成历史，系统不会自动创建第二个批次。';
    setPaintingError(message);
    setPaintingBatchSubmitError(message);
  }

  async function handlePaintingConfirmBatch(confirmed720p = false) {
    if (!paintingBatchFolder || !paintingBatchFolderList.some(item => item.folder === paintingBatchFolder)) {
      setPaintingBatchSubmitError('请先选择本批次要保存的素材库文件夹。');
      return;
    }
    if (!paintingImage || !paintingProfile) {
      const message = '当前挂画资料已经失效，请关闭弹窗并重新选择图片。';
      setPaintingError(message);
      setPaintingBatchSubmitError(message);
      return;
    }
    if (paintingBatchCreating || paintingBatchConfirming) return;
    setPaintingBatchSubmitError('');
    const requestedCount = parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40);
    if (requestedCount === null) {
      const message = `生成数量请输入1到${isOrnament ? 44 : 40}之间的整数，留空则默认生成${isOrnament ? 44 : 40}条。`;
      setPaintingError(message);
      setPaintingBatchSubmitError(message);
      return;
    }
    const orderedIdeas = orderPaintingBatchIdeas(paintingBatchIdeas);
    const selectedIdeas = selectPaintingBatchIdeas(paintingBatchIdeas);
    if (!selectedIdeas.length) {
      const message = '没有可生成的方向：当前轮次的方向都已使用过。可取消“仅生成未使用方向”或换一轮再试。';
      setPaintingError(message);
      setPaintingBatchSubmitError(message);
      return;
    }
    if (String(paintingBatchResolution).toLowerCase() === '720p' && confirmed720p !== true) {
      setResolution720pConfirm({
        sceneLabel: `${getPaintingProductLabel(paintingProfile)}全自动批量生成`,
        detail: `本次将使用 720P 批量生成 ${selectedIdeas.length} 条视频`,
        onConfirm: () => {
          setResolution720pConfirm(null);
          void handlePaintingConfirmBatch(true);
        },
        onSwitchTo480p: () => {
          setResolution720pConfirm(null);
          setPaintingBatchResolution('480p');
          paintingBatchPreferenceRef.current[paintingProductType] = {
            model: paintingBatchModel,
            resolution: '480p',
          };
          batchCreationRequestIdRef.current = null;
        },
      });
      return;
    }
    setPaintingBatchCreating(true);
    setPaintingBatchUnconfirmed(false);
    setPaintingBatchListError('');
    // 同一次确认操作的所有网络重试必须复用同一个编号；只有图片/方案/轮次/方向集合变化才重新生成。
    if (!batchCreationRequestIdRef.current) {
      batchCreationRequestIdRef.current = generatePaintingRequestId('batch');
    }
    const creationRequestId = batchCreationRequestIdRef.current;
    try {
      const result = await createPaintingBatchRun(buildPaintingBatchCreateOptions(orderedIdeas, creationRequestId));
      saveLastVideoLibraryFolder(paintingBatchFolder);
      enterPaintingBatchProgress(result.batchRunId);
    } catch (error) {
      setPaintingBatchCreating(false);
      if (!isPaintingCreationOutcomeUnknown(error)) {
        const message = describePaintingNetworkError(error, '创建批量任务失败，请稍后重试。');
        setPaintingError(message);
        setPaintingBatchSubmitError(message);
        return;
      }
      // 网络错误：批次可能已创建但响应丢失，进入自动确认（绝不更换编号）。
      await confirmPaintingBatchCreation(orderedIdeas, creationRequestId);
    }
  }

  async function handlePaintingBatchAction(action: 'pause' | 'resume' | 'stop') {
    const runId = paintingBatchActiveRunId;
    if (!runId) return;
    if (action === 'stop') {
      const confirmed = window.confirm('终止后不会取消已提交给 Seedance 的任务，已提交任务会继续生成并自动存入素材库；仅停止排队中与后续任务。确定要终止吗？');
      if (!confirmed) return;
    }
    setPaintingBatchActionLoading(action);
    setPaintingBatchListError('');
    try {
      if (action === 'pause') await pausePaintingBatchRun(runId);
      else if (action === 'resume') await resumePaintingBatchRun(runId);
      else await stopPaintingBatchRun(runId);
      void pollPaintingBatch(runId);
    } catch (error) {
      setPaintingBatchListError(error instanceof Error ? error.message : '批量任务操作失败');
    } finally {
      setPaintingBatchActionLoading(null);
    }
  }

  // 查询原任务：仅回查已有的上游任务或重新入库。
  async function handlePaintingBatchQueryTask(taskId: number) {
    const runId = paintingBatchActiveRunId;
    setPaintingBatchListError('');
    try {
      await retryPaintingBatchTask(taskId);
      if (runId) void pollPaintingBatch(runId);
    } catch (error) {
      setPaintingBatchListError(error instanceof Error ? error.message : '查询原任务失败');
    }
  }

  // 重新提交：确认原请求未被受理后，再创建新任务。
  async function handlePaintingBatchResubmitTask(taskId: number) {
    const runId = paintingBatchActiveRunId;
    setPaintingBatchListError('');
    const model = paintingBatchDetail?.run.model;
    const modelLabel = model ? getSeedanceModelLabel(model as SeedanceModelId) : '原批次模型';
    const ok = window.confirm(
      `重新提交会再次调用${modelLabel}，可能重复扣费。请先在对应平台确认原请求未被受理，再重新提交。`
    );
    if (!ok) return;
    try {
      await resubmitPaintingBatchTask(taskId, { confirm: true });
      if (runId) void pollPaintingBatch(runId);
    } catch (error) {
      setPaintingBatchListError(error instanceof Error ? error.message : '重新提交任务失败');
    }
  }

  useEffect(() => {
    if (reverseMode !== 'painting') return;
    let cancelled = false;
    (async () => {
      try {
        const runs = await listPaintingBatchRuns();
        if (cancelled) return;
        setPaintingBatchRuns(runs);
        setPaintingBatchListError('');
        const active = runs.find((run) => ['running', 'paused', 'stopping'].includes(run.status));
        if (active && !paintingBatchActiveRunId) {
          setPaintingBatchActiveRunId(active.batchRunId);
          void pollPaintingBatch(active.batchRunId);
        }
      } catch (error) {
        if (!cancelled) {
          setPaintingBatchListError(error instanceof Error ? error.message : '读取批量任务历史失败');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reverseMode]);

  useEffect(() => () => clearPaintingBatchPoll(), []);

  useEffect(() => {
    if (!taskDestination) return;
    if (taskDestination.kind === 'batch') {
      setReverseMode('painting');
      setPaintingBatchActiveRunId(taskDestination.id);
      paintingBatchScrollRequestedRef.current = true;
      void pollPaintingBatch(taskDestination.id);
      return;
    }

    let elementId: string | undefined;
    const fallback = taskDestination.kind === 'analysis' ? analysisScrollRef : seedanceTaskStatusRef;
    if (taskDestination.kind === 'analysis') {
      if (reverseMode === 'painting') setReverseMode(taskDestination.mode ?? 'direct');
      if (taskDestination.id) elementId = `creative-analysis-${taskDestination.id}`;
    } else if (taskDestination.id && taskDestination.id !== seedanceTask?.taskId) {
      const historyItem = seedanceHistory.find((item) => item.taskId === taskDestination.id);
      if (historyItem) {
        setSelectedHistoryDate(toISODate(historyItem.savedAt));
        elementId = `creative-video-task-${historyItem.taskId}`;
        if (!historyItem.videoUrl && !isSeedanceTerminalStatus(historyItem.status)) {
          void querySeedanceTask(historyItem.taskId).then(updateSeedanceHistoryTask).catch(() => {});
        }
      }
    }
    const frame = requestAnimationFrame(() => {
      const target = (elementId && document.getElementById(elementId)) || fallback.current;
      target?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
    // Only a new click from the capsule may change the selected record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskDestination]);


  function computeSeedanceReferencesWithImages(images: SelectedCreativeMedia[]): SeedanceReferenceFile[] {
    const isSeedance25 = seedanceModel === 'doubao-seedance-2-5-260628';
    const maxImageCount = isSeedance25 ? 30 : 9;
    let nextReferences = [...seedanceReferences];
    for (const image of images) {
      if (image.kind !== 'image') continue;
      // 按文件名去重：右侧已有同名参考图时不再重复追加。
      if (nextReferences.some((ref) => ref.kind === 'image' && ref.fileName === image.fileName)) continue;
      if (nextReferences.filter((ref) => ref.kind === 'image').length >= maxImageCount) break;
      nextReferences = [
        ...nextReferences,
        {
          id: createMessageId('seedance_ref'),
          kind: 'image',
          file: image.file,
          previewUrl: createMediaPreviewUrl(image.file),
          fileName: image.fileName,
        },
      ];
    }
    return nextReferences;
  }

  function replaceSeedanceReferencesWithImages(images: SelectedCreativeMedia[]) {
    const isSeedance25 = seedanceModel === 'doubao-seedance-2-5-260628';
    const maxImageCount = isSeedance25 ? 30 : 9;
    const seenFiles = new Set<File>();
    const nextReferences = images
      .filter((image) => {
        if (image.kind !== 'image' || seenFiles.has(image.file)) return false;
        seenFiles.add(image.file);
        return true;
      })
      .slice(0, maxImageCount)
      .map((image) => ({
        id: createMessageId('seedance_ref'),
        kind: 'image' as const,
        file: image.file,
        previewUrl: createMediaPreviewUrl(image.file),
        fileName: image.fileName,
        source: 'reverse-image' as const,
        ornamentView: image.ornamentView,
      }));

    setSeedanceReferences((previous) => {
      const clipAssets = previous.filter((item) => item.source === 'clip-audio' || (item.source === 'clip-required-image' && !nextReferences.some(reference => reference.ornamentView)));
      previous.forEach((item) => {
        if (!clipAssets.includes(item) && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [...nextReferences, ...clipAssets];
    });
  }

  function computeSeedanceReferencesWithImage(image: SelectedCreativeMedia | null): SeedanceReferenceFile[] {
    return computeSeedanceReferencesWithImages(image ? [image] : []);
  }

  function computeNextSeedanceReferencesWithPainting(directionNumber = 0): SeedanceReferenceFile[] {
    const images: Array<{ image: SelectedCreativeMedia | null; ornamentView?: OrnamentView }> = isOrnament
      ? [{ image: paintingImage, ornamentView: 'front' }, { image: ornamentReferences.back, ornamentView: 'back' }, { image: ornamentReferences.side, ornamentView: 'side' }]
      : [{ image: paintingImage }];
    if (isHanging && directionNumber === 30) images.push({ image: paintingUpperWoodImage }, { image: paintingLowerWoodImage });
    return images.flatMap(({ image, ornamentView }) => image ? [{
      id: createMessageId('seedance_ref'),
      kind: 'image' as const,
      file: image.file,
      previewUrl: createMediaPreviewUrl(image.file),
      fileName: image.fileName,
      ornamentView,
    }] : []);
  }

  function appendPaintingToSeedanceReferences() {
    setSeedanceReferences(computeNextSeedanceReferencesWithPainting(Number(paintingSelectedIdea?.directionNumber) || 0));
  }

  async function handlePaintingLoadHistory(item: PaintingHistoryItem) {
    if (paintingLoading !== 'idle' || paintingBatchPreparing || paintingBatchCreating || paintingBatchConfirming) return;
    const restoredType = getPaintingProductType(item.profile);
    resetPaintingProductDraft();
    setPaintingProductType(restoredType);
    const batchPreference = paintingBatchPreferenceRef.current[restoredType];
    setPaintingBatchModel(batchPreference.model);
    setPaintingBatchResolution(batchPreference.resolution);
    if (item.profile.productType === 'ornament') {
      setOrnamentWidthCm(Number(item.profile.widthCm) || 20);
      setOrnamentHeightCm(Number(item.profile.heightCm) || 20);
    }
    if (item.profile.productType === 'sticker') {
      setStickerWidthCm(Number(item.profile.widthCm) || 180);
      setStickerHeightCm(Number(item.profile.heightCm) || 60);
    }
    let restoredHistoryItem = item.uploadHistoryId
      ? await getUploadHistoryItem(item.uploadHistoryId).catch(() => null)
      : null;

    if (!restoredHistoryItem && item.imageFileName) {
      const summaries = await loadUploadHistorySummaries('image').catch(() => []);
      const matchingSummary = summaries.find((summary) => summary.name === item.imageFileName);
      if (matchingSummary) {
        restoredHistoryItem = await getUploadHistoryItem(matchingSummary.id).catch(() => null);
      }
    }

    let restoredFile = restoredHistoryItem?.kind === 'image' ? blobToFile(restoredHistoryItem) : null;
    let resolvedUploadHistoryId = restoredHistoryItem?.id || null;
    if (!restoredFile && item.thumbnail) {
      restoredFile = thumbnailDataUrlToFile(
        item.thumbnail,
        item.imageFileName || `${item.profile?.name || '挂画'}-历史缩略图.jpg`,
      );
      if (restoredFile) {
        resolvedUploadHistoryId = await saveUploadHistory(restoredFile, 'image').catch(() => 0) || null;
        if (resolvedUploadHistoryId) await refreshUploadHistories();
      }
    }

    if (restoredFile) {
      const previewUrl = createMediaPreviewUrl(restoredFile);
      if (paintingImage) URL.revokeObjectURL(paintingImage.previewUrl);
      setPaintingImage({ kind: 'image', file: restoredFile, previewUrl, fileName: restoredFile.name });
      setPaintingUploadHistoryId(resolvedUploadHistoryId);
      if (resolvedUploadHistoryId && item.uploadHistoryId !== resolvedUploadHistoryId) {
        setPaintingHistory((previous) => {
          const next = previous.map((historyItem) => historyItem.id === item.id
            ? { ...historyItem, uploadHistoryId: resolvedUploadHistoryId || undefined, imageFileName: restoredFile?.name }
            : historyItem);
          persistPaintingHistory(next);
          return next;
        });
      }
    } else {
      if (paintingImage) URL.revokeObjectURL(paintingImage.previewUrl);
      setPaintingImage(null);
      setPaintingUploadHistoryId(null);
      setPaintingError('这条旧历史记录没有可恢复的图片，请从历史图片中重新选择一次原图。');
    }

    clearOrnamentReferences();
    if (restoredType === 'ornament') {
      const restoredViews = await Promise.all((['back', 'side'] as const).map(async kind => {
        const historyId = item.ornamentReferenceHistoryIds?.[kind];
        if (!historyId) return kind === 'side';
        const history = await getUploadHistoryItem(historyId).catch(() => null);
        if (history?.kind !== 'image' || history.scope !== `ornament-${kind}`) return false;
        const file = blobToFile(history);
        const nextReference: SelectedCreativeMedia = { kind: 'image', file, previewUrl: createMediaPreviewUrl(file), fileName: file.name };
        setOrnamentReferences(previous => ({ ...previous, [kind]: nextReference }));
        setOrnamentReferenceHistoryIds(previous => ({ ...previous, [kind]: historyId }));
        return true;
      }));
      if (item.profile.structureVersion !== ORNAMENT_STRUCTURE_VERSION || !restoredFile || !restoredViews.every(Boolean)) {
        if (item.plan) setPaintingPlan({ ...item.plan, newYearBaseStyle: item.plan.newYearBaseStyle || 'modern-minimal' });
        setPaintingError('请补齐本款正面和背面，重新分析摆件后再生成。');
        return;
      }
    }

    const restoreWoodReference = async (kind: 'upper' | 'lower', historyId?: number) => {
      const history = historyId ? await getUploadHistoryItem(historyId).catch(() => null) : null;
      const file = history?.kind === 'image' ? blobToFile(history) : null;
      clearPaintingWoodReference(kind);
      if (!file) return;
      const selected = { kind: 'image' as const, file, previewUrl: createMediaPreviewUrl(file), fileName: file.name };
      if (kind === 'upper') {
        setPaintingUpperWoodImage(selected);
        setPaintingUpperWoodUploadHistoryId(historyId || null);
      } else {
        setPaintingLowerWoodImage(selected);
        setPaintingLowerWoodUploadHistoryId(historyId || null);
      }
    };
    await Promise.all([
      restoreWoodReference('upper', restoredType === 'hanging' ? item.upperWoodUploadHistoryId : undefined),
      restoreWoodReference('lower', restoredType === 'hanging' ? item.lowerWoodUploadHistoryId : undefined),
    ]);
    const restoredBatch = item.frameworkBatch || 0;
    const restoredRound = item.variationRound || 0;
    const restoredUsageCounts = { ...(item.ideaUsageCounts || {}) };
    const restoredLastPrompts = { ...(item.ideaLastPrompts || {}) };
    // 旧版历史没有保存使用状态时，至少从标题中恢复最后一次使用的方向。
    if (Object.keys(restoredUsageCounts).length === 0 && item.fullPrompt) {
      const lastUsedIdea = (item.ideas || []).find((idea) => item.title.endsWith(idea.title));
      if (lastUsedIdea) {
        const usageKey = getPaintingIdeaUsageKey(restoredBatch, restoredRound, lastUsedIdea.id);
        restoredUsageCounts[usageKey] = 1;
        restoredLastPrompts[usageKey] = item.fullPrompt;
      }
    }
    setPaintingProfile(item.profile);
    setPaintingIdeas(item.ideas || []);
    setPaintingFullPrompt(item.fullPrompt || '');
    setPaintingSelectedIdea(null);
    setPaintingIdeaBatchCache(item.ideaBatchCache || {});
    setPaintingIdeaUsageCounts(restoredUsageCounts);
    setPaintingIdeaLastPrompts(restoredLastPrompts);
    setPaintingFrameworkBatch(restoredBatch);
    setPaintingTotalBatches(getPaintingProductType(item.profile) === 'ornament' ? 5 : (item.totalBatches || 4));
    setPaintingVariationRound(restoredRound);
    setPaintingCreativeSessionId(item.creativeSessionId || '');
    if (item.plan) {
      setPaintingPlan({ ...item.plan, newYearBaseStyle: item.plan.newYearBaseStyle || 'modern-minimal' });
    } else {
      setPaintingPlan((previous) => ({
        ...previous,
        ratio: item.ratio || previous.ratio,
        stylePreset: item.stylePreset || previous.stylePreset,
      }));
    }
    if (restoredFile) setPaintingError('');
  }

  function handlePaintingDeleteHistory(id: string) {
    setPaintingHistory((previous) => {
      const next = previous.filter((item) => item.id !== id);
      persistPaintingHistory(next);
      return next;
    });
  }

  async function handleImageToVideoPaintingChange(file: File | null) {
    setRequestError('');
    if (!file) return;
    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('挂画参考素材必须是图片格式。');
      }
      if (file.size > MAX_VIDEO_SIZE_BYTES) {
        throw new Error('挂画参考图片请控制在 150MB 以内。');
      }
      const previewUrl = createMediaPreviewUrl(file);
      if (imageToVideoPainting) {
        URL.revokeObjectURL(imageToVideoPainting.previewUrl);
      }
      setImageToVideoPainting({ kind: 'image', file, previewUrl, fileName: file.name });
      await saveUploadHistory(file, 'image');
      await refreshUploadHistories();
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : '挂画参考图片读取失败，请换一张再试。');
    } finally {
      if (imageToVideoPaintingInputRef.current) {
        imageToVideoPaintingInputRef.current.value = '';
      }
    }
  }

  function clearImageToVideoPainting() {
    if (imageToVideoPainting) {
      URL.revokeObjectURL(imageToVideoPainting.previewUrl);
    }
    setImageToVideoPainting(null);
    if (imageToVideoPaintingInputRef.current) {
      imageToVideoPaintingInputRef.current.value = '';
    }
  }

  async function handleReplaceImageChange(file: File | null) {
    setRequestError("");
    if (!file) return;
    try {
      if (!file.type.startsWith('image/')) {
        setRequestError('替换参考图必须是图片格式');
        return;
      }
      if (file.size > MAX_VIDEO_SIZE_BYTES) {
        setRequestError('图片请控制在 150MB 以内。');
        return;
      }
      const previewUrl = createMediaPreviewUrl(file);
      if (replaceImage) {
        URL.revokeObjectURL(replaceImage.previewUrl);
      }
      clearReplacementReferences();
      setReplaceImage({
        kind: 'image',
        file,
        previewUrl,
        fileName: file.name,
      });

      await saveUploadHistory(file, 'image');
      await refreshUploadHistories();
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : '图片读取失败，请换一张再试。');
    } finally {
      if (replaceImageInputRef.current) {
        replaceImageInputRef.current.value = '';
      }
    }
  }

  function clearReplaceImage() {
    if (replaceImage) {
      URL.revokeObjectURL(replaceImage.previewUrl);
    }
    setReplaceImage(null);
    clearReplacementReferences();
    setRequestError("");
    if (replaceImageInputRef.current) {
      replaceImageInputRef.current.value = '';
    }
  }

  async function selectVideoFromHistory(item: { id: number; name: string; timestamp: number; previewUrl: string }) {
    const found = await getUploadHistoryItem(item.id);
    if (!found) return;
    const file = blobToFile(found);
    const previewUrl = createMediaPreviewUrl(file);
    if (selectedMedia) {
      URL.revokeObjectURL(selectedMedia.previewUrl);
    }
    setSelectedMedia({ kind: 'video', file, previewUrl, fileName: file.name });
  }

  async function openVideoHistoryPreview(item: UploadHistoryPreviewItem, source: 'video' | 'video-edit-video' = 'video') {
    const found = await getUploadHistoryItem(item.id);
    if (!found) return;
    const previewUrl = URL.createObjectURL(found.blob);
    setHistoryPreviewItem({
      id: item.id,
      name: item.name,
      timestamp: item.timestamp,
      previewUrl,
      duration: item.duration,
      kind: 'video',
      source,
      ownedPreviewUrl: true,
    });
    if (Number.isFinite(item.duration) && item.duration && item.duration > 0) {
      rememberHistoryVideoDuration(item.id, item.duration);
    }
  }

  async function openImageHistoryPreview(item: UploadHistoryPreviewItem, source: 'image-creative' | 'image-seedance' | 'video-edit-image') {
    if (item.previewUrl) {
      setHistoryPreviewItem({
        id: item.id,
        name: item.name,
        timestamp: item.timestamp,
        previewUrl: item.previewUrl,
        kind: 'image',
        source,
      });
      return;
    }

    const found = await getUploadHistoryItem(item.id);
    if (!found) return;
    const previewUrl = URL.createObjectURL(found.blob);
    setHistoryPreviewItem({
      id: item.id,
      name: item.name,
      timestamp: item.timestamp,
      previewUrl,
      kind: 'image',
      source,
      ownedPreviewUrl: true,
    });
  }

  function rememberHistoryVideoDuration(id: number, seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    setHistoryVideoDurations((previous) => {
      if (Math.abs((previous[id] || 0) - seconds) < 0.5) return previous;
      return { ...previous, [id]: seconds };
    });
  }

  async function selectHistoryPreviewItem(item: HistoryPreviewItem) {
    if (item.source === 'video') {
      await selectVideoFromHistory(item);
    } else if (item.source === 'image-creative') {
      if (reverseMode === 'painting') {
        await selectPaintingFromHistory(item);
      } else {
        await selectImageFromHistory(item, reverseMode !== 'image');
      }
    } else if (item.source === 'video-edit-video' || item.source === 'video-edit-image') {
      const found = await getUploadHistoryItem(item.id);
      if (found) {
        await handleVideoEditReference(blobToFile(found), item.source === 'video-edit-video' ? 'video' : 'image');
      }
    } else {
      await selectSeedanceReferenceFromHistory(item, 'image');
    }
    setShowHistoryModal(false);
    setHistoryPreviewItem(null);
  }

  async function selectImageFromHistory(item: { id: number; name: string; timestamp: number; previewUrl: string }, forReplace: boolean) {
    const found = await getUploadHistoryItem(item.id);
    if (!found) return;
    const file = blobToFile(found);
    const previewUrl = createMediaPreviewUrl(file);
    if (forReplace) {
      if (replaceImage) {
        URL.revokeObjectURL(replaceImage.previewUrl);
      }
      clearReplacementReferences();
      setReplaceImage({ kind: 'image', file, previewUrl, fileName: file.name });
    } else {
      if (selectedMedia) {
        URL.revokeObjectURL(selectedMedia.previewUrl);
      }
      setSelectedMedia({ kind: 'image', file, previewUrl, fileName: file.name });
    }
  }

  async function selectPaintingFromHistory(item: { id: number; name: string; timestamp: number; previewUrl: string }) {
    const found = await getUploadHistoryItem(item.id);
    if (!found) return;
    const file = blobToFile(found);
    const previewUrl = createMediaPreviewUrl(file);
    if (paintingImage) {
      URL.revokeObjectURL(paintingImage.previewUrl);
    }
    clearOrnamentReferences();
    clearPaintingWoodReference('upper');
    clearPaintingWoodReference('lower');
    setPaintingImage({ kind: 'image', file, previewUrl, fileName: file.name });
    setPaintingUploadHistoryId(item.id);
    setPaintingProfile(null);
    setPaintingIdeas([]);
    setPaintingIdeaBatchCache({});
    setPaintingSelectedIdea(null);
    setPaintingFullPrompt('');
    setPaintingIdeaUsageCounts({});
    setPaintingIdeaLastPrompts({});
    setPaintingFrameworkBatch(0);
    setPaintingVariationRound(0);
    setPaintingCreativeSessionId(generatePaintingRequestId('session'));
    setPaintingError('');
  }

  async function handleDeleteVideoHistory(id: number) {
    await deleteUploadHistory(id);
    setHistoryPreviewItem((previous) => previous?.kind === 'video' && previous.id === id ? null : previous);
    setHistoryVideoDurations((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setVideoHistory((previous) => {
      const item = previous.find((p) => p.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return previous.filter((p) => p.id !== id);
    });
  }

  async function handleDeleteImageHistory(id: number) {
    await deleteUploadHistory(id);
    setHistoryPreviewItem((previous) => previous?.kind === 'image' && previous.id === id ? null : previous);
    setImageHistory((previous) => {
      const item = previous.find((p) => p.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return previous.filter((p) => p.id !== id);
    });
  }

  async function selectSeedanceReferenceFromHistory(item: { id: number; name: string; timestamp: number; previewUrl: string }, kind: 'image' | 'video') {
    const found = await getUploadHistoryItem(item.id);
    if (!found) return;

    const file = blobToFile(found);
    const previewUrl = createMediaPreviewUrl(file);

    setSeedanceReferences((previous) => {
      const imageCount = previous.filter((r) => r.kind === 'image').length;
      const videoCount = previous.filter((r) => r.kind === 'video').length;
      const audioCount = previous.filter((r) => r.kind === 'audio').length;

      if (kind === 'image' && imageCount >= 9) {
        setSeedanceError('参考图片最多上传 9 张。');
        return previous;
      }
      if (kind === 'video') {
        if (!publicBaseUrlConfigured) {
          setSeedanceError('视频参考功能仅线上环境可用，本地开发不支持上传视频参考素材。');
          return previous;
        }
        if (videoCount >= 3) {
          setSeedanceError('参考视频最多上传 3 个。');
          return previous;
        }
        if (file.size > 50 * 1024 * 1024) {
          setSeedanceError('参考视频单个文件不能超过 50MB。');
          return previous;
        }
      }

      return [
        ...previous,
        {
          id: createMessageId('seedance_ref'),
          kind,
          file,
          previewUrl,
          fileName: file.name,
        },
      ];
    });
  }

  async function copyMessageContent(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessageId(id);
      setTimeout(() => setCopiedMessageId((current) => (current === id ? null : current)), 2000);
    } catch {
      // Fallback for environments without clipboard API
    }
  }

  function addNotebookItem() {
    const content = notebookDraft.trim();
    if (!content) return;
    const newItem: NotebookItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      content,
      createdAt: Date.now(),
    };
    setNotebookItems((prev) => [newItem, ...prev]);
    setNotebookDraft("");
  }

  function deleteNotebookItem(id: string) {
    setNotebookItems((prev) => prev.filter((item) => item.id !== id));
  }

  async function copyNotebookItem(item: NotebookItem) {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedNotebookId(item.id);
      setTimeout(() => setCopiedNotebookId((current) => (current === item.id ? null : current)), 2000);
    } catch {
      // ignore
    }
  }

  async function copyAdditionalHistory(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAdditionalId(text);
      setTimeout(() => setCopiedAdditionalId((current) => (current === text ? null : current)), 2000);
    } catch {
      // ignore
    }
  }

  async function handleSend(forceQuestion?: string) {
    const rawQuestion = forceQuestion?.trim() || input.trim();
    if (!rawQuestion || isLoading) return;
    if (!autoSyncToSeedanceRef.current) lastReverseDialogueInputRef.current = '';

    // If the user is sending the video reverse prompt, silently append format
    // instructions so Doubao returns each section on its own line without
    // cluttering the input box.
    const isVideoReversePrompt = rawQuestion.includes('待复刻样片')
      && rawQuestion.includes('最终可直接用于视频生成模型');
    const isImageReversePrompt = rawQuestion.includes('唯一的视觉基准')
      && rawQuestion.includes('核心主体信息');
    const isReversePrompt = isVideoReversePrompt || isImageReversePrompt;
    const question = isVideoReversePrompt
      ? rawQuestion + VIDEO_REVERSE_FORMAT_SUFFIX
      : isImageReversePrompt
        ? rawQuestion + IMAGE_REVERSE_FORMAT_SUFFIX
        : rawQuestion;
    const isReplaceMode = reverseMode === 'replace' && selectedMedia?.kind === 'video' && replaceImage;
    if (isReplaceMode && replacementProductType === 'ornament' && !pendingReverseSeedanceSyncRef.current?.referenceImages.some(image => image.ornamentView === 'back')) {
      setRequestError('请上传本款摆件正面和背面后，点击分析原视频。');
      return;
    }
    const isImageToVideoWithPainting = reverseMode === 'image' && selectedMedia?.kind === 'image' && imageToVideoAddPainting && imageToVideoPainting;
    const shouldIsolateReverseTask = !!selectedMedia && (isReversePrompt || isReplaceMode);
    const mediaToSend: SelectedCreativeMedia | SelectedCreativeMedia[] | null = isReplaceMode
      ? [selectedMedia!, ...(pendingReverseSeedanceSyncRef.current?.referenceImages || [replaceImage!])]
      : isImageToVideoWithPainting
        ? [selectedMedia!, imageToVideoPainting!]
        : selectedMedia;
    const mediaMessages: Message[] = [];
    if (isReplaceMode || isImageToVideoWithPainting) {
      if (selectedMedia) {
        mediaMessages.push({
          id: createMessageId(`creative_${selectedMedia.kind}`),
          role: 'user',
          type: selectedMedia.kind,
          content: '',
          mediaUrl: selectedMedia.previewUrl,
          mediaKind: selectedMedia.kind,
          fileName: selectedMedia.fileName,
          timestamp: new Date(),
        });
      }
      const secondMedia = isReplaceMode ? replaceImage : imageToVideoPainting;
      if (secondMedia) {
        mediaMessages.push({
          id: createMessageId(`creative_${secondMedia.kind}`),
          role: 'user',
          type: secondMedia.kind,
          content: '',
          mediaUrl: secondMedia.previewUrl,
          mediaKind: secondMedia.kind,
          fileName: secondMedia.fileName,
          timestamp: new Date(),
        });
      }
    } else if (selectedMedia) {
      mediaMessages.push({
        id: createMessageId(`creative_${selectedMedia.kind}`),
        role: 'user',
        type: selectedMedia.kind,
        content: '',
        mediaUrl: selectedMedia.previewUrl,
        mediaKind: selectedMedia.kind,
        fileName: selectedMedia.fileName,
        timestamp: new Date(),
      });
    }
    const userMessage: Message = {
      id: createMessageId('creative_user'),
      role: 'user',
      type: 'text',
      content: question,
      timestamp: new Date(),
    };
    const assistantMessageId = createMessageId('creative_assistant');
    const history = shouldIsolateReverseTask ? [] : buildHistory();

    setMessages((previous) => [
      ...previous,
      ...mediaMessages,
      userMessage,
      {
        id: assistantMessageId,
        role: 'assistant',
        type: 'text',
        content: '',
        timestamp: new Date(),
        pending: true,
      }
    ]);
    setInput("");
    if (!isReplaceMode) { setSelectedMedia(null); setReplaceImage(null); }
    setIsLoading(true);
    setRequestError("");
    scrollAnalysisToBottom();

    const finishActivity = selectedMedia?.kind === 'video' && (isVideoReversePrompt || isReplaceMode)
      ? startReverseActivity(isReplaceMode ? 'replace' : 'direct', assistantMessageId)
      : undefined;
    try {
      const answer = await sendCreativeMessage({
        question,
        media: mediaToSend,
        history,
        provider: reverseModel,
        enableThinking: false,
        onDelta: (text) => {
          updateMessage(assistantMessageId, (message) => ({
            ...message,
            content: text,
            pending: true,
          }));
          scrollAnalysisToBottom();
        },
      });

      updateMessage(assistantMessageId, (message) => ({
        ...message,
        content: answer,
        pending: false,
      }));
      finishActivity?.(true);
    } catch (error) {
      const errorMessage = error instanceof Error
        ? error.message
        : `${reverseModel === 'qwen' ? '千问' : '豆包'}回答失败`;
      finishActivity?.(false, errorMessage.slice(0, 240));
      updateMessage(assistantMessageId, (message) => ({
        ...message,
        content: `生成失败：${errorMessage}`,
        pending: false,
      }));
      setRequestError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }

  const seedanceElapsedText = seedanceTask && !seedanceTask.videoUrl
    ? formatSeedanceWait(getSeedanceElapsedSeconds(seedanceTask, seedanceClock))
    : '';
  const selectedVideoModelLabel = seedanceTaskMode === 'video-edit-painting'
    ? 'Seedance 2.5 视频编辑'
    : getSeedanceModelLabel(seedanceModel);
  const activeVideoHistoryItem = seedanceTask
    ? seedanceHistory.find((item) => item.taskId === seedanceTask.taskId)
    : null;
  const activeVideoModelLabel = activeVideoHistoryItem
    ? getSeedanceHistoryModeLabel(activeVideoHistoryItem)
    : selectedVideoModelLabel;
  const reverseApiConfigured = reverseModel === 'qwen' ? dashscopeApiConfigured : arkApiConfigured;
  const selectedVideoRate = getSeedanceRatePerSecond(seedanceModel, seedanceResolution);
  const selectedVideoEstimatedCost = selectedVideoRate == null || seedanceDuration <= 0
    ? null
    : roundCost(seedanceDuration * selectedVideoRate);

  return (
    <div className="h-screen bg-slate-200 flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept={reverseMode === 'image' ? 'image/*' : 'video/*'}
        className="hidden"
        onChange={(event) => handleMediaChange(event.target.files?.[0] || null)}
      />
      <input
        ref={seedanceFileInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        multiple
        className="hidden"
        onChange={(event) => handleSeedanceReferenceChange(event.target.files)}
      />
      <input ref={ornamentRecoveryFrontInputRef} type="file" accept="image/*" className="hidden"
        onChange={(event) => { addOrnamentRecoveryImage('front', event.target.files?.[0] || null); event.currentTarget.value = ''; }} />
      <input ref={ornamentRecoveryBackInputRef} type="file" accept="image/*" className="hidden"
        onChange={(event) => { addOrnamentRecoveryImage('back', event.target.files?.[0] || null); event.currentTarget.value = ''; }} />
      <input
        ref={videoEditVideoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="hidden"
        onChange={(event) => {
          void handleVideoEditReference(event.target.files?.[0] || null, 'video');
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={videoEditImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          void handleVideoEditReference(event.target.files?.[0] || null, 'image');
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => handleReplaceImageChange(event.target.files?.[0] || null)}
      />
      <input
        ref={imageToVideoPaintingInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => handleImageToVideoPaintingChange(event.target.files?.[0] || null)}
      />

      <ModuleTopBar
        current="creative"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <CreativeSubNav
            current="video"
            onSwitchVideo={() => {}}
            onSwitchClip={onSwitchToClip ?? (() => {})}
            onSwitchCopy={onSwitchToCopy ?? (() => {})}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer ?? (() => {})}
            onSwitchCopyTransfer={onSwitchToCopyTransfer ?? (() => {})}
          />
        }
        subRight={
          <>
            <button
              type="button"
              onClick={handleCreateNewSession}
              disabled={isLoading}
              className="glacier-bar-btn"
            >
              <Plus className="size-3.5" />
              新建对话
            </button>
            <div className="glacier-bar-pill">
              <div className={cn(
                "size-2 rounded-full shadow-[0_0_8px_rgba(16,185,129,0.6)]",
                configReachable && reverseApiConfigured ? "bg-emerald-500 animate-pulse" : "bg-amber-400"
              )} />
              <span className={cn(
                "text-[11px] font-bold tracking-wider",
                configReachable && reverseApiConfigured ? "text-emerald-700" : "text-amber-700"
              )}>
                {configReachable && reverseApiConfigured ? 'AI 在线' : '待配置'}
              </span>
            </div>
          </>
        }
      />

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-3 md:p-4 space-y-4 scroll-smooth"
      >
        <div className="max-w-6xl mx-auto w-full space-y-6">
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-[22px] border border-slate-300 bg-white p-4 shadow-[0_10px_40px_rgba(15,23,42,0.1)] md:p-5">
              <div className="mb-4 flex min-h-[49px] items-start justify-between gap-3">
                <div>
                  <div className="mb-1 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-indigo-500">
                    <Film className="size-3.5" />
                    模块一
                  </div>
                  <h2 className="text-base font-black text-slate-900">视频反推提示词</h2>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className={cn(
                    "relative rounded-full border px-1 shadow-sm transition-colors",
                    reverseModel === 'qwen'
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-emerald-300 bg-emerald-50 text-emerald-700"
                  )}>
                    <select
                      value={reverseModel}
                      onChange={(event) => setReverseModel(event.target.value as CreativeReverseModel)}
                      disabled={isLoading}
                      aria-label="反推提示词模型"
                      className="h-8 appearance-none bg-transparent pl-3 pr-8 text-xs font-black outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="doubao">{formatDoubaoMultimodalModelName(doubaoMultimodalModel)}</option>
                      <option value="qwen">千问 {qwenMultimodalModel === 'qwen3.8-max' ? 'Qwen3.8-Max' : qwenMultimodalModel}</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="mb-4 flex h-9 rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => switchReverseMode('direct')}
                  className={cn(
                    'flex-1 rounded-lg px-3 text-xs font-bold transition-all',
                    reverseMode === 'direct'
                      ? 'bg-emerald-600 text-white shadow-[0_5px_14px_rgba(5,150,105,0.28)]'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <Sparkles className="size-3.5" />
                    直接反推
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => switchReverseMode('replace')}
                  className={cn(
                    'flex-1 rounded-lg px-3 text-xs font-bold transition-all',
                    reverseMode === 'replace'
                      ? 'bg-violet-600 text-white shadow-[0_5px_14px_rgba(124,58,237,0.28)]'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <Replace className="size-3.5" />
                    元素替换
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => switchReverseMode('image')}
                  className={cn(
                    'flex-1 rounded-lg px-3 text-xs font-bold transition-all',
                    reverseMode === 'image'
                      ? 'bg-amber-500 text-white shadow-[0_5px_14px_rgba(245,158,11,0.28)]'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <ImageIcon className="size-3.5" />
                    图片生视频
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => switchReverseMode('painting')}
                  className={cn(
                    'flex-1 rounded-lg px-3 text-xs font-bold transition-all',
                    reverseMode === 'painting'
                      ? 'bg-rose-500 text-white shadow-[0_5px_14px_rgba(244,63,94,0.28)]'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <ImageIcon className="size-3.5" />
                    AI生成素材
                  </span>
                </button>
              </div>

              {reverseMode === 'painting' ? (
                <div className="space-y-3">
                  {(paintingLoading !== 'idle' || paintingHistoryRestoring || paintingBatchPreparing) && (
                      <div role="status" className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                        <Loader2 className="size-3.5 shrink-0 animate-spin" />
                        {paintingHistoryRestoring ? '正在恢复历史素材…' : paintingBatchPreparing ? (paintingBatchPrepareStage || '正在准备批量创意方案…') : paintingLoading === 'analyze' ? '正在识别产品外观和材质…' : paintingLoading === 'ideas' ? '正在生成创意方案…' : '正在生成所选方案的完整提示词…'}
                      </div>
                    )}
                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="mb-2 text-xs font-black text-slate-800">产品类型</div>
                    <div className="flex gap-2">
                      {(['hanging', 'sticker', 'ornament'] as const).map((type) => (
                        <button key={type} type="button" disabled={paintingDraftBusy} onClick={() => switchPaintingProduct(type)} aria-pressed={paintingProductType === type}
                          className={cn('flex-1 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50', paintingProductType === type ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-500 hover:bg-slate-50')}>
                          {getPaintingProductLabel({ productType: type })}
                        </button>
                      ))}
                    </div>
                    {isSticker ? <>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <label className="flex items-center gap-1">宽<input aria-label="贴画宽度（厘米）" type="number" min={10} max={500} value={stickerWidthCm} disabled={paintingDraftBusy} onChange={(event) => changeStickerDimension('width', Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" />厘米</label>
                        <span>×</span>
                        <label className="flex items-center gap-1">高<input aria-label="贴画高度（厘米）" type="number" min={10} max={500} value={stickerHeightCm} disabled={paintingDraftBusy} onChange={(event) => changeStickerDimension('height', Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" />厘米</label>
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-slate-500">PVC柔性背胶 · 白色画背 · 可揭背膜 · 二维印刷装饰边线。以茶室、客厅、书房为主，30个成品展示＋10个形态与安装方向。</p>
                    </> : isOrnament ? <p className="mt-2 text-[11px] leading-5 text-slate-500">使用本款正面与背面确定外观和固定支撑结构。共44个方向：前40个已优化为场景扫拍、环视与背景生活陈列，并新增4个同行视频提炼框架。</p> : <p className="mt-2 text-[11px] leading-5 text-slate-500">沿用原有40个挂画框架及尺寸补偿规则。</p>}
                        {isOrnament && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="mb-2 text-xs font-bold text-slate-600">摆台外框尺寸</div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <label>宽 <input aria-label="素材摆台宽度（厘米）" type="number" min={0.1} max={500} step="any" value={ornamentWidthCm} disabled={paintingDraftBusy} onChange={(event) => changeOrnamentDimension('width', Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" /> 厘米</label>
                          <span>×</span>
                          <label>高 <input aria-label="素材摆台高度（厘米）" type="number" min={0.1} max={500} step="any" value={ornamentHeightCm} disabled={paintingDraftBusy} onChange={(event) => changeOrnamentDimension('height', Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" /> 厘米</label>
                        </div>
                        <p className="mt-2 text-[10px] text-slate-400">默认20×20厘米，指完整外框；尺寸会写入视频生成提示词。修改后请重新分析。</p>
                      </div>
                        )}
                    <p className="mt-1 text-[10px] text-slate-400">切换类型或修改尺寸后需要重新分析，已启动的批量任务不受影响。</p>
                  </div>
                  <div className="rounded-2xl border border-slate-300 bg-slate-100 p-3">
                    {paintingImage ? (
                      <div className="space-y-3">
                        <img
                          src={paintingImage.previewUrl}
                          alt={paintingImage.fileName}
                          className="aspect-video w-full rounded-xl bg-slate-950 object-contain"
                        />
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 text-xs font-semibold text-slate-500">
                            <span className="block truncate">{paintingImage.fileName}</span>
                            <span className="text-slate-400">{`待分析的${getPaintingProductLabel({ productType: paintingProductType })}`}</span>
                          </div>
                          <button
                            type="button"
                            onClick={clearPaintingImage}
                            disabled={paintingDraftBusy}
                            className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white hover:text-slate-600"
                            aria-label={isOrnament ? '移除摆件图片' : isSticker ? '移除贴画图片' : '移除挂画图片'}
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => paintingFileInputRef.current?.click()}
                        disabled={paintingDraftBusy}
                        className="flex min-h-[160px] w-full flex-col items-center justify-center gap-3 rounded-xl text-center transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span className="flex size-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                          <Plus className="size-5" />
                        </span>
                        <span className="text-sm font-bold text-slate-700">{isOrnament ? '上传固定一体摆件图片' : isSticker ? '上传贴画正面图片' : '上传挂画图片'}</span>
                        <span className="max-w-xs text-xs leading-5 text-slate-400">{isOrnament ? '上传本款摆台完整正面图，保留完整边缘。正面和背面均为必传。' : isSticker ? '上传贴画印刷正面主图，AI识别画面内容，物理结构按贴画规则执行。' : '上传一张挂画/卷轴图片，AI 会分析成产品固定档案。'}</span>
                      </button>
                    )}
                    <input
                      ref={paintingFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        void handlePaintingImageChange(file);
                      }}
                    />
                  </div>

                  {isOrnament && (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-slate-700">本款背面与侧面</div>
                        <span className="text-[10px] font-semibold text-sky-700">背面必传 · 侧面选传</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-5 text-slate-500">请上传与正面同一款的背面图。侧面可补充厚度和支撑角度。每张不超过10MB。</p>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(['back', 'side'] as const).map(kind => {
                          const image = ornamentReferences[kind];
                          const label = kind === 'side' ? '侧面结构参考（选传）' : '本款背面（必传）';
                          const inputRef = kind === 'side' ? ornamentSideInputRef : ornamentBackInputRef;
                          return (
                            <div key={kind} className="relative rounded-xl border border-sky-100 bg-white p-2">
                              {image ? (
                                <>
                                  <img src={image.previewUrl} alt={label} className="h-28 w-full rounded-lg bg-slate-50 object-contain" />
                                  <div className="mt-2 pr-7 text-[11px] font-bold text-slate-700">{label}</div>
                                  <div className="truncate text-[10px] text-slate-400">{image.fileName}</div>
                                  <button type="button" disabled={paintingDraftBusy} onClick={() => clearOrnamentReference(kind)} aria-label={`移除${label}`} className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-white/90 text-slate-500 shadow disabled:opacity-50"><X className="size-3" /></button>
                                  <button type="button" disabled={paintingDraftBusy} onClick={() => inputRef.current?.click()} className="mt-2 text-[11px] font-semibold text-sky-700 disabled:opacity-50">更换图片</button>
                                </>
                              ) : (
                                <button type="button" disabled={!paintingImage || paintingDraftBusy} onClick={() => inputRef.current?.click()} className="flex min-h-36 w-full flex-col items-center justify-center gap-2 px-2 text-center disabled:cursor-not-allowed disabled:opacity-50">
                                  <Plus className="size-4 text-sky-600" />
                                  <span className="text-xs font-bold text-slate-700">{label}</span>
                                  <span className="text-[10px] leading-4 text-slate-400">{kind === 'side' ? '拍到框体厚度和支撑角度' : '拍清背板颜色与支撑连接'}</span>
                                  <span className="text-[10px] text-sky-600">点击上传 · {kind === 'back' ? '必传' : '选传'}</span>
                                </button>
                              )}
                              <button type="button" disabled={!paintingImage || paintingDraftBusy} onClick={() => { setOrnamentHistoryTarget('painting'); setHistoryModalKind(`ornament-${kind}`); setShowHistoryModal(true); }} className="mt-2 inline-flex items-center gap-1 rounded-full border border-sky-100 px-2 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50">
                                <History className="size-3" />历史图片 <span className="text-slate-400">{ornamentImageHistory[kind].length}</span>
                              </button>
                              <input ref={inputRef} type="file" accept="image/*" disabled={paintingDraftBusy} className="hidden" onChange={event => void handleOrnamentReferenceChange(kind, event.target.files?.[0] ?? null)} />
                            </div>
                          );
                        })}
                      </div>
                      {ornamentReferenceUploading && <div role="status" className="mt-2 flex items-center gap-1.5 text-[11px] text-sky-700"><Loader2 className="size-3 animate-spin" />正在保存辅助参考…</div>}
                    </div>
                  )}

                  {isHanging && <details className="group rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-3 rounded-xl outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-amber-300 [&::-webkit-details-marker]:hidden">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-xs font-bold text-slate-700">实木压条高清参考（选传）</div>
                          {(paintingUpperWoodImage || paintingLowerWoodImage) && (
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-amber-700">
                              已上传 {Number(Boolean(paintingUpperWoodImage)) + Number(Boolean(paintingLowerWoodImage))} 张
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] leading-5 text-slate-500">大多数情况无需上传，只用于木条特写方向。</div>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold text-amber-700">
                        <span className="group-open:hidden">展开</span>
                        <span className="hidden group-open:inline">收起</span>
                        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                      </span>
                    </summary>
                    <div className="mt-3 border-t border-amber-200/80 pt-3">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <span className="text-[11px] leading-5 text-slate-500">建议每张4-8MB，拍全整根木条、两端和画布连接处。</span>
                        <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-bold text-amber-700">不影响常规生成</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                      <div className="relative overflow-hidden rounded-xl border border-amber-200 bg-white">
                        {paintingUpperWoodImage ? (
                          <div className="p-2">
                            <img src={paintingUpperWoodImage.previewUrl} alt="上方木条高清图" className="h-24 w-full rounded-lg bg-slate-100 object-contain" />
                            <div className="mt-2 truncate pr-7 text-[10px] font-semibold text-slate-500">{paintingUpperWoodImage.fileName}</div>
                            <button type="button" disabled={paintingDraftBusy} onClick={() => clearPaintingWoodReference('upper')} className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-white/90 text-slate-500 shadow" aria-label="移除上方木条图"><X className="size-3" /></button>
                          </div>
                        ) : (
                          <button type="button" disabled={!paintingImage || paintingDraftBusy} onClick={() => paintingUpperWoodFileInputRef.current?.click()} className="flex h-32 w-full flex-col items-center justify-center gap-2 text-center text-slate-500 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
                            <Plus className="size-4 text-amber-600" />
                            <span className="text-xs font-bold">上方木条</span>
                            <span className="text-[10px]">选传高清特写</span>
                          </button>
                        )}
                        <input ref={paintingUpperWoodFileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => void handlePaintingWoodReferenceChange('upper', event.target.files?.[0] ?? null)} />
                      </div>

                      <div className="relative overflow-hidden rounded-xl border border-amber-200 bg-white">
                        {paintingLowerWoodImage ? (
                          <div className="p-2">
                            <img src={paintingLowerWoodImage.previewUrl} alt="下方木条高清图" className="h-24 w-full rounded-lg bg-slate-100 object-contain" />
                            <div className="mt-2 truncate pr-7 text-[10px] font-semibold text-slate-500">{paintingLowerWoodImage.fileName}</div>
                            <button type="button" disabled={paintingDraftBusy} onClick={() => clearPaintingWoodReference('lower')} className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-white/90 text-slate-500 shadow" aria-label="移除下方木条图"><X className="size-3" /></button>
                          </div>
                        ) : (
                          <button type="button" disabled={!paintingImage || paintingDraftBusy} onClick={() => paintingLowerWoodFileInputRef.current?.click()} className="flex h-32 w-full flex-col items-center justify-center gap-2 text-center text-slate-500 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
                            <Plus className="size-4 text-amber-600" />
                            <span className="text-xs font-bold">下方木条</span>
                            <span className="text-[10px]">选传高清特写</span>
                          </button>
                        )}
                        <input ref={paintingLowerWoodFileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => void handlePaintingWoodReferenceChange('lower', event.target.files?.[0] ?? null)} />
                      </div>
                      </div>
                    </div>
                  </details>}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePaintingAnalyze}
                      disabled={!paintingImage || paintingDraftBusy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-rose-600 px-4 text-xs font-bold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {paintingLoading === 'analyze' ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                      {paintingLoading === 'analyze' ? '正在分析…' : paintingProfile ? '重新分析产品' : '分析产品'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryModalKind('image-creative');
                        setShowHistoryModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50/40"
                    >
                      <History className="size-3 text-slate-400" />
                      <span>历史图片</span>
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">
                        {isUploadHistoryLoading ? <Loader2 className="size-2.5 animate-spin" aria-label="正在读取历史图片" /> : imageHistory.length}
                      </span>
                    </button>
                    {paintingProfile && (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-600">产品档案已生成</span>
                    )}
                  </div>

                  {paintingProfile && (
                    <div className="rounded-2xl border border-slate-300 bg-white p-3">
                      <div className="mb-2 text-xs font-black text-slate-800">产品固定档案</div>
                      <dl className="grid gap-2 text-xs leading-5 text-slate-600 sm:grid-cols-2">
                        {[
                          ['产品类型', getPaintingProductLabel(paintingProfile)],
                          ['名称', paintingProfile.name],
                          ...((isSticker || isOrnament) ? [['真实尺寸', `${paintingProfile.widthCm} × ${paintingProfile.heightCm} 厘米`]] : []),
                          ['风格', paintingProfile.style],
                          ['主体', paintingProfile.subject],
                          ['材质', paintingProfile.material],
                          ['构图', paintingProfile.composition],
                          ['外框结构', paintingProfile.frameStructure],
                          ...(isOrnament ? [
                            ['边框颜色', paintingProfile.frameColor],
                            ['边框材质', paintingProfile.frameMaterial],
                            ['背板颜色', paintingProfile.backboardColor],
                            ['背板材质', paintingProfile.backboardMaterial],
                            ['背板纹理', paintingProfile.backboardTexture],
                            ['固定支撑', paintingProfile.supportDescription],
                          ] : []),
                          ['纹理', paintingProfile.texture],
                          ['氛围', paintingProfile.atmosphere],
                          ['比例', paintingProfile.ratio],
                        ].filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => (
                          <div key={label} className="flex items-start gap-2">
                            <span className="shrink-0 font-bold text-slate-400">{label}</span>
                            <span className="min-w-0 break-words text-slate-700">{value}</span>
                          </div>
                        ))}
                        {Array.isArray(paintingProfile.colors) && paintingProfile.colors.length > 0 && (
                          <div className="flex items-start gap-2 sm:col-span-2">
                            <span className="shrink-0 font-bold text-slate-400">主色调</span>
                            <span className="min-w-0 break-words text-slate-700">{paintingProfile.colors.join('、')}</span>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}

                  {paintingProfile && (
                    <div ref={paintingPlanRef} className="space-y-2 rounded-2xl border border-slate-300 bg-slate-50 p-3">
                      <div className="text-xs font-black text-slate-800">素材计划</div>
                      <fieldset disabled={paintingDraftBusy} className="grid min-w-0 gap-2 sm:grid-cols-2 disabled:opacity-60">
                        <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                          本轮整体风格
                          <select
                            value={paintingPlan.stylePreset}
                            onChange={(event) => {
                              setPaintingPlan((previous) => ({ ...previous, stylePreset: event.target.value }));
                              setPaintingIdeas([]);
                              setPaintingSelectedIdea(null);
                              setPaintingFrameworkBatch(0);
                              setPaintingBatchIdeas([]);
                              setPaintingFullPrompt('');
                              if (paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim()) {
                                setSeedancePrompt('');
                                paintingSeedanceSourceRef.current = null;
                              }
                            }}
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          >
                            {PAINTING_STYLE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label} · {option.description}
                              </option>
                            ))}
                          </select>
                          <span className="mt-1 block text-[10px] font-medium leading-4 text-slate-400">
                            选定后，场景、人物服装、色彩、光线、镜头、声音和文案语气会整套保持一致。
                          </span>
                        </label>
                        {paintingPlan.stylePreset === 'new-year' && (
                          <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                            新年主题搭配的装修风格
                            <select
                              value={paintingPlan.newYearBaseStyle || 'modern-minimal'}
                              onChange={(event) => {
                                setPaintingPlan((previous) => ({ ...previous, newYearBaseStyle: event.target.value }));
                                setPaintingIdeas([]);
                                setPaintingSelectedIdea(null);
                                setPaintingFrameworkBatch(0);
                                setPaintingBatchIdeas([]);
                                setPaintingFullPrompt('');
                                if (paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim()) {
                                  setSeedancePrompt('');
                                  paintingSeedanceSourceRef.current = null;
                                }
                              }}
                              className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                            >
                              {PAINTING_STYLE_OPTIONS.filter((option) => option.value !== 'new-year').map((option) => (
                                <option key={option.value} value={option.value}>{option.label} · {option.description}</option>
                              ))}
                            </select>
                            <span className="mt-1 block text-[10px] font-medium leading-4 text-slate-400">
                              保留所选装修的家具、材质与人物服装，在场景中自然加入少量春节装饰。
                            </span>
                          </label>
                        )}
                        <div className="text-[11px] font-semibold text-slate-500">
                          方案数量
                          <div className="mt-1 flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-600">
                            一轮 {isOrnament ? 44 : 40} 个不同方向 · 当前每批展示{isOrnament ? '最多 ' : ' ' }10 条
                          </div>
                        </div>
                        <label className="text-[11px] font-semibold text-slate-500">
                          画面比例
                          <select
                            value={paintingPlan.ratio}
                            onChange={(event) => setPaintingPlan((previous) => ({ ...previous, ratio: event.target.value }))}
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          >
                            <option value="9:16">9:16 竖屏</option>
                            <option value="16:9">16:9 横屏</option>
                            <option value="1:1">1:1 方形</option>
                          </select>
                        </label>
                        <label className="text-[11px] font-semibold text-slate-500">
                          时长下限（秒）
                          <input
                            type="number"
                            min={4}
                            max={15}
                            value={paintingPlan.durationMin}
                            onChange={(event) => setPaintingPlan((previous) => {
                              const durationMin = Math.min(15, Math.max(4, Number(event.target.value) || 5));
                              return { ...previous, durationMin, durationMax: Math.max(previous.durationMax, durationMin) };
                            })}
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>
                        <label className="text-[11px] font-semibold text-slate-500">
                          时长上限（秒）
                          <input
                            type="number"
                            min={4}
                            max={15}
                            value={paintingPlan.durationMax}
                            onChange={(event) => setPaintingPlan((previous) => {
                              const durationMax = Math.min(15, Math.max(4, Number(event.target.value) || 10));
                              return { ...previous, durationMax, durationMin: Math.min(previous.durationMin, durationMax) };
                            })}
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>
                        <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                          人物偏好（可选）
                          <input
                            type="text"
                            value={paintingPlan.character}
                            onChange={(event) => setPaintingPlan((previous) => ({ ...previous, character: event.target.value }))}
                            placeholder="例如：年轻女性、茶室主人、家居博主"
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>
                        <button type="button" onClick={() => {
                          const audio = !paintingWanGenerateAudio;
                          setPaintingWanGenerateAudio(audio);
                          batchCreationRequestIdRef.current = null;
                          if (isWanVideoModel(seedanceModel) && paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim()) setSeedanceGenerateAudio(audio);
                        }} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-left text-xs font-bold text-indigo-700 sm:col-span-2">千问3素材声音：{paintingWanGenerateAudio ? '开启' : '关闭'}（默认关闭，点击切换；手动与全自动共用）</button>
                        <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                          声音/音乐偏好（可选）
                          <input
                            type="text"
                            value={paintingPlan.audio}
                            onChange={(event) => setPaintingPlan((previous) => ({ ...previous, audio: event.target.value }))}
                            placeholder="例如：舒缓古风背景音乐、轻声旁白"
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>
                        <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                          场景偏好（可选）
                          <input
                            type="text"
                            value={paintingPlan.scene}
                            onChange={(event) => setPaintingPlan((previous) => ({ ...previous, scene: event.target.value }))}
                            placeholder="例如：新中式客厅、茶室、书房、展厅"
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>

                        <label className="text-[11px] font-semibold text-slate-500 sm:col-span-2">
                          其他特殊要求（可选）
                          <input
                            type="text"
                            value={paintingPlan.extraRequirements}
                            onChange={(event) => setPaintingPlan((previous) => ({ ...previous, extraRequirements: event.target.value }))}
                            placeholder={isOrnament ? '例如：玄关柜陈列、只拍整体搬放、不出现人物' : isSticker ? '例如：不要出现人物、展示二维装饰边线细节、以茶室为主' : '例如：不要出现人物、画面必须特写木条工艺'}
                            className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300"
                          />
                        </label>
                      </fieldset>
                      <button
                        type="button"
                        onClick={handlePaintingGenerateIdeas}
                        disabled={paintingDraftBusy}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {paintingLoading === 'ideas' ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                        {paintingLoading === 'ideas' ? '正在生成创意方案…' : paintingIdeas.length > 0 ? '重新生成创意方案' : '生成创意方案'}
                      </button>
                    </div>
                  )}

                  {paintingProfile && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handlePaintingOpenBatchConfirm()}
                        disabled={!paintingImage || paintingDraftBusy}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-orange-500 px-4 text-sm font-black text-white shadow-[0_8px_20px_rgba(244,63,94,0.28)] transition-transform hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {paintingBatchPreparing ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
                        {paintingBatchPreparing ? (paintingBatchPrepareStage || `正在准备 ${isOrnament ? 44 : 40} 个方向…`) : '批量生成视频'}
                      </button>
                      <p className="text-center text-[11px] leading-5 text-slate-500">默认准备 {isOrnament ? 44 : 40} 个创意方向，确认后才开始生成视频；数量、模型与保存位置可在下一步调整。</p>
                      {paintingBatchPrepareFailed && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-700">
                          <div className="font-bold">{paintingBatchPrepareError || '准备批量生成失败。'}</div>
                          <div className="mt-1">
                            已成功准备 {paintingBatchPreparedBatches}/{paintingTotalBatches} 批 · 可安全重试，已完成批次不会重复生成。
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePaintingOpenBatchConfirm()}
                            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-600 px-3 text-[11px] font-bold text-white transition-colors hover:bg-amber-700"
                          >
                            继续准备
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {paintingIdeas.length > 0 && (
                    <div ref={paintingIdeasRef} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-black text-slate-800">创意方案（{paintingIdeas.length} 条）</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500">
                            第 {paintingFrameworkBatch + 1}/{paintingTotalBatches} 批 · 第 {paintingVariationRound + 1} 轮
                            {isOrnament && ` · ${['人物同框5条＋人物推进特写5条', '产品场景扫拍10条', '产品角度运镜8条＋揭幕与推进2条', '产品景别变化4条＋局部特写6条'][paintingFrameworkBatch]}`}
                            {isSticker && ` · ${['人物展示', '生活场景', '运镜与细节', '形态与安装'][paintingFrameworkBatch]}`}
                          </span>
                          <button
                            type="button"
                            onClick={handlePaintingPreviousIdeas}
                            disabled={paintingDraftBusy || paintingFrameworkBatch <= 0}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-500 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            上一批
                          </button>
                          <button
                            type="button"
                            onClick={handlePaintingRegenerateIdeas}
                            disabled={paintingDraftBusy}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-500 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {paintingLoading === 'ideas' ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                            下一批
                          </button>
                        </div>
                      </div>
                      <div className="grid gap-2">
                        {paintingIdeas.map((idea, ideaIndex) => {
                          const usageKey = getPaintingIdeaUsageKey(paintingFrameworkBatch, paintingVariationRound, idea.id);
                          const usageCount = paintingIdeaUsageCounts[usageKey] || 0;
                          const isUsed = usageCount > 0;
                          const directionNumber = Number(idea.directionNumber) || paintingFrameworkBatch * 10 + ideaIndex + 1;
                          return (
                          <div
                            key={idea.id}
                            className={cn(
                              'rounded-xl border p-3 shadow-sm',
                              paintingSelectedIdea?.id === idea.id
                                ? 'border-rose-300 bg-white ring-1 ring-rose-200'
                                : isUsed
                                  ? 'border-emerald-200 bg-emerald-50/40'
                                  : 'border-slate-200 bg-white'
                            )}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-black text-white"
                                    title={`第 ${paintingFrameworkBatch + 1} 组第 ${ideaIndex + 1} 条 · 方向 ${String(directionNumber).padStart(2, '0')}`}
                                  >
                                    {ideaIndex + 1}
                                  </span>
                                  <div className="text-xs font-black text-slate-800">{idea.title}</div>
                                  {isUsed && (
                                    <span className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                                      <Check className="size-2.5" />
                                      已使用 {usageCount} 次
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 text-[10px] font-bold text-slate-400">
                                  第 {paintingFrameworkBatch + 1} 组 · 第 {ideaIndex + 1} 条 · 方向 {String(directionNumber).padStart(2, '0')}
                                </div>
                                <div className="mt-1 text-xs leading-5 text-slate-500">{idea.summary}</div>
                              </div>
                              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handlePaintingGeneratePrompt(idea)}
                                  disabled={paintingDraftBusy}
                                  className={cn(
                                    'inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[11px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                                    isUsed
                                      ? 'border-emerald-200 bg-white text-emerald-600 hover:border-emerald-300 hover:bg-emerald-50'
                                      : 'border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600'
                                  )}
                                >
                                  {paintingLoading === 'prompt' && paintingSelectedIdea?.id === idea.id ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                                  生成完整提示词
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePaintingAutoGenerateVideo(idea)}
                                  disabled={paintingLoading !== 'idle' || isSeedanceLoading}
                                  className="inline-flex h-8 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 text-[11px] font-bold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {paintingLoading === 'prompt' && paintingSelectedIdea?.id === idea.id ? <Loader2 className="size-3 animate-spin" /> : <Film className="size-3" />}
                                  自动生成视频
                                </button>
                                {isUsed && (
                                  <button
                                    type="button"
                                    onClick={() => handlePaintingAutoGenerateVideo(idea, { remixElements: true })}
                                    disabled={paintingLoading !== 'idle' || isSeedanceLoading}
                                    className="inline-flex h-8 items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-3 text-[11px] font-bold text-violet-600 transition-colors hover:border-violet-300 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-60"
                                    title="保留这条创意的镜头与动作框架，改换场景、人物、服装和陈设后再生成一个视频"
                                  >
                                    {paintingLoading === 'prompt' && paintingSelectedIdea?.id === idea.id ? <Loader2 className="size-3 animate-spin" /> : <Replace className="size-3" />}
                                    换元素再生成
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {paintingFullPrompt && (
                    <div className="rounded-2xl border border-slate-300 bg-white p-3">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <div className="text-xs font-black text-slate-800">完整提示词</div>
                        <button
                          type="button"
                          onClick={() => navigator.clipboard?.writeText(paintingFullPrompt)}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                        >
                          <Copy className="size-3" />
                          复制
                        </button>
                      </div>
                      <div className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-700">
                        {paintingFullPrompt}
                      </div>
                      <div className="mt-3 flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-600">
                        <Film className="size-3.5" />
                        已自动填入右侧 Seedance
                      </div>
                    </div>
                  )}

                  {paintingError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium leading-5 text-red-500">{paintingError}</div>
                  )}

                  {paintingHistory.length > 0 && (
                    <div className="rounded-2xl border border-slate-300 bg-slate-50 p-3">
                      <div className="mb-2 flex items-center gap-2 text-xs font-black text-slate-800">
                        <History className="size-3.5 text-slate-400" />
                        历史记录
                      </div>
                      <div className="space-y-2">
                        {paintingHistory.map((item) => {
                          const previewUrl = imageHistory.find((image) => image.id === item.uploadHistoryId)?.previewUrl || item.thumbnail || '';
                          return <div
                            key={item.id}
                            className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 transition-colors hover:border-rose-200"
                          >
                            <button
                              type="button"
                              disabled={paintingDraftBusy}
                              onClick={() => {
                                setPaintingHistoryRestoring(true);
                                void handlePaintingLoadHistory(item).catch((error) => setPaintingError(error instanceof Error ? error.message : '恢复历史失败')).finally(() => setPaintingHistoryRestoring(false));
                              }}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                              {previewUrl ? (
                                <img src={previewUrl} alt={item.title} className="size-10 shrink-0 rounded-lg bg-slate-100 object-cover" />
                              ) : (
                                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-300">
                                  <ImageIcon className="size-4" />
                                </span>
                              )}
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-bold text-slate-700">{item.title}</span>
                                <span className="block truncate text-[10px] text-slate-400">
                                  {getPaintingProductLabel(item.profile)} · {formatHistoryTime(new Date(item.savedAt).getTime())} · {item.ratio}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePaintingDeleteHistory(item.id)}
                              className="flex size-7 shrink-0 items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                              aria-label="删除这条历史记录"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>;
                        })}
                      </div>
                    </div>
                  )}

                  {paintingBatchListError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium leading-5 text-red-500">{paintingBatchListError}</div>
                  )}

                  {paintingBatchDetail && (
                    <div
                      ref={paintingBatchModuleRef}
                      className={cn(
                        'relative overflow-hidden rounded-2xl border bg-white p-3',
                        !PAINTING_BATCH_TERMINAL_STATUSES.includes(paintingBatchDetail.run.status)
                          ? 'border-indigo-200/90 shadow-[0_6px_22px_-12px_rgba(79,70,229,0.22)]'
                          : 'border-slate-300'
                      )}
                    >
                      <BorderBeam
                        trigger="always"
                        active={!PAINTING_BATCH_TERMINAL_STATUSES.includes(paintingBatchDetail.run.status)}
                        colorFrom="#6366f1"
                        colorTo="#06b6d4"
                        borderWidth={1.75}
                        duration={3.4}
                      />
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-black text-slate-800">
                            <Film className="size-4 shrink-0 text-rose-500" />
                            全自动批量生成
                            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', getPaintingBatchStatusTone(paintingBatchDetail.run.status))}>
                              {getPaintingBatchStatusLabel(paintingBatchDetail.run.status)}
                            </span>
                          </div>
                          {paintingBatchDetail.run.createdAt > 0 && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600">
                                <Clock className="size-3.5" />
                                已运行 {formatElapsedDuration(Math.max(0, Math.floor(paintingBatchClock / 1000) - paintingBatchDetail.run.createdAt)) || '0秒'}
                              </div>
                              <div className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 ring-1 ring-violet-100">
                                正在使用：{getSeedanceModelLabel(paintingBatchDetail.run.model as SeedanceModelId)}
                              </div>
                            </div>
                          )}
                          <div className="mt-1 text-xs text-slate-500">
                            {getPaintingProductLabel(paintingBatchDetail.run.profile)} · {paintingBatchDetail.run.paintingName} · {paintingBatchDetail.run.resolution} · {paintingBatchDetail.run.ratio}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            目标文件夹：{paintingBatchDetail.run.targetFolderName || '通用素材'} · 共 {paintingBatchDetail.counts.total} 条
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {!PAINTING_BATCH_TERMINAL_STATUSES.includes(paintingBatchDetail.run.status) && (
                            <>
                              {paintingBatchDetail.run.controlStatus === 'paused' ? (
                                <button
                                  type="button"
                                  onClick={() => void handlePaintingBatchAction('resume')}
                                  disabled={paintingBatchActionLoading !== null}
                                  className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-bold text-emerald-600 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {paintingBatchActionLoading === 'resume' ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
                                  继续
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handlePaintingBatchAction('pause')}
                                  disabled={paintingBatchActionLoading !== null}
                                  className="inline-flex h-8 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 text-[11px] font-bold text-amber-600 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {paintingBatchActionLoading === 'pause' ? <Loader2 className="size-3 animate-spin" /> : <Pause className="size-3" />}
                                  暂停
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handlePaintingBatchAction('stop')}
                                disabled={paintingBatchActionLoading !== null}
                                className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 text-[11px] font-bold text-red-600 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {paintingBatchActionLoading === 'stop' ? <Loader2 className="size-3 animate-spin" /> : <Square className="size-3" />}
                                终止
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="mb-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-500">
                          <span>素材完成进度</span>
                          <span>{paintingBatchDetail.counts.completed} / {paintingBatchDetail.counts.total} 条</span>
                        </div>
                        <progress
                          aria-label="批量素材完成进度"
                          value={paintingBatchDetail.counts.completed}
                          max={Math.max(1, paintingBatchDetail.counts.total)}
                          className="block h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {[
                          ['已完成', paintingBatchDetail.counts.completed, 'text-emerald-600'],
                          ['提示词生成中', paintingBatchDetail.counts.generatingPrompt, 'text-violet-600'],
                          ['生成中', paintingBatchDetail.counts.rendering, 'text-blue-600'],
                          ['待复核', paintingBatchDetail.counts.needsReview, 'text-amber-600'],
                          ['失败', paintingBatchDetail.counts.failed, 'text-red-600'],
                          ['已停止', paintingBatchDetail.counts.stopped, 'text-slate-500'],
                        ].map(([label, value, tone]) => (
                          <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
                            <div className="text-[10px] font-bold text-slate-400">{label}</div>
                            <div className={cn('text-lg font-black', tone)}>{value}</div>
                          </div>
                        ))}
                      </div>

                      <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {paintingBatchDetail.tasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                                <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-black text-slate-500">
                                  方向{String(task.directionNumber).padStart(2, '0')}
                                </span>
                                <span className="truncate">{task.ideaTitle || '未命名方向'}</span>
                              </div>
                              {task.errorMessage && (
                                <div className="mt-0.5 text-[10px] text-red-400">{task.errorMessage}</div>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', getPaintingBatchStatusTone(task.status))}>
                                {getPaintingBatchStatusLabel(task.status)}
                              </span>
                              {['failed', 'needs_review', 'stopped'].includes(task.status) && (
                                task.seedanceTaskId ? (
                                  <button
                                    type="button"
                                    onClick={() => void handlePaintingBatchQueryTask(task.id)}
                                    className="inline-flex h-6 items-center gap-1 rounded-full border border-slate-200 bg-white px-2 text-[10px] font-bold text-slate-500 hover:border-blue-200 hover:text-blue-600"
                                  >
                                    <RotateCcw className="size-2.5" />
                                    查询原任务
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void handlePaintingBatchResubmitTask(task.id)}
                                    className="inline-flex h-6 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 text-[10px] font-bold text-amber-600 hover:border-amber-300 hover:bg-amber-100"
                                  >
                                    <RotateCcw className="size-2.5" />
                                    重新提交
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {paintingBatchRuns.length > 0 && (
                    <div className="rounded-2xl border border-slate-300 bg-slate-50 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                          <History className="size-3.5 text-slate-400" />
                          批量生成历史
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadPaintingBatchRuns()}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-500 hover:border-rose-200 hover:text-rose-600"
                        >
                          <RefreshCw className="size-3" />
                          刷新
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {paintingBatchRuns.map((run) => {
                          const isActive = run.batchRunId === paintingBatchActiveRunId;
                          const canDelete = PAINTING_BATCH_TERMINAL_STATUSES.includes(run.status);
                          const isDeleting = paintingBatchDeletingRunId === run.batchRunId;
                          return (
                            <div
                              key={run.batchRunId}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
                                isActive ? 'border-rose-200 bg-white ring-1 ring-rose-100' : 'border-slate-200 bg-white hover:border-rose-200'
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setPaintingBatchActiveRunId(run.batchRunId);
                                  void pollPaintingBatch(run.batchRunId);
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate text-xs font-bold text-slate-700">{getPaintingProductLabel(run.profile)} · {run.paintingName}</div>
                                <div className="truncate text-[10px] text-slate-400">
                                  {formatHistoryTime(run.createdAt * 1000)} · {run.totalDirections} 条 · {run.targetFolderName || '通用素材'}
                                </div>
                              </button>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', getPaintingBatchStatusTone(run.status))}>
                                  {getPaintingBatchStatusLabel(run.status)}
                                </span>
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePaintingContinueBatchRun(run)}
                                    disabled={paintingDraftBusy}
                                    className="rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                                    title="恢复这条任务的原图、轮次和剩余方向"
                                  >
                                    续做
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePaintingBatchRun(run)}
                                  disabled={!canDelete || paintingBatchDeletingRunId !== null}
                                  className="flex size-7 items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-300"
                                  aria-label={`删除${run.paintingName || '这条'}批量生成历史`}
                                  title={canDelete ? '删除历史记录' : '任务结束后才能删除'}
                                >
                                  {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
              <>
              <div className="min-h-[190px] rounded-2xl border border-slate-300 bg-slate-100 p-3">
                {selectedMedia ? (
                  <div className="space-y-3">
                    {selectedMedia.kind === 'video' ? (
                      <video
                        src={selectedMedia.previewUrl}
                        controls
                        preload="metadata"
                        className="aspect-video w-full rounded-xl bg-slate-950 object-contain"
                      />
                    ) : (
                      <img
                        src={selectedMedia.previewUrl}
                        alt={selectedMedia.fileName}
                        className="aspect-video w-full rounded-xl bg-slate-950 object-contain"
                      />
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 text-xs font-semibold text-slate-500">
                        <span className="block truncate">{selectedMedia.fileName}</span>
                        <span className="text-slate-400">
                          {reverseMode === 'replace' ? '待分析的原视频' : '将随下一条消息发送给 AI 助手'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={clearSelectedMedia}
                        className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white hover:text-slate-600"
                        aria-label="移除媒体"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isLoading}
                    className="flex min-h-[160px] w-full flex-col items-center justify-center gap-3 rounded-xl text-center transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex size-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                      <Plus className="size-5" />
                    </span>
                    <span className="text-sm font-bold text-slate-700">
                      {reverseMode === 'replace' ? '上传原视频' : reverseMode === 'image' ? '上传基准图片' : '上传视频'}
                    </span>
                    <span className="max-w-xs text-xs leading-5 text-slate-400">
                      {reverseMode === 'image' ? '上传一张图片，AI 会据此设计视频动态。' : '支持常见视频格式，当前上限 150MB。'}
                    </span>
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                {!selectedMedia && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryModalKind(reverseMode === 'image' ? 'image-creative' : 'video');
                      setShowHistoryModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
                  >
                    <History className="size-3 text-slate-400" />
                    <span>{reverseMode === 'image' ? '历史图片' : '历史视频'}</span>
                    {(reverseMode === 'image' ? imageHistory.length : videoHistory.length) > 0 && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">
                        {reverseMode === 'image' ? imageHistory.length : videoHistory.length}
                      </span>
                    )}
                  </button>
                )}
                <div className="relative">
                  {!isNotebookOpen && (
                    <button
                      type="button"
                      onClick={() => setIsNotebookOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
                    >
                      <BookText className="size-3 text-slate-400" />
                      <span>笔记本</span>
                      {notebookItems.length > 0 && (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">{notebookItems.length}</span>
                      )}
                    </button>
                  )}
                  {isNotebookOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20 bg-slate-900/20 backdrop-blur-sm"
                        onClick={() => {
                          if (notebookDraft.trim()) {
                            addNotebookItem();
                          }
                          setIsNotebookOpen(false);
                        }}
                      ></div>
                      <div ref={notebookRef} className="fixed left-1/2 top-1/2 z-30 w-[520px] max-h-[80vh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-2xl border border-slate-200/60 bg-white/95 shadow-2xl">
                      <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <BookText className="size-4 text-slate-500" />
                          <div>
                            <div className="text-xs font-black text-slate-900">笔记本</div>
                            <div className="mt-0.5 text-[11px] text-slate-400">记录重要内容，随时粘贴和查阅</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsNotebookOpen(false)}
                          className="flex size-7 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                          aria-label="收起笔记本"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto p-3">
                        <div className="mb-3">
                          <textarea
                            value={notebookDraft}
                            onChange={(e) => setNotebookDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                                e.preventDefault();
                                addNotebookItem();
                              }
                            }}
                            placeholder="粘贴或输入重要内容，回车保存..."
                            className="min-h-[120px] w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-xs leading-6 text-slate-700 outline-none transition-colors focus:border-indigo-300"
                          />
                          <div className="mt-2 text-[10px] text-slate-400">
                            点击空白处自动保存
                          </div>
                        </div>
                        {notebookItems.length > 0 && (
                          <div className="space-y-2">
                            {notebookItems.map((item) => (
                              <div
                                key={item.id}
                                className="group relative rounded-xl border border-slate-200/70 bg-white/80 p-3 shadow-sm"
                              >
                                <div className="whitespace-pre-wrap text-xs leading-5 text-slate-700 pr-6">
                                  {item.content}
                                </div>
                                <div className="mt-1.5 flex items-center justify-between">
                                  <span className="text-[10px] text-slate-400">
                                    {new Date(item.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => copyNotebookItem(item)}
                                      className="flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-indigo-50 hover:text-indigo-500"
                                      aria-label="复制笔记"
                                      title="复制"
                                    >
                                      {copiedNotebookId === item.id ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteNotebookItem(item.id)}
                                      className="flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                                      aria-label="删除笔记"
                                      title="删除"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
              </div>

              {reverseMode === 'image' && (
                <div className="mt-3 space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/35 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black text-slate-800">图片生视频调整</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">不填写的部分默认保持图片原样，只补全自然的视频动态。</div>
                    </div>
                    <label className="inline-flex shrink-0 items-center gap-2 text-[11px] font-bold text-slate-600">
                      <input
                        type="checkbox"
                        checked={imageToVideoAddPainting}
                        onChange={(event) => setImageToVideoAddPainting(event.target.checked)}
                        disabled={isLoading}
                        className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      加入挂画/装饰画
                    </label>
                  </div>
                  <div className="rounded-xl border border-indigo-100 bg-white/80 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <label htmlFor="image-to-video-duration" className="text-[11px] font-bold text-slate-700">
                        视频时长（秒）<span className="ml-1 text-red-500">必填</span>
                      </label>
                      <span className="text-[10px] font-semibold text-slate-400">
                        当前模型支持 {getVideoGenerationDurationLimits(seedanceModel).min}-{getVideoGenerationDurationLimits(seedanceModel).max} 秒
                      </span>
                    </div>
                    <input
                      id="image-to-video-duration"
                      type="number"
                      min={getVideoGenerationDurationLimits(seedanceModel).min}
                      max={getVideoGenerationDurationLimits(seedanceModel).max}
                      step={1}
                      inputMode="numeric"
                      required
                      value={imageToVideoDuration}
                      onChange={(event) => setImageToVideoDuration(event.target.value)}
                      placeholder={`请输入 ${getVideoGenerationDurationLimits(seedanceModel).min}-${getVideoGenerationDurationLimits(seedanceModel).max} 之间的整数`}
                      disabled={isLoading}
                      className="mt-2 w-full rounded-xl border border-indigo-100 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                    />
                  </div>
                  {imageToVideoAddPainting && (
                    <div className="space-y-3 rounded-xl border border-indigo-100 bg-white/80 p-3">
                      {imageToVideoPainting ? (
                        <div className="flex items-center gap-3">
                          <img
                            src={imageToVideoPainting.previewUrl}
                            alt={imageToVideoPainting.fileName}
                            className="size-16 rounded-lg bg-slate-100 object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold text-slate-700">{imageToVideoPainting.fileName}</div>
                            <div className="mt-1 text-[11px] text-indigo-500">已作为挂画参考图</div>
                          </div>
                          <button
                            type="button"
                            onClick={clearImageToVideoPainting}
                            className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                            aria-label="移除挂画参考图"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => imageToVideoPaintingInputRef.current?.click()}
                          disabled={isLoading}
                          className="flex min-h-[92px] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-indigo-200 text-center text-indigo-600 hover:bg-indigo-50/50 disabled:opacity-60"
                        >
                          <ImageIcon className="size-5" />
                          <span className="text-xs font-bold">上传挂画/装饰画参考图</span>
                        </button>
                      )}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600">插入位置</label>
                        <input
                          type="text"
                          value={imageToVideoPaintingPlacement}
                          onChange={(event) => setImageToVideoPaintingPlacement(event.target.value)}
                          placeholder="如：人物身后的白墙中央，位于人物右侧"
                          disabled={isLoading}
                          className="mt-1.5 w-full rounded-xl border border-indigo-100 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {reverseMode === 'replace' && (
                <div className="mt-3 space-y-3">
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3">
                    <div className="mb-2 text-xs font-bold text-slate-700">替换产品类型</div>
                    <div className="flex flex-wrap gap-2">{(['hanging', 'sticker', 'ornament', 'generic'] as const).map(type => <button key={type} type="button" disabled={isLoading || replacementReferenceUploading} onClick={() => switchReplacementProduct(type)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold', replacementProductType === type ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-slate-200 bg-white text-slate-600')}>{replacementProductLabel(type)}</button>)}</div>
                    <p className="mt-2 text-[11px] leading-5 text-slate-500">使用同类产品视频换款，保留原镜头和动作；原动作不兼容时会提示重新选择视频。{replacementProductType === 'ornament' ? '摆件需上传本款正面和背面，侧面选传。原视频提供镜头与动作，新款照片决定摆件外观。' : ''}</p>
                  </div>

                  <div className="rounded-2xl border border-slate-300 bg-slate-100 p-3">
                    {replaceImage ? (
                      <div className="space-y-3">
                        <img
                          src={replaceImage.previewUrl}
                          alt={replaceImage.fileName}
                          className="aspect-video w-full rounded-xl bg-slate-950 object-contain"
                        />
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 text-xs font-semibold text-slate-500">
                            <span className="block truncate">{replaceImage.fileName}</span>
                            <span className="text-slate-400">{replacementProductType === 'ornament' ? '本款正面（必传）' : '替换参考图'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={clearReplaceImage}
                            className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white hover:text-slate-600"
                            aria-label="移除参考图"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => replaceImageInputRef.current?.click()}
                        disabled={isLoading}
                        className="flex min-h-[120px] w-full flex-col items-center justify-center gap-3 rounded-xl text-center transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span className="flex size-10 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                          <ImageIcon className="size-4" />
                        </span>
                        <span className="text-sm font-bold text-slate-700">{replacementProductType === 'ornament' ? '上传本款正面（必传）' : '上传替换参考图'}</span>
                        <span className="max-w-xs text-xs leading-5 text-slate-400">
                          上传你想替换成的元素图片
                        </span>
                      </button>
                    )}
                  </div>

                  {!replaceImage && (
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryModalKind('image-creative');
                        setShowHistoryModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
                    >
                      <History className="size-3 text-slate-400" />
                      <span>历史图片</span>
                      <span className="rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">{imageHistory.length}</span>
                    </button>
                  )}

                  {replacementProductType === 'ornament' && <div className="grid grid-cols-2 gap-2">
                    {(['back', 'side'] as const).map(kind => <div key={kind} className="rounded-xl border border-sky-100 bg-sky-50/50 p-2">
                      <div className="text-xs font-bold text-slate-700">{kind === 'side' ? '侧面结构参考（选传）' : '本款背面（必传）'}</div>
                      {replacementReferences[kind] && <img src={replacementReferences[kind]!.previewUrl} alt="辅助结构参考" className="mt-2 h-24 w-full object-contain" />}
                      <label className="mt-2 inline-flex cursor-pointer rounded-full border border-sky-200 bg-white px-2 py-1 text-[10px] text-sky-700">{replacementReferences[kind] ? '更换图片' : '上传图片'}<input type="file" accept="image/*" disabled={!replaceImage || isLoading || replacementReferenceUploading} className="hidden" onChange={event => { void handleReplacementReferenceChange(kind, event.target.files?.[0] || null); event.target.value = ''; }} /></label>
                      <button type="button" disabled={!replaceImage || isLoading || replacementReferenceUploading} onClick={() => { setOrnamentHistoryTarget('replacement'); setHistoryModalKind(`ornament-${kind}`); setShowHistoryModal(true); }} className="ml-1 text-[10px] font-semibold text-sky-700">历史图片</button>
                      {replacementReferences[kind] && <button type="button" disabled={isLoading || replacementReferenceUploading} onClick={() => { URL.revokeObjectURL(replacementReferences[kind]!.previewUrl); setReplacementReferences(current => ({ ...current, [kind]: null })); }} className="ml-1 text-[10px] text-slate-500">移除</button>}
                    </div>)}
                  </div>}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-600">替换目标</label>
                      <input
                        type="text"
                        value={replaceTarget}
                        onChange={(e) => setReplaceTarget(e.target.value)}
                        placeholder="如：书架"
                        disabled={isLoading}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none transition-colors placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium text-slate-400">常用：</span>
                        <button
                          type="button"
                          onClick={() => setReplaceTarget(`视频中的${replacementElementLabel(replacementProductType)}`)}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          {`视频中的${replacementElementLabel(replacementProductType)}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplaceTarget(`原视频中需要换款的${replacementElementLabel(replacementProductType)}`)}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          指定产品位置
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-600">替换成</label>
                      <input
                        type="text"
                        value={replaceWith}
                        onChange={(e) => setReplaceWith(e.target.value)}
                        placeholder="如：书桌"
                        disabled={isLoading}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none transition-colors placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium text-slate-400">常用：</span>
                        <button
                          type="button"
                          onClick={() => setReplaceWith(`图片中的${replacementElementLabel(replacementProductType)}`)}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          {`图片中的${replacementElementLabel(replacementProductType)}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplaceWith(`参考图中的完整${replacementElementLabel(replacementProductType)}`)}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          参考图完整产品
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {reverseMode === 'replace' && replacementProductType === 'ornament' && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="mb-2 text-xs font-bold text-slate-600">摆台外框尺寸</div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <label>宽 <input aria-label="替换摆台宽度（厘米）" type="number" min={0.1} max={500} step="any" value={replacementOrnamentWidthCm} disabled={isLoading} onChange={(event) => setReplacementOrnamentWidthCm(Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" /> 厘米</label>
                          <span>×</span>
                          <label>高 <input aria-label="替换摆台高度（厘米）" type="number" min={0.1} max={500} step="any" value={replacementOrnamentHeightCm} disabled={isLoading} onChange={(event) => setReplacementOrnamentHeightCm(Number(event.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1" /> 厘米</label>
                        </div>
                        <p className="mt-2 text-[10px] text-slate-400">默认20×20厘米，指完整外框；尺寸会写入视频生成提示词。修改后请重新分析。</p>
                      </div>
              )}

              <div className="mt-3 space-y-1.5">
                <label className="text-[11px] font-bold text-slate-600">额外调整（可选）</label>
                <textarea
                  ref={additionalChangeRef} data-usage-field="extra_changes"
                  value={additionalChange}
                  onChange={(e) => setAdditionalChange(e.target.value)}
                  placeholder="如：把模特衣服换成红色；台词：“欢迎光临”"
                  disabled={isLoading}
                  rows={2}
                  className="min-h-[48px] w-full resize-none overflow-hidden rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold leading-5 text-slate-900 outline-none transition-colors placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                />
                <p className="text-[10px] text-slate-400">人物台词可写成「台词：“原话”」或「人物说话内容为：原话」；系统会逐字保留到右侧提示词。</p>
                {reverseMode === 'image' && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span>快捷选项 · 可不选，冲突时以手写要求为准</span>
                      {imageChoices.length > 0 && (
                        <button type="button" disabled={isLoading} onClick={() => setImageChoices([])}
                          className="shrink-0 font-semibold text-indigo-600 hover:underline">清空选项</button>
                      )}
                    </div>
                    {intentGroups.map(group => (
                      <div key={group.name} role="group" aria-label={group.name} className="flex items-start gap-2">
                        <span className="shrink-0 text-[11px] font-semibold leading-6 text-slate-600">{group.name}</span>
                        <div className="flex flex-wrap gap-1">
                          {group.choices.map((choice: ImageChoice) => (
                            <button key={choice} type="button" disabled={isLoading}
                              aria-pressed={imageChoices.includes(choice)}
                              onClick={() => setImageChoices(current => toggleImageChoice(current, choice))}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] leading-4 text-slate-600 transition-colors hover:border-indigo-300 aria-pressed:border-indigo-500 aria-pressed:bg-indigo-600 aria-pressed:text-white disabled:opacity-60">
                              {choice}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center">
                {additionalChangeHistory.length > 0 && (
                  <div className="relative">
                    {!isAdditionalHistoryOpen && (
                      <button
                        type="button"
                        onClick={() => setIsAdditionalHistoryOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
                      >
                        <History className="size-3 text-slate-400" />
                        <span>历史记录</span>
                        <span className="rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">{additionalChangeHistory.length}</span>
                      </button>
                    )}
                    {isAdditionalHistoryOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-20 bg-slate-900/20 backdrop-blur-sm"
                          onClick={() => setIsAdditionalHistoryOpen(false)}
                        ></div>
                        <div ref={additionalHistoryRef} className="fixed left-1/2 top-1/2 z-30 w-[480px] max-h-[70vh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-2xl border border-slate-200/60 bg-white/95 shadow-2xl">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-3">
                            <div className="flex items-center gap-2">
                              <History className="size-4 text-slate-500" />
                              <div>
                                <div className="text-xs font-black text-slate-900">额外调整历史记录</div>
                                <div className="mt-0.5 text-[11px] text-slate-400">点击记录可填充到输入框</div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsAdditionalHistoryOpen(false)}
                              className="flex size-7 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                              aria-label="收起"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                          <div className="flex-1 overflow-y-auto p-3">
                            <div className="sticky top-0 z-10 mb-3 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                              <div className="flex items-center gap-2">
                                <Search className="size-3.5 shrink-0 text-slate-400" />
                                <input
                                  type="text"
                                  value={additionalHistorySearch}
                                  onChange={(event) => setAdditionalHistorySearch(event.target.value)}
                                  placeholder="搜索额外调整历史..."
                                  className="h-7 min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-700 outline-none placeholder:text-slate-300"
                                  autoFocus
                                />
                                {additionalHistorySearch.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => setAdditionalHistorySearch("")}
                                    className="flex size-6 items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-slate-100 hover:text-slate-500"
                                    aria-label="清空搜索"
                                  >
                                    <X className="size-3" />
                                  </button>
                                )}
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                                  {filteredAdditionalChangeHistory.length}/{additionalChangeHistory.length}
                                </span>
                              </div>
                            </div>
                            {filteredAdditionalChangeHistory.length === 0 ? (
                              <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs font-bold text-slate-400">
                                没有匹配的历史记录
                              </div>
                            ) : (
                            <div className="space-y-2">
                              {filteredAdditionalChangeHistory.map(({ item, index }) => (
                                <div
                                  key={`${item.createdAt}-${index}`}
                                  className="group relative rounded-xl border border-slate-200/70 bg-white/80 p-3 shadow-sm"
                                >
                                  <div className="whitespace-pre-wrap text-xs leading-5 text-slate-700 pr-6">
                                    {item.text}
                                  </div>
                                  <div className="mt-1.5 flex items-center justify-between">
                                    <span className="text-[10px] text-slate-400">第 {additionalChangeHistory.length - index} 条</span>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => copyAdditionalHistory(item.text)}
                                        className="flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-indigo-50 hover:text-indigo-500"
                                        aria-label="复制"
                                        title="复制"
                                      >
                                        {copiedAdditionalId === item.text ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAdditionalChange(item.text);
                                          setIsAdditionalHistoryOpen(false);
                                        }}
                                        className="flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-indigo-50 hover:text-indigo-500"
                                        aria-label="使用"
                                        title="填充到输入框"
                                      >
                                        <Sparkles className="size-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deleteAdditionalChangeHistory(item.text)}
                                        className="flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                                        aria-label="删除"
                                        title="删除"
                                      >
                                        <Trash2 className="size-3" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {reverseMode !== 'image' && (
                  <div className="ml-auto flex w-[180px] items-center gap-2">
                    <input
                      id="enable-character-remix"
                      type="checkbox"
                      checked={enableCharacterRemix}
                      onChange={(e) => setEnableCharacterRemix(e.target.checked)}
                      disabled={isLoading}
                      className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <label htmlFor="enable-character-remix" className="text-xs font-semibold text-slate-600 cursor-pointer select-none">
                      启用人物改造
                    </label>
                  </div>
                )}
              </div>

              {reverseMode !== 'image' && enableCharacterRemix && (
                <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/45 p-3">
                  <label htmlFor="character-remix" className="text-[11px] font-bold text-indigo-700">人物改造要求</label>
                  <input
                    id="character-remix"
                    type="text"
                    value={characterRemix}
                    onChange={(e) => setCharacterRemix(e.target.value)}
                    placeholder="如：把人物改成80岁左右的女性，服装要符合茶室环境"
                    disabled={isLoading}
                    className="mt-1.5 w-full rounded-xl border border-indigo-100 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none transition-colors placeholder:text-slate-300 focus:border-indigo-400 disabled:opacity-60"
                  />
                  <p className="mt-1.5 text-[11px] leading-4 text-indigo-500">
                    只改变人物年龄、性别、气质、发型和服装等人物设定；场景、道具、镜头、动作流程和光影节奏仍按原视频复刻。
                  </p>
                </div>
              )}

              <div className="mt-3 flex justify-end">
                <div className="ml-auto flex w-[180px] items-center gap-2">
                  <input
                    id="include-subtitles"
                    type="checkbox"
                    checked={includeSubtitles}
                    onChange={(e) => setIncludeSubtitles(e.target.checked)}
                    disabled={isLoading}
                    className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <label htmlFor="include-subtitles" className="text-xs font-semibold text-slate-600 cursor-pointer select-none">
                    反推提示词包含字幕内容
                  </label>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={prepareVideoReversePrompt}
                  disabled={
                    isLoading ||
                    (reverseMode === 'image' ? selectedMedia?.kind !== 'image' : selectedMedia?.kind !== 'video') ||
                    (reverseMode === 'image' && !imageToVideoDuration.trim()) ||
                    (reverseMode === 'replace' && (replacementReferenceUploading || !replaceImage || !replaceTarget.trim() || !replaceWith.trim()))
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Sparkles className="size-3.5" />
                  {reverseMode === 'replace' ? '填入替换指令' : reverseMode === 'image' ? '生成图片生视频提示词' : '填入反推指令'}
                </button>
              </div>

              <div className="mt-5 rounded-2xl border border-slate-300 bg-slate-100">
                <div className="flex items-center justify-between gap-3 border-b border-slate-300 px-4 py-3">
                  <div>
                    <div className="text-xs font-black text-slate-900">豆包分析记录</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">反推结果会显示在这里，并可同步到右侧</div>
                  </div>
                  {isLoading && (
                    <span className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600">
                      <Loader2 className="size-3.5 animate-spin" />
                      分析中
                    </span>
                  )}
                </div>

                <div ref={analysisScrollRef} className="max-h-[440px] overflow-y-auto p-3">
                  {messages.filter((msg) => msg.id !== 'creative_welcome').length === 0 ? (
                    <div className="grid min-h-[130px] place-items-center rounded-xl bg-white text-center">
                      <div>
                        <div className="text-sm font-bold text-slate-600">上传视频后开始反推</div>
                        <div className="mt-1 text-xs text-slate-400">点击"填入反推指令"，再开始反推。</div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <AnimatePresence initial={false}>
                        {messages.filter((msg) => msg.id !== 'creative_welcome').map((msg) => (
                          <motion.div
                            key={msg.id}
                            id={`creative-analysis-${msg.id}`}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={cn("flex flex-col", msg.role === 'user' ? "items-end" : "items-start")}
                          >
                            <div className="mb-1.5 flex items-center gap-2 px-1">
                              <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                {msg.role === 'user' ? '学生' : 'AI 助手'}
                              </span>
                              <span className="text-[10px] text-slate-300">•</span>
                              <span className="text-[10px] font-bold text-slate-400">
                                {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {msg.role === 'assistant' && msg.content && (
                                <button
                                  type="button"
                                  onClick={() => copyMessageContent(msg.id, msg.content)}
                                  className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                                  aria-label="复制消息"
                                >
                                  {copiedMessageId === msg.id ? (
                                    <>
                                      <Check className="size-3 text-emerald-500" />
                                      已复制
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="size-3" />
                                      复制
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                            <div className={cn(
                              "border transition-all duration-300",
                              msg.role === 'user'
                                ? "max-w-[86%] rounded-2xl rounded-tr-sm border-slate-800 bg-slate-900 px-4 py-3 text-sm leading-7 text-white shadow-sm whitespace-pre-wrap"
                                : "w-full rounded-2xl border border-slate-300 bg-white px-4 py-4 text-slate-700 shadow-sm"
                            )}>
                              {msg.type === 'video' && msg.mediaUrl ? (
                                <div className="space-y-2">
                                  <video
                                    src={msg.mediaUrl}
                                    controls
                                    preload="metadata"
                                    className="max-h-52 w-full rounded-xl bg-slate-950 object-contain"
                                  />
                                  <div className="truncate text-xs text-slate-400">{msg.fileName || '已加入当前会话视频上下文'}</div>
                                </div>
                              ) : msg.pending && !msg.content ? (
                                <Loader2 className="size-4 animate-spin text-indigo-600" />
                              ) : (
                                msg.role === 'assistant' ? renderAssistantMessageContent(msg.content) : msg.content
                              )}
                            </div>
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4">
                {!isManualInputOpen ? (
                  <button
                    type="button"
                    onClick={() => setIsManualInputOpen(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 py-3 text-xs font-bold text-slate-500 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-700"
                  >
                    <ChevronDown className="size-3.5" />
                    展开手动输入
                  </button>
                ) : (
                  <div className="rounded-2xl border border-slate-300 bg-white p-3 shadow-sm focus-within:border-indigo-300">
                    <div className="mb-2 flex items-center justify-between">
                      <span id="creative-manual-input-label" className="text-xs font-bold text-slate-500">手动输入</span>
                      <button
                        type="button"
                        onClick={() => setIsManualInputOpen(false)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                      >
                        <ChevronUp className="size-3" />
                        收起
                      </button>
                    </div>
                    <textarea
                      ref={textareaRef} data-usage-field="creative_input"
                      aria-labelledby="creative-manual-input-label"
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                          event.preventDefault();
                          handleSend();
                        }
                      }}
                      placeholder="填写反推提示词指令，或让豆包按你的要求分析视频..."
                      className="min-h-[104px] w-full resize-none border-none bg-transparent p-1 pr-14 text-sm leading-7 text-slate-700 outline-none"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isLoading}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <ImageIcon className="size-3.5" />
                          上传图片
                        </button>
                        <span className="text-[11px] font-medium text-slate-300">|</span>
                        <span className="text-[11px] font-medium text-slate-400">Enter 发送，Shift + Enter 换行</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSend()}
                        disabled={!input.trim() || isLoading}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                        开始反推
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {(requestError || !configReachable || !arkApiConfigured) && (
                <div className="mt-3 space-y-1 text-[11px] font-medium leading-5 text-red-500">
                  {!configReachable && <div>无法读取服务端配置，请确认后端已启动。</div>}
                  {configReachable && !arkApiConfigured && <div>服务端缺少 ARK_API_KEY，创意创作暂时不可用。</div>}
                  {requestError && <div>{requestError}</div>}
                </div>
              )}
              </>
              )}

            </div>

            <div ref={seedancePanelRef} className="rounded-[22px] border border-slate-300 bg-white p-4 shadow-[0_10px_40px_rgba(15,23,42,0.1)] md:p-5">
              <div className="mb-4 flex min-h-[49px] items-start justify-between gap-3">
                <div>
                  <div className="mb-1 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-violet-500">
                    <Sparkles className="size-3.5" />
                    模块二
                  </div>
                  <h2 className="text-base font-black text-slate-900">AI 生成视频</h2>
                </div>
                <div className={cn("flex flex-col items-end gap-1.5", showPersonReplacement && "hidden")}>
                  <select
                    value={seedanceModel}
                    onChange={(event) => {
                      const nextModel = event.target.value as SeedanceModelId;
                      setSeedanceModel(nextModel);
                      const nextResolution = nextModel === 'apimart-wan3.0-video' ? '480p' : undefined;
                      if (nextResolution) setSeedanceResolution(nextResolution);
                      if (isWanVideoModel(nextModel)) {
                        const fromMaterial = paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim();
                        const audio = fromMaterial ? paintingWanGenerateAudio : extractExplicitAudioPreference(seedancePrompt);
                        if (audio !== null) setSeedanceGenerateAudio(audio);
                      }
                      rememberManualSeedancePreference({
                        model: nextModel,
                        ...(nextResolution ? { resolution: nextResolution } : {}),
                      });
                    }}
                    disabled={isSeedanceLoading || seedanceTaskMode === 'video-edit-painting'}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[10px] font-black outline-none transition-colors disabled:opacity-60",
                      isMiniMaxModel(seedanceModel)
                        ? "border-sky-600 bg-sky-600 text-white shadow-[0_5px_14px_rgba(2,132,199,0.28)]"
                      : isWanVideoModel(seedanceModel)
                        ? "border-indigo-600 bg-indigo-600 text-white shadow-[0_5px_14px_rgba(79,70,229,0.28)]"
                      : seedanceModel === SEEDANCE_2_6_FLASH_MODEL
                        ? "border-cyan-600 bg-cyan-600 text-white shadow-[0_5px_14px_rgba(8,145,178,0.28)]"
                      : seedanceModel === 'doubao-seedance-2-5-260628'
                        ? "border-violet-600 bg-violet-600 text-white shadow-[0_5px_14px_rgba(124,58,237,0.28)]"
                          : "border-emerald-600 bg-emerald-600 text-white shadow-[0_5px_14px_rgba(5,150,105,0.28)]"
                    )}
                    aria-label="选择视频生成模型"
                  >
                    <option className="bg-white text-slate-800" value="doubao-seedance-2-6-flash-261215">
                      {getSeedance26FlashPromoStatus().active ? 'Seedance 2.6 Flash（8折至2027-01-31）' : 'Seedance 2.6 Flash（8折已到期）'}
                    </option>
                    <option className="bg-white text-slate-800" value="doubao-seedance-2-0-260128">Seedance 2.0 稳定版</option>
                    <option className="bg-white text-slate-800" value="doubao-seedance-2-5-260628">Seedance 2.5 测试版</option>
                    <option className="bg-white text-slate-800" value="wan3.0-video">千问 Wan3.0 Video（官方）</option>
                    <option className="bg-white text-slate-800" value="apimart-wan3.0-video">万相3（第三方测试）</option>
                  </select>
                  <span className="rounded-full bg-slate-50 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500">
                    今日 ¥{seedanceCostStats.daily} / 本月 ¥{seedanceCostStats.monthly} / 本年 ¥{seedanceCostStats.yearly}
                  </span>
                </div>
              </div>

              <div className="mb-4 flex h-9 rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => { setShowPersonReplacement(false); switchSeedanceTaskMode('generate'); }}
                  className={cn(
                    "flex-1 rounded-lg px-4 text-xs font-black transition-colors",
                    !showPersonReplacement && seedanceTaskMode === 'generate' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  常规生成
                </button>
                <button type="button" onClick={() => setShowPersonReplacement(true)} className={cn("flex-1 rounded-lg px-2 text-xs font-black transition-colors", showPersonReplacement ? "bg-violet-600 text-white shadow-sm" : "text-slate-500 hover:text-slate-700")}>
                  视频局部编辑
                </button>
              </div>
              <div hidden={!showPersonReplacement}><PersonReplacementPanel incomingClip={incomingEditClip} onSaveToLibrary={(task, onSaved) => {
                const editPaintingName = task.hasProductReference
                  ? extractProductHintFromFileName(task.productReferenceName)
                  : extractProductHintFromFileName(task.sourceName);
                void openSeedanceLibrarySave({
                  taskId: task.id,
                  personReplacementId: task.id,
                  model: task.model,
                  prompt: task.prompt,
                  paintingName: editPaintingName || undefined,
                  createdAt: task.createdAt,
                  onSaved,
                });
              }} /></div>
              <div hidden={showPersonReplacement}>
              {!VIDEO_DIRECT_PAINTING_ENABLED && seedanceTaskMode === 'video-edit-painting' && (
                <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                  这是旧版直接换画任务，仍可查看进度、预览和保存成片。新的视频编辑请使用“视频局部编辑”。
                  <button type="button" onClick={() => setShowPersonReplacement(true)} className="ml-2 font-bold text-violet-700">进入视频局部编辑</button>
                </div>
              )}

              {seedanceTaskMode === 'generate' && seedanceModel === SEEDANCE_2_6_FLASH_MODEL && (() => {
                const promo = getSeedance26FlashPromoStatus();
                return (
                  <div className={cn(
                    "mb-4 rounded-xl border px-3 py-2 text-[11px] font-semibold leading-5",
                    promo.expired
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : promo.expiringSoon
                        ? "border-amber-200 bg-amber-50 text-amber-700"
                        : "border-cyan-200 bg-cyan-50 text-cyan-700"
                  )}>
                    {promo.expired
                      ? `⚠️ 提醒：Seedance 2.6 Flash 8 折优惠已于 ${promo.endDate} 到期，现已恢复原价（480P 约 ¥0.36/秒），请核对火山控制台最新价格。`
                      : `Seedance 2.6 Flash 限时 8 折优惠至 ${promo.endDate}（480P 约 ¥0.29/秒，到期后恢复原价约 ¥0.36/秒${promo.expiringSoon ? `，仅剩 ${promo.daysRemaining} 天` : ''}）。`}
                  </div>
                );
              })()}
              {seedanceTaskMode === 'generate' && isMiniMaxModel(seedanceModel) && (
                <div className={cn(
                  "mb-4 rounded-xl border px-3 py-2 text-[11px] font-semibold leading-5",
                  minimaxApiConfigured
                    ? "border-sky-200 bg-sky-50 text-sky-700"
                    : "border-amber-200 bg-amber-50 text-amber-700"
                )}>
                  {minimaxApiConfigured
                    ? 'MiniMax H3 试验版：固定 768P（0.5元/秒），最多支持5张参考图。'
                    : '需要先在服务端配置 MINIMAX_API_KEY，重启服务后才能提交 MiniMax H3 任务。'}
                </div>
              )}
              {seedanceTaskMode === 'generate' && isWanVideoModel(seedanceModel) && (
                <div className={cn(
                  "mb-4 rounded-xl border px-3 py-2 text-[11px] font-semibold leading-5",
                  (seedanceModel === 'apimart-wan3.0-video' ? apimartApiConfigured : dashscopeApiConfigured)
                    ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                    : "border-amber-200 bg-amber-50 text-amber-700"
                )}>
                  {(seedanceModel === 'apimart-wan3.0-video' ? apimartApiConfigured : dashscopeApiConfigured)
                    ? seedanceModel === 'apimart-wan3.0-video' ? '第三方万相3测试：480P预估0.21元/秒，各分辨率按充值折算七折估算；声音开关同价，实际以平台账单为准。' : 'Wan3.0 Video：默认480P，约0.30元/秒；支持2-30秒，实际费用以阿里云账单为准。'
                    : seedanceModel === 'apimart-wan3.0-video' ? '需要先在服务端配置图片API凭证。' : '需要先在服务端配置 DASHSCOPE_API_KEY，重启服务后才能提交 Wan3.0 任务。'}
                </div>
              )}

              <div className="rounded-2xl border border-slate-300 bg-slate-100 p-3 relative">
                {VIDEO_DIRECT_PAINTING_ENABLED && seedanceTaskMode === 'video-edit-painting' && (
                  <div className="mb-3 rounded-xl border border-violet-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="text-sm font-black text-slate-900">Seedance 2.5 视频编辑</div>
                        <div className="mt-1 text-[11px] font-medium text-slate-500">直接保留原视频动作和镜头，只替换目标挂画</div>
                      </div>
                      <span className="rounded-full bg-violet-50 px-3 py-1 text-[10px] font-black text-violet-700">原比例 · 原时长</span>
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {(['video', 'image'] as const).map((kind) => {
                        const reference = seedanceReferences.find((item) => item.kind === kind);
                        const isVideo = kind === 'video';
                        return (
                          <div key={kind} className="space-y-2">
                            <button
                              type="button"
                              onClick={() => (isVideo ? videoEditVideoInputRef : videoEditImageInputRef).current?.click()}
                              disabled={isSeedanceLoading}
                              className="flex min-h-20 w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-left transition-colors hover:border-violet-300 hover:bg-violet-50/40 disabled:opacity-60"
                            >
                              <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white text-slate-400 shadow-sm">
                                {reference?.previewUrl ? (
                                  isVideo
                                    ? <video src={reference.previewUrl} className="size-full object-cover" muted />
                                    : <img src={reference.previewUrl} alt="目标挂画" className="size-full object-cover" />
                                ) : isVideo ? <Film className="size-5" /> : <ImageIcon className="size-5" />}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-black text-slate-800">{isVideo ? '上传原视频' : '上传目标挂画'}</div>
                                <div className="mt-1 truncate text-[11px] font-medium text-slate-400">
                                  {reference?.fileName || (isVideo ? '4-30 秒，最大 50MB' : '保持原图文字、比例与颜色')}
                                </div>
                                {isVideo && videoEditSourceDuration && (
                                  <div className="mt-1 text-[10px] font-black text-emerald-600">视频时长 {videoEditSourceDuration.toFixed(1)} 秒</div>
                                )}
                              </div>
                            </button>
                            {(isVideo ? videoHistory.length : imageHistory.length) > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryModalKind(isVideo ? 'video-edit-video' : 'video-edit-image');
                                  setShowHistoryModal(true);
                                }}
                                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-600 shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50/50 hover:text-violet-700"
                              >
                                <History className="size-3 text-slate-400" />
                                <span>{isVideo ? '历史视频' : '历史图片'}</span>
                                <span className="rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-500">
                                  {isVideo ? videoHistory.length : imageHistory.length}
                                </span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1.5 block text-[11px] font-black text-slate-600">原视频中要替换的位置</span>
                        <textarea
                          ref={videoEditTargetRef}
                          rows={1}
                          value={videoEditTarget}
                          onChange={(event) => {
                            const nextTarget = event.target.value;
                            setVideoEditTarget(nextTarget);
                            setSeedancePrompt(buildVideoEditPaintingPrompt(nextTarget, videoEditAdjustments));
                          }}
                          placeholder="例如：人物手中正在展开的卷轴挂画"
                          className="min-h-10 w-full resize-none overflow-hidden rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium leading-5 text-slate-700 outline-none focus:border-violet-300"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1.5 block text-[11px] font-black text-slate-600">额外调整（选填）</span>
                        <textarea
                          ref={videoEditAdjustmentsRef} data-usage-field="video_adjustment"
                          rows={1}
                          value={videoEditAdjustments}
                          onChange={(event) => {
                            const nextAdjustments = event.target.value;
                            setVideoEditAdjustments(nextAdjustments);
                            setSeedancePrompt(buildVideoEditPaintingPrompt(videoEditTarget, nextAdjustments));
                          }}
                          placeholder="例如：墙面改为浅灰色，其他内容不变"
                          className="min-h-10 w-full resize-none overflow-hidden rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium leading-5 text-slate-700 outline-none focus:border-violet-300"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* 提示词输入框 + 内部参考素材 */}
                <div className="relative">
                  {(seedanceDialogueLines.length > 0 || canRemoveSeedanceDialogue) && (
                    <div
                      className="absolute right-3 top-3 z-20 flex items-center gap-2"
                    >
                      {unmatchedSeedanceDialogueLines.length > 0 && !isSeedancePromptEditing && (
                        <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-700">
                          台词待核对
                        </span>
                      )}
                      {canRemoveSeedanceDialogue && (
                        <button
                          type="button"
                          onClick={handleRemoveSeedanceDialogue}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white/95 px-2.5 py-1 text-[10px] font-black text-rose-600 shadow-sm transition-colors hover:border-rose-300 hover:bg-rose-50"
                          title="删除当前提示词中的人声台词，并将本条视频设为静音"
                        >
                          <Trash2 className="size-3" />
                          一键删除台词
                        </button>
                      )}
                      {seedanceDialogueLines.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextEditing = !isSeedancePromptEditing;
                            setIsSeedancePromptEditing(nextEditing);
                            if (nextEditing) requestAnimationFrame(() => seedancePromptRef.current?.focus());
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-2.5 py-1 text-[10px] font-black text-slate-600 shadow-sm hover:border-emerald-300 hover:text-emerald-700"
                        >
                          <BookText className="size-3" />
                          {isSeedancePromptEditing ? '查看台词位置' : '编辑提示词'}
                        </button>
                      )}
                    </div>
                  )}
                  {showSeedancePromptPreview ? (
                    <div
                      ref={seedancePromptPreviewRef}
                      className={cn(
                        "relative h-[280px] w-full overflow-y-auto rounded-xl border bg-white p-4 pb-20 pt-12 text-sm leading-7 text-slate-700 whitespace-pre-wrap break-words",
                        seedancePromptHighlight ? "border-violet-400 ring-2 ring-violet-300" : "border-slate-300",
                      )}
                    >
                      {renderHighlightedText(seedancePromptPreviewHighlight)}
                    </div>
                  ) : (
                    <textarea
                      ref={seedancePromptRef} data-usage-field="video_prompt"
                      value={seedancePrompt}
                      onChange={handleSeedancePromptChange}
                      onKeyDown={handleSeedanceKeyDown}
                      readOnly={seedanceTaskMode === 'video-edit-painting'}
                      placeholder={seedanceTaskMode === 'video-edit-painting' ? '上传原视频和目标挂画后即可提交视频编辑任务' : '等待模块一反推出视频提示词...'}
                      className={cn(
                        "relative min-h-[280px] w-full resize-none rounded-xl border bg-white p-4 pb-20 text-sm leading-7 text-slate-700 outline-none transition-[border-color,box-shadow] focus:border-violet-300 whitespace-pre-wrap",
                        seedanceDialogueLines.length > 0 || canRemoveSeedanceDialogue ? "pt-12" : "",
                        seedancePromptHighlight ? "border-violet-400 ring-2 ring-violet-300" : "border-slate-300",
                      )}
                    />
                  )}

                  <audio ref={seedanceAudioPreviewRef} className="hidden" onEnded={() => setPlayingAudioReferenceId(null)} />

                  {/* 已上传的参考素材列表（放在输入框底部内部） */}
                  {seedanceReferences.length > 0 && (
                    <div className="absolute bottom-2 left-2 right-2 z-20 flex flex-wrap gap-1.5">
                      {seedanceReferences.map((reference, referenceIndex) => (
                        <div
                          key={reference.id}
                          className={cn(
                            "group flex items-center gap-1.5 rounded-lg border bg-white/90 px-2 py-1 shadow-sm backdrop-blur-sm transition-colors hover:border-violet-200",
                            playingAudioReferenceId === reference.id ? "border-violet-400 ring-2 ring-violet-100" : "border-slate-200",
                            reference.kind === 'audio' && "cursor-pointer",
                          )}
                          title={reference.kind === 'audio' ? '悬停试听；点击播放或暂停' : reference.fileName}
                          onMouseEnter={() => { if (reference.kind === 'audio') playSeedanceAudioPreview(reference); }}
                          onMouseLeave={() => { if (reference.kind === 'audio') stopSeedanceAudioPreview(); }}
                          onClick={() => { if (reference.kind === 'audio') toggleSeedanceAudioPreview(reference); }}
                        >
                          <div className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-slate-400">
                            {reference.kind === 'image' && reference.previewUrl ? (
                              <img src={reference.previewUrl} alt={reference.fileName} className="size-full object-cover" />
                            ) : reference.kind === 'video' && reference.previewUrl ? (
                              <video src={reference.previewUrl} className="size-full object-cover" muted />
                            ) : playingAudioReferenceId === reference.id ? (
                              <Volume2 className="size-3 animate-pulse text-violet-600" />
                            ) : (
                              <Music className="size-3" />
                            )}
                          </div>
                          <span className="max-w-[128px] truncate text-[10px] font-semibold text-slate-600">{reference.kind === 'audio' ? `${getAtReferenceLabel(reference, referenceIndex)} · ${reference.fileName}` : reference.fileName}</span>
                          {reference.kind === 'audio' && audioReferenceDurations[reference.id] && <span className="text-[9px] font-bold text-slate-400">{formatVideoDuration(audioReferenceDurations[reference.id])}</span>}
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); removeSeedanceReference(reference.id); }}
                            className="flex size-4 items-center justify-center rounded text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                            aria-label="移除参考素材"
                          >
                            <X className="size-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* @ 引用下拉菜单 */}
                  {showAtMenu && (
                    <div data-at-menu className="absolute left-0 right-0 top-full z-20 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden max-h-56 overflow-y-auto">
                      {seedanceReferences.length === 0 ? (
                        <div className="px-3 py-3 text-center text-xs text-slate-400">
                          暂无参考素材，请先点击下方“添加参考素材”上传
                        </div>
                      ) : (
                        (() => {
                          const filtered = seedanceReferences
                            .map((ref, i) => ({ ref, index: i, label: getAtReferenceLabel(ref, i) }))
                            .filter(({ label }) => label.toLowerCase().includes(atMenuFilter));
                          if (filtered.length === 0) {
                            return (
                              <div className="px-3 py-3 text-center text-xs text-slate-400">
                                未找到匹配的素材
                              </div>
                            );
                          }
                          return (
                            <>
                              <div className="px-3 py-2 text-[10px] font-bold text-slate-400 border-b border-slate-100">
                                选择参考素材插入到提示词中
                              </div>
                              {filtered.map((item, i) => (
                                <button
                                  key={item.ref.id}
                                  type="button"
                                  onClick={() => insertAtReference(item.index)}
                                  onMouseEnter={() => setAtMenuSelectedIndex(i)}
                                  className={cn(
                                    "flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors",
                                    i === atMenuSelectedIndex ? "bg-violet-50" : "hover:bg-violet-50"
                                  )}
                                >
                                  <div className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100 text-slate-400">
                                    {item.ref.kind === 'image' && item.ref.previewUrl ? (
                                      <img src={item.ref.previewUrl} alt={item.ref.fileName} className="size-full object-cover" />
                                    ) : item.ref.kind === 'video' && item.ref.previewUrl ? (
                                      <video src={item.ref.previewUrl} className="size-full object-cover" muted />
                                    ) : (
                                      <Music className="size-3.5" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-bold text-slate-700">
                                      {item.label} <span className="text-slate-400 font-medium">{item.ref.fileName}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {item.ref.kind === 'image' ? '参考图片' : item.ref.kind === 'video' ? '参考视频' : '参考音频'}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </>
                          );
                        })()
                      )}
                    </div>
                  )}
                </div>

                {seedanceTaskMode === 'generate' && hasVideoDraft && (
                  <button type="button" onClick={() => void restoreVideoDraft()}
                    disabled={restoringVideoDraft || isSeedanceLoading || isLoading || paintingLoading !== 'idle'}
                    title="恢复本机最近一次同步或提交的提示词、参考素材和生成参数，保留 7 天，不会自动生成"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50">
                    <RotateCcw className="size-3" />
                    {restoringVideoDraft ? '正在恢复…' : '恢复上次任务'}
                  </button>
                )}
                {seedanceTaskMode === 'generate' && (seedancePrompt.includes('【产品元素替换：ornament】') || seedancePrompt.includes(ORNAMENT_MARKER)) && (
                    <div className="mt-3 flex items-center gap-2 text-xs text-slate-700">
                      <span>本款参考图：</span>
                      <button type="button" onClick={() => ornamentRecoveryFrontInputRef.current?.click()}
                        className="rounded-full border border-slate-300 px-3 py-1 hover:bg-slate-50">
                        {seedanceReferences.some(item => item.ornamentView === 'front') ? '更换正面' : '上传正面'}
                      </button>
                      <button type="button" onClick={() => ornamentRecoveryBackInputRef.current?.click()}
                        className="rounded-full border border-slate-300 px-3 py-1 hover:bg-slate-50">
                        {seedanceReferences.some(item => item.ornamentView === 'back') ? '更换背面' : '上传背面'}
                      </button>
                      <span className="text-slate-500">核对同一款产品，无需重新反推</span>
                    </div>
                  )}
                {seedanceTaskMode === 'generate' && imageHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryModalKind('image-seedance');
                      setShowHistoryModal(true);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-violet-200 hover:bg-violet-50/40"
                  >
                    <History className="size-3 text-slate-400" />
                    <span>历史图片</span>
                    <span className="rounded-full bg-slate-100 px-1.5 py-0 text-[10px] font-bold text-slate-500">{imageHistory.length}</span>
                  </button>
                )}

                {/* 搜索替换按钮 */}
                {seedanceTaskMode === 'generate' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchText('');
                      setReplaceText('');
                      setShowSearchReplaceModal(true);
                    }}
                    className="mt-3 ml-2 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-violet-200 hover:bg-violet-50/40"
                  >
                    <Search className="size-3 text-slate-400" />
                    <span>搜索替换</span>
                  </button>
                )}

                {seedanceTaskMode === 'generate' && (
                  <span
                    className={cn(
                      "mt-3 ml-2 inline-flex items-center rounded-full border px-3 py-1.5 text-[11px] font-bold shadow-sm",
                      selectedVideoRate == null
                        ? "border-amber-200 bg-amber-50 text-amber-600"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    )}
                    title={selectedVideoRate == null ? '当前模型与分辨率的单价尚未配置' : '按当前选择估算，实际以平台账单为准'}
                  >
                    {selectedVideoRate == null || selectedVideoEstimatedCost == null
                      ? `${seedanceResolution.toUpperCase()}价格暂未配置`
                      : `¥${formatVideoRate(selectedVideoRate)}/秒 · ${seedanceDuration}秒预计 ¥${selectedVideoEstimatedCost.toFixed(2)}`}
                  </span>
                )}

                {/* 底部工具栏：添加素材 + 设置 */}
                <div className="mt-3 flex items-center gap-2">
                  {seedanceTaskMode === 'generate' && (
                    <button
                      type="button"
                      onClick={() => seedanceFileInputRef.current?.click()}
                      disabled={isSeedanceLoading}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Plus className="size-3.5" />
                      添加素材
                    </button>
                  )}
                  <div ref={seedanceSettingsRef} className="relative flex-1">
                    <button
                      type="button"
                      onClick={() => setShowSeedanceSettings((value) => !value)}
                      className="flex h-9 w-full flex-wrap items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-left text-xs font-bold text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50"
                    >
                      <SlidersHorizontal className="size-3.5 text-slate-500" />
                      <span>{seedanceResolution.toUpperCase()}</span>
                      <span className="h-3.5 w-px bg-slate-200" />
                      <span>{seedanceTaskMode === 'video-edit-painting' ? '原视频比例' : getSeedanceRatioLabel(seedanceRatio)}</span>
                      <span className="h-3.5 w-px bg-slate-200" />
                      <span>{seedanceTaskMode === 'video-edit-painting' ? '原视频时长' : `${seedanceDuration} 秒`}</span>
                      <span className="h-3.5 w-px bg-slate-200" />
                      <span className="inline-flex items-center gap-1">
                        <Volume2 className="size-3" />
                        {isMiniMaxModel(seedanceModel) ? '静音' : seedanceGenerateAudio ? '声音' : '静音'}
                      </span>
                      <span className="h-3.5 w-px bg-slate-200" />
                      <span>{seedanceWatermark ? '水印' : '无水印'}</span>
                    </button>

                    {showSeedanceSettings && (
                      <div className="absolute left-0 right-0 z-20 mt-2 rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_18px_45px_rgba(15,23,42,0.14)]">
                        <div>
                          <div className="mb-2 text-xs font-black text-slate-700">视频清晰度</div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {getSeedanceResolutions(seedanceModel).map((resolution) => (
                              <button
                                key={resolution}
                                type="button"
                                onClick={() => {
                                  setSeedanceResolution(resolution);
                                  rememberManualSeedancePreference({ resolution });
                                }}
                                className={cn(
                                  "rounded-xl border px-2 py-2 text-xs font-black uppercase transition-colors",
                                  seedanceResolution === resolution
                                    ? "border-violet-300 bg-violet-50 text-violet-700"
                                    : "border-slate-200 bg-slate-50 text-slate-500 hover:border-violet-200 hover:bg-white"
                                )}
                              >
                                {resolution}
                              </button>
                            ))}
                          </div>
                        </div>

                        {seedanceTaskMode === 'generate' && <div>
                          <div className="mb-2 mt-4 text-xs font-black text-slate-700">视频比例</div>
                          <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                            {SEEDANCE_RATIOS.map((ratio) => (
                              <button
                                key={ratio}
                                type="button"
                                onClick={() => {
                                  setSeedanceRatio(ratio);
                                  rememberManualSeedancePreference({ ratio });
                                }}
                                className={cn(
                                  "rounded-xl border px-2 py-2 text-xs font-black transition-colors",
                                  seedanceRatio === ratio
                                    ? "border-violet-300 bg-violet-50 text-violet-700"
                                    : "border-slate-200 bg-slate-50 text-slate-500 hover:border-violet-200 hover:bg-white"
                                )}
                              >
                                {getSeedanceRatioLabel(ratio)}
                              </button>
                            ))}
                          </div>
                        </div>}

                        {seedanceTaskMode === 'generate' && <div className="mt-4">
                          <div className="mb-2 text-xs font-black text-slate-700">视频时长</div>
                          <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                            {(isWanVideoModel(seedanceModel) ? WAN3_DURATIONS : seedanceModel === 'doubao-seedance-2-5-260628' ? SEEDANCE_DURATIONS_2_5 : SEEDANCE_DURATIONS).map((duration) => (
                              <button
                                key={duration}
                                type="button"
                                onClick={() => {
                                  setSeedanceDuration(duration);
                                  rememberManualSeedancePreference({ duration });
                                }}
                                className={cn(
                                  "rounded-xl border px-2 py-2 text-xs font-black transition-colors",
                                  seedanceDuration === duration
                                    ? "border-violet-300 bg-violet-50 text-violet-700"
                                    : "border-slate-200 bg-slate-50 text-slate-500 hover:border-violet-200 hover:bg-white"
                                )}
                              >
                                {duration} 秒
                              </button>
                            ))}
                          </div>
                        </div>}

                        {seedanceTaskMode === 'video-edit-painting' && (
                          <div className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-bold leading-5 text-violet-700">
                            视频编辑固定使用智能比例和原视频时长；清晰度可以在上方选择480P或720P。
                          </div>
                        )}

                        <div className="mt-4 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSeedanceGenerateAudio((value) => {
                              const nextValue = !value;
                              if (isWanVideoModel(seedanceModel) && paintingSeedanceSourceRef.current?.prompt.trim() === seedancePrompt.trim()) setPaintingWanGenerateAudio(nextValue);
                              rememberManualSeedancePreference({ generateAudio: nextValue });
                              return nextValue;
                            })}
                            disabled={isMiniMaxModel(seedanceModel)}
                            className={cn(
                              "rounded-xl border px-3 py-2 text-xs font-black transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                              !isMiniMaxModel(seedanceModel) && seedanceGenerateAudio
                                ? "border-violet-300 bg-violet-50 text-violet-700"
                                : "border-slate-200 bg-slate-50 text-slate-500 hover:border-violet-200 hover:bg-white"
                            )}
                          >
                            {isMiniMaxModel(seedanceModel) ? '不生成声音（已关闭）' : seedanceGenerateAudio ? '生成声音' : '不生成声音'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSeedanceWatermark((value) => {
                              const nextValue = !value;
                              rememberManualSeedancePreference({ watermark: nextValue });
                              return nextValue;
                            })}
                            className={cn(
                              "rounded-xl border px-3 py-2 text-xs font-black transition-colors",
                              seedanceWatermark
                                ? "border-violet-300 bg-violet-50 text-violet-700"
                                : "border-slate-200 bg-slate-50 text-slate-500 hover:border-violet-200 hover:bg-white"
                            )}
                          >
                            {seedanceWatermark ? '添加水印' : '无水印'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {seedanceTaskMode === 'generate' && (
                  <button
                    type="button"
                    onClick={syncLatestPromptToSeedance}
                    disabled={!latestAssistantText}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Send className="size-3.5" />
                    同步最新提示词
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCreateSeedanceVideo()}
                  disabled={
                    (!VIDEO_DIRECT_PAINTING_ENABLED && seedanceTaskMode === 'video-edit-painting')
                    || !seedancePrompt.trim()
                    || restoringVideoDraft
                    || isSeedanceLoading
                    || (isMiniMaxModel(seedanceModel) ? !minimaxApiConfigured : isWanVideoModel(seedanceModel) ? !(seedanceModel === 'apimart-wan3.0-video' ? apimartApiConfigured : dashscopeApiConfigured) : !seedanceApiConfigured)
                    || (seedanceTaskMode === 'video-edit-painting' && (
                      !videoEditTarget.trim()
                      || !videoEditSourceDuration
                      || !seedanceReferences.some((item) => item.kind === 'video')
                      || !seedanceReferences.some((item) => item.kind === 'image')
                    ))
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSeedanceLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  {seedanceTaskMode === 'video-edit-painting' ? '旧版换画已下线' : '开始生成视频'}
                </button>
                {seedanceTaskMode === 'generate' && <button
                  type="button"
                  onClick={() => {
                    setSeedancePrompt("");
                    setSeedanceReplaceHighlight(null);
                    if (seedancePromptRef.current) seedancePromptRef.current.scrollTop = 0;
                    setShowAtMenu(false);
                  }}
                  disabled={!seedancePrompt.trim() || isSeedanceLoading}
                  className={cn(
                    "ml-auto inline-flex items-center rounded-full px-3 py-2 text-xs font-bold transition-colors disabled:cursor-not-allowed",
                    seedancePrompt.trim()
                      ? "bg-red-500 text-white hover:bg-red-600"
                      : "border border-slate-100 bg-slate-50 text-slate-300 opacity-60"
                  )}
                >
                  清空提示词
                </button>}
              </div>

              {/* 生成任务预览区域 */}
              <div ref={seedanceTaskStatusRef} className="mt-3">
                {isSeedanceLoading ? (
                  <div className="flex min-h-[180px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white p-3 text-xs font-bold text-violet-600">
                    <Loader2 className="size-4 animate-spin" />
                    正在创建 {selectedVideoModelLabel} 任务
                  </div>
                ) : seedanceTask ? (
                  <div className="space-y-2">
                    {/* 等待中：极简高级深色流光卡片 */}
                    {!seedanceTask.videoUrl && !isSeedanceFailureStatus(seedanceTask.status) && (
                      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 px-5 py-8 text-center shadow-xl">
                        <BorderBeam
                          trigger="always"
                          active
                          colorFrom="#22d3ee"
                          colorTo="#6366f1"
                          borderWidth={2}
                          duration={3.2}
                        />

                        <div className="relative">
                          <div className="mx-auto mb-4 flex size-10 items-center justify-center rounded-xl bg-white/[0.06] text-cyan-300 ring-1 ring-white/10">
                            <Film className="size-4.5" />
                          </div>
                          <div className="text-sm font-black tracking-wider text-white">
                            {activeVideoModelLabel} 正在生成
                          </div>
                          <div className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-cyan-300/90">
                            已等待 {seedanceElapsedText}
                          </div>
                          <div className="mt-3 text-[11px] text-slate-400">
                            当前模型：{activeVideoModelLabel}，完成后将在此自动展示
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 成功：内联视频播放 */}
                    {seedanceTask.videoUrl && (
                      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                        <div className="flex items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2">
                            <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
                            <span className="text-xs font-black text-emerald-600">
                              {activeVideoModelLabel} · {getSeedanceStatusLabel(seedanceTask.status, true)}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400">
                            {seedanceTaskMode === 'video-edit-painting' ? `${seedanceResolution.toUpperCase()} · 原视频比例 · 原视频时长` : `${seedanceResolution.toUpperCase()} · ${seedanceRatio} · ${seedanceDuration}秒`}
                          </span>
                        </div>
                        <div className="relative mx-auto w-full overflow-hidden rounded-xl bg-slate-950">
                          <video
                            src={seedanceTask.videoUrl}
                            controls
                            autoPlay
                            loop
                            playsInline
                            className="mx-auto aspect-[9/16] w-full max-h-[480px] object-contain"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2 px-1 pt-1">
                          <a
                            href={seedanceTask.videoUrl}
                            download={`seedance-${seedanceTask.taskId || 'video'}.mp4`}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Download className="size-3.5" />
                            下载视频
                          </a>
                          <button
                            type="button"
                            onClick={() => void openSeedanceLibrarySave({
                              taskId: seedanceTask.taskId,
                              model: seedanceHistory.find((item) => item.taskId === seedanceTask.taskId)?.model || seedanceModel,
                              prompt: activeVideoHistoryItem?.prompt,
                              createdAt: seedanceTask.createdAt,
                              directionNumber: seedanceTask.directionNumber,
                              variationRound: seedanceTask.variationRound,
                              paintingImageHash: activeVideoHistoryItem?.paintingImageHash,
                              folderTarget: activeVideoHistoryItem?.folderTarget,
                              paintingName: activeVideoHistoryItem?.paintingName,
                              paintingSubject: activeVideoHistoryItem?.paintingSubject,
                              paintingUploadHistoryId: activeVideoHistoryItem?.paintingUploadHistoryId,
                            })}
                            disabled={!seedanceTask.taskId || !!currentSeedanceLibraryFolder || activeVideoHistoryItem?.autoSave === 'pending'}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 text-[11px] font-bold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:border-emerald-200 disabled:bg-emerald-50 disabled:text-emerald-700"
                          >
                            {currentSeedanceLibraryFolder ? <Check className="size-3.5" /> : <FolderOpen className="size-3.5" />}
                            {currentSeedanceLibraryFolder
                              ? `已保存至 ${currentSeedanceLibraryFolder}`
                              : autoSaveLabel(activeVideoHistoryItem?.autoSave)}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 失败 */}
                    {isSeedanceFailureStatus(seedanceTask.status) && !seedanceTask.videoUrl && (
                      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                        <div className="text-sm font-black text-red-600">
                          {activeVideoModelLabel} · {getSeedanceStatusLabel(seedanceTask.status, false)}
                        </div>
                        <div className="mt-1 text-xs text-red-400">
                          {seedanceTask.errorMessage || `${activeVideoModelLabel} 任务执行失败，请检查提示词或参考素材后重试`}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid min-h-[200px] place-items-center rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center">
                    <div>
                      <div className="text-xs font-bold text-slate-400">视频生成预览区</div>
                      <div className="mt-1 text-[11px] text-slate-400">创建任务后，生成视频将在此展示</div>
                    </div>
                  </div>
                )}

                {seedanceError && (
                  <div className="mt-3 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium leading-5 text-red-500">
                    {seedanceError}
                  </div>
                )}
              </div>

              {/* 生成历史 — 底部全宽区域 */}
              <div className="mt-6 rounded-2xl border border-slate-300 bg-slate-100 p-3 md:p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-slate-800">生成历史</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">保存最近 {SEEDANCE_HISTORY_MAX_AGE_DAYS} 天的 Seedance 任务</div>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-black text-slate-400 ring-1 ring-slate-200">
                    {seedanceHistory.length} 条
                  </span>
                </div>

                {seedanceHistory.length === 0 ? (
                  <div className="grid min-h-[84px] place-items-center rounded-xl border border-slate-300 bg-white text-center">
                    <div>
                      <div className="text-xs font-bold text-slate-500">暂无生成记录</div>
                      <div className="mt-1 text-[11px] text-slate-400">提交视频任务后会自动保存到这里</div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* 最近 30 天日期选择器 */}
                    {(() => {
                      const historyByDate = getSeedanceHistoryByDate(seedanceHistory);
                      const days = getLast30Days();
                      return (
                        <>
                          <div className="flex gap-1.5 overflow-x-auto rounded-xl border border-slate-300 bg-white p-2 scrollbar-thin">
                            {days.map((day) => {
                              const count = historyByDate.get(day.date)?.length || 0;
                              const selected = selectedHistoryDate === day.date;
                              return (
                                <button
                                  key={day.date}
                                  type="button"
                                  onClick={() => setSelectedHistoryDate(day.date)}
                                  className={cn(
                                    'flex shrink-0 flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition-all',
                                    selected
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                                  )}
                                  style={{ width: '52px' }}
                                >
                                  <span className="text-[9px] font-bold leading-none opacity-80">{day.dayName}</span>
                                  <span className="mt-0.5 text-sm font-black leading-none">{day.dayNumber}</span>
                                  <span
                                    className={cn(
                                      'mt-1 h-1.5 w-1.5 rounded-full',
                                      count > 0 ? 'bg-emerald-500' : 'bg-slate-200'
                                    )}
                                  />
                                </button>
                              );
                            })}
                          </div>

                          {/* 选中日期详情 */}
                          {selectedHistoryDate && (
                            <div className="rounded-xl border border-slate-300 bg-white p-3">
                              <div className="mb-2 flex items-center justify-between">
                                <div className="text-xs font-black text-slate-800">
                                  {formatHistoryDate(selectedHistoryDate)}
                                  <span className="ml-1.5 text-[10px] font-medium text-slate-400">
                                    {historyByDate.get(selectedHistoryDate)?.length || 0} 条记录
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-2">
                                {(historyByDate.get(selectedHistoryDate) || []).length === 0 ? (
                                  <div className="py-4 text-center text-xs text-slate-400">这一天还没有生成记录</div>
                                ) : (
                                  (historyByDate.get(selectedHistoryDate) || []).map((item) => {
                                    const expired = !!item.videoUrl && isSeedanceVideoExpired(item.savedAt);
                                    const isRunning = !item.videoUrl && !isSeedanceTerminalStatus(item.status);
                                    const liveElapsedSeconds = isRunning && item.createdAt
                                      ? Math.max(0, Math.floor(seedanceClock / 1000) - item.createdAt)
                                      : 0;
                                    return (
                                      <div key={item.taskId} id={`creative-video-task-${item.taskId}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="min-w-0 flex-1">
                                            <div className="line-clamp-2 text-xs font-black text-slate-700">
                                              {item.prompt.replace(/\s+/g, ' ').trim() || 'Seedance 视频任务'}
                                            </div>
                                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium text-slate-400">
                                              <span className={item.model === 'doubao-seedance-2-5-260628' ? 'font-black text-violet-600' : 'font-black text-slate-500'}>
                                                {getSeedanceHistoryModeLabel(item)}
                                              </span>
                                              <span>{formatSessionTime(item.savedAt)}</span>
                                              <span>{item.resolution ? item.resolution.toUpperCase() : '默认分辨率'}</span>
                                              <span>{getSeedanceHistoryRatioLabel(item)}</span>
                                              <span>{getSeedanceHistoryDurationLabel(item)}</span>
                                              <span>{getSeedanceStatusLabel(item.status, !!item.videoUrl)}</span>
                                              {item.elapsedSeconds !== undefined && item.elapsedSeconds > 0 && (
                                                <span className="text-emerald-600">
                                                  生成耗时 {formatElapsedDuration(item.elapsedSeconds)}
                                                </span>
                                              )}
                                              {isRunning && liveElapsedSeconds > 0 && (
                                                <span className="text-cyan-600">
                                                  已等待 {formatSeedanceWait(liveElapsedSeconds)}
                                                </span>
                                              )}
                                              {expired && <span className="text-amber-600">视频链接已过期</span>}
                                              {item.isGood && (
                                                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-black text-amber-700 ring-1 ring-amber-200">
                                                  好
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-0.5">
                                            <button
                                              type="button"
                                              onClick={() => toggleSeedanceHistoryGood(item.taskId)}
                                              className={cn(
                                                "flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-[11px] font-black transition-colors",
                                                item.isGood
                                                  ? "bg-amber-400 text-white shadow-sm shadow-amber-200 hover:bg-amber-500"
                                                  : "border border-slate-200 bg-white text-slate-400 hover:border-amber-200 hover:bg-amber-50 hover:text-amber-600"
                                              )}
                                              aria-label={item.isGood ? "取消好标记" : "标记为好"}
                                              title={item.isGood ? "取消好标记" : "标记为好"}
                                            >
                                              好
                                            </button>
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                try {
                                                  await navigator.clipboard.writeText(item.prompt);
                                                  setCopiedMessageId(item.taskId);
                                                  setTimeout(() => setCopiedMessageId((current) => (current === item.taskId ? null : current)), 2000);
                                                } catch {}
                                              }}
                                              className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                                              aria-label="复制提示词"
                                              title="复制提示词"
                                            >
                                              {copiedMessageId === item.taskId ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => removeSeedanceHistoryItem(item.taskId)}
                                              className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"
                                              aria-label="删除生成记录"
                                            >
                                              <Trash2 className="size-3.5" />
                                            </button>
                                          </div>
                                        </div>

                                        <div className="mt-3 flex flex-wrap gap-2">
                                          <button
                                            type="button"
                                            onClick={() => handleViewSeedanceHistoryItem(item)}
                                            disabled={expired}
                                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                                          >
                                            {item.videoUrl ? (
                                              <>
                                                <Sparkles className="size-3.5" />
                                                查看视频
                                              </>
                                            ) : (
                                              '查看'
                                            )}
                                          </button>
                                          {item.videoUrl && !expired && (
                                            <>
                                              <button
                                                type="button"
                                                onClick={() => void openSeedanceLibrarySave({
                                                  taskId: item.taskId,
                                                  model: item.model,
                                                  prompt: item.prompt,
                                                  createdAt: item.createdAt,
                                                  directionNumber: item.directionNumber,
                                                  variationRound: item.variationRound,
                                                  paintingImageHash: item.paintingImageHash,
                                                  folderTarget: item.folderTarget,
                                                  paintingName: item.paintingName,
                                                  paintingSubject: item.paintingSubject,
                                                  paintingUploadHistoryId: item.paintingUploadHistoryId,
                                                })}
                                                disabled={!!item.libraryFolder || item.autoSave === 'pending'}
                                                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-4 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:border-emerald-200 disabled:bg-emerald-50 disabled:text-emerald-700"
                                              >
                                                {item.libraryFolder ? <Check className="size-3.5" /> : <FolderOpen className="size-3.5" />}
                                                {item.libraryFolder ? `已保存至 ${item.libraryFolder}` : autoSaveLabel(item.autoSave)}
                                              </button>
                                              <a
                                                href={item.videoUrl}
                                                download={`seedance-${item.taskId}.mp4`}
                                                className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
                                              >
                                                <Download className="size-3.5" />
                                                下载
                                              </a>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
              </div>
              {videoLibrarySaveNotice && (
                <div role="status" className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-medium leading-5 text-emerald-700">
                  {videoLibrarySaveNotice}
                </div>
              )}
            </div>
          </section>


          <SiteFooter className="mt-3 pb-1" />
        </div>
      </div>

      <AnimatePresence>
        {seedanceVideoModal && seedanceModalItem?.videoUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm"
            onClick={() => setSeedanceVideoModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 20 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="relative mx-4 w-full max-w-5xl rounded-3xl border border-white/10 bg-slate-950 p-2 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="absolute -top-12 left-0 right-0 flex items-center justify-between px-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-white">
                    {seedanceModalItem.prompt.replace(/\s+/g, ' ').slice(0, 60) || 'Seedance 视频'}
                  </div>
                  <div className="mt-0.5 flex gap-3 text-xs text-slate-400">
                    <span className={seedanceModalItem.model === 'doubao-seedance-2-5-260628' ? 'font-black text-violet-300' : 'font-black text-slate-300'}>
                      {getSeedanceHistoryModeLabel(seedanceModalItem)}
                    </span>
                    <span>{getSeedanceHistoryRatioLabel(seedanceModalItem)}</span>
                    <span>{getSeedanceHistoryDurationLabel(seedanceModalItem)}</span>
                    <span>{getSeedanceStatusLabel(seedanceModalItem.status, true)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSeedanceVideoModal(false)}
                  className="ml-4 flex size-9 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="关闭弹窗"
                >
                  <X className="size-5" />
                </button>
              </div>
              <div className="overflow-hidden rounded-2xl bg-black">
                <video
                  src={seedanceModalItem.videoUrl}
                  className="max-h-[78vh] w-full object-contain"
                  controls
                  playsInline
                  autoPlay
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {seedanceLibrarySaveTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
            onClick={() => {
              if (!isSavingToVideoLibrary) setSeedanceLibrarySaveTarget(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="w-full max-w-lg rounded-3xl border border-white/60 bg-white p-5 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-black text-slate-900">保存到视频素材库</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {seedanceLibrarySaveTarget.personReplacementId
                      ? '替换完成后的成片会无损复制到素材库，保留本次声音设置；不压缩、不转码，下载仍为 MP4。'
                      : '原视频会立即复制到我们自己的素材库，不再依赖 Seedance 临时链接；不压缩、不转码，下载仍为 MP4。'}
                  </p>
                  <p className="mt-1 text-[11px] font-medium leading-5 text-amber-600">
                    {seedanceLibrarySaveTarget.personReplacementId ? '保存成功后可在视频素材库长期预览和下载。' : '请在 Seedance 链接失效前完成保存；保存成功后可长期预览和下载。'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSavingToVideoLibrary}
                  onClick={() => setSeedanceLibrarySaveTarget(null)}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed"
                  aria-label="关闭"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="mt-4 rounded-2xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">默认文件名</div>
                <div className="mt-1 text-sm font-bold text-slate-800">
                  {formatSeedanceLibraryFileName(seedanceLibrarySaveTarget.createdAt)}
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-2 text-xs font-black text-slate-700">保存文件夹</div>
                {isVideoLibraryFolderLoading ? (
                  <div className="flex min-h-28 items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs font-bold text-slate-400">
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    正在自动识别文件夹…
                  </div>
                ) : videoLibrarySaveError && !videoLibraryFolders.length ? (
                  <button type="button" className="text-sm font-semibold text-indigo-700" onClick={() => void openSeedanceLibrarySave(seedanceLibrarySaveTarget)}>重新读取文件夹</button>
                ) : videoLibraryFolders.length > 0 ? (
                  <div>
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-black text-indigo-800">
                          <FolderOpen className="size-4 shrink-0" />
                          <span className="truncate">{selectedVideoLibraryFolder || '请选择保存文件夹'}</span>
                        </div>
                        <div className="mt-1 text-[10px] leading-4 text-indigo-600">
                          {!selectedVideoLibraryFolder ? '请确认画芯和形态，手动选择文件夹' : getVideoLibraryFolderChoiceLabel(videoLibraryFolderChoiceSource)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowVideoLibraryFolderChoices((value) => !value)}
                        disabled={isSavingToVideoLibrary}
                        className="shrink-0 rounded-full border border-indigo-200 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed"
                      >
                        {showVideoLibraryFolderChoices ? '收起' : '更换'}
                      </button>
                    </div>
                    {showVideoLibraryFolderChoices && (
                      <div className="mt-3 grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                        {videoLibraryFolders.map(({ folder, recommended }) => (
                          <button
                            key={folder}
                            type="button"
                            onClick={() => {
                              setSelectedVideoLibraryFolder(folder);
                              setVideoLibraryFolderChoiceSource('manual');
                              setShowVideoLibraryFolderChoices(false);
                            }}
                            disabled={isSavingToVideoLibrary}
                            className={cn(
                              "flex min-h-16 items-center gap-2 rounded-2xl border px-3 py-2 text-left text-xs font-bold transition-colors disabled:cursor-not-allowed",
                              selectedVideoLibraryFolder === folder
                                ? "border-indigo-400 bg-indigo-50 text-indigo-700 ring-2 ring-indigo-100"
                                : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50"
                            )}
                          >
                            <FolderChoiceName folder={folder} recommended={recommended} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-700">
                    素材库还没有文件夹，请先到视频素材库创建一个文件夹。
                  </div>
                )}
              </div>

              {videoLibrarySaveError && (
                <div className="mt-3 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium leading-5 text-red-600">
                  {videoLibrarySaveError}
                </div>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingToVideoLibrary}
                  onClick={() => setSeedanceLibrarySaveTarget(null)}
                  className="h-10 rounded-full border border-slate-200 bg-white px-5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isSavingToVideoLibrary || isVideoLibraryFolderLoading || !selectedVideoLibraryFolder}
                  onClick={() => void handleSaveSeedanceToLibrary()}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-indigo-600 px-5 text-xs font-bold text-white shadow-sm shadow-indigo-200 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                >
                  {isSavingToVideoLibrary ? <Loader2 className="size-4 animate-spin" /> : <FolderOpen className="size-4" />}
                  {isSavingToVideoLibrary ? '正在保存原视频…' : '确认保存'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 挂画全自动批量生成确认弹窗 */}
      {paintingBatchConfirmOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!paintingBatchCreating) setPaintingBatchConfirmOpen(false);
          }}
        >
          <div
            className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-white/60 bg-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-black text-slate-900">全自动批量生成</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  服务端在后台持续生成并自动存入视频素材库；刷新或关闭页面不会中断，稍后回来仍可查看进度。
                </p>
              </div>
              <button
                type="button"
                disabled={paintingBatchCreating || paintingBatchConfirming}
                onClick={() => setPaintingBatchConfirmOpen(false)}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed"
                aria-label="关闭"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-3">
              {paintingImage && (
                <img
                  src={paintingImage.previewUrl}
                  alt={paintingImage.fileName}
                  className="size-20 shrink-0 rounded-xl bg-slate-100 object-cover"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-slate-800">{getPaintingProductLabel(paintingProfile)} · {paintingProfile?.name || '未命名装饰画'}</div>
                <div className="mt-0.5 truncate text-xs text-slate-500">{paintingProfile?.style || '未知风格'}</div>
                <div className="mt-0.5 truncate text-[10px] text-slate-400">
                  {paintingProfile?.subject || '未描述主体'}
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
              参考图：正面主图 <b>1张（必传）</b>
              {' '}· 上方木条 <b>{paintingUpperWoodImage ? '已附加' : '未上传'}</b>
              {' '}· 下方木条 <b>{paintingLowerWoodImage ? '已附加' : '未上传'}</b>
              <span className="block text-amber-600">木条图仅供实木压条特写方向使用，未上传也不会阻止批量生成。</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-black text-slate-700">生成模型</span>
                <select
                  value={paintingBatchModel}
                  onChange={(event) => {
                    const nextModel = event.target.value;
                    // 全自动批量使用固定的推荐组合；用户仍可在下一项手动切换另一个分辨率。
                    const nextResolution = getPaintingBatchDefaultResolution(nextModel);
                    setPaintingBatchModel(nextModel);
                    setPaintingBatchResolution(nextResolution);
                    paintingBatchPreferenceRef.current[paintingProductType] = {
                      model: nextModel,
                      resolution: nextResolution,
                    };
                    batchCreationRequestIdRef.current = null;
                  }}
                  disabled={paintingBatchCreating || paintingBatchConfirming}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-rose-300 disabled:cursor-not-allowed disabled:bg-slate-50"
                >
                  {SEEDANCE_BATCH_MODEL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-black text-slate-700">分辨率</span>
                <select
                  value={paintingBatchResolution}
                  onChange={(event) => {
                    const nextResolution = event.target.value;
                    setPaintingBatchResolution(nextResolution);
                    paintingBatchPreferenceRef.current[paintingProductType] = {
                      model: paintingBatchModel,
                      resolution: nextResolution,
                    };
                    batchCreationRequestIdRef.current = null;
                  }}
                  disabled={paintingBatchCreating || paintingBatchConfirming}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-rose-300 disabled:cursor-not-allowed disabled:bg-slate-50"
                >
                  {getPaintingBatchResolutionOptions(paintingBatchModel).map((resolution) => (
                    <option key={resolution} value={resolution}>{resolution.toUpperCase()}</option>
                  ))}
                </select>
              </label>
            </div>

            {isWanVideoModel(paintingBatchModel) && <button type="button" disabled={paintingBatchCreating || paintingBatchConfirming} onClick={() => { setPaintingWanGenerateAudio(value => !value); batchCreationRequestIdRef.current = null; }} className="mt-3 w-full rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-3 text-sm font-bold text-indigo-700">千问3声音：{paintingWanGenerateAudio ? '开启' : '关闭'}（点击切换，默认关闭）</button>}

            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-black text-slate-700">从第几组开始</span>
                <select
                  value={paintingBatchStartOrder}
                  onChange={(event) => {
                    const nextOrder = event.target.value as PaintingBatchStartOrder;
                    setPaintingBatchStartOrder(nextOrder);
                    if (nextOrder === 'random') setPaintingBatchRandomOrder(createRandomPaintingDirectionOrder(isOrnament ? 44 : 40));
                    batchCreationRequestIdRef.current = null;
                  }}
                  disabled={paintingBatchCreating || paintingBatchConfirming}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-rose-300 disabled:cursor-not-allowed disabled:bg-slate-50"
                >
                  {PAINTING_BATCH_START_OPTIONS.filter(option => isOrnament || option.value !== 'group5').map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-black text-slate-700">生成数量</span>
                <input
                  type="number"
                  min={1}
                  max={isOrnament ? 44 : 40}
                  step={1}
                  value={paintingBatchRequestedCount}
                  onChange={(event) => {
                    setPaintingBatchRequestedCount(event.target.value);
                    batchCreationRequestIdRef.current = null;
                  }}
                  placeholder={`留空默认${isOrnament ? 44 : 40}`}
                  disabled={paintingBatchCreating || paintingBatchConfirming}
                  className={cn(
                    'h-11 w-full rounded-xl border bg-white px-3 text-xs font-bold text-slate-700 outline-none disabled:cursor-not-allowed disabled:bg-slate-50',
                    parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) === null ? 'border-red-300 focus:border-red-400' : 'border-slate-200 focus:border-rose-300'
                  )}
                />
                {parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) === null && (
                  <span className="mt-1 block text-[10px] font-bold text-red-500">请输入1–{isOrnament ? 44 : 40}的整数</span>
                )}
              </label>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
              {[
                ['批量模型', getSeedanceModelLabel(paintingBatchModel as SeedanceModelId)],
                ['清晰度', paintingBatchResolution.toUpperCase()],
                ['生成顺序', PAINTING_BATCH_START_OPTIONS.find((option) => option.value === paintingBatchStartOrder)?.label || '从第1组开始'],
                ['计划数量', `${parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) ?? '输入有误'} 条`],
                ['创意轮次', `第 ${paintingVariationRound + 1} 轮`],
                ['计费单价', `${getSeedanceRatePerSecond(paintingBatchModel, paintingBatchResolution) ?? '暂无法估算'}元/秒`],
                ['画面比例', paintingPlan.ratio || seedanceRatio],
                ['单条时长', `${paintingPlan.durationMin}-${paintingPlan.durationMax} 秒`],
                ['本轮风格', paintingPlan.stylePreset === 'new-year' ? `新年主题 · ${getPaintingStyleLabel(paintingPlan.newYearBaseStyle || 'modern-minimal')}` : getPaintingStyleLabel(paintingPlan.stylePreset)],
                ['生成声音', isMiniMaxModel(paintingBatchModel) ? '关闭（静音）' : (isWanVideoModel(paintingBatchModel) ? paintingWanGenerateAudio : seedanceGenerateAudio) ? '开启' : '关闭'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-400">{label}</div>
                  <div className="mt-0.5 truncate font-bold text-slate-700">{value}</div>
                </div>
              ))}
            </dl>

            <label className="mt-4 flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
              <input
                type="checkbox"
                checked={paintingBatchOnlyUnused}
                onChange={(event) => setPaintingBatchOnlyUnused(event.target.checked)}
                className="size-4 accent-rose-600"
              />
              <span className="text-xs font-bold text-slate-700">仅生成未使用方向</span>
              <span className="text-[10px] text-slate-400">（默认，跳过当前轮次已生成过的方向）</span>
            </label>
            <p className="mt-1.5 text-[10px] leading-4 text-slate-500">重新上传并分析同一张图，会开启新的{isOrnament ? 44 : 40}方向创作；点批量历史中的“续做”，才沿用原任务的剩余方向。</p>

            <div className="mt-4">
              <div className="mb-2 text-xs font-black text-slate-700">保存到文件夹</div>
              {paintingBatchFolderList.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-black text-rose-800">
                        <FolderOpen className="size-4 shrink-0" />
                        <span className="truncate">{paintingBatchFolder || '请选择保存文件夹'}</span>
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-rose-600">
                        {!paintingBatchFolder ? '请确认画芯和形态，手动选择文件夹' : getVideoLibraryFolderChoiceLabel(paintingBatchFolderChoiceSource)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPaintingBatchFolderChoices((value) => !value)}
                      disabled={paintingBatchCreating || paintingBatchConfirming}
                      className="shrink-0 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed"
                    >
                      {showPaintingBatchFolderChoices ? '收起' : '更换'}
                    </button>
                  </div>
                  {showPaintingBatchFolderChoices && (
                    <div className="mt-3 grid max-h-40 grid-cols-2 gap-2 overflow-y-auto pr-1">
                      {paintingBatchFolderList.map(({ folder, recommended }) => (
                        <button
                          key={folder}
                          type="button"
                          onClick={() => {
                            setPaintingBatchFolder(folder);
                            setPaintingBatchFolderId(null);
                            setPaintingBatchFolderChoiceSource('manual');
                            setShowPaintingBatchFolderChoices(false);
                          }}
                          disabled={paintingBatchCreating || paintingBatchConfirming}
                          className={cn(
                            'flex min-h-14 items-center gap-2 rounded-2xl border px-3 py-2 text-left text-xs font-bold transition-colors disabled:cursor-not-allowed',
                            paintingBatchFolder === folder
                              ? 'border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-100'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50/50'
                          )}
                        >
                          <FolderChoiceName folder={folder} recommended={recommended} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-700">
                  请先到素材库创建文件夹。
                </div>
              )}
            </div>

            <div className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700">
              {(() => {
                const effectiveIdeas = selectPaintingBatchIdeas(paintingBatchIdeas);
                const effectiveCount = effectiveIdeas.length;
                let totalMinSeconds = 0;
                let totalMaxSeconds = 0;
                for (const idea of effectiveIdeas) {
                  const min = Number(idea.durationMin) || Number(paintingPlan.durationMin) || 0;
                  const max = Number(idea.durationMax) || Number(paintingPlan.durationMax) || 0;
                  totalMinSeconds += min > 0 ? min : 0;
                  totalMaxSeconds += max > 0 ? max : 0;
                }
                const ratePerSecond = getSeedanceRatePerSecond(paintingBatchModel, paintingBatchResolution);
                const costMin = ratePerSecond == null ? null : Number((totalMinSeconds * ratePerSecond).toFixed(2));
                const costMax = ratePerSecond == null ? null : Number((totalMaxSeconds * ratePerSecond).toFixed(2));
                const sameRange = totalMinSeconds === totalMaxSeconds;
                return (
                  <>
                    将生成 <b>{effectiveCount}</b> 条视频
                    {ratePerSecond == null ? (
                      <> · <b>暂无法估算费用</b></>
                    ) : (
                      <>
                        {' '}· 预计总时长 {sameRange ? <b>{totalMaxSeconds} 秒</b> : <b>{totalMinSeconds}～{totalMaxSeconds} 秒</b>}
                        {' '}· {getSeedanceModelLabel(paintingBatchModel as SeedanceModelId)} <b>¥{ratePerSecond.toFixed(2)}/秒</b>{paintingBatchModel === 'apimart-wan3.0-video' && '（按充值折算七折估算）'}
                        {' '}· 预计费用 {sameRange ? <b>¥{costMax.toFixed(2)}</b> : <b>¥{costMin.toFixed(2)}～¥{costMax.toFixed(2)}</b>}
                      </>
                    )}
                    {' '}· 方向 29 固定为 4～6 秒一镜到底。
                    {paintingBatchRequestedCount.trim() && effectiveCount < (parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) || 0) && (
                      <span className="mt-1 block font-bold text-amber-600">可用方向不足，将按当前顺序生成剩余的 {effectiveCount} 条。</span>
                    )}
                    {effectiveCount === 0 && parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) !== null && <span className="mt-1 block font-bold text-red-600">当前轮次方向已全部使用，无法生成。</span>}
                    <span className="mt-1 block text-rose-500">{SEEDANCE_PRICING_NOTE}</span>
                  </>
                );
              })()}
            </div>

            {paintingBatchConfirming && (
              <div className="mt-4 flex items-center gap-2 rounded-2xl bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600">
                <Loader2 className="size-4 animate-spin text-rose-500" />
                {paintingBatchPrepareStage || '正在确认批次是否已经创建'}
              </div>
            )}
            {paintingBatchUnconfirmed && (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-700">
                暂时无法确认批次是否创建成功。请先查看批量生成历史，系统不会自动创建第二个批次。
              </div>
            )}
            {paintingBatchSubmitError && !paintingBatchUnconfirmed && (
              <div role="alert" className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold leading-5 text-red-700">
                {paintingBatchSubmitError}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              {paintingBatchUnconfirmed ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPaintingBatchConfirmOpen(false);
                      void loadPaintingBatchRuns();
                      window.setTimeout(() => {
                        paintingBatchModuleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 80);
                    }}
                    className="h-10 rounded-full border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    查看批量历史
                  </button>
                  <button
                    type="button"
                    disabled={!paintingBatchFolder || paintingBatchCreating || paintingBatchConfirming || parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) === null}
                    onClick={() => void handlePaintingConfirmBatch()}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-amber-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    重新确认
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={paintingBatchCreating || paintingBatchConfirming}
                    onClick={() => setPaintingBatchConfirmOpen(false)}
                    className="h-10 rounded-full border border-slate-200 bg-white px-5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed"
                  >
                    取消
                  </button>
                  {paintingBatchOnlyUnused && selectPaintingBatchIdeas(paintingBatchIdeas).length === 0 ? (
                    <button
                      type="button"
                      disabled={paintingBatchPreparing || paintingBatchCreating || paintingBatchConfirming}
                      onClick={() => void handlePaintingStartNextBatchRound()}
                      className="inline-flex h-10 items-center gap-2 rounded-full bg-amber-600 px-5 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {paintingBatchPreparing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                      开始第 {paintingVariationRound + 2} 轮
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!paintingBatchFolder || paintingBatchCreating || paintingBatchConfirming || parsePaintingBatchRequestedCount(paintingBatchRequestedCount, isOrnament ? 44 : 40) === null || selectPaintingBatchIdeas(paintingBatchIdeas).length === 0}
                      onClick={() => void handlePaintingConfirmBatch()}
                      className="inline-flex h-10 items-center gap-2 rounded-full bg-rose-600 px-5 text-xs font-bold text-white shadow-sm shadow-rose-200 hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                    >
                      {paintingBatchCreating || paintingBatchConfirming ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
                      {paintingBatchCreating ? '正在创建任务…' : paintingBatchConfirming ? '正在确认批次…' : '确认生成'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 上传历史记录弹窗 */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <History className="size-4 text-slate-400" />
                <h3 className="text-sm font-black text-slate-800">
                  {historyModalKind === 'video' || historyModalKind === 'video-edit-video'
                    ? '最近上传的视频'
                    : historyModalKind === 'ornament-side' ? '侧面结构参考 · 历史图片'
                    : historyModalKind === 'ornament-back' ? '背面参考 · 历史图片'
                    : historyModalKind === 'image-creative'
                      ? '最近上传的图片'
                      : '最近上传的图片'}
                </h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                  {historyModalKind === 'video' || historyModalKind === 'video-edit-video'
                    ? videoHistory.length
                    : historyModalKind === 'ornament-side' ? ornamentImageHistory.side.length
                    : historyModalKind === 'ornament-back' ? ornamentImageHistory.back.length
                    : imageHistory.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {isUploadHistoryLoading ? (
                <div className="flex items-center justify-center gap-2 py-14 text-sm font-bold text-slate-400">
                  <Loader2 className="size-5 animate-spin text-indigo-500" />
                  正在读取历史记录
                </div>
              ) : (historyModalKind === 'video' || historyModalKind === 'video-edit-video') && (
                <>
                  {videoHistory.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-400">暂无视频记录</div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {videoHistory.map((item) => (
                        <div
                          key={item.id}
                          className={cn(
                            "group relative cursor-pointer rounded-xl border bg-white p-2 shadow-sm transition-all hover:border-indigo-200 hover:shadow-md",
                            historyPreviewItem?.kind === 'video'
                              && historyPreviewItem.source === (historyModalKind === 'video-edit-video' ? 'video-edit-video' : 'video')
                              && historyPreviewItem.id === item.id
                              ? 'border-indigo-300 ring-2 ring-indigo-100'
                              : 'border-slate-200'
                          )}
                          onClick={() => {
                            if (hoverPreviewTimerRef.current) {
                              clearTimeout(hoverPreviewTimerRef.current);
                              hoverPreviewTimerRef.current = null;
                            }
                            void openVideoHistoryPreview(item, historyModalKind === 'video-edit-video' ? 'video-edit-video' : 'video');
                          }}
                        >
                          <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-slate-950">
                            <HistoryVideoThumbnail
                              src={item.previewUrl}
                              name={item.name}
                            />
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/5" />
                            <div className="absolute bottom-1.5 left-1.5 rounded bg-black/45 px-1.5 py-0.5 text-[10px] font-bold text-white/80">
                              {formatVideoDuration(historyVideoDurations[item.id])}
                            </div>
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                              <div className="flex size-9 items-center justify-center rounded-full bg-white/85 text-slate-900 shadow-sm">
                                <Film className="size-4" />
                              </div>
                            </div>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-1">
                            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-600">{item.name}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteVideoHistory(item.id);
                              }}
                              className="shrink-0 rounded p-0.5 text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                          <div className="text-[10px] text-slate-400">{formatHistoryTime(item.timestamp)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!isUploadHistoryLoading && (historyModalKind === 'ornament-side' || historyModalKind === 'ornament-back') && (() => {
                const kind = historyModalKind === 'ornament-side' ? 'side' : 'back';
                const items = ornamentImageHistory[kind];
                return <>
                  <p className="mb-3 text-xs text-slate-500">这里只显示此前上传到{kind === 'side' ? '侧面结构' : '背面'}位置的图片。点击图片即可选用。</p>
                  {items.length === 0 ? <div className="py-12 text-center text-sm text-slate-400">暂无参考图记录，上传后会自动保存在这里。</div> : <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                    {items.map(item => <div key={item.id} className="relative rounded-xl border border-slate-200 bg-white p-2">
                      <button type="button" disabled={ornamentHistoryTarget === 'replacement' ? isLoading || replacementReferenceUploading : paintingDraftBusy} onClick={() => void selectOrnamentReferenceHistory(kind, item.id)} className="w-full text-left disabled:opacity-50">
                        <HistoryImageThumbnail src={item.previewUrl} name={item.name} />
                        <div className="mt-2 truncate text-[11px] font-semibold text-slate-600">{item.name}</div>
                        <div className="text-[10px] text-slate-400">{formatHistoryTime(item.timestamp)}</div>
                      </button>
                      <button type="button" aria-label={`删除历史参考图${item.name}`} onClick={() => void deleteUploadHistory(item.id).then(refreshUploadHistories).catch(error => setPaintingError(error instanceof Error ? error.message : '删除失败'))} className="absolute right-2 top-2 rounded-full bg-white p-1 text-slate-400 hover:text-red-500"><Trash2 className="size-3" /></button>
                    </div>)}
                  </div>}
                </>;
              })()}
              {!isUploadHistoryLoading && historyModalKind === 'image-creative' && (
                <>
                  {imageHistory.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-400">暂无图片记录</div>
                  ) : (
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                      {imageHistory.map((item) => (
                        <div
                          key={item.id}
                          className={cn(
                            "group relative cursor-pointer rounded-xl border bg-white p-2 shadow-sm transition-all hover:border-indigo-200 hover:shadow-md",
                            historyPreviewItem?.kind === 'image' && historyPreviewItem.source === 'image-creative' && historyPreviewItem.id === item.id
                              ? 'border-indigo-300 ring-2 ring-indigo-100'
                              : 'border-slate-200'
                          )}
                          onClick={() => {
                            if (hoverPreviewTimerRef.current) {
                              clearTimeout(hoverPreviewTimerRef.current);
                              hoverPreviewTimerRef.current = null;
                            }
                            void openImageHistoryPreview(item, 'image-creative');
                          }}
                        >
                          <div className="relative overflow-hidden rounded-lg bg-slate-950">
                            <HistoryImageThumbnail
                              src={item.previewUrl}
                              name={item.name}
                            />
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-1">
                            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-600">{item.name}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteImageHistory(item.id);
                              }}
                              className="shrink-0 rounded p-0.5 text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                          <div className="text-[10px] text-slate-400">{formatHistoryTime(item.timestamp)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!isUploadHistoryLoading && (historyModalKind === 'image-seedance' || historyModalKind === 'video-edit-image') && (
                <>
                  {imageHistory.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-400">暂无图片记录</div>
                  ) : (
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                      {imageHistory.map((item) => (
                        <div
                          key={`img_${item.id}`}
                          className={cn(
                            "group relative cursor-pointer rounded-xl border bg-white p-2 shadow-sm transition-all hover:border-violet-200 hover:shadow-md",
                            historyPreviewItem?.kind === 'image'
                              && historyPreviewItem.source === (historyModalKind === 'video-edit-image' ? 'video-edit-image' : 'image-seedance')
                              && historyPreviewItem.id === item.id
                              ? 'border-violet-300 ring-2 ring-violet-100'
                              : 'border-slate-200'
                          )}
                          onClick={() => {
                            if (hoverPreviewTimerRef.current) {
                              clearTimeout(hoverPreviewTimerRef.current);
                              hoverPreviewTimerRef.current = null;
                            }
                            void openImageHistoryPreview(item, historyModalKind === 'video-edit-image' ? 'video-edit-image' : 'image-seedance');
                          }}
                        >
                          <div className="relative overflow-hidden rounded-lg bg-slate-950">
                            <HistoryImageThumbnail
                              src={item.previewUrl}
                              name={item.name}
                            />
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-1">
                            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-600">{item.name}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteImageHistory(item.id);
                              }}
                              className="shrink-0 rounded p-0.5 text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                          <div className="text-[10px] text-slate-400">{formatHistoryTime(item.timestamp)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 搜索替换弹窗 */}
      {showSearchReplaceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => { setReplaceResult(null); setShowSearchReplaceModal(false); }}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Search className="size-4 text-slate-400" />
                <h3 className="text-sm font-black text-slate-800">搜索替换</h3>
              </div>
              <button
                type="button"
                onClick={() => { setReplaceResult(null); setShowSearchReplaceModal(false); }}
                className="flex size-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex flex-col gap-4 p-5">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">查找目标</label>
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="输入要查找的文本..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition-colors focus:border-violet-300 focus:ring-2 focus:ring-violet-100"
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">替换为</label>
                <input
                  type="text"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder="输入替换后的文本..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition-colors focus:border-violet-300 focus:ring-2 focus:ring-violet-100"
                />
              </div>
              {replaceResult && (
                <div className="rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-bold text-emerald-600">
                  {replaceResult}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-4">
              <button
                type="button"
                onClick={() => { setReplaceResult(null); setShowSearchReplaceModal(false); }}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSearchReplace}
                disabled={!searchText || !!replaceResult}
                className="flex-1 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                替换
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 左侧与人物替换共用历史素材预览：先查看，再明确选用。 */}
      {historyPreviewItem && <UploadHistoryPreview
        item={historyPreviewItem}
        duration={historyVideoDurations[historyPreviewItem.id]}
        onClose={() => setHistoryPreviewItem(null)}
        onSelect={() => void selectHistoryPreviewItem(historyPreviewItem)}
        onDuration={seconds => rememberHistoryVideoDuration(historyPreviewItem.id, seconds)}
        onMouseEnter={() => {
          if (hoverPreviewTimerRef.current) {
            clearTimeout(hoverPreviewTimerRef.current);
            hoverPreviewTimerRef.current = null;
          }
        }}
      />}

      {materialConfirm && (
        <dialog
          ref={materialDialog}
          aria-labelledby="material-check-title"
          aria-describedby="material-check-description"
          onCancel={() => setMaterialConfirm(null)}
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-white bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55 backdrop:backdrop-blur-sm"
        >
          <div className="relative bg-gradient-to-b from-amber-50 to-white px-6 pt-6">
            <button type="button" aria-label="关闭提醒" onClick={() => setMaterialConfirm(null)}
              className="absolute right-4 top-4 grid size-8 place-items-center rounded-full text-slate-500 hover:bg-white hover:text-slate-900">
              <X className="size-5" />
            </button>
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-700 ring-1 ring-amber-200">
                <AlertTriangle className="size-6" />
              </span>
              <div className="pr-6">
                <h3 id="material-check-title" className="text-xl font-bold">未添加参考图片或视频</h3>
                <p className="mt-1 text-xs font-medium text-slate-500">{materialConfirm.detail}</p>
              </div>
            </div>
            <p id="material-check-description" className="text-sm leading-6 text-slate-600">
              {materialConfirm.audioOnly ? '当前只添加了音频，画面将根据提示词生成。' : '本次将仅根据文字提示词生成视频。'}
              如果需要保留产品原貌，请先添加参考素材。
            </p>
          </div>
          <div className="flex flex-wrap gap-3 p-6">
            <button type="button" onClick={materialConfirm.proceed}
              className="h-11 flex-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              继续生成
            </button>
            <button type="button" data-add-material onClick={() => {
              setMaterialConfirm(null);
              seedanceFileInputRef.current?.click();
            }} className="inline-flex h-11 flex-auto items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">
              <ImagePlus className="size-4" />返回添加素材
            </button>
          </div>
        </dialog>
      )}

      <Resolution720pConfirmModal
        open={!!resolution720pConfirm}
        sceneLabel={resolution720pConfirm?.sceneLabel || '创意视频生成'}
        detail={resolution720pConfirm?.detail}
        onConfirm={() => resolution720pConfirm?.onConfirm()}
        onSwitchTo480p={resolution720pConfirm?.onSwitchTo480p}
        onCancel={() => setResolution720pConfirm(null)}
      />

    </div>
  );
}
