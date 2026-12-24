import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { createCopyTransferService } from './copy-transfer.mjs';
import { buildLearningContext, createModelLearning, isLikelyTestCopy, normalizeLearning, textSimilarity } from './model-learning.mjs';

const analysis = (name, category = '摆台') => ({ product: { name, category }, expressions: ['放在桌上真耐看'], rules: ['短句，顺口'], uncertain: false });
async function waitFor(fn) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) { const result = await fn(); if (result) return result; await new Promise(r => setTimeout(r, 20)); }
  throw new Error('等待学习状态超时');
}

test('automatic learning preserves exact wording and rejects invented examples', () => {
  const raw = { ...analysis('曾国藩'), expressions: ['放在桌上真耐看', '招财进宝', '模型编的句子'] };
  assert.deepEqual(normalizeLearning(raw, '放在桌上真耐看，招财进宝。').expressions, ['放在桌上真耐看', '招财进宝']);
  assert.equal(normalizeLearning({}).uncertain, true);
  assert.deepEqual(normalizeLearning(raw, '', true).expressions, raw.expressions);
});

test('retrieval isolates product categories, disabled and uncertain entries; bounds context', () => {
  const row = (id, status, a) => ({ id, status, analysis: a, updatedAt: '2026-12-05', humanEdited: false });
  const records = [row('table', 'ready', analysis('曾国藩')), row('wall', 'ready', analysis('曾国藩', '挂画')), row('off', 'disabled', analysis('曾国藩')), row('review', 'review', analysis('曾国藩'))];
  const context = JSON.parse(buildLearningContext(records, { target: { name: '曾国藩摆台' } }));
  assert.deepEqual(context.examples.map(x => x.recordId), ['table']);
  assert.deepEqual(context.teamWriting, []); // already present in the only matching example
  assert.ok(context.examples[0].rules.includes('短句，顺口'));
  assert.equal(buildLearningContext(records.filter(r => r.status !== 'ready'), {}), '');
  assert.ok(buildLearningContext(Array.from({ length: 50 }, (_, i) => row(String(i), 'ready', { ...analysis('曾国藩'), expressions: ['长'.repeat(1400)] })), { target: { name: '曾国藩' } }).length <= 3200);
});

test('worker persists and deduplicates samples; archives unchecked drafts; manual changes survive restart', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'model-learning-'));
  let service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  service.capture({ source: 'voice-clone', text: '曾国藩摆台放在桌上真耐看', apiKey: 'DO-NOT-SAVE' });
  service.capture({ source: 'voice-clone', text: '曾国藩摆台 放在桌上真耐看' });
  service.capture({ source: 'copy-transfer', text: '曾国藩摆台放在桌上真耐看', draft: '模型初稿', original: '原稿' });
  let result = await service.request('list');
  assert.equal(result.total, 2);
  assert.equal(JSON.stringify(result).includes('DO-NOT-SAVE'), false);
  assert.equal(result.records.find(r => r.source === 'copy-transfer').status, 'archived');
  const id = result.records.find(r => r.source === 'voice-clone').id;
  await service.request('save', { id, analysis: analysis('人工归类') });
  await waitFor(() => service.context({ target: { name: '人工归类摆台' } }));
  await service.close();
  service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  result = await service.request('list');
  assert.equal(result.records.find(r => r.id === id).analysis.product.name, '人工归类');
  await assert.rejects(service.request('retry', { id }), /人工修订/);
  await service.request('save', { id, analysis: analysis('人工归类'), disabled: true });
  await waitFor(() => !service.context({ target: { name: '人工归类摆台' } }));
});

test('extraction yields to foreground, never overwrites human edits, and failure remains isolated', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'model-learning-worker-'));
  let calls = 0;
  let learned = 0;
  let worker;
  const service = createModelLearning({ runtimeStateDir: root, apiKey: 'fake', baseUrl: 'https://unused.invalid', timing: { idleMs: 0, cooldownMs: 0, intervalMs: 10, timeoutMs: 2000, retryMs: 10000 },
    onLearned: () => learned++,
    workerFactory: (url, options) => {
      worker = new Worker(new URL('./test-fixtures/model-learning-worker.mjs', import.meta.url), options);
      worker.on('message', message => { if (message.type === 'test-call') calls++; });
      return worker;
    },
  });
  const respond = (status = 200) => worker.postMessage({ type: 'test-response', status, analysis: analysis('曾国藩') });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  service.foreground(1);
  service.capture({ source: 'voice-transfer', text: '曾国藩摆台放在桌上真耐看' });
  let data = await service.request('list');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(calls, 0);
  service.foreground(-1);
  await waitFor(() => calls === 1);
  service.foreground(1);
  data = await waitFor(async () => { const d = await service.request('list'); return d.records[0].status === 'pending' && d; });
  assert.equal(data.records[0].attempts, 0);
  service.foreground(-1);
  await waitFor(() => calls === 2);
  const id = data.records[0].id;
  await service.request('save', { id, analysis: analysis('人工修正') });
  respond();
  await waitFor(async () => !(await service.request('list')).running);
  assert.equal((await service.request('list')).records[0].analysis.product.name, '人工修正');
  service.capture({ source: 'voice-transfer', text: '这是另一款摆台放在桌上真耐看' });
  await waitFor(() => calls === 3);
  respond(503);
  data = await waitFor(async () => { const d = await service.request('list'); return d.records.find(r => r.status === 'error') && d; });
  assert.match(data.lastError, /503/);
  assert.equal(learned, 0);
  const failed = data.records.find(row => row.status === 'error');
  await service.request('retry', { id: failed.id });
  await waitFor(() => calls === 4);
  worker.postMessage({ type: 'test-response', status: 200, analysis: { ...analysis('曾国藩'), uncertain: true } });
  await waitFor(async () => (await service.request('list')).records.some(row => row.status === 'review'));
  assert.equal(learned, 0);
  await service.request('retry', { id: failed.id });
  await waitFor(() => calls === 5);
  respond();
  await waitFor(async () => (await service.request('list')).records.some(row => row.id === failed.id && row.status === 'ready'));
  assert.equal(learned, 1);
  await service.request('list');
  assert.equal(learned, 1);
  assert.ok(service.context({ target: { name: '人工修正摆台' } }));
});


