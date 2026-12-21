import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Worker } from 'node:worker_threads';
import { createInsightsStore, beijingDay, insightRange } from './usage-insights-store.mjs';
import { classifyInsightRoute, createUsageInsights } from './usage-insights.mjs';

const reviewContext = { existingCapability: '已有阶段进度与失败重试', gap: '当前结果关联情况待核查', missingEvidence: '需核对任务最终产物与阶段记录' };
const day = '2026-12-05', base = Date.parse(day + 'T10:00:00+08:00');
let seq = 0;
function emit(store, kind, data, at = base, module = 'copy_transfer') { store.ingest({ id: 'event-' + (++seq), at, module, kind, data }); }
async function until(fn) { for (let i = 0; i < 250; i++) { const r = await fn(); if (r) return r; await new Promise(r => setTimeout(r, 10)); } throw new Error('等待使用洞察超时'); }

test('dates use Beijing boundaries and only business routes are observed', () => {
  assert.equal(beijingDay(Date.parse('2026-12-04T16:00:00Z')), day);
  assert.equal(insightRange(day, day).start, Date.parse('2026-12-04T16:00:00Z'));
  assert.throws(() => insightRange('bad', day));
  assert.equal(classifyInsightRoute('/api/usage-stats'), null);
  assert.equal(classifyInsightRoute('/api/model-learning/save'), null);
  assert.equal(classifyInsightRoute('/api/voice-transfer/cleanup'), null);
  assert.equal(classifyInsightRoute('/api/tts/aliyun').terminal, true);
  assert.deepEqual(classifyInsightRoute('/api/local-editor/subtitle-correct'), { module: 'subtitle_correction', terminal: true });
});

test('deduplication, resource aliases and final outcomes distinguish operations from whole workflows', () => {
  const store = createInsightsStore(':memory:');
  try {
    emit(store, 'start', { operation: 'upload', stage: 'upload' });
    emit(store, 'link', { operation: 'upload', aliases: ['source-1'] });
    emit(store, 'finish', { operation: 'upload', status: 'succeeded' }, base + 10);
    emit(store, 'start', { operation: 'analysis', stage: 'analysis', queued: true }, base + 20);
    emit(store, 'link', { operation: 'analysis', aliases: ['source-1', 'plan-1'] });
    emit(store, 'running', { operation: 'analysis' }, base + 120);
    emit(store, 'stage', { operation: 'analysis', stage: '转写' }, base + 130);
    emit(store, 'stage', { operation: 'analysis', stage: '修改' }, base + 230);
    emit(store, 'finish', { operation: 'analysis', status: 'failed' }, base + 430);
    emit(store, 'start', { operation: 'render', stage: 'render', terminal: true }, base + 500);
    emit(store, 'link', { operation: 'render', aliases: ['plan-1'] });
    emit(store, 'finish', { operation: 'render', status: 'succeeded' }, base + 1000);
    const duplicate = { id: 'same-id', at: base, module: 'copy_transfer', kind: 'download', data: {} };
    store.ingest(duplicate); store.ingest(duplicate);
    const s = store.summary(day, day);
    assert.equal(s.workflows.observed, 1);
    assert.equal(s.workflows.completed, 1);
    assert.equal(s.workflows.recovered, 1);
    assert.equal(s.modules[0].calls, 3);
    assert.equal(s.modules[0].queueP95Ms, 100);
    assert.equal(s.modules[0].successRate, 2 / 3);
    assert.equal(s.habits.downloads, 1);
    assert.equal(s.phases.find(p => p.stage === '转写').p95Ms, 100);
    assert.equal(s.phases.find(p => p.stage === '修改').p95Ms, 200);
  } finally { store.close(); }
});

test('cancelled and unknown operations do not become failures or success-rate denominators', () => {
  const store = createInsightsStore(':memory:');
  try {
    for (const status of ['unknown', 'cancelled', 'queued']) { emit(store, 'start', { operation: status, stage: status }); emit(store, 'finish', { operation: status, status }, base + 100); }
    const s = store.summary(day, day);
    assert.equal(s.modules[0].failed, 0);
    assert.equal(s.modules[0].successRate, null);
    assert.equal(s.workflows.completed, 0);
  } finally { store.close(); }
});

