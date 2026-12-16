import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyCopyEdits, buildCopySpeech, computeLoudnessGainDb, computeRescueSpeechRate, createCopyTransferService, estimateCopySpeechRate, normalizeCopySentences, normalizeOutputVolume, normalizePaintingImages, parseMeanVolumeDb, resolveReplacementTempo } from './copy-transfer.mjs';

test('optional painting comparison validates the target and actual image bytes', () => {
  const jpg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
  assert.equal(normalizePaintingImages(null), null);
  assert.deepEqual(normalizePaintingImages({ target: jpg }), { source: null, target: jpg });
  assert.throws(() => normalizePaintingImages({ source: jpg }), /目标画心/);
  assert.throws(() => normalizePaintingImages({ target: 'data:image/jpeg;base64,ZmFrZQ==' }), /内容与格式不符/);
});

test('local patches preserve every unrelated character and reject ambiguous edits', () => {
  const sentences = [{ text: '曾国藩挂在床头墙上，寓意很好。', speakerId: '0', start: 0, end: 3 }];
  const revised = applyCopyEdits(sentences, [{ index: 0, patches: [{ from: '挂在床头墙上', to: '摆在床头柜上' }] }]);
  assert.equal(revised[0].revised, '曾国藩摆在床头柜上，寓意很好。');
  assert.throws(() => applyCopyEdits(sentences, [{ index: 0, patches: [{ from: '不存在', to: '别的' }] }]), /无法准确定位/);
  assert.throws(() => applyCopyEdits(sentences, [{ index: 0, patches: [] }, { index: 0, patches: [] }]), /重复/);
});

test('changed copy carries validated pauses into a time-bounded SSML payload without altering the copy', () => {
  const original = '这个挂画放在客厅很好看又很实用';
  const [sentence] = applyCopyEdits([{ text: original }], [{
    index: 0, patches: [{ from: '挂画', to: '摆台' }],
    pauses: [{ after: '放在客厅', ms: 220 }, { after: '放在客厅', ms: 9000 }, { after: '不存在', ms: 150 }],
  }]);
  assert.equal(sentence.revised, '这个摆台放在客厅很好看又很实用');
  assert.deepEqual(sentence.pauses, [{ after: '放在客厅', ms: 220 }]);
  assert.deepEqual(buildCopySpeech(sentence.revised, 4, sentence.pauses), {
    text: '<speak>这个摆台放在客厅<break time="220ms"/>很好看又很实用</speak>', enableSsml: true,
  });
  assert.deepEqual(buildCopySpeech('这个摆台，漂亮 & 实用。', 3), {
    text: '<speak>这个摆台，<break time="180ms"/>漂亮 &amp; 实用。</speak>', enableSsml: true,
  });
  assert.deepEqual(buildCopySpeech(sentence.revised, 1, sentence.pauses), { text: sentence.revised, enableSsml: false });
  // Dense sentence (> 4.3 chars/sec) skips pause injection so atempo does not rush words
  assert.deepEqual(buildCopySpeech('这款摆台，放在书桌客厅卧室都特别耐看百搭实用。', 3), {
    text: '这款摆台，放在书桌客厅卧室都特别耐看百搭实用。', enableSsml: false,
  });
});

test('speech rate estimation and replacement tempo keep cloned speech calm and natural', () => {
  const calmSentence = { original: '这幅画放在客厅，很耐看。', revised: '这款摆台放书桌，很耐看。', start: 0, end: 3.2 };
  const calmRate = estimateCopySpeechRate(calmSentence, [calmSentence]);
  assert.ok(calmRate >= 0.82 && calmRate <= 0.88, `expected calm rate 0.82~0.88, got ${calmRate}`);

  const briskSentence = { original: '一二三四五六七八九十十一十二', revised: '一二三四五六七八九十十一十二', start: 0, end: 3 };
  const briskRate = estimateCopySpeechRate(briskSentence, [briskSentence]);
  assert.ok(briskRate >= 0.98 && briskRate <= 1.02, `expected brisk rate 0.98~1.02, got ${briskRate}`);

  // Noticeably shorter TTS output gently slows to 0.90x instead of snapping back to 1.0x
  const gentle = resolveReplacementTempo(2.0, 3.0, '原句');
  assert.equal(gentle.tempo, 0.9);
  assert.ok(Math.abs(gentle.playedDuration - (2.0 / 0.9)) < 0.001);

  assert.equal(parseMeanVolumeDb('[Parsed_volumedetect_1] mean_volume: -20.4 dB'), -20.4);
  assert.equal(parseMeanVolumeDb('[Parsed_volumedetect_1] mean_volume: -91.0 dB'), null);
  assert.equal(computeLoudnessGainDb(-20.0, -14.0), -6);
  assert.equal(computeLoudnessGainDb(-18.0, -18.1), 0);
  assert.equal(computeLoudnessGainDb(-30.0, -5.0), -18);
  assert.equal(computeLoudnessGainDb(null, -14.0), 0);

  // Auto-rescue only triggers when trimmed audio exceeds 1.30x of slot
  assert.equal(computeRescueSpeechRate(0.88, 3.2, 2.9, { hadSsml: true }), null);
  const rescuedRate = computeRescueSpeechRate(0.88, 4.4, 2.9, { hadSsml: true });
  assert.ok(rescuedRate !== null && rescuedRate > 1.0 && rescuedRate <= 1.15, `unexpected rescue rate: ${rescuedRate}`);
});

