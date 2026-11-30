import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagnoseCreativeFailure } from './request-failure-diagnostics.mjs';

const highLoad = { highLoad: true, lowMemory: false };
const upstream = diagnoseCreativeFailure({ source: 'video', stage: 'read_upstream_response', upstreamStatus: 504, pressure: highLoad, requestId: 'upstream' });
assert.equal(upstream.origin, 'upstream');
assert.match(upstream.message, /视频模型接口返回 HTTP 504/);
assert.match(upstream.message, /同时监测到服务器系统负载偏高，尚不能确定/);
assert.match(upstream.message, /请先核对任务记录/);
const uncertain = diagnoseCreativeFailure({ source: 'doubao', stage: 'request_upstream', timeout: true, requestId: 'timeout' });
assert.equal(uncertain.origin, 'connection');
assert.doesNotMatch(uncertain.message, /负载偏高|服务器压力大/);
const preSubmit = diagnoseCreativeFailure({ source: 'video', stage: 'prepare_media', timeout: true });
assert.doesNotMatch(preSubmit.message, /模型可能已受理/);
const brokenConnection = diagnoseCreativeFailure({ source: 'video', stage: 'request_upstream', networkError: true });
assert.match(brokenConnection.message, /连接中断/);
assert.match(brokenConnection.message, /模型可能已受理/);
assert.doesNotMatch(brokenConnection.message, /连接.*超时/);

process.env.RUNTIME_STATE_DIR = mkdtempSync(join(tmpdir(), 'kelong-diagnostics-test-'));
process.env.KELONG_SKIP_LISTEN = '1';
process.env.ARK_API_KEY = 'test';
process.env.SEEDANCE_API_KEY = 'test';
globalThis.fetch = async () => Response.json({ error: { message: 'gateway timeout' } }, { status: 504 });
const server = await import('./server.mjs');
function req(body, url) {
  const callbacks = {};
  const request = { url, method: 'POST', headers: { host: 'localhost' }, on(event, callback) { callbacks[event] = callback; return this; }, destroy() {} };
  queueMicrotask(() => { callbacks.data?.(JSON.stringify(body)); callbacks.end?.(); });
  return request;
}
function res() {
  return { status: 0, body: '', writeHead(status) { this.status = status; }, write(chunk) { this.body += String(chunk); }, end(body) { this.body += String(body || ''); } };
}
const doubao = res();
await server.handleDoubaoMultimodal(req({ question: '分析这段视频', stream: false }, '/api/doubao/multimodal'), doubao);
assert.equal(doubao.status, 504);
assert.equal(JSON.parse(doubao.body).diagnostic.origin, 'upstream');
assert.match(JSON.parse(doubao.body).diagnostic.message, /豆包接口返回 HTTP 504/);
const doubaoStream = res();
await server.handleDoubaoMultimodal(req({ question: '分析这段视频', stream: true }, '/api/doubao/multimodal'), doubaoStream);
assert.equal(doubaoStream.status, 200); // SSE status was already sent before the upstream error.
assert.match(doubaoStream.body, /豆包接口返回 HTTP 504/);
assert.match(doubaoStream.body, /请求编号/);
const video = res();
await server.handleSeedanceCreateTask(req({ prompt: '展示摆件', model: 'doubao-seedance-2-0-260128', resolution: '720p', ratio: '9:16', duration: 6 }, '/api/seedance/tasks'), video);
assert.equal(video.status, 504);
assert.equal(JSON.parse(video.body).diagnostic.origin, 'upstream');
assert.match(JSON.parse(video.body).diagnostic.message, /模型可能已受理/);
globalThis.fetch = async () => { throw new DOMException('connection timed out', 'TimeoutError'); };
const uncertainVideo = res();
await server.handleSeedanceCreateTask(req({ prompt: '展示摆件', model: 'doubao-seedance-2-0-260128', resolution: '720p', ratio: '9:16', duration: 6 }, '/api/seedance/tasks'), uncertainVideo);
assert.equal(uncertainVideo.status, 500); // Preserve the existing status behavior.
assert.equal(JSON.parse(uncertainVideo.body).diagnostic.origin, 'connection');
assert.match(JSON.parse(uncertainVideo.body).diagnostic.message, /模型可能已受理/);
console.log('PASS: observed upstream 504, uncertain timeout, pressure caveat and submission safety.');
