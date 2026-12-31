export type VideoLibraryFolderChoiceSource = 'remembered' | 'matched' | 'last-used' | 'fallback' | 'manual';

type ProductType = 'hanging' | 'sticker' | 'ornament';

function productTypes(value = '') {
  const types = new Set<ProductType>();
  if (/摆台|摆件|台摆|桌摆/.test(value)) types.add('ornament');
  if (/背胶|贴画|墙贴|自粘画/.test(value)) types.add('sticker');
  if (/挂画|卷轴|挂轴/.test(value)) types.add('hanging');
  if (!types.size && /装饰画/.test(value)) types.add('hanging');
  return types;
}

function productTypeFromPrompt(prompt = ''): ProductType | undefined {
  if (prompt.includes('【固定一体摆件物理锁定】') || prompt.includes('【产品元素替换：ornament】')) return 'ornament';
  if (prompt.includes('【PVC背胶贴画物理锁定】') || prompt.includes('【产品元素替换：sticker】')) return 'sticker';
  if (prompt.includes('【产品元素替换：hanging】')) return 'hanging';
  return undefined;
}

type PaintingFolderContent = { name?: string; subject?: string; prompt?: string };
type FolderBinding = { folderName: string; folderId?: number | null };

const GENERIC_VIDEO_LIBRARY_FOLDERS = new Set(['通用素材', '待分类', '未分类', '默认文件夹']);
const GENERIC_FILENAME_HINT_PATTERN = /^(?:历史原图|音频辅助图|镜头[\d._\-秒]+|视频[\d._\-]*|图片[\d._\-]*|未命名|新建.*|截图.*|屏幕录制.*|img[_-]?\d+|dsc[_-]?\d+|wx[_-]?\d+|mmexport\d+|seedance[_-].*|clip[_-]?\d*|video[_-]?\d*|image[_-]?\d*|photo[_-]?\d*|file[_-]?\d*|sample[_-]?\d*|test[_-]?\d*|[\da-f_\-\s]+)$/i;
const GENERIC_REPLACEMENT_TARGET_PATTERN = /^(?:(?:@?图片\s*\d+|参考图|新图|原图|原视频|视频)中的?)?(?:目标)?(?:新)?(?:挂画|装饰画|画作|画芯|卷轴|挂轴|贴画|背胶贴画|摆台|摆件|固定一体摆台|产品|元素|款式|物体|挂画或装饰画|装饰画或挂画)$/;

export function extractProductHintFromFileName(fileName?: string | null): string {
  const raw = String(fileName || '').trim();
  if (!raw) return '';
  const withoutPath = raw.split(/[\\/]/).pop() || raw;
  const stem = withoutPath.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  if (!stem || GENERIC_FILENAME_HINT_PATTERN.test(stem)) return '';
  const cleaned = stem
    .replace(/[\s_-]*(?:正面|背面|侧面|主图|参考图|原图|高清|无水印|\d{6,}|\(\d+\)|（\d+）)$/g, '')
    .trim();
  if (!cleaned || GENERIC_FILENAME_HINT_PATTERN.test(cleaned)) return '';
  const normalized = normalizePaintingFolderMatchText(cleaned);
  return normalized.length >= 2 ? cleaned : '';
}

function normalizePaintingFolderMatchText(value: unknown): string {
  return String(value || '')
    .toLocaleLowerCase('zh-CN')
    .replace(/[\s\p{P}\p{S}_]+/gu, '')
    .replace(/(?:装饰画|挂画|挂轴|卷轴|书法作品|书法|国画|画作|画芯|竖版|竖幅|产品|摆台|摆件|PVC背胶贴画|背胶贴画)/g, '');
}

