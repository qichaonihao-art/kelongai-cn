import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createUsageStatsService, resolveDateRange } from './usage-stats.mjs';

test('usage stats records deduplicated events, aggregates 5 categories, and supports custom pricing overrides', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-03T15:00:00+08:00');

  // Video succeeded + duplicate poll eventKey ignored + failed video excluded from cost
  stats.recordUsage({
    eventKey: 'video:task-1',
    createdAt: now,
    category: 'video',
    subType: 'generate',
    provider: 'aliyun',
    model: 'wan3.0-video',
    status: 'succeeded',
    durationSeconds: 10,
    resolution: '480p',
    unit: 'second',
  });
  stats.recordUsage({
    eventKey: 'video:task-1',
    createdAt: now + 1000,
    category: 'video',
    subType: 'generate',
    provider: 'aliyun',
    model: 'wan3.0-video',
    status: 'succeeded',
    durationSeconds: 10,
    resolution: '480p',
    unit: 'second',
  });
  stats.recordUsage({
    eventKey: 'video_fail:task-2',
    createdAt: now + 2000,
    category: 'video',
    subType: 'batch',
    provider: 'volcengine',
    model: 'doubao-seedance-2-0-mini-260615',
    status: 'failed',
    durationSeconds: 8,
    resolution: '720p',
    unit: 'second',
  });

  // Image, Audio TTS, Text, Media
  stats.recordUsage({
    eventKey: 'image:img-1',
    createdAt: now + 3000,
    category: 'image',
    provider: 'apimart',
    model: 'kling-v4-image',
    status: 'succeeded',
    quantity: 2,
    unit: 'image',
    resolution: '2K',
    meta: { klingResolution: '2K', refImageCount: 0 },
  });
  stats.recordUsage({
    createdAt: now + 4000,
    category: 'audio',
    subType: 'tts',
    provider: 'aliyun',
    model: 'qwen-audio-3.1-tts-plus',
    status: 'succeeded',
    quantity: 1000,
    unit: 'char',
  });
  stats.recordUsage({
    createdAt: now + 5000,
    category: 'text',
    subType: 'multimodal',
    provider: 'volcengine',
    model: 'doubao-seed-2-1-pro-260628',
    status: 'succeeded',
    inputTokens: 100000,
    outputTokens: 10000,
    unit: 'token',
  });
  stats.recordUsage({
    createdAt: now + 6000,
    category: 'media',
    subType: 'voice_separate',
    provider: 'volcengine',
    model: 'mediakit-separate-voice',
    status: 'succeeded',
    durationSeconds: 60,
    unit: 'second',
  });

  const report = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(report.summary.totalVideos, 1);
  assert.equal(report.summary.totalImages, 2);
  assert.equal(report.summary.totalAudioCalls, 1);
  assert.equal(report.summary.totalTextCalls, 1);
  assert.equal(report.summary.totalMediaCalls, 1);
  assert.equal(report.summary.totalFailedCount, 1);

  // Video: 10s * 0.30 = 3.00; Image: 2 * 0.41 = 0.82; Audio: 0.14; Text: 0.60 + 0.30 = 0.90; Media: 0.06 -> 4.92
  assert.equal(report.summary.totalCostCny, 4.92);

  // Override wan3.0 480p price to 0.50 -> immediately recalibrates video cost to 5.00 (+2.00)
  stats.savePricingOverrides({ 'video:wan3.0-video:480p': 0.5 });
  const recalibrated = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(recalibrated.summary.totalCostCny, 6.92);

  // Reset override
  stats.savePricingOverrides({ 'video:wan3.0-video:480p': null });
  const reset = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(reset.summary.totalCostCny, 4.92);

  // Range resolution
  const r7 = resolveDateRange('7d', '', '', now);
  assert.equal(r7.from, '2026-11-27');
  assert.equal(r7.to, '2026-12-03');

  // Error tracking, sanitization, and recurring signature aggregation
  stats.recordError({
    createdAt: now,
    module: 'creative_reverse',
    provider: 'volcengine',
    model: 'doubao-seed-2-1-pro-260628',
    stage: 'request_upstream',
    httpStatus: 504,
    message: '豆包上游首包响应超时 Bearer sk-secret1234567890',
  });
  stats.recordError({
    createdAt: now + 5000,
    module: 'creative_reverse',
    provider: 'volcengine',
    model: 'doubao-seed-2-1-pro-260628',
    stage: 'request_upstream',
    httpStatus: 504,
    message: 'request timed out after 120s',
  });
  stats.recordError({
    createdAt: now + 9000,
    module: 'copy_transfer',
    provider: 'aliyun',
    model: 'qwen-audio-3.1-tts-plus',
    stage: '阿里云音色配音',
    httpStatus: 422,
    message: '「有颜值」新语音（4.4秒）比原句（2.9秒）长太多，请精简几个字后重试',
  });
  const errReport = stats.getErrorStats({ range: 'today', nowMs: now });
  assert.equal(errReport.summary.totalErrors, 3);
  assert.equal(errReport.summary.affectedModules, 2);
  assert.equal(errReport.byModule[0].module, 'creative_reverse');
  assert.equal(errReport.byModule[0].count, 2);
  assert.equal(errReport.topSignatures[0].count, 2);
  assert.equal(errReport.topSignatures[0].signature, '上游响应超时 (Timeout / 504)');
  assert.ok(!errReport.recentErrors.some((e) => e.message.includes('sk-secret1234567890')));
});

