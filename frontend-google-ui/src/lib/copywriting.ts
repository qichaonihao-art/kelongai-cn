import type { LearningReceipt } from '../components/LearningReferenceReceipt';
export type CopyProductType = 'hanging' | 'sticker' | 'ornament';

export interface CopyProfile {
  productType?: CopyProductType;
  name?: string;
  visualDescription?: string;
  colors?: string[];
  style?: string;
  textCalligraphySeals?: string;
  material?: string;
  structure?: string;
  suitableScenes?: string[];
  targetAudiences?: string[];
  meanings?: string[];
  sellingPoints?: string[];
  uncertainClaims?: string[];
  [key: string]: unknown;
}

export interface CopyOrigin {
  taskId?: string;
  candidateId?: string;
  parentCandidateId?: string;
  referenceUseId?: string;
}

export interface CopyOriginalItem extends CopyOrigin {
  learningUsage?: LearningReceipt;
  id: string;
  mode: 'stable' | 'explore';
  direction: string;
  targetLength: number;
  title: string;
  hook: string;
  content: string;
  closing: string;
  fullText: string;
}

export interface CopyRewriteAnalysis {
  hookMechanism?: string;
  targetAudience?: string;
  coreSellingPoint?: string;
  emotionProgression?: string;
  narrativeStructure?: string;
  conversionMethod?: string;
  keepableCore?: string;
  claimsToDrop?: string;
  [key: string]: unknown;
}

export interface CopyRewriteVersion extends CopyOrigin {
  learningUsage?: LearningReceipt;
  version: string;
  content: string;
}

export interface CopyLibraryItem extends CopyOrigin {
  id: string;
  type: 'original' | 'rewrite';
  profile: CopyProfile;
  imageThumb?: string;
  extraInfo?: string;
  forbidden?: string;
  originalText?: string;
  mode?: 'stable' | 'explore';
  version?: string;
  direction?: string;
  fullText: string;
  wordCount: number;
  isLiked: boolean;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnalyzeCopyPaintingFields {
  productType?: CopyProductType;
  name?: string;
  extraInfo?: string;
  sellingPoints?: string;
  forbidden?: string;
}

export interface LearningContextPreview {
  examplesCount: number;
  starredCount: number;
  teamWritingCount: number;
  avoidCount: number;
  crossCategoryCount: number;
  totalReady: number;
  matchedProducts: string[];
}

export const COPY_PRODUCT_TYPE_META: Record<
  CopyProductType,
  {
    label: string;
    shortLabel: string;
    materialSummary: string;
    structureLabel: string;
    sceneLabel: string;
    namePlaceholder: string;
    scenePlaceholder: string;
  }
> = {
  hanging: {
    label: '挂画 / 卷轴',
    shortLabel: '挂画',
    materialSummary: '上下实木木条 · 无纺布画心',
    structureLabel: '边框、木条、挂轴与挂绳',
    sceneLabel: '适合悬挂空间（每行一个）',
    namePlaceholder: '例如：曾国藩家书实木挂画',
    scenePlaceholder: '客厅\n书房\n茶室\n玄关',
  },
  sticker: {
    label: 'PVC 背胶贴画',
    shortLabel: '贴画',
    materialSummary: '柔性 PVC 背胶薄片 · 二维平面印刷',
    structureLabel: '画面布局与印刷边线（无实体框/挂绳）',
    sceneLabel: '适合贴墙空间（每行一个）',
    namePlaceholder: '例如：千里江山自粘墙贴画',
    scenePlaceholder: '客厅背景墙\n书房墙面\n茶室\n玄关',
  },
  ornament: {
    label: '桌面摆件 / 摆台',
    shortLabel: '摆件',
    materialSummary: '固定一体平稳摆放 · 无需打孔贴墙',
    structureLabel: '底座、支承形态与摆放比例',
    sceneLabel: '适合摆放桌面（每行一个）',
    namePlaceholder: '例如：曾国藩语录桌面摆台',
    scenePlaceholder: '书桌\n办公桌\n茶台\n玄关柜',
  },
};

async function parseJsonSafely(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function buildErrorMessage(json: any, fallback: string) {
  return typeof json?.error === 'string' && json.error ? json.error : fallback;
}

export async function analyzeCopyPainting(
  file: File,
  fields: AnalyzeCopyPaintingFields = {}
): Promise<CopyProfile> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  if (fields.productType) formData.append('productType', fields.productType);
  if (fields.name) formData.append('name', fields.name);
  if (fields.extraInfo) formData.append('extraInfo', fields.extraInfo);
  if (fields.sellingPoints) formData.append('sellingPoints', fields.sellingPoints);
  if (fields.forbidden) formData.append('forbidden', fields.forbidden);

  const response = await fetch('/api/copy/analyze', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, `产品图片分析失败（HTTP ${response.status}）`));
  }

  return json?.profile && typeof json.profile === 'object' ? (json.profile as CopyProfile) : {};
}

