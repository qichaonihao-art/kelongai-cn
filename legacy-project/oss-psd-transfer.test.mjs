import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import {
  buildOssSignedDownloadUrl,
  buildOssSignedInlineUrl,
  createBandwidthThrottle,
  deleteOssObject,
  hashOssObject,
  headOssObject,
  parseByteRange,
  resolveOssMediaConfig,
  resolveOssPsdConfig,
  uploadFileToOss,
} from './oss-psd-transfer.mjs';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createPersonReplacementService } from './person-replacement.mjs';

test('resolveOssPsdConfig normalizes region, internal/public endpoints, and disables when incomplete', () => {
  assert.equal(resolveOssPsdConfig({}), null);
  const cfg = resolveOssPsdConfig({
    OSS_ACCESS_KEY_ID: 'ak-id',
    OSS_ACCESS_KEY_SECRET: 'ak-secret',
    OSS_BUCKET: 'my-bucket',
    OSS_REGION: 'cn-hangzhou',
  });
  assert.equal(cfg.region, 'oss-cn-hangzhou');
  assert.equal(cfg.internalOrigin, 'https://my-bucket.oss-cn-hangzhou-internal.aliyuncs.com');
  assert.equal(cfg.publicOrigin, 'https://my-bucket.oss-cn-hangzhou.aliyuncs.com');
  assert.equal(cfg.prefix, 'temp-psd');
  assert.equal(cfg.ttlSeconds, 3600);

  const pubOnly = resolveOssPsdConfig({
    OSS_ACCESS_KEY_ID: 'ak-id',
    OSS_ACCESS_KEY_SECRET: 'ak-secret',
    OSS_BUCKET: 'my-bucket',
    OSS_REGION: 'oss-cn-beijing',
    OSS_USE_INTERNAL: '0',
    OSS_PUBLIC_ENDPOINT: 'cdn.example.com/',
  });
  assert.equal(pubOnly.internalOrigin, 'https://cdn.example.com');
  assert.equal(pubOnly.publicOrigin, 'https://cdn.example.com');
});

test('buildOssSignedDownloadUrl creates valid OSS V1 signed attachment URL', () => {
  const cfg = resolveOssPsdConfig({
    OSS_ACCESS_KEY_ID: 'test-ak',
    OSS_ACCESS_KEY_SECRET: 'test-secret',
    OSS_BUCKET: 'kelong-psd',
    OSS_REGION: 'oss-cn-hangzhou',
  });
  const url = new URL(buildOssSignedDownloadUrl(cfg, 'temp-psd/task-9.psd', {
    filename: 'artwork-9-8K-layers.psd',
    nowMs: 1_700_000_000_000,
    ttlSeconds: 1800,
  }));
  assert.equal(url.origin, 'https://kelong-psd.oss-cn-hangzhou.aliyuncs.com');
  assert.equal(url.pathname, '/temp-psd/task-9.psd');
  assert.equal(url.searchParams.get('OSSAccessKeyId'), 'test-ak');
  assert.equal(url.searchParams.get('Expires'), String(1_700_000_000 + 1800));
  assert.equal(url.searchParams.get('response-content-disposition'), 'attachment; filename="artwork-9-8K-layers.psd"');
  assert.ok(url.searchParams.get('Signature'));

  const cnUrl = new URL(buildOssSignedDownloadUrl(cfg, 'temp-psd/video-library/v-1.mp4', {
    filename: '财神摆件-客厅.mp4',
    fallbackFilename: 'video-1.mp4',
    nowMs: 1_700_000_000_000,
    ttlSeconds: 1800,
  }));
  assert.equal(
    cnUrl.searchParams.get('response-content-disposition'),
    `attachment; filename="video-1.mp4"; filename*=UTF-8''${encodeURIComponent('财神摆件-客厅.mp4')}`
  );
  assert.ok(cnUrl.searchParams.get('Signature'));

  const inlineA = buildOssSignedInlineUrl(cfg, 'video-library/previews/a.preview-v2.mp4', {
    nowMs: 1_700_000_100_000,
    ttlSeconds: 7200,
    quantizeSeconds: 3600,
  });
  const inlineB = buildOssSignedInlineUrl(cfg, 'video-library/previews/a.preview-v2.mp4', {
    nowMs: 1_700_000_500_000,
    ttlSeconds: 7200,
    quantizeSeconds: 3600,
  });
  assert.equal(inlineA, inlineB, 'quantized inline preview URLs in same window should be identical for browser cache hits');
  assert.equal(new URL(inlineA).searchParams.get('response-content-disposition'), null);
});