test('apimart-wan3.0-video pricing, display name, and idempotent batch backfill work correctly', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE painting_batch_runs (
      batch_run_id TEXT PRIMARY KEY,
      model TEXT NOT NULL,
      resolution TEXT NOT NULL
    );
    CREATE TABLE painting_batch_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_run_id TEXT NOT NULL,
      seedance_task_id TEXT NOT NULL,
      status TEXT NOT NULL,
      duration INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  const tsSec = Math.floor(Date.parse('2026-12-04T10:30:00+08:00') / 1000);
  db.prepare(`INSERT INTO painting_batch_runs (batch_run_id, model, resolution) VALUES ('run-1', 'apimart-wan3.0-video', '480p')`).run();
  db.prepare(`INSERT INTO painting_batch_tasks (batch_run_id, seedance_task_id, status, duration, updated_at) VALUES ('run-1', 'apimart-wan3_t1', 'completed', 8, ?)`).run(tsSec);
  db.prepare(`INSERT INTO painting_batch_tasks (batch_run_id, seedance_task_id, status, duration, updated_at) VALUES ('run-1', 'apimart-wan3_t2', 'completed', 10, ?)`).run(tsSec + 10);
  db.prepare(`INSERT INTO painting_batch_tasks (batch_run_id, seedance_task_id, status, duration, updated_at) VALUES ('run-1', 'apimart-wan3_t3', 'failed', 8, ?)`).run(tsSec + 20);
  db.prepare(`INSERT INTO painting_batch_tasks (batch_run_id, seedance_task_id, status, duration, updated_at) VALUES ('run-1', '', 'queued', 8, ?)`).run(tsSec + 30);

  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-04T11:00:00+08:00');
  const report1 = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(report1.summary.totalVideos, 2);
  assert.equal(report1.summary.totalVideoSeconds, 18);
  assert.equal(report1.summary.totalFailedCount, 1);
  // 18s * 0.21 = 3.78
  assert.equal(report1.summary.totalCostCny, 3.78);
  assert.equal(report1.models[0].model, 'apimart-wan3.0-video');
  assert.equal(report1.models[0].modelLabel, '万相3（第三方测试）');
  assert.equal(report1.models[0].providerLabel, 'APIMart');

  // Re-running backfill must not double-count
  stats.backfillMissedApimartBatchUsage();
  const report2 = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(report2.summary.totalVideos, 2);
  assert.equal(report2.summary.totalCostCny, 3.78);
});