export class WritingTaskEnded extends Error {}
const COPY_TASK_POLL_INTERVAL_MS = 2000;
const COPY_TASK_POLL_TIMEOUT_MS = 15 * 60 * 1000;

export async function generateOriginalCopies(
  profile: CopyProfile,
  opts: { onAccepted?: (id:string)=>void;
    productType?: CopyProductType;
    extraInfo?: string;
    forbidden?: string;
    count?: 5 | 10;
    targetLength?: number | null;
    onProgress?: (completed: number, total: number) => void;
  } = {}
): Promise<CopyOriginalItem[]> {
  const productType = opts.productType || profile.productType || 'hanging';
  const response = await fetch('/api/copy/generate', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile: { ...profile, productType },
      productType,
      extraInfo: opts.extraInfo || '',
      forbidden: opts.forbidden || '',
      count: opts.count || 10,
      ...(opts.targetLength ? { targetLength: opts.targetLength } : {}),
    }),
  });

  const json = await parseJsonSafely(response);
  if (!response.ok || !json?.taskId) {
    throw new Error(buildErrorMessage(json, `原创文案生成失败（HTTP ${response.status}）`));
  }

  const taskId = String(json.taskId);
  opts.onAccepted?.(taskId);
  return pollOriginalTask(taskId, opts);
}

export async function pollOriginalTask(taskId: string, opts: {
  count?: number; onProgress?: (completed:number,total:number)=>void;
} = {}) {
  const startedAt = Date.now();
  let lastProgressReported = false;

  while (Date.now() - startedAt < COPY_TASK_POLL_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, COPY_TASK_POLL_INTERVAL_MS));

    const poll = await fetch(`/api/copy/tasks/${encodeURIComponent(taskId)}`, {
      credentials: 'include',
    });
    const pollJson = await parseJsonSafely(poll);
    if (!poll.ok) {
      if (poll.status === 404) {
        throw new WritingTaskEnded(buildErrorMessage(pollJson, '生成任务不存在或已过期，请重新生成。'));
      }
      throw new Error(buildErrorMessage(pollJson, `查询生成进度失败（HTTP ${poll.status}）`));
    }

    const completed = Number(pollJson?.progress?.completed ?? 0);
    const total = Number(pollJson?.progress?.total ?? (opts.count || 10));
    if (opts.onProgress && (completed > 0 || lastProgressReported)) {
      opts.onProgress(completed, total);
      lastProgressReported = true;
    }

    if (pollJson?.status === 'failed') {
      if (Array.isArray(pollJson.copies) && pollJson.copies.length) return pollJson.copies as CopyOriginalItem[];
      throw new WritingTaskEnded(buildErrorMessage(pollJson, '原创文案生成失败'));
    }
    if (pollJson?.status === 'done') {
      return Array.isArray(pollJson?.copies) ? (pollJson.copies as CopyOriginalItem[]) : [];
    }
  }

  throw new Error('文案生成超时，请稍后重试。');
}

export async function regenerateCopy(
  profile: CopyProfile,
  target: { taskId?: string; parentCandidateId?: string; mode: 'stable' | 'explore'; direction: string; targetLength: number },
  opts: { productType?: CopyProductType; extraInfo?: string; forbidden?: string; excludeTexts?: string[] } = {}
): Promise<CopyOriginalItem> {
  const productType = opts.productType || profile.productType || 'hanging';
  const response = await fetch('/api/copy/regenerate', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile: { ...profile, productType },
      productType,
      target,
      extraInfo: opts.extraInfo || '',
      forbidden: opts.forbidden || '',
      excludeTexts: opts.excludeTexts || [],
    }),
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, `单独重新生成失败（HTTP ${response.status}）`));
  }

  return json?.copy as CopyOriginalItem;
}