test('copy render captures before/after only on success and isolates a broken learning hook', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-copy-hook-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vocalId = 'b'.repeat(24);
  await writeFile(path.join(root, `${vocalId}_vt_vocal.wav`), 'vocal');
  const captured = [];
  let brokenHook = false;
  let brokenRender = false;
  const service = createCopyTransferService({
    uploadTempDir: root,
    voiceService: { separateForCopy: async () => ({ vocalId, endSeconds: 5, sentences: [{ text: '这款摆台放在桌上真耐看。', speaker_id: 0, begin_time: 0, end_time: 4000 }], speakers: [{ speakerId: 0, vocalId, durationSeconds: 5 }] }) },
    editText: async () => [], probeDuration: async () => 4, scheduleCleanup() {},
    exec: async (_cmd, args) => { if (brokenRender) throw new Error('render failed'); await writeFile(args.at(-1), 'output'); },
    onSubmittedCopy: sample => { if (brokenHook) throw new Error('learning failed'); captured.push(sample); },
  });
  const plan = await service.analyze({ sourceId: 'a'.repeat(24), profile: { source: { name: '摆台', usage: '摆在桌上' }, target: { name: '摆台', usage: '摆在桌上' } } });
  const body = { planId: plan.planId, revisions: plan.sentences.map(s => s.revised) };
  await service.render(body, {});
  assert.equal(captured[0].learnable, false);
  assert.equal(captured[0].original, '这款摆台放在桌上真耐看。');
  assert.equal(captured[0].draft, captured[0].text);
  await service.render({ ...body, humanConfirmed: true }, {});
  assert.equal(captured[1].learnable, false); // unversioned legacy confirmation
  assert.equal(captured[1].confirmation, 'unknown');
  brokenRender = true;
  await assert.rejects(service.render(body, {}), /render failed/);
  assert.equal(captured.length, 2);
  brokenRender = false; brokenHook = true;
  assert.ok((await service.render(body, {})).audioUrl);
});


test('retrieval never matches unrelated same-category products via JSON keys and shares cross-category theme ideas safely', () => {
  const row = (id, a) => ({ id, status: 'ready', analysis: a, updatedAt: '2026-12-05', humanEdited: false });
  const zengWall = row('zeng-wall', {
    product: { name: '曾国藩挂画', category: '挂画', theme: '曾国藩家书', material: '油画布', structure: '实木框', scenes: '书房' },
    expressions: ['挂在书房墙上大气'],
    rules: ['先讲家风故事再点题'],
    blueprint: { hook: '从日常自律切入', story: '引曾国藩家书金句', closing: '提醒自用送礼皆宜' },
    uncertain: false,
  });
  const shanshuiWall = row('shanshui-wall', {
    product: { name: '青绿山水画', category: '挂画', theme: '千里江山', material: '宣纸', structure: '装裱', scenes: '客厅' },
    expressions: ['满堂生辉'],
    rules: ['突出意境'],
    blueprint: { hook: '问客厅背景墙空不空', story: '讲靠山寓意', closing: '强调百搭' },
    uncertain: false,
  });

  // Same category (挂画) but unrelated product must NOT match in examples!
  const unrelatedCtx = buildLearningContext([zengWall], { target: { name: '招财锦鲤挂画', material: '晶瓷', structure: '铝合金框', scenes: '玄关' } });
  assert.equal(unrelatedCtx, '');

  // Same theme (曾国藩) across different category (挂画 -> 摆台): not in examples, but blueprint shared via crossCategoryIdeas.
  const crossCtx = JSON.parse(buildLearningContext([zengWall, shanshuiWall], { target: { name: '曾国藩摆台', usage: '摆在书桌' } }));
  assert.deepEqual(crossCtx.examples, []);
  assert.equal(crossCtx.crossCategoryIdeas.length, 1);
  assert.equal(crossCtx.crossCategoryIdeas[0].blueprint.hook, '从日常自律切入');

  // Playbook takes priority over fallback sample rules.
  const pbCtx = JSON.parse(buildLearningContext([zengWall], { target: { name: '曾国藩挂画' } }, {
    playbook: [{ id: 'p1', dimension: 'hook', content: '前三秒必须先点生活场景', source: 'human', enabled: true, updatedAt: '2026-12-05' }],
  }));
  assert.deepEqual(pbCtx.teamWriting, ['[hook] 前三秒必须先点生活场景']);
});

