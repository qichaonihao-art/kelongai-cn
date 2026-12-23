import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createUsageStatsService, resolveDateRange } from './usage-stats.mjs';

test('usage stats records deduplicated events, aggregates 5 categories, and supports custom pricing overrides', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db, minDate: null });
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

  // Video: 10s * 0.30 = 3.00; Image: 2 * 0.38 = 0.76; Audio: 0.14; Text: 0.60 + 0.30 = 0.90; Media: 0.06 -> 4.86
  assert.equal(report.summary.totalCostCny, 4.86);

  // Override wan3.0 480p price to 0.50 -> immediately recalibrates video cost to 5.00 (+2.00)
  stats.savePricingOverrides({ 'video:wan3.0-video:480p': 0.5 });
  const recalibrated = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(recalibrated.summary.totalCostCny, 6.86);

  // Reset override
  stats.savePricingOverrides({ 'video:wan3.0-video:480p': null });
  const reset = stats.getUsageStats({ range: 'today', nowMs: now });
  assert.equal(reset.summary.totalCostCny, 4.86);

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

test('gpt-image-2.6-sunburst resolves quick/standard/fine/print and legacy quality/resolution records distinctly', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-04T14:30:00+08:00');

  // Legacy record where quality ("medium") was stored in generationMode for 1k
  stats.recordUsage({
    eventKey: 'image:legacy-1k',
    createdAt: now + 1000,
    category: 'image',
    subType: 'gpt_image',
    provider: 'apimart',
    model: 'gpt-image-2.6-sunburst',
    status: 'succeeded',
    quantity: 1,
    unit: 'image',
    resolution: '1k',
    meta: { generationMode: 'medium', refImageCount: 1 },
  });

  // Legacy record where quality ("xhigh") was stored in generationMode for 4k
  stats.recordUsage({
    eventKey: 'image:legacy-4k-fine',
    createdAt: now + 2000,
    category: 'image',
    subType: 'gpt_image',
    provider: 'apimart',
    model: 'gpt-image-2.6-sunburst',
    status: 'succeeded',
    quantity: 1,
    unit: 'image',
    resolution: '4k',
    meta: { generationMode: 'xhigh', refImageCount: 1 },
  });

  // New record where generationMode ("print") is stored accurately for 4k max
  stats.recordUsage({
    eventKey: 'image:new-4k-print',
    createdAt: now + 3000,
    category: 'image',
    subType: 'gpt_image',
    provider: 'apimart',
    model: 'gpt-image-2.6-sunburst',
    status: 'succeeded',
    quantity: 1,
    unit: 'image',
    resolution: '4k',
    meta: { generationMode: 'print', quality: 'max', refImageCount: 0 },
  });

  const report = stats.getUsageStats({ range: 'today', nowMs: now + 10000 });
  const recent = report.recentEvents || [];
  assert.equal(report.summary.totalImages, 3);
  // 1k (0.23 + 0.0512 = 0.2812) + 4k fine (1.39 + 0.0512 = 1.4412) + 4k print (3.06) = 4.7824
  assert.equal(report.summary.totalCostCny, 4.7824);
  const costs = recent.map((r) => Number(r.costCny.toFixed(4))).sort((a, b) => a - b);
  assert.deepEqual(costs, [0.2812, 1.4412, 3.06]);
});

