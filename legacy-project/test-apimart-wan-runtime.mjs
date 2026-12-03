// Isolated SQLite and mocked HTTP only. No paid generation or upload requests.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createApimartWanRuntime } from './apimart-wan-runtime.mjs';

const db = new DatabaseSync(':memory:');
const baseUrl = 'https://relay.test/v1';
let time = 1700000000000;
let mode = 'ok';
let sequence = 0;
let posts = 0;
let uploads = 0;
let parallelUploads = 0;
let maxUploads = 0;
const status = new Map();
const requests = [];
const fetchImpl = async (url, options = {}) => {
  requests.push({ url, options });
  if (url.includes('/uploads/images')) {
    uploads++;
    maxUploads = Math.max(maxUploads, ++parallelUploads);
    await new Promise(resolve => setImmediate(resolve));
    parallelUploads--;
    if (mode === 'upload-fail') return Response.json({ error: { message: '上传额度不足' } }, { status: 402 });
    return Response.json({ url: `https://cdn.test/${uploads}.jpg`, expires_at: new Date(time + 3 * 86400000).toISOString() });
  }
  if (options.method === 'POST' && url.startsWith(baseUrl)) {
    posts++;
    if (mode === 'lost') throw new TypeError('fetch failed');
    if (mode === 'reject') return Response.json({ error: { message: 'bad input' } }, { status: 400 });
    if (mode === 'malformed') return Response.json({ code: 200, data: [] });
    const id = `task-${++sequence}`;
    status.set(id, 'processing');
    return Response.json({ code: 200, data: [{ task_id: id }] });
  }
  if (url.includes('/tasks/')) {
    const id = new URL(url).pathname.split('/').at(-1);
    if (mode === 'query-fail') throw new TypeError('fetch failed');
    return Response.json({ code: 200, data: { id, status: status.get(id) || 'processing' } });
  }
  return Response.json({ output: { task_id: 'official' } });
};
const make = () => createApimartWanRuntime({ getDb: () => db, baseUrl, getToken: () => 'test-token', fetchImpl, now: () => time });
const submit = (runtime, owner) => runtime.request(`${baseUrl}/videos/generations`, {
  method: 'POST', body: JSON.stringify({ model: 'wan3.0-video', prompt: 'test' }),
}, owner);
const runtime = make();

// Ten simultaneous requests, including another runtime sharing the same DB, admit two.
const other = make();
const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => submit(i % 2 ? runtime : other, `batch:${i}`)));
assert.equal(results.filter(r => r.status === 'fulfilled').length, 2);
assert.equal(posts, 2);
assert.ok(results.filter(r => r.status === 'rejected').every(r => r.reason.apimartCapacity));
await assert.rejects(submit(runtime, 'batch:0'), error => error.statusCode === 409);
assert.equal(posts, 2, 'same unfinished owner must not be re-submitted');
// Restart cannot reset the limit; a transient query failure cannot free a slot.
time += 11000;
mode = 'query-fail';
await assert.rejects(submit(make(), 'after-restart'), error => error.apimartCapacity);
assert.equal(posts, 2);
mode = 'ok';
status.set('task-1', 'completed');
time += 11000;
await submit(make(), 'after-completion');
assert.equal(posts, 3, 'terminal task releases capacity even without a browser polling it');
status.set('task-2', 'failed');
await runtime.request(`${baseUrl}/tasks/task-2`);
await submit(runtime, 'after-failure');
assert.equal(posts, 4);
// Official requests do not participate in the relay gate, even while it is full.
await runtime.request('https://official.test/video', { method: 'POST', body: '{}' });
assert.equal(posts, 4);

db.exec('DELETE FROM apimart_wan_admissions');
mode = 'lost';
await assert.rejects(submit(runtime, 'lost-response'));
assert.equal(db.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get('lost-response').phase, 'unknown');
const before = posts;
await assert.rejects(submit(make(), 'lost-response'), error => error.statusCode === 409);
assert.equal(posts, before, 'lost responses never trigger an automatic paid retry');
runtime.release('lost-response'); // The caller must require an explicit verified resubmission.
mode = 'reject';
await submit(runtime, 'definite-rejection');
assert.equal(db.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get('definite-rejection').phase, 'done');
mode = 'malformed';
await submit(runtime, 'malformed');
assert.equal(db.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get('malformed').phase, 'unknown');
runtime.bindTask('malformed', 'recovered');
status.set('recovered', 'completed');
mode = 'ok';
await runtime.request(`${baseUrl}/tasks/recovered`);
assert.equal(db.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get('malformed').phase, 'done');

