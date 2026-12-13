// Isolate actual generation, retry, and library handlers. Only replace outbound inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { appendFile, copyFile, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('generation → corrected result → replace → save → reload; partial rewrite preserves each selected receipt',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'learning-routes-'));
  const state=path.join(root,'state');
  const previous={...process.env};
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>{throw new Error('No network in offline tests');};
  t.after(async()=>{
    globalThis.fetch=oldFetch;
    for(const k of Object.keys(process.env)) if(!(k in previous))delete process.env[k];
    Object.assign(process.env,previous);
    await rm(root,{force:true,recursive:true});
  });
  await mkdir(state);
  for(const name of await readdir(import.meta.dirname)){
    if(name==='package.json'||(name.endsWith('.mjs')&&!name.endsWith('.test.mjs')))
      await copyFile(path.join(import.meta.dirname,name),path.join(root,name));
  }
  for(const n of ['node_modules','copypilot-api'])await symlink(path.join(import.meta.dirname,n),path.join(root,n),'dir');
  await writeFile(path.join(root,'.env'),['KELONG_SKIP_LISTEN=1','ARK_API_KEY=','RUNTIME_STATE_DIR='+state].join('\n'));
  await appendFile(path.join(root,'server.mjs'),`
    export function useMock(fn){ callDoubaoArkText=fn; SERVER_CONFIG.arkApiKey='offline'; }
    export { checkpoints, copyTransferJobs, handleCopyTransferRoute, handleVoiceTransferRoute, voiceTransferService, copyTransferService, handleCopyGenerateTaskStatus };
    export { runCopyGenerateTask, runCopyRewriteTask, handleCopyRegenerate, handleCopyLibraryCreate, loadCopyLibrary, modelLearning, usageInsights };
  `);
  const api=await import(path.join(root,'server.mjs'));
  try {
    const args={profile:{name:'牡丹摆台'},productType:'ornament',provider:'doubao',targetLength:150,count:10};
    let calls=0;
    api.useMock(async()=>{
      ++calls;
      return JSON.stringify({fullText:calls===1?'太短':String.fromCharCode(0x6001+calls).repeat(150)});
    });
    const task={id:'copytask-1234567890abcdef',progress:{completed:0}};
    await api.runCopyGenerateTask(task,args);
    assert.equal(task.status,'done',task.error);
    assert.equal(calls,11);
    assert.equal(new Set(task.copies.map(c=>c.candidateId)).size,10);
    const first=task.copies[0];
    assert.ok(first.referenceUseId);
    assert.equal(first.fullText.length,150);
    const invoke=async(handler,body)=>{
      const req=Readable.from([Buffer.from(JSON.stringify(body))]);
      req.headers={'content-type':'application/json',host:'platform.example'};
      let code,output;
      await handler(req,{writeHead(status){code=status;},end(data){output=JSON.parse(data);}});
      assert.equal(code,200,output?.error);
      return output;
    };
    const {copy}=await invoke(api.handleCopyRegenerate,{...args,target:{taskId:first.taskId,parentCandidateId:first.candidateId,targetLength:150}});
    assert.equal(copy.taskId,task.id);
    assert.equal(copy.parentCandidateId,first.candidateId);
    assert.notEqual(copy.referenceUseId,first.referenceUseId);
    await invoke(api.handleCopyLibraryCreate,{...copy,id:undefined,operationId:'save-one'});
    const saved=(await api.loadCopyLibrary()).items[0];
    assert.equal(saved.candidateId,copy.candidateId);
    assert.equal(saved.referenceUseId,copy.referenceUseId);

    const source='床头朝西千万不能空这面墙要用心装点';
    const rewrite={id:'rewrite',progress:{}};
    let attempt=0;
    api.useMock(async()=>JSON.stringify({versions:(++attempt===1?[source,'春日花开满园香','晚归看到一家人']:['进门抬头见喜',source,source]).map((content,i)=>({content,version:'v'+i}))}));
    await api.runCopyRewriteTask(rewrite,{...args,originalText:source});
    assert.equal(rewrite.status,'done',rewrite.error);
    assert.equal(attempt,2);
    const [a,b,c]=rewrite.result.versions;
    assert.equal(a.content,'进门抬头见喜');
    assert.equal(b.content,'春日花开满园香');
    assert.equal(b.referenceUseId,c.referenceUseId);
    assert.notEqual(a.referenceUseId,b.referenceUseId);
    api.modelLearning.capture({source:'voice-clone',text:copy.fullText});
    assert.equal((await api.modelLearning.request('list')).total,0);
    const db=new DatabaseSync(path.join(state,'model-learning.sqlite'),{readOnly:true});
    try {
      const row=db.prepare("SELECT data FROM learning_actions WHERE action='save'").get();
      assert.equal(JSON.parse(row.data).candidateId,copy.candidateId);
      assert.equal(db.prepare('SELECT taskId FROM reference_uses WHERE id=?').get(saved.referenceUseId).taskId,task.id);
    } finally { db.close(); }
    const call = async (route, body) => {
      const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      req.headers = {'content-type':'application/json',host:'platform.example'};
      req.method = body ? 'POST' : 'GET';
      req.url = route;
      const reply = {};
      const handler = route.includes('voice-transfer') ? api.handleVoiceTransferRoute : api.handleCopyTransferRoute;
      await handler(req,{writeHead(code){reply.code=code;},end(bytes){reply.body=JSON.parse(bytes);}},new URL(route,'https://platform.example'));
      return reply;
    };
    let renders=0, syntheses=0, separations=0;
    api.copyTransferService.render = async () => {
      renders++;
      await new Promise(resolve=>setTimeout(resolve,20));
      return {outputId:'ready'};
    };
    const request={operationId:'a'.repeat(32),planId:'plan',revisions:['一句']};
    const render='/api/copy-transfer/render';
    const [accepted,replayed] = await Promise.all([call(render,request),call(render,request)]);
    assert.equal(accepted.code,202);
    assert.equal(accepted.body.jobId,replayed.body.jobId);
    assert.equal((await call(render,{...request,revisions:['另一个版本']})).code,409);
    const route='/api/copy-transfer/job/'+accepted.body.jobId;
    for(let i=0;i<100;i++){
      if ((await call(route)).body.status==='completed')break;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    api.copyTransferJobs.clear();
    assert.equal((await call(route)).body.result.outputId,'ready');
    assert.equal((await call(render,request)).body.status,'completed');
    assert.equal(renders,1);
    api.voiceTransferService.synthesizeMp3=async()=>{syntheses++;return {audioUrl:'/uploads/demo.mp3'};};
    const voice={operationId:'b'.repeat(32),vocalId:'v',text:'测试'};
    for(let i=0;i<2;i++) assert.equal((await call('/api/voice-transfer/synthesize',voice)).code,200);
    assert.equal(syntheses,1);
    assert.equal((await call('/api/voice-transfer/output-job/'+voice.operationId)).body.status,'completed');
    api.voiceTransferService.separateVocal=async()=>{separations++;return {vocalId:'test'};};
    const split={operationId:'c'.repeat(32),sourceId:'src'};
    for(let i=0;i<2;i++) assert.equal((await call('/api/voice-transfer/separate',split)).body.jobId,split.operationId);
    assert.equal(separations,1);
    assert.equal((await call('/api/voice-transfer/separation-job/'+split.operationId)).body.result.vocalId,'test');
    const interrupted={id:'copytask-0123456789abcdef',progress:{completed:0},status:'running',createdAt:Date.now()};
    api.useMock(async()=>{throw new Error('offline');});
    api.checkpoints.put('writing',interrupted.id,{...interrupted,copies:[first,null]},Date.now()+60000);
    let partial;
    api.handleCopyGenerateTaskStatus({}, {writeHead(){},end(bytes){partial=JSON.parse(bytes);}},interrupted.id);
    assert.equal(partial.status,'failed');
    assert.deepEqual(partial.copies.map(c=>c.candidateId),[first.candidateId]);
  } finally { await api.modelLearning.close(); await api.usageInsights.close(); api.checkpoints.close(); }
});
