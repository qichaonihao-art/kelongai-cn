import { createHash, createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';

function trimValue(value) {
  return String(value ?? '').trim();
}

function normalizeOssRegion(region) {
  const clean = trimValue(region).replace(/^https?:\/\//i, '').replace(/\.aliyuncs\.com.*$/i, '').replace(/-internal$/i, '');
  if (!clean) return '';
  return clean.startsWith('oss-') ? clean : `oss-${clean}`;
}

function normalizeOrigin(endpoint, fallbackOrigin) {
  const clean = trimValue(endpoint).replace(/\/+$/, '');
  if (!clean) return fallbackOrigin;
  return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
}

export function resolveOssPsdConfig(env = process.env) {
  const accessKeyId = trimValue(env.OSS_ACCESS_KEY_ID);
  const accessKeySecret = trimValue(env.OSS_ACCESS_KEY_SECRET);
  const bucket = trimValue(env.OSS_BUCKET);
  const region = normalizeOssRegion(env.OSS_REGION);
  if (!accessKeyId || !accessKeySecret || !bucket || !region) return null;

  const defaultPublicOrigin = `https://${bucket}.${region}.aliyuncs.com`;
  const defaultInternalOrigin = `https://${bucket}.${region}-internal.aliyuncs.com`;
  const publicOrigin = normalizeOrigin(env.OSS_PUBLIC_ENDPOINT, defaultPublicOrigin);
  const useInternal = trimValue(env.OSS_USE_INTERNAL) !== '0';
  const internalOrigin = useInternal
    ? normalizeOrigin(env.OSS_INTERNAL_ENDPOINT, defaultInternalOrigin)
    : publicOrigin;
  const prefix = trimValue(env.OSS_PSD_PREFIX || 'temp-psd').replace(/^\/+|\/+$/g, '');
  const ttlSeconds = Math.max(300, Math.min(86400, Number(env.OSS_SIGNED_URL_TTL_SECONDS) || 3600));

  return {
    accessKeyId,
    accessKeySecret,
    bucket,
    region,
    publicOrigin,
    internalOrigin,
    useInternal,
    prefix,
    ttlSeconds,
  };
}

export function resolveOssMediaConfig(env = process.env) {
  if (trimValue(env.OSS_VIDEO_LIBRARY_PERMANENT) === '0') return null;
  const base = resolveOssPsdConfig({
    ...env,
    OSS_BUCKET: trimValue(env.OSS_MEDIA_BUCKET) || trimValue(env.OSS_BUCKET),
    OSS_PUBLIC_ENDPOINT: trimValue(env.OSS_MEDIA_PUBLIC_ENDPOINT) || trimValue(env.OSS_PUBLIC_ENDPOINT),
    OSS_INTERNAL_ENDPOINT: trimValue(env.OSS_MEDIA_INTERNAL_ENDPOINT) || trimValue(env.OSS_INTERNAL_ENDPOINT),
  });
  if (!base) return null;
  const prefix = trimValue(env.OSS_MEDIA_PREFIX || 'video-library').replace(/^\/+|\/+$/g, '');
  return { ...base, prefix };
}

function signOssV1(secret, stringToSign) {
  return createHmac('sha1', secret).update(stringToSign, 'utf8').digest('base64');
}

export function buildOssSignedInlineUrl(config, objectKey, { nowMs = Date.now(), ttlSeconds, quantizeSeconds = 3600 } = {}) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  const baseSec = Math.floor(nowMs / 1000);
  const ttl = Math.max(300, Number(ttlSeconds) || config.ttlSeconds || 3600);
  // Quantize expiry so repeated plays within the same window share an identical URL and hit browser cache.
  const q = Math.max(1, Number(quantizeSeconds) || 1);
  const expires = Math.ceil((baseSec + ttl) / q) * q;
  const canonicalResource = `/${config.bucket}/${key}`;
  const stringToSign = `GET\n\n\n${expires}\n${canonicalResource}`;
  const signature = signOssV1(config.accessKeySecret, stringToSign);
  const query = new URLSearchParams({
    OSSAccessKeyId: config.accessKeyId,
    Expires: String(expires),
    Signature: signature,
  });
  return `${config.publicOrigin}/${key}?${query.toString()}`;
}

export function buildOssSignedDownloadUrl(config, objectKey, { filename = 'artwork.psd', fallbackFilename = '', nowMs = Date.now(), ttlSeconds } = {}) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  const rawName = String(filename || 'artwork.psd').replace(/["\\\r\n]/g, '_');
  const isAscii = /^[\x20-\x7e]+$/.test(rawName);
  const safeFallback = String(fallbackFilename || (isAscii ? rawName : 'download.bin')).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const expires = Math.floor(nowMs / 1000) + Math.max(60, Number(ttlSeconds) || config.ttlSeconds || 3600);
  const disposition = isAscii
    ? `attachment; filename="${rawName}"`
    : `attachment; filename="${safeFallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`;
  const canonicalResource = `/${config.bucket}/${key}?response-content-disposition=${disposition}`;
  const stringToSign = `GET\n\n\n${expires}\n${canonicalResource}`;
  const signature = signOssV1(config.accessKeySecret, stringToSign);
  const query = new URLSearchParams({
    OSSAccessKeyId: config.accessKeyId,
    Expires: String(expires),
    Signature: signature,
    'response-content-disposition': disposition,
  });
  return `${config.publicOrigin}/${key}?${query.toString()}`;
}

export async function uploadFileToOss(config, { filePath, objectKey, contentType = 'image/vnd.adobe.photoshop', fetchImpl = globalThis.fetch, timeoutMs = 180_000 }) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  const info = await stat(filePath);
  const putToOrigin = async (origin) => {
    const date = new Date().toUTCString();
    const stringToSign = `PUT\n\n${contentType}\n${date}\n/${config.bucket}/${key}`;
    const signature = signOssV1(config.accessKeySecret, stringToSign);
    const response = await fetchImpl(`${origin}/${key}`, {
      method: 'PUT',
      headers: {
        Date: date,
        'Content-Type': contentType,
        'Content-Length': String(info.size),
        Authorization: `OSS ${config.accessKeyId}:${signature}`,
      },
      body: Readable.toWeb(createReadStream(filePath)),
      duplex: 'half',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`OSS 上传失败（HTTP ${response.status}）${text ? `: ${text.slice(0, 160)}` : ''}`);
    }
    return { objectKey: key, size: info.size, via: origin === config.internalOrigin && config.useInternal ? 'internal' : 'public' };
  };

  try {
    return await putToOrigin(config.internalOrigin);
  } catch (error) {
    // If running outside Aliyun VPC where -internal DNS cannot resolve, retry once via public endpoint.
    if (config.internalOrigin !== config.publicOrigin && !/HTTP \d{3}/.test(String(error?.message || ''))) {
      return await putToOrigin(config.publicOrigin);
    }
    throw error;
  }
}

export async function headOssObject(config, objectKey, { fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {}) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  const run = async (origin) => {
    const date = new Date().toUTCString();
    const stringToSign = `HEAD\n\n\n${date}\n/${config.bucket}/${key}`;
    const signature = signOssV1(config.accessKeySecret, stringToSign);
    const response = await fetchImpl(`${origin}/${key}`, {
      method: 'HEAD',
      headers: {
        Date: date,
        Authorization: `OSS ${config.accessKeyId}:${signature}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return { exists: false, size: 0 };
    if (!response.ok) throw new Error(`OSS 校验失败（HTTP ${response.status}）`);
    return {
      exists: true,
      size: Number(response.headers.get('content-length')) || 0,
      etag: String(response.headers.get('etag') || ''),
    };
  };
  try {
    return await run(config.internalOrigin);
  } catch (error) {
    if (config.internalOrigin !== config.publicOrigin && !/HTTP \d{3}/.test(String(error?.message || ''))) {
      return await run(config.publicOrigin);
    }
    throw error;
  }
}

export async function hashOssObject(config, objectKey, { fetchImpl = globalThis.fetch, timeoutMs = 120_000 } = {}) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  const run = async (origin) => {
    const date = new Date().toUTCString();
    const stringToSign = `GET\n\n\n${date}\n/${config.bucket}/${key}`;
    const signature = signOssV1(config.accessKeySecret, stringToSign);
    const response = await fetchImpl(`${origin}/${key}`, {
      method: 'GET',
      headers: {
        Date: date,
        Authorization: `OSS ${config.accessKeyId}:${signature}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return { exists: false, size: 0, sha256: '' };
    if (!response.ok) throw new Error(`OSS 读取校验失败（HTTP ${response.status}）`);
    const hash = createHash('sha256');
    let size = 0;
    if (response.body) {
      for await (const chunk of response.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        hash.update(buf);
      }
    }
    return {
      exists: true,
      size,
      sha256: hash.digest('hex'),
    };
  };
  try {
    return await run(config.internalOrigin);
  } catch (error) {
    if (config.internalOrigin !== config.publicOrigin && !/HTTP \d{3}/.test(String(error?.message || ''))) {
      return await run(config.publicOrigin);
    }
    throw error;
  }
}

export async function deleteOssObject(config, objectKey, { fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {}) {
  const key = String(objectKey || '').replace(/^\/+/, '');
  if (!key) return false;
  const run = async (origin) => {
    const date = new Date().toUTCString();
    const stringToSign = `DELETE\n\n\n${date}\n/${config.bucket}/${key}`;
    const signature = signOssV1(config.accessKeySecret, stringToSign);
    const response = await fetchImpl(`${origin}/${key}`, {
      method: 'DELETE',
      headers: {
        Date: date,
        Authorization: `OSS ${config.accessKeyId}:${signature}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return true;
    if (!response.ok) throw new Error(`OSS 删除失败（HTTP ${response.status}）`);
    return true;
  };
  try {
    return await run(config.internalOrigin);
  } catch (error) {
    if (config.internalOrigin !== config.publicOrigin && !/HTTP \d{3}/.test(String(error?.message || ''))) {
      return await run(config.publicOrigin);
    }
    throw error;
  }
}

export function parseByteRange(rangeHeader, fileSize) {
  const raw = trimValue(rangeHeader);
  if (!raw) return null;
  if (!/^bytes=/i.test(raw)) return { invalid: true };
  const spec = raw.slice(6).trim();
  // Multiple ranges are not needed for resumable downloads; ignore cleanly.
  if (spec.includes(',')) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (!match[1] && !match[2])) return { invalid: true };
  if (fileSize <= 0) return { invalid: true };

  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(fileSize - 1, Number(match[2])) : fileSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
      return { invalid: true };
    }
  }
  return { start, end, length: end - start + 1 };
}

export function createBandwidthThrottle(maxBytesPerSecond) {
  const rate = Number(maxBytesPerSecond) || 0;
  if (rate <= 0) return null;
  const maxSlice = Math.max(16 * 1024, Math.min(64 * 1024, Math.floor(rate / 4)));
  let nextAllowedAt = Date.now();
  let timer = null;

  return new Transform({
    transform(chunk, _encoding, callback) {
      let offset = 0;
      const pushNext = () => {
        if (this.destroyed) return;
        const end = Math.min(chunk.length, offset + maxSlice);
        const slice = chunk.subarray(offset, end);
        offset = end;
        this.push(slice);
        const now = Date.now();
        const sliceMs = (slice.length / rate) * 1000;
        nextAllowedAt = Math.max(now, nextAllowedAt) + sliceMs;
        const delay = Math.max(0, Math.round(nextAllowedAt - Date.now()));
        if (offset < chunk.length) {
          timer = setTimeout(pushNext, delay);
        } else if (delay > 0) {
          timer = setTimeout(() => {
            timer = null;
            callback();
          }, delay);
        } else {
          callback();
        }
      };
      pushNext();
    },
    destroy(err, callback) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      callback(err);
    },
  });
}