test('ASR timestamps reject overlaps rather than losing speaker placement', () => {
  assert.deepEqual(normalizeCopySentences([{ text: '你好', speaker_id: 2, begin_time: 1000, end_time: 2000 }], 3)[0], {
    text: '你好', speakerId: '2', start: 1, end: 2,
  });
  assert.throws(() => normalizeCopySentences([
    { text: '一', begin_time: 0, end_time: 1500 },
    { text: '二', begin_time: 1000, end_time: 2000 },
  ], 3), /同时说话/);
});

test('render retains original vocal outside changed window and music at its source timing', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'copy-transfer-'));
  const sourceId = 'a'.repeat(24);
  const vocalId = 'b'.repeat(24);
  const synthId = 'c'.repeat(24);
  const stages = [];
  try {
    await Promise.all([
      writeFile(path.join(dir, `${vocalId}_vt_vocal.wav`), 'vocal'),
      writeFile(path.join(dir, `${vocalId}_vt_music.wav`), 'music'),
      writeFile(path.join(dir, `${synthId}_vt_output.mp3`), 'tts'),
    ]);
    let ffmpegArgs;
    const service = createCopyTransferService({
      uploadTempDir: dir,
      voiceService: {
        async separateForCopy() {
          return {
            vocalId, musicId: vocalId, endSeconds: 10,
            sentences: [
              { text: '原文不改。', speaker_id: 1, begin_time: 1000, end_time: 2500 },
              { text: '挂在墙上，好看实用。', speaker_id: 1, begin_time: 4000, end_time: 6000 },
            ],
            speakers: [{ speakerId: 1, vocalId, durationSeconds: 8 }],
          };
        },
        async synthesizeMp3({ text, enableSsml }) {
          assert.equal(text, '<speak>摆在桌上，<break time="180ms"/>好看实用。</speak>');
          assert.equal(enableSsml, true);
          return { audioUrl: `/uploads/${synthId}_vt_output.mp3` };
        },
      },
      editText: async ({ profile, painting }) => {
        assert.deepEqual(profile.source, { name: '挂画', usage: '挂在墙上', material: '无纺布', structure: '无框', scenes: '卧室墙面' });
        assert.deepEqual(profile.target, { name: '摆台', usage: '摆在桌上', material: '木板', structure: '铝合金框', scenes: '书桌' });
        if (painting) assert.ok(painting.target.startsWith('data:image/jpeg;base64,'));
        return [{ index: 1, patches: [{ from: '挂在墙上', to: '摆在桌上' }] }];
      },
      probeDuration: async () => 2,
      exec: async (_cmd, args) => {
        if (_cmd === 'tar') { assert.match(args[1], /_copy_package\.tar\.gz$/); return; }
        if (args.includes('null')) {
          const inputPath = args[args.indexOf('-i') + 1] || '';
          const db = inputPath.includes('_vt_output.mp3') ? -14.0 : -20.0;
          return { stdout: '', stderr: `[Parsed_volumedetect_1] mean_volume: ${db.toFixed(1)} dB\n` };
        }
        const outFile = args[args.length - 1];
        if (String(outFile).endsWith('.trimmed.wav')) {
          await writeFile(outFile, 'trimmed');
          return;
        }
        ffmpegArgs = args;
        await writeFile(outFile, 'result');
      },
      scheduleCleanup: () => {},
    });
    const plan = await service.analyze({ sourceId, profile: {
      source: { name: '挂画', usage: '挂在墙上', material: '无纺布', structure: '无框', scenes: '卧室墙面' },
      target: { name: '摆台', usage: '摆在桌上', material: '木板', structure: '铝合金框', scenes: '书桌' },
    } }, (stage, percent) => stages.push({ stage, percent }));
    assert.ok(stages.some(({ stage }) => stage.includes('豆包')));
    assert.equal(stages.at(-1).percent, 100);
    const imagePlan = await service.analyze({ sourceId, profile: plan.profile, painting: {
      target: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`,
    } });
    assert.equal(imagePlan.needsReview, true);
    await assert.rejects(() => service.analyze({ sourceId, profile: {
      source: { name: '挂画', usage: '挂墙', material: '无纺布' },
      target: { name: '摆台', usage: '摆放' },
    } }), /目标产品的对应信息/);
    assert.equal(plan.sentences[0].revised, '原文不改。');
    assert.equal(plan.sentences[1].revised, '摆在桌上，好看实用。');
    const output = await service.render({ planId: plan.planId, revisions: plan.sentences.map((s) => s.revised) }, {}, (stage, percent) => stages.push({ stage, percent }));
    assert.ok(stages.some(({ stage }) => stage.includes('阿里云')));
    assert.ok(stages.some(({ stage }) => stage.includes('BGM')));
    assert.equal(output.duration, 10);
    const filter = ffmpegArgs[ffmpegArgs.indexOf('-filter_complex') + 1];
    assert.match(filter, /\[1:a\]aformat=sample_rates=44100\|48000\[bed\]/);
    // Only the unchanged sentence and its small lead/tail margins should survive.
    assert.match(filter, /\[0:a\]atrim=start=0\.940:end=2\.580.*adelay=940:all=1\[orig0\]/);
    assert.equal(filter.match(/\[0:a\]atrim/g)?.length, 1);
    assert.match(filter, /aresample=24000[^;]*volume=-6\.00dB,atrim=duration=2\.000.*adelay=4000:all=1\[new0\]/);
    assert.match(filter, /\[bed\]\[vocals\]amix=[^;]*atrim=duration=10\.000/);
    const archive = await service.bundle({ outputIds: [output.outputId] });
    assert.match(archive.archiveUrl, /_copy_package\.tar\.gz$/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('render auto-rescues oversized TTS once without SSML breaks and with calibrated rate', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'copy-transfer-rescue-'));
  const sourceId = 'd'.repeat(24);
  const vocalId = 'e'.repeat(24);
  const synth1 = 'f'.repeat(24);
  const synth2 = '1'.repeat(24);
  const ttsCalls = [];
  try {
    await Promise.all([
      writeFile(path.join(dir, `${vocalId}_vt_vocal.wav`), 'vocal'),
      writeFile(path.join(dir, `${vocalId}_vt_music.wav`), 'music'),
      writeFile(path.join(dir, `${synth1}_vt_output.mp3`), 'tts-slow'),
      writeFile(path.join(dir, `${synth2}_vt_output.mp3`), 'tts-rescued'),
    ]);
    const service = createCopyTransferService({
      uploadTempDir: dir,
      voiceService: {
        async separateForCopy() {
          return {
            vocalId, musicId: vocalId, endSeconds: 5,
            sentences: [{ text: '有颜值，有寓意，还自带支架。', speaker_id: 1, begin_time: 1000, end_time: 3900 }],
            speakers: [{ speakerId: 1, vocalId, durationSeconds: 5 }],
          };
        },
        async synthesizeMp3(params) {
          ttsCalls.push(params);
          return { audioUrl: `/uploads/${ttsCalls.length === 1 ? synth1 : synth2}_vt_output.mp3` };
        },
      },
      editText: async () => [{ index: 0, patches: [{ from: '还自带支架', to: '还带金边' }] }],
      probeDuration: async (filePath) => (filePath.includes(synth1) ? 4.4 : 3.0),
      exec: async (_cmd, args) => {
        if (args.includes('null')) return { stdout: '', stderr: '[Parsed_volumedetect_1] mean_volume: -18.0 dB\n' };
        await writeFile(args[args.length - 1], 'audio');
      },
      scheduleCleanup: () => {},
    });
    const plan = await service.analyze({ sourceId, profile: {
      source: { name: '摆件', usage: '摆在桌上' },
      target: { name: '金边摆件', usage: '摆在桌上' },
    } });
    const output = await service.render({ planId: plan.planId, revisions: plan.sentences.map((s) => s.revised), outputVolume: 160 }, {});
    assert.equal(ttsCalls.length, 2);
    assert.equal(ttsCalls[0].enableSsml, true);
    assert.equal(ttsCalls[1].enableSsml, false);
    assert.ok(ttsCalls[1].rate > ttsCalls[0].rate && ttsCalls[1].rate <= 1.15);
    assert.equal(output.duration, 5);
    assert.equal(output.outputVolume, 160);
    assert.equal(normalizeOutputVolume(undefined), 100);
    assert.equal(normalizeOutputVolume(20), 50);
    assert.equal(normalizeOutputVolume(300), 250);
    assert.equal(normalizeOutputVolume(150), 150);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
