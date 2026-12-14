// node --import tsx test-reverse-retry.mjs
import assert from 'node:assert/strict';
import { sendCreativeMessage } from './src/lib/creative.ts';
const previousFetch = globalThis.fetch;
try {
  const requests = [];
  globalThis.fetch = async url => {
    requests.push(url);
    return new Response('event: error\ndata: {"error":"豆包视频处理超时"}\n\n', {
      headers: { 'Content-Type': 'text/event-stream', 'X-Video-Retry-Owner': 'server' },
    });
  };
  await assert.rejects(sendCreativeMessage({
    question: '视频反推', history: [], media: { kind: 'video', serverMediaToken: 'a'.repeat(24) },
  }), /豆包视频处理超时/);
  assert.deepEqual(requests, ['/api/doubao/multimodal']);
  console.log('no duplicate browser retry');
} finally {
  globalThis.fetch = previousFetch;
}
