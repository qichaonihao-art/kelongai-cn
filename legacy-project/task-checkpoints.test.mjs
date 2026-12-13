import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, writeFile, rm, unlink } from 'node:fs/promises';
import { createTaskCheckpoints, readSavedJob, DAY } from './task-checkpoints.mjs';
import { createCopyTransferService } from './copy-transfer.mjs';

test('restart retains successful sentences, refreshes missing or changed speech and bundles old results', async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'resume-speech-'));
  let store=createTaskCheckpoints(dir);
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const vocalId='a'.repeat(24);
  await writeFile(path.join(dir,vocalId+'_vt_vocal.wav'),'source');
  const calls=[];
  let interrupted=true;
  const voiceService={
    voiceModel:'test',
    separateForCopy:async()=>({vocalId,endSeconds:12,
      speakers:[{speakerId:0,vocalId,durationSeconds:12}],
      sentences:['第一幅挂画','第二幅挂画','第三幅挂画'].map((text,i)=>({text,speaker_id:0,begin_time:i*4000,end_time:(i+1)*4000}))}),
    synthesizeMp3:async({text})=>{
      calls.push(text);
      if(interrupted && calls.length===3) throw new Error('模拟超时');
      const name=calls.length+'_vt_output.mp3';
      await writeFile(path.join(dir,name),'sample');
      return {audioUrl:'/uploads/'+name};
    },
  };
  const setup=()=>createCopyTransferService({uploadTempDir:dir,checkpoints:store,voiceService,
    editText:async()=>[0,1,2].map(index=>({index,patches:[{from:'挂画',to:'摆台'}]})),
    exec:async(_,args)=>args.includes('null')||args.includes('-czf')?{}:writeFile(args.at(-1),'audio'),
    probeDuration:async()=>3,scheduleCleanup(){}});
  let service=setup();
  const plan=await service.analyze({sourceId:'b'.repeat(24),profile:{source:{name:'挂画',usage:'挂墙'},target:{name:'摆台',usage:'摆桌'}}});
  const body={planId:plan.planId,revisions:plan.sentences.map(s=>s.revised)};
  await assert.rejects(service.render(body,{}),/模拟超时/);
  interrupted=false;
  store.close();store=createTaskCheckpoints(dir);
  service=setup();
  const result=await service.render(body,{});
  assert.equal(result.reusedCount,2);
  assert.equal(calls.length,4);
  assert.equal((await service.render({...body,outputVolume:90},{})).reusedCount,3);
  await unlink(path.join(dir,'1_vt_output.mp3.trimmed.wav'));
  body.revisions[1]='第二款摆台';
  assert.equal((await service.render(body,{})).reusedCount,1);
  assert.equal(calls.length,6);
  voiceService.voiceModel='other';
  assert.equal((await service.render(body,{})).reusedCount,0);
  assert.equal(calls.length,9);
  store.close();store=createTaskCheckpoints(dir);
  service=setup();
  assert.ok((await service.bundle({outputIds:[result.outputId]})).archiveUrl);
  await unlink(path.join(dir,vocalId+'_vt_vocal.wav'));
  await assert.rejects(service.render(body,{}),/音轨已过期/);
  assert.equal(calls.length,9);
});

test('interrupted operations remain manual, terminal results survive, expired records cannot be read',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'resume-jobs-'));
  let now=1;
  const store=createTaskCheckpoints(dir,()=>now);
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  store.put('copy-job','x',{status:'running'},DAY);
  store.put('voice-job','x',{status:'completed',result:'ok'},DAY);
  assert.equal(readSavedJob(store,'copy-job','x').errorCode,'JOB_INTERRUPTED');
  assert.equal(readSavedJob(store,'voice-job','x').result,'ok');
  now=DAY;
  assert.equal(readSavedJob(store,'voice-job','x'),undefined);
  assert.deepEqual(store.entries('copy-job'),[]);
});

