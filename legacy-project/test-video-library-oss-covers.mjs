import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { setTimeout as wait } from 'node:timers/promises';

const root = await mkdtemp(path.join(os.tmpdir(), 'oss-covers-'));
const videos = path.join(root, 'videos');
const state = path.join(root, 'state');
await mkdir(videos);
await mkdir(state);
// Intercept transport only. Exercise real ffmpeg and SQLite without a live bucket.
const object = path.join(root, 'oss.mp4');
let gets = 0;
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  assert.equal(new URL(url).host, 'internal.test');
  if (options.method === 'PUT') await writeFile(object, await buffer(options.body));
  else assert.equal(options.method, 'HEAD');
  return new Response(null, { headers: { 'Content-Length': String((await readFile(object)).length) } });
};
const originalExec = childProcess.execFile;
const execAsync = promisify(originalExec);
const mockExec = (...args) => originalExec(...args);
mockExec[promisify.custom] = async (file, args, options) => {
  const start = args.indexOf('-protocol_whitelist');
  if (start >= 0) {
    gets++;
    const index = args.indexOf('-i');
    const url = new URL(args[index + 1]);
    assert.equal(url.host, 'internal.test');
    assert.ok(url.searchParams.get('Signature'));
    args.splice(start, index + 2 - start, '-i', object);
  }
  return execAsync(file, args, options);
};
childProcess.execFile = mockExec;
syncBuiltinESMExports();
Object.assign(process.env, {
  KELONG_SKIP_LISTEN: '1', RUNTIME_STATE_DIR: state, VIDEO_LIBRARY_DIR: videos,
  OSS_ACCESS_KEY_ID: 'test', OSS_ACCESS_KEY_SECRET: 'test', OSS_MEDIA_BUCKET: 'test',
  OSS_REGION: 'test', OSS_VIDEO_LIBRARY_PERMANENT: '1', OSS_USE_INTERNAL: '1',
  OSS_MEDIA_INTERNAL_ENDPOINT: 'https://internal.test',
  OSS_MEDIA_PUBLIC_ENDPOINT: 'http://127.0.0.1:1',
});
const { getCollectionDb, offloadVideoLibraryOriginalToOss, handleVideoLibraryThumbnail } = await import('./server.mjs');
const db = getCollectionDb();
async function cover() {
  const res = new PassThrough();
  res.writeHead = status => { res.status = status; };
  const bytes = buffer(res);
  await handleVideoLibraryThumbnail({}, res, '1');
  return { status: res.status, bytes: await bytes };
}
try {
  const temp = path.join(root, 'test.mp4');
  execFileSync('ffmpeg', ['-loglevel','error','-f','lavfi','-i','color=c=red:s=320x180:d=2','-c:v','mpeg4', temp]);
  const original = createHash('sha256').update(await readFile(temp)).digest('hex');
  const name = original + '.mp4';
  const jpg = path.join(videos, original + '.jpg');
  await rename(temp, path.join(videos, name));
  db.prepare('INSERT INTO video_library_items (id,folder_name,original_name,stored_name,sha256) VALUES (1,?,?,?,?)')
    .run('素材', 'test.mp4', name, original);
  assert.equal((await offloadVideoLibraryOriginalToOss(1)).offloaded, true);
  const row = db.prepare('SELECT * FROM video_library_items WHERE id=1').get();
  assert.notEqual(row.sha256, original);
  assert.ok(!existsSync(path.join(videos, name)));
  const bytes = await readFile(jpg);
  assert.equal(bytes.readUInt16BE(), 0xffd8);
  assert.deepEqual(await cover(), { status: 200, bytes });
  const alternate = path.join(videos, row.sha256 + '.jpg');
  await rename(jpg, alternate);
  assert.deepEqual(await cover(), { status: 200, bytes });
  assert.equal(gets, 0);
  await rm(alternate);
  await writeFile(jpg, '');
  const results = await Promise.all(Array.from({length: 8}, cover));
  assert.ok(results.every(r => r.status === 503 || r.status === 200));
  let restored;
  for (let i = 0; i < 100; i++) {
    await wait(50);
    restored = await cover();
    if (restored.status === 200) break;
  }
  assert.deepEqual(restored, { status: 200, bytes });
  assert.equal(gets, 1);
  console.log('PASS: remux, original and alternate covers, coalesced OSS recovery, cached JPEG');
} finally {
  globalThis.fetch = fetchOriginal;
  childProcess.execFile = originalExec;
  syncBuiltinESMExports();
  db.close();
  await rm(root, { recursive: true, force: true });
}