test('filters test copies, preserves wording variants, supports playbook, product merge, batch ops, delete and conflict check', async t => {
  assert.equal(isLikelyTestCopy('测试一下音色效果怎么样', 'voice-clone'), true);
  assert.equal(isLikelyTestCopy('你好，我是你的专属AI语音助手。', 'voice-clone'), true);
  assert.equal(isLikelyTestCopy('你好我先试一下这个是哪个音色啊', 'voice-clone'), true);
  assert.equal(isLikelyTestCopy('短句', 'voice-clone'), true);
  assert.equal(isLikelyTestCopy('曾国藩摆台放在书桌上天天看真耐看', 'voice-clone'), false);

  const root = await mkdtemp(path.join(tmpdir(), 'model-learning-v2-'));
  const service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });

  // Test copy is ignored; distinct wording is retained even when templates are very similar.
  service.capture({ source: 'voice-clone', text: '大家好测试一下这个声音听起来怎么样' });
  service.capture({ source: 'voice-clone', text: '曾国藩摆台放在书桌上每天看一眼心就静下来了真耐看' });
  service.capture({ source: 'voice-clone', text: '曾国藩摆台放在书桌上每天看一眼心就静下来了非常耐看' });
  service.capture({ source: 'voice-transfer', text: '八骏图挂画挂在客厅大气又有气势朋友来了都夸好看' });

  let list = await service.request('list');
  assert.equal(list.total, 3);
  const vc = list.records.find(r => r.source === 'voice-clone' && r.text.includes('非常耐看'));
  assert.ok(vc.text.includes('非常耐看'));
  assert.equal((await service.request('batch', { op: 'approve', ids: [vc.id] })).affected, 0);
  assert.equal((await service.request('list')).records.find(r => r.id === vc.id).status, 'pending');

  service.capture({ source: 'copy-transfer', learnable: false, text: '这是自动生成、未经同事确认的留存文案，只保留供日后核对版本。' });
  const archived = (await service.request('list')).records.find(r => r.status === 'archived');
  assert.equal((await service.request('batch', { op: 'retry', ids: [archived.id] })).affected, 0);
  await assert.rejects(service.request('retry', { id: archived.id }), /只有提炼失败或待确认/);
  assert.equal((await service.request('batch', { op: 'approve', ids: [archived.id] })).affected, 0);
  assert.equal((await service.request('list')).records.find(r => r.id === archived.id).status, 'archived');
  assert.equal((await service.request('save', { id: archived.id, analysis: { uncertain: false } })).status, 'review');
  await service.request('delete', { id: archived.id });


  // Optimistic lock prevents silent overwrite on stale expectedUpdatedAt.
  await service.request('save', { id: vc.id, expectedUpdatedAt: vc.updatedAt, analysis: analysis('曾国藩老别名') });
  await assert.rejects(
    service.request('save', { id: vc.id, expectedUpdatedAt: vc.updatedAt, analysis: analysis('冲突修改') }),
    /已被其他同事修改/,
  );

  // Merge product names & verify product summary.
  const vt = list.records.find(r => r.source === 'voice-transfer');
  await service.request('save', { id: vt.id, analysis: analysis('曾国藩另一个别名') });
  const merged = await service.request('merge-product', { fromNames: ['曾国藩老别名', '曾国藩另一个别名'], toName: '曾国藩摆台' });
  assert.equal(merged.updated, 2);
  list = await service.request('list', { product: '曾国藩摆台' });
  assert.equal(list.total, 2);
  assert.equal(list.products[0].name, '曾国藩摆台');

  // Playbook save/update/delete flows into context & creativeContext.
  await service.request('playbook-save', { dimension: 'hook', content: '开头直接抛出房间空荡痛点' });
  await waitFor(() => service.creativeContext('曾国藩').includes('开头直接抛出房间空荡痛点'));
  const pbList = (await service.request('list')).playbook;
  assert.equal(pbList.length, 1);
  await service.request('playbook-save', { ...pbList[0], content: '从家里真实使用场景开头', expectedUpdatedAt: pbList[0].updatedAt });
  await assert.rejects(service.request('playbook-save', { ...pbList[0], enabled: false, expectedUpdatedAt: pbList[0].updatedAt }), /已被其他同事修改/);
  await service.request('playbook-delete', { id: pbList[0].id });

  // Batch disable & delete.
  await service.request('batch', { op: 'disable', ids: [vc.id] });
  assert.equal((await service.request('list', { status: 'disabled' })).total, 1);
  await service.request('delete', { id: vc.id });
  assert.equal((await service.request('list')).total, 2);
});

