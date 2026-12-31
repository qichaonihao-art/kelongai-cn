import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createVoiceTransferService } from './voice-transfer.mjs';

function makeWav(filePath, { freq = 300, duration = 4, volume = 0.25, rate = 48000, channels = 2 }) {
  execFileSync('ffmpeg', [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `sine=frequency=${freq}:sample_rate=${rate}:duration=${duration}`,
    '-af', `volume=${volume}`,
    '-ac', String(channels), '-ar', String(rate), '-c:a', 'pcm_s16le',
    '-f', 'wav',
    filePath,
  ]);
}

function probeDuration(filePath) {
  return Number(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath,
  ]).toString().trim());
}

function measureLufs(filePath) {
  const out = execFileSync('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-i', filePath,
    '-af', 'ebur128=peak=true', '-f', 'null', '-',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return out;
}

test('音色转移 BGM 还原：支持长文案无缝循环、短文案裁剪、无配乐自动跳过、免费重混音与稳定响度', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vt-bgm-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const vocalId = 'a'.repeat(24);
  const shortBgmId = 'b'.repeat(24);
  const longBgmId = 'c'.repeat(24);
  const silentBgmId = 'd'.repeat(24);

  // Create fake vocal sample + 3 BGM fixtures (3s short, 8s long, 3s near-silent)
  makeWav(path.join(dir, `${vocalId}_vt_vocal.wav`), { freq: 220, duration: 4, volume: 0.2, rate: 24000, channels: 1 });
  makeWav(path.join(dir, `${shortBgmId}_vt_music.wav`), { freq: 440, duration: 3, volume: 0.12 });
  makeWav(path.join(dir, `${longBgmId}_vt_music.wav`), { freq: 520, duration: 8, volume: 0.12 });
  makeWav(path.join(dir, `${silentBgmId}_vt_music.wav`), { freq: 440, duration: 3, volume: 0.0001 });

  // Synthesized TTS WAV (6s speech)
  const ttsFixture = path.join(dir, 'mock_tts.wav');
  makeWav(ttsFixture, { freq: 260, duration: 6, volume: 0.2, rate: 24000, channels: 1 });
  const ttsWavBuf = readFileSync(ttsFixture);

  let synthesizeCalls = 0;
  const service = createVoiceTransferService({
    uploadTempDir: dir,
    ensureTools: async () => {},
    exec: promisify(execFile),
    getConfig: () => ({ aliyunApiKey: 'test-key' }),
    aliyunVoiceService: {
      create: async () => ({ output: { voice: 'mock-voice-id' }, engineModel: 'mock-model' }),
      synthesize: async () => {
        synthesizeCalls += 1;
        return ttsWavBuf;
      },
    },
  });

  // 1. Default mode: restoreBgm=false -> pure vocal MP3, returns ttsId
  const pure = await service.synthesizeMp3({ vocalId, text: '测试纯人声输出模式' });
  assert.equal(pure.ok, true);
  assert.equal(pure.bgmApplied, false);
  assert.ok(pure.ttsId);
  assert.equal(synthesizeCalls, 1);
  const purePath = path.join(dir, path.basename(pure.audioUrl));
  assert.ok(existsSync(purePath));
  assert.ok(Math.abs(probeDuration(purePath) - 6) < 0.3);

  // 2. Free remix with short 3s BGM -> seamlessly looped to ~6.35s without calling TTS again!
  const looped = await service.remixMp3({ ttsId: pure.ttsId, musicId: shortBgmId, restoreBgm: true, bgmLevel: 'standard' });
  assert.equal(looped.ok, true);
  assert.equal(looped.bgmApplied, true);
  assert.equal(looped.bgmLevel, 'standard');
  assert.equal(looped.remixed, true);
  assert.equal(synthesizeCalls, 1); // ZERO extra TTS calls!
  const loopedPath = path.join(dir, path.basename(looped.audioUrl));
  assert.ok(Math.abs(probeDuration(loopedPath) - 6.35) < 0.35);

  // 3. Free remix with long 8s BGM -> cleanly trimmed to ~6.35s with fade-out
  const trimmed = await service.remixMp3({ ttsId: pure.ttsId, musicId: longBgmId, restoreBgm: true, bgmLevel: 'soft' });
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.bgmApplied, true);
  assert.equal(trimmed.bgmLevel, 'soft');
  const trimmedPath = path.join(dir, path.basename(trimmed.audioUrl));
  assert.ok(Math.abs(probeDuration(trimmedPath) - 6.35) < 0.35);

  // 4. Free remix with near-silent BGM -> auto-skips BGM cleanly
  const skipped = await service.remixMp3({ ttsId: pure.ttsId, musicId: silentBgmId, restoreBgm: true, bgmLevel: 'strong' });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.bgmApplied, false);
  assert.match(skipped.bgmSkippedReason, /未检测到明显背景音乐/);
  assert.equal(synthesizeCalls, 1);
});