test('reports require real evidence, keep reviewed suggestions and snapshot history, and enforce manual budget', () => {
  const store = createInsightsStore(':memory:');
  try {
    emit(store, 'start', { operation: 'one', stage: 'render', terminal: true });
    emit(store, 'finish', { operation: 'one', status: 'succeeded' }, base + 100);
    const snapshot = store.summary(day, day);
    const report = store.enqueue('manual', day, day);
    const item = { ...reviewContext, title: '核查流程', evidenceIds: ['workflows'], impact: '样本少，影响待核查', action: '继续观察', confidence: 'low', validation: '比较后续一周结果' };
    assert.throws(() => store.saveSuggestions(report, snapshot, { suggestions: [{ ...item, evidenceIds: ['invented-id'] }] }), /证据/);
    store.saveSuggestions(report, snapshot, { suggestions: [item] });
    const suggestion = store.reportList()[0].suggestions[0];
    store.decide(suggestion.id, 'implemented', '已修改，等待验证');
    assert.equal(store.reportList()[0].suggestions[0].decision, 'implemented');
    assert.throws(() => store.saveSuggestions(report, snapshot, { missing: [] }));
    assert.equal(store.reportList()[0].suggestions.length, 1);
    store.db.prepare('UPDATE reports SET updated=0 WHERE id=?').run(report.id);
    const next = store.enqueue('manual', day, day);
    assert.notEqual(next.id, report.id);
    store.saveSuggestions(next, snapshot, { suggestions: [] });
    assert.equal(store.reportList().find(r => r.id === report.id).suggestions[0].note, '已修改，等待验证');
    store.db.prepare('UPDATE reports SET updated=0').run();
    const third = store.enqueue('manual', day, day);
    store.saveSuggestions(third, snapshot, { suggestions: [] });
    store.db.prepare('UPDATE reports SET updated=0').run();
    assert.throws(() => store.enqueue('manual', day, day), /上限/);
  } finally { store.close(); }
});

test('restart leaves interrupted work unknown and preserves completed reports', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let store = createInsightsStore(path.join(dir, 'test.sqlite'));
  emit(store, 'start', { operation: 'interrupted', stage: 'analysis' });
  store.close(); store = createInsightsStore(path.join(dir, 'test.sqlite'));
  assert.equal(store.summary(day, day).recent[0].status, 'unknown');
  assert.equal(store.summary(day, day).modules[0].failed, 0);
  store.close();
});

function fakeRequest(route = '/api/tts/aliyun', method = 'POST') {
  const req = { method, headers: { 'user-agent': 'Chrome/130', 'x-usage-session': 'session-a', 'x-usage-workflow': 'flow-a' } };
  const res = new EventEmitter(); res.statusCode = 200; res.writableFinished = true;
  return { req, res, route };
}

test('background analysis yields to real requests, validates suggestions and records only safe client metadata', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-worker-'));
  let worker, calls = 0;
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: 'fake', baseUrl: 'https://unused.invalid', timing: { intervalMs: 10, idleMs: 0, timeoutMs: 2000, retryMs: 10000 },
    workerFactory: (_url, options) => { worker = new Worker(new URL('./test-fixtures/usage-insights-worker.mjs', import.meta.url), options); worker.on('message', m => { if (m.type === 'test-call') calls++; }); return worker; },
  });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  const today = beijingDay();
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const first = fakeRequest(); service.observe(first.req, first.res, first.route);
  service.attach(first.req, { text: 'PRIVATE PRODUCT SCRIPT', apiKey: 'PRIVATE KEY', model: 'test-model' });
  first.res.emit('finish');
  service.clientEvents([{ module: 'voice', kind: 'text_revision', session: 'session-a', changedChars: 3, text: 'PRIVATE KEY' }]);
  const active = fakeRequest(); service.observe(active.req, active.res, active.route);
  await service.request('analyze', { from: today, to: today });
  await new Promise(r => setTimeout(r, 40)); assert.equal(calls, 0);
  active.res.emit('finish');
  await until(() => calls === 1);
  const interruption = fakeRequest(); service.observe(interruption.req, interruption.res, interruption.route);
  await until(async () => (await service.request('get')).reports[0].status === 'queued');
  assert.equal((await service.request('get')).reports[0].attempts, 0);
  interruption.res.emit('finish');
  await until(() => calls === 2);
  worker.postMessage({ type: 'test-response', output: { suggestions: [{ ...reviewContext, title: '继续核查', evidenceIds: ['workflows'], impact: '样本少', action: '观察后续使用', confidence: 'low', validation: '比较下周数据' }] } });
  const report = await until(async () => { const d = await service.request('get'); return d.reports[0].status === 'ready' && d; });
  assert.equal(report.reports[0].suggestions.length, 1);
  assert.equal(JSON.stringify(report).includes('PRIVATE'), false);
  assert.equal(report.summary.habits.revisions, 1);
});

