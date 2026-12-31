import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ALIYUN_COPY_VOICE_MODEL as model, ALIYUN_VOICE_PLUS_MODEL, createAliyunVoiceService } from './aliyun-voice.mjs';
import { createVoiceTransferService } from './voice-transfer.mjs';
import { createCopyTransferService, copySpeechTiming } from './copy-transfer.mjs';
import { createUsageStatsService, resolveUsageModule } from './usage-stats.mjs';

const exec = promisify(execFile);
test('copy timing uses fractional seconds only for plausible 4.0 windows', () => {
  const text = '把这款摆台摆在桌上真好看';
  assert.deepEqual(copySpeechTiming(model, text, 3.125000001, 0.89), { duration: 3.125 });
  for (const slot of [0, 0.3, 8, 61, NaN]) {
    assert.deepEqual(copySpeechTiming(model, text, slot, 0.89), { rate: 0.89 });
  }
  assert.deepEqual(copySpeechTiming(model, '字'.repeat(258), 60, 1), { duration: 60 });
  assert.deepEqual(copySpeechTiming(model, '字'.repeat(258), 60.01, 1), { rate: 1 });
  assert.deepEqual(copySpeechTiming(ALIYUN_VOICE_PLUS_MODEL, text, 3, 0.89), { rate: 0.89 });
});

test('ordinary voice requests cannot opt into the copy-only model', async () => {
  const cloud = createAliyunVoiceService({ fetchImpl: () => assert.fail('unexpected request') });
  await assert.rejects(cloud.create({ targetModel: model }), { statusCode: 400 });
  await assert.rejects(cloud.synthesize({ model, text:'你好', voice:'v' }), { statusCode: 400 });
});

test('copy-only enrollment, aligned speech, single billed change and real MP3 mix', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'copy4-'));
  const db = new DatabaseSync(':memory:');
  t.after(async () => { db.close(); await rm(dir, { recursive:true, force:true }); });
  const stats = createUsageStatsService({ getDb: () => db, minDate: null });
  const vocalId = 'a'.repeat(24);
  const synth = path.join(dir, 'replacement.wav');
  for (const [name, seconds] of [[vocalId + '_vt_vocal.wav', 6], [vocalId + '_vt_music.wav', 6], ['replacement.wav', 2.35]]) {
    await exec('ffmpeg', ['-f','lavfi','-i','sine=frequency=440:duration=' + seconds, '-ar','24000',path.join(dir,name)]);
  }
  const requests = [];
  const cloud = createAliyunVoiceService({
    publishSample: async () => ({ ok:true, url:'https://example.invalid/sample.wav' }),
    fetchImpl: async (url, options) => {
      if (url === 'https://test.oss-cn-beijing.aliyuncs.com/speech.wav') return new Response(await readFile(synth));
      const body = JSON.parse(options.body);
      requests.push(body);
      if (body.input.action === 'create_voice') return Response.json({ output:{voice_id:'copy4'} });
      if (body.input.action === 'query_voice') return Response.json({ output:{status:'OK',target_model:model} });
      return Response.json({ output:{audio:{url:'https://test.oss-cn-beijing.aliyuncs.com/speech.wav'}}, usage:{characters:20} });
    },
    onUsage: event => stats.recordUsage({ category:'audio', subType:'tts', provider:'aliyun', model:event.model,
      status:'succeeded', quantity:event.usage.characters, unit:'char' }),
  });
  const voiceService = createVoiceTransferService({
    voiceModel:model, uploadTempDir:dir, exec, getConfig:()=>({aliyunApiKey:'test'}),
    aliyunVoiceService:cloud, ensureTools:async()=>{}, scheduleCleanup:()=>{},
  });
  voiceService.separateForCopy = async () => ({
    vocalId, musicId:vocalId, endSeconds:6, speakers:[{speakerId:'1',vocalId,durationSeconds:6}],
    sentences:[
      {speaker_id:1,text:'看这里。',begin_time:100,end_time:1800},
      {speaker_id:1,text:'挂在墙上，好看实用。',begin_time:2200,end_time:4550},
    ],
  });
  const probeDuration = async file => Number((await exec('ffprobe', ['-v','error','-show_entries','format=duration','-of','csv=p=0',file])).stdout);
  const copy = createCopyTransferService({ voiceService, uploadTempDir:dir, exec, probeDuration, scheduleCleanup:()=>{},
    editText: async () => [{ index:1, patches:[{from:'挂在墙上',to:'摆在桌上'}] }] });
  const plan = await copy.analyze({sourceId:'b'.repeat(24),profile:{
    source:{name:'挂画',usage:'挂在墙上'},target:{name:'摆台',usage:'摆在桌上'},
  }});
  const result = await copy.render({planId:plan.planId,revisions:plan.sentences.map(s=>s.revised)}, {});
  assert.equal(requests.length,3);
  assert.equal(requests[0].input.target_model,'qwen-audio-4-tts');
  assert.equal(requests[2].model,'qwen-audio-4-tts');
  const input = requests[2].input;
  assert.equal(input.voice,'copy4');
  assert.equal(input.speech_mode,'similarity');
  assert.equal(input.duration,2.35);
  assert.equal(input.rate,undefined);
  assert.match(input.text,/摆在桌上/);
  assert.equal(result.changedCount,1);
  assert.ok(Math.abs(await probeDuration(path.join(dir,path.basename(result.audioUrl))) - 6) < 0.06);
  const rows = db.prepare('SELECT * FROM ai_usage_ledger').all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].cost_cny,0.0028);
  assert.equal(resolveUsageModule(rows[0]).module,'copy_transfer');
});
