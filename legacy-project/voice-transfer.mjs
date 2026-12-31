import { deploymentWait } from './speech-coordination.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { open, readFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { retainMediaFiles, removeMediaWhenUnused } from './media-lifetime.mjs';
import { ALIYUN_COPY_VOICE_MODEL, ALIYUN_VOICE_PLUS_MODEL } from './aliyun-voice.mjs';

export const VOICE_TRANSFER_MAX_SOURCE_BYTES = 500 * 1024 * 1024;
export const VOICE_TRANSFER_MIN_DURATION_SECONDS = 1;
export const VOICE_TRANSFER_MAX_DURATION_SECONDS = 30;
export const VOICE_TRANSFER_DEFAULT_DURATION_SECONDS = 15;
export const VOICE_TRANSFER_MAX_FULL_BGM_DURATION_SECONDS = 300;
export const VOICE_TRANSFER_MAX_TEXT_LENGTH = 2000;
export const VOICE_TRANSFER_VALID_SCENES = new Set(['Narrate', 'Audio', 'Drama', 'Music', 'Game']);

const SEPARATE_POLL_INTERVAL_MS = 2000;
const SEPARATE_POLL_TIMEOUT_MS = 90 * 1000;
const VOICE_DEPLOY_POLL_INTERVAL_MS = 2000;
const VOICE_DEPLOY_MAX_ATTEMPTS = 15;
const TEMP_VOICE_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const SEPARATION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DOWNLOAD_BYTES = 120 * 1024 * 1024;

export async function streamSeparatedAudio(body, destPath, maxBytes = MAX_DOWNLOAD_BYTES) {
  if (!body) throw fail('下载到的人声文件为空', 502);
  // A failed retry must never replace an existing valid track with a partial file.
  const temp = destPath + '.' + randomBytes(8).toString('hex') + '.part';
  let total = 0;
  const guard = new Transform({
    transform(chunk, _, done) {
      total += chunk.length;
      if (total > maxBytes) return done(fail('分离后的人声文件过大', 502));
      done(null, chunk);
    },
  });
  try {
    await pipeline(body, guard, createWriteStream(temp, { flags: 'wx' }));
    if (!total) throw fail('下载到的人声文件为空', 502);
    await rename(temp, destPath);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

export async function fingerprintVocal(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function transientMediaError(message, statusCode = 502) {
  return Object.assign(fail(message, statusCode), { retryable: true });
}

function isTransientMediaStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

function isTransientMediaCode(code) {
  return /^(?:RateLimit(?:Exceeded)?|TooManyRequests|ServiceUnavailable|ServerBusy|BackendBusy|Internal(?:Server)?Error|TaskTimeout)$/i.test(String(code || ''));
}

export function normalizeVoiceTransferId(value) {
  const cleaned = String(value || '').trim().toLowerCase();
  return /^[a-f0-9]{16,48}$/.test(cleaned) ? cleaned : '';
}

export function normalizeVoiceTransferScene(value) {
  const cleaned = String(value || '').trim();
  return VOICE_TRANSFER_VALID_SCENES.has(cleaned) ? cleaned : 'Narrate';
}

export function normalizeBgmLevel(value) {
  const cleaned = String(value || '').trim().toLowerCase();
  return cleaned === 'soft' || cleaned === 'strong' ? cleaned : 'standard';
}

// Smooth slow BGM loudness swings (3-second window, bounded ±2 dB/s) without pumping on speech.
async function balanceBgmPcm(pcmPath) {
  const handle = await open(pcmPath, 'r+');
  try {
    const size = (await handle.stat()).size;
    const block = 48000 * 2 * 4; // 1 second of 48kHz stereo f32le
    const buf = Buffer.alloc(block);
    const levels = [];
    const readBlock = async (at) => {
      const n = Math.min(block, size - at);
      const { bytesRead } = await handle.read(buf, 0, n, at);
      if (bytesRead !== n || n % 8) return 0;
      return n;
    };
    for (let at = 0; at < size; at += block) {
      const n = await readBlock(at);
      if (!n) break;
      let sum = 0;
      for (let i = 0; i < n; i += 4) sum += buf.readFloatLE(i) ** 2;
      levels.push(10 * Math.log10(Math.max(1e-12, (sum * 4) / n)));
    }
    const valid = levels.filter((x) => x > -55).sort((a, b) => a - b);
    if (valid.length < 4) return;
    const ref = (valid[Math.floor(valid.length * 0.94)] + valid[Math.floor(valid.length * 0.5)]) / 2;
    const gain = levels.map((level, i) => {
      const w = levels.slice(Math.max(0, i - 1), i + 2).sort((a, b) => a - b);
      const delta = ref - w[Math.floor(w.length / 2)];
      if (level < Math.max(-55, ref - 24)) return 0;
      return Math.max(-4, Math.min(7, Math.sign(delta) * Math.max(0, Math.abs(delta) - 2) * 0.72));
    });
    for (const step of [1, -1]) {
      for (let i = step > 0 ? 1 : gain.length - 2; i >= 0 && i < gain.length; i += step) {
        const prev = gain[i - step];
        gain[i] = prev + Math.max(-2, Math.min(2, (gain[i] - prev) * 0.7));
      }
    }
    for (let at = 0, k = 0; at < size; at += block, k++) {
      const n = await readBlock(at);
      if (!n) break;
      const left = (gain[k] + (gain[k - 1] ?? gain[k])) / 2;
      const right = (gain[k] + (gain[k + 1] ?? gain[k])) / 2;
      let scale = 10 ** (left / 20);
      const ratio = 10 ** (((right - left) * 8) / (20 * n));
      for (let i = 0; i < n; i += 8) {
        for (const j of [i, i + 4]) buf.writeFloatLE(buf.readFloatLE(j) * scale, j);
        scale *= ratio;
      }
      await handle.write(buf, 0, n, at);
    }
  } finally {
    await handle.close();
  }
}

export function parseVoiceTransferRange(body, sourceDuration) {
  const durationLimit = Number(sourceDuration) || 0;
  if (!Number.isFinite(durationLimit) || durationLimit <= 0) {
    throw fail('无法读取素材有效时长，请重新上传', 400);
  }
  const rawStart = body?.startSeconds === undefined || body?.startSeconds === null || body?.startSeconds === ''
    ? 0
    : Number(body.startSeconds);
  const rawEnd = body?.endSeconds === undefined || body?.endSeconds === null || body?.endSeconds === ''
    ? Math.min(durationLimit, VOICE_TRANSFER_DEFAULT_DURATION_SECONDS)
    : Number(body.endSeconds);

  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawStart < 0 || rawEnd <= rawStart) {
    throw fail('请设置正确的截取开始和结束时间', 400);
  }
  const start = Math.max(0, Math.min(rawStart, durationLimit));
  const end = Math.max(start, Math.min(rawEnd, durationLimit));
  const duration = Math.round((end - start) * 1000) / 1000;
  if (duration < VOICE_TRANSFER_MIN_DURATION_SECONDS) {
    throw fail(`截取时长至少需要 ${VOICE_TRANSFER_MIN_DURATION_SECONDS} 秒，建议 10～15 秒`, 400);
  }
  if (duration > VOICE_TRANSFER_MAX_DURATION_SECONDS + 0.05) {
    throw fail(`单次截取不能超过 ${VOICE_TRANSFER_MAX_DURATION_SECONDS} 秒，建议 15 秒左右`, 400);
  }
  return {
    start: Math.round(start * 1000) / 1000,
    end: Math.round(end * 1000) / 1000,
    duration,
  };
}

function normalizeUploadHeaders(rawHeaders) {
  if (!rawHeaders) return {};
  if (!Array.isArray(rawHeaders) && typeof rawHeaders === 'object') {
    return Object.fromEntries(
      Object.entries(rawHeaders)
        .filter(([k, v]) => String(k || '').trim() && String(v || '').trim())
        .map(([k, v]) => [String(k).trim(), String(v).trim()])
    );
  }
  const entries = [];
  for (const item of Array.isArray(rawHeaders) ? rawHeaders : []) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || item.name || item.header || '').trim();
    const value = String(item.value || item.header_value || '').trim();
    if (key && value) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(String(text || ''));
  } catch {
    return fallback;
  }
}