test('truncated analysis retries with more room and fewer suggestions without saving partial JSON', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-truncated-'));
  let worker;
  const calls = [];
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: 'fake', baseUrl: 'https://unused.invalid', timing: { intervalMs: 10, idleMs: 0, timeoutMs: 2000, retryMs: 50 },
    workerFactory: (_url, options) => { worker = new Worker(new URL('./test-fixtures/usage-insights-worker.mjs', import.meta.url), options); worker.on('message', m => { if (m.type === 'test-call') calls.push(m.request); }); return worker; },
  });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const operation = fakeRequest(); service.observe(operation.req, operation.res, operation.route); operation.res.emit('finish');
  const today = beijingDay();
  await service.request('analyze', { from: today, to: today });
  await until(() => calls.length === 1);
  assert.equal(calls[0].max_tokens, 4096);
  const analysisInput = JSON.parse(calls[0].messages.at(-1).content);
  assert.ok(analysisInput.facts.some(f => f.id === 'unknown_results'));
  assert.ok(analysisInput.facts.some(f => f.id === 'measurement'));
  assert.ok(analysisInput.existingCapabilities.some(c => c.includes('后台执行')));
  assert.match(calls[0].messages[0].content, /不能用刷新.*总量推断/);
  assert.match(calls[0].messages[0].content, /existingCapability/);
  for (let i = 1; i <= 2; i++) {
    worker.postMessage({ type: 'test-response', finishReason: 'length', content: '{"suggestions":[' });
    await until(() => calls.length === i + 1);
    const report = (await service.request('get')).reports[0];
    assert.equal(report.truncations, i);
    assert.equal(report.suggestions.length, 0);
    assert.match(report.error, /本次未生成完整报告/);
    assert.equal(calls[i].max_tokens, 6144);
    assert.match(calls[i].messages[1].content, new RegExp(`最多输出${i === 1 ? 3 : 1}条`));
  }
  worker.postMessage({ type: 'test-response', output: { suggestions: [{ ...reviewContext, title: '核查耗时', evidenceIds: ['workflows'], impact: '样本有限', action: '观察慢任务', confidence: 'low', validation: '比较次日耗时' }] } });
  const report = await until(async () => { const r = (await service.request('get')).reports[0]; return r.status === 'ready' && r; });
  assert.equal(report.suggestions.length, 1);
  assert.equal(report.error, '');
  assert.equal(report.attempts, 2);
});

test('old exhausted truncation reports recover once and retain evidence and reviewed decisions', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-migration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'usage-insights.sqlite');
  let store = createInsightsStore(file);
  emit(store, 'start', { operation: 'migration-one', stage: 'render', terminal: true });
  emit(store, 'finish', { operation: 'migration-one', status: 'succeeded' }, base + 100);
  const report = store.enqueue('manual', day, day);
  store.saveSuggestions(report, store.summary(day, day), { suggestions: [{ ...reviewContext, title: '旧建议', evidenceIds: ['workflows'], impact: '保留依据', action: '继续观察', confidence: 'low', validation: '比较下周' }] });
  const suggestion = store.reportList()[0].suggestions[0];
  store.decide(suggestion.id, 'implemented', '等待验证');
  const snapshot = store.reportList()[0].snapshot;
  store.db.prepare("UPDATE reports SET status='error',attempts=3,error=? WHERE id=?").run('建议输出截断，已有建议已保留', report.id);
  store.db.exec('ALTER TABLE reports DROP COLUMN truncations');
  store.close();
  store = createInsightsStore(file);
  let recovered = store.reportList()[0];
  assert.equal(recovered.status, 'queued');
  assert.equal(recovered.attempts, 0);
  assert.equal(recovered.truncations, 1);
  assert.deepEqual(recovered.snapshot, snapshot);
  assert.equal(recovered.suggestions[0].decision, 'implemented');
  assert.equal(recovered.suggestions[0].note, '等待验证');
  store.db.prepare("UPDATE reports SET status='error',attempts=3,error='分析回答达到长度上限，本次未生成完整报告' WHERE id=?").run(report.id);
  store.close();
  store = createInsightsStore(file);
  try {
    recovered = store.reportList()[0];
    assert.equal(recovered.status, 'error');
    assert.equal(recovered.attempts, 3);
  } finally { store.close(); }
});

