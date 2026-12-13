import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { bindCandidate, classifySentence, digest, exportEvidence, HASH_LIMIT, initEvidence, pruneEvidence, registerHashes, textHash } from './learning-evidence.mjs';
import { createModelLearning, buildLearningContext } from './model-learning.mjs';
import { createCopyTransferService } from './copy-transfer.mjs';

// Constructed fixtures, not production submissions. Never call a provider.
const profile = {source:{name:'牡丹挂画',usage:'挂在墙上',material:'无纺布'},target:{name:'牡丹摆台',usage:'摆在桌上',material:'木板'}};
const cases = [
  ['你知道家中挂弥勒好在哪里吗？','家里挂弥勒好在哪？','duration_trim',14],
  ['挂在卧室墙上','放在桌上','reverted',0,'放在桌上'],
  ['挂在客厅','摆在客厅','product_fact_fix'],
  ['放置于客厅','往客厅一摆','style_candidate'],
  ['自带支架','没有支架','product_fact_fix'],
  ['贴在门上','挂在门上','product_fact_fix'],
  ['长25厘米','长20厘米','product_fact_fix'],
  ['高20厘米','高20毫米','product_fact_fix'],
  ['带背胶','不带背胶','product_fact_fix'],
  ['这幅无纺布的画','这幅木板的画','product_fact_fix'],
  ['今天回家，真舒坦','今天回家真舒坦！','punctuation'],
  ['看着真书坦','看着真舒坦','minor'],
  ['天天抬头见喜','天天抬头见喜','unchanged'],
  ['提升家居格调','一进门就觉得舒坦','style_candidate'],
  ['回到家让人感到舒适','回家真舒服','unknown',0,'原稿',1],
  ['一进门就看见牡丹挂画','一进门就看见牡丹摆台','product_fact_fix'],
  ['来客人都称赞','亲戚来了都说好','unknown',0,'原稿',0],
  ['使用亚克力制作','使用玻璃制作','product_fact_fix'],
  ['这件摆台不防油','这件摆台防油','product_fact_fix'],
  ['这款长三十厘米','这款长二十厘米','product_fact_fix'],
];
for (const [draft,final,label,failed,original='原稿',end=5] of cases) {
  test(label + ' / ' + draft + ' → ' + final, () => {
    assert.equal(classifySentence({original,revised:draft,start:0,end},final,profile,failed),label);
  });
}

const draft = ['放置于客厅','原画挂墙上','这款摆台看着真顺眼'];
const plan = {planId:'plan',profile,draftHash:digest(draft),learningUsage:{status:'sent',id:'selected'},
  sentences:draft.map(revised=>({original:'原始句子',revised,start:0,end:5})), failedLengths:new Map()};
function confirmation(final,mode='inspected_confirm') {
  return {operationId:'op', draftHash:plan.draftHash, humanConfirmed:true, confirmedHash:digest(final),confirmMode:mode};
}
test('version-specific confirmation never transfers to a later edit', () => {
  assert.equal(exportEvidence(plan,confirmation(draft),draft).learnable,true);
  assert.equal(exportEvidence(plan,confirmation(draft,'quick_confirm'),draft).learnable,false);
  assert.equal(exportEvidence(plan,{draftHash:plan.draftHash},draft).learnable,false);
  assert.equal(exportEvidence(plan,{humanConfirmed:true},draft).confirmation,'unknown');
  assert.equal(exportEvidence(plan,confirmation(draft),['往客厅一摆',...draft.slice(1)]).learnable,false);
  assert.equal(exportEvidence(plan,{...confirmation(draft),draftHash:'old'},draft).learnable,false);
});

test('one task, ten unique candidates, replacement parent and per-version receipts', () => {
  const receipt = {id:'best',status:'sent'};
  const items = Array.from({length:10},()=>bindCandidate({learningUsage:receipt},'task'));
  assert.equal(new Set(items.map(x=>x.candidateId)).size,10);
  const next = bindCandidate({},'task',items[0].candidateId,{id:'new',status:'sent'});
  assert.equal(next.parentCandidateId,items[0].candidateId);
  assert.notEqual(next.candidateId,next.parentCandidateId);
  assert.deepEqual([items[0],next,items[2]].map(x=>x.referenceUseId),['best','new','best']);
});