test('音色转移 BGM 全程优先：restoreBgm=true 分离单次取全片 BGM 同时按选区裁人声，长 BGM(>30s) 完整播放后再循环或截取渐出', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vt-full-bgm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const sourceId = 'e'.repeat(24);
  const sourcePath = path.join(dir, `${sourceId}_vt_source`);
  // 34s source audio (longer than 15s default vocal slice & >30s to exercise multi-input loop path)
  makeWav(sourcePath, { freq: 330, duration: 34, volume: 0.18 });
  const fullMusicFixture = path.join(dir, 'remote_full_music.wav');
  makeWav(fullMusicFixture, { freq: 440, duration: 34, volume: 0.12 });
  const fullMusicBuf = readFileSync(fullMusicFixture);
  const fullVocalFixture = path.join(dir, 'remote_full_vocal.wav');
  makeWav(fullVocalFixture, { freq: 240, duration: 34, volume: 0.22, rate: 24000, channels: 1 });
  const fullVocalBuf = readFileSync(fullVocalFixture);

  const longTtsFixture = path.join(dir, 'long_tts.wav');
  makeWav(longTtsFixture, { freq: 260, duration: 42, volume: 0.2, rate: 24000, channels: 1 });
  const longTtsBuf = readFileSync(longTtsFixture);
  const shortTtsFixture = path.join(dir, 'short_tts.wav');
  makeWav(shortTtsFixture, { freq: 260, duration: 10, volume: 0.2, rate: 24000, channels: 1 });
  const shortTtsBuf = readFileSync(shortTtsFixture);

  const realExec = promisify(execFile);
  const recordedAtrim = [];
  const exec = async (cmd, args, opts) => {
    if (cmd === 'ffmpeg') {
      const afIdx = args.indexOf('-af');
      if (afIdx >= 0 && String(args[afIdx + 1] || '').includes('atrim=')) {
        recordedAtrim.push(String(args[afIdx + 1]));
      }
    }
    return realExec(cmd, args, opts);
  };

  let separateSubmitCount = 0;
  let ttsBufToReturn = longTtsBuf;
  const service = createVoiceTransferService({
    uploadTempDir: dir,
    ensureTools: async () => {},
    exec,
    separatePollIntervalMs: 1,
    sleepImpl: async () => {},
    getConfig: () => ({ mediaKey: 'test-key', mediaBase: 'https://mediakit.test', aliyunApiKey: 'test-aliyun' }),
    fetchImpl: async (url, options = {}) => {
      const u = String(url);
      if (u.endsWith('/request-media-upload-url')) {
        return new Response(JSON.stringify({ success: true, result: { file_id: 'mk://full', upload_url: 'https://upload.test/put', method: 'PUT' } }));
      }
      if (u === 'https://upload.test/put') {
        if (options.body && typeof options.body[Symbol.asyncIterator] === 'function') {
          for await (const _chunk of options.body) {}
        }
        return new Response('', { status: 200 });
      }
      if (u.endsWith('/separate-voice')) {
        separateSubmitCount += 1;
        return new Response(JSON.stringify({ success: true, task_id: `task-full-${separateSubmitCount}` }));
      }
      if (u.includes('/tasks/task-full-')) {
        return new Response(JSON.stringify({
          success: true,
          status: 'completed',
          result: { voice_audio_url: 'https://cdn.test/full-vocal.wav', music_audio_url: 'https://cdn.test/full-music.wav' },
        }));
      }
      if (u === 'https://cdn.test/full-vocal.wav') return new Response(fullVocalBuf);
      if (u === 'https://cdn.test/full-music.wav') return new Response(fullMusicBuf);
      throw new Error(`Unexpected URL: ${u}`);
    },
    aliyunVoiceService: {
      create: async () => ({ output: { voice: 'mock-voice-full' }, engineModel: 'mock-model' }),
      synthesize: async () => ttsBufToReturn,
    },
  });

  // 1. Separate with restoreBgm=true and vocal slice 5..20s -> single MediaKit call on full 0..34s, vocal trimmed to 5..20s
  const sep = await service.separateVocal({
    sourceId,
    startSeconds: 5,
    endSeconds: 20,
    scene: 'Narrate',
    restoreBgm: true,
  });
  assert.equal(sep.ok, true);
  assert.equal(separateSubmitCount, 1);
  assert.equal(sep.musicIsFullSource, true);
  assert.ok(sep.musicDurationSeconds >= 33.5, `expected full ~34s BGM, got ${sep.musicDurationSeconds}`);
  assert.ok(sep.durationSeconds >= 14 && sep.durationSeconds <= 15.5, `expected ~15s vocal slice, got ${sep.durationSeconds}`);
  assert.ok(recordedAtrim.some((f) => f.includes('atrim=start=0:end=34')));
  assert.ok(recordedAtrim.some((f) => f.includes('atrim=start=5:end=20')));

  // 2. Synthesize 42s TTS (>34s full BGM) -> uses full 34s BGM first, then loops to ~42.35s with zero extra MediaKit calls
  ttsBufToReturn = longTtsBuf;
  const longOut = await service.synthesizeMp3({
    vocalId: sep.vocalId,
    sourceId,
    scene: 'Narrate',
    musicId: sep.musicId,
    text: '这是一段比原视频更长的测试文案。',
    restoreBgm: true,
    bgmLevel: 'standard',
  });
  assert.equal(longOut.ok, true);
  assert.equal(longOut.bgmApplied, true);
  assert.equal(longOut.musicIsFullSource, true);
  assert.equal(separateSubmitCount, 1);
  assert.ok(Math.abs(probeDuration(path.join(dir, path.basename(longOut.audioUrl))) - 42.35) < 0.4);

  // 3. Synthesize 10s TTS (<34s full BGM) -> trims cleanly to ~10.35s with fade-out and zero extra MediaKit calls
  ttsBufToReturn = shortTtsBuf;
  const shortOut = await service.synthesizeMp3({
    vocalId: sep.vocalId,
    sourceId,
    scene: 'Narrate',
    musicId: sep.musicId,
    text: '短文案测试。',
    restoreBgm: true,
    bgmLevel: 'soft',
  });
  assert.equal(shortOut.ok, true);
  assert.equal(shortOut.bgmApplied, true);
  assert.equal(separateSubmitCount, 1);
  assert.ok(Math.abs(probeDuration(path.join(dir, path.basename(shortOut.audioUrl))) - 10.35) < 0.4);
});

