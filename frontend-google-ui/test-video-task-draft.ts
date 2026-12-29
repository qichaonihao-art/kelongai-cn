import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeedanceReferenceFile } from './src/lib/creative';
import { createVideoDraftStore } from './src/lib/videoTaskDraft';

function setup() {
  let value = '';
  let data: any;
  let fail = false;
  const storage = { getItem: () => value, setItem: (_: string, v: string) => { value = v; } } as Storage;
  const open = () => createVideoDraftStore<{prompt: string; duration: number}>(storage, async write => {
    if (write && fail) throw Error('quota');
    if (write) data = structuredClone(write);
    return data;
  });
  return {open, fail: () => { fail = true; }, expire: () => { value = JSON.stringify({...JSON.parse(value), savedAt: 0}); }};
}
function asset(name: string, kind: SeedanceReferenceFile['kind'] = 'image', ornamentView?: SeedanceReferenceFile['ornamentView']): SeedanceReferenceFile {
  return { id:name, fileName:name, file:new File([name],name), kind, ornamentView, previewUrl:'blob:old' };
}
test('恢复最近任务，保留参考素材顺序和摆件视角，不混入上一款', async () => {
  const {open, expire} = setup();
  const store = open();
  await store.save({prompt:'摆件',duration:8}, [asset('正','image','front'),asset('背','image','back')]);
  assert.deepEqual((await store.read(store.load()!)).map(a=>a.ornamentView),['front','back']);
  await store.save({prompt:'贴画',duration:12}, [asset('贴画'),asset('样片','video'),asset('人声','audio')]);
  const again = open();
  const last = again.load()!;
  assert.equal(last.prompt,'贴画');
  assert.equal(last.duration,12);
  const refs = await again.read(last);
  assert.deepEqual(refs.map(r=>r.kind),['image','video','audio']);
  assert.equal(await refs[0].file.text(),'贴画');
  assert.ok(refs.every(r=>!('previewUrl' in r)));
  await again.save({prompt:'纯文字',duration:5},[]);
  assert.deepEqual(await again.read(again.load()!),[]);
  expire();
  assert.equal(open().load(),null);
});
test('连续同步只恢复最新任务，素材存储失败不串图', async () => {
  const {open,fail}=setup();
  const store=open();
  await Promise.all(['贴画','挂画'].map(prompt=>store.save({prompt,duration:8},[asset(prompt)])));
  assert.equal((await store.read(store.load()!))[0].fileName,'挂画');
  fail();
  await assert.rejects(store.save({prompt:'新产品',duration:9},[asset('新图')]));
  assert.equal(open().load()?.prompt,'新产品');
  assert.deepEqual(await store.read(store.load()!),[]);
});
