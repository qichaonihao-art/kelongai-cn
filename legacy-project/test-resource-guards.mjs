import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setImmediate as tick } from 'node:timers/promises';
import { createUploadBudget } from './upload-budget.mjs';
import { createVideoSubmissions } from './video-submissions.mjs';
import { streamSeparatedAudio, fingerprintVocal } from './voice-transfer.mjs';
import { retainMediaFiles, removeMediaWhenUnused, scheduleProtectedCleanup } from './media-lifetime.mjs';

async function directory(t) {
  const root = await mkdtemp(join(tmpdir(), 'media-guards-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('low disk skips live leases, idle recovery files and restored transfer names', async t => {
  const root = await directory(t);
  process.env.KELONG_SKIP_LISTEN = '1';
  process.env.RUNTIME_STATE_DIR = root;
  process.env.VIDEO_LIBRARY_DIR = join(root, 'library');
  const { canPruneUpload } = await import('./server.mjs');
  const hour = 3600000, now = Date.now();
  for (const name of ['a_vt_source','a_vt_music.wav','a_copy_transfer.mp3','a_copy_package.tar.gz']) {
    assert.equal(canPruneUpload(name, now - 23 * hour, now), false);
    assert.equal(canPruneUpload(name, now - 25 * hour, now), true);
  }
  const file = join(root, 'ordinary');
  assert.equal(canPruneUpload(file, now - 5 * hour, now), false);
  assert.equal(canPruneUpload(file, now - 7 * hour, now), true);
  const release = retainMediaFiles([file]);
  assert.equal(canPruneUpload(file, 0), false);
  release();
  scheduleProtectedCleanup(file, hour);
  assert.equal(canPruneUpload(file, 0), false);
  await removeMediaWhenUnused(file);
  assert.equal(canPruneUpload(file, 0), true);
});

test('audio streams preserve bytes and fingerprint; partial or empty retries leave no file behind', async t => {
  const root = await directory(t);
  const file = join(root,'music.wav');
  const bytes = Buffer.alloc(200000, 9);
  await streamSeparatedAudio(Readable.from([bytes,bytes]), file);
  assert.equal(await fingerprintVocal(file), createHash('sha256').update(bytes).update(bytes).digest('hex'));
  await assert.rejects(streamSeparatedAudio(Readable.from([]), file), /为空/);
  await assert.rejects(streamSeparatedAudio(Readable.from([bytes,bytes]), file, bytes.length), /过大/);
  async function* broken() { yield bytes; throw new Error('interrupted'); }
  await assert.rejects(streamSeparatedAudio(broken(), file), /interrupted/);
  assert.deepEqual(await readdir(root), ['music.wav']);
  assert.deepEqual(await readFile(file), Buffer.concat([bytes,bytes]));
});

const body = Buffer.from('--x\r\nContent-Disposition: form-data; name="prompt"\r\n\r\nhello\r\n--x--\r\n');
function request(length = body.length) {
  const req = Readable.from([body.subarray(0,5), body.subarray(5)]);
  req.headers = { 'content-type': 'multipart/form-data; boundary=x' };
  if (length !== null) req.headers['content-length'] = String(length);
  return req;
}

test('upload byte reservation precedes parsing and survives early video receipt', async () => {
  const gate = createUploadBudget({ budget: body.length + 1 });
  const jobs = createVideoSubmissions({ get() {}, put() { return true; } });
  const a = request(), b = request();
  let finish;
  await gate.run(a, async () => {
    assert.equal((await gate.parse(a)).get('prompt'), 'hello');
    const receipt = jobs.start('a', 'hash', async done => {
      await new Promise(resolve => { finish = resolve; });
      done(200, {taskId:'remote'});
    }, pending => gate.hold(a, pending));
    assert.equal(receipt.code, 202);
  });
  const next = gate.run(b, () => gate.parse(b));
  await tick();
  assert.equal(b.readableDidRead, false);
  finish();
  assert.equal((await next).get('prompt'), 'hello');
});

test('reject oversized declarations, actual chunk overflow, abort and timeout; release every slot', async () => {
  const gate = createUploadBudget({ budget: 1024, slots: 1, waitMs: 40 });
  for (const req of [request(1025),request(null),request(5)]) {
    await assert.rejects(gate.run(req, () => gate.parse(req, body.length - 1)), {statusCode:413});
  }
  const a = request();
  await assert.rejects(gate.run(a, async () => {
    await gate.parse(a);
    const aborted = request();
    const waiting = gate.parse(aborted);
    aborted.destroy();
    await assert.rejects(waiting, /中断/);
    await assert.rejects(gate.parse(request()), {statusCode:429});
    throw new Error('route failure');
  }), /route failure/);
  assert.equal((await gate.parse(request(null))).get('prompt'), 'hello');
});