const image = new File(['front'], 'front.jpg', { type: 'image/jpeg' });
const back = new File(['back'], 'back.jpg', { type: 'image/jpeg' });
const urls = await Promise.all([runtime.uploadImage(image), runtime.uploadImage(image), runtime.uploadImage(back)]);
assert.equal(uploads, 2);
assert.equal(urls[0], urls[1], 'coalesce concurrent uploads of identical bytes');
assert.notEqual(urls[0], urls[2]);
assert.equal(maxUploads, 1, 'upload at most one reference at a time');
await runtime.uploadImage(image);
assert.equal(uploads, 2);
assert.ok(requests.filter(r => r.url.includes('/uploads/')).every(r => r.url.endsWith('retention_days=3')));
time += 13 * 3600000;
await runtime.uploadImage(image);
assert.equal(uploads, 3, 'expired cache entries are uploaded again');
mode = 'upload-fail';
const bad = new File(['new'], 'new.jpg', { type: 'image/jpeg' });
await assert.rejects(runtime.uploadImage(bad), /上传额度不足/);
mode = 'ok';
await runtime.uploadImage(bad);
assert.equal(uploads, 5, 'failed uploads do not poison the cache');
await assert.rejects(runtime.uploadImage(new File(['gif'], 'x.gif', { type: 'image/gif' })), /仅支持/);
db.close();
// First upgrade adopts outstanding legacy jobs instead of admitting two extra jobs.
const legacy = new DatabaseSync(':memory:');
legacy.exec(`CREATE TABLE painting_batch_runs(batch_run_id TEXT, model TEXT);
  CREATE TABLE painting_batch_tasks(id INTEGER, batch_run_id TEXT, seedance_task_id TEXT, status TEXT);
  INSERT INTO painting_batch_runs VALUES ('old', 'apimart-wan3.0-video');
  INSERT INTO painting_batch_tasks VALUES (1, 'old', 'apimart-wan3_old-active', 'rendering');
  INSERT INTO painting_batch_tasks VALUES (2, 'old', '', 'needs_review');
  INSERT INTO painting_batch_tasks VALUES (3, 'old', '', 'prompt_ready');`);
const upgraded = createApimartWanRuntime({ getDb: () => legacy, baseUrl, getToken: () => 'test-token', fetchImpl, limit: 2 });
await assert.rejects(submit(upgraded, 'batch:3'), error => error.apimartCapacity);
assert.equal(legacy.prepare('SELECT COUNT(*) n FROM apimart_wan_admissions').get().n, 2);
upgraded.release('batch:2');
await submit(upgraded, 'batch:3');
assert.equal(legacy.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get('batch:3').phase, 'active');
legacy.close();
// Explicit four-task configuration can safely return to the restored default of two.
const fourDb = new DatabaseSync(':memory:');
const makeFour = (options = {}) => createApimartWanRuntime({ getDb: () => fourDb, baseUrl, getToken: () => 'test-token', fetchImpl, now: () => time, limit: 4, ...options });
const four = makeFour();
const fourOther = makeFour();
const beforeFour = posts;
const fourResults = await Promise.allSettled(Array.from({length: 10}, (_, i) => submit(i % 2 ? four : fourOther, `four:${i}`)));
assert.equal(fourResults.filter(r => r.status === 'fulfilled').length, 4);
assert.equal(posts - beforeFour, 4, 'explicit four-task configuration is shared across runtimes/devices');
assert.equal(fourResults.filter(r => r.status === 'rejected' && r.reason.apimartCapacity).length, 6);
await assert.rejects(submit(makeFour(), 'four:restart'), error => error.apimartCapacity);
const lowered = makeFour({limit: undefined});
await assert.rejects(submit(lowered, 'lowered:new'), error => error.apimartCapacity);
const activeIds = fourDb.prepare("SELECT task_id FROM apimart_wan_admissions WHERE phase='active'").all().map(row => row.task_id);
for (const id of activeIds.slice(0, 2)) {
  status.set(id, 'completed');
  await lowered.request(`${baseUrl}/tasks/${id}`);
}
await assert.rejects(submit(lowered, 'lowered:new'), error => error.apimartCapacity, 'two remaining jobs fill the restored limit');
status.set(activeIds[2], 'completed');
await lowered.request(`${baseUrl}/tasks/${activeIds[2]}`);
await submit(lowered, 'lowered:new');
assert.equal(fourDb.prepare("SELECT COUNT(*) n FROM apimart_wan_admissions WHERE phase <> 'done'").get().n, 2);
fourDb.close();
console.log('PASS: restored default two-task admission and safe rollback from four drains existing jobs');
console.log('PASS: relay global admission, restart safety, original-task reconciliation, unknown outcomes, official isolation, serialized cached image hosting');
