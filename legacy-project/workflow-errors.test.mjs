import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspectCopyEditResponse } from './copy-edit-response.mjs';
import { createUsageStatsService } from './usage-stats.mjs';
import { retainMediaFiles, scheduleProtectedCleanup, removeMediaWhenUnused } from './media-lifetime.mjs';
import { createVoiceTransferService } from './voice-transfer.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 100; i++) { if (fn()) return; await wait(5); }
  throw new Error('等待清理超时');
}

test('edit responses accept actual JSON variants and reject truncation or unsafe patches', () => {
  const sentences = [{ text: '挂在墙上，真好看。' }];
  const edits = [{ index: 0, patches: [{ from: '挂在墙上', to: '摆在桌上' }] }];
  const inspect = (content, finish_reason = 'stop') => inspectCopyEditResponse({ id: 'request-1', choices: [{ finish_reason, message: { content } }] }, sentences, 2);
  for (const raw of [JSON.stringify({ edits }), '```json\n' + JSON.stringify({ edits }) + '\n```', '修改如下：' + JSON.stringify(edits)]) {
    assert.deepEqual(inspect(raw).edits, edits);
  }
  assert.deepEqual(inspect('{"edits":[]}').edits, []);
  assert.equal(inspect(JSON.stringify({ edits }), 'length').diagnostic.code, 'model_output_truncated');
  assert.equal(inspect('').diagnostic.code, 'model_output_empty');
  assert.equal(inspect('{"text":"直接给全文"}').edits, null);
  const invalid = inspect('{"edits":[{"index":0,"patches":[{"from":"不存在","to":"替换"}]}]}');
  assert.equal(invalid.edits, null);
  assert.equal(invalid.diagnostic.code, 'model_edit_invalid');
  assert.equal(invalid.diagnostic.attempt, 2);
});

