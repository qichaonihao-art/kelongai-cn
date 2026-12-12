import { createHash, createHmac, randomBytes } from 'node:crypto';

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10 * 1000;

function sha256Hex(input) {
  return createHash('sha256').update(input || '', 'utf8').digest('hex');
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function rfc3986Encode(value) {
  return encodeURIComponent(String(value ?? ''))
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

function parseAmount(raw) {
  if (raw == null || raw === '') return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// Volcengine OpenAPI V4 signature (HMAC-SHA256)
export function buildVolcengineSignedRequest({
  accessKey,
  secretKey,
  host = 'billing.volcengineapi.com',
  region = 'cn-north-1',
  service = 'billing',
  action = 'QueryBalanceAcct',
  version = '2022-01-01',
  now = new Date(),
}) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const xDate = iso; // YYYYMMDDTHHMMSSZ
  const shortDate = iso.slice(0, 8);
  const queryPairs = [
    ['Action', action],
    ['Version', version],
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalQuery = queryPairs.map(([k, v]) => `${rfc3986Encode(k)}=${rfc3986Encode(v)}`).join('&');
  const payloadHash = sha256Hex('');
  const signedHeaders = 'host;x-content-sha256;x-date';
  const canonicalHeaders = `host:${host}\nx-content-sha256:${payloadHash}\nx-date:${xDate}\n`;
  const canonicalRequest = ['GET', '/', canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${shortDate}/${region}/${service}/request`;
  const stringToSign = ['HMAC-SHA256', xDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(secretKey, shortDate);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization = `HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    url: `https://${host}/?${canonicalQuery}`,
    headers: {
      Host: host,
      'X-Date': xDate,
      'X-Content-Sha256': payloadHash,
      Authorization: authorization,
    },
  };
}

// Aliyun BSS OpenAPI RPC V1 signature (HMAC-SHA1)
export function buildAliyunSignedUrl({
  accessKeyId,
  accessKeySecret,
  host = 'business.aliyuncs.com',
  action = 'QueryAccountBalance',
  version = '2017-12-14',
  now = new Date(),
  nonce = randomBytes(8).toString('hex'),
}) {
  const timestamp = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const params = {
    AccessKeyId: accessKeyId,
    Action: action,
    Format: 'JSON',
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: nonce,
    SignatureVersion: '1.0',
    Timestamp: timestamp,
    Version: version,
  };
  const sortedKeys = Object.keys(params).sort();
  const canonicalizedQuery = sortedKeys
    .map((k) => `${rfc3986Encode(k)}=${rfc3986Encode(params[k])}`)
    .join('&');
  const stringToSign = `GET&%2F&${rfc3986Encode(canonicalizedQuery)}`;
  const signature = createHmac('sha1', `${accessKeySecret}&`).update(stringToSign, 'utf8').digest('base64');
  return `https://${host}/?${canonicalizedQuery}&Signature=${rfc3986Encode(signature)}`;
}

export function createAccountBalanceService({
  getCredentials,
  fetchImpl = fetch,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  let cached = null;
  let cachedAt = 0;

  async function queryVolcengine(creds) {
    const accessKey = String(creds?.volcAccessKey || '').trim();
    const secretKey = String(creds?.volcSecretKey || '').trim();
    if (!accessKey || !secretKey) {
      return {
        provider: 'volcengine',
        label: '火山引擎',
        status: 'unconfigured',
        envHint: 'VOLC_BILLING_ACCESS_KEY / VOLC_BILLING_SECRET_KEY',
      };
    }
    try {
      const req = buildVolcengineSignedRequest({ accessKey, secretKey });
      const res = await fetchImpl(req.url, {
        method: 'GET',
        headers: req.headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ResponseMetadata?.Error) {
        const msg = json?.ResponseMetadata?.Error?.Message || json?.ResponseMetadata?.Error?.Code || `HTTP ${res.status}`;
        return { provider: 'volcengine', label: '火山引擎', status: 'error', error: String(msg).slice(0, 160) };
      }
      const r = json?.Result || {};
      const availableBalance = parseAmount(r.AvailableBalance);
      const cashBalance = parseAmount(r.CashBalance);
      const arrearsBalance = parseAmount(r.ArrearsBalance) || 0;
      const creditLimit = parseAmount(r.CreditLimit) || 0;
      return {
        provider: 'volcengine',
        label: '火山引擎',
        status: 'ok',
        availableBalance: availableBalance ?? cashBalance ?? 0,
        cashBalance: cashBalance ?? availableBalance ?? 0,
        arrearsBalance,
        creditLimit,
        currency: 'CNY',
      };
    } catch (error) {
      return {
        provider: 'volcengine',
        label: '火山引擎',
        status: 'error',
        error: String(error?.message || '查询失败').slice(0, 160),
      };
    }
  }

  async function queryAliyun(creds) {
    const accessKeyId = String(creds?.aliyunAccessKeyId || '').trim();
    const accessKeySecret = String(creds?.aliyunAccessKeySecret || '').trim();
    if (!accessKeyId || !accessKeySecret) {
      return {
        provider: 'aliyun',
        label: '阿里云（千问）',
        status: 'unconfigured',
        envHint: 'ALIYUN_BILLING_ACCESS_KEY_ID / ALIYUN_BILLING_ACCESS_KEY_SECRET',
      };
    }
    try {
      const url = buildAliyunSignedUrl({ accessKeyId, accessKeySecret });
      const res = await fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.Success === false || (json?.Code && json.Code !== '200' && json.Code !== 'Success')) {
        const msg = json?.Message || json?.Code || `HTTP ${res.status}`;
        return { provider: 'aliyun', label: '阿里云（千问）', status: 'error', error: String(msg).slice(0, 160) };
      }
      const d = json?.Data || {};
      const availableBalance = parseAmount(d.AvailableAmount);
      const cashBalance = parseAmount(d.AvailableCashAmount);
      const creditLimit = parseAmount(d.CreditAmount) || 0;
      return {
        provider: 'aliyun',
        label: '阿里云（千问）',
        status: 'ok',
        availableBalance: availableBalance ?? cashBalance ?? 0,
        cashBalance: cashBalance ?? availableBalance ?? 0,
        arrearsBalance: 0,
        creditLimit,
        currency: String(d.Currency || 'CNY'),
      };
    } catch (error) {
      return {
        provider: 'aliyun',
        label: '阿里云（千问）',
        status: 'error',
        error: String(error?.message || '查询失败').slice(0, 160),
      };
    }
  }

  async function getBalances({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && cached && now - cachedAt < cacheTtlMs) {
      return { ...cached, fromCache: true };
    }
    const creds = typeof getCredentials === 'function' ? getCredentials() : {};
    const [volcengine, aliyun] = await Promise.all([
      queryVolcengine(creds),
      queryAliyun(creds),
    ]);
    cached = {
      ok: true,
      fetchedAt: new Date(now).toISOString(),
      accounts: [volcengine, aliyun],
    };
    cachedAt = now;
    return { ...cached, fromCache: false };
  }

  return { getBalances };
}
