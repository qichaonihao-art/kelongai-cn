import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCreativeOpeningStore } from './creative-opening-store.mjs';
import {
  createCreativeOpeningCollector,
  isEligibleCandidateText,
  openingSimilarity,
} from './creative-opening-collector.mjs';

test('local filter rejects short/test copy and computes similarity accurately', () => {
  assert.equal(isEligibleCandidateText('你好测试一下'), false);
  assert.equal(isEligibleCandidateText('太短了'), false);
  assert.equal(isEligibleCandidateText('告诉大家一个秘密，今年没有大年三十，家里客厅一定要摆上这款五路财神摆件。'), true);
  assert.ok(openingSimilarity('告诉大家一个秘密，今年没有大年三十', '告诉大家一个秘密，今年没有大年三十！') > 0.95);
});

test('auto collector saves high-score opening, merges semantic duplicates, and respects deleted ignore list', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'opening-collector-'));
  try {
    let openings = [];
    let callCount = 0;
    const collector = createCreativeOpeningCollector({
      runtimeStateDir: dir,
      getApiKey: () => 'test-key',
      loadOpenings: async () => openings,
      mutateOpenings: async (change) => {
        const update = await change(openings);
        if (update.openings) openings = update.openings;
        return update.result;
      },
      createOpeningItem: (input) => ({ id: `op_${openings.length + 1}`, ...input, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
      fetchImpl: async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Response(JSON.stringify({
            output_text: JSON.stringify({
              worthSaving: true,
              score: 5,
              duplicateOf: '',
              openingText: '告诉大家一个秘密，今年没有大年三十，往后的四年里都没有。',
              templateText: '告诉大家一个秘密，今年没有大年三十，家里客厅一定要备上这款【产品】。',
              hookType: '时令悬念',
              scene: '客厅',
              paintingName: '五路财神摆件',
              reasonAnalysis: '利用今年无大年三十的稀缺时令话题制造好奇心，强钩子吸睛。',
              tags: ['时令', '悬念', '过年'],
            }),
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          output_text: JSON.stringify({
            worthSaving: false,
            score: 2,
            duplicateOf: 'op_1',
            openingText: '偷偷告诉你个事，今年没有大年三十，后面四年也都没有。',
          }),
        }), { status: 200 });
      },
    });

    // 1. Capture and save high-score opening
    const cap1 = await collector.capture({
      text: '告诉大家一个秘密，今年没有大年三十，往后的四年里都没有。家里客厅摆上这款五路财神摆件，高清晶瓷画面特别显档次。',
      sourceModule: 'copy_transfer',
      videoUrl: 'https://v.douyin.com/test1',
    });
    assert.equal(cap1.queued, true);
    const res1 = await collector.processOne();
    assert.equal(res1.action, 'saved');
    assert.equal(openings.length, 1);
    assert.equal(openings[0].source, 'auto');
    assert.equal(openings[0].reuseCount, 1);
    assert.ok(openings[0].sourceFullText.includes('五路财神摆件'));

    // 2. Semantic duplicate merges into op_1 and increments reuseCount
    const cap2 = await collector.capture({
      text: '偷偷告诉你个事，今年没有大年三十，后面四年也都没有。玄关放这个玉葫芦摆台，寓意八方来财。',
      sourceModule: 'online_extract',
    });
    assert.equal(cap2.queued, true);
    const res2 = await collector.processOne();
    assert.equal(res2.action, 'merged_duplicate');
    assert.equal(openings.length, 1);
    assert.equal(openings[0].reuseCount, 2);

    // 3. Deleting an auto opening adds it to ignore list so it is never re-collected
    const deleted = openings[0];
    openings = [];
    await collector.recordDeletedOpening(deleted);
    const cap3 = await collector.capture({
      text: deleted.sourceFullText,
      sourceModule: 'voice_clone',
    });
    assert.equal(cap3.queued, false);
    assert.equal(cap3.reason, 'ignored');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const candidateText = '进门第一眼就看到空墙，这三个小细节，常常决定客人对你家的第一印象。';
const otherText = '床头朝西的朋友看过来，今天分享一个容易被忽略的小讲究，挂画之前先看看。';
const nearbyText = '阳台上的物件越摆越多？把这一步做对了，客厅旁边的小空间也能舒服又通透。';
const collected = { worthSaving: true, score: 5, openingText: candidateText };
const modelResponse = result => Response.json({ output_text: JSON.stringify(result) });

async function fixture(t) {
  const runtimeStateDir = await mkdtemp(path.join(tmpdir(), 'opening-collector-recovery-'));
  t.after(() => rm(runtimeStateDir, { recursive: true, force: true }));
  const stateFile = path.join(runtimeStateDir, 'creative-opening-collector.json');
  const store = createCreativeOpeningStore({
    file: path.join(runtimeStateDir, 'creative-opening-library.json'),
    sanitize: item => ({ ...item, createdAt: item.createdAt || new Date().toISOString() }),
  });
  let id = 0;
  const create = (options = {}) => createCreativeOpeningCollector({
    runtimeStateDir,
    loadOpenings: async () => (await store.load()).openings,
    mutateOpenings: store.mutate,
    createOpeningItem: input => ({ id: `auto-${++id}`, ...input }),
    getApiKey: () => 'test-key',
    fetchImpl: async () => modelResponse(collected),
    timing: { retryBaseMs: 0 },
    ...options,
  });
  return { create, store, stateFile };
}

test('rate limit remains queued after restart and Retry-After delays the next attempt', async t => {
  const { create, store, stateFile } = await fixture(t);
  const first = create({ fetchImpl: async () => new Response(null, { status: 429, headers: { 'Retry-After': '15' } }) });
  await first.capture({ text: candidateText });
  const retry = await first.processOne();
  assert.equal(retry.reason, 'retry_scheduled');
  assert.ok(retry.retryAt >= Date.now() + 14000);

  const restarted = create();
  assert.equal((await restarted.processOne()).reason, 'waiting_retry');
  const state = JSON.parse(await readFile(stateFile));
  assert.equal(state.queue[0].attempts, 1);
  state.queue[0].retryAt = 0;
  await writeFile(stateFile, JSON.stringify(state));

  assert.equal((await create().processOne()).action, 'saved');
  assert.equal((await store.load()).openings.length, 1);
  assert.equal((await create().processOne()).reason, 'empty');
});

test('an in-flight candidate stays durable and concurrent startup capture preserves both candidates', async t => {
  const { create, stateFile } = await fixture(t);
  await create().capture({ text: candidateText });
  const startup = create();
  const captures = await Promise.all([startup.capture({ text: otherText }), startup.capture({ text: nearbyText })]);
  assert.deepEqual(captures.map(result => result.queued), [true, true]);

  const entered = Promise.withResolvers();
  const pendingModel = Promise.withResolvers();
  const worker = create({ fetchImpl: () => { entered.resolve(); return pendingModel.promise; } });
  const active = worker.processOne();
  try {
    await entered.promise;
    assert.equal((await worker.processOne()).reason, 'busy');
    const state = JSON.parse(await readFile(stateFile));
    assert.equal(state.queue[0].text, candidateText);
    assert.equal(state.queue.length, 3);
    const recovered = await fixture(t);
    await writeFile(recovered.stateFile, JSON.stringify(state));
    let recoveredText;
    const restarted = recovered.create({ fetchImpl: async (_url, request) => {
      const input = JSON.parse(request.body).input[1].content[0].text;
      recoveredText = JSON.parse(input).fullText;
      return modelResponse(collected);
    } });
    assert.equal((await restarted.processOne()).action, 'saved');
    assert.equal(recoveredText, candidateText);
    assert.equal(restarted.getStatus().queued, 2);
  } finally {
    pendingModel.resolve(modelResponse(collected));
    assert.equal((await active).action, 'saved');
  }
  const restarted = create();
  await restarted.processOne();
  assert.equal(restarted.getStatus().queued, 1);
});

test('full queue reports rejection and exhausted retries leave a durable failure record', async t => {
  const { create, stateFile } = await fixture(t);
  const worker = create({
    timing: { maxQueue: 1, maxAttempts: 2, retryBaseMs: 0 },
    fetchImpl: async () => { throw new DOMException('超时', 'TimeoutError'); },
  });
  await worker.capture({ text: candidateText });
  assert.deepEqual(await worker.capture({ text: otherText }), { queued: false, reason: 'queue_full' });
  assert.equal((await worker.processOne()).reason, 'retry_scheduled');
  assert.equal((await worker.processOne()).reason, 'failed');
  const state = JSON.parse(await readFile(stateFile));
  assert.equal(state.queue.length, 0);
  assert.equal(state.overflowCount, 1);
  assert.equal(state.failed[0].attempts, 2);
  assert.equal(state.failed[0].text, candidateText);
  assert.match(state.failed[0].lastError, /超时/);
});

test('automatic commit keeps manual add, edit and delete during inference', async t => {
  const { create, store } = await fixture(t);
  await store.mutate(() => ({ openings: [
    { id: 'manual-edit', openingText: otherText },
    { id: 'manual-delete', openingText: nearbyText },
  ] }));
  const entered = Promise.withResolvers();
  const pendingModel = Promise.withResolvers();
  const worker = create({ fetchImpl: () => { entered.resolve(); return pendingModel.promise; } });
  await worker.capture({ text: candidateText, sourceModule: 'online_extract' });
  const active = worker.processOne();
  try {
    await entered.promise;
    await worker.capture({ text: candidateText, sourceModule: 'copy_transfer', videoUrl: 'https://example.com/source' });
    await Promise.all([
      store.mutate(openings => ({ openings: [...openings, { id: 'manual-add', openingText: '新加入的人工精选开头' }] })),
      store.mutate(openings => ({
        openings: openings.map(item => item.id === 'manual-edit' ? { ...item, openingText: '同事修改后的开头' } : item),
      })),
      store.mutate(openings => ({ openings: openings.filter(item => item.id !== 'manual-delete') })),
    ]);
  } finally {
    pendingModel.resolve(modelResponse(collected));
    assert.equal((await active).action, 'saved');
  }
  const { openings } = await store.load();
  assert.deepEqual(new Set(openings.map(item => item.id)), new Set(['auto-1', 'manual-add', 'manual-edit']));
  assert.equal(openings.find(item => item.id === 'manual-edit').openingText, '同事修改后的开头');
  const automatic = openings.find(item => item.id === 'auto-1');
  assert.equal(automatic.sourceModule, 'copy_transfer');
  assert.equal(automatic.videoUrl, 'https://example.com/source');
});

test('an incomplete model result is retried without discarding the candidate', async t => {
  const { create } = await fixture(t);
  const worker = create({ fetchImpl: async () => modelResponse({ error: '模型没有给出评分' }) });
  await worker.capture({ text: candidateText });
  assert.equal((await worker.processOne()).reason, 'retry_scheduled');
  assert.equal(worker.getStatus().queued, 1);
  assert.equal((await create().processOne()).action, 'saved');
});

test('restart after library commit recovers without another model call or duplicate write', async t => {
  const { create, store } = await fixture(t);
  const first = create({ mutateOpenings: async (change, id) => {
    const result = await store.mutate(change, id);
    if (id) throw new Error('测试：文库已写入，队列确认前中断');
    return result;
  } });
  await first.capture({ text: candidateText });
  assert.equal((await first.processOne()).reason, 'retry_scheduled');
  const restarted = create({ fetchImpl: async () => assert.fail('模型结果已经保存，不应重跑') });
  assert.equal((await restarted.processOne()).action, 'already_committed');
  assert.equal((await store.load()).openings.length, 1);
  assert.equal(restarted.getStatus().queued, 0);
});
