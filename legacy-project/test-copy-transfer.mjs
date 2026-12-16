import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { computeKeptOriginalWindows, createCopyTransferService, resolveReplacementTempo } from './copy-transfer.mjs';
import { createCopyTransferTemplateStore } from './copy-transfer-templates.mjs';

const execFileAsync = promisify(execFile);

test('resolveReplacementTempo gently slows to 0.90x when synthesized audio is shorter than slot', () => {
  // 12-char sentence in a 3.4s slow original slot, TTS takes 2.3s (ratio 0.676)
  const result = resolveReplacementTempo(2.3, 3.4, '一个人的家应该挂哪两句话？');
  assert.equal(result.tempo, 0.9);
  assert.ok(Math.abs(result.playedDuration - 2.3 / 0.9) < 0.01);
});

test('resolveReplacementTempo gently aligns close durations and allows up to 1.35x speedup', () => {
  const slightSlow = resolveReplacementTempo(3.1, 3.4, '测试句一');
  assert.ok(slightSlow.tempo > 0.88 && slightSlow.tempo < 1.0);

  const moderateSpeedup = resolveReplacementTempo(4.0, 3.2, '测试句二');
  assert.equal(moderateSpeedup.tempo, 1.25);
  assert.ok(Math.abs(moderateSpeedup.playedDuration - 3.2) < 0.01);
});

test('resolveReplacementTempo rejects excessively long or empty audio with clear seconds', () => {
  assert.throws(
    () => resolveReplacementTempo(5.0, 3.0, '原句很短'),
    /5\.0秒.*3\.0秒.*精简/
  );
  assert.throws(
    () => resolveReplacementTempo(0.1, 3.0, '原句'),
    /异常为空/
  );
});