test('usage stats excludes records and daily trend bars before 2026-12-04', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const dec03 = Date.parse('2026-12-03T20:00:00+08:00');
  const dec04 = Date.parse('2026-12-04T10:00:00+08:00');
  const dec05 = Date.parse('2026-12-05T10:00:00+08:00');

  stats.recordUsage({
    eventKey: 'video:before-cutoff',
    createdAt: dec03,
    category: 'video',
    provider: 'aliyun',
    model: 'wan3.0-video',
    status: 'succeeded',
    durationSeconds: 10,
    resolution: '480p',
    unit: 'second',
  });
  stats.recordUsage({
    eventKey: 'video:on-cutoff',
    createdAt: dec04,
    category: 'video',
    provider: 'aliyun',
    model: 'wan3.0-video',
    status: 'succeeded',
    durationSeconds: 20,
    resolution: '480p',
    unit: 'second',
  });

  // 7d on 2026-12-04 should only include 2026-12-04 (no earlier bars or costs)
  const report04 = stats.getUsageStats({ range: '7d', nowMs: dec04 });
  assert.equal(report04.range.from, '2026-12-04');
  assert.equal(report04.summary.totalVideos, 1);
  assert.equal(report04.summary.totalCostCny, 6);
  assert.deepEqual(report04.dailyTrend.map((d) => d.date), ['2026-12-04']);

  // 7d on 2026-12-05 should only include 2026-12-04 and 2026-12-05
  const report05 = stats.getUsageStats({ range: '7d', nowMs: dec05 });
  assert.deepEqual(report05.dailyTrend.map((d) => d.date), ['2026-12-04', '2026-12-05']);

  // Yesterday on 2026-12-04 (2026-12-03) should return empty stats & no bars
  const reportYesterday = stats.getUsageStats({ range: 'yesterday', nowMs: dec04 });
  assert.equal(reportYesterday.summary.totalVideos, 0);
  assert.equal(reportYesterday.summary.totalCostCny, 0);
  assert.deepEqual(reportYesterday.dailyTrend, []);
});

test('usage stats caches immutable historical days, invalidates on pricing change, and caps recentEvents', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const day1 = Date.parse('2026-12-10T10:00:00+08:00');
  const day2 = Date.parse('2026-12-12T10:00:00+08:00');

  for (let i = 0; i < 5; i += 1) {
    stats.recordUsage({
      eventKey: `hist:${i}`,
      createdAt: day1 + i * 1000,
      category: 'video',
      provider: 'aliyun',
      model: 'wan3.0-video',
      status: 'succeeded',
      durationSeconds: 10,
      resolution: '480p',
      unit: 'second',
    });
  }

  // First query caches 2026-12-10 (day1 < day2)
  const first = stats.getUsageStats({ range: '7d', nowMs: day2, recentLimit: 2 });
  assert.equal(first.summary.totalVideos, 5);
  assert.equal(first.summary.totalCostCny, 15);
  assert.equal(first.recentEvents.length, 2);
  assert.equal(first.recentEventsTotal, 5);

  // Repeat query hits historical rollup cache with identical totals
  const second = stats.getUsageStats({ range: '7d', nowMs: day2, recentLimit: 2 });
  assert.equal(second.summary.totalCostCny, 15);
  assert.equal(second.recentEventsTotal, 5);

  // Updating pricing invalidates historical rollup cache immediately
  stats.savePricingOverrides({ 'video:wan3.0-video:480p': 0.5 });
  const afterPrice = stats.getUsageStats({ range: '7d', nowMs: day2, recentLimit: 2 });
  assert.equal(afterPrice.summary.totalCostCny, 25);

  // Backdated write invalidates that specific historical date
  stats.recordUsage({
    eventKey: 'hist:backdated',
    createdAt: day1 + 9999,
    category: 'video',
    provider: 'aliyun',
    model: 'wan3.0-video',
    status: 'succeeded',
    durationSeconds: 10,
    resolution: '480p',
    unit: 'second',
  });
  const afterBackdate = stats.getUsageStats({ range: '7d', nowMs: day2, recentLimit: 2 });
  assert.equal(afterBackdate.summary.totalVideos, 6);
  assert.equal(afterBackdate.summary.totalCostCny, 30);
  assert.equal(afterBackdate.recentEventsTotal, 6);
});

