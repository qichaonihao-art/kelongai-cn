// All upstream calls intercepted: this test never creates a paid task.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { APIMART_WAN_MODEL, buildApimartWanPayload, normalizeApimartWanTask } from './apimart-video.mjs';
import { buildWanEditPayload } from './wan-scene-edit.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createPersonReplacementService, validatePersonOptions } from './person-replacement.mjs';
import { normalizeOrnamentProfile, ensureOrnamentPrompt } from './ornament-creative.mjs';
process.env.KELONG_SKIP_LISTEN = '1';
process.env.RUNTIME_STATE_DIR = mkdtempSync(join(tmpdir(), 'apimart-wan-test-'));
process.env.GPT_IMAGE_API_KEY = 'relay-test-only';
process.env.DASHSCOPE_API_KEY = 'official-test-only';
const calls = [];
let mode = 'success';
globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), options, body: typeof options.body === 'string' ? JSON.parse(options.body) : null });
  if (String(url).includes('/uploads/images')) return Response.json({url:'https://cdn.test/hosted-reference.png',expires_at:new Date(Date.now()+3*86400000).toISOString()});
  if (mode === 'network-error') throw new TypeError('fetch failed');
  if (mode === 'reject') return Response.json({error:{message:'账户余额不足'}},{status:402});
  if (mode === 'malformed') return Response.json({code:200,data:[]});
  if (options.method === 'POST') return String(url).includes('apimart')
    ? Response.json({ code:200,data:[{task_id:'relay-task',status:'submitted'}] })
    : Response.json({output:{task_id:'official-task'}});
  if (mode === 'failed') return Response.json({code:200,data:{id:'relay-task',status:'failed',error:{message:'upstream rendering failed'}}});
  if (String(url).includes('apimart')) return Response.json({code:200,data:{id:'relay-task',status:'completed',created:1796000000,result:{videos:[{url:['https://cdn.test/relay.mp4']}]}}});
  return Response.json({output:{task_id:'official-task',task_status:'SUCCEEDED',video_url:'https://cdn.test/official.mp4'}});
};
const server = await import('./server.mjs');
process.env.PUBLIC_BASE_URL = 'https://app.test';
const req = body => { const r = Readable.from([JSON.stringify(body)]); r.headers={'content-type':'application/json',host:'localhost'};return r; };
const res = () => ({writeHead(code){this.code=code;},end(body){this.body=JSON.parse(body);}});
const image = new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')],'front.png',{type:'image/png'});
async function multipart(body, files) {
  const form = new FormData();
  for (const [key,value] of Object.entries(body)) form.set(key,String(value));
  for (const [key,value] of files) form.append(key,value);
  const web = new Request('https://app.test/api/seedance/tasks',{method:'POST',body:form});
  const r=Readable.from([Buffer.from(await web.arrayBuffer())]);r.headers={'content-type':web.headers.get('content-type'),host:'app.test'};return r;
}
try {
  assert.ok(server.PAINTING_BATCH_MODELS.has(APIMART_WAN_MODEL));
  for (const [resolution,rate] of [['480p',.21],['720p',.42],['1080p',.84]]) assert.equal(server.getSeedanceRatePerSecond(APIMART_WAN_MODEL,resolution),rate);
  assert.equal(server.getSeedanceRatePerSecond('wan3.0-video','480p'),.3);
  const options={model:APIMART_WAN_MODEL,prompt:'普通反推：静态摆台，镜头移动',resolution:'480p',duration:8,ratio:'9:16',generateAudio:false};
  let r=res();await server.handleSeedanceCreateTask(await multipart(options,[['files',image]]),r);
  assert.equal(r.code,200);assert.equal(r.body.provider,'apimart-wan3');assert.equal(r.body.taskId,'apimart-wan3_relay-task');
  let sent=calls.at(-1);assert.ok(sent.url.endsWith('/videos/generations'));assert.equal(sent.options.headers.Authorization,`Bearer ${process.env.GPT_IMAGE_API_KEY}`);
  assert.equal(sent.options.headers['X-DashScope-Async'],undefined);
  assert.equal(sent.body.model,'wan3.0-video');assert.equal(sent.body.generation_type,'reference');assert.equal(sent.body.resolution,'480P');assert.equal(sent.body.duration,8);assert.equal(sent.body.audio,false);assert.equal(sent.body.prompt_extend,false);assert.ok(sent.body.image_urls[0].startsWith('https://cdn.test/'));
  assert.equal(sent.body.input,undefined);
  r=res();await server.handleSeedanceGetTask({},r,'apimart-wan3_relay-task');assert.equal(r.body.status,'completed');assert.equal(r.body.videoUrl,'https://cdn.test/relay.mp4');assert.ok(calls.at(-1).url.includes('/tasks/relay-task'));
  mode='failed';r=res();await server.handleSeedanceGetTask({},r,'apimart-wan3_relay-task');assert.equal(r.body.errorMessage,'upstream rendering failed');mode='success';
  const profile=normalizeOrnamentProfile();
  const paths=['front','back'].map(name=>{const p=join(process.env.RUNTIME_STATE_DIR,`${name}.png`);writeFileSync(p,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64'));return p;});
  const body={...options,productType:'ornament',directionNumber:1,prompt:ensureOrnamentPrompt('摆台原位站稳，后景依照框架。',profile,1)};
  r=res();await server.handleSeedanceCreateTask(await multipart(body,[['ornamentFrontFile',image],['ornamentBackFile',image]]),r);
  assert.equal(r.code,200);const manual=calls.at(-1).body;assert.equal(manual.image_urls.length,2);assert.equal(manual.image_urls[0],manual.image_urls[1], 'identical bytes may share hosting while preserving both reference positions');
  const result=await server.submitSeedanceTaskForBatchTask({directionNumber:1,prompt:body.prompt,duration:8},{model:APIMART_WAN_MODEL,profile,imagePath:paths[0],resolution:'480p',ratio:'9:16',generateAudio:false,options:{ornamentReferences:{back:{imagePath:paths[1]}}}});
  assert.equal(result.seedanceTaskId,'apimart-wan3_relay-task');assert.equal(calls.at(-1).body.image_urls.length,2);assert.equal(calls.at(-1).body.audio,false);
  const batchCost=server.computePaintingBatchCostEstimate([{durationMin:8,durationMax:8}],{durationMin:8,durationMax:8},APIMART_WAN_MODEL,'480p');assert.equal(batchCost.ratePerSecond,.21);
  r=res();await server.handleSeedanceCreateTask(req({...options,model:'wan3.0-video'}),r);assert.equal(r.body.taskId,'wan3_official-task');sent=calls.at(-1);assert.equal(sent.options.headers.Authorization,`Bearer ${process.env.DASHSCOPE_API_KEY}`);assert.ok(sent.body.parameters);assert.equal(sent.body.image_urls,undefined);
  r=res();await server.handleSeedanceGetTask({},r,'wan3_official-task');assert.equal(r.body.videoUrl,'https://cdn.test/official.mp4');assert.ok(!calls.at(-1).url.includes('apimart'));
  for (const failure of ['reject','malformed','network-error']) {server.getCollectionDb().exec('DELETE FROM apimart_wan_admissions');mode=failure;const n=calls.length;r=res();await server.handleSeedanceCreateTask(req(options),r);assert.ok(r.code>=400);assert.equal(calls.length,n+1,'never retries a potentially accepted POST');}
  const n=calls.length;r=res();await server.handleSeedanceCreateTask(req({...options,prompt:'a'.repeat(20001)}),r);assert.equal(r.code,400);assert.equal(calls.length,n);
  assert.throws(()=>buildApimartWanPayload({prompt:'x',media:[{type:'reference_image',url:'data:image/png;base64,x'}],resolution:'480p'}),/公网/);
  assert.equal(normalizeApimartWanTask({data:{status:'processing'}}).status,'processing');
  assert.equal(validatePersonOptions({model:APIMART_WAN_MODEL,resolution:'1080p',prompt:'edit',creationRequestId:'relay-edit-test-request'}).model,APIMART_WAN_MODEL);
  const edit=buildWanEditPayload({model:APIMART_WAN_MODEL,resolution:'480p',duration:8,audioMode:'preserve',sourceHasAudio:true},'edit','https://app.test/clip.mp4','https://app.test/product.png');
  assert.equal(edit.duration,8);assert.equal(edit.generation_type,'reference');assert.deepEqual(edit.video_urls,['https://app.test/clip.mp4']);assert.equal(edit.audio,true);
  // Exercise the real task processor: failure -> reuse prompt -> retry -> stop after two retries.
  server.getCollectionDb().exec('DELETE FROM apimart_wan_admissions');
  server.dbInsertPaintingBatchRun({batchRunId:'relay-retry-budget',model:APIMART_WAN_MODEL,profile,imagePath:paths[0],resolution:'480p',ratio:'9:16',imageHash:'relay-retry-hash',options:{ornamentReferences:{back:{imagePath:paths[1]}}}});
  let retryTask=server.dbInsertPaintingBatchTask({batchRunId:'relay-retry-budget',directionNumber:1,prompt:body.prompt,duration:8,status:'prompt_ready'});
  const gateDb=server.getCollectionDb();
  gateDb.prepare("INSERT INTO apimart_wan_admissions VALUES (?, ?, 'active', ?)").run('busy-1','busy-1',Date.now());
  gateDb.prepare("INSERT INTO apimart_wan_admissions VALUES (?, ?, 'active', ?)").run('busy-2','busy-2',Date.now());
  gateDb.prepare("INSERT INTO apimart_wan_admissions VALUES (?, ?, 'active', ?)").run('busy-3','busy-3',Date.now());
  gateDb.prepare("INSERT INTO apimart_wan_admissions VALUES (?, ?, 'active', ?)").run('busy-4','busy-4',Date.now());
  const beforeQueue=calls.length;
  await server.processBatchTask(retryTask.id);
  retryTask=server.dbGetPaintingBatchTask(retryTask.id);
  assert.equal(retryTask.status,'prompt_ready');assert.equal(retryTask.retryCount,0);assert.match(retryTask.errorMessage,/排队/);
  assert.equal(calls.slice(beforeQueue).filter(c=>c.options.method==='POST').length,0,'full capacity queues before paid POST');
  gateDb.exec('DELETE FROM apimart_wan_admissions');
  const realTimeout=globalThis.setTimeout;
  const beforeRetry=calls.length;
  mode='failed';
  globalThis.setTimeout=(fn,ms,...args)=>realTimeout(fn,0,...args);
  try {
    for(let attempt=1;attempt<=3;attempt++) {
      await server.processBatchTask(retryTask.id);
      retryTask=server.dbGetPaintingBatchTask(retryTask.id);
      assert.equal(retryTask.retryCount,attempt,'retry counter must survive successful submission');
      assert.equal(retryTask.prompt,body.prompt,'failed generation must reuse the existing prompt');
      assert.equal(retryTask.status,attempt===3?'failed':'retry_waiting');
      assert.match(retryTask.errorMessage,/upstream rendering failed/);
    }
    await server.processBatchTask(retryTask.id);
  } finally { globalThis.setTimeout=realTimeout; mode='success'; }
  const retryCalls=calls.slice(beforeRetry);
  assert.equal(retryCalls.filter(c=>c.options.method==='POST' && c.url.endsWith('/videos/generations')).length,3);
  assert.ok(!retryCalls.some(c=>c.url.includes('/chat/completions')),'do not regenerate the prompt on video failure');
  console.log('PASS: real relay batch processor stops after initial attempt + two retries, reuses prompt and preserves upstream error');
  console.log('PASS: relay manual + ornament references + batch + polling + pricing + official isolation + errors/no POST retry + edit payload; no paid requests');
} finally {
  for (const call of calls) {
    for (const url of call.body?.image_urls || []) {
      const name = new URL(url).pathname.split('/').at(-1);
      if (/^[a-f0-9]{24}_/.test(name)) rmSync(new URL(`./.runtime-uploads/${name}`, import.meta.url), { force:true });
    }
  }
  rmSync(process.env.RUNTIME_STATE_DIR,{recursive:true,force:true});
}
// Exercise the local-edit service through restart and native-audio result saving.
const editRoot = mkdtempSync(join(tmpdir(), 'apimart-edit-test-'));
const db = new DatabaseSync(':memory:');
const edits=[];
let editUploads=0;
const deps={getDb:()=>db,root:editRoot,
  uploadApimartImage:async file=>{assert.equal(file.type,'image/png');editUploads++;return 'https://cdn.test/edit-reference.png';},
  getConfig:()=>({apimartKey:'edit-key',apimartBase:'https://relay.test/v1'}),
  probe:async()=>({width:1280,height:720,fps:30,durationSeconds:8}),
  exec:async()=>({stdout:JSON.stringify({streams:[{codec_type:'audio'}]})}),
  fetchTask:async()=>{throw new Error('relay edit must not query official provider');},
  fetch:async(url,options={})=>{
    edits.push({url,options});
    if(options.method==='POST')return Response.json({code:200,data:[{task_id:'edit-task'}]});
    if(url.includes('/tasks/'))return Response.json({code:200,data:{id:'edit-task',status:'completed',result:{videos:[{url:'https://cdn.test/native.mp4'}]}}});
    return new Response('video-bytes');
  }};
let service=createPersonReplacementService(deps);
try {
  const job=await service.create({model:APIMART_WAN_MODEL,editVersion:'2',faceMode:'no-visible-face',creationRequestId:'apimart-edit-integration',audioMode:'preserve',files:[new File(['clip'],'clip.mp4',{type:'video/mp4'}),image]},'https://app.test','device-a');
  service.stop();await service.tick();service.stop();await service.tick();service.stop();
  assert.equal(service.get(job.id).stage,'generating');
  const post=edits.find(c=>c.options.method==='POST');assert.equal(post.url,'https://relay.test/v1/videos/generations');assert.equal(post.options.headers.Authorization,'Bearer edit-key');assert.equal(post.options.headers['X-DashScope-Async'],undefined);
  assert.equal(JSON.parse(post.options.body).duration,8);
  assert.equal(editUploads,1);assert.deepEqual(JSON.parse(post.options.body).image_urls,['https://cdn.test/edit-reference.png']);
  service=createPersonReplacementService(deps);
  for(let i=0;i<4 && service.get(job.id).stage!=='completed';i++){await service.tick();service.stop();}
  assert.equal(service.get(job.id).stage,'completed');assert.ok(edits.some(c=>c.url==='https://relay.test/v1/tasks/edit-task?language=zh'));
  console.log('PASS: relay local-edit service submits, restarts, queries original relay and saves native audio');
}finally{service.stop();db.close();rmSync(editRoot,{recursive:true,force:true});}

