import assert from 'node:assert/strict';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readdir, copyFile, symlink, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(tmpdir(), 'reverse-overlap-'));
const oldFetch = globalThis.fetch;
try {
  const src = import.meta.dirname;
  for (const name of await readdir(src)) {
    if (name.endsWith('.mjs') || name === 'package.json') await copyFile(path.join(src, name), path.join(dir, name));
  }
  for (const name of ['node_modules', 'copypilot-api']) await symlink(path.join(src, name), path.join(dir, name), 'dir');
  Object.assign(process.env, { KELONG_SKIP_LISTEN: '1', RUNTIME_STATE_DIR: dir,
    PUBLIC_BASE_URL: 'https://media.example.test', ARK_API_KEY: 'mock', VOLC_ASR_API_KEY: 'mock' });
  const server = await import(pathToFileURL(path.join(dir, 'server.mjs')));
  const token = 'a'.repeat(24);
  const clip = Buffer.from('sample-clip');
  await mkdir(path.join(dir, '.runtime-uploads'), { recursive: true });
  await writeFile(path.join(dir, '.runtime-uploads', token + '_clip.mp4'), clip);
  async function reverse(send) {
    const form = new FormData();
    form.append('question', '视频分析');
    form.append('clip_media_token', token);
    form.append('stream', 'true');
    const web = new Request('https://example.test', { method: 'POST', body: form });
    const req = new IncomingMessage(new Socket());
    req.headers = Object.fromEntries(web.headers);
    req.method = 'POST';
    req.complete = true;
    req.push(Buffer.from(await web.arrayBuffer()));
    req.push(null);
    const res = Object.assign(new EventEmitter(), {
      headers: {}, body: '', setHeader(k,v) { this.headers[k] = v; },
      writeHead() {}, write(s) { this.body += s; }, end() { this.writableEnded = true; this.emit('close'); },
    });
    globalThis.fetch = async (url, init) => {
      assert.ok(String(url).includes('/responses'));
      assert.equal(req.destroyed, true);
      return send(JSON.parse(init.body).input[0].content[0].video_url, res, init.signal);
    };
    await server.handleDoubaoMultimodal(req, res);
    assert.equal(res.headers['X-Video-Retry-Owner'], 'server');
    return res.body;
  }
  const direct = 'data:video/mp4;base64,' + clip.toString('base64');
  const ok = () => Response.json({output_text: '分析成功'});
  const slow = () => Response.json({error:{message:'Timeout while processing video_url'}}, {status:400});
  const sent = [];
  const body = await reverse(url => { sent.push(url); return sent.length === 1 ? slow() : ok(); });
  assert.match(sent[0], /^https:\/\/media\.example\.test\/uploads/);
  assert.equal(sent[1], direct);
  assert.match(body, /分析成功/);
  let calls = 0;
  assert.match(await reverse(() => { calls++; return slow(); }), /event: error/);
  assert.equal(calls, 2);
  let aborted = false;
  await reverse((url, res, signal) => {
    res.destroyed = true;
    res.emit('close');
    aborted = signal.aborted;
    throw signal.reason;
  });
  assert.ok(aborted);
  const waiting = Promise.withResolvers();
  globalThis.fetch = () => waiting.promise;
  const recognition = server.transcribeAudioWithVolcWordTimestamps({ audioUrl: 'https://audio.example.test/a.wav' });
  const overlapped = [];
  await reverse(url => { overlapped.push(url); return ok(); });
  assert.deepEqual(overlapped, [direct]);
  waiting.resolve(new Response('', { headers: { 'X-Api-Status-Code': '45000006' } }));
  await assert.rejects(recognition, error => error.volcCode === '45000006');
  const events = server.getCollectionDb().prepare('SELECT data FROM speech_events').all().map(row => JSON.parse(row.data));
  assert.ok(events.some(event => event.action === 'recognition' && event.code === '45000006'));
  assert.ok(events.some(event => event.concurrentEditor && event.transport[0] === 'inline'));
  console.log('reverse overlap tests passed');
} finally {
  globalThis.fetch = oldFetch;
  await rm(dir, {recursive:true,force:true});
}