test('asynchronous submission is not completed work; provider polling records a single terminal result', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-remote-'));
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const submit = fakeRequest('/api/seedance/tasks');
  delete submit.req.headers['x-usage-workflow'];
  service.observe(submit.req, submit.res, submit.route);
  service.result(submit.res, { id: 'remote-a', status: 'queued' });
  submit.res.emit('finish');
  assert.equal((await service.request('get')).summary.workflows.completed, 0);
  const poll = fakeRequest('/api/seedance/tasks/remote-a', 'GET');
  service.observe(poll.req, poll.res, poll.route);
  service.result(poll.res, { id: 'remote-a', status: 'succeeded' });
  let result = await service.request('get');
  assert.equal(result.summary.workflows.completed, 1);
  assert.equal(result.summary.workflows.observed, 1);
  const end = result.summary.recent.find(r => r.id === 'remote-creative-remote-a').ended;
  service.result(poll.res, { id: 'remote-a', status: 'succeeded' });
  result = await service.request('get');
  assert.equal(result.summary.recent.find(r => r.id === 'remote-creative-remote-a').ended, end);
  assert.equal(result.summary.modules[0].calls, 2);
});

test('unified diagnostic export includes all small-range journeys rather than only the dashboard preview', () => {
  const store = createInsightsStore(':memory:');
  try {
    for (let i = 0; i < 70; i++) {
      emit(store, 'start', { operation: 'op-' + i, stage: 'render', terminal: true }, base + i * 100);
      emit(store, 'finish', { operation: 'op-' + i, status: 'succeeded' }, base + i * 100 + 50);
    }
    assert.equal(store.summary(day, day).recent.length, 40);
    const bundle = store.diagnosticExport(day, day);
    assert.equal(bundle.operations.length, 70);
    assert.equal(bundle.timeline.length, 140);
    assert.equal(bundle.completeness.operationTotal, 70);
    assert.equal(bundle.completeness.truncated, false);
    assert.ok(bundle.omitted.includes('口播及输入全文'));
  } finally { store.close(); }
});

test('stream errors carried in HTTP 200 are failures, while incomplete streams remain unknown', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-stream-'));
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const fail = fakeRequest('/api/doubao/multimodal');
  service.observe(fail.req, fail.res, fail.route);
  service.stream(fail.res, 'error', { error: 'PRIVATE ERROR BODY', diagnostic: { code: 'stream_error' } });
  fail.res.emit('finish');
  const unknown = fakeRequest('/api/qwen/multimodal');
  service.observe(unknown.req, unknown.res, unknown.route);
  service.stream(unknown.res, 'answer.delta', { delta: 'PRIVATE CONTENT' });
  unknown.res.emit('finish');
  const result = await service.request('export');
  assert.equal(result.summary.modules[0].failed, 1);
  assert.equal(result.summary.modules[0].unknown, 1);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('daily reports are queued automatically for previous-day usage without manual action', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-daily-'));
  const yesterday = beijingDay(Date.now() - 86400000);
  const at = Date.parse(yesterday + 'T10:00:00+08:00');
  const store = createInsightsStore(path.join(dir, 'usage-insights.sqlite'));
  emit(store, 'start', { operation: 'daily-one', stage: 'render', terminal: true }, at);
  emit(store, 'finish', { operation: 'daily-one', status: 'succeeded' }, at + 1000);
  store.close();
  let worker, calls = 0;
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: 'fake', baseUrl: 'https://unused.invalid', timing: { intervalMs: 10, idleMs: 0 },
    workerFactory: (_url, options) => { worker = new Worker(new URL('./test-fixtures/usage-insights-worker.mjs', import.meta.url), options); worker.on('message', m => { if (m.type === 'test-call') calls++; }); return worker; },
  });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(() => calls > 0);
  worker.postMessage({ type: 'test-response', output: { suggestions: [] } });
  const daily = await until(async () => { const d = await service.request('get'); return d.reports.find(r => r.kind === 'daily' && r.status === 'ready'); });
  assert.equal(daily.from_day, yesterday);
  assert.equal(daily.snapshot.workflows.completed, 1);
});

