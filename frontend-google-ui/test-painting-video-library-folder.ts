import assert from 'node:assert/strict';
import { folderOptions, productImageHint, extractProductHintFromFileName, resolvePaintingVideoLibraryFolder as resolve } from './src/lib/paintingVideoLibraryFolder';

const folders = ['通用素材', '青云志', '新款青云志', '千元机', '新款千元机', '百福临门'];
let bindingReads = 0;
const staleBinding = async () => {
  bindingReads += 1;
  return { folderName: '青云志', folderId: 10 };
};

// 识别只得到旧款名字、旧绑定也指向旧款时，连续入库仍沿用用户纠正后的新款。
for (let index = 0; index < 20; index += 1) {
  assert.deepEqual(await resolve({
    folders, lastFolder: '新款青云志', painting: { name: '青云志' }, loadBinding: staleBinding,
  }), { folder: '新款青云志', source: 'last-used', folderId: null });
}
assert.equal(bindingReads, 0, 'Compatible last save must take priority over stale bindings');
assert.equal((await resolve({
  folders, lastFolder: '新款千元机', painting: { name: '千元机' },
})).folder, '新款千元机');
assert.equal((await resolve({
  folders, lastFolder: '青云志', painting: { name: '新款青云志' },
})).folder, '青云志', 'Related variant remains the user’s choice until manually changed');

assert.deepEqual(await resolve({
  folders, lastFolder: '新款青云志', painting: { name: '百福临门' },
}), { folder: '百福临门', source: 'matched', folderId: null });
assert.deepEqual(await resolve({
  folders, lastFolder: '新款青云志', painting: { name: '百福临门' },
  loadBinding: async () => ({ folderName: '百福临门', folderId: 20 }),
}), { folder: '百福临门', source: 'remembered', folderId: 20 });

for (const lastFolder of ['', '已删除文件夹', '通用素材']) {
  assert.equal((await resolve({ folders, lastFolder, painting: { name: '青云志' } })).folder, '青云志');
}
assert.equal((await resolve({
  folders, lastFolder: '', painting: { name: '新款青云志' },
})).folder, '新款青云志', 'First save still automatically recognizes the full variant name');
assert.equal((await resolve({
  folders, lastFolder: '新款青云志', painting: { prompt: '展示《青云志》挂画的细节' },
})).source, 'last-used');
assert.equal((await resolve({ folders, lastFolder: '新款青云志' })).folder, '新款青云志');
assert.equal((await resolve({
  folders, lastFolder: '', painting: { name: '百福临门' },
  loadBinding: async () => { throw new Error('offline'); },
})).folder, '百福临门');
assert.equal((await resolve({
  folders, lastFolder: '', painting: { name: '百福临门' },
  loadBinding: async () => ({ folderName: '已删除文件夹', folderId: 30 }),
})).folder, '百福临门');
assert.deepEqual(await resolve({ folders: [], lastFolder: '已删除文件夹' }), {
  folder: '通用素材', source: 'fallback', folderId: null,
});
assert.equal((await resolve({ folders, lastFolder: '', recentSavedFolder: '新款青云志' })).folder, '新款青云志');
console.log('PASS: repeated variant saves, last-save priority, changed painting, first save, unavailable binding and missing folders');

const mixedFolders = ['通用素材', '喜居宝地千年旺', '喜居宝地千年旺挂画', '千年旺摆台'];
for (const name of ['千年旺', '千年旺摆台', '喜居宝地千年旺']) {
  for (const lastFolder of mixedFolders) {
    assert.equal((await resolve({
      folders: mixedFolders, lastFolder,
      painting: { name, prompt: '【固定一体摆件物理锁定】展示喜居宝地千年旺的细节' },
      loadBinding: async () => ({ folderName: '喜居宝地千年旺', folderId: 9 }),
    })).folder, '千年旺摆台');
  }
}
assert.equal((await resolve({
  folders: mixedFolders, lastFolder: '喜居宝地千年旺',
  painting: { name: '千年旺' }, productType: 'ornament',
})).folder, '千年旺摆台');
assert.equal((await resolve({
  folders: ['通用素材', '千年旺挂画'], lastFolder: '千年旺挂画',
  recentSavedFolder: '千年旺挂画', productType: 'ornament',
  painting: { name: '千年旺' },
  loadBinding: async () => ({ folderName: '千年旺挂画' }),
})).folder, '通用素材');
console.log('PASS: ornament versus hanging folder isolation');