export function groupSpeakerSegments(sentences, maxDuration = Infinity) {
  const bySpeaker = new Map();
  for (const sentence of Array.isArray(sentences) ? sentences : []) {
    const rawId = sentence?.speaker_id;
    const speakerId = rawId === undefined || rawId === null || rawId === '' ? 0 : rawId;
    const rawStart = Math.max(0, Number(sentence?.begin_time) / 1000);
    const rawEnd = Math.min(maxDuration, Number(sentence?.end_time) / 1000);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart + 0.05) continue;
    const text = String(sentence?.text || '').trim();
    if (!bySpeaker.has(speakerId)) {
      bySpeaker.set(speakerId, { speakerId, segments: [], texts: [] });
    }
    const bucket = bySpeaker.get(speakerId);
    const prev = bucket.segments[bucket.segments.length - 1];
    if (prev && rawStart - prev.end <= 0.35) {
      prev.end = Math.max(prev.end, rawEnd);
    } else {
      bucket.segments.push({ start: Math.round(rawStart * 1000) / 1000, end: Math.round(rawEnd * 1000) / 1000 });
    }
    if (text) bucket.texts.push(text);
  }

  const speakers = [];
  for (const bucket of bySpeaker.values()) {
    const totalDuration = Math.round(
      bucket.segments.reduce((sum, seg) => sum + Math.max(0, seg.end - seg.start), 0) * 1000
    ) / 1000;
    if (totalDuration < 0.8) continue;
    speakers.push({
      speakerId: bucket.speakerId,
      segments: bucket.segments,
      totalDuration,
      sampleText: bucket.texts.join('').slice(0, 56),
    });
  }
  return speakers;
}