test('worker recovery replays buffered final outcomes without blocking business requests', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-recovery-'));
  let worker, workers = 0;
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '', timing: { restartMs: 10 },
    workerFactory: (url, options) => { workers++; worker = new Worker(url, options); return worker; },
  });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const operation = fakeRequest(); service.observe(operation.req, operation.res, operation.route);
  await service.request('get');
  await worker.terminate();
  operation.res.emit('finish');
  const recovered = await until(async () => { try { const d = await service.request('get'); return workers > 1 && d.summary.workflows.completed === 1 && d; } catch { return false; } });
  assert.equal(recovered.summary.modules[0].calls, 1);
  assert.equal(recovered.summary.modules[0].failed, 0);
});

test('automatic video batch journeys preserve failed attempts even when retry counters reset', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-batch-'));
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const task = { id: 123, batchRunId: 'batch-a', retryCount: 0, saveRetryCount: 0, duration: 8, prompt: 'PRIVATE PROMPT', videoUrl: 'https://secret.invalid/signed', errorMessage: '' };
  for (const status of ['queued', 'generating_prompt', 'failed']) service.recordBatchTask({ ...task, status });
  // Human retry may reset counters; it still creates a distinct attempt.
  await new Promise(r => setTimeout(r, 5));
  for (const status of ['queued', 'generating_video', 'saving_to_library', 'completed', 'completed']) service.recordBatchTask({ ...task, seedanceTaskId: 'provider-task-a', status });
  const result = await service.request('export');
  assert.equal(result.summary.workflows.observed, 1);
  assert.equal(result.summary.workflows.completed, 1);
  assert.equal(result.summary.workflows.recovered, 1);
  assert.equal(result.summary.modules[0].calls, 2);
  assert.equal(result.summary.modules[0].failed, 1);
  assert.ok(result.operations.some(op => op.data.providerTaskId === 'provider-task-a'));
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(JSON.stringify(result).includes('secret.invalid'), false);
});

test('terminal retry counter update closes the last attempt without inventing a zero-duration failure', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-final-count-'));
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const task = { id: 456, batchRunId: 'final-count', saveRetryCount: 0, duration: 8 };
  service.recordBatchTask({ ...task, status: 'generating_prompt', retryCount: 0 });
  for (const retryCount of [1, 2]) {
    await new Promise(r => setTimeout(r, 5));
    service.recordBatchTask({ ...task, status: 'prompt_ready', retryCount, errorMessage: 'failed attempt' });
  }
  await new Promise(r => setTimeout(r, 5));
  service.recordBatchTask({ ...task, status: 'failed', retryCount: 3, errorMessage: 'final failure' });
  service.recordBatchTask({ ...task, status: 'failed', retryCount: 3, errorMessage: 'final failure' });
  const result = await service.request('export');
  assert.equal(result.operations.length, 3);
  assert.equal(result.summary.modules[0].failed, 3);
  assert.equal(result.summary.workflows.observed, 1);
  assert.equal(result.summary.workflows.completed, 0);
  assert.equal(result.summary.habits.observedRetries, 2);
  assert.equal(result.operations.filter(o => o.started === o.ended).length, 0);
  assert.equal(result.operations.at(-1).data.failure, 'final failure');
});