test('similar product templates retain material and wording changes in pending and ready records', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-product-variants-'));
  const service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  const first = '这款曾国藩摆台采用铝合金框，摆在家里的书桌上，每天抬头就能看到。平时自己看着舒服，朋友过来做客也会多看几眼。无论是客厅还是书房都能找到合适的位置，不占地方，擦拭也很方便，送给长辈也是一份用心的心意。';
  const second = first.replace('铝合金框', '塑料框');
  assert.ok(textSimilarity(first, second) > 0.88);
  service.capture({ source: 'voice-clone', text: first });
  service.capture({ source: 'voice-clone', text: second });
  let result = await service.request('list');
  assert.equal(result.total, 2);
  for (const row of result.records) await service.request('save', { id: row.id, analysis: analysis('曾国藩摆台') });
  const third = first.replace('铝合金框', '实木框');
  service.capture({ source: 'voice-clone', text: third });
  service.capture({ source: 'voice-clone', text: third });
  result = await service.request('list');
  assert.equal(result.total, 3);
  assert.ok(result.records.some(r => r.text === third));
  assert.ok(result.records.some(r => r.text === second));
});

test('playbook synthesis shares foreground priority and single concurrency; invalid or empty output preserves learning', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-playbook-'));
  let worker;
  let calls = 0;
  const service = createModelLearning({ runtimeStateDir: root, apiKey: 'fake', baseUrl: 'https://unused.invalid',
    timing: { idleMs: 0, cooldownMs: 0, intervalMs: 10, timeoutMs: 2000 },
    workerFactory: (_url, options) => {
      worker = new Worker(new URL('./test-fixtures/model-learning-worker.mjs', import.meta.url), options);
      worker.on('message', m => { if (m.type === 'test-call') calls++; });
      return worker;
    },
  });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  const respond = (payload, status = 200) => worker.postMessage({ type: 'test-response', status, analysis: payload });
  service.foreground(1);
  for (const name of ['曾国藩', '八骏图', '山水画']) {
    service.capture({ source: 'copy-transfer', learnable: true, text: name + '摆台放在桌上真耐看' });
    const row = (await service.request('list')).records.find(r => r.status === 'pending');
    await service.request('save', { id: row.id, analysis: analysis(name) });
  }
  const status = () => service.request('playbook-synthesis-status');
  const start = (operationId, options={}) => service.request('playbook-synthesis-start',{operationId,...options});
  const finished = () => waitFor(async () => {
    const {job} = await status();
    return job.status !== 'running' && job;
  });
  const more = async prefix => {
    service.foreground(1);
    for (const n of [1,2,3]) {
      const {id} = await service.request('capture-manual',{text:prefix+n+'牡丹摆台摆在书桌上真好看'});
      await service.request('save',{id,analysis:analysis(prefix+n)});
    }
    service.foreground(-1);
  };
  await assert.rejects(service.request('playbook-synthesize'), /不支持/);
  await assert.rejects(start('busy'), /正常任务优先/);
  assert.equal(calls,0);
  service.foreground(-1);
  const [first,replay,parallel] = await Promise.all([start('first'),start('first'),start('parallel')]);
  assert.equal(first.job.id,replay.job.id);
  assert.equal(first.job.id,parallel.job.id);
  await waitFor(()=>calls===1);
  service.foreground(1);
  const interrupted = await finished();
  assert.equal(interrupted.billingState,'submitted_unknown');
  service.foreground(-1);
  await assert.rejects(start('again'), /可能已计费/);
  await assert.rejects(start('again',{acknowledgeUnknown:true,previousJobId:'wrong'}), /可能已计费/);
  await start('again',{acknowledgeUnknown:true,previousJobId:first.job.id});
  respond({items:[
    {dimension:'tone',content:'沿用同事的口语习惯',sourceIndices:[1]},
    {dimension:'hook',content:'先讲生活场景',sourceIndices:[1,2]},
  ]});
  assert.equal((await finished()).added,2);
  assert.equal((await start('first')).job.id,first.job.id);
  assert.equal((await status()).pendingCount,0);
  await assert.rejects(start('empty'),/无需重复/);
  assert.equal(calls,2);
  const initial = (await service.request('list')).playbook;
  const disabled = initial.find(p=>p.dimension==='tone');
  await service.request('playbook-save',{...disabled,enabled:false});
  await more('第一批');
  for (const invalid of [{ unexpected:'missing items' },{items:[{dimension:'tone',content:''}]},
    {items:[{dimension:'hook',content:'虚构来源',sourceIndices:[41]}]}]) {
    const prev = (await status()).job;
    await start('bad'+calls, prev?.billingState === 'submitted_unknown' ? { acknowledgeUnknown: true, previousJobId: prev.id } : {});
    respond(invalid);
    const failedJob = await finished();
    assert.match(failedJob.error,/无效/);
    assert.equal(failedJob.billingState,'submitted_unknown');
    assert.equal((await status()).pendingCount,3);
    assert.equal((await service.request('list')).playbook.length,2);
  }
  await start('none', { acknowledgeUnknown: true, previousJobId: (await status()).job.id });
  respond({items:[]});
  assert.equal((await finished()).added,0);
  assert.equal((await status()).pendingCount,0);
  await more('第二批');
  await start('incremental');
  const hook = initial.find(p=>p.dimension==='hook');
  await service.request('playbook-save',{...hook,content:'人工修订的开头要求'});
  respond({items:[
    {dimension:'tone',content:'沿用 同事的口语习惯！',sourceIndices:[1]},
    {dimension:'tone',content:'沿用同事的口语习惯吧',sourceIndices:[1]},
    {dimension:'closing',content:'结尾说得自然',sourceIndices:['1', 2, '2', 99]},
    {dimension:'closing',content:'结尾说得自然',sourceIndices:[2]},
    {dimension:'story',content:'虚构单条跳过不炸整批',sourceIndices:[999]},
  ]});
  assert.equal((await finished()).added,2);
  const rules = async () => (await service.request('list')).playbook;
  const final = await rules();
  assert.equal(final.length,4);
  assert.ok(final.some(p=>p.id===disabled.id && !p.enabled && p.disabledReason==='human'));
  assert.ok(final.some(p=>p.id===hook.id && p.content==='人工修订的开头要求' && p.source==='human'));
  assert.ok(final.some(p=>!p.enabled && p.disabledReason==='similar_pending'));
  const db = new DatabaseSync(path.join(root,'model-learning.sqlite'),{readOnly:true});
  t.after(()=>db.close());
  const closing = final.find(p=>p.dimension==='closing');
  const sources = db.prepare('SELECT sampleId FROM playbook_sources WHERE ruleId=?').all(closing.id);
  assert.equal(sources.length,2);
  await service.request('batch',{op:'disable',ids:[sources[0].sampleId]});
  assert.ok((await rules()).find(p=>p.id===closing.id).enabled);
  await service.request('delete',{id:sources[1].sampleId});
  assert.equal((await rules()).find(p=>p.id===closing.id).disabledReason,'source_invalidated');
  await service.request('batch',{op:'approve',ids:[sources[0].sampleId]});
  assert.equal((await rules()).find(p=>p.id===closing.id).enabled,false);
  await more('第三批');
  await start('html');
  worker.postMessage({type:'test-response',status:200,html:true});
  assert.match((await finished()).error,/不是有效 JSON/);
  const {job} = await start('restart',{acknowledgeUnknown:true});
  await worker.terminate();
  const recovered = await waitFor(async () => {
    try {
      const state = (await status()).job;
      return state.status==='interrupted' && state;
    } catch { return false; }
  });
  assert.equal(recovered.id,job.id);
  assert.equal(recovered.billingState,'submitted_unknown');
  await assert.rejects(start('blocked'),/可能已计费/);
  assert.equal((await rules()).length,4);
});


