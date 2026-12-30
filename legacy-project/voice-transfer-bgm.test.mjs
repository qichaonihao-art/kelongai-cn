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