test('createCopyTransferTemplateStore persists templates with 1 or 2 painting images and cleans up on delete', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ct-tpl-'));
  try {
    const store = createCopyTransferTemplateStore({ runtimeStateDir: dir });
    const fakeJpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')}`;

    const saved = await store.save({
      profile: {
        source: { name: '曾国藩挂画', usage: '挂墙', material: '', structure: '', scenes: '' },
        target: { name: '曾国藩摆台', usage: '摆桌面', material: '', structure: '', scenes: '' },
        instructions: '',
      },
      paintingChanged: true,
      painting: { source: fakeJpeg, target: fakeJpeg },
      sourceImageName: 'orig.jpg',
      targetImageName: 'new.jpg',
    });

    assert.equal(saved.ok, true);
    assert.equal(saved.template.hasImages, true);
    assert.ok(saved.template.sourceImageUrl.includes('/image/source'));
    assert.ok(saved.template.targetImageUrl.includes('/image/target'));

    const listed = await store.list();
    assert.equal(listed.templates.length, 1);

    const srcImg = await store.getImage(saved.template.id, 'source');
    const tgtImg = await store.getImage(saved.template.id, 'target');
    assert.equal(srcImg.mimeType, 'image/jpeg');
    assert.equal(tgtImg.mimeType, 'image/jpeg');
    assert.equal(existsSync(srcImg.filePath), true);
    assert.equal(existsSync(tgtImg.filePath), true);

    const removed = await store.remove(saved.template.id);
    assert.equal(removed.templates.length, 0);
    assert.equal(existsSync(srcImg.filePath), false);
    assert.equal(existsSync(tgtImg.filePath), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('computeKeptOriginalWindows skips gaps between adjacent replaced sentences to prevent half-syllable leaks', () => {
  const edited = [
    { original: '第一句挂画', revised: '第一句摆台', start: 0.2, end: 3.1 },
    { original: '第二句保留', revised: '第二句保留', start: 3.2, end: 6.0 },
    { original: '第三句也保留', revised: '第三句也保留', start: 6.2, end: 8.8 },
    { original: '第四句挂画', revised: '第四句摆台', start: 9.0, end: 10.75 },
    // 0.35s gap between two replaced sentences (10.75 -> 11.10): MUST NOT be copied from original vocal!
    { original: '第五句锦鲤挂画', revised: '第五句锦鲤摆台', start: 11.1, end: 15.0 },
  ];
  const windows = computeKeptOriginalWindows(edited, 15.5);
  assert.equal(windows.length, 1);
  assert.ok(windows[0].start >= 3.14 && windows[0].start <= 3.2);
  assert.ok(windows[0].end >= 8.8 && windows[0].end <= 8.96);
});

test('render preserves stereo music and high frequencies with real vocals at 320 kbps', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ct-ffmpeg-'));
  try {
    const vocalId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    const musicId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const vocalPath = path.join(dir, `${vocalId}_vt_vocal.wav`);
    const musicPath = path.join(dir, `${musicId}_vt_music.wav`);
    const ttsPath = path.join(dir, 'tts_rep.mp3');

    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8', '-ac', '1', '-ar', '24000', vocalPath]);
    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2.4', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', ttsPath]);

    const service = createCopyTransferService({
      uploadTempDir: dir,
      exec: execFileAsync,
      scheduleCleanup: () => {},
      probeDuration: async (p) => {
        const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', p]);
        return Number(stdout.trim());
      },
      editText: async () => ([
        { index: 0, patches: [{ from: '挂画', to: '摆台' }] },
        { index: 2, patches: [{ from: '挂在墙上', to: '摆在桌上' }] },
      ]),
      voiceService: {
        async separateForCopy() {
          return {
            vocalId,
            musicId,
            endSeconds: 8,
            speakers: [{ speakerId: '0', label: '音色 1', durationSeconds: 8, vocalId, vocalUrl: `/uploads/${vocalId}_vt_vocal.wav` }],
            sentences: [
              { text: '这款挂画很好看', speaker_id: 0, begin_time: 200, end_time: 2800 },
              { text: '今年非常适合入手', speaker_id: 0, begin_time: 3000, end_time: 5200 },
              { text: '直接挂在墙上就行', speaker_id: 0, begin_time: 5500, end_time: 7800 },
            ],
          };
        },
        async synthesizeMp3() {
          return { audioUrl: `/uploads/${path.basename(ttsPath)}` };
        },
      },
    });

    for (const rate of [24000, 44100, 48000]) {
      const tone = rate === 24000 ? 220 : 14000;
      await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i',
        `sine=frequency=${tone}:sample_rate=${rate}:duration=8`, '-ac', '2', musicPath]);
      const analyzed = await service.analyze({
        sourceId: 'cccccccccccccccccccccccc',
        profile: {
          source: { name: '挂画', usage: '挂墙' },
          target: { name: '摆台', usage: '摆桌' },
        },
      });
      const rendered = await service.render({
        planId: analyzed.planId,
        revisions: analyzed.sentences.map((s) => s.revised),
      }, {});
      assert.ok(rendered.audioUrl.endsWith('.mp3'));
      assert.ok(rendered.size > 1000);
      const output = path.join(dir, path.basename(rendered.audioUrl));
      const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries',
        'stream=sample_rate,channels,bit_rate,duration', '-of', 'json', output]);
      const [stream] = JSON.parse(stdout).streams;
      assert.equal(Number(stream.sample_rate), Math.max(rate, 44100));
      assert.equal(Number(stream.bit_rate), 320000);
      assert.equal(stream.channels, 2);
      assert.ok(Math.abs(Number(stream.duration) - 8) < 0.06);
      // Measure the music tone during speech, including frequencies above the old 12 kHz cutoff.
      const { stdout: pcm } = await execFileAsync('ffmpeg', ['-v', 'error', '-i', output,
        '-ss', '1', '-t', '1', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-'], { encoding: 'buffer' });
      let re = 0, im = 0;
      const count = pcm.length / 4;
      for (let i = 0; i < count; i++) {
        const phase = 2 * Math.PI * tone * i / Number(stream.sample_rate);
        const sample = pcm.readFloatLE(4 * i);
        re += sample * Math.cos(phase);
        im += sample * Math.sin(phase);
      }
      const amplitude = 2 * Math.hypot(re, im) / count;
      assert.ok(amplitude > 0.08 && amplitude < 0.11, `BGM amplitude: ${amplitude}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