test('uploadFileToOss uses internal endpoint first and falls back to public endpoint on network error', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oss-psd-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'artwork.psd');
  await writeFile(filePath, Buffer.alloc(1024, 7));

  const cfg = resolveOssPsdConfig({
    OSS_ACCESS_KEY_ID: 'ak',
    OSS_ACCESS_KEY_SECRET: 'secret',
    OSS_BUCKET: 'bucket-a',
    OSS_REGION: 'oss-cn-hangzhou',
  });

  const attempted = [];
  const res = await uploadFileToOss(cfg, {
    filePath,
    objectKey: 'temp-psd/test.psd',
    fetchImpl: async (url, init) => {
      attempted.push({ url: String(url), method: init.method, auth: init.headers.Authorization, len: init.headers['Content-Length'] });
      if (String(url).includes('-internal.')) throw new TypeError('fetch failed');
      return new Response('', { status: 200 });
    },
  });
  assert.equal(attempted.length, 2);
  assert.match(attempted[0].url, /-internal\.aliyuncs\.com\/temp-psd\/test\.psd$/);
  assert.match(attempted[1].url, /bucket-a\.oss-cn-hangzhou\.aliyuncs\.com\/temp-psd\/test\.psd$/);
  assert.match(attempted[0].auth, /^OSS ak:/);
  assert.equal(attempted[0].len, '1024');
  assert.equal(res.via, 'public');
  assert.equal(res.size, 1024);
});

test('parseByteRange handles valid, open-ended, suffix, and invalid ranges', () => {
  assert.equal(parseByteRange('', 1000), null);
  assert.deepEqual(parseByteRange('bytes=0-99', 1000), { start: 0, end: 99, length: 100 });
  assert.deepEqual(parseByteRange('bytes=500-', 1000), { start: 500, end: 999, length: 500 });
  assert.deepEqual(parseByteRange('bytes=500-5000', 1000), { start: 500, end: 999, length: 500 });
  assert.deepEqual(parseByteRange('bytes=-200', 1000), { start: 800, end: 999, length: 200 });
  assert.deepEqual(parseByteRange('bytes=1000-1200', 1000), { invalid: true });
  assert.deepEqual(parseByteRange('bytes=300-200', 1000), { invalid: true });
  assert.deepEqual(parseByteRange('items=0-10', 1000), { invalid: true });
  assert.equal(parseByteRange('bytes=0-10, 20-30', 1000), null);
});

test('createBandwidthThrottle preserves data integrity and paces throughput', async () => {
  assert.equal(createBandwidthThrottle(0), null);
  const payload = Buffer.alloc(48 * 1024, 0x5a);
  const throttle = createBandwidthThrottle(256 * 1024); // 256 KB/s -> ~187ms for 48 KB
  const started = Date.now();
  const chunks = [];
  for await (const chunk of Readable.from([payload]).pipe(throttle)) {
    chunks.push(chunk);
  }
  const elapsed = Date.now() - started;
  const out = Buffer.concat(chunks);
  assert.equal(out.length, payload.length);
  assert.ok(out.equals(payload));
  assert.ok(elapsed >= 120, `expected throttled duration >= 120ms, got ${elapsed}ms`);
});