test('generated ledger has only three fields, expires at 30 days and caps at 10k', () => {
  const db = new DatabaseSync(':memory:');
  initEvidence(db);
  assert.deepEqual(db.prepare('PRAGMA table_info(generated_hashes)').all().map(x=>x.name),['hash','source','createdAt']);
  registerHashes(db,Array.from({length:HASH_LIMIT+1},(_,i)=>textHash('示例'+i)),'original',100);
  assert.equal(db.prepare('SELECT count(*) n FROM generated_hashes').get().n,HASH_LIMIT);
  assert.equal(db.prepare('SELECT 1 FROM generated_hashes WHERE hash=?').get(textHash('示例0')),undefined);
  pruneEvidence(db,100+30*86400000);
  assert.equal(db.prepare('SELECT count(*) n FROM generated_hashes').get().n,0);
  db.close();
});

async function fixture(t,options={}) {
  const root = await mkdtemp(path.join(tmpdir(),'learning-first-'));
  const service = createModelLearning({runtimeStateDir:root,apiKey:'',...options});
  t.after(async()=>{await service.close();await rm(root,{force:true,recursive:true});});
  await service.request('health');
  const db = new DatabaseSync(path.join(root,'model-learning.sqlite'),{readOnly:true});
  t.after(()=>db.close());
  return {service,db};
}
test('same generated copy through both voice paths is ignored, manual confirmation retained', async t=>{
  const {service,db}=await fixture(t);
  const text='福禄葫芦自带支架，客厅桌上一摆就好看。';
  service.registerGenerated([textHash(text)],'original');
  service.capture({source:'voice-clone',text});
  service.capture({source:'voice-transfer',text:text.replace('葫芦','葫 芦')});
  assert.equal((await service.request('list')).total,0);
  const action={source:'copywriting',operationId:'manual1',candidateId:'copy1',text,starred:false};
  await service.request('capture-manual',action);
  await service.request('capture-manual',action);
  const list = await service.request('list');
  assert.equal(list.total,1);
  assert.equal(list.records[0].starred,false);
  assert.equal(db.prepare('SELECT count(*) n FROM learning_actions').get().n,1);
  await service.request('capture-manual',{...action,operationId:'manual2',starred:true});
  assert.equal((await service.request('list')).starredCount,1);
  service.capture({source:'voice-transfer',text:text.replace('自带','不带')});
  assert.equal((await service.request('list')).total,2);
});

test('mixed edits send only allowed pair and reject invented indices; replay counts once',async t=>{
  const calls=[];
  const {service,db}=await fixture(t,{apiKey:'mock',timing:{intervalMs:10,idleMs:0,cooldownMs:0},
    workerFactory:(_,options)=>{
      const w=new Worker(new URL('./test-fixtures/model-learning-worker.mjs',import.meta.url),options);
      w.on('message',m=>{
        if(m.type!=='test-call')return;
        calls.push(m.input);
        w.postMessage({type:'test-response',status:200,analysis:{uncertain:false,product:{name:'牡丹',category:'摆台'},rules:['口语化'],expressions:[],
          diffPreferences:[{index:0,rule:'保留生活口吻'},{index:1,rule:'错误规则'},'伪造']}});
      });
      return w;
    }});
  const final=['往客厅一摆','原画摆桌上','这款摆台看着真顺眼'];
  const event=exportEvidence(plan,confirmation(final),final);
  service.capture(event); service.capture(event);
  for(let i=0;i<100;i++){
    if((await service.request('list')).records[0]?.status==='ready')break;
    await new Promise(r=>setTimeout(r,20));
  }
  assert.equal(calls.length,1);
  assert.match(calls[0],/往客厅一摆/);
  assert.doesNotMatch(calls[0],/原画挂墙上|原画摆桌上/);
  const row=(await service.request('list')).records[0];
  assert.deepEqual(row.analysis.diffPreferences,['保留生活口吻']);
  const actions=db.prepare('SELECT data FROM learning_actions').all();
  assert.equal(actions.length,1);
  assert.equal(JSON.parse(actions[0].data).referenceUseId,'selected');
});

test('filter unrelated records, keep a matching hit and use one role per source',()=>{
  const rows=Array.from({length:8},(_,i)=>({id:'s'+i,updatedAt:'2026',status:'ready',starred:i>=6,
    analysis:{product:{name:i===7?'山水挂画':'牡丹摆台',category:i===7?'挂画':'摆台'},expressions:['句'+i],rules:['写法'+i,'第二条'+i],diffPreferences:['偏好'+i]}}));
  let selection;
  const out=JSON.parse(buildLearningContext(rows,profile,{onSelection:s=>{selection=s;}}));
  assert.equal(out.examples.length,3);
  assert.ok(out.examples.some(r=>r.recordId==='s6'));
  const ids=selection.references.map(r=>r.id);
  assert.equal(ids.length,new Set(ids).size);
  assert.ok(!ids.includes('s7'));
  assert.ok(out.teamWriting.length);
  console.log('Top-3',out.examples.map(x=>x.recordId));
});