test('final workflow outcomes distinguish attempts, cancellation, pending work and same-millisecond recovery', () => {
  const store = createInsightsStore(':memory:');
  try {
    emit(store, 'start', { operation: 'first', workflow: 'retried', terminal: true });
    emit(store, 'finish', { operation: 'first', status: 'failed' });
    emit(store, 'start', { operation: 'second', workflow: 'retried', terminal: true });
    emit(store, 'finish', { operation: 'second', status: 'succeeded' });
    emit(store, 'start', { operation: 'cancel', workflow: 'cancelled', terminal: true });
    emit(store, 'finish', { operation: 'cancel', status: 'cancelled' });
    emit(store, 'start', { operation: 'waiting', workflow: 'pending', terminal: true, queued: true });
    emit(store, 'start', { operation: 'uncertain', workflow: 'unknown', terminal: true });
    emit(store, 'finish', { operation: 'uncertain', status: 'unknown' });
    emit(store, 'start', { operation: 'last-failed', workflow: 'failed', terminal: true });
    emit(store, 'finish', { operation: 'last-failed', status: 'failed' });
    const s = store.summary(day, day);
    assert.equal(s.workflows.observed, 5);
    assert.equal(s.workflows.completed, 1);
    assert.equal(s.workflows.recovered, 1);
    assert.equal(s.workflows.failed, 1);
    assert.equal(s.workflows.cancelled, 1);
    assert.equal(s.workflows.inProgress, 1);
    assert.equal(s.workflows.unknown, 1);
    assert.equal(s.workflows.successRate, 0.5);
    assert.equal(s.workflowByModule[0].observed, 5);
    assert.equal(s.modules[0].failed, 2, 'attempt failures are not final failed tasks');
    assert.ok(s.facts.some(f => f.id === 'module:copy_transfer'));
    assert.ok(s.facts.some(f => f.id === 'workflow_module:copy_transfer'));
    assert.equal(s.measurement.zeroDurationFailureRecords, 2);
  } finally { store.close(); }
});

test('unknown operation reasons do not turn linked final results or accepted work into unknown faults', () => {
  const store = createInsightsStore(':memory:');
  try {
    emit(store, 'start', { operation: 'receipt', workflow: 'finished' });
    emit(store, 'finish', { operation: 'receipt', status: 'unknown', meta: { outcomeReason: 'service_restarted' } });
    emit(store, 'start', { operation: 'artifact', workflow: 'finished', terminal: true });
    emit(store, 'finish', { operation: 'artifact', status: 'succeeded' }, base + 1);
    for (const reason of ['service_restarted', 'response_interrupted', 'stream_incomplete', 'result_not_observed', 'unclassified']) {
      emit(store, 'start', { operation: reason, terminal: true });
      emit(store, 'finish', { operation: reason, status: 'unknown', meta: { outcomeReason: reason } });
    }
    emit(store, 'start', { operation: 'accepted', terminal: true });
    emit(store, 'finish', { operation: 'accepted', status: 'queued', meta: { submissionAccepted: true } });
    const s = store.summary(day, day);
    assert.equal(s.unknownBreakdown.total, 6);
    for (const key of ['linkedToFinalResult', 'serviceRestarted', 'responseInterrupted', 'streamIncomplete', 'resultNotObserved', 'unclassified', 'queuedOperations']) assert.equal(s.unknownBreakdown[key], 1, key);
    assert.equal(s.workflows.completed, 1);
    assert.equal(s.workflows.unknown, 5);
    assert.equal(s.workflows.inProgress, 1);
    assert.equal(s.workflows.failed, 0);
  } finally { store.close(); }
});

test('settled HTTP 202 submission receipts are separated from active queued operations', () => {
  const store = createInsightsStore(':memory:');
  try {
    // Completed copy_transfer workflow: HTTP 202 analyze + render receipts paired with finished background jobs.
    emit(store, 'start', { operation: 'req-analyze', workflow: 'wf-1', stage: '/api/copy-transfer/analyze' }, base);
    emit(store, 'finish', { operation: 'req-analyze', status: 'queued', meta: { httpStatus: 202, submissionAccepted: true } }, base + 20);
    emit(store, 'start', { operation: 'job-analyze', workflow: 'wf-1', stage: '文案分析', queued: true }, base + 25);
    emit(store, 'finish', { operation: 'job-analyze', status: 'succeeded' }, base + 2000);
    emit(store, 'start', { operation: 'req-render', workflow: 'wf-1', stage: '/api/copy-transfer/render', terminal: true }, base + 3000);
    emit(store, 'finish', { operation: 'req-render', status: 'queued', meta: { httpStatus: 202, submissionAccepted: true } }, base + 3010);
    emit(store, 'start', { operation: 'job-render', workflow: 'wf-1', stage: '成品输出', queued: true, terminal: true }, base + 3015);
    emit(store, 'finish', { operation: 'job-render', status: 'succeeded' }, base + 6000);

    // Genuinely still-queued background job in another workflow.
    emit(store, 'start', { operation: 'job-still-waiting', workflow: 'wf-2', stage: '文案分析', queued: true }, base + 7000);

    const s = store.summary(day, day);
    const mod = s.modules.find(m => m.id === 'copy_transfer');
    assert.equal(mod.queued, 1);
    assert.equal(mod.accepted, 2);
    assert.equal(s.unknownBreakdown.queuedOperations, 1);
    assert.equal(s.unknownBreakdown.acceptedSubmissions, 2);
  } finally { store.close(); }
});