export async function rewriteCopy(
  originalText: string,
  profile: CopyProfile,
  opts: { onAccepted?: (id:string)=>void;  productType?: CopyProductType; extraInfo?: string; forbidden?: string } = {}
): Promise<{ analysis: CopyRewriteAnalysis; versions: CopyRewriteVersion[] }> {
  const productType = opts.productType || profile.productType || 'hanging';
  const response = await fetch('/api/copy/rewrite', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalText,
      profile: { ...profile, productType },
      productType,
      extraInfo: opts.extraInfo || '',
      forbidden: opts.forbidden || '',
    }),
  });

  const json = await parseJsonSafely(response);
  if (!response.ok || !json?.taskId) {
    throw new Error(buildErrorMessage(json, `爆款文案仿写失败（HTTP ${response.status}）`));
  }

  const taskId = String(json.taskId);
  opts.onAccepted?.(taskId);
  return pollRewriteTask(taskId);
}

export async function pollRewriteTask(taskId: string) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < COPY_TASK_POLL_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, COPY_TASK_POLL_INTERVAL_MS));

    const poll = await fetch(`/api/copy/tasks/${encodeURIComponent(taskId)}`, {
      credentials: 'include',
    });
    const pollJson = await parseJsonSafely(poll);
    if (!poll.ok) {
      if (poll.status === 404) {
        throw new WritingTaskEnded(buildErrorMessage(pollJson, '仿写任务不存在或已过期，请重新仿写。'));
      }
      throw new Error(buildErrorMessage(pollJson, `查询仿写进度失败（HTTP ${poll.status}）`));
    }

    if (pollJson?.status === 'failed') {
      throw new WritingTaskEnded(buildErrorMessage(pollJson, '爆款文案仿写失败'));
    }
    if (pollJson?.status === 'done') {
      return {
        analysis: (pollJson?.analysis && typeof pollJson.analysis === 'object' ? pollJson.analysis : {}) as CopyRewriteAnalysis,
        versions: Array.isArray(pollJson?.versions) ? pollJson.versions.map((v: CopyRewriteVersion) => ({ ...v, learningUsage: v.learningUsage ?? (v.candidateId ? undefined : pollJson.learningUsage) })) : [],
      };
    }
  }

  throw new Error('爆款仿写超时，请重试。');
}

export async function fetchLearningContextPreview(profile: {
  name?: string;
  productType?: CopyProductType;
  theme?: string;
  scenes?: string;
}): Promise<LearningContextPreview | null> {
  try {
    const category = COPY_PRODUCT_TYPE_META[profile.productType || 'hanging'].shortLabel;
    const response = await fetch('/api/model-learning/preview-context', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: {
          target: {
            name: profile.name || '',
            category,
            theme: profile.theme || '',
            scenes: profile.scenes || '',
          },
        },
      }),
    });
    const json = await parseJsonSafely(response);
    if (!response.ok || !json?.preview) return null;
    return json.preview as LearningContextPreview;
  } catch {
    return null;
  }
}

export async function feedCopyToModelLearning(payload: CopyOrigin & {
  text: string;
  draft?: string;
  original?: string;
  product?: { name?: string; category?: string };
  starred?: boolean;
}): Promise<{ id: string }> {
  const response = await fetch('/api/model-learning/capture', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'copywriting', markAsHit: payload.starred === true, operationId: crypto.randomUUID?.(),
      ...payload,
    }),
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, '存入模型学习失败'));
  }
  return { id: String(json?.id || '') };
}

export async function listCopyLibrary(q?: string): Promise<CopyLibraryItem[]> {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  const query = params.toString();
  const response = await fetch(`/api/copy/library${query ? `?${query}` : ''}`, {
    credentials: 'include',
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, '读取文案库失败'));
  }
  return Array.isArray(json?.items) ? (json.items as CopyLibraryItem[]) : [];
}

export async function saveCopyLibraryItem(
  item: Partial<CopyLibraryItem>
): Promise<CopyLibraryItem> {
  const response = await fetch('/api/copy/library', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...item, operationId: crypto.randomUUID?.() }),
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, '保存到文案库失败'));
  }
  return json?.item as CopyLibraryItem;
}

export async function updateCopyLibraryItem(
  id: string,
  patch: Partial<CopyLibraryItem>
): Promise<CopyLibraryItem> {
  const response = await fetch(`/api/copy/library/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...patch, operationId: crypto.randomUUID?.() }),
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, '更新文案失败'));
  }
  return json?.item as CopyLibraryItem;
}

export async function deleteCopyLibraryItem(id: string): Promise<void> {
  const response = await fetch(`/api/copy/library/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(buildErrorMessage(json, '删除文案失败'));
  }
}

export function countCopyChars(text: string): number {
  return String(text || '').replace(/\s/g, '').length;
}