test('render exposes structured 422 errors and only excludes the affected sentence on retry', async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'copy-first-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const vocalId='a'.repeat(24), synth='b'.repeat(24);
  await writeFile(path.join(dir,vocalId+'_vt_vocal.wav'),'audio');
  await writeFile(path.join(dir,synth+'_vt_output.mp3'),'audio');
  let duration=8, evidence;
  const service=createCopyTransferService({uploadTempDir:dir,
    voiceService:{separateForCopy:async()=>({vocalId,endSeconds:8,speakers:[{speakerId:0,vocalId,durationSeconds:8}],
      sentences:['放置于客厅','家里客厅再小也别空'].map((text,i)=>({text,speaker_id:0,begin_time:i*4000,end_time:(i+1)*4000}))}),
      synthesizeMp3:async()=>({audioUrl:'/uploads/'+synth+'_vt_output.mp3'})},
    editText:async()=>[{index:1,patches:[{from:'家里客厅再小也别空',to:'你家客厅再小也别让它空着'}]}],
    probeDuration:async()=>duration,exec:async(_,args)=>args.includes('null')?{}:writeFile(args.at(-1),'audio'),
    scheduleCleanup(){},onSubmittedCopy:s=>{evidence=s;}});
  const result=await service.analyze({sourceId:'c'.repeat(24),profile});
  const body={planId:result.planId,draftHash:result.draftHash,revisions:['放置于客厅','长'.repeat(40)]};
  await assert.rejects(service.render(body,{}),{statusCode:422,errorCode:'COPY_TEXT_OVER_LIMIT',sentenceIndex:1});
  body.revisions[1]=result.sentences[1].revised;
  await assert.rejects(service.render(body,{}),{statusCode:422,errorCode:'COPY_AUDIO_OVER_WINDOW',sentenceIndex:1});
  assert.equal(evidence,undefined);
  duration=3;
  body.revisions=['往客厅一摆','你家客厅别空着'];
  await service.render(body,{});
  assert.deepEqual(evidence.labels,['style_candidate','duration_trim']);
  assert.deepEqual(evidence.allowed,[0]);
  assert.equal(evidence.aiChangedCount,1);
  assert.equal(evidence.revertedWithDurationCount,0);
  body.revisions[1]=result.sentences[1].original;
  await service.render(body,{});
  assert.deepEqual(evidence.labels,['style_candidate','reverted']);
  assert.equal(evidence.revertedWithDurationCount,1);
});

