import { createHmac, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { buildOssSignedInlineUrl, deleteOssObject } from './oss-psd-transfer.mjs';

// Short-lived tickets are scoped to a single temporary object. Never accept
// a browser-provided object key or URL as an import source.
const pending = new Map();
export function prepareDirect(config, size, mime) {
  if (!config?.useInternal || !config.publicOrigin.startsWith('https://') ||
      !Number.isSafeInteger(size) || size <= 0 || size > 1024 ** 3 ||
      !/^video\/[a-z0-9.+-]+$/i.test(mime) || pending.size >= 128) return null;
  const id = randomBytes(24).toString('hex');
  const key = config.prefix + '/incoming/' + randomBytes(24).toString('hex');
  const expiration = new Date(Date.now() + 15 * 60_000).toISOString();
  const policy = Buffer.from(JSON.stringify({ expiration, conditions: [
    { bucket: config.bucket }, { key }, { 'Content-Type': mime },
    ['content-length-range', size, size],
  ] })).toString('base64');
  const ticket = { key, size, mime, config, busy: false };
  pending.set(id, ticket);
  function discard() {
    if (ticket.busy) return setTimeout(discard, 60_000).unref();
    if (pending.delete(id)) void deleteOssObject(config, key).catch(() => {});
  }
  setTimeout(discard, 20 * 60_000).unref();
  return { id, url: config.publicOrigin + '/', fields: {
    key, policy, OSSAccessKeyId: config.accessKeyId, 'Content-Type': mime,
    Signature: createHmac('sha1', config.accessKeySecret).update(policy).digest('base64'),
  }};
}

export async function importDirect(id, mime, consume) {
  const ticket = pending.get(id);
  if (!ticket || ticket.mime !== mime || ticket.busy) throw new Error('直传凭证不可用');
  ticket.busy = true;
  const { config, key, size } = ticket;
  try {
    const url = buildOssSignedInlineUrl({ ...config, publicOrigin: config.internalOrigin }, key);
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(180_000) });
    if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) !== size ||
        response.headers.get('content-encoding')) {
      await response.body?.cancel();
      throw new Error('直传文件校验失败');
    }
    await consume(Readable.fromWeb(response.body), size);
    pending.delete(id);
    void deleteOssObject(config, key).catch(() => console.warn('[library] temporary upload cleanup failed'));
  } finally {
    ticket.busy = false;
  }
}