test('new suggestions require existing capability, specific gap and missing evidence without replacing reviewed reports', () => {
  const store = createInsightsStore(':memory:');
  try {
    const report = store.enqueue('manual', day, day);
    const snapshot = store.summary(day, day);
    const item = { ...reviewContext, title: '核查未知结果', evidenceIds: ['unknown_results'], impact: '结果需要核对', action: '先核对产物和任务记录', validation: '比较最终状态的一致性', confidence: 'low' };
    store.saveSuggestions(report, snapshot, { suggestions: [item] });
    const suggestion = store.reportList()[0].suggestions[0];
    store.decide(suggestion.id, 'implemented', '保留人工备注');
    for (const key of ['existingCapability', 'gap', 'missingEvidence']) {
      const incomplete = { ...item }; delete incomplete[key];
      assert.throws(() => store.saveSuggestions(report, snapshot, { suggestions: [incomplete] }), /字段不完整/);
    }
    const saved = store.reportList()[0];
    assert.equal(saved.suggestions[0].content.existingCapability, item.existingCapability);
    assert.equal(saved.suggestions[0].content.gap, item.gap);
    assert.equal(saved.suggestions[0].content.missingEvidence, item.missingEvidence);
    assert.equal(saved.suggestions[0].note, '保留人工备注');
    assert.equal(saved.snapshot.measurement.version, 2);
  } finally { store.close(); }
});

test('only verified completed edits, manual saves and clip handoffs count, excluding downloads and raw text', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'insight-outcome-'));
  const service = createUsageInsights({ runtimeStateDir: dir, apiKey: '', baseUrl: '' });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  await until(async () => { try { return await service.request('get'); } catch { return false; } });
  const clip = fakeRequest('/api/clips/trim');
  clip.req.headers['x-usage-workflow'] = 'clip';
  service.observe(clip.req, clip.res, clip.route);
  clip.res.emit('finish');
  service.clientEvents([
    { module: 'clips', kind: 'clip_handoff' },
    { module: 'creative', kind: 'manual_save' },
    { module: 'clips', kind: 'manual_save' },
    { module: 'creative', kind: 'download' },
    { module: 'creative', kind: 'play' },
    { module: 'creative', kind: 'text_revision', field: 'video_prompt', text: 'PRIVATE' },
    { module: 'creative', kind: 'text_revision', field: 'PRIVATE' },
  ]);
  for (const [id, workflow, confirmation, editedSentences, status] of [
    ['one', 'copy1', 'quick_confirm', 1, 'failed'],
    ['two', 'copy1', 'inspected_confirm', 2, 'succeeded'],
    ['three', 'copy2', 'auto', 0, 'succeeded'],
    ['four', 'copy3', 'quick_confirm', 0, 'succeeded'],
    ['five', 'copy4', 'unknown', 2, 'succeeded'],
  ]) {
    const {req,res,route} = fakeRequest('/api/copy-transfer/render');
    req.headers['x-usage-workflow'] = workflow;
    if (id === 'two') req.headers['x-usage-retry'] = 'manual';
    service.observe(req,res,route);
    service.jobQueued(id,req,'copy_transfer','成品输出',true);
    res.statusCode = 202; res.emit('finish');
    if (id === 'one') service.jobProgress(id,'自动重试',{retry:true});
    service.jobProgress(id, 'MP3 导出完成', {copyReview:{ confirmation, editedSentences, totalSentences: 3, text:'PRIVATE' }});
    service.jobFinished(id, status, {});
  }
  const result = await service.request('export');
  assert.equal(result.summary.workflowByModule.find(m => m.id === 'clips').completed, 1);
  assert.equal(result.summary.habits.observedRetries, 2);
  assert.deepEqual(result.summary.habits.outcomes, {
    clipHandoffs:1, manualSaves:1, fields:{video_prompt:1,other:1}, manualRetries:1, automaticRetries:1, unclassifiedRetries:0,
    confirmedOriginal:1, confirmedEdited:1, editedSentences:2, automaticOutputs:1, unverifiedOutputs:1,
  });
  assert.equal(result.activity.length,6);
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});