test('resolveOssMediaConfig uses permanent video-library prefix and supports head/delete verification', async () => {
  const cfg = resolveOssMediaConfig({
    OSS_ACCESS_KEY_ID: 'ak',
    OSS_ACCESS_KEY_SECRET: 'secret',
    OSS_BUCKET: 'kelongai-psd-temp',
    OSS_REGION: 'oss-cn-wulanchabu',
  });
  assert.equal(cfg.prefix, 'video-library');
  assert.equal(resolveOssMediaConfig({
    OSS_ACCESS_KEY_ID: 'ak',
    OSS_ACCESS_KEY_SECRET: 'secret',
    OSS_BUCKET: 'kelongai-psd-temp',
    OSS_REGION: 'oss-cn-wulanchabu',
    OSS_VIDEO_LIBRARY_PERMANENT: '0',
  }), null);

  const headOk = await headOssObject(cfg, 'video-library/v1.mp4', {
    fetchImpl: async (url, init) => {
      assert.equal(init.method, 'HEAD');
      assert.match(String(url), /video-library\/v1\.mp4$/);
      return new Response('', { status: 200, headers: { 'content-length': '204800', etag: '"abc"' } });
    },
  });
  assert.deepEqual(headOk, { exists: true, size: 204800, etag: '"abc"' });

  const headMissing = await headOssObject(cfg, 'video-library/missing.mp4', {
    fetchImpl: async () => new Response('', { status: 404 }),
  });
  assert.deepEqual(headMissing, { exists: false, size: 0 });

  const deleted = await deleteOssObject(cfg, 'video-library/v1.mp4', {
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'DELETE');
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(deleted, true);
});

test('person-replacement pruneExpiredMedia cleans intermediates at 3d and full folders at 14d while sparing active jobs', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'pr-prune-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());

  const svc = createPersonReplacementService({
    getDb: () => db,
    root: dir,
    probe: async () => ({}),
    exec: async () => ({}),
    getConfig: () => ({}),
    fetchTask: async () => ({}),
  });
  // Trigger table creation
  svc.list('dev1');

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const seedJob = async (id, stage, ageDays, files) => {
    const jobDir = path.join(dir, id);
    await mkdir(jobDir, { recursive: true });
    for (const f of files) await writeFile(path.join(jobDir, f), 'data');
    const ts = now - ageDays * day;
    db.prepare('INSERT INTO person_replacement_jobs (id, request_id, device_id, data) VALUES (?, ?, ?, ?)')
      .run(id, `req-${id}`, 'dev1', JSON.stringify({ id, stage, createdAt: ts, updatedAt: ts, finishedAt: ts }));
  };

  await seedJob('old-done', 'completed', 20, ['source.mp4', 'masked.mp4', 'result.mp4']);
  await seedJob('mid-done', 'completed', 5, ['source.mp4', 'masked.mp4', 'generated.mp4', 'result.mp4']);
  await seedJob('fresh-done', 'completed', 1, ['source.mp4', 'masked.mp4', 'result.mp4']);
  await seedJob('active-old', 'generating', 20, ['source.mp4', 'masked.mp4']);

  const res = await svc.pruneExpiredMedia({ retentionDays: 14, intermediateDays: 3, nowMs: now });
  assert.deepEqual(res, { prunedJobs: 1, prunedIntermediates: 1 });
  assert.equal(existsSync(path.join(dir, 'old-done')), false, '14d+ completed folder should be pruned');
  assert.equal(existsSync(path.join(dir, 'mid-done', 'masked.mp4')), false, '3d+ intermediate should be pruned');
  assert.equal(existsSync(path.join(dir, 'mid-done', 'generated.mp4')), false, '3d+ intermediate should be pruned');
  assert.equal(existsSync(path.join(dir, 'mid-done', 'result.mp4')), true, '3d+ result.mp4 must stay');
  assert.equal(existsSync(path.join(dir, 'mid-done', 'source.mp4')), true, '3d+ source.mp4 must stay');
  assert.equal(existsSync(path.join(dir, 'fresh-done', 'masked.mp4')), true, 'recent job must not be touched');
  assert.equal(existsSync(path.join(dir, 'active-old', 'masked.mp4')), true, 'active job must never be pruned');
});

test('hashOssObject streams object over internal endpoint and returns exact size and sha256', async () => {
  const cfg = resolveOssMediaConfig({
    OSS_ACCESS_KEY_ID: 'ak',
    OSS_ACCESS_KEY_SECRET: 'secret',
    OSS_BUCKET: 'kelongai-psd-temp',
    OSS_REGION: 'oss-cn-wulanchabu',
  });
  const payload = Buffer.from('faststart-remuxed-video-bytes-1234567890');
  const expectedSha = createHash('sha256').update(payload).digest('hex');
  const result = await hashOssObject(cfg, 'video-library/sample.mp4', {
    fetchImpl: async (url, init) => {
      assert.match(String(url), /-internal\.aliyuncs\.com\/video-library\/sample\.mp4$/);
      assert.equal(init.method, 'GET');
      return new Response(payload, { status: 200 });
    },
  });
  assert.deepEqual(result, { exists: true, size: payload.length, sha256: expectedSha });
});