test('starred samples get top retrieval priority, diffPreferences remain with their own example, and manual copywriting capture works', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'model-learning-v3-'));
  const service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });

  // Capture two samples via manual copywriting endpoint, one starred with draft diff.
  const first = await service.request('capture-manual', {
    source: 'copywriting',
    text: '曾国藩桌面摆台放在书桌上天天看真耐看',
    product: { name: '曾国藩摆台', category: '摆件' },
  });
  const second = await service.request('capture-manual', {
    source: 'copywriting',
    text: '曾国藩桌面摆台放书桌不占地每天看一眼心就静了',
    draft: '这款曾国藩摆台彰显尊贵气质提升居家格调',
    product: { name: '曾国藩摆台', category: '摆件' },
    starred: true,
  });
  assert.ok(first.id && second.id);

  await service.request('save', {
    id: first.id,
    analysis: { ...analysis('曾国藩摆台', '摆台'), expressions: ['天天看真耐看'] },
  });
  await service.request('save', {
    id: second.id,
    analysis: {
      ...analysis('曾国藩摆台', '摆台'),
      expressions: ['每天看一眼心就静了'],
      diffPreferences: ['少用“彰显尊贵气质”，改成家常大白话'],
    },
  });

  // Starred filter returns only the starred record.
  const starredList = await service.request('list', { starred: '1' });
  assert.equal(starredList.total, 1);
  assert.equal(starredList.starredCount, 1);
  assert.equal(starredList.records[0].id, second.id);

  // Retrieval prioritizes starred sample first and exposes avoidAiTone.
  await waitFor(() => service.creativePreview('曾国藩摆台').starredCount === 1);
  const ctx = JSON.parse(service.creativeContext({ target: { name: '曾国藩摆台', category: '摆件' } }));
  assert.equal(ctx.examples[0].recordId, second.id);
  assert.equal(ctx.examples[0].starred, true);
  assert.ok(ctx.examples[0].diffPreferences.includes('少用“彰显尊贵气质”，改成家常大白话'));

  // Toggle star off via star action.
  const toggled = await service.request('star', { id: second.id, starred: false });
  assert.equal(toggled.starred, false);
  assert.equal((await service.request('list')).starredCount, 0);
});

