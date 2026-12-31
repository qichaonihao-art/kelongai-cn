import { ALIYUN_COPY_VOICE_MODEL } from './aliyun-voice.mjs';
import { digest, exportEvidence } from './learning-evidence.mjs';
import { detectResidualFactConflicts } from './copy-fact-check.mjs';
import { retainMediaFiles } from './media-lifetime.mjs';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { link, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_SENTENCES = 120;
const TTL_MS = 24 * 60 * 60 * 1000;
const idPattern = /^[a-f0-9]{24}$/;

export function normalizePaintingImages(painting) {
  if (painting == null) return null;
  if (!painting || typeof painting !== 'object' || Array.isArray(painting)) throw fail('画心图片格式无效');
  const normalize = (value) => {
    if (!value) return null;
    if (typeof value !== 'string' || value.length > 4 * 1024 * 1024) throw fail('画心图片过大，请压缩后重试', 413);
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match) throw fail('画心图片仅支持 JPG、PNG、WebP');
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw fail('画心图片过大，请压缩后重试', 413);
    const valid = match[1] === 'jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      : match[1] === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
    if (!valid) throw fail('图片内容与格式不符，请重新上传');
    return value;
  };
  const target = normalize(painting.target);
  if (!target) throw fail('画面不同时必须上传目标画心图片');
  return { source: normalize(painting.source), target };
}

