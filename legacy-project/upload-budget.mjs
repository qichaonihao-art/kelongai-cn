// Budget covers multipart input bytes, not an estimate of total process RSS.
// Raw streams (library upload, voice source, etc.) already write directly to disk.
const MiB = 1024 * 1024;
const busy = () => Object.assign(new Error('大文件正在处理，请稍后再上传'), { statusCode: 429 });
const oversize = () => Object.assign(new Error('上传文件过大'), { statusCode: 413 });

export function createUploadBudget({ budget = 192 * MiB, slots = 4, waitMs = 20000 } = {}) {
  let used = 0, active = 0;
  const queue = [];
  const sessions = new WeakMap();

  function drain() {
    while (queue.length && active < slots && used + queue[0].size <= budget) {
      const item = queue.shift();
      item.detach();
      used += item.size;
      active++;
      item.resolve(() => {
        used -= item.size;
        active--;
        drain();
      });
    }
  }

  function reserve(req, size) {
    if (req.destroyed) throw new Error('上传已中断');
    if (queue.length >= 8) throw busy();
    return new Promise((resolve, reject) => {
      const cancel = () => {
        const index = queue.indexOf(item);
        if (index < 0) return;
        queue.splice(index, 1);
        item.detach();
        reject(req.destroyed ? new Error('上传已中断') : busy());
        drain();
      };
      const timer = setTimeout(cancel, waitMs);
      const item = { size, resolve, detach() {
        clearTimeout(timer);
        req.off('close', cancel);
      }};
      req.once('close', cancel);
      queue.push(item);
      drain();
    });
  }

  // Keep the reservation through conversion and submission, even after HTTP 202.
  async function run(req, route) {
    const session = {};
    sessions.set(req, session);
    try { return await route(); }
    finally {
      sessions.delete(req);
      if (session.pending) session.pending.then(session.release, session.release);
      else session.release?.();
    }
  }

  function hold(req, pending) {
    const session = sessions.get(req);
    if (session?.release) session.pending = pending;
  }

  async function parse(req, maxBytes = budget) {
    const session = sessions.get(req);
    const limit = Math.min(maxBytes, budget);
    const size = Number(req.headers['content-length'] ?? limit);
    let release;
    try {
      if (!Number.isSafeInteger(size) || size < 0 || size > limit) throw oversize();
      release = await reserve(req, size);
      if (req.destroyed) throw new Error('上传已中断');
      if (session) session.release = release;
      // Count real bytes as well, including chunked uploads without Content-Length.
      async function* bounded() {
        let received = 0;
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          received += chunk.byteLength;
          if (received > size) throw oversize();
          yield chunk;
        }
      }
      const request = new Request('http://localhost/upload', {
        method: req.method || 'POST', headers: req.headers, body: bounded(), duplex: 'half',
      });
      return await request.formData();
    } catch (error) {
      req.resume();
      throw error;
    } finally {
      if (!session || !session.release) release?.();
    }
  }

  return { run, hold, parse };
}