test('reference provenance follows the final bounded payload and preview never records a send', () => {
  const rows = [
    { id: 'kept', status: 'ready', updatedAt: '2026-12-07', analysis: analysis('五路财神摆件') },
    { id: 'disabled', status: 'disabled', updatedAt: '2026-12-07', analysis: analysis('五路财神摆件') },
  ];
  let selection;
  const raw = buildLearningContext(rows, { target: { name: '五路财神摆件' } }, { onSelection: value => { selection = value; } });
  assert.ok(raw);
  assert.equal(raw, buildLearningContext(rows, { target: { name: '五路财神摆件' } }));
  assert.equal(selection.selectionStatus, 'matched');
  assert.deepEqual(selection.references.filter(r => r.referenceType === 'example').map(r => r.id), JSON.parse(raw).examples.map(r => r.recordId));
  assert.ok(selection.references.every(r => r.id !== 'disabled'));
  const large = rows.map(r => ({ ...r, analysis: { ...r.analysis, expressions: ['长'.repeat(4000)] } }));
  const bounded = buildLearningContext(large, { target: { name: '五路财神摆件' } }, { onSelection: value => { selection = value; } });
  assert.equal(bounded, '');
  assert.deepEqual(selection.references, []);
  buildLearningContext([], {}, { onSelection: value => { selection = value; } });
  assert.equal(selection.selectionStatus, 'no_enabled_reference');
});

test('actual reference receipts persist, deduplicate source roles per request, count tasks and exclude unconfirmed requests', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-use-'));
  let service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  service.capture({ source: 'voice-clone', text: '五路财神摆件放在桌上真耐看，放在玄关也很合适。' });
  const row = (await service.request('list')).records[0];
  await service.request('save', { id: row.id, analysis: analysis('五路财神摆件') });
  let selection;
  await waitFor(() => service.context({ target: { name: '五路财神摆件' } }, { onSelection: value => { selection = value; } }));
  service.creativePreview({ target: { name: '五路财神摆件' } });
  assert.equal((await service.request('reference-uses')).total, 0);
  service.recordReferenceUse(selection, { taskId: 'task-1', module: 'copy_transfer', stage: '局部修改', status: 'sent' });
  service.recordReferenceUse(selection, { taskId: 'task-1', module: 'copy_transfer', stage: '局部修改重试', status: 'sent' });
  service.recordReferenceUse(selection, { taskId: 'task-2', module: 'copywriting', stage: '创作', status: 'unconfirmed' });
  const stats = (await service.request('list')).records[0].referenceUsage;
  assert.equal(stats.count, 2);
  assert.equal(stats.taskCount, 1);
  const history = await service.request('reference-uses', { recordId: row.id });
  assert.equal(history.total, 3);
  assert.equal(history.records.filter(r => r.status === 'sent').length, 2);
  assert.ok(history.records.every(r => r.references.some(ref => ref.id === row.id && ref.version)));
  assert.equal((await service.request('reference-uses', { recordId: 'not-a-record' })).total, 0);
  await service.close();
  service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  assert.equal((await service.request('list')).records[0].referenceUsage.count, 2);
  assert.equal((await service.request('reference-uses')).total, 3);
  service.recordReferenceUse({ selectionStatus: 'no_match', references: [] }, {
    taskId: 'task-3', module: 'copywriting', stage: '创作', status: 'sent',
  });
  const { playbook } = await service.request('playbook-save', { dimension: 'hook', content: '先从真实房间说起' });
  const ruleId = playbook[0].id;
  service.recordReferenceUse({ selectionStatus: 'matched', references: [{ kind: 'playbook', id: ruleId }] }, {
    taskId: 'task-4', module: 'copywriting', stage: '创作', status: 'sent',
  });
  const overview = (await service.request('list', { search: '不存在的记录' })).referenceUsageOverview;
  assert.equal(overview.count, 3);
  assert.equal(overview.taskCount, 2);
  assert.deepEqual(overview.modules, [{ module: 'copy_transfer', count: 2 }, { module: 'copywriting', count: 1 }]);
  assert.deepEqual(new Set(overview.recent.map(r => r.taskId)), new Set(['task-1', 'task-4']));
  assert.equal((await service.request('list')).playbook[0].referenceUsage.count, 1);
  assert.equal((await service.request('reference-uses', { recordId: ruleId, kind: 'sample' })).total, 0);
  assert.equal((await service.request('reference-uses', { recordId: ruleId, kind: 'playbook' })).records[0].taskId, 'task-4');

});

