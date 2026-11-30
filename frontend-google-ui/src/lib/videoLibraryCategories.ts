export interface VideoLibraryCategory {
  id: string;
  name: string;
  keywords: string[];
  builtIn?: boolean;
}

export const ALL_CATEGORY_ID = '__all__';
export const OTHER_CATEGORY_ID = '__other__';

export const DEFAULT_VIDEO_LIBRARY_CATEGORIES: VideoLibraryCategory[] = [
  { id: 'ornament', name: '摆台', keywords: ['摆台', '摆件'], builtIn: true },
  { id: 'sticker', name: '贴画', keywords: ['贴画', '背胶'], builtIn: true },
  { id: 'hanging', name: '挂画', keywords: ['挂画', '装饰画', '卷轴', '挂轴'], builtIn: true },
];

export function normalizeCategoryKeywords(name: string, rawKeywords?: string | string[]): string[] {
  const parts = Array.isArray(rawKeywords)
    ? rawKeywords
    : String(rawKeywords || '')
        .split(/[\s,，、/|+]+/)
        .filter(Boolean);
  const cleanedName = name.trim();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [cleanedName, ...parts]) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase('zh-CN');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function mergeVideoLibraryCategories(customCategories: VideoLibraryCategory[]): VideoLibraryCategory[] {
  const builtInNames = new Set(DEFAULT_VIDEO_LIBRARY_CATEGORIES.map((item) => item.name));
  const filteredCustom = customCategories.filter((item) => item.name.trim() && !builtInNames.has(item.name.trim()));
  return [...DEFAULT_VIDEO_LIBRARY_CATEGORIES, ...filteredCustom];
}

export function classifyVideoLibraryFolder(
  folderName: string,
  categories: VideoLibraryCategory[],
): VideoLibraryCategory | null {
  const normalizedFolder = String(folderName || '').trim().toLocaleLowerCase('zh-CN');
  if (!normalizedFolder) return null;

  // 优先匹配更长、更具体的关键词，避免短词误伤更细分的自定义类别。
  let bestMatch: { category: VideoLibraryCategory; keywordLength: number } | null = null;
  for (const category of categories) {
    const keywords = category.keywords.length ? category.keywords : [category.name];
    for (const keyword of keywords) {
      const normalizedKeyword = keyword.trim().toLocaleLowerCase('zh-CN');
      if (!normalizedKeyword) continue;
      if (!normalizedFolder.includes(normalizedKeyword)) continue;
      if (!bestMatch || normalizedKeyword.length > bestMatch.keywordLength) {
        bestMatch = { category, keywordLength: normalizedKeyword.length };
      }
    }
  }
  return bestMatch?.category || null;
}

export function filterVideoLibraryFoldersByCategory(
  folders: string[],
  selectedCategoryId: string,
  categories: VideoLibraryCategory[],
): string[] {
  if (!selectedCategoryId || selectedCategoryId === ALL_CATEGORY_ID) return folders;
  if (selectedCategoryId === OTHER_CATEGORY_ID) {
    return folders.filter((folder) => !classifyVideoLibraryFolder(folder, categories));
  }
  return folders.filter((folder) => classifyVideoLibraryFolder(folder, categories)?.id === selectedCategoryId);
}
