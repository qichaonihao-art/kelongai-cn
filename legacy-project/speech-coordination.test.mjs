import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createRenderQueue, createSpeechCoordinator, speechLog } from './speech-coordination.mjs';
import { createVoiceTransferService } from './voice-transfer.mjs';

test('healthy overlap is unpaced, limited traffic alternates, solo work immediately recovers', async () => {
  const events = [];
  const c = createSpeechCoordinator({ record: e => events.push(e), gapMs: 5 });
  const order = [];
  await c.scope('asr', 'copy', async () => {
    const copy = c.current();
    await c.request('submit', async () => {});
    const blocked = Promise.withResolvers();
    const started = Promise.withResolvers();
    const editor = c.scope('asr', 'editor', async () => {
      await c.request('submit', async () => {});
      await assert.rejects(c.request('query', async () => { throw Object.assign(new Error('limited'), { statusCode: 429 }); }));
      started.resolve();
      await blocked.promise;
      await c.request('query', async () => order.push('editor'));
    });
    await started.promise;
    assert.equal(c.current(), copy);
    const requests = [1, 2].map(() => c.request('query', async () => order.push('copy')));
    blocked.resolve();
    await Promise.all([...requests, editor]);
    await c.request('submit', async () => {});
  });
  assert.deepEqual(order, ['copy', 'editor', 'copy']);
  assert.equal(events[0].overlap, false);
  assert.equal(events[1].paced, false);
  assert.equal(events[2].avoidance, true);
  assert.equal(events.at(-1).paced, false);
});

test('two slow responses only affect the overlapping resource', async () => {
  let now = 0;
  const events = [];
  const c = createSpeechCoordinator({ now: () => now, record: e => events.push(e) });
  await c.scope('asr', 'copy', () => c.scope('asr', 'editor', async () => {
    for (let i = 0; i < 2; i++) await c.request('query', async () => { now += 5000; });
    await c.scope('voice', 'copy', () => c.request('create', async () => {}));
    now += 16000;
    await c.request('query', async () => {});
  }));
  assert.deepEqual(events.map(e => e.avoidance), [false, true, false, false]);
});

for (const timeout of [false, true]) test('deployment releases render slot and ' + (timeout ? 'expires at five minutes' : 'resumes without recloning'), async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'copy-coordination-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vocalId = 'b'.repeat(24);
  await writeFile(path.join(dir, vocalId + '_vt_vocal.wav'), 'vocal');
  const schedule = createRenderQueue();
  const c = createSpeechCoordinator();
  const events = [];
  let now = 0, creates = 0;
  const service = createVoiceTransferService({
    uploadTempDir: dir, getConfig: () => ({ aliyunApiKey: 'mock' }), ensureTools: async () => {},
    deploymentContext: c.current, voiceDeployTimeoutMs: 300000, deployNow: () => now,
    sleepImpl: async ms => { await tick(); now += ms; },
    exec: async (_cmd, args) => writeFile(args.at(-1), 'mp3'),
    aliyunVoiceService: {
      create: async () => { creates++; return { output: { voice_id: 'test' } }; },
      synthesize: async ({ beforeSpeech }) => {
        if (timeout || now < 90000) throw Object.assign(new Error('DEPLOYING'), { statusCode: 409 });
        await beforeSpeech();
        events.push('tts');
        return Buffer.from('wav');
      },
    },
  });
  const first = schedule(slot => c.scope('voice', 'copy', () => service.synthesizeMp3({ vocalId, text: '测试' }, {}),
    { ...slot, record: e => events.push(e.status) }));
  const second = schedule(async () => { assert.equal(now, 60000); events.push('second'); });
  if (timeout) {
    await assert.rejects(first, e => e.diagnostic.code === 'voice_deploy_pending');
    assert.equal(now, 300000);
    assert.deepEqual(events, ['background', 'second', 'timeout']);
  } else {
    await first;
    assert.deepEqual(events, ['background', 'second', 'ready', 'tts']);
  }
  await second;
  assert.equal(creates, 1);
  await schedule(async () => events.push('next'));
});

