import assert from 'node:assert/strict';

process.env.KELONG_SKIP_LISTEN = '1';
process.env.RUNTIME_STATE_DIR = `/tmp/kelong-volc-asr-test-${process.pid}`;
process.env.VOLC_ASR_API_KEY = 'test-only';

const { buildVolcAsrContext, normalizeVolcAsrSentences, transcribeAudioWithVolcWordTimestamps } = await import('./server.mjs');

const context = JSON.parse(buildVolcAsrContext('静心 PVC 背胶贴画 无纺布 实木木条'));
assert.equal(context.context_type, 'dialog_ctx');
assert.match(context.context_data[0].text, /PVC/);
const glossaryContext = JSON.parse(buildVolcAsrContext('当前文案', '晨不起万事荒，幼不学一生茫'));
assert.match(glossaryContext.context_data[0].text, /标准词句：晨不起万事荒[,，]幼不学一生茫/);
assert.match(glossaryContext.context_data[0].text, /当前文案：当前文案/);
assert.ok(JSON.parse(buildVolcAsrContext('文'.repeat(800))).context_data[0].text.length <= 400);
assert.equal(buildVolcAsrContext(''), undefined);

const sentences = normalizeVolcAsrSentences({
  result: {
    utterances: [{
      text: '静心挂画',
      start_time: 100,
      end_time: 900,
      words: [
        { text: '静', start_time: 100, end_time: 300 },
        { text: '心', start_time: 300, end_time: 500 },
        { text: '挂画', start_time: 500, end_time: 900 }
      ]
    }]
  }
});
assert.deepEqual(sentences[0].words[2], { text: '挂画', begin_time: 500, end_time: 900 });
assert.throws(() => normalizeVolcAsrSentences({ result: { utterances: [] } }), /结果为空/);
assert.throws(() => normalizeVolcAsrSentences({
  result: { utterances: [{ text: '静', words: [{ text: '静', start_time: 100, end_time: 100 }] }] }
}), /时间戳无效/);

// Minor overlap (<=300ms), zero-duration fast word, single -1 unaligned token, and whitespace word should repair cleanly
const repairStats = {};
const repaired = normalizeVolcAsrSentences({
  result: {
    utterances: [{
      text: '这款挂画放客厅很好看',
      start_time: 100,
      end_time: 2200,
      words: [
        { text: '这款', start_time: 100, end_time: 400 },
        { text: ' ', start_time: -1, end_time: -1 },
        { text: '挂画', start_time: 360, end_time: 700 },
        { text: '放', start_time: 700, end_time: 700 },
        { text: '客厅', start_time: 700, end_time: 1100 },
        { text: '很', start_time: 1100, end_time: 1400 },
        { text: '好', start_time: 1400, end_time: 1700 },
        { text: '看', start_time: 1700, end_time: 2200 }
      ]
    }]
  }
}, { stats: repairStats });
assert.equal(repaired[0].words.length, 7);
assert.equal(repairStats.clampedOverlaps, 1);
assert.equal(repairStats.repairedWords, 1);
for (let i = 0; i < repaired[0].words.length; i++) {
  const w = repaired[0].words[i];
  assert.ok(w.begin_time >= 0 && w.end_time > w.begin_time, `word ${i} valid`);
  if (i > 0) assert.ok(w.begin_time >= repaired[0].words[i - 1].end_time, `word ${i} monotonic`);
}

// Single -1 unaligned token among valid words repairs cleanly
const negStats = {};
const repairedNeg = normalizeVolcAsrSentences({
  result: {
    utterances: [{
      text: '五路财神摆台真喜庆',
      start_time: 0,
      end_time: 2000,
      words: [
        { text: '五路', start_time: 0, end_time: 400 },
        { text: '财神', start_time: 400, end_time: 800 },
        { text: '摆台', start_time: -1, end_time: -1 },
        { text: '真', start_time: 1200, end_time: 1500 },
        { text: '喜庆', start_time: 1500, end_time: 2000 }
      ]
    }]
  }
}, { stats: negStats });
assert.equal(negStats.repairedWords, 1);
assert.ok(repairedNeg[0].words[2].begin_time >= 800 && repairedNeg[0].words[2].end_time <= 1200);

// Large backward jump (>300ms) or too many broken words (>20%) must still fail and report timestampReason
assert.throws(() => normalizeVolcAsrSentences({
  result: {
    utterances: [{
      text: '大跳变',
      start_time: 100,
      end_time: 1200,
      words: [
        { text: '大', start_time: 600, end_time: 900 },
        { text: '跳变', start_time: 200, end_time: 1200 }
      ]
    }]
  }
}), (err) => /时间戳无效/.test(err.message) && err.timestampReason === 'overlap');