export function createVoiceTransferService({
  uploadTempDir,
  exec,
  fetchImpl = (...args) => fetch(...args),
  getConfig,
  aliyunVoiceService,
  diarizeVocal,
  ensureTools,
  scheduleCleanup,
  registerMimeType,
  unregisterMimeType,
  sanitizeFileName = (name) => String(name || 'source').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_'),
  separatePollIntervalMs = SEPARATE_POLL_INTERVAL_MS,
  separatePollTimeoutMs = SEPARATE_POLL_TIMEOUT_MS,
  voiceDeployPollIntervalMs = VOICE_DEPLOY_POLL_INTERVAL_MS,
  voiceDeployMaxAttempts = VOICE_DEPLOY_MAX_ATTEMPTS,
  voiceDeployTimeoutMs = 0, deploymentContext, deployNow = Date.now,
  checkpoints,
  voiceModel = ALIYUN_VOICE_PLUS_MODEL,
  onSeparationUsage = null,
  sleepImpl = sleep,
}) {
  // Temporary separation results are independent of the permanent voice archive.
  const separationCache = new Map();
  const fullBgmCache = new Map();
  const extractingFullBgm = new Map();
  const tempVoiceCache = new Map();
  const creatingVoices = new Map();

  function getSourcePath(sourceId) {
    const id = normalizeVoiceTransferId(sourceId);
    return id ? path.join(uploadTempDir, `${id}_vt_source`) : '';
  }

  function resolveExistingSourcePath(sourceId) {
    const id = normalizeVoiceTransferId(sourceId);
    if (!id) return '';
    const vtPath = path.join(uploadTempDir, `${id}_vt_source`);
    if (existsSync(vtPath)) return vtPath;
    // Reuse videos imported via /api/clips/import-url-stream directly.
    const clipPath = path.join(uploadTempDir, `${id}_clip_source`);
    if (existsSync(clipPath)) return clipPath;
    return '';
  }

  function getVocalPath(vocalId) {
    const id = normalizeVoiceTransferId(vocalId);
    return id ? path.join(uploadTempDir, `${id}_vt_vocal.wav`) : '';
  }

  function getMusicPath(musicId) {
    const id = normalizeVoiceTransferId(musicId);
    return id ? path.join(uploadTempDir, `${id}_vt_music.wav`) : '';
  }

  function getTtsPath(ttsId) {
    const id = normalizeVoiceTransferId(ttsId);
    return id ? path.join(uploadTempDir, `${id}_vt_tts.wav`) : '';
  }

  function getCachedFullBgm(sourceId, scene) {
    const id = normalizeVoiceTransferId(sourceId);
    if (!id) return null;
    const key = `${id}:${normalizeVoiceTransferScene(scene)}`;
    const entry = fullBgmCache.get(key) || checkpoints?.get('full-bgm', key);
    if (!entry || entry.expiresAt <= Date.now()) {
      fullBgmCache.delete(key);
      return null;
    }
    if (entry.hasMusic) {
      const musicPath = getMusicPath(entry.musicId);
      if (!musicPath || !existsSync(musicPath)) {
        fullBgmCache.delete(key);
        return null;
      }
    }
    fullBgmCache.set(key, entry);
    return entry;
  }

  function putCachedFullBgm(sourceId, scene, entry) {
    const id = normalizeVoiceTransferId(sourceId);
    if (!id || !entry) return;
    const key = `${id}:${normalizeVoiceTransferScene(scene)}`;
    fullBgmCache.set(key, entry);
    checkpoints?.put('full-bgm', key, entry, entry.expiresAt);
  }

  function pruneCaches() {
    const now = Date.now();
    for (const [key, entry] of separationCache.entries()) {
      const speakersValid = !Array.isArray(entry?.speakers) || entry.speakers.every((sp) => existsSync(getVocalPath(sp.vocalId)));
      if (!entry || entry.expiresAt <= now || !existsSync(entry.vocalPath) || !speakersValid) {
        separationCache.delete(key);
      }
    }
    for (const [key, entry] of fullBgmCache.entries()) {
      const musicValid = !entry?.hasMusic || existsSync(getMusicPath(entry.musicId));
      if (!entry || entry.expiresAt <= now || !musicValid) {
        fullBgmCache.delete(key);
      }
    }
    for (const [key, entry] of tempVoiceCache.entries()) {
      if (!entry || entry.expiresAt <= now) {
        tempVoiceCache.delete(key);
      }
    }
  }

  async function probeMedia(filePath) {
    const { stdout } = await exec('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,sample_rate,channels,width,height:format=duration',
      '-of', 'json',
      filePath,
    ], { timeout: 30 * 1000, killSignal: 'SIGKILL' });
    const parsed = safeJsonParse(stdout, {});
    const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
    const audioStream = streams.find((s) => s?.codec_type === 'audio');
    const videoStream = streams.find((s) => s?.codec_type === 'video' && Number(s?.width) > 0 && Number(s?.height) > 0);
    const durationSeconds = Number(parsed?.format?.duration || 0);
    if (!audioStream) {
      throw fail('该文件不包含音轨，请上传带有人声的视频或音频文件', 400);
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw fail('无法读取文件的有效时长，请换一个常见格式的音视频文件重试', 400);
    }
    return {
      durationSeconds: Math.round(durationSeconds * 1000) / 1000,
      hasVideo: Boolean(videoStream),
      sampleRate: Number(audioStream.sample_rate || 0) || undefined,
      channels: Number(audioStream.channels || 0) || undefined,
    };
  }

  async function probeAudioDuration(filePath) {
    const { stdout } = await exec('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'json',
      filePath,
    ], { timeout: 20 * 1000, killSignal: 'SIGKILL' });
    const parsed = safeJsonParse(stdout, {});
    const duration = Number(parsed?.format?.duration || 0);
    return Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) / 1000 : 0;
  }

  async function uploadAudioToMediaKit(filePath, apiKey, mediaBase) {
    const requestResponse = await fetchImpl(`${mediaBase}/api/v1/tools-sync/request-media-upload-url`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(60 * 1000),
    }).catch((error) => { throw transientMediaError(`申请人声分离上传地址时网络中断：${error?.message || '连接失败'}`); });
    const requestText = await requestResponse.text();
    const requestPayload = safeJsonParse(requestText, null);
    if (!requestResponse.ok || requestPayload?.success === false) {
      const msg = requestPayload?.error?.message || requestPayload?.message || `申请 AI MediaKit 上传地址失败（HTTP ${requestResponse.status}）`;
      throw (isTransientMediaStatus(requestResponse.status) ? transientMediaError : fail)(msg, requestResponse.status >= 400 ? requestResponse.status : 502);
    }
    const uploadResult = requestPayload?.result || requestPayload?.data?.result || requestPayload?.data || {};
    const mediaUri = String(uploadResult?.file_id || uploadResult?.fileId || '').trim();
    const uploadUrl = String(uploadResult?.upload_url || uploadResult?.uploadUrl || '').trim();
    const uploadMethod = String(uploadResult?.method || 'PUT').trim().toUpperCase();
    if (!mediaUri || !uploadUrl) {
      throw fail('AI MediaKit 未返回有效的音频上传地址', 502);
    }

    const fileInfo = await stat(filePath);
    const contentType = String(filePath || '').toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
    const uploadHeaders = {
      ...normalizeUploadHeaders(uploadResult?.upload_headers || uploadResult?.uploadHeaders),
      'Content-Type': contentType,
      'Content-Length': String(fileInfo.size),
    };
    const uploadResponse = await fetchImpl(uploadUrl, {
      method: uploadMethod,
      headers: uploadHeaders,
      body: createReadStream(filePath),
      duplex: 'half',
      signal: AbortSignal.timeout(3 * 60 * 1000),
    }).catch((error) => { throw transientMediaError(`上传人声分离音频时网络中断：${error?.message || '连接失败'}`); });
    if (!uploadResponse.ok) {
      const errText = await uploadResponse.text().catch(() => '');
      const msg = `上传音频到 AI MediaKit 失败（HTTP ${uploadResponse.status}${errText ? `：${errText.slice(0, 120)}` : ''}）`;
      throw (isTransientMediaStatus(uploadResponse.status) ? transientMediaError : fail)(msg, 502);
    }
    return mediaUri;
  }

  async function separateVoiceAttempt(sliceWavPath, scene, apiKey, mediaBase, clientToken) {
    const mediaUri = await uploadAudioToMediaKit(sliceWavPath, apiKey, mediaBase);

    const submitRequest = () => fetchImpl(`${mediaBase}/api/v1/tools/separate-voice`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_url: mediaUri, scene, output_format: 'wav', client_token: clientToken }),
      signal: AbortSignal.timeout(60 * 1000),
    });
    let submitResponse;
    try {
      submitResponse = await submitRequest();
    } catch {
      // Retry only the same uploaded media and the same token. MediaKit's
      // client_token makes an ambiguous submit response idempotent.
      await sleepImpl(1500);
      submitResponse = await submitRequest().catch((error) => {
        throw fail(`提交人声分离任务时连接中断，任务是否已创建尚未确认：${error?.message || '连接失败'}`, 502);
      });
    }
    const submitText = await submitResponse.text();
    const submitPayload = safeJsonParse(submitText, null);
    if (!submitResponse.ok || submitPayload?.success === false) {
      const msg = submitPayload?.error?.message || submitPayload?.message || `提交人声分离任务失败（HTTP ${submitResponse.status}）`;
      throw fail(`提交人声分离任务时服务返回 HTTP ${submitResponse.status}：${msg}；任务是否已创建尚未确认`, submitResponse.status >= 400 ? submitResponse.status : 502);
    }
    const taskId = String(submitPayload?.task_id || submitPayload?.data?.task_id || '').trim();
    if (!taskId) {
      throw fail('AI MediaKit 未返回人声分离任务 ID', 502);
    }

    const deadline = Date.now() + separatePollTimeoutMs;
    let transientPollFailures = 0;
    let lastPollError = '';
    while (Date.now() < deadline) {
      await sleepImpl(transientPollFailures
        ? Math.min(20_000, separatePollIntervalMs * (2 ** Math.min(transientPollFailures, 3)))
        : separatePollIntervalMs);
      let pollResponse;
      let pollText;
      try {
        pollResponse = await fetchImpl(`${mediaBase}/api/v1/tasks/${encodeURIComponent(taskId)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(30 * 1000),
        });
        pollText = await pollResponse.text();
      } catch (error) {
        transientPollFailures++;
        lastPollError = `网络中断：${error?.message || '连接失败'}`;
        continue;
      }
      const pollPayload = safeJsonParse(pollText, null);
      if (!pollResponse.ok || pollPayload?.success === false) {
        const msg = pollPayload?.error?.message || pollPayload?.message || `查询人声分离状态失败（HTTP ${pollResponse.status}）`;
        const code = pollPayload?.error?.code;
        if (isTransientMediaStatus(pollResponse.status) || isTransientMediaCode(code)) {
          transientPollFailures++;
          lastPollError = `HTTP ${pollResponse.status}${code ? ` / ${String(code).slice(0, 64)}` : ''}：${String(msg).slice(0, 180)}`;
          continue;
        }
        throw fail(`查询人声分离任务 ${taskId} 失败${code ? `（${String(code).slice(0, 64)}）` : ''}：${String(msg).slice(0, 240)}；任务结果尚未确认`, 502);
      }
      transientPollFailures = 0;
      lastPollError = '';
      const task = pollPayload?.data || pollPayload || {};
      const status = String(task.status || '').toLowerCase();
      if (!['running', 'pending', 'queued', 'completed', 'succeeded', 'failed', 'cancelled', 'canceled', 'expired'].includes(status)) {
        throw fail(`查询人声分离任务 ${taskId} 返回未知状态「${status || '缺失'}」，请核对服务响应`, 502);
      }
      if (status === 'completed' || status === 'succeeded') {
        const voiceUrl = String(task.result?.voice_audio_url || '').trim();
        if (!voiceUrl) {
          throw fail('人声分离已完成，但未返回人声音轨地址', 502);
        }
        return {
          taskId,
          voiceUrl,
          musicUrl: String(task.result?.music_audio_url || '').trim(),
          sfxUrl: String(task.result?.sfx_audio_url || '').trim(),
        };
      }
      if (['failed', 'cancelled', 'canceled', 'expired'].includes(status)) {
        const msg = task.error?.message || task.error_message || task.message || '人声背景音分离失败，请重试';
        const errorCode = task.error?.code || task.error_code || '';
        const message = `人声分离服务返回${status}（任务 ${taskId}${errorCode ? `，错误码 ${String(errorCode).slice(0, 64)}` : ''}）：${String(msg).slice(0, 240)}`;
        if (status === 'failed' && isTransientMediaCode(errorCode)) {
          throw Object.assign(transientMediaError(message), { terminal: true });
        }
        throw fail(message, 502);
      }
    }
    // A timeout means the remote task's outcome is unknown. Never submit the
    // same input again automatically while that task may still be running.
    throw fail(lastPollError
      ? `查询人声分离任务 ${taskId} 持续遇到临时故障（${lastPollError}），最终状态尚未确认`
      : `人声分离服务任务 ${taskId} 在 ${Math.round(separatePollTimeoutMs / 60000)} 分钟内未完成；文件是否有问题尚未确认`, 504);
  }

  async function separateVoiceWithMediaKit(sliceWavPath, scene, apiKey, mediaBase, onRetry = () => {}) {
    const clientToken = randomBytes(16).toString('hex');
    try {
      return await separateVoiceAttempt(sliceWavPath, scene, apiKey, mediaBase, clientToken);
    } catch (error) {
      if (!error?.retryable) throw error;
      onRetry();
      await sleepImpl(1500);
      try {
        // Only a confirmed terminal failure may use a new token to request
        // another execution. Before submission, reuse the original token.
        const retryToken = error.terminal ? randomBytes(16).toString('hex') : clientToken;
        return { ...await separateVoiceAttempt(sliceWavPath, scene, apiKey, mediaBase, retryToken), retried: true };
      } catch (retryError) {
        throw fail(`${retryError?.message || '人声分离失败'}（已自动重试一次）`, retryError?.statusCode || 502);
      }
    }
  }

  async function downloadFile(urlString, destPath) {
    let parsed;
    try {
      parsed = new URL(urlString);
    } catch {
      throw fail('分离后的人声下载地址无效', 502);
    }
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw fail('分离后的人声下载地址协议不受支持', 502);
    }
    const response = await fetchImpl(parsed.href, { signal: AbortSignal.timeout(120 * 1000) });
    if (!response.ok) {
      throw fail(`下载分离后的人声文件失败（HTTP ${response.status}）`, 502);
    }
    await streamSeparatedAudio(response.body, destPath);
  }

  async function postProcessVocal(rawVocalPath, cleanVocalPath, trimRange = null) {
    // Trim to requested range (when separated from full source), remove leading silence & cap long pauses to <= 1.2s,
    // normalize loudness, export 24kHz mono WAV for Aliyun cloning.
    const trimPrefix = trimRange
      ? `atrim=start=${trimRange.start}:end=${trimRange.end},asetpts=PTS-STARTPTS,`
      : '';
    const trimmedFilter = `${trimPrefix}silenceremove=start_periods=1:start_duration=0.1:start_threshold=-45dB:stop_periods=-1:stop_duration=1.2:stop_threshold=-45dB,loudnorm=I=-16:TP=-1.5:LRA=11`;
    const fallbackFilter = `${trimPrefix}loudnorm=I=-16:TP=-1.5:LRA=11`;

    await exec('ffmpeg', [
      '-y', '-i', rawVocalPath,
      '-vn', '-af', trimmedFilter,
      '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
      cleanVocalPath,
    ], { timeout: 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });

    const trimmedDuration = await probeAudioDuration(cleanVocalPath).catch(() => 0);
    if (trimmedDuration < 1.5) {
      // If silence removal stripped too aggressively (e.g. very quiet recording), fall back to loudnorm only.
      await exec('ffmpeg', [
        '-y', '-i', rawVocalPath,
        '-vn', '-af', fallbackFilter,
        '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
        cleanVocalPath,
      ], { timeout: 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
      return probeAudioDuration(cleanVocalPath);
    }
    return trimmedDuration;
  }

  async function extractFullSourceBgm({ sourceId, sourcePath, scene, onProgress = () => {} }) {
    const normalizedSourceId = normalizeVoiceTransferId(sourceId);
    const normalizedScene = normalizeVoiceTransferScene(scene);
    const cached = getCachedFullBgm(normalizedSourceId, normalizedScene);
    if (cached) return cached;

    const inflightKey = `${normalizedSourceId}:${normalizedScene}`;
    let pending = extractingFullBgm.get(inflightKey);
    if (!pending) {
      pending = (async () => {
        const config = getConfig();
        const mediaKey = String(config?.mediaKey || '').trim();
        const mediaBase = String(config?.mediaBase || 'https://mediakit.cn-beijing.volces.com').trim().replace(/\/+$/g, '');
        if (!mediaKey) {
          throw fail('服务端未配置 MEDIAKIT_API_KEY，暂时无法提取原视频完整 BGM', 400);
        }
        await ensureTools();
        const metadata = await probeMedia(sourcePath);
        const bgmEnd = Math.round(Math.min(metadata.durationSeconds, VOICE_TRANSFER_MAX_FULL_BGM_DURATION_SECONDS) * 1000) / 1000;
        const fullMusicId = randomBytes(12).toString('hex');
        const fullSlicePath = path.join(uploadTempDir, `${fullMusicId}_vt_full_slice.mp3`);
        const fullMusicPath = getMusicPath(fullMusicId);
        try {
          onProgress('正在提取原视频完整 BGM', 20);
          await exec('ffmpeg', [
            '-y', '-i', sourcePath,
            '-map', '0:a:0', '-vn',
            '-af', `atrim=start=0:end=${bgmEnd},asetpts=N/SR/TB`,
            '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '192k',
            fullSlicePath,
          ], { timeout: 3 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });

          onProgress('正在分离原视频完整 BGM', 45);
          const { musicUrl } = await separateVoiceWithMediaKit(
            fullSlicePath,
            normalizedScene,
            mediaKey,
            mediaBase,
            () => onProgress('分离服务请求波动，自动重试一次', 50, { retry: true })
          );
          try { onSeparationUsage?.({ durationSeconds: bgmEnd, scene: normalizedScene, forCopyTransfer: false, forFullBgm: true }); } catch {}

          let entry;
          if (musicUrl) {
            onProgress('正在下载完整 BGM', 80);
            await downloadFile(musicUrl, fullMusicPath);
            scheduleCleanup?.(fullMusicPath);
            const musicDurationSeconds = await probeAudioDuration(fullMusicPath).catch(() => 0);
            entry = {
              musicId: fullMusicId,
              musicPath: fullMusicPath,
              durationSeconds: musicDurationSeconds,
              sourceDuration: metadata.durationSeconds,
              hasMusic: true,
              expiresAt: Date.now() + SEPARATION_CACHE_TTL_MS,
            };
          } else {
            entry = {
              musicId: '',
              musicPath: '',
              durationSeconds: 0,
              sourceDuration: metadata.durationSeconds,
              hasMusic: false,
              expiresAt: Date.now() + SEPARATION_CACHE_TTL_MS,
            };
          }
          putCachedFullBgm(normalizedSourceId, normalizedScene, entry);
          return entry;
        } catch (error) {
          await unlink(fullMusicPath).catch(() => {});
          throw error;
        } finally {
          await unlink(fullSlicePath).catch(() => {});
        }
      })().finally(() => extractingFullBgm.delete(inflightKey));
      extractingFullBgm.set(inflightKey, pending);
    }
    return pending;
  }

  async function resolveBgmForMix({ restoreBgm, sourceId, scene, musicId, onProgress = () => {} }) {
    const fallbackMusicId = normalizeVoiceTransferId(musicId);
    if (!restoreBgm) {
      return {
        musicId: fallbackMusicId,
        musicPath: '',
        musicIsFullSource: false,
        noMusicInSource: false,
      };
    }

    const normalizedSourceId = normalizeVoiceTransferId(sourceId);
    const normalizedScene = normalizeVoiceTransferScene(scene);
    if (normalizedSourceId) {
      const cachedFull = getCachedFullBgm(normalizedSourceId, normalizedScene);
      if (cachedFull) {
        return {
          musicId: cachedFull.hasMusic ? cachedFull.musicId : '',
          musicPath: cachedFull.hasMusic ? getMusicPath(cachedFull.musicId) : '',
          musicIsFullSource: true,
          noMusicInSource: !cachedFull.hasMusic,
        };
      }
      const sourcePath = resolveExistingSourcePath(normalizedSourceId);
      if (sourcePath && existsSync(sourcePath)) {
        const extracted = await extractFullSourceBgm({
          sourceId: normalizedSourceId,
          sourcePath,
          scene: normalizedScene,
          onProgress,
        });
        return {
          musicId: extracted.hasMusic ? extracted.musicId : '',
          musicPath: extracted.hasMusic ? getMusicPath(extracted.musicId) : '',
          musicIsFullSource: true,
          noMusicInSource: !extracted.hasMusic,
        };
      }
    }

    return {
      musicId: fallbackMusicId,
      musicPath: getMusicPath(fallbackMusicId),
      musicIsFullSource: false,
      noMusicInSource: false,
    };
  }

  async function renderVoiceTransferMp3({ ttsWavPath, outputMp3Path, musicPath = '', restoreBgm = false, bgmLevel = 'standard', noMusicInSource = false }) {
    const normalizedLevel = normalizeBgmLevel(bgmLevel);
    const vocalFilter = 'highpass=f=85,loudnorm=I=-16:TP=-1.5:LRA=9,acompressor=threshold=-20dB:ratio=2.2:attack=12:release=120:makeup=1dB,alimiter=limit=0.92,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
    const exportPureVocal = async (bgmSkippedReason = '') => {
      await exec('ffmpeg', [
        '-y', '-i', ttsWavPath,
        '-vn', '-af', vocalFilter,
        '-c:a', 'libmp3lame', '-b:a', '192k',
        outputMp3Path,
      ], { timeout: 2 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
      return { bgmApplied: false, bgmLevel: normalizedLevel, bgmSkippedReason };
    };

    if (!restoreBgm) return exportPureVocal('');
    if (noMusicInSource) {
      return exportPureVocal('原文件未检测到明显背景音乐，已输出纯人声');
    }
    if (!musicPath || !existsSync(musicPath)) {
      return exportPureVocal('原文件背景音乐不可用或已过期，已输出纯人声');
    }

    const [ttsDuration, bgmLen] = await Promise.all([
      probeAudioDuration(ttsWavPath).catch(() => 0),
      probeAudioDuration(musicPath).catch(() => 0),
    ]);
    if (!Number.isFinite(ttsDuration) || ttsDuration <= 0.1) {
      return exportPureVocal('人声时长异常，已输出纯人声');
    }
    if (!Number.isFinite(bgmLen) || bgmLen < 0.4) {
      return exportPureVocal('原文件背景音乐过短，已输出纯人声');
    }

    const total = Math.round((ttsDuration + 0.35) * 1000) / 1000;
    const rawBedPath = `${outputMp3Path}.bed.f32`;
    const leveledBedPath = `${outputMp3Path}.bed.wav`;
    try {
      const ratio = bgmLen / total;
      const stereo = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS';
      const ffmpegInputs = ['-i', musicPath];
      let graph = '';
      if (bgmLen >= total) {
        // BGM is longer than or equal to target: use from the beginning and trim cleanly (fade-out applied next).
        graph = `[0:a]${stereo},apad,atrim=duration=${total.toFixed(3)}[raw]`;
      } else if (ratio >= 0.94 && bgmLen >= 6) {
        // Within 6% of target: gentle tempo stretch avoids a tiny awkward loop right before fade-out.
        graph = `[0:a]${stereo},atempo=${ratio.toFixed(6)},apad,atrim=duration=${total.toFixed(3)}[raw]`;
      } else if (bgmLen > 30) {
        // Long BGM (>30s) shorter than target: play full BGM first, then crossfade-loop from start
        // using multi-input acrossfade to keep RAM usage minimal on small servers.
        const crossfadeSec = Math.min(1.2, bgmLen / 4);
        const step = Math.max(1, bgmLen - crossfadeSec);
        const copies = Math.max(2, Math.ceil((total - crossfadeSec) / step));
        for (let i = 1; i < copies; i++) ffmpegInputs.push('-i', musicPath);
        const parts = [];
        for (let i = 0; i < copies; i++) {
          parts.push(`[${i}:a]${stereo}[b${i}]`);
        }
        let prev = 'b0';
        for (let i = 1; i < copies; i++) {
          const nextOut = i === copies - 1 ? 'looped' : `m${i}`;
          parts.push(`[${prev}][b${i}]acrossfade=d=${crossfadeSec.toFixed(3)}:c1=qsin:c2=qsin[${nextOut}]`);
          prev = nextOut;
        }
        parts.push(`[${prev}]apad,atrim=duration=${total.toFixed(3)}[raw]`);
        graph = parts.join(';');
      } else {
        // Short BGM (<=30s) shorter than target: play full BGM first, then seamlessly crossfade-loop from start.
        const n = Math.floor(bgmLen * 48000);
        const d = Math.max(2400, Math.min(Math.round(1.2 * 48000), Math.floor(n / 4)));
        graph = `[0:a]${stereo}`;
        if (n - d > 2400) {
          graph += `,asplit=4[intro][body][tail][head];` +
            `[intro]atrim=end_sample=${d},asetpts=PTS-STARTPTS[start];` +
            `[body]atrim=start_sample=${d}:end_sample=${n - d},asetpts=PTS-STARTPTS[mid];` +
            `[tail]atrim=start_sample=${n - d},asetpts=PTS-STARTPTS[t];` +
            `[head]atrim=end_sample=${d},asetpts=PTS-STARTPTS[h];` +
            `[t][h]acrossfade=ns=${d}:c1=qsin:c2=qsin[join];` +
            `[mid][join]concat=n=2:v=0:a=1,aloop=loop=-1:size=${n - d},atrim=duration=${total.toFixed(3)},asetpts=N/SR/TB[repeat];` +
            `[start][repeat]concat=n=2:v=0:a=1`;
        } else {
          graph += `,aloop=loop=-1:size=${Math.max(1, n)}`;
        }
        graph += `,apad,atrim=duration=${total.toFixed(3)}[raw]`;
      }
      await exec('ffmpeg', [
        '-nostdin', '-v', 'error', '-y', ...ffmpegInputs,
        '-filter_complex', graph, '-map', '[raw]', '-f', 'f32le',
        rawBedPath,
      ], { timeout: 2 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });

      await balanceBgmPcm(rawBedPath);

      const fadeOut = Math.min(1.5, Math.max(0.25, total * 0.15));
      const fadeStart = Math.max(0, total - fadeOut);
      const measureRes = await exec('ffmpeg', [
        '-nostdin', '-hide_banner', '-nostats', '-y',
        '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', rawBedPath,
        '-filter_complex', `[0:a]afade=t=in:d=0.03,afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeOut.toFixed(3)},ebur128=peak=true:framelog=verbose[measured]`,
        '-map', '[measured]', '-c:a', 'pcm_f32le',
        leveledBedPath,
      ], { timeout: 2 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 });

      const stderr = String(measureRes?.stderr || '');
      const levelMatches = [...stderr.matchAll(/\bI:\s*(-?[\d.]+)\s*LUFS/g)];
      const peakMatches = [...stderr.matchAll(/\bPeak:\s*(-?[\d.]+)\s*dBFS/g)];
      const bgmLufs = Number(levelMatches.at(-1)?.[1]);
      const bgmPeak = Number(peakMatches.at(-1)?.[1]);
      if (!Number.isFinite(bgmLufs) || bgmLufs <= -55) {
        return exportPureVocal('原文件未检测到明显背景音乐，已输出纯人声');
      }

      const offsetDb = normalizedLevel === 'strong' ? 3 : normalizedLevel === 'soft' ? -3 : 0;
      const targetLufs = -16 - (12 - offsetDb); // soft: -31, standard: -28, strong: -25 LUFS
      const rawGain = bgmLufs < -48 ? Math.min(4, targetLufs - bgmLufs) : (targetLufs - bgmLufs);
      const gainDb = Math.max(-18, Math.min(15, rawGain, Number.isFinite(bgmPeak) ? -5 - bgmPeak : 15));

      const mixGraph = `[0:a]${vocalFilter},apad,atrim=duration=${total.toFixed(3)}[vocals];` +
        `[1:a]volume=${gainDb.toFixed(3)}dB,atrim=duration=${total.toFixed(3)}[bed];` +
        `[vocals][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:attack=5:release=50[out]`;

      await exec('ffmpeg', [
        '-nostdin', '-v', 'error', '-y',
        '-i', ttsWavPath, '-i', leveledBedPath,
        '-filter_complex', mixGraph, '-map', '[out]',
        '-c:a', 'libmp3lame', '-b:a', '192k',
        outputMp3Path,
      ], { timeout: 2 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });

      return { bgmApplied: true, bgmLevel: normalizedLevel, bgmSkippedReason: '' };
    } finally {
      await Promise.all([
        unlink(rawBedPath).catch(() => {}),
        unlink(leveledBedPath).catch(() => {}),
      ]);
    }
  }

  const service = {
    voiceModel,
    async uploadSource(req, { maxBytes = VOICE_TRANSFER_MAX_SOURCE_BYTES } = {}) {
      const declaredSize = Number(req.headers['content-length'] || 0);
      if (!Number.isFinite(declaredSize) || declaredSize <= 0) {
        throw fail('无法读取文件大小，请重新选择视频或音频文件后再试', 411);
      }
      if (declaredSize > maxBytes) {
        throw fail(`上传文件不能超过 ${Math.floor(maxBytes / 1024 / 1024)}MB`, 413);
      }

      const contentType = String(req.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
      if (
        contentType &&
        !contentType.startsWith('video/') &&
        !contentType.startsWith('audio/') &&
        contentType !== 'application/octet-stream'
      ) {
        throw fail('请上传视频或音频文件（如 MP4、MOV、MP3、WAV、M4A）', 400);
      }

      const sourceId = randomBytes(12).toString('hex');
      const filePath = getSourcePath(sourceId);
      let receivedBytes = 0;
      const sizeGuard = new Transform({
        transform(chunk, _encoding, callback) {
          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            callback(fail(`上传文件不能超过 ${Math.floor(maxBytes / 1024 / 1024)}MB`, 413));
            return;
          }
          callback(null, chunk);
        },
      });

      try {
        await pipeline(req, sizeGuard, createWriteStream(filePath, { flags: 'wx' }));
        await ensureTools();
        const metadata = await probeMedia(filePath);
        const storedFileName = path.basename(filePath);
        const resolvedMime = (contentType.startsWith('video/') || contentType.startsWith('audio/'))
          ? contentType
          : (metadata.hasVideo ? 'video/mp4' : 'audio/mpeg');
        registerMimeType?.(storedFileName, resolvedMime);
        scheduleCleanup?.(filePath);

        const defaultEndSeconds = Math.round(Math.min(metadata.durationSeconds, VOICE_TRANSFER_DEFAULT_DURATION_SECONDS) * 1000) / 1000;
        let rawName = 'source-media';
        try {
          rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'source-media'));
        } catch {}

        return {
          ok: true,
          sourceId,
          fileName: sanitizeFileName(rawName),
          url: `/uploads/${storedFileName}`,
          size: receivedBytes,
          durationSeconds: metadata.durationSeconds,
          hasVideo: metadata.hasVideo,
          defaultStartSeconds: 0,
          defaultEndSeconds,
        };
      } catch (error) {
        await unlink(filePath).catch(() => {});
        if (error?.statusCode) throw error;
        throw fail(error?.message?.includes('ffmpeg') ? error.message : '无法读取该音视频文件，请换一个常见格式再试', 400);
      }
    },

    async separateVocal(body, { forCopyTransfer = false, onProgress = () => {} } = {}) {
      pruneCaches();
      const sourceId = normalizeVoiceTransferId(body?.sourceId);
      const sourcePath = resolveExistingSourcePath(sourceId);
      if (!sourcePath || !existsSync(sourcePath)) {
        throw fail('原素材已过期或不存在，请重新上传视频或音频', 404);
      }

      const config = getConfig();
      const mediaKey = String(config?.mediaKey || '').trim();
      const mediaBase = String(config?.mediaBase || 'https://mediakit.cn-beijing.volces.com').trim().replace(/\/+$/g, '');
      if (!mediaKey) {
        throw fail('服务端未配置 MEDIAKIT_API_KEY，暂时无法进行人声与 BGM 分离', 400);
      }

      onProgress('校验原素材', 5);
      await ensureTools();
      const metadata = await probeMedia(sourcePath);
      if (forCopyTransfer && metadata.durationSeconds > 180) {
        throw fail('文案转移单条素材暂支持 3 分钟以内，请先截短长素材', 400);
      }
      const range = forCopyTransfer
        ? { start: 0, end: metadata.durationSeconds, duration: metadata.durationSeconds }
        : parseVoiceTransferRange(body, metadata.durationSeconds);
      const scene = normalizeVoiceTransferScene(body?.scene);
      const wantFullBgm = !forCopyTransfer && body?.restoreBgm === true;
      const sliceCoversFullSource = range.start <= 0.05 && range.end >= metadata.durationSeconds - 0.05;

      const cacheKey = `${sourceId}:${range.start}:${range.end}:${scene}:${forCopyTransfer ? 'copy' : 'voice'}`;
      const cached = separationCache.get(cacheKey) || checkpoints?.get('separation',cacheKey);
      if (cached && cached.expiresAt > Date.now() && existsSync(cached.vocalPath)
          && (!cached.musicId || existsSync(path.join(uploadTempDir,`${cached.musicId}_vt_music.wav`)))
          && cached.speakers.every(sp => existsSync(getVocalPath(sp.vocalId)))) {
        let resolvedMusicId = cached.musicId || '';
        let resolvedMusicDuration = cached.musicDurationSeconds || 0;
        let resolvedMusicIsFull = Boolean(cached.musicIsFullSource);
        if (!forCopyTransfer) {
          let fullBgm = getCachedFullBgm(sourceId, scene);
          if (wantFullBgm && !resolvedMusicIsFull && !fullBgm) {
            fullBgm = await extractFullSourceBgm({ sourceId, sourcePath, scene, onProgress });
          }
          if (fullBgm) {
            resolvedMusicId = fullBgm.hasMusic ? fullBgm.musicId : '';
            resolvedMusicDuration = fullBgm.hasMusic ? (fullBgm.durationSeconds || 0) : 0;
            resolvedMusicIsFull = true;
          }
        }
        return {
          ok: true,
          vocalId: cached.vocalId,
          vocalUrl: `/uploads/${path.basename(cached.vocalPath)}`,
          vocalFingerprint: cached.vocalFingerprint,
          durationSeconds: cached.durationSeconds,
          startSeconds: range.start,
          endSeconds: range.end,
          scene,
          speakers: cached.speakers,
          sentences: forCopyTransfer ? cached.sentences : undefined,
          musicId: resolvedMusicId || undefined,
          musicUrl: resolvedMusicId ? `/uploads/${path.basename(getMusicPath(resolvedMusicId))}` : undefined,
          musicDurationSeconds: resolvedMusicDuration,
          musicIsFullSource: resolvedMusicIsFull,
          requiresSpeakerSelection: cached.requiresSpeakerSelection,
          cached: true,
        };
      }

      const vocalId = randomBytes(12).toString('hex');
      const sliceAudioPath = path.join(uploadTempDir, `${vocalId}_vt_slice.mp3`);
      const rawVocalPath = path.join(uploadTempDir, `${vocalId}_vt_raw_vocal.wav`);
      const cleanVocalPath = getVocalPath(vocalId);
      const musicPath = path.join(uploadTempDir, `${vocalId}_vt_music.wav`);
      const createdSpeakerPaths = [];
      let musicId = '';
      let ownMusicPath = '';
      let musicIsFullSource = false;
      let sentences = [];
      let currentStage = '校验原素材';
      const reportProgress = (stage, percent, details) => {
        currentStage = stage;
        onProgress(stage, percent, details);
      };

      const existingFullBgm = !forCopyTransfer ? getCachedFullBgm(sourceId, scene) : null;
      const bgmExtractEnd = Math.round(Math.min(metadata.durationSeconds, VOICE_TRANSFER_MAX_FULL_BGM_DURATION_SECONDS) * 1000) / 1000;
      const combineFullBgm = wantFullBgm && !existingFullBgm && !sliceCoversFullSource && range.end <= bgmExtractEnd + 0.05;
      const extractStart = combineFullBgm ? 0 : range.start;
      const extractEnd = combineFullBgm ? bgmExtractEnd : range.end;
      const extractDuration = Math.round((extractEnd - extractStart) * 1000) / 1000;

      try {
        reportProgress(combineFullBgm ? '提取原视频完整音轨' : '提取原音轨', 12);
        await exec('ffmpeg', [
          '-y', '-i', sourcePath,
          '-map', '0:a:0', '-vn',
          '-af', `atrim=start=${extractStart}:end=${extractEnd},asetpts=N/SR/TB`,
          '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '192k',
          sliceAudioPath,
        ], { timeout: 3 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });

        reportProgress(combineFullBgm ? '分离原视频人声与完整 BGM' : '分离人声与 BGM', 25);
        const { voiceUrl, musicUrl, retried } = await separateVoiceWithMediaKit(sliceAudioPath, scene, mediaKey, mediaBase, () => reportProgress('分离服务请求波动，自动重试一次', 30, { retry: true }));
        try { onSeparationUsage?.({ durationSeconds: extractDuration, scene, forCopyTransfer }); } catch {}
        let musicDurationSeconds = 0;
        if (forCopyTransfer) {
          if (!musicUrl) {
            throw fail(`${scene} 场景分离已完成，但服务未返回 music_audio_url，无法保留原 BGM；请检查上游结果`, 502);
          }
          reportProgress('下载分离后的 BGM', 38);
          await downloadFile(musicUrl, musicPath);
          // SFX is deliberately excluded: sound effects can contain residual speech.
          ownMusicPath = musicPath;
          scheduleCleanup?.(musicPath);
          musicId = vocalId;
          musicDurationSeconds = await probeAudioDuration(musicPath).catch(() => 0);
          musicIsFullSource = true;
        } else if (existingFullBgm) {
          musicId = existingFullBgm.hasMusic ? existingFullBgm.musicId : '';
          musicDurationSeconds = existingFullBgm.hasMusic ? (existingFullBgm.durationSeconds || 0) : 0;
          musicIsFullSource = true;
        } else if (combineFullBgm || sliceCoversFullSource) {
          if (musicUrl) {
            try {
              reportProgress(combineFullBgm ? '下载原视频完整 BGM' : '下载分离后的 BGM', 38);
              await downloadFile(musicUrl, musicPath);
              ownMusicPath = musicPath;
              scheduleCleanup?.(musicPath);
              musicId = vocalId;
              musicDurationSeconds = await probeAudioDuration(musicPath).catch(() => 0);
              musicIsFullSource = true;
              putCachedFullBgm(sourceId, scene, {
                musicId: vocalId,
                musicPath,
                durationSeconds: musicDurationSeconds,
                sourceDuration: metadata.durationSeconds,
                hasMusic: true,
                expiresAt: Date.now() + SEPARATION_CACHE_TTL_MS,
              });
            } catch (musicErr) {
              await unlink(musicPath).catch(() => {});
              ownMusicPath = '';
              console.warn('[voice-transfer] full bgm download skipped:', musicErr?.message || musicErr);
            }
          } else {
            musicIsFullSource = true;
            putCachedFullBgm(sourceId, scene, {
              musicId: '',
              musicPath: '',
              durationSeconds: 0,
              sourceDuration: metadata.durationSeconds,
              hasMusic: false,
              expiresAt: Date.now() + SEPARATION_CACHE_TTL_MS,
            });
          }
        } else if (wantFullBgm) {
          // Very long video (>5 min) where vocal slice is past bgmExtractEnd: extract full BGM separately.
          const fullBgm = await extractFullSourceBgm({ sourceId, sourcePath, scene, onProgress: reportProgress });
          musicId = fullBgm.hasMusic ? fullBgm.musicId : '';
          musicDurationSeconds = fullBgm.hasMusic ? (fullBgm.durationSeconds || 0) : 0;
          musicIsFullSource = true;
        } else if (musicUrl) {
          try {
            reportProgress('下载分离后的 BGM', 38);
            await downloadFile(musicUrl, musicPath);
            ownMusicPath = musicPath;
            scheduleCleanup?.(musicPath);
            musicId = vocalId;
            musicDurationSeconds = await probeAudioDuration(musicPath).catch(() => 0);
          } catch (musicErr) {
            await unlink(musicPath).catch(() => {});
            ownMusicPath = '';
            console.warn('[voice-transfer] optional bgm download skipped:', musicErr?.message || musicErr);
          }
        }
        reportProgress('下载分离后的人声', 42);
        await downloadFile(voiceUrl, rawVocalPath);
        reportProgress('准备原声样本', 48);
        if (forCopyTransfer) {
          // Preserve the source timeline. The voice-transfer cleaner removes pauses,
          // which would make ASR timestamps unusable for a BGM-aligned edit.
          await exec('ffmpeg', [
            '-y', '-i', rawVocalPath, '-vn', '-ac', '1', '-ar', '24000',
            '-c:a', 'pcm_s16le', cleanVocalPath,
          ], { timeout: 2 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
        } else {
          await postProcessVocal(rawVocalPath, cleanVocalPath, combineFullBgm ? range : null);
        }
        const cleanDuration = await probeAudioDuration(cleanVocalPath);
        if (!cleanDuration || cleanDuration < 0.5) {
          throw fail('截取区间内未检测到清晰人声，请调整时间段后重试', 400);
        }

        const vocalFingerprint = await fingerprintVocal(cleanVocalPath);
        scheduleCleanup?.(cleanVocalPath);

        // Detect multiple speakers on the clean vocal track so users can audition & pick one before cloning.
        let speakers = [];
        if (typeof diarizeVocal === 'function') {
          try {
            reportProgress(forCopyTransfer ? '转写文案与识别说话人' : '检测说话人', 60);
            const rawSentences = await diarizeVocal({ audioPath: cleanVocalPath, audioUrl: voiceUrl });
            if (forCopyTransfer) sentences = rawSentences;
            const grouped = groupSpeakerSegments(rawSentences, cleanDuration + 0.5);
            if (grouped.length >= 2) {
              const limited = grouped.slice(0, 6);
              for (let idx = 0; idx < limited.length; idx++) {
                const sp = limited[idx];
                const spVocalId = randomBytes(12).toString('hex');
                const spVocalPath = getVocalPath(spVocalId);
                const filterParts = [];
                const concatInputs = [];
                sp.segments.forEach((seg, segIdx) => {
                  filterParts.push(`[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[s${segIdx}]`);
                  concatInputs.push(`[s${segIdx}]`);
                });
                const filterComplex = sp.segments.length === 1
                  ? `${filterParts[0]};[s0]loudnorm=I=-16:TP=-1.5:LRA=11[out]`
                  : `${filterParts.join(';')};${concatInputs.join('')}concat=n=${sp.segments.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
                await exec('ffmpeg', [
                  '-y', '-i', cleanVocalPath,
                  '-filter_complex', filterComplex,
                  '-map', '[out]',
                  '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
                  spVocalPath,
                ], { timeout: 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
                createdSpeakerPaths.push(spVocalPath);
                scheduleCleanup?.(spVocalPath);
                const spDuration = await probeAudioDuration(spVocalPath).catch(() => sp.totalDuration);
                speakers.push({
                  speakerId: sp.speakerId,
                  label: `音色 ${idx + 1}`,
                  vocalId: spVocalId,
                  vocalUrl: `/uploads/${path.basename(spVocalPath)}`,
                  durationSeconds: spDuration || sp.totalDuration,
                  sampleText: sp.sampleText,
                });
              }
            } else if (grouped.length === 1) {
              speakers = [{
                speakerId: grouped[0].speakerId,
                label: '音色 1',
                vocalId,
                vocalUrl: `/uploads/${path.basename(cleanVocalPath)}`,
                durationSeconds: cleanDuration,
                sampleText: grouped[0].sampleText,
              }];
            }
          } catch (diarizeErr) {
            if (forCopyTransfer) throw diarizeErr;
            console.warn('[voice-transfer] speaker diarization skipped:', diarizeErr?.message || diarizeErr);
          }
        }

        if (speakers.length === 0) {
          speakers = [{
            speakerId: 0,
            label: '音色 1',
            vocalId,
            vocalUrl: `/uploads/${path.basename(cleanVocalPath)}`,
            durationSeconds: cleanDuration,
            sampleText: '',
          }];
        }
        if (forCopyTransfer && !sentences.length) {
          throw fail('无法获得带说话人和时间轴的转写，请检查音频后重试', 422);
        }
        const requiresSpeakerSelection = speakers.length > 1;

        reportProgress('整理音色样本', forCopyTransfer ? 68 : 90);
        separationCache.set(cacheKey, {
          vocalId,
          vocalPath: cleanVocalPath,
          vocalFingerprint,
          durationSeconds: cleanDuration,
          speakers,
          sentences,
          musicId,
          musicDurationSeconds,
          musicIsFullSource,
          requiresSpeakerSelection,
          expiresAt: Date.now() + SEPARATION_CACHE_TTL_MS,
        });
        const entry = separationCache.get(cacheKey);
        checkpoints?.put('separation',cacheKey,entry,entry.expiresAt);

        return {
          ok: true,
          vocalId,
          vocalUrl: `/uploads/${path.basename(cleanVocalPath)}`,
          vocalFingerprint,
          durationSeconds: cleanDuration,
          startSeconds: range.start,
          endSeconds: range.end,
          scene,
          speakers,
          sentences: forCopyTransfer ? sentences : undefined,
          musicId: musicId || undefined,
          musicUrl: musicId ? `/uploads/${path.basename(getMusicPath(musicId))}` : undefined,
          musicDurationSeconds,
          musicIsFullSource,
          requiresSpeakerSelection,
          cached: false,
          retried: Boolean(retried),
        };
      } catch (error) {
        await unlink(cleanVocalPath).catch(() => {});
        if (ownMusicPath) await unlink(ownMusicPath).catch(() => {});
        await Promise.all(createdSpeakerPaths.map((p) => unlink(p).catch(() => {})));
        throw fail(`${currentStage}：${error?.message || '处理失败，具体原因未确认'}`, error?.statusCode || 502);
      } finally {
        await Promise.all([
          unlink(sliceAudioPath).catch(() => {}),
          unlink(rawVocalPath).catch(() => {}),
        ]);
      }
    },

    async separateForCopy(body, onProgress) {
      return this.separateVocal(body, { forCopyTransfer: true, onProgress });
    },

    async synthesizeMp3(body, req) {
      pruneCaches();
      const vocalId = normalizeVoiceTransferId(body?.vocalId);
      const vocalPath = getVocalPath(vocalId);
      if (!vocalPath || !existsSync(vocalPath)) {
        throw fail('提取的纯人声已过期，请重新提取后再试', 404);
      }

      const text = String(body?.text || '').trim();
      if (!text) {
        throw fail('请输入要生成的目标文案', 400);
      }
      if (text.length > VOICE_TRANSFER_MAX_TEXT_LENGTH) {
        throw fail(`目标文案不能超过 ${VOICE_TRANSFER_MAX_TEXT_LENGTH} 字`, 400);
      }

      const config = getConfig();
      const apiKey = String(config?.aliyunApiKey || '').trim();
      if (!apiKey) {
        throw fail('服务端缺少 ALIYUN_API_KEY，暂时无法使用阿里云声音克隆', 400);
      }

      await ensureTools();
      let enrollBuffer;
      const vocalDuration = await probeAudioDuration(vocalPath).catch(() => 0);
      if (vocalDuration > 22) {
        const trimPath = path.join(uploadTempDir, `${randomBytes(8).toString('hex')}_vt_enroll.wav`);
        try {
          await exec('ffmpeg', [
            '-y', '-i', vocalPath,
            '-vn', '-af', 'silenceremove=start_periods=1:start_duration=0.1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.6:stop_threshold=-45dB',
            '-t', '20', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
            trimPath,
          ], { timeout: 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
          const trimDuration = await probeAudioDuration(trimPath).catch(() => 0);
          if (trimDuration < 3) {
            await exec('ffmpeg', [
              '-y', '-i', vocalPath, '-t', '20',
              '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
              trimPath,
            ], { timeout: 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
          }
          enrollBuffer = await readFile(trimPath);
        } finally {
          await unlink(trimPath).catch(() => {});
        }
      } else {
        if ((await stat(vocalPath)).size > 10 * 1024 * 1024) {
          throw fail('纯人声样本大小不符合阿里云要求（需大于 0 且不超过 10MB）', 400);
        }
        enrollBuffer = await readFile(vocalPath);
      }
      if (!enrollBuffer.length || enrollBuffer.length > 10 * 1024 * 1024) {
        throw fail('纯人声样本大小不符合阿里云要求（需大于 0 且不超过 10MB）', 400);
      }

      const vocalFingerprint = createHash('sha256').update(enrollBuffer).digest('hex');
      const voiceCacheKey = `${voiceModel}:${vocalFingerprint}`;
      let cachedVoice = tempVoiceCache.get(voiceCacheKey);
      let reusedVoice = false;

      if (cachedVoice && cachedVoice.expiresAt > Date.now() && cachedVoice.voiceId) {
        reusedVoice = true;
      } else {
        let pending = creatingVoices.get(voiceCacheKey);
        reusedVoice = Boolean(pending);
        if (!pending) {
          pending = (async () => {
            const audioData = `data:audio/wav;base64,${enrollBuffer.toString('base64')}`;
            const created = await aliyunVoiceService.create({
              apiKey,
              preferredName: `vt${vocalFingerprint.slice(0, 8)}`,
              audioData,
              req,
              targetModel: voiceModel,
              ...(voiceModel === ALIYUN_COPY_VOICE_MODEL && { forCopyTransfer: true }),
            });
            const voiceId = String(created?.output?.voice_id || created?.output?.voice || '').trim();
            if (!voiceId) {
              throw fail('阿里云音色克隆成功但未返回音色 ID', 502);
            }
            const entry = {
              voiceId,
              engineModel: created.engineModel || voiceModel,
              expiresAt: Date.now() + TEMP_VOICE_CACHE_TTL_MS,
            };
            tempVoiceCache.set(voiceCacheKey, entry);
            return entry;
          })().finally(() => creatingVoices.delete(voiceCacheKey));
          creatingVoices.set(voiceCacheKey, pending);
        }
        cachedVoice = await pending;
      }

      body.onSynthesisProgress?.('正在合成人声');
      // Deployment polling and transient failures have independent finite budgets.
      let wavBuffer = null;
      let deployPolls = 0;
      let transientRetries = 0;
      const wait = voiceDeployTimeoutMs ? deploymentWait({
        slot: deploymentContext?.(), timeoutMs: voiceDeployTimeoutMs, now: deployNow,
        notify: phase => body?.onVoicePreparing?.(deployPolls, phase),
      }) : null;
      const pendingError = () => {
        wait?.report('timeout');
        return Object.assign(fail('音色仍在准备中，已保留音色；稍后重试即可，无需重新分离或重复克隆。', 409), {
          diagnostic: { code: 'voice_deploy_pending', deployPolls, transientRetries },
        });
      };
      try {
        while (!wavBuffer) {
          if (deployPolls && wait?.expired()) throw pendingError();
          try {
            wavBuffer = await aliyunVoiceService.synthesize({
              apiKey, model: cachedVoice.engineModel, voice: cachedVoice.voiceId,
              text, enableSsml: body?.enableSsml === true, rate: body?.rate,
              ...(voiceModel === ALIYUN_COPY_VOICE_MODEL && { forCopyTransfer: true, duration: body.duration }),
              ...(wait && { beforeSpeech: wait.beforeSpeech, queryTimeout: wait.queryTimeout }),
            });
            if (!wavBuffer) throw fail('阿里云返回空音频，请重试', 502);
          } catch (error) {
            const status = Number(error?.statusCode) || 0;
            const msg = String(error?.message || '');
            if (!wait?.isReady() && (status === 409 || status === 400) && /准备中|尚未准备就绪|未准备就绪|DEPLOYING|not\s+ready/i.test(msg)) {
              deployPolls += 1;
              if (wait ? wait.expired() : deployPolls >= voiceDeployMaxAttempts) throw pendingError();
              if (!wait || (deployPolls === 1 && !wait.isParked())) body?.onVoicePreparing?.(deployPolls);
              await sleepImpl(wait ? wait.delay() : voiceDeployPollIntervalMs);
              continue;
            }
            if (deployPolls && wait?.expired() && status === 504) throw pendingError();
            const transient = [429, 500, 502, 503, 504].includes(status) ||
              /stalled|no data timeout|timeout|temporarily unavailable|internal\s*error|service\s*unavailable|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
            if (transient && transientRetries < 2) {
              transientRetries += 1;
              await sleepImpl(voiceDeployPollIntervalMs * transientRetries);
              continue;
            }
            throw error;
          }
        }
      } finally { wait?.close(); }

      const ttsId = randomBytes(10).toString('hex');
      const outputId = randomBytes(10).toString('hex');
      const ttsWavPath = getTtsPath(ttsId);
      const outputMp3Path = path.join(uploadTempDir, `${outputId}_vt_output.mp3`);
      const restoreBgm = body?.restoreBgm === true;
      const bgmLevel = normalizeBgmLevel(body?.bgmLevel);

      try {
        await pipeline(
          (async function* () { yield wavBuffer; })(),
          createWriteStream(ttsWavPath)
        );
        scheduleCleanup?.(ttsWavPath);

        const resolvedBgm = await resolveBgmForMix({
          restoreBgm,
          sourceId: body?.sourceId,
          scene: body?.scene,
          musicId: body?.musicId || vocalId,
          onProgress: (stage) => body.onSynthesisProgress?.(stage),
        });
        const musicId = resolvedBgm.musicId;
        const musicPath = resolvedBgm.musicPath;

        body.onSynthesisProgress?.(restoreBgm && musicPath ? '正在混合背景音乐' : '正在导出 MP3');
        const mixResult = await renderVoiceTransferMp3({
          ttsWavPath,
          outputMp3Path,
          musicPath,
          restoreBgm,
          bgmLevel,
          noMusicInSource: resolvedBgm.noMusicInSource,
        });

        const mp3Info = await stat(outputMp3Path);
        const mp3Duration = await probeAudioDuration(outputMp3Path).catch(() => 0);
        scheduleCleanup?.(outputMp3Path);

        const now = new Date();
        const stamp = `${now.getMonth() + 1}月${now.getDate()}日_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
        return {
          ok: true,
          audioUrl: `/uploads/${path.basename(outputMp3Path)}`,
          fileName: `音色转移_${stamp}.mp3`,
          size: mp3Info.size,
          durationSeconds: mp3Duration,
          reusedVoice,
          ttsId,
          musicId: musicId || undefined,
          musicIsFullSource: resolvedBgm.musicIsFullSource,
          bgmApplied: mixResult.bgmApplied,
          bgmLevel: mixResult.bgmLevel,
          bgmSkippedReason: mixResult.bgmSkippedReason || '',
        };
      } catch (error) {
        await unlink(outputMp3Path).catch(() => {});
        throw error;
      }
    },

    async remixMp3(body) {
      pruneCaches();
      const ttsId = normalizeVoiceTransferId(body?.ttsId);
      const ttsWavPath = getTtsPath(ttsId);
      if (!ttsWavPath || !existsSync(ttsWavPath)) {
        throw fail('上次合成的纯人声缓存已过期，请重新生成 MP3', 404);
      }
      await ensureTools();
      const restoreBgm = body?.restoreBgm === true;
      const bgmLevel = normalizeBgmLevel(body?.bgmLevel);
      const outputId = randomBytes(10).toString('hex');
      const outputMp3Path = path.join(uploadTempDir, `${outputId}_vt_output.mp3`);
      try {
        const resolvedBgm = await resolveBgmForMix({
          restoreBgm,
          sourceId: body?.sourceId,
          scene: body?.scene,
          musicId: body?.musicId,
        });
        const musicId = resolvedBgm.musicId;
        const musicPath = resolvedBgm.musicPath;
        const mixResult = await renderVoiceTransferMp3({
          ttsWavPath,
          outputMp3Path,
          musicPath,
          restoreBgm,
          bgmLevel,
          noMusicInSource: resolvedBgm.noMusicInSource,
        });
        const mp3Info = await stat(outputMp3Path);
        const mp3Duration = await probeAudioDuration(outputMp3Path).catch(() => 0);
        scheduleCleanup?.(outputMp3Path);

        const now = new Date();
        const stamp = `${now.getMonth() + 1}月${now.getDate()}日_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
        return {
          ok: true,
          audioUrl: `/uploads/${path.basename(outputMp3Path)}`,
          fileName: `音色转移_${stamp}.mp3`,
          size: mp3Info.size,
          durationSeconds: mp3Duration,
          reusedVoice: true,
          remixed: true,
          ttsId,
          musicId: musicId || undefined,
          musicIsFullSource: resolvedBgm.musicIsFullSource,
          bgmApplied: mixResult.bgmApplied,
          bgmLevel: mixResult.bgmLevel,
          bgmSkippedReason: mixResult.bgmSkippedReason || '',
        };
      } catch (error) {
        await unlink(outputMp3Path).catch(() => {});
        throw error;
      }
    },

    async cleanup(body) {
      const sourceId = normalizeVoiceTransferId(body?.sourceId);
      const vocalIds = [
        normalizeVoiceTransferId(body?.vocalId),
        ...(Array.isArray(body?.vocalIds) ? body.vocalIds.map((id) => normalizeVoiceTransferId(id)) : []),
      ].filter(Boolean);
      if (sourceId) {
        const vtPath = getSourcePath(sourceId);
        const clipPath = path.join(uploadTempDir, `${sourceId}_clip_source`);
        for (const p of [vtPath, clipPath]) {
          unregisterMimeType?.(path.basename(p));
          await removeMediaWhenUnused(p);
        }
        for (const key of separationCache.keys()) {
          if (key.startsWith(`${sourceId}:`)) separationCache.delete(key);
        }
        for (const [key, entry] of fullBgmCache.entries()) {
          if (key.startsWith(`${sourceId}:`)) {
            if (entry?.musicPath) await removeMediaWhenUnused(entry.musicPath);
            fullBgmCache.delete(key);
          }
        }
      }
      for (const vid of new Set(vocalIds)) {
        await removeMediaWhenUnused(getVocalPath(vid));
        await removeMediaWhenUnused(getMusicPath(vid));
      }
      const musicId = normalizeVoiceTransferId(body?.musicId);
      if (musicId) await removeMediaWhenUnused(getMusicPath(musicId));
      const ttsId = normalizeVoiceTransferId(body?.ttsId);
      if (ttsId) await removeMediaWhenUnused(getTtsPath(ttsId));
      return { ok: true };
    },
  };
  for (const method of ['separateVocal', 'synthesizeMp3', 'remixMp3']) {
    const original = service[method];
    service[method] = async function (body, ...args) {
      const release = retainMediaFiles([
        resolveExistingSourcePath(body?.sourceId), getVocalPath(body?.vocalId),
        getMusicPath(body?.musicId), getTtsPath(body?.ttsId),
      ]);
      try { return await original.call(service, body, ...args); }
      finally { release(); }
    };
  }
  return service;
}