test('diagnostics use the requested Beijing date range', () => {
  const db = new DatabaseSync(':memory:');
  const log = speechLog(() => db);
  log.record({ source: 'copy', action: 'query' });
  assert.equal(log.read({ from: '2000-01-01', to: '2000-01-02' }).events.length, 0);
  assert.equal(log.read({ from: '2000-01-01', to: '2100-01-01' }).events[0].source, 'copy');
  db.close();
});

test('high volume polling cannot evict a subtitle outcome from the export', () => {
  const db = new DatabaseSync(':memory:');
  const log = speechLog(() => db);
  log.record({ action: 'alignment', status: 'ok', fallbackCode: '45000006' });
  for (let i = 0; i < 2001; i++) log.record({ action: 'query', status: 'ok', paced: false, avoidance: false });
  const result = log.read({ from: '2000-01-01', to: '2100-01-01' });
  assert.ok(result.truncated);
  assert.equal(result.events.length, 2000);
  assert.ok(result.events.some(e => e.action === 'alignment' && e.fallbackCode === '45000006'));
  db.close();
});

test('recordHealthy: false suppresses routine query events but records slow, failed, or overlapping queries', async () => {
  let now = 1000;
  const events = [];
  const c = createSpeechCoordinator({ now: () => now, record: e => events.push(e) });
  await c.scope('volc_asr', 'editor', async () => {
    await c.request('submit', async () => { now += 100; });
    await c.request('query', async () => { now += 80; }, { recordHealthy: false });
    await c.request('query', async () => { now += 5200; }, { recordHealthy: false });
    await assert.rejects(
      c.request('query', async () => { throw Object.assign(new Error('rate limit'), { statusCode: 429 }); }, { recordHealthy: false })
    );
  });
  assert.equal(events.length, 3);
  assert.equal(events[0].action, 'submit');
  assert.equal(events[1].action, 'query');
  assert.equal(events[1].ms, 5200);
  assert.equal(events[2].action, 'query');
  assert.equal(events[2].status, 'limited');
});

test('per-resource concurrency slots and startGapMs pace same-source editor traffic', async () => {
  const events = [];
  const c = createSpeechCoordinator({
    record: e => events.push(e),
    limits: { volc_asr: { maxConcurrent: 2, startGapMs: 30 } },
  });
  let running = 0;
  let peak = 0;
  const starts = [];
  const scopes = [];
  const runJob = (id) => c.scope('volc_asr', 'editor', async () => {
    running++;
    peak = Math.max(peak, running);
    starts.push({ id, at: Date.now() });
    scopes.push({ id, waitMs: c.current().waitMs, paced: c.current().paced, overlap: c.current().overlap });
    await c.request('submit', async () => {});
    await new Promise(r => setTimeout(r, 80));
    running--;
  }, { job: id });

  await Promise.all([runJob('job-1'), runJob('job-2'), runJob('job-3'), runJob('job-4')]);
  assert.equal(peak, 2);
  assert.ok(starts[1].at - starts[0].at >= 20, 'second start should be paced by startGapMs');
  assert.ok(scopes.some(s => s.paced && s.waitMs > 0), 'queued requests should report paced and waitMs > 0');
  assert.ok(scopes.every(s => s.overlap), 'concurrent same-source requests should report overlap');
  assert.ok(events.some(e => e.action === 'submit' && e.overlap === true));
});

test('queued scope fails fast if deadlineAt expires while waiting for a slot', async () => {
  const c = createSpeechCoordinator({
    limits: { volc_asr: { maxConcurrent: 1, startGapMs: 0 } },
  });
  const release = Promise.withResolvers();
  const holder = c.scope('volc_asr', 'editor', async () => {
    await release.promise;
  });
  await assert.rejects(
    c.scope('volc_asr', 'editor', async () => {}, { deadlineAt: Date.now() + 25 }),
    err => err?.name === 'TimeoutError' && /并发槽位超时/.test(err.message)
  );
  release.resolve();
  await holder;
});