assert.throws(() => normalizeVolcAsrSentences({
  result: {
    utterances: [{
      text: '太多坏词',
      start_time: 0,
      end_time: 1000,
      words: [
        { text: '太', start_time: 0, end_time: 200 },
        { text: '多', start_time: -1, end_time: -1 },
        { text: '坏', start_time: -1, end_time: -1 },
        { text: '词', start_time: 800, end_time: 1000 }
      ]
    }]
  }
}), (err) => /时间戳无效/.test(err.message) && err.timestampReason === 'too_many_repairs');

assert.throws(() => normalizeVolcAsrSentences({
  result: { utterances: [{ text: '无词', start_time: 0, end_time: 500, words: [] }] }
}), (err) => /词级时间戳/.test(err.message) && err.timestampReason === 'missing_words');

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const headers = { 'X-Api-Status-Code': '20000000', 'X-Api-Message': 'OK' };
  if (String(url).endsWith('/submit')) return new Response('', { status: 200, headers });
  return Response.json({
    result: {
      text: '静心挂画',
      utterances: [{
        text: '静心挂画', start_time: 100, end_time: 900,
        words: [
          { text: '静', start_time: 100, end_time: 300 },
          { text: '心', start_time: 300, end_time: 500 },
          { text: '挂画', start_time: 500, end_time: 900 }
        ]
      }]
    }
  }, { headers });
};
const recognized = await transcribeAudioWithVolcWordTimestamps({
  audioUrl: 'https://example.test/private-random-audio.wav',
  text: '静心挂画',
  contextText: '晨不起万事荒，幼不学一生茫',
  parentDeadlineAt: Date.now() + 10_000
});
assert.equal(recognized[0].words[0].begin_time, 100);
assert.equal(calls.length, 2);
assert.equal(calls[0].init.headers['X-Api-Key'], 'test-only');
assert.equal(calls[0].init.headers['X-Api-Resource-Id'], 'volc.seedasr.auc');
assert.equal(calls[0].init.headers['X-Api-Sequence'], '-1');
const submitBody = JSON.parse(calls[0].init.body);
assert.equal(submitBody.request.show_utterances, true);
assert.equal(submitBody.request.enable_itn, false);
assert.equal(submitBody.request.enable_punc, false);
assert.match(submitBody.request.corpus.context, /静心挂画/);
assert.match(submitBody.request.corpus.context, /一生茫/);

// Copy-transfer diarization mode: punctuation + ITN + speaker_id, sentence-level timestamps without words
const diarizedCalls = [];
globalThis.fetch = async (url, init = {}) => {
  diarizedCalls.push({ url: String(url), init });
  const headers = { 'X-Api-Status-Code': '20000000', 'X-Api-Message': 'OK' };
  if (String(url).endsWith('/submit')) return new Response('', { status: 200, headers });
  return Response.json({
    result: {
      text: '这款挂画，挂在客厅很好看。',
      utterances: [
        { text: '这款挂画，', start_time: 100, end_time: 1200, additions: { speaker: '1' } },
        { text: '挂在客厅很好看。', start_time: 1300, end_time: 2600, speaker: 2 },
      ]
    }
  }, { headers });
};
const diarized = await transcribeAudioWithVolcWordTimestamps({
  audioUrl: 'https://mediakit.example.test/voice.wav',
  diarizationEnabled: true,
  enablePunc: true,
  enableItn: true,
  requireWords: false,
  useDefaultWavParams: false,
  parentDeadlineAt: Date.now() + 10_000,
});
assert.equal(diarized.length, 2);
assert.equal(diarized[0].speaker_id, '1');
assert.equal(diarized[0].begin_time, 100);
assert.equal(diarized[0].end_time, 1200);
assert.equal(diarized[1].speaker_id, '2');
const diarizedSubmit = JSON.parse(diarizedCalls[0].init.body);
assert.equal(diarizedSubmit.request.enable_speaker_info, true);
assert.equal(diarizedSubmit.request.enable_punc, true);
assert.equal(diarizedSubmit.request.enable_itn, true);
assert.equal(diarizedSubmit.audio.rate, undefined);
assert.equal(diarizedSubmit.audio.channel, undefined);

console.log('volc asr tests passed');

// Both clients share one ASR endpoint. A rejected submit must reuse its request id.
const accepted = globalThis.fetch;
const rejectedIds = [];
let rejectOnce = true;
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/submit') && JSON.parse(init.body).request.enable_speaker_info) {
    rejectedIds.push(init.headers['X-Api-Request-Id']);
    if (rejectOnce) {
      rejectOnce = false;
      return new Response('', { status: 429 });
    }
  }
  return accepted(url, init);
};
const concurrent = await Promise.all([true, false].map(diarizationEnabled => transcribeAudioWithVolcWordTimestamps({
  audioUrl: 'https://example.test/mock.wav', diarizationEnabled, requireWords: false,
  parentDeadlineAt: Date.now() + 15000,
})));
assert.equal(rejectedIds.length, 2);
assert.equal(rejectedIds[0], rejectedIds[1]);
assert.ok(concurrent.every(result => result.length === 2));
console.log('concurrent ASR retry passed');
