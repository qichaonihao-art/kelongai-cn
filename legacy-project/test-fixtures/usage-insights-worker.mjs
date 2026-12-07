import { parentPort } from 'node:worker_threads';
globalThis.fetch = async (_url, options) => new Promise((resolve, reject) => {
  const respond = m => {
    if (m.type !== 'test-response') return;
    cleanup();
    resolve(new Response(JSON.stringify({ choices: [{ finish_reason: m.finishReason || 'stop', message: { content: m.content ?? JSON.stringify(m.output) } }] }), { status: m.status || 200 }));
  };
  const abort = () => { cleanup(); reject(new Error('aborted')); };
  const cleanup = () => { parentPort.off('message', respond); options.signal.removeEventListener('abort', abort); };
  parentPort.on('message', respond); options.signal.addEventListener('abort', abort, { once: true });
  parentPort.postMessage({ type: 'test-call', request: JSON.parse(options.body) });
});
await import('../usage-insights.mjs');
