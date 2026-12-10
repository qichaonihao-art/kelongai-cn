import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { writeOpeningJson } from './creative-opening-store.mjs';
import path from 'node:path';

export const DEFAULT_OPENING_COLLECTOR_MODEL = 'doubao-seed-2-1-lite-260915';
export const DEFAULT_OPENING_COLLECTOR_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';

export const SOURCE_MODULE_PRIORITY = {
  copy_transfer: 3,
  voice_transfer: 3,
  voice_clone: 3,
  online_extract: 1,
  local_extract: 1,
};

export const SOURCE_MODULE_LABELS = {
  copy_transfer: '文案转移',
  voice_transfer: '音色转移',
  voice_clone: '声音克隆',
  online_extract: '在线提取',
  local_extract: '本地提取',
};

const TEST_TEXT_PATTERN = /^(?:你好|测试|试听|喂喂|123|hello|test|这是一段测试)/i;

export function normalizeOpeningComparable(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim();
}

export function openingFingerprint(text) {
  const norm = normalizeOpeningComparable(text).slice(0, 60);
  if (!norm) return '';
  return createHash('sha256').update(norm).digest('hex').slice(0, 20);
}

export function fullTextHash(text) {
  const norm = normalizeOpeningComparable(text);
  if (!norm) return '';
  return createHash('sha256').update(norm).digest('hex').slice(0, 24);
}

export function openingSimilarity(a, b) {
  const na = normalizeOpeningComparable(a);
  const nb = normalizeOpeningComparable(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 4 || nb.length < 4) return 0;
  if (na.includes(nb) || nb.includes(na)) {
    return Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
  }
  const bigrams = (str) => {
    const set = new Set();
    for (let i = 0; i < str.length - 1; i += 1) set.add(str.slice(i, i + 2));
    return set;
  };
  const sa = bigrams(na);
  const sb = bigrams(nb);
  let overlap = 0;
  for (const bg of sa) if (sb.has(bg)) overlap += 1;
  return (2 * overlap) / (sa.size + sb.size);
}