function parsePromptForFolderMatch(prompt?: string): { replacementTargets: string[]; cleanedPrompt: string } {
  const raw = String(prompt || '');
  if (!raw) return { replacementTargets: [], cleanedPrompt: '' };
  const replacementTargets: string[] = [];
  const collectTarget = (candidate: string) => {
    const clean = String(candidate || '').trim().replace(/^["'“”‘’《》【】]+|["'“”‘’《》【】]+$/g, '').trim();
    if (!clean || GENERIC_REPLACEMENT_TARGET_PATTERN.test(clean)) return;
    if (normalizePaintingFolderMatchText(clean).length >= 2) replacementTargets.push(clean);
  };

  for (const pattern of [
    /(?:替换(?:为|成)|换成)\s*(?:@?图片\s*\d+\s*中的?)?【?([^】\n，。；、]{2,32})】?/g,
    /第二个素材只用于提供【([^】\n]{2,32})】/g,
    /@?图片\s*1\s*中的?(?:目标)?【?([^】\n，。；、]{2,24})】?/g,
  ]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(raw)) !== null) {
      collectTarget(match[1]);
    }
  }

  // 元素替换提示词常同时提到“原视频中的旧物体”和“替换后的新物体”；剔除被替换旧物，避免抢跑。
  const cleanedPrompt = raw
    .replace(/(?:仅)?(?:把|将)(?:原视频中|原画面中|画面中|原本的|原有的|实际可见的)?[^，。；\n]{1,35}?(?:完整)?替换(?:为|成)/g, '替换为')
    .replace(/(?:原视频|原画面|原镜头|原本|原有)中的?【?[^】\n，。；]{1,25}】?(?=(?:替换|换成|改为|移除|去掉))/g, '');

  return { replacementTargets, cleanedPrompt };
}

export interface VideoFolderTarget {
  directName?: string;
  replaceWith?: string;
  replaceFrom?: string;
  productType?: ProductType;
  addedPainting?: boolean;
}

// Only inspect the product reference, never the source clip, scene, or back view.
export function productImageHint(references: ReadonlyArray<{
  kind: string; source?: string; ornamentView?: string; fileName?: string;
}>, target?: VideoFolderTarget) {
  const images = references.filter(item => item.kind === 'image' && item.source !== 'clip-required-image');
  const front = images.find(item => item.ornamentView === 'front');
  const product = front || (target?.addedPainting ? images[1] : images.find(item => !item.ornamentView));
  return extractProductHintFromFileName(product?.fileName);
}

function productKey(value = '') {
  return normalizePaintingFolderMatchText(value.replace(/(?:pvc\s*)?(?:背胶|自粘)?(?:贴画|墙贴)|自粘画|固定一体|台摆|桌摆|摆台|摆件/gi, ''))
    .replace(/^(?:参考图|图片\d*|图\d+)(?:中|里)?的?(?:完整)?/, '')
    .replace(/^(?:目标|完整|指定)?(?:产品|物体|元素|款式|物品|商品|画面|图案|内容)$/, '');
}

type FolderEntry = { folder: string; key: string; kinds: Set<ProductType> };

// Recommendations only affect the order of manual choices. Keep ties in library order.
function recommendFolders(entries: FolderEntry[], type: ProductType | undefined, names: string[], descriptions: string[]) {
  const keys = names.map(productKey).filter(key => key.length >= 2);
  const parts = descriptions.map(productKey);
  const ranked = entries.flatMap(({ folder, key, kinds }) => {
    if (key.length < 2 || GENERIC_VIDEO_LIBRARY_FOLDERS.has(folder.trim()) || kinds.size > 1) return [];
    if (type && kinds.size && !kinds.has(type)) return [];
    const rank = keys.includes(key) ? 4
      : keys.some(name => name.includes(key) || key.includes(name)) ? 3
      : parts.some(part => part.includes(key)) ? 2 : 0;
    if (!rank) return [];
    return [{ folder, score: rank * 2 + Number(type ? kinds.has(type) : kinds.size > 0) }];
  });
  return ranked.sort((a, b) => b.score - a.score).slice(0, 3).map(item => item.folder);
}

export type FolderOption = { folder: string; recommended: boolean };
export function folderOptions(folders: string[], recommendations: string[] = []): FolderOption[] {
  const rest = new Set(folders);
  const top = recommendations.filter(folder => rest.delete(folder));
  return [...top.map(folder => ({ folder, recommended: true })),
    ...Array.from(rest, folder => ({ folder, recommended: false }))];
}