test('worker downtime queues bounded evidence, replays once and reports overflow', async t=>{
  let worker;
  const {service,db}=await fixture(t,{workerFactory:(url,options)=>worker=new Worker(url,options)});
  await worker.terminate();
  const data={operationId:'one',candidateId:'c1',hash:textHash('已保存的文案')};
  service.recordSave(data);
  service.recordSave(data);
  for(let i=0;i<299;i++)service.registerGenerated([textHash('稿件'+i)],'original');
  let health;
  for(let i=0;i<150;i++){
    try {health=await service.request('health'); if(!health.pendingEvidence)break;}catch {}
    await new Promise(r=>setTimeout(r,40));
  }
  assert.equal(health.pendingEvidence,0);
  assert.equal(health.droppedEvidence,1);
  assert.equal(db.prepare('SELECT count(*) n FROM learning_actions').get().n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM generated_hashes').get().n,298);
});

test('cross-category ideas strip material and placement claims',()=>{
  const sample={id:'wall',status:'ready',updatedAt:'2026',analysis:{product:{name:'富贵牡丹挂画',category:'挂画'},rules:['实木挂在墙上','先讲家风故事'],blueprint:{hook:'自带支架'}}};
  const raw=buildLearningContext([sample],{target:{name:'富贵牡丹摆台'}});
  assert.match(raw,/先讲家风故事/);
  assert.doesNotMatch(raw,/支架|实木|挂在墙上/);
});

test('non-HTTPS confirmedSnapshot fallback verifies version without crypto.subtle and rejects stale snapshots',()=>{
  const plan={planId:'p-http',profile,sentences:[{original:'放置于客厅',revised:'放置于客厅',start:0,end:3}],draftHash:digest(['放置于客厅']),failedLengths:new Map()};
  const final=['往客厅一摆'];
  const ok=exportEvidence(plan,{operationId:'op1',draftHash:plan.draftHash,humanConfirmed:true,confirmedSnapshot:JSON.stringify(final),confirmMode:'inspected_confirm'},final);
  assert.equal(ok.confirmation,'inspected_confirm');
  assert.equal(ok.learnable,true);
  const stale=exportEvidence(plan,{operationId:'op2',draftHash:plan.draftHash,humanConfirmed:true,confirmedSnapshot:JSON.stringify(['放置于客厅']),confirmMode:'inspected_confirm'},final);
  assert.equal(stale.confirmation,'unknown');
  assert.equal(stale.learnable,false);
});

test('punctuation and minor typo fixes keep full copy clean while still excluding them from style pairs',()=>{
  const plan={
    planId:'p-clean',profile,
    sentences:[
      {original:'放置于客厅',revised:'放置于客厅',start:0,end:3},
      {original:'看着真书坦',revised:'看着真书坦',start:3,end:6},
      {original:'今天回家，真舒坦',revised:'今天回家，真舒坦',start:6,end:9},
    ],
    draftHash:digest(['放置于客厅','看着真书坦','今天回家，真舒坦']),failedLengths:new Map(),
  };
  const final=['往客厅一摆','看着真舒坦','今天回家真舒坦！'];
  const ev=exportEvidence(plan,{operationId:'op-clean',draftHash:plan.draftHash,humanConfirmed:true,confirmedHash:digest(final),confirmMode:'inspected_confirm'},final);
  assert.deepEqual(ev.labels,['style_candidate','minor','punctuation']);
  assert.deepEqual(ev.allowed,[0]);
  assert.equal(ev.clean,true);
  assert.equal(ev.learnable,true);
});

test('successful A → B → A exports keep latest A and ignore replay of that attempt', async t => {
  const {service,db} = await fixture(t);
  const a = draft, b = ['原始句子', ...draft.slice(1)];
  for (const [operationId, final] of [['first',a], ['second',b], ['third',a], ['third',a]]) {
    service.capture(exportEvidence(plan, {...confirmation(final), operationId}, final));
  }
  await service.request('health');
  const rows = db.prepare("SELECT data FROM learning_actions WHERE action='export' ORDER BY createdAt,rowid")
    .all().map(row => JSON.parse(row.data));
  assert.deepEqual(rows.map(r => r.hash), [a,b,a].map(lines => textHash(lines.join('\n'))));
  assert.equal(rows[2].productName, '牡丹摆台');
  assert.equal(rows[2].aiChangedCount, 3);
  assert.equal(rows[2].revertedWithDurationCount, 0);
  assert.equal(rows[2].text, undefined);
});

test('export counts reversion and duration overlap once, preserving label priority', async t => {
  const {service,db} = await fixture(t);
  const sentences = Array.from({length:10}, (_, i) => ({
    original:'原句'+i, revised:i < 4 ? '改写的句子'+i : '原句'+i, start:0,end:5,
  }));
  const final = ['原句0','原句1','缩短','改写的句子3！','原句4。',...sentences.slice(5).map(s=>s.revised)];
  const version = {...plan, sentences, profile:{...profile,target:{name:'  新款摆台  '}},
    draftHash:digest(sentences.map(s=>s.revised)), failedLengths:new Map([[0,7],[1,3],[2,7]])};
  const event = exportEvidence(version, {...confirmation(final),draftHash:version.draftHash}, final);
  service.capture(event);
  await service.request('health');
  const row = JSON.parse(db.prepare("SELECT data FROM learning_actions WHERE action='export'").get().data);
  assert.equal(row.productName, '新款摆台');
  assert.equal(row.aiChangedCount, 4);
  assert.equal(row.revertedWithDurationCount, 1);
  assert.deepEqual(row.labels.slice(0,5), ['reverted','reverted','duration_trim','punctuation','punctuation']);
  assert.equal(row.labels.filter(l=>l !== 'unchanged').length, 5);
  const unchanged = exportEvidence({...version,profile:{...profile,target:{}},failedLengths:new Map(),
    sentences:sentences.map(s=>({...s,revised:s.original}))}, {}, sentences.map(s=>s.original));
  assert.equal(unchanged.productName,'');
  assert.equal(unchanged.aiChangedCount,0);
  assert.equal(unchanged.revertedWithDurationCount,0);
});