test('reference receipt replay after a lost acknowledgement does not double count', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-replay-'));
  let worker, dropAck = true;
  const service = createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '', workerFactory: (url, options) => {
    worker = new Worker(url, options);
    const emit = worker.emit.bind(worker);
    worker.emit = (name, message, ...args) => {
      if (name === 'message' && message?.type === 'reference-use-ack' && dropAck) { dropAck = false; return true; }
      return emit(name, message, ...args);
    };
    return worker;
  } });
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  await service.request('list');
  service.recordReferenceUse({ selectionStatus: 'matched', references: [{ kind: 'sample', id: 'source-a', referenceType: 'example', title: '记录A', version: 'v1' }] }, { module: 'copywriting', taskId: 'replay-task', stage: '生成', status: 'sent' });
  assert.equal((await service.request('reference-uses')).total, 1);
  await worker.terminate();
  const recovered = await waitFor(async () => {
    try { const result = await service.request('reference-uses'); return !result.pending && result; } catch { return false; }
  });
  assert.equal(recovered.total, 1);
  assert.equal(recovered.records[0].taskId, 'replay-task');
});

test('copy transfer carries a reference receipt with its real analysis plan identifier', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-plan-receipt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vocalId = 'c'.repeat(24);
  await writeFile(path.join(root, `${vocalId}_vt_vocal.wav`), 'vocal');
  let taskId;
  const service = createCopyTransferService({ uploadTempDir: root, scheduleCleanup() {},
    voiceService: { separateForCopy: async () => ({ vocalId, endSeconds: 5, sentences: [{ text: '这款摆台放在桌上真耐看。', speaker_id: 0, begin_time: 0, end_time: 4000 }], speakers: [{ speakerId: 0, vocalId, durationSeconds: 5 }] }) },
    editText: async ({ learningTaskId, onLearningUsage }) => { taskId = learningTaskId; onLearningUsage({ id: 'receipt-a', taskId, status: 'sent', references: [] }); return []; },
  });
  const plan = await service.analyze({ sourceId: 'a'.repeat(24), profile: { source: { name: '摆台', usage: '摆在桌上' }, target: { name: '摆台', usage: '摆在桌上' } } });
  assert.equal(plan.learningUsage.taskId, plan.planId);
  assert.equal(plan.planId, taskId);
});