test('error history migrates additively, corrects misleading 502 groups and retains safe diagnostics', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ai_error_logs (
    id INTEGER PRIMARY KEY,created_at INTEGER,created_date TEXT,module TEXT,provider TEXT,model TEXT,stage TEXT,http_status INTEGER,error_signature TEXT,error_message TEXT
  ); INSERT INTO ai_error_logs VALUES(1,1796482800000,'2026-12-05','copy_transfer','deepseek','deepseek-flash','edit',502,'上游网关临时故障 (HTTP 502)','模型未返回可核验的修改列表，请重试');`);
  const stats = createUsageStatsService({ getDb: () => db, minDate: null });
  stats.recordError({ createdAt: 1796482801000, module: 'creative_reverse', httpStatus: 404,
    message: 'Error while connecting: https://media.example.com/secret/video.mp4?token=private status code: 404 Request id: req-123',
    diagnostic: { apiKey: 'secret', code: 'resource_fetch', attempt: 1 },
  });
  const report = stats.getErrorStats({ range: 'custom', from: '2026-12-05', to: '2026-12-05' });
  assert.equal(report.summary.totalErrors, 2);
  assert.equal(report.topSignatures.reduce((n, group) => n + group.occurrences.length, 0), 2);
  assert.ok(report.topSignatures.some(r => r.signature === '模型修改列表格式或校验异常'));
  const resource = report.recentErrors.find(r => r.httpStatus === 404);
  assert.equal(resource.signature, '请求资源不存在 (404)');
  assert.equal(resource.diagnostic.resourceHost, 'media.example.com');
  assert.equal(resource.diagnostic.requestId, 'req-123');
  assert.equal(JSON.stringify(resource).includes('token=private'), false);
  assert.equal(JSON.stringify(resource).includes('apiKey'), false);
  assert.equal(db.prepare('SELECT count(*) n FROM ai_error_logs').get().n, 2);
  db.close();
});

test('cleanup waits for overlapping users and explicit cleanup does not interrupt active work', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protected-media-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'source');
  await writeFile(file, 'source');
  const first = retainMediaFiles([file]);
  const second = retainMediaFiles([file]);
  scheduleProtectedCleanup(file, 5);
  await wait(20);
  assert.ok(existsSync(file));
  await removeMediaWhenUnused(file);
  first(); first();
  await wait(10);
  assert.ok(existsSync(file));
  second();
  await until(() => !existsSync(file));
});

test('normal expiry remains bounded and release refreshes the retention period', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'media-expiry-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'source');
  await writeFile(file, 'source');
  const release = retainMediaFiles([file]);
  scheduleProtectedCleanup(file, 40);
  await wait(55);
  release();
  await wait(10);
  assert.ok(existsSync(file));
  await until(() => !existsSync(file));
});

test('voice services hold the real source/vocal paths while awaiting asynchronous work', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-leases-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [method, suffix, field] of [['separateVocal', '_vt_source', 'sourceId'], ['synthesizeMp3', '_vt_vocal.wav', 'vocalId']]) {
    const id = 'a'.repeat(24);
    const file = path.join(dir, id + suffix);
    await writeFile(file, 'media');
    let ready;
    const started = new Promise(r => { ready = r; });
    let stop;
    const gate = new Promise((_r, reject) => { stop = () => reject(new Error('test stop')); });
    const service = createVoiceTransferService({ uploadTempDir: dir, getConfig: () => ({ mediaKey: 'fake', aliyunApiKey: 'fake' }), ensureTools: () => { ready(); return gate; } });
    const pending = assert.rejects(service[method]({ [field]: id, text: '测试文案' }), /test stop/);
    await started;
    await removeMediaWhenUnused(file);
    assert.ok(existsSync(file));
    stop();
    await pending;
    await until(() => !existsSync(file));
  }
});

test('voice deployment polling has a separate budget and reuses the enrolled voice after a pending result', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-readiness-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vocalId = 'b'.repeat(24);
  await writeFile(path.join(dir, `${vocalId}_vt_vocal.wav`), 'vocal');
  let creates = 0;
  let calls = 0;
  let mode = 'mixed';
  const preparing = [];
  const service = createVoiceTransferService({
    uploadTempDir: dir, getConfig: () => ({ aliyunApiKey: 'fake' }), ensureTools: async () => {},
    voiceDeployMaxAttempts: 3, sleepImpl: async () => {},
    exec: async (_cmd, args) => { await writeFile(args.at(-1), 'mp3'); },
    aliyunVoiceService: {
      create: async () => { creates++; return { output: { voice_id: 'cached-voice' }, engineModel: 'qwen-audio-3.1-tts-plus' }; },
      synthesize: async () => {
        calls++;
        if (mode === 'mixed' && calls === 1) throw Object.assign(new Error('service unavailable'), { statusCode: 503 });
        if (mode === 'pending' || (mode === 'mixed' && calls <= 3)) throw Object.assign(new Error('音色正在准备中'), { statusCode: 409 });
        return Buffer.from('wav');
      },
    },
  });
  const body = { vocalId, text: '这款摆台放在桌上真耐看', onVoicePreparing: n => preparing.push(n) };
  assert.ok((await service.synthesizeMp3(body, {})).audioUrl);
  assert.equal(calls, 4);
  assert.deepEqual(preparing, [1, 2]);
  assert.equal(creates, 1);
  mode = 'pending';
  await assert.rejects(service.synthesizeMp3(body, {}), error => error.statusCode === 409 && error.diagnostic.code === 'voice_deploy_pending');
  mode = 'ready';
  assert.ok((await service.synthesizeMp3(body, {})).audioUrl);
  assert.equal(creates, 1);
});

test('diagnostic export can include more faults than the dashboard preview without changing its default', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db, minDate: null });
  const createdAt = Date.parse('2026-12-05T12:00:00+08:00');
  for (let i = 0; i < 65; i++) stats.recordError({ createdAt: createdAt + i, module: 'copy_transfer', message: '模型未返回可核验的修改列表' });
  const params = { range: 'custom', from: '2026-12-05', to: '2026-12-05' };
  assert.equal(stats.getErrorStats(params).recentErrors.length, 50);
  const exported = stats.getErrorStats({ ...params, recentLimit: 10000, signatureLimit: 500 });
  assert.equal(exported.summary.totalErrors, 65);
  assert.equal(exported.recentErrors.length, 65);
  db.close();
});
