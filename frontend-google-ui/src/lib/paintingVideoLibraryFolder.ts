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

function scorePaintingFolderText(folderText: string, sourceText: string, baseScore: number): number {
  if (!folderText || !sourceText || folderText.length < 2) return 0;
  if (folderText === sourceText) return baseScore + 20;
  if (sourceText.includes(folderText) || folderText.includes(sourceText)) return baseScore;

  const folderCharacters = Array.from(new Set(folderText));
  const sourceCharacters = new Set(sourceText);
  const overlap = folderCharacters.filter((character) => sourceCharacters.has(character)).length;
  if (overlap >= 2 && overlap / folderCharacters.length >= 0.75) return baseScore - 25;
  return 0;
}

function scoreBestPaintingVideoLibraryFolder(
  folders: string[],
  painting?: { name?: string; subject?: string; prompt?: string } | null
): { folder: string; score: number } | null {
  const normalizedName = normalizePaintingFolderMatchText(painting?.name);
  const normalizedSubject = normalizePaintingFolderMatchText(painting?.subject);
  const { replacementTargets, cleanedPrompt } = parsePromptForFolderMatch(painting?.prompt);
  const normalizedTargets = replacementTargets.map(normalizePaintingFolderMatchText).filter(Boolean);
  const normalizedPrompt = normalizePaintingFolderMatchText(cleanedPrompt);
  let best: { folder: string; score: number } | null = null;

  for (const folder of folders) {
    if (GENERIC_VIDEO_LIBRARY_FOLDERS.has(folder.trim())) continue;
    const normalizedFolder = normalizePaintingFolderMatchText(folder);
    const targetScore = normalizedTargets.reduce(
      (max, target) => Math.max(max, scorePaintingFolderText(normalizedFolder, target, 95)),
      0
    );
    const score = Math.max(
      scorePaintingFolderText(normalizedFolder, normalizedName, 100),
      targetScore,
      scorePaintingFolderText(normalizedFolder, normalizedSubject, 85),
      scorePaintingFolderText(normalizedFolder, normalizedPrompt, 82)
    );
    if (score < 70) continue;
    if (!best || score > best.score || (score === best.score && folder.length > best.folder.length)) {
      best = { folder, score };
    }
  }

  return best;
}

function suggestPaintingVideoLibraryFolder(
  folders: string[],
  painting?: { name?: string; subject?: string; prompt?: string } | null
): string | null {
  return scoreBestPaintingVideoLibraryFolder(folders, painting)?.folder || null;
}

// 同款连续入库时，用户上次实际保存的选择优先于识别结果和旧绑定。
export async function resolvePaintingVideoLibraryFolder(options: {
  folders: string[];
  lastFolder: string;
  painting?: PaintingFolderContent | null;
  loadBinding?: () => Promise<FolderBinding | null>;
  recentSavedFolder?: string;
  productType?: ProductType;
}): Promise<{ folder: string; source: VideoLibraryFolderChoiceSource; folderId: number | null }> {
  const { lastFolder, painting, loadBinding, recentSavedFolder } = options;
  const prompt = painting?.prompt || '';
  const productType = options.productType
    || productTypeFromPrompt(prompt)
    || productTypeFromName(painting?.name);
  // 先按产品类型限制候选，历史位置和绑定也必须通过同样的检查。
  let folders = options.folders.filter((folder) => {
    const folderType = productTypeFromName(folder);
    return !productType || !folderType || folderType === productType;
  });
  const typedFolders = folders.filter((folder) => productType && productTypeFromName(folder) === productType);
  if (suggestPaintingVideoLibraryFolder(typedFolders, painting)) {
    folders = typedFolders;
  }
  const hasContent = [painting?.name, painting?.subject, painting?.prompt]
    .some((value) => normalizePaintingFolderMatchText(value));
  // 提示词常只写作品名，不含文件夹里的款式前缀（如“新款青云志”）。
  const lastPaintingName = lastFolder.replace(/^(?:新款|旧款|老款)/, '');
  const bestOverall = scoreBestPaintingVideoLibraryFolder(folders, painting);
  const lastMatch = folders.includes(lastFolder)
    ? scoreBestPaintingVideoLibraryFolder([lastFolder, lastPaintingName], painting)
    : null;
  const overriddenByStrongerProduct = Boolean(
    bestOverall
    && bestOverall.folder !== lastFolder
    && bestOverall.score >= 95
    && (lastMatch?.score ?? 0) < 95
  );
  if (folders.includes(lastFolder) && !overriddenByStrongerProduct && (
    !hasContent || Boolean(lastMatch)
  )) {
    return { folder: lastFolder, source: 'last-used', folderId: null };
  }

  try {
    const binding = await loadBinding?.();
    if (binding && folders.includes(binding.folderName)) {
      return { folder: binding.folderName, source: 'remembered', folderId: binding.folderId ?? null };
    }
  } catch {
    // 历史绑定不可用时继续匹配，不阻断入库。
  }

  const matchedFolder = bestOverall?.folder || null;
  if (matchedFolder) return { folder: matchedFolder, source: 'matched', folderId: null };

  const previousFolder = [lastFolder, recentSavedFolder].find((folder) => folder && folders.includes(folder));
  if (previousFolder) return { folder: previousFolder, source: 'last-used', folderId: null };
  const folder = ['通用素材', '待分类'].find((candidate) => folders.includes(candidate)) || folders[0] || '通用素材';
  return { folder, source: 'fallback', folderId: null };
}
