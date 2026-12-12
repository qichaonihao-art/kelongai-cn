// Exercises the real queue and persistence without sockets, paid APIs, or credentials.
import { parentPort } from 'node:worker_threads';
globalThis.fetch = async (_url, options) => new Promise((resolve, reject) => {
  const respond = message => {
    if (message.type !== 'test-response') return;
    cleanup();
    if (message.html) {
      resolve(new Response('<html><h1>Gateway response</h1></html>', { status: message.status, headers: { 'Content-Type': 'text/html' } }));
      return;
    }
    resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(message.analysis) } }] }), { status: message.status }));
  };
  const abort = () => { cleanup(); reject(new Error('aborted')); };
  const cleanup = () => { parentPort.off('message', respond); options.signal.removeEventListener('abort', abort); };
  parentPort.on('message', respond);
  options.signal.addEventListener('abort', abort, { once: true });
  parentPort.postMessage({ type: 'test-call', input: options.body });
});
await import('../model-learning.mjs');