const countSpokenChars = (text) => String(text || '').replace(/[\s，,。！？!?；;：:、“”"'‘’（）()【】[\]《》<>—\-…·]/g, '').length;

// Match TTS delivery pace to the original speaker's actual cadence so cloned
// sentences blend smoothly with surrounding unedited audio instead of sounding rushed.
export function estimateCopySpeechRate(sentence, speakerSentences = []) {
  const slot = Number(sentence?.end) - Number(sentence?.start);
  const origChars = countSpokenChars(sentence?.original);
  const revisedChars = countSpokenChars(sentence?.revised || sentence?.original);
  let totalChars = 0;
  let totalSeconds = 0;
  for (const item of Array.isArray(speakerSentences) ? speakerSentences : []) {
    const dur = Number(item?.end) - Number(item?.start);
    const chars = countSpokenChars(item?.original);
    if (Number.isFinite(dur) && dur >= 0.4 && chars > 0) {
      totalChars += chars;
      totalSeconds += dur;
    }
  }
  const speakerRate = totalSeconds >= 1 ? totalChars / totalSeconds : 0;
  const sentenceRate = Number.isFinite(slot) && slot >= 0.4 && origChars > 0 ? origChars / slot : 0;
  const blendedCharsPerSec = sentenceRate && speakerRate
    ? sentenceRate * 0.6 + speakerRate * 0.4
    : (sentenceRate || speakerRate);
  if (!blendedCharsPerSec) return 0.94;
  // qwen-audio-3.1-tts-flash at rate=1.0 reads Chinese narration around ~4.3 chars/sec.
  let rate = blendedCharsPerSec / 4.3;
  if (origChars > 0 && revisedChars > origChars) {
    rate *= Math.min(1.12, revisedChars / origChars);
  }
  return Math.round(Math.min(1.02, Math.max(0.82, rate)) * 100) / 100;
}

// Only request native timing within the model's recommended 0.5–2x reading window.
// Outliers keep the original speed estimation and final alignment safeguards.
export function copySpeechTiming(model, text, slot, estimatedRate) {
  const naturalSeconds = countSpokenChars(text) / 4.3;
  if (model === ALIYUN_COPY_VOICE_MODEL && Number.isFinite(slot) && slot > 0.1 && slot <= 60
      && slot >= naturalSeconds * 0.5 && slot <= naturalSeconds * 2) {
    return { duration: Math.round(slot * 1000) / 1000 };
  }
  return { rate: estimatedRate };
}

export function parseMeanVolumeDb(output) {
  const match = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/i.exec(String(output || ''));
  if (!match) return null;
  const db = Number(match[1]);
  return Number.isFinite(db) && db > -60 ? db : null;
}

export function computeLoudnessGainDb(targetDb, sourceDb) {
  if (!Number.isFinite(targetDb) || !Number.isFinite(sourceDb) || targetDb <= -60 || sourceDb <= -60) return 0;
  const clamped = Math.min(12, Math.max(-18, targetDb - sourceDb));
  const rounded = Math.round(clamped * 100) / 100;
  return Math.abs(rounded) < 0.3 ? 0 : rounded;
}

export function normalizeOutputVolume(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 100;
  return Math.round(Math.min(250, Math.max(50, n)));
}

export function computeRescueSpeechRate(currentRate, length, slot, { hadSsml = false } = {}) {
  if (!Number.isFinite(length) || !Number.isFinite(slot) || slot <= 0.1) return null;
  if (length / slot <= 1.3) return null;
  const baseRate = Number.isFinite(Number(currentRate)) && Number(currentRate) > 0 ? Number(currentRate) : 1.0;
  const targetRate = baseRate * (length / (slot * 1.12));
  const nextRate = Math.round(Math.min(1.15, Math.max(Math.min(1.15, baseRate + 0.08), targetRate)) * 100) / 100;
  if (!hadSsml && nextRate <= baseRate + 0.01) return null;
  return nextRate;
}

export function resolveReplacementTempo(length, slot, originalText = '', sentenceIndex = -1) {
  if (!Number.isFinite(length) || length <= 0.2) {
    throw fail(`「${String(originalText).slice(0, 18)}」新生成的语音异常为空，请稍后重试`, 502);
  }
  if (!Number.isFinite(slot) || slot <= 0.1) {
    throw fail(`「${String(originalText).slice(0, 18)}」原句时间窗异常，请重新分析`, 422);
  }
  const rawTempo = length / slot;
  if (!Number.isFinite(rawTempo)) {
    throw fail(`「${String(originalText).slice(0, 18)}」语音时长计算异常，请重试`, 422);
  }
  if (rawTempo > 1.35) {
    throw Object.assign(fail(
      `「${String(originalText).slice(0, 18)}」新语音（${length.toFixed(1)}秒）比原句（${slot.toFixed(1)}秒）长太多，请精简几个字后重试`,
      422
    ), { errorCode: 'COPY_AUDIO_OVER_WINDOW', sentenceIndex });
  }
  // When synthesized speech is noticeably shorter than the original slot, slow it
  // gently to 0.90x rather than snapping back to 1.0x so it blends with calmer delivery.
  if (rawTempo < 0.88) {
    const gentleTempo = 0.9;
    return { tempo: gentleTempo, playedDuration: Math.min(slot, length / gentleTempo) };
  }
  return { tempo: rawTempo, playedDuration: Math.min(slot, length / rawTempo) };
}

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

export function applyCopyEdits(sentences, edits) {
  if (!Array.isArray(edits) || edits.length > MAX_SENTENCES) throw fail('文案修改结果格式无效', 502);
  const byIndex = new Map();
  for (const entry of edits) {
    const index = Number(entry?.index);
    if (!Number.isInteger(index) || index < 0 || index >= sentences.length || byIndex.has(index)) {
      throw fail('模型返回了重复或不存在的句子编号，请人工检查', 422);
    }
    if (!Array.isArray(entry.patches) || entry.patches.length > 8) throw fail('模型返回的替换项无效', 422);
    byIndex.set(index, entry);
  }
  return sentences.map((sentence, index) => {
    const original = sentence.text;
    let revised = original;
    const changes = [];
    for (const patch of byIndex.get(index)?.patches || []) {
      const from = String(patch?.from || '');
      const to = String(patch?.to || '');
      if (!from || !to || from === to || !revised.includes(from) || revised.split(from).length !== 2) {
        throw fail(`第 ${index + 1} 句的替换无法准确定位，请人工检查`, 422);
      }
      revised = revised.replace(from, to);
      changes.push({ from, to });
    }
    const lengthRatio = original.length ? revised.length / original.length : 1;
    const pauseHints = byIndex.get(index)?.pauses;
    const pauses = changes.length && Array.isArray(pauseHints) ? pauseHints.slice(0, 4).filter((hint) => {
      const after = String(hint?.after || '');
      const position = revised.indexOf(after);
      return after.length > 0 && after.length <= 30 && position >= 0 && revised.indexOf(after, position + 1) < 0
        && position + after.length < revised.length - 1 && [150, 220, 300].includes(Number(hint?.ms));
    }).map(({ after, ms }) => ({ after, ms: Number(ms) })) : [];
    return {
      ...sentence, original, revised, changes,
      pauses,
      needsReview: lengthRatio < 0.78 || lengthRatio > 1.22 || changes.length > 3,
    };
  });
}

const escapeSpeechXml = (value) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);

// Keep the edited copy untouched. Insert controlled pauses only in the TTS payload,
// spending a small fraction of the original sentence window on silence.
export function buildCopySpeech(text, slotSeconds, hints = []) {
  if (!Number.isFinite(slotSeconds) || slotSeconds < 1.5) return { text, enableSsml: false };
  // Skip extra pause injection on dense sentences so added silence does not force atempo speedup.
  if (countSpokenChars(text) / slotSeconds > 4.3) return { text, enableSsml: false };
  const candidates = [];
  for (const match of text.matchAll(/[，,；;：:。！？!?]/g)) {
    const at = match.index + match[0].length;
    if (at < text.length - 1) candidates.push({ at, ms: /[；;。！？!?]/.test(match[0]) ? 260 : 180 });
  }
  for (const hint of hints) {
    const anchor = String(hint?.after || '');
    if (!anchor) continue;
    const start = text.indexOf(anchor);
    if (start < 0 || text.indexOf(anchor, start + 1) >= 0) continue;
    const at = start + anchor.length;
    if (at < 2 || at >= text.length - 1 || /[，,；;：:。！？!?]/.test(text[at - 1] || '')) continue;
    if (![150, 220, 300].includes(Number(hint.ms))) continue;
    candidates.push({ at, ms: Number(hint.ms) });
  }
  let budgetMs = Math.min(800, Math.floor(slotSeconds * 120));
  const selected = [];
  for (const { at, ms } of candidates.sort((a, b) => a.at - b.at)) {
    if (selected.length >= 3 || budgetMs < 120) break;
    if (selected.some((item) => Math.abs(item.at - at) <= 1)) continue;
    const duration = Math.min(ms, budgetMs);
    if (duration < 120) break;
    selected.push({ at, ms: duration });
    budgetMs -= duration;
  }
  if (!selected.length) return { text, enableSsml: false };
  let pos = 0;
  const fragments = [];
  for (const pause of selected) {
    fragments.push(escapeSpeechXml(text.slice(pos, pause.at)), `<break time="${pause.ms}ms"/>`);
    pos = pause.at;
  }
  fragments.push(escapeSpeechXml(text.slice(pos)));
  return { text: `<speak>${fragments.join('')}</speak>`, enableSsml: true };
}

// Build exact original-vocal windows covering ONLY unchanged sentences so gaps between
// replaced sentences never leak chopped half-syllables from ASR timestamp drift.
export function computeKeptOriginalWindows(edited, duration) {
  const safeDuration = Math.max(0, Number(duration) || 0);
  if (!safeDuration) return [];
  const list = Array.isArray(edited) ? edited : [];
  const replaced = list.filter((s) => s.original !== s.revised);
  const kept = list.filter((s) => s.original === s.revised);
  if (!replaced.length) return [{ start: 0, end: safeDuration }];
  if (!kept.length) return [];

  const windows = [];
  for (const item of kept) {
    let start = Math.max(0, item.start - 0.06);
    let end = Math.min(safeDuration, item.end + 0.08);
    // Never encroach within 40ms of any replaced sentence boundary.
    for (const rep of replaced) {
      if (rep.end <= item.start + 0.05) {
        start = Math.max(start, Math.min(item.start, rep.end + 0.04));
      }
      if (rep.start >= item.end - 0.05) {
        end = Math.min(end, Math.max(item.end, rep.start - 0.04));
      }
    }
    if (end - start < 0.04) continue;
    const prev = windows[windows.length - 1];
    const hasReplacedBetween = prev && replaced.some((rep) => rep.start >= prev.end - 0.05 && rep.end <= start + 0.05);
    if (prev && !hasReplacedBetween && start - prev.end <= 0.35) {
      prev.end = Math.max(prev.end, end);
    } else {
      windows.push({
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
      });
    }
  }
  return windows;
}

export function normalizeCopySentences(raw, duration) {
  if (!Array.isArray(raw) || raw.length > MAX_SENTENCES) throw fail('语音句子过多，请先截短素材', 422);
  const result = raw.map((s) => ({
    text: String(s?.text || '').trim(),
    speakerId: String(s?.speaker_id ?? '0'),
    start: Number(s?.begin_time) / 1000,
    end: Number(s?.end_time) / 1000,
  })).filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
  result.sort((a, b) => a.start - b.start);
  if (!result.length || result.some((s, i) => s.start < 0 || s.end > duration + 0.4 || (i && s.start < result[i - 1].end - 0.05))) {
    throw fail('转写时间轴缺失或有多人同时说话，请先人工整理素材', 422);
  }
  return result;
}

export function createCopyTransferService({ uploadTempDir, checkpoints, voiceService, exec, editText, probeDuration, scheduleCleanup, onSubmittedCopy = () => {} }) {
  const plans = new Map();
  const outputs = new Map();
  const rendering = new Set();
  function savePlan(plan) {
    checkpoints?.put('plan', plan.planId, { ...plan, failedLengths: [...plan.failedLengths] }, plan.expiresAt);
  }
  function getPlan(id) {
    if (plans.has(id)) return plans.get(id);
    const saved = checkpoints?.get('plan',id);
    if (!saved) return;
    saved.failedLengths = new Map(saved.failedLengths);
    plans.set(id,saved);
    setTimeout(() => plans.delete(id), Math.max(0,saved.expiresAt-Date.now())).unref?.();
    return saved;
  }
  function audioLocation(saved) {
    return path.join(uploadTempDir,path.basename(saved.name));
  }
  async function reusableAudio(key) {
    const saved = checkpoints?.get('sentence',key);
    if (!saved) return;
    const file = audioLocation(saved);
    const info = await stat(file).catch(()=>null);
    if (!info?.isFile() || !info.size || info.size !== saved.size || info.mtimeMs !== saved.mtime) {
      checkpoints.delete('sentence',key);
      return;
    }
    return {audioPath:file,length:saved.length};
  }

  async function analyze(body, onProgress = () => {}) {
    const sourceId = String(body?.sourceId || '');
    if (!idPattern.test(sourceId)) throw fail('素材编号无效');
    const fields = ['name', 'usage', 'material', 'structure', 'scenes'];
    const normalizeProduct = (value) => Object.fromEntries(fields.map((field) => [field, String(value?.[field] || '').trim().slice(0, 500)]));
    const profile = {
      source: normalizeProduct(body?.profile?.source),
      target: normalizeProduct(body?.profile?.target),
      instructions: String(body?.profile?.instructions || '').trim().slice(0, 1000),
    };
    if (!profile.source.name || !profile.source.usage || !profile.target.name || !profile.target.usage) {
      throw fail('请填写原产品和目标产品的名称、使用方式');
    }
    for (const field of ['material', 'structure', 'scenes']) {
      if (profile.source[field] && !profile.target[field]) {
        throw fail(`原产品已填写${{ material: '材质', structure: '结构', scenes: '适用场景' }[field]}，请填写目标产品的对应信息`, 400);
      }
    }
    const painting = normalizePaintingImages(body?.painting);
    const separated = await voiceService.separateForCopy({ sourceId, scene: 'Narrate' }, onProgress);
    onProgress('核对分离后的背景音轨', 70);
    if (separated.musicId && !existsSync(path.join(uploadTempDir, `${separated.musicId}_vt_music.wav`))) {
      throw fail('原背景音乐暂不可用，请重新分析', 422);
    }
    onProgress('核对转写时间轴', 74);
    const sentences = normalizeCopySentences(separated.sentences, separated.endSeconds);
    onProgress('豆包对照产品信息修改文案', 78);
    const planId = randomBytes(12).toString('hex');
    let learningUsage;
    const edits = await editText({ sentences, profile, painting, onProgress, learningTaskId: planId, onLearningUsage: receipt => { learningUsage = receipt; } });
    const revised = applyCopyEdits(sentences, edits);
    const residualConflicts = detectResidualFactConflicts(revised, profile);
    if (residualConflicts.length) {
      const warningByIndex = new Map(residualConflicts.map((c) => [c.index, `${c.reason}：${c.matchedTerms.join('、')}`]));
      for (let idx = 0; idx < revised.length; idx++) {
        const warning = warningByIndex.get(idx);
        if (warning) {
          revised[idx].needsReview = true;
          revised[idx].factWarning = warning;
        }
      }
    }
    const speakerMap = new Map(separated.speakers.map((sp) => [String(sp.speakerId), sp]));
    const needsReview = Boolean(painting) || separated.speakers.length > 1 || revised.some((s) => s.needsReview || (s.changes.length && (!speakerMap.has(s.speakerId) || speakerMap.get(s.speakerId).durationSeconds < 3)));
    const plan = {
      draftHash: digest(revised.map(s => s.revised)), failedLengths: new Map(),
      sourceId, planId, learningUsage, profile, sentences: revised, speakers: separated.speakers,
      vocalId: separated.vocalId, musicId: separated.musicId,
      duration: separated.endSeconds, expiresAt: Date.now() + TTL_MS,
    };
    savePlan(plan);
    plans.set(planId, plan);
    setTimeout(() => plans.delete(planId), TTL_MS).unref?.();
    onProgress('文案分析完成', 100);
    return { planId, draftHash: plan.draftHash, learningUsage, profile, sentences: revised, speakers: separated.speakers.map(({ speakerId, label, durationSeconds, vocalUrl }) => ({ speakerId, label, durationSeconds, vocalUrl })), needsReview, duration: plan.duration };
  }

  async function render(body, req, onProgress = () => {}) {
    const planId = String(body?.planId || '');
    const plan = getPlan(planId);
    if (!plan || plan.expiresAt < Date.now()) throw fail('预览已过期，请重新分析素材', 410);
    const vocalPath = path.join(uploadTempDir, `${plan.vocalId}_vt_vocal.wav`);
    const musicPath = plan.musicId ? path.join(uploadTempDir, `${plan.musicId}_vt_music.wav`) : '';
    if (!existsSync(vocalPath) || (musicPath && !existsSync(musicPath))) throw fail('音轨已过期，请重新分析素材', 410);
    const revisions = body?.revisions;
    if (!Array.isArray(revisions) || revisions.length !== plan.sentences.length) throw fail('请先检查全部文案');
    const edited = plan.sentences.map((sentence, index) => {
      const revised = String(revisions[index] || '').trim();
      if (!revised || revised.length > 300 || revised.length > sentence.original.length * 1.35 + 5) {
        if (revised) { plan.failedLengths.set(index, revised.length); savePlan(plan); }
        throw Object.assign(fail(`第 ${index + 1} 句长度不适合原音轨，请缩短后重试`, 422),
          { errorCode: revised ? 'COPY_TEXT_OVER_LIMIT' : 'COPY_TEXT_EMPTY', sentenceIndex: index });
      }
      return { ...sentence, revised, pauses: revised === sentence.revised ? sentence.pauses : [] };
    });
    const probeActiveVolumeDb = async (filePath, { start, end } = {}) => {
      const args = ['-hide_banner'];
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        args.push('-ss', start.toFixed(3), '-t', (end - start).toFixed(3));
      }
      args.push(
        '-i', filePath,
        '-af', 'silenceremove=stop_periods=-1:stop_duration=0.15:stop_threshold=-45dB,volumedetect',
        '-f', 'null', '-',
      );
      try {
        const res = await exec('ffmpeg', args, { timeout: 30 * 1000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024 });
        return parseMeanVolumeDb(res?.stderr || res?.stdout || '');
      } catch {
        return null;
      }
    };
    const trimSpeechSilence = async (inputPath) => {
      const trimmedPath = `${inputPath}.trimmed.wav`;
      try {
        await exec('ffmpeg', [
          '-hide_banner', '-y', '-i', inputPath,
          '-af', 'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse',
          '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
          trimmedPath,
        ], { timeout: 30 * 1000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024 });
        if (!existsSync(trimmedPath)) return inputPath;
        const trimmedLength = await probeDuration(trimmedPath);
        if (!Number.isFinite(trimmedLength) || trimmedLength <= 0.25) return inputPath;
        scheduleCleanup(trimmedPath);
        return trimmedPath;
      } catch {
        return inputPath;
      }
    };
    const replacements = [];
    const changedCount = edited.filter((sentence) => sentence.original !== sentence.revised).length;
    const baseVocalDb = changedCount ? await probeActiveVolumeDb(vocalPath) : null;
    let reusedCount = 0;
    let completedCount = 0;
    onProgress(changedCount ? `阿里云音色配音 · 0/${changedCount} 句` : '保留原声并准备混音', 8);
    for (const [sentenceIndex, sentence] of edited.entries()) {
      if (sentence.original === sentence.revised) continue;
      const speaker = plan.speakers.find((sp) => String(sp.speakerId) === sentence.speakerId);
      if (!speaker || speaker.durationSeconds < 3) throw fail('说话人样本不足 3 秒，请换一段清晰原声素材', 422);
      const slot = sentence.end - sentence.start;
      const speakerSentences = plan.sentences.filter((item) => item.speakerId === sentence.speakerId);
      const speechRate = estimateCopySpeechRate(sentence, speakerSentences);
      const timing = copySpeechTiming(voiceService.voiceModel, sentence.revised, slot, speechRate);
      const speech = buildCopySpeech(sentence.revised, slot, sentence.pauses);
      const onVoicePreparing = (_count, phase) => {
        const label = { background: '音色后台准备中，其他任务继续', queued: '音色已就绪，等待合成', resumed: '音色配音' }[phase] || '音色准备中';
        onProgress(`阿里云${label} · ${completedCount}/${changedCount} 句`, 8 + Math.round(completedCount / Math.max(1, changedCount) * 68));
      };
      // Scope reuse to one immutable plan, speaker, sentence window and exact synthesis inputs.
      const key = digest(['copy-speech-v1',planId,sentenceIndex,speaker.vocalId,voiceService.voiceModel,
        sentence.start,sentence.end,sentence.revised,timing.duration ? timing : speechRate,speech]);
      const cached = await reusableAudio(key);
      let audioPath, length;
      if (cached) {
        ({audioPath,length} = cached);
        reusedCount++;
      } else {
        const generated = await voiceService.synthesizeMp3({ vocalId: speaker.vocalId, ...timing, ...speech, onVoicePreparing }, req);
        const rawAudioPath = path.join(uploadTempDir, path.basename(new URL(generated.audioUrl, 'http://localhost').pathname));
        audioPath = await trimSpeechSilence(rawAudioPath);
        length = await probeDuration(audioPath);
        const rescueRate = computeRescueSpeechRate(timing.rate ?? 1, length, slot, { hadSsml: speech.enableSsml });
        if (rescueRate !== null) {
          const rescued = await voiceService.synthesizeMp3({ vocalId: speaker.vocalId, rate: rescueRate, text: sentence.revised, enableSsml: false, onVoicePreparing }, req);
          const rawRescuedPath = path.join(uploadTempDir, path.basename(new URL(rescued.audioUrl, 'http://localhost').pathname));
          const trimmedRescuedPath = await trimSpeechSilence(rawRescuedPath);
          const rescuedLength = await probeDuration(trimmedRescuedPath);
          if (Number.isFinite(rescuedLength) && rescuedLength > 0.2 && rescuedLength < length) {
            audioPath = trimmedRescuedPath;
            length = rescuedLength;
          }
        }
      }
      if (slot > 0 && Number.isFinite(length) && length / slot > 1.35) {
        plan.failedLengths.set(sentenceIndex, sentence.revised.length);
        savePlan(plan);
      }
      const { tempo, playedDuration } = resolveReplacementTempo(length, slot, sentence.original, sentenceIndex);
      if (!cached && checkpoints) {
        const info = await stat(audioPath);
        if (info.size) checkpoints.put('sentence', key, {
          name:path.basename(audioPath),size:info.size,mtime:info.mtimeMs,length,
        },plan.expiresAt);
      }
      const [slotVocalDb, ttsDb] = await Promise.all([
        probeActiveVolumeDb(vocalPath, { start: sentence.start, end: sentence.end }),
        probeActiveVolumeDb(audioPath),
      ]);
      const targetDb = slotVocalDb !== null && baseVocalDb !== null
        ? slotVocalDb * 0.65 + baseVocalDb * 0.35
        : (slotVocalDb ?? baseVocalDb);
      const gainDb = computeLoudnessGainDb(targetDb, ttsDb);
      replacements.push({ ...sentence, audioPath, tempo, playedDuration, gainDb });
      completedCount += 1;
      onProgress(`阿里云音色配音 · ${completedCount}/${changedCount} 句${reusedCount ? `（复用 ${reusedCount} 句）` : ''}`, 8 + Math.round(completedCount / changedCount * 68));
    }
    const outputId = randomBytes(12).toString('hex');
    const outputPath = path.join(uploadTempDir, `${outputId}_copy_transfer.mp3`);
    // Keep the source music on its original timeline. Only unchanged sentence windows
    // are copied from the original vocal track so gaps between replaced sentences never
    // leak chopped half-syllables; both original and cloned clips pass through a shared
    // vocal glue bus before mixing with BGM so tone and loudness match seamlessly.
    const inputs = ['-i', vocalPath];
    if (musicPath) inputs.push('-i', musicPath);
    for (const replacement of replacements) inputs.push('-i', replacement.audioPath);
    // Keep the music at unity gain and let its rate drive amix. Only the vocal bus
    // stays at 24 kHz before mixing. MPEG-1 rates allow a true 320 kbps export.
    const filters = [musicPath ? '[1:a]aformat=sample_rates=44100|48000[bed]' : `anullsrc=r=44100:cl=mono,atrim=duration=${plan.duration.toFixed(3)}[bed]`];
    const vocalParts = [];
    const keptWindows = computeKeptOriginalWindows(edited, plan.duration);
    const origToneFilter = 'aresample=24000,highpass=f=85,equalizer=f=3000:t=q:w=1.2:g=1.4,highshelf=f=6000:g=1.5';
    const newToneFilter = 'highpass=f=85,equalizer=f=3200:t=q:w=1.2:g=-1.5,highshelf=f=6200:g=-4.0,lowpass=f=8500,aecho=0.85:0.88:16:0.06';

    keptWindows.forEach((win, clipIndex) => {
      const span = win.end - win.start;
      if (span < 0.04) return;
      const label = `orig${clipIndex}`;
      const fadeDur = Math.min(0.025, span / 3);
      filters.push(
        `[0:a]atrim=start=${win.start.toFixed(3)}:end=${win.end.toFixed(3)},asetpts=PTS-STARTPTS,${origToneFilter},afade=t=in:st=0:d=${fadeDur.toFixed(3)},afade=t=out:st=${Math.max(0, span - fadeDur).toFixed(3)}:d=${fadeDur.toFixed(3)},adelay=${Math.round(win.start * 1000)}:all=1[${label}]`
      );
      vocalParts.push(`[${label}]`);
    });

    replacements.forEach((replacement, index) => {
      const label = `new${index}`;
      const span = replacement.end - replacement.start;
      const effectiveDur = Math.min(span, replacement.playedDuration || span);
      const fadeIn = Math.min(0.02, effectiveDur / 4);
      const fadeOut = Math.min(0.025, effectiveDur / 4);
      const fadeEnd = Math.max(0, effectiveDur - fadeOut);
      const tempoFilter = Math.abs(replacement.tempo - 1) < 0.005 ? '' : `,atempo=${replacement.tempo.toFixed(5)}`;
      const volumeFilter = Math.abs(replacement.gainDb || 0) < 0.3 ? '' : `,volume=${replacement.gainDb.toFixed(2)}dB`;
      filters.push(
        `[${index + (musicPath ? 2 : 1)}:a]aresample=24000${tempoFilter},${newToneFilter}${volumeFilter},atrim=duration=${span.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeEnd.toFixed(3)}:d=${fadeOut.toFixed(3)},adelay=${Math.round(replacement.start * 1000)}:all=1[${label}]`
      );
      vocalParts.push(`[${label}]`);
    });

    const outputVolume = normalizeOutputVolume(body?.outputVolume);
    const outputVolumeFilter = outputVolume === 100 ? '' : `,volume=${(outputVolume / 100).toFixed(2)}`;
    if (vocalParts.length > 0) {
      const vocalGlue = 'acompressor=threshold=-20dB:ratio=2.2:attack=12:release=120:makeup=1.2dB,alimiter=limit=0.92';
      if (vocalParts.length === 1) {
        filters.push(`${vocalParts[0]}${vocalGlue}[vocals]`);
      } else {
        filters.push(`${vocalParts.join('')}amix=inputs=${vocalParts.length}:duration=longest:normalize=0,${vocalGlue}[vocals]`);
      }
      filters.push(`[bed][vocals]amix=inputs=2:duration=longest:normalize=0,aformat=sample_rates=44100|48000,apad,atrim=duration=${plan.duration.toFixed(3)}${outputVolumeFilter},alimiter=limit=0.95:attack=5:release=50[out]`);
    } else {
      filters.push(`[bed]apad,atrim=duration=${plan.duration.toFixed(3)}${outputVolumeFilter},alimiter=limit=0.95:attack=5:release=50[out]`);
    }
    onProgress('按原时间轴混合人声与 BGM', 85);
    await exec('ffmpeg', [
      '-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]',
      '-c:a', 'libmp3lame', '-b:a', '320k', outputPath,
    ], { timeout: 3 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
    scheduleCleanup(outputPath);
    const fileName = `${plan.profile.target.name.replace(/[^\w\u4e00-\u9fa5-]/g, '_').slice(0, 36)}_${plan.sourceId.slice(0, 6)}.mp3`;
    const output = { outputPath, fileName, expiresAt: Date.now() + TTL_MS };
    outputs.set(outputId, output);
    checkpoints?.put('output',outputId,output,output.expiresAt);
    setTimeout(() => outputs.delete(outputId), TTL_MS).unref?.();
    // Preserve final submissions and their before/after pair, without learning unchecked model drafts.
    let copyReview;
    try {
      const evidence = exportEvidence(plan, body, edited.map(s => s.revised));
      copyReview = {
        confirmation: evidence.confirmation,
        editedSentences: evidence.labels.filter(label => label !== 'unchanged').length,
        totalSentences: evidence.labels.length,
      };
      onSubmittedCopy(evidence);
    } catch { /* Learning cannot affect audio delivery. */ }
    onProgress('MP3 导出完成', 100, { copyReview });
    return {
      outputId, reusedCount, changedCount,
      audioUrl: `/uploads/${path.basename(outputPath)}`,
      fileName,
      outputVolume,
      duration: plan.duration, size: (await stat(outputPath)).size,
    };
  }

  async function bundle(body) {
    const ids = body?.outputIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw fail('请选择已生成的 MP3');
    const items = ids.map((id) => outputs.get(String(id)) || checkpoints?.get('output',String(id)));
    if (items.some((item) => !item || item.expiresAt < Date.now() || !existsSync(item.outputPath))) {
      throw fail('部分音频已过期，请重新生成后下载', 410);
    }
    const bundleId = randomBytes(12).toString('hex');
    const folder = path.join(uploadTempDir, `${bundleId}_copy_package`);
    const archive = path.join(uploadTempDir, `${bundleId}_copy_package.tar.gz`);
    await mkdir(folder);
    try {
      const names = [];
      for (const [index, item] of items.entries()) {
        const name = `${String(index + 1).padStart(3, '0')}_${item.fileName}`;
        await link(item.outputPath, path.join(folder, name));
        names.push(name);
      }
      await exec('tar', ['-czf', archive, '-C', folder, ...names], { timeout: 3 * 60 * 1000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 });
      scheduleCleanup(archive);
      return { archiveUrl: `/uploads/${path.basename(archive)}`, fileName: '文案转移_MP3合集.tar.gz' };
    } finally { await rm(folder, { recursive: true, force: true }); }
  }

  return {
    analyze: async (...args) => {
      const id = String(args[0]?.sourceId || '');
      const release = retainMediaFiles(idPattern.test(id) ? [path.join(uploadTempDir, `${id}_vt_source`), path.join(uploadTempDir, `${id}_clip_source`)] : []);
      try { return await analyze(...args); } finally { release(); }
    },
    render: async (...args) => {
      const id = String(args[0]?.planId || '');
      if (rendering.has(id)) throw fail('本条文案正在生成，请等待完成',409);
      const plan = getPlan(id);
      rendering.add(id);
      const ids = plan ? [plan.vocalId, plan.musicId, ...plan.speakers.map(s => s.vocalId)].filter(Boolean) : [];
      const release = retainMediaFiles(ids.flatMap(id => [path.join(uploadTempDir, `${id}_vt_vocal.wav`), path.join(uploadTempDir, `${id}_vt_music.wav`)]));
      try { return await render(...args); } finally { rendering.delete(id); release(); }
    },
    bundle,
  };
}