export function findSimilarOpening(text, openings, threshold = 0.72) {
  const candidate = String(text || '').trim();
  if (!candidate || !Array.isArray(openings) || !openings.length) return null;
  let best = null;
  let bestScore = 0;
  for (const item of openings) {
    const score = Math.max(
      openingSimilarity(candidate, item.openingText || ''),
      item.templateText ? openingSimilarity(candidate, item.templateText) : 0,
    );
    if (score >= threshold && score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

function extractResponsesJsonText(result) {
  if (!result || typeof result !== 'object') return '';
  if (typeof result.output_text === 'string' && result.output_text.trim()) return result.output_text.trim();
  const choiceContent = result?.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string' && choiceContent.trim()) return choiceContent.trim();
  const output = Array.isArray(result.output) ? result.output : [];
  const parts = [];
  for (const item of output) {
    if (!item || typeof item !== 'object' || String(item.type || '').toLowerCase().includes('reasoning')) continue;
    if (Array.isArray(item.content)) {
      for (const block of item.content) {
        if (!block || typeof block !== 'object' || String(block.type || '').toLowerCase().includes('reasoning')) continue;
        if (typeof block.text === 'string' && block.text.trim()) parts.push(block.text.trim());
      }
    }
  }
  return parts.join('\n').trim();
}

function parseJsonObject(text) {
  const stripped = String(text || '').replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  try {
    return JSON.parse(stripped);
  } catch (err) {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(stripped.slice(start, end + 1));
    throw err;
  }
}

export function isEligibleCandidateText(text) {
  const raw = String(text || '').trim();
  const clean = normalizeOpeningComparable(raw);
  if (clean.length < 20) return false;
  if (TEST_TEXT_PATTERN.test(raw)) return false;
  return true;
}

export function createCreativeOpeningCollector({
  runtimeStateDir,
  getApiKey,
  baseUrl = DEFAULT_OPENING_COLLECTOR_BASE_URL,
  model = DEFAULT_OPENING_COLLECTOR_MODEL,
  loadOpenings,
  mutateOpenings,
  createOpeningItem,
  onUsage = () => {},
  fetchImpl = fetch,
  timing = {},
}) {
  const stateFile = path.join(runtimeStateDir, 'creative-opening-collector.json');
  const cfg = {
    intervalMs: 5000,
    cooldownMs: 15000,
    timeoutMs: 90000,
    maxQueue: 200,
    maxIgnored: 1000,
    maxSeenHashes: 2000,
    maxAttempts: 4,
    retryBaseMs: 15000,
    maxFailed: 200,
    ...timing,
  };

  let loading;
  let state = { queue: [], ignoredFingerprints: [], seenHashes: [], failed: [], overflowCount: 0 };
  let busy = false;
  let lastRunAt = 0;
  let timer = null;
  let writes = Promise.resolve();

  function ensureLoaded() {
    loading ??= (async () => {
      const raw = await readFile(stateFile, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (raw === null) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed?.queue)) throw new Error('开头沉淀队列文件格式异常');
      state = {
        queue: parsed.queue.map(item => ({ ...item, id: item.id || `legacy:${item.hash}:${item.createdAt}` })),
        ignoredFingerprints: Array.isArray(parsed.ignoredFingerprints) ? parsed.ignoredFingerprints : [],
        seenHashes: Array.isArray(parsed.seenHashes) ? parsed.seenHashes : [],
        failed: Array.isArray(parsed.failed) ? parsed.failed : [],
        overflowCount: Number(parsed.overflowCount) || 0,
      };
    })().catch(error => {
      loading = undefined;
      throw error;
    });
    return loading;
  }

  function changeState(change) {
    const write = writes.then(async () => {
      await ensureLoaded();
      const next = structuredClone(state);
      const result = change(next);
      await writeOpeningJson(stateFile, { version: 1, ...next, updatedAt: new Date().toISOString() });
      state = next;
      return result;
    });
    writes = write.catch(() => {});
    return write;
  }

  function rememberSeenHash(next, hash) {
    if (hash && !next.seenHashes.includes(hash)) next.seenHashes.push(hash);
    next.seenHashes = next.seenHashes.slice(-cfg.maxSeenHashes);
  }

  function isIgnored(candidate, openingText) {
    return [candidate.fp, candidate.hash, openingFingerprint(openingText)]
      .some(value => value && state.ignoredFingerprints.includes(value));
  }

  function reuseOpening(openings, openingId, videoUrl) {
    return openings.map(item => item.id === openingId ? {
      ...item,
      reuseCount: Math.max(1, Number(item.reuseCount || 1)) + 1,
      ...(!item.videoUrl && videoUrl ? { videoUrl } : {}),
      updatedAt: new Date().toISOString(),
    } : item);
  }

  async function capture({ text, sourceModule = 'copy_transfer', videoUrl = '', platform = '', productName = '' } = {}) {
    const trimmed = String(text || '').trim().slice(0, 4000);
    if (!isEligibleCandidateText(trimmed)) return { queued: false, reason: 'ineligible' };
    const hash = fullTextHash(trimmed);
    const fp = openingFingerprint(trimmed);
    const priority = SOURCE_MODULE_PRIORITY[sourceModule] || 1;
    videoUrl = String(videoUrl || '').trim().slice(0, 500);

    const result = await mutateOpenings(async openings => {
      await ensureLoaded();
      if (isIgnored({ fp, hash })) return { result: { queued: false, reason: 'ignored' } };
      const existing = state.queue.find(item => item.hash === hash || item.fp === fp);
      if (existing) {
        if (priority > existing.priority || (videoUrl && !existing.videoUrl)) {
          await changeState(next => {
            const item = next.queue.find(entry => entry.id === existing.id);
            if (!item) return;
            if (priority > item.priority) Object.assign(item, { priority, sourceModule });
            if (!item.videoUrl && videoUrl) item.videoUrl = videoUrl;
          });
        }
        return { result: { queued: false, reason: 'already_queued' } };
      }
      if (state.seenHashes.includes(hash)) {
        const match = priority >= 3 ? findSimilarOpening(trimmed.slice(0, 90), openings, 0.72) : null;
        return {
          openings: match ? reuseOpening(openings, match.id, videoUrl) : undefined,
          result: { queued: false, reason: 'already_seen' },
        };
      }
      const lead = trimmed.split(/[。！？\n]/).slice(0, 2).join('。').slice(0, 90) || trimmed.slice(0, 80);
      const localMatch = findSimilarOpening(lead, openings, 0.76);
      if (localMatch) {
        return {
          openings: reuseOpening(openings, localMatch.id, videoUrl),
          result: { queued: false, reason: 'local_duplicate', duplicateOf: localMatch.id },
        };
      }
      return { result: await changeState(next => {
        if (next.queue.length >= cfg.maxQueue) {
          next.overflowCount++;
          return { queued: false, reason: 'queue_full' };
        }
        next.queue.push({
          id: randomUUID(), hash, fp, text: trimmed, sourceModule, priority, videoUrl,
          platform: String(platform || (videoUrl ? '抖音' : '')).trim().slice(0, 40),
          productName: String(productName || '').trim().slice(0, 80),
          attempts: 0, createdAt: Date.now(),
        });
        return { queued: true };
      }) };
    });
    if (result.reason === 'local_duplicate') await changeState(next => rememberSeenHash(next, hash));
    return result;
  }

  async function recordDeletedOpening(opening) {
    if (!opening || opening.source !== 'auto') return;
    const fps = [
      openingFingerprint(opening.openingText),
      opening.sourceFullText ? fullTextHash(opening.sourceFullText) : '',
      opening.sourceFullText ? openingFingerprint(opening.sourceFullText) : '',
    ].filter(Boolean);
    await changeState(next => {
      next.ignoredFingerprints = [...new Set([...next.ignoredFingerprints, ...fps])].slice(-cfg.maxIgnored);
    });
  }

  async function inferOpening(candidate, apiKey) {
    const openings = await loadOpenings();
    const existingDigest = openings.slice(0, 45).map((item) => ({
      id: item.id,
      hookType: item.hookType || '',
      openingText: String(item.openingText || '').slice(0, 90),
    }));

    const llmBaseUrl = String(baseUrl || DEFAULT_OPENING_COLLECTOR_BASE_URL).replace(/\/+$/, '');
    const response = await fetchImpl(`${llmBaseUrl}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(cfg.timeoutMs),
      body: JSON.stringify({
        model,
        stream: false,
        max_output_tokens: 4096,
        reasoning: { effort: 'medium' },
        text: { format: { type: 'json_object' } },
        input: [
          {
            role: 'system',
            content: [{
              type: 'input_text',
              text: [
                '你是装饰画短视频团队的「爆款开头文库」自动筛选助手。',
                '输入包含一段同事实际处理过的完整短视频口播文案，以及文库中已有的开头列表（existingOpenings）。',
                '请完成 4 件事：',
                '1. 只截取前 1~3 句真正起钩子作用的「黄金开头」（通常 20~90 字），彻底去掉后面介绍具体画心图案、材质、尺寸、价格或下单引导的正文。保留原口播的真实措辞，不要改写润色成书面语。',
                '2. 语义去重：对比 existingOpenings，如果这个开头和已有某一条属于同一个话术套路（只是换了产品名、场景词或微调几个字），把该条 id 填入 duplicateOf，worthSaving 设 false。',
                '3. 质量打分（1~5分）：只有具备明显钩子（悬念秘密、避坑警示、痛点共鸣、反常识、时令节气、强场景代入、利益冲击）且换个装饰画/摆件产品也能复用的开头才给 4~5 分并设 worthSaving=true；平铺直叙的介绍型开头（如“家人们看这款画…”）给 1~3 分且 worthSaving=false。',
                '4. 若 worthSaving=true，同时提炼 templateText（把具体产品名替换成【产品】的通用开头模板）、hookType（简短分类词）、scene（适用场景）、paintingName（原文明确提到的品名，没有留空）、reasonAnalysis（一句话说明为什么抓人）、tags（2~4个简短标签）。',
                '严格只输出 JSON：{"worthSaving":true,"score":4,"duplicateOf":"","openingText":"","templateText":"","hookType":"","scene":"","paintingName":"","reasonAnalysis":"","tags":[]}',
              ].join('\n'),
            }],
          },
          {
            role: 'user',
            content: [{
              type: 'input_text',
              text: JSON.stringify({
                sourceModule: SOURCE_MODULE_LABELS[candidate.sourceModule] || candidate.sourceModule,
                productHint: candidate.productName || '',
                fullText: candidate.text.slice(0, 3000),
                existingOpenings: existingDigest,
              }),
            }],
          },
        ],
      }),
    });

    if (!response.ok) {
      const error = new Error(`开头提炼 HTTP ${response.status}`);
      error.status = response.status;
      const hint = response.headers.get('Retry-After');
      if (hint) error.retryAfterMs = /^[0-9]+$/.test(hint) ? Number(hint) * 1000 : Math.max(0, Date.parse(hint) - Date.now());
      throw error;
    }
    const result = await response.json();
    onUsage(result?.usage || {});
    const parsed = parseJsonObject(extractResponsesJsonText(result));
    const score = Number(parsed?.score);
    if (typeof parsed?.worthSaving !== 'boolean' || !Number.isFinite(score) || score < 1 || score > 5
      || (parsed.worthSaving && typeof parsed.openingText !== 'string')) {
      throw new Error('开头提炼返回了无效的评分结果');
    }
    return parsed;
  }

  function commitOpening(candidate, parsed, openings) {
    const openingText = String(parsed?.openingText || '').trim();
    if (isIgnored(candidate, openingText)) return { result: { processed: true, action: 'ignored' } };

    const dupId = String(parsed?.duplicateOf || '').trim();
    if (dupId && openings.some(item => item.id === dupId)) {
      return {
        openings: reuseOpening(openings, dupId, candidate.videoUrl),
        result: { processed: true, action: 'merged_duplicate', duplicateOf: dupId },
      };
    }
    const score = Number(parsed?.score || 0);
    if (!parsed?.worthSaving || score < 4 || normalizeOpeningComparable(openingText).length < 12) {
      return { result: { processed: true, action: 'discarded', score } };
    }
    const localDup = findSimilarOpening(openingText, openings, 0.72);
    if (localDup) {
      return {
        openings: reuseOpening(openings, localDup.id, candidate.videoUrl),
        result: { processed: true, action: 'merged_local_duplicate', duplicateOf: localDup.id },
      };
    }

    const newItem = createOpeningItem({
      openingText,
      templateText: String(parsed?.templateText || '').trim().slice(0, 300),
      paintingName: String(parsed?.paintingName || candidate.productName || '').trim().slice(0, 80),
      scene: String(parsed?.scene || '').trim().slice(0, 80),
      hookType: String(parsed?.hookType || '').trim().slice(0, 40),
      platform: candidate.platform || (candidate.videoUrl ? '抖音' : ''),
      videoUrl: candidate.videoUrl || '',
      performanceNote: `自动收录 · 来自${SOURCE_MODULE_LABELS[candidate.sourceModule] || '团队素材'}`,
      reasonAnalysis: String(parsed?.reasonAnalysis || '').trim().slice(0, 300),
      tags: Array.isArray(parsed?.tags) ? parsed.tags.slice(0, 6) : [],
      source: 'auto',
      sourceModule: candidate.sourceModule,
      sourceFullText: candidate.text,
      reuseCount: 1,
      qualityScore: Math.min(5, Math.max(4, Math.round(score))),
    });

    return { openings: [newItem, ...openings], result: { processed: true, action: 'saved', opening: newItem } };
  }

  async function processOne() {
    if (busy) return { processed: false, reason: 'busy' };
    busy = true;
    try {
      await ensureLoaded();
      const now = Date.now();
      const candidate = state.queue.filter(item => !item.retryAt || item.retryAt <= now)
        .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)[0];
      if (!candidate) return { processed: false, reason: state.queue.length ? 'waiting_retry' : 'empty' };
      const apiKey = String(getApiKey?.() || '').trim();
      if (!apiKey && !Object.hasOwn(candidate, 'result') && !isIgnored(candidate)) return { processed: false, reason: 'no_api_key' };
      lastRunAt = now;

      let result;
      try {
        if (isIgnored(candidate)) {
          result = { processed: true, action: 'ignored' };
        } else {
          let parsed = candidate.result;
          if (!Object.hasOwn(candidate, 'result')) {
            parsed = await inferOpening(candidate, apiKey);
            await changeState(next => { next.queue.find(item => item.id === candidate.id).result = parsed; });
          }
          result = await mutateOpenings(openings => {
            // A duplicate capture can supply a better source or a video URL during inference.
            const latest = state.queue.find(item => item.id === candidate.id);
            return commitOpening(latest, parsed, openings);
          }, candidate.id);
        }
      } catch (error) {
        const retryable = !error.status || error.status >= 500 || [408, 429].includes(error.status);
        const reason = String(error.message || error).slice(0, 300);
        return await changeState(next => {
          const index = next.queue.findIndex(item => item.id === candidate.id);
          const item = next.queue[index];
          item.attempts = (item.attempts || 0) + 1;
          item.lastError = reason;
          if (retryable && item.attempts < cfg.maxAttempts) {
            item.retryAt = Date.now() + Math.max(cfg.retryBaseMs * 2 ** (item.attempts - 1), error.retryAfterMs || 0);
            return { processed: false, reason: 'retry_scheduled', error: reason, retryAt: item.retryAt };
          }
          next.failed.push({ ...item, failedAt: Date.now() });
          next.failed = next.failed.slice(-cfg.maxFailed);
          next.queue.splice(index, 1);
          return { processed: false, reason: 'failed', error: reason };
        });
      }
      await changeState(next => {
        next.queue = next.queue.filter(item => item.id !== candidate.id);
        rememberSeenHash(next, candidate.hash);
      });
      return result;
    } finally {
      busy = false;
    }
  }

  async function tick() {
    if (busy || Date.now() - lastRunAt < cfg.cooldownMs) return;
    try {
      const result = await processOne();
      if (result.error) console.warn('[opening-collector]', result.reason, result.error);
    } catch (error) {
      console.warn('[opening-collector] process failed:', error?.message || '');
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { void tick(); }, cfg.intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    capture,
    recordDeletedOpening,
    processOne,
    start,
    stop,
    getStatus: () => ({ queued: state.queue.length, failed: state.failed.length, overflowCount: state.overflowCount, ignored: state.ignoredFingerprints.length, busy }),
  };
}
