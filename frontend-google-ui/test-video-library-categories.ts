import assert from 'node:assert/strict';
import {
  ALL_CATEGORY_ID,
  DEFAULT_VIDEO_LIBRARY_CATEGORIES,
  OTHER_CATEGORY_ID,
  classifyVideoLibraryFolder,
  filterVideoLibraryFoldersByCategory,
  mergeVideoLibraryCategories,
  normalizeCategoryKeywords,
} from './src/lib/videoLibraryCategories';

const categories = mergeVideoLibraryCategories([
  { id: 'custom-magnet', name: '冰箱贴', keywords: normalizeCategoryKeywords('冰箱贴', '磁吸贴, 冰箱贴'), builtIn: false },
]);

assert.equal(classifyVideoLibraryFolder('千年旺摆台', categories)?.id, 'ornament');
assert.equal(classifyVideoLibraryFolder('桌面招财摆件', categories)?.id, 'ornament');
assert.equal(classifyVideoLibraryFolder('静心PVC背胶贴画', categories)?.id, 'sticker');
assert.equal(classifyVideoLibraryFolder('富贵牡丹挂画', categories)?.id, 'hanging');
assert.equal(classifyVideoLibraryFolder('山水卷轴', categories)?.id, 'hanging');
assert.equal(classifyVideoLibraryFolder('故宫磁吸贴', categories)?.id, 'custom-magnet');
assert.equal(classifyVideoLibraryFolder('通用素材', categories), null);

const folders = ['通用素材', '千年旺摆台', '静心贴画', '富贵牡丹挂画', '故宫冰箱贴'];
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, ALL_CATEGORY_ID, categories), folders);
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, 'ornament', categories), ['千年旺摆台']);
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, 'sticker', categories), ['静心贴画']);
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, 'hanging', categories), ['富贵牡丹挂画']);
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, 'custom-magnet', categories), ['故宫冰箱贴']);
assert.deepEqual(filterVideoLibraryFoldersByCategory(folders, OTHER_CATEGORY_ID, categories), ['通用素材']);

// 更长、更具体的自定义类别关键词优先于较短的默认关键词
const specificCategories = mergeVideoLibraryCategories([
  { id: 'custom-wood-ornament', name: '实木摆台', keywords: normalizeCategoryKeywords('实木摆台'), builtIn: false },
]);
assert.equal(classifyVideoLibraryFolder('新款实木摆台', specificCategories)?.id, 'custom-wood-ornament');
assert.equal(classifyVideoLibraryFolder('普通摆台', specificCategories)?.id, 'ornament');
assert.equal(DEFAULT_VIDEO_LIBRARY_CATEGORIES.length, 3);

console.log('PASS: video library category auto-classification and custom categories');
