export type VideoLibraryFolderChoiceSource = 'remembered' | 'matched' | 'last-used' | 'fallback' | 'manual';

type ProductType = 'hanging' | 'sticker' | 'ornament';

function productTypeFromName(value = ''): ProductType | undefined {
  if (/摆台|摆件/.test(value)) return 'ornament';
  if (/背胶|贴画/.test(value)) return 'sticker';
  if (/挂画|装饰画|卷轴|挂轴/.test(value)) return 'hanging';
  return undefined;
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
  return normalizePaintingFolderMatchText(value.replace(/(?:pvc)?(?:背胶)?贴画|固定一体|台摆|摆台|摆件/gi, ''))
    .replace(/^(?:参考图|图片\d*|图\d+)(?:中|里)?的?(?:完整)?/, '')
    .replace(/^(?:目标|完整|指定)?(?:产品|物体|元素|款式|物品|商品|画面|图案|内容)$/, '');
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
}): Promise<{ folder: string; source: VideoLibraryFolderChoiceSource; folderId: number | null }> {
  const { painting, target, lastFolder, loadBinding } = options;
  const prompt = painting?.prompt || '';
  const kinds = new Set((prompt.match(/摆台|摆件|背胶|贴画|挂画|装饰画|卷轴|挂轴/g) || []).map(productTypeFromName));
  const type = options.productType || target?.productType || productTypeFromPrompt(prompt)
    || productTypeFromName(target?.replaceWith) || productTypeFromName(painting?.name)
    || (kinds.size === 1 && !target?.replaceWith && !/替换|换成/.test(prompt) ? productTypeFromName(prompt) : undefined);
  const candidates = options.folders.flatMap(folder => {
    const kind = productTypeFromName(folder);
    const key = productKey(folder);
    if (GENERIC_VIDEO_LIBRARY_FOLDERS.has(folder.trim()) || key.length < 2 || (type && kind && kind !== type)) return [];
    return [{folder, key, typed: Boolean(type && kind === type)}];
  });
  const choose = (folder = '', source: VideoLibraryFolderChoiceSource = folder ? 'matched' : 'manual', folderId: number | null = null) =>
    ({folder, source, folderId});
  const variant = (name: string) => productKey(name).replace(/^(新款|旧款|老款)/, '');
  function match(text: string, allowPartial = true) {
    const key = productKey(text);
    if (key.length < 2) return [];
    const hits = candidates.filter(c => key.includes(c.key)
      || (!options.requireMatch && allowPartial && c.key.includes(key)));
    const exact = hits.filter(c => c.key === key);
    const contained = hits.filter(c => key.includes(c.key));
    const namedType = type && hits.filter(c => c.typed && (key.includes(c.key) || variant(c.key) === variant(key)));
    const best = namedType && namedType.length && !options.requireMatch ? namedType : exact.length ? exact : contained.length ? contained : hits.filter(c => variant(c.key) === variant(key));
    return best.filter(c => !best.some(other => other.key !== c.key && key.includes(other.key) && other.key.includes(c.key))
      && (c.typed || !best.some(other => other.key === c.key && other.typed)));
  }
  const explicit = target?.replaceWith || '';
  if (productKey(explicit).length >= 2 && !GENERIC_REPLACEMENT_TARGET_PATTERN.test(explicit)) {
    const hits = match(explicit);
    return choose(hits.length === 1 ? hits[0].folder : '');
  }
  const { replacementTargets, cleanedPrompt } = parsePromptForFolderMatch(prompt);
  const isReplacement = Boolean(target?.replaceWith || /【产品元素替换：|元素替换复刻|替换为|替换成|换成/.test(prompt));
  const from = productKey(target?.replaceFrom);
  const original = productKey(prompt.match(/(?:把|将)([^，。；\n]{1,60}?)(?:替换为|替换成|换成)/)?.[1]);
  const old = (key: string) => from.includes(key) || original.includes(key);
  const imageHits = match(painting?.name || '').filter(c => !isReplacement || !old(c.key));
  const targetHits = new Set(replacementTargets.flatMap(value => match(value, false)).filter(c => !old(c.key)));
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
  const positiveParts = cleanedPrompt.split(/[，。；！、\n,;!]/)
    .filter(part => !/(?:不要|禁止|不得|去掉|避免|去除|不出现|不能|移除|排除|不含|不可|没有)/.test(part));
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
