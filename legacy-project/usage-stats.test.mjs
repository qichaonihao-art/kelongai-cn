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
});