// 单条入库只使用当前任务的证据。商品类型用来排除异类或区分同名，不能压过作品名。
export async function resolvePaintingVideoLibraryFolder(options: {
  folders: string[];
  lastFolder: string;
  painting?: PaintingFolderContent | null;
  loadBinding?: () => Promise<FolderBinding | null>;
  recentSavedFolder?: string;
  requireMatch?: boolean;
  target?: VideoFolderTarget;
  productType?: ProductType;
}): Promise<{ folder: string; source: VideoLibraryFolderChoiceSource; folderId: number | null; recommendations?: string[] }> {
  const { painting, target, lastFolder, loadBinding } = options;
  const prompt = painting?.prompt || '';
  const { replacementTargets, cleanedPrompt } = parsePromptForFolderMatch(prompt);
  const isReplacement = Boolean(target?.replaceWith || /【产品元素替换：|元素替换复刻|替换为|替换成|换成/.test(prompt));
  const positiveParts = cleanedPrompt.split(/[，。；！、\n,;!]/)
    .filter(part => !/(?:不要|禁止|不得|去掉|避免|去除|不出现|不能|移除|排除|不含|不可|没有)/.test(part));

  // 形态只从当前商品提取。替换时原片中的挂画、摆件等不能参与目标判断。
  const selected = options.productType || target?.productType || productTypeFromPrompt(prompt);
  const requested = productTypes(target?.replaceWith);

  const inferred = isReplacement
    ? productTypes(replacementTargets.join('，'))
    : productTypes(positiveParts.join('，'));
  const from = productKey(target?.replaceFrom);
  const originalName = prompt.match(/(?:把|将)([^，。；\n]{1,60}?)(?:替换为|替换成|换成)/)?.[1];
  const original = productKey(originalName);
  const oldTypes = productTypes(target?.replaceFrom || originalName);
  const old = (key: string) => from.includes(key) || original.includes(key);
  const imageKey = productKey(painting?.name);
  // An old task may carry the source filename. Its format cannot decide the replacement's format.
  const sourceImage = isReplacement && imageKey.length >= 2 && old(imageKey);
  const imageTypes = productTypes(sourceImage ? '' : painting?.name);
  const evidence = new Set([...imageTypes, ...inferred]);

  const direct = productTypes(target?.directName);
  const type = selected || [...requested][0] || [...imageTypes][0] || [...inferred][0]
    || (!isReplacement && direct.size === 1 ? [...direct][0] : undefined);

  const entries = options.folders.map(folder => ({ folder, key: productKey(folder), kinds: productTypes(folder) }));
  const sameArtNewForm = type && oldTypes.size === 1 && !oldTypes.has(type);
  const explicit = target?.replaceWith || '';
  const hasExplicit = productKey(explicit).length >= 2 && !GENERIC_REPLACEMENT_TARGET_PATTERN.test(explicit);
  const conflicting = requested.size > 1 || (selected && requested.size && !requested.has(selected))
    || (!selected && !requested.size && evidence.size > 1);
  function choose(folder = '', source: VideoLibraryFolderChoiceSource = folder ? 'matched' : 'manual', folderId: number | null = null) {
    const choice = { folder, source, folderId };
    if (folder || !options.requireMatch) return choice;
    // Never suggest the source clip or the last folder merely because it was used before.
    const name = painting?.name || '';
    let names = [name];
    if (isReplacement) {
      names = hasExplicit ? [explicit] : [...replacementTargets, name].filter(value => sameArtNewForm || !old(productKey(value)));
    } else if (!name && target?.directName && !productKey(prompt).includes(productKey(target.directName))) {
      names = [target.directName];
    }
    const descriptions = isReplacement ? [] : [painting?.subject || '', ...positiveParts];
    const recommendations = recommendFolders(entries, conflicting ? undefined : type, names, descriptions);
    return recommendations.length ? { ...choice, recommendations } : choice;
  }
  if (options.requireMatch && conflicting) return choose();

  const labeledKeys = new Set(entries.filter(entry => entry.kinds.size).map(entry => entry.key));
  const candidates = entries.flatMap(({folder, key, kinds}) => {
    if (GENERIC_VIDEO_LIBRARY_FOLDERS.has(folder.trim()) || key.length < 2 || kinds.size > 1) return [];
    if (type && kinds.size && !kinds.has(type)) return [];
    if (options.requireMatch) {
      // 同画芯已有形态目录时，不能退到无形态的旧目录，也不能用历史绑定猜形态。
      if ((!type && kinds.size) || (!kinds.size && labeledKeys.has(key))) return [];
    }
    return [{folder, key, typed: Boolean(type && kinds.has(type))}];
  });
  const variant = (name: string) => productKey(name).replace(/^(新款|旧款|老款)/, '');
  function match(text: string, allowPartial = true) {
    const key = productKey(text);
    if (key.length < 2) return [];
    if (options.requireMatch && labeledKeys.has(key) && !candidates.some(c => c.key === key)) return [];
    const hits = candidates.filter(c => key.includes(c.key)
      || (!options.requireMatch && allowPartial && c.key.includes(key)));
    const exact = hits.filter(c => c.key === key);
    const contained = hits.filter(c => key.includes(c.key));
    const namedType = type && hits.filter(c => c.typed && (key.includes(c.key) || variant(c.key) === variant(key)));
    const best = namedType && namedType.length && !options.requireMatch ? namedType : exact.length ? exact : contained.length ? contained : hits.filter(c => variant(c.key) === variant(key));
    return best.filter(c => !best.some(other => other.key !== c.key && key.includes(other.key) && other.key.includes(c.key))
      && (c.typed || !best.some(other => other.key === c.key && other.typed)));
  }
  if (hasExplicit) {
    const hits = match(explicit);
    return choose(hits.length === 1 ? hits[0].folder : '');
  }
  if (options.requireMatch && labeledKeys.has(imageKey) && !candidates.some(c => c.key === imageKey)
    && !isReplacement) return choose();
  const imageHits = match(painting?.name || '').filter(c => !isReplacement || !old(c.key) || (sameArtNewForm && imageKey === c.key));
  const targetHits = new Set(replacementTargets.flatMap(value => match(value, false)).filter(c => !old(c.key) || sameArtNewForm));
  // 自动入库不使用上次目录消除歧义。
  const prior = options.requireMatch ? undefined : candidates.find(c => c.folder === lastFolder);
  if (!isReplacement && !type && prior && variant(prior.key) === variant(painting?.name || '')) {
    return choose(lastFolder, 'last-used');
  }
  if (imageHits.length === 1) {
    if (targetHits.size > 1 || (targetHits.size && !targetHits.has(imageHits[0]))) return choose();
    const hit = imageHits[0];
    if (!isReplacement && loadBinding) {
      const binding = await loadBinding().catch(() => null);
      if (binding?.folderName === hit.folder) return choose(hit.folder, 'remembered', binding.folderId ?? null);
    }
    return choose(hit.folder);
  }
  if (targetHits.size) return choose(targetHits.size === 1 ? [...targetHits][0].folder : '');
  if (loadBinding) {
    const binding = await loadBinding().catch(() => null);
    if (binding && candidates.some(c => c.folder === binding.folderName && !old(c.key))
      && (!imageHits.length || imageHits.some(c => c.folder === binding.folderName))) {
      return choose(binding.folderName, 'remembered', binding.folderId ?? null);
    }
  }
  // 替换任务不拿原片描述、上次目录或一般台词猜目标。
  if (isReplacement) return choose();
  if (options.requireMatch && imageHits.length > 1) return choose();
  const hits = match(painting?.subject || '', false);
  const remaining = hits.length ? hits : [...new Set(positiveParts.flatMap(part => match(part, false)))];
  // A direct reverse may have only a named source file. Never use it for a replacement
  // or to break a tie, override the prompt, or reintroduce an excluded product.
  if (!remaining.length && target?.directName && !painting?.name && !productKey(prompt).includes(productKey(target.directName))) {
    const key = productKey(target.directName);
    const named = match(target.directName).filter(c => c.key === key);
    return choose(named.length === 1 ? named[0].folder : '');
  }
  if (remaining.length !== 1) {
    if (!options.requireMatch && !remaining.length) {
      if (!painting?.name && !painting?.subject && !prompt) {
        const prior = [lastFolder, options.recentSavedFolder].find(f => candidates.some(c => c.folder === f));
        if (prior) return choose(prior, 'last-used');
      }
      return choose('通用素材', 'fallback');
    }
    return choose();
  }
  if (!isReplacement && prior && variant(prior.key) === variant(remaining[0].key)) return choose(lastFolder, 'last-used');
  const folder = remaining[0].folder;
  return choose(folder, folder === lastFolder ? 'last-used' : 'matched');
}