test('legacy baseline, bounded history, timeout acknowledgement and live source versions', async t => {
  const root = await mkdtemp(path.join(tmpdir(),'synthesis-upgrade-'));
  const db = new DatabaseSync(path.join(root,'model-learning.sqlite'));
  db.exec(`CREATE TABLE team_playbook(id TEXT PRIMARY KEY,dimension TEXT,content TEXT,source TEXT,enabled INTEGER,createdAt TEXT,updatedAt TEXT);
    INSERT INTO team_playbook VALUES('old','tone','旧的自动写法','auto',1,'2026','2026'),('off','tone','已停用写法','auto',0,'2026','2026');
    CREATE TABLE playbook_synthesis(slot INTEGER PRIMARY KEY CHECK(slot=1),id TEXT,status TEXT,startedAt TEXT,finishedAt TEXT,added INTEGER,error TEXT);
    INSERT INTO playbook_synthesis VALUES(1,'prior','completed','2026','2026',2,'');
    CREATE TABLE samples(id TEXT PRIMARY KEY, source TEXT,text TEXT,metadata TEXT,analysis TEXT,status TEXT,humanEdited INTEGER DEFAULT 0,
      attempts INTEGER DEFAULT 0,nextAttempt INTEGER DEFAULT 0,error TEXT DEFAULT '',createdAt TEXT,updatedAt TEXT);`);
  const put = db.prepare("INSERT INTO samples(id,source,text,metadata,analysis,status,createdAt,updatedAt) VALUES(?,'copywriting',?,'{}',?,'ready','2026','2026')");
  for (let i=0;i<41;i++) put.run('id'+i,'牡丹摆台'+i,JSON.stringify(analysis('牡丹'+i)));
  let worker;
  const calls = [];
  const service = createModelLearning({runtimeStateDir:root,apiKey:'fake',timing:{idleMs:0,cooldownMs:0,timeoutMs:450},
    workerFactory:(_,options)=>{
      worker = new Worker(new URL('./test-fixtures/model-learning-worker.mjs',import.meta.url),options);
      worker.on('message',m=>{ if (m.type==='test-call') calls.push(JSON.parse(JSON.parse(m.input).input[1].content[0].text)); });
      return worker;
    }});
  t.after(async()=>{await service.close();db.close();await rm(root,{recursive:true,force:true});});
  const state = () => service.request('playbook-synthesis-status');
  const start = (operationId,acknowledgeUnknown=false) => service.request('playbook-synthesis-start',{operationId,acknowledgeUnknown});
  const revise = (i,rule) => service.request('save',{id:'id'+i,analysis:{...analysis('牡丹'+i),rules:[rule]}});
  assert.equal((await state()).job.id,'prior');
  assert.equal(db.prepare("SELECT count(*) n FROM synthesis_versions WHERE state='baseline'").get().n,41);
  const initial = (await service.request('list')).playbook;
  assert.equal(initial.find(p=>p.id==='off').disabledReason,'human');
  assert.equal(initial.find(p=>p.id==='old').enabled,true);
  await service.request('star',{id:'id0',starred:true});
  for (let i=0;i<41;i++) {
    if (i<3) {
      assert.equal((await state()).pendingCount,i);
      await assert.rejects(start('low'+i),/无需重复|还差/);
      assert.equal(calls.length,0);
    }
    await revise(i,'口语写法'+i);
  }
  assert.equal((await state()).pendingCount,41);
  const add = db.prepare("INSERT INTO playbook_synthesis(id,operationId,status,billingState,startedAt) VALUES(?,?,'completed','completed','2026')");
  for (let i=0;i<49;i++) add.run('past'+i,'op'+i);
  await start('timeout');
  await waitFor(async()=> (await state()).job.status==='failed');
  assert.equal((await state()).job.billingState,'submitted_unknown');
  assert.equal(db.prepare('SELECT count(*) n FROM playbook_synthesis').get().n,50);
  assert.equal(calls.length,1);
  assert.equal(calls[0].samples.length,40);
  await assert.rejects(start('denied'),/可能已计费/);
  await start('confirmed',true);
  await waitFor(()=>calls.length===2);
  const [first,second] = calls[1].samples.map(s=>Number(s.rules[0].replace('口语写法','')));
  await revise(first,'归纳期间新改的内容');
  worker.postMessage({type:'test-response',status:200,analysis:{items:[
    {dimension:'tone',content:'过时的归纳依据',sourceIndices:[1]},
    {dimension:'tone',content:'用家常场景收尾',sourceIndices:[1,2]},
  ]}});
  await waitFor(async()=> (await state()).job.status==='completed');
  assert.equal((await state()).pendingCount,2);
  assert.equal(db.prepare('SELECT count(*) n FROM playbook_sources').get().n,1);
  assert.match(service.creativeContext('牡丹摆台'),/用家常场景收尾/);
  assert.doesNotMatch(service.creativeContext('牡丹摆台'),/过时的归纳依据/);
  await revise(second,'只用口语开场');
  assert.doesNotMatch(service.creativeContext('牡丹摆台'),/用家常场景收尾/);
  assert.match(service.creativeContext('牡丹摆台'),/旧的自动写法/);
  await start('consume');
  worker.postMessage({type:'test-response',status:200,analysis:{items:[]}});
  await waitFor(async()=> (await state()).job.status==='completed');
  for(let i=0;i<41;i++) await revise(i,'新一轮写法'+i);
  await start('forty');
  worker.postMessage({type:'test-response',status:200,analysis:{items:[]}});
  await waitFor(async()=> (await state()).job.status==='completed');
  assert.equal((await state()).pendingCount,1);
  await assert.rejects(start('last'),/还差 2/);
  assert.equal(calls.length,4);
});

test('learning days use Beijing dates, ignore drafts and survive filters, deletion and restart', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'learning-days-'));
  const start = () => createModelLearning({ runtimeStateDir: root, apiKey: '', baseUrl: '' });
  let service = start();
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }); });
  service.capture({ source: 'copy-transfer', text: '山水挂画放在客厅真好看', draft: '初稿', original: '原稿' });
  assert.equal((await service.request('list')).learningDays, 0);
  service.capture({ source: 'voice-clone', text: '曾国藩摆台放在桌上真耐看' });
  const first = await service.request('list');
  assert.equal(first.learningDays, 1);
  assert.equal(first.learningStartedAt, first.records.find(row => row.source === 'voice-clone').createdAt);
  assert.ok(Number.isFinite(first.serverTimeMs));
  const id = first.records.find(row => row.source === 'voice-clone').id;
  await service.close();
  const db = new DatabaseSync(path.join(root, 'model-learning.sqlite'));
  db.exec("DROP TABLE learning_start; CREATE TABLE learning_start(id INTEGER PRIMARY KEY, day TEXT NOT NULL); INSERT INTO learning_start VALUES(1, date('now', '+8 hours', '-2 days')); UPDATE samples SET createdAt=strftime('%Y-%m-%dT16:01:00Z','now','+8 hours','-3 days') WHERE status <> 'archived'");
  db.close();
  service = start();
  const filtered = await service.request('list', { status: 'error' });
  assert.equal(filtered.total, 0);
  assert.equal(filtered.learningDays, 3);
  assert.ok(filtered.learningStartedAt.endsWith('T16:01:00Z'));
  await service.request('delete', { id });
  await service.close();
  service = start();
  const restored = await service.request('list');
  assert.equal(restored.learningDays, 3);
  assert.equal(restored.learningStartedAt, filtered.learningStartedAt);
});