// 元素替换：原视频为「背靠金山」，替换为「弥勒佛」，即便上次保存过「背靠金山」也必须识别为「弥勒佛」。
const replaceFolders = ['通用素材', '背靠金山', '弥勒佛', '背靠金山挂画'];
assert.equal((await resolve({
  folders: replaceFolders,
  lastFolder: '背靠金山',
  painting: {
    prompt: '这是“元素替换复刻”。仅把原视频中实际可见的【背靠金山】替换为【图片1中的弥勒佛】，保持运镜不变。',
  },
})).folder, '弥勒佛');
assert.equal((await resolve({
  folders: [...replaceFolders, '弥勒佛摆台'],
  lastFolder: '背靠金山',
  painting: {
    name: extractProductHintFromFileName('弥勒佛摆台_正面.jpg'),
    prompt: '【产品元素替换：ornament】把原视频中的背靠金山替换成图片1中的笑脸佛像。',
  },
})).folder, '弥勒佛摆台');
assert.equal((await resolve({
  folders: replaceFolders,
  lastFolder: '',
  painting: {
    prompt: '将画面中原本的背靠金山挂画完整替换为图片1中的弥勒佛。',
  },
})).folder, '弥勒佛');
assert.equal(extractProductHintFromFileName('笑迎百福弥勒佛摆台_正面.jpg'), '笑迎百福弥勒佛摆台');
assert.equal(extractProductHintFromFileName('镜头_0.0-8.0秒.mp4'), '');
assert.equal(extractProductHintFromFileName('IMG_20261231.jpg'), '');
assert.equal(extractProductHintFromFileName('历史原图.jpg'), '');
console.log('PASS: element replacement, filename hints, and replacement productType isolation');

const strict = async (options: Partial<Parameters<typeof resolve>[0]>) => (await resolve({
  folders: [...replaceFolders, '金山弥勒佛', '五路财神'], lastFolder: '背靠金山', requireMatch: true, ...options,
})).folder;
const target = {replaceFrom: '背靠金山', replaceWith: '弥勒佛'};
assert.equal(await strict({target, painting: {name: '背靠金山', prompt:'原视频背靠金山'}, loadBinding: staleBinding}), '弥勒佛');
assert.equal(await strict({target, folders:['金山弥勒佛','背靠金山']}), '');
assert.equal(await strict({target:{...target, replaceWith:'图片中的摆台'}, painting:{name:'弥勒佛', prompt:'原视频背靠金山'}}), '弥勒佛');
assert.equal(await strict({target:{...target, replaceWith:'图片中的摆台'}, painting:{prompt:'原视频背靠金山'}}), '');
assert.equal(await strict({painting:{prompt:'将背靠金山换成弥勒佛'}}), '弥勒佛');
assert.equal(await strict({painting:{prompt:'展示五路财神，禁止出现弥勒佛'}}), '五路财神');
assert.equal(await strict({painting:{prompt:'同时展示五路财神、弥勒佛'}}), '');
assert.equal(await strict({painting:{prompt:'不要出现背靠金山'}}), '');
assert.equal(await strict({painting:{name:'金山弥勒佛'}}), '金山弥勒佛');
assert.equal(await strict({painting:{name:'青云志'}, folders,lastFolder:'新款青云志'}), '青云志');
assert.equal(await strict({painting:{name:'青云志'}, folders:['新款青云志']}), '');
assert.equal(await strict({painting:{name:'弥勒佛'}, folders:['弥勒佛贴画','弥勒佛挂画'], lastFolder:'弥勒佛挂画'}), '');
for (const [type, folder] of [['ornament','弥勒佛摆件'], ['hanging','弥勒佛挂画'], ['sticker','弥勒佛PVC贴画']] as const) {
  const variants = ['弥勒佛摆件','弥勒佛挂画','弥勒佛PVC贴画'];
  assert.equal(await strict({folders: variants, productType:type, painting:{name:'弥勒佛'}}), folder);
  assert.equal(await strict({folders: variants, target:{...target, productType:type}}), folder);
  assert.equal(await strict({folders: variants.filter(f => f !== folder), productType:type, painting:{name:'弥勒佛'}}), '');
}
assert.equal(await strict({}), '');
assert.equal(await strict({folders:[]}), '');
console.log('PASS: strict auto-save across prompt, image, replacement, batch and uncertain targets');
const scene = {kind:'image', fileName:'背靠金山.jpg'};
const product = {kind:'image', fileName:'弥勒佛_正面.jpg'};
assert.equal(productImageHint([scene,product], {addedPainting:true}), '弥勒佛');
assert.equal(productImageHint([scene], {addedPainting:true}), '');
assert.equal(productImageHint([{...scene,source:'clip-required-image'},product]), '弥勒佛');
assert.equal(productImageHint([{...scene,ornamentView:'back'}, {...product,ornamentView:'front'}]), '弥勒佛');
assert.equal(productImageHint([{...scene,kind:'video'}]), '');
assert.equal(await strict({folders:['弥勒佛挂画','弥勒佛摆件'], painting:{prompt:'展示弥勒佛摆台'}}), '弥勒佛摆件');
const direct = {directName:extractProductHintFromFileName('五路财神.mp4')};
assert.equal(await strict({target:direct, painting:{prompt:'镜头缓慢拉近'}}), '五路财神');
assert.equal(await strict({target:direct, painting:{prompt:'展示弥勒佛'}}), '弥勒佛');
assert.equal(await strict({target:direct, painting:{prompt:'禁止出现五路财神'}}), '');
assert.equal(await strict({target:direct, painting:{prompt:'将背靠金山换成未知作品'}}), '');