test('recordError preserves subtitle correction and alignment diagnostic fields', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-21T17:15:00+08:00');

  stats.recordError({
    createdAt: now,
    module: 'subtitle_correction',
    provider: 'volcengine',
    model: 'doubao-seed-2-1-lite-260915',
    stage: '轻剪字幕纠错',
    httpStatus: 504,
    message: '字幕纠错未完成',
    diagnostic: {
      effort: 'low',
      stage: 'timeout',
      elapsedMs: 25012,
      upstreamStatus: 504,
      upstreamCode: 'Timeout',
      abortedBy: 'timeout',
    },
  });
  stats.recordError({
    createdAt: now + 1000,
    module: 'subtitle_align',
    provider: 'volcengine+aliyun',
    model: 'volc.seedasr.auc -> paraformer-v2',
    stage: '轻剪字幕对齐',
    httpStatus: 504,
    message: '字幕识别超时，请重试',
    diagnostic: {
      requestId: 'subtitle_align_test1',
      code: 'timeout',
      stage: 'alignment',
      elapsedMs: 300010,
      fallbackCode: 'timeout',
      waitMs: 1200,
    },
  });

  const errors = stats.getErrorStats({ range: 'today', nowMs: now + 2000 });
  assert.equal(errors.summary.totalErrors, 2);
  const corr = errors.recentErrors.find(e => e.module === 'subtitle_correction');
  const align = errors.recentErrors.find(e => e.module === 'subtitle_align');
  assert.equal(corr.moduleLabel, '轻剪字幕纠错');
  assert.equal(corr.diagnostic.effort, 'low');
  assert.equal(corr.diagnostic.elapsedMs, 25012);
  assert.equal(corr.diagnostic.upstreamStatus, 504);
  assert.equal(corr.diagnostic.stage, 'timeout');
  assert.equal(corr.diagnostic.abortedBy, 'timeout');
  assert.equal(align.moduleLabel, '轻剪字幕对齐');
  assert.equal(align.diagnostic.requestId, 'subtitle_align_test1');
  assert.equal(align.diagnostic.fallbackCode, 'timeout');
  assert.equal(align.diagnostic.waitMs, 1200);
});

test('normalizeErrorSignature classifies silent subtitle alignment separately from 502 gateway errors', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-22T16:40:00+08:00');

  stats.recordError({
    createdAt: now,
    module: 'subtitle_align',
    provider: 'volcengine+aliyun',
    model: 'volc.seedasr.auc -> paraformer-v2',
    stage: '轻剪字幕对齐',
    httpStatus: 422,
    message: '未检测到有效人声，请检查视频音轨是否为静音',
    diagnostic: {
      requestId: 'subtitle_align_silence1',
      code: 'silence',
      stage: 'alignment',
      elapsedMs: 4832,
      fallbackCode: '20000003',
    },
  });

  const errors = stats.getErrorStats({ range: 'today', nowMs: now + 1000 });
  assert.equal(errors.summary.totalErrors, 1);
  assert.equal(errors.recentErrors[0].signature, '音频无有效人声或静音');
  assert.equal(errors.recentErrors[0].httpStatus, 422);
  assert.equal(errors.recentErrors[0].diagnostic.code, 'silence');
  assert.equal(errors.recentErrors[0].diagnostic.fallbackCode, '20000003');
});

test('normalizeErrorSignature classifies Aliyun TTS 404 download failures and preserves audio_download diagnostics', () => {
  const db = new DatabaseSync(':memory:');
  const stats = createUsageStatsService({ getDb: () => db });
  const now = Date.parse('2026-12-23T10:10:48+08:00');

  stats.recordError({
    createdAt: now,
    module: 'voice_clone',
    provider: 'aliyun',
    model: 'qwen-audio-3.1-tts-flash',
    stage: 'tts_synthesize',
    httpStatus: 502,
    message: '配音已生成，但下载失败（404），请在百炼后台查看，避免重复生成。',
    diagnostic: {
      stage: 'audio_download',
      upstreamStatus: 404,
      transientRetries: 3,
      elapsedMs: 1920,
      resourceHost: 'dashscope-result.oss-cn-beijing.aliyuncs.com',
      requestId: 'req-tts-404',
    },
  });

  const errors = stats.getErrorStats({ range: 'today', nowMs: now + 1000 });
  assert.equal(errors.summary.totalErrors, 1);
  const item = errors.recentErrors[0];
  assert.equal(item.signature, '请求资源不存在 (404)');
  assert.equal(item.diagnostic.stage, 'audio_download');
  assert.equal(item.diagnostic.upstreamStatus, 404);
  assert.equal(item.diagnostic.transientRetries, 3);
  assert.equal(item.diagnostic.resourceHost, 'dashscope-result.oss-cn-beijing.aliyuncs.com');
  assert.equal(item.diagnostic.requestId, 'req-tts-404');
  assert.match(item.diagnostic.hint, /404/);
});