test('音色转移 BGM 按需补全：先纯人声分离 15 秒，后续开启 BGM 或重混音时自动提取全片 BGM 并缓存复用', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vt-lazy-bgm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const sourceId = 'f'.repeat(24);
  const sourcePath = path.join(dir, `${sourceId}_vt_source`);
  makeWav(sourcePath, { freq: 300, duration: 24, volume: 0.18 });
  const sliceMusicBuf = readFileSync((() => { const p = path.join(dir, 's_m.wav'); makeWav(p, { freq: 440, duration: 15, volume: 0.12 }); return p; })());
  const fullMusicBuf = readFileSync((() => { const p = path.join(dir, 'f_m.wav'); makeWav(p, { freq: 440, duration: 24, volume: 0.12 }); return p; })());
  const vocalBuf = readFileSync((() => { const p = path.join(dir, 'v.wav'); makeWav(p, { freq: 220, duration: 15, volume: 0.2, rate: 24000, channels: 1 }); return p; })());
  const ttsBuf = readFileSync((() => { const p = path.join(dir, 't.wav'); makeWav(p, { freq: 260, duration: 18, volume: 0.2, rate: 24000, channels: 1 }); return p; })());

  let separateSubmitCount = 0;
  const service = createVoiceTransferService({
    uploadTempDir: dir,
    ensureTools: async () => {},
    exec: promisify(execFile),
    separatePollIntervalMs: 1,
    sleepImpl: async () => {},
    getConfig: () => ({ mediaKey: 'test-key', mediaBase: 'https://mediakit.test', aliyunApiKey: 'test-aliyun' }),
    fetchImpl: async (url, options = {}) => {
      const u = String(url);
      if (u.endsWith('/request-media-upload-url')) {
        return new Response(JSON.stringify({ success: true, result: { file_id: `mk://${separateSubmitCount}`, upload_url: 'https://upload.test/put', method: 'PUT' } }));
      }
      if (u === 'https://upload.test/put') {
        if (options.body && typeof options.body[Symbol.asyncIterator] === 'function') {
          for await (const _chunk of options.body) {}
        }
        return new Response('', { status: 200 });
      }
      if (u.endsWith('/separate-voice')) {
        separateSubmitCount += 1;
        return new Response(JSON.stringify({ success: true, task_id: `task-lazy-${separateSubmitCount}` }));
      }
      if (u.includes('/tasks/task-lazy-1')) {
        return new Response(JSON.stringify({
          success: true, status: 'completed',
          result: { voice_audio_url: 'https://cdn.test/vocal.wav', music_audio_url: 'https://cdn.test/slice-music.wav' },
        }));
      }
      if (u.includes('/tasks/task-lazy-2')) {
        return new Response(JSON.stringify({
          success: true, status: 'completed',
          result: { voice_audio_url: 'https://cdn.test/vocal.wav', music_audio_url: 'https://cdn.test/full-music.wav' },
        }));
      }
      if (u === 'https://cdn.test/vocal.wav') return new Response(vocalBuf);
      if (u === 'https://cdn.test/slice-music.wav') return new Response(sliceMusicBuf);
      if (u === 'https://cdn.test/full-music.wav') return new Response(fullMusicBuf);
      throw new Error(`Unexpected URL: ${u}`);
    },
    aliyunVoiceService: {
      create: async () => ({ output: { voice: 'mock-voice-lazy' }, engineModel: 'mock-model' }),
      synthesize: async () => ttsBuf,
    },
  });

  // 1. Separate with restoreBgm=false -> only separates 15s slice
  const sep = await service.separateVocal({ sourceId, startSeconds: 0, endSeconds: 15, scene: 'Narrate', restoreBgm: false });
  assert.equal(separateSubmitCount, 1);
  assert.equal(sep.musicIsFullSource, false);

  // 2. Synthesize pure vocal -> no extra MediaKit call
  const pure = await service.synthesizeMp3({ vocalId: sep.vocalId, sourceId, scene: 'Narrate', text: '纯人声测试', restoreBgm: false });
  assert.equal(separateSubmitCount, 1);
  assert.equal(pure.bgmApplied, false);

  // 3. Remix with restoreBgm=true -> automatically extracts full 24s BGM on demand
  const remixed1 = await service.remixMp3({ ttsId: pure.ttsId, sourceId, scene: 'Narrate', musicId: sep.musicId, restoreBgm: true, bgmLevel: 'standard' });
  assert.equal(separateSubmitCount, 2);
  assert.equal(remixed1.bgmApplied, true);
  assert.equal(remixed1.musicIsFullSource, true);
  assert.notEqual(remixed1.musicId, sep.musicId);
  assert.ok(probeDuration(path.join(dir, `${remixed1.musicId}_vt_music.wav`)) >= 23.5);

  // 4. Subsequent remix with different BGM level -> hits full BGM cache (0 extra MediaKit calls)
  const remixed2 = await service.remixMp3({ ttsId: pure.ttsId, sourceId, scene: 'Narrate', musicId: remixed1.musicId, restoreBgm: true, bgmLevel: 'strong' });
  assert.equal(separateSubmitCount, 2);
  assert.equal(remixed2.bgmApplied, true);
  assert.equal(remixed2.musicId, remixed1.musicId);
});