const forms = ['【摆件】弥勒佛', '弥勒佛（挂画）', 'PVC背胶贴画-弥勒佛'];
const same = (options: Partial<Parameters<typeof resolve>[0]>) => strict({folders:forms, ...options});
assert.equal(await same({painting:{prompt:'把弥勒佛挂画替换成弥勒佛摆台'}}), forms[0]);
assert.equal(await same({painting:{prompt:'把背靠金山挂画替换成弥勒佛贴画'}}), forms[2]);
assert.equal(await same({painting:{prompt:'展示弥勒佛，不要出现摆台'},target:{directName:'弥勒佛挂画'}}), forms[1]);
assert.equal(await same({painting:{prompt:'展示弥勒佛台摆'}}), forms[0]);
assert.equal(await same({painting:{name:'弥勒佛'},loadBinding:async()=>({folderName:forms[0]})}), '');
assert.equal(await same({painting:{name:'弥勒佛挂画',prompt:'展示弥勒佛摆件'}}), '');
assert.equal(await same({painting:{name:'弥勒佛'},productType:'sticker',folders:[forms[0], '弥勒佛']}), '');
assert.equal(await same({painting:{name:'弥勒佛'},productType:'sticker',folders:[...forms,'弥勒佛']}), forms[2]);
assert.equal(await same({painting:{name:'弥勒佛'},productType:'ornament',folders:['弥勒佛摆件挂画']}), '');
assert.equal(await same({target:{replaceFrom:'弥勒佛挂画', replaceWith:'图片中的摆台', productType:'ornament'},painting:{name:'弥勒佛'}}),forms[0]);
assert.equal(await same({target:{replaceFrom:'青云志挂画', replaceWith:'弥勒佛摆件', productType:'sticker'}}), '');
assert.equal(await same({painting:{name:'弥勒佛'},productType:'ornament',folders:['弥勒佛（桌摆）']}),'弥勒佛（桌摆）');
console.log('PASS: same artwork across three physical formats, source/target changes, ambiguous bindings');
assert.equal(await same({painting:{name:'弥勒佛'},productType:'hanging',folders:[forms[0],'五路财神挂画'],loadBinding:async()=>({folderName:'五路财神挂画'})}), '');
assert.equal(await same({target:{replaceWith:'金山弥勒佛',productType:'sticker'},folders:['金山弥勒佛挂画','弥勒佛贴画']}), '');

const library = ['通用素材', '背靠金山挂画', '金山弥勒佛摆件', ...forms, '五路财神'];
const manualOptions = async (input: Partial<Parameters<typeof resolve>[0]>) => {
  const choice = await resolve({folders:library,lastFolder:'背靠金山挂画',requireMatch:true,...input});
  assert.equal(choice.folder, '');
  assert.equal(choice.folderId, null);
  assert.equal(choice.source, 'manual');
  return folderOptions(input.folders ?? library, choice.recommendations);
};
for (const input of [
  {painting:{prompt:'画面展示弥勒佛。'}},
  {painting:{name:'弥勒佛'}},
  {target,painting:{name:'背靠金山挂画',prompt:'把背靠金山替换为弥勒佛'}},
]) {
  const options = await manualOptions(input);
  assert.deepEqual(options.filter(o => o.recommended).map(o => o.folder), forms);
  assert.deepEqual(options.map(o => o.folder), [...forms, ...library.filter(folder => !forms.includes(folder))]);
}
const batchChoices = await manualOptions({
  folders:['弥勒佛挂画','新款弥勒佛摆件','弥勒佛贴画','金山弥勒佛摆台','通用素材'],
  painting:{name:'弥勒佛'}, productType:'ornament',
});
assert.deepEqual(batchChoices.filter(o=>o.recommended).map(o=>o.folder), ['新款弥勒佛摆件','金山弥勒佛摆台']);
assert.deepEqual(await manualOptions({painting:{prompt:'请保持运镜，不要出现弥勒佛。'}}),folderOptions(library));
assert.deepEqual(await manualOptions({target:{replaceWith:'图片中的摆件',replaceFrom:'背靠金山'},painting:{name:'背靠金山'}}),folderOptions(library));
assert.deepEqual(await manualOptions({folders:forms.slice(1),painting:{name:'弥勒佛'},productType:'ornament'}),folderOptions(forms.slice(1)));
const confident = await resolve({folders:library,lastFolder:'',painting:{name:'弥勒佛摆台'},requireMatch:true});
assert.equal(confident.folder, forms[0]);
assert.equal(confident.recommendations, undefined);
console.log('PASS: ranked manual suggestions only, capped at three, stable remaining order and format filtering');
