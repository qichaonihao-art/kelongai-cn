import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {createDrama} from './service.mjs'
import {providers} from './providers.mjs'

const draft=()=>({groups:[0,1,2,3].map(i=>({seconds:4,start:'坐',end:'笑',shots:[{action:'点头',speaker:'奶奶',seconds:4,lines:[i]}]}))})
const flush=()=>new Promise(r=>setImmediate(r))
function setup(t,overrides={},lookupDramaTask,usage,laLimit){
 const root=mkdtempSync(join(tmpdir(),'drama-safe-'))
 t.after(()=>rmSync(root,{force:true,recursive:true}))
 const file=join(root,'drama-v1','projects.json')
 const opts={root,lookupDramaTask,usage,laLimit,mock:{plan:draft,...overrides}}
 let app=createDrama(opts)
 async function call(op,body,owner='a'){
   const req=Readable.from([Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{}))])
   req.method='POST';req.headers={'x-drama-device':owner.repeat(32)}
   const res={writeHead(){},end(s){this.result=JSON.parse(s)}}
   await app.handle(req,res,new URL('http://localhost/api/drama/'+op))
   await flush()
   return res.result
 }
 async function create(owner='a',provider='relay',extra={}){
   const pic=await call('upload?ext=jpg',Buffer.from([255,216,255,217]),owner)
   const result=await call('new',{kind:'text',text:'甲\n乙\n丙\n丁',productImage:pic.id,product:'摆件',actors:[{name:'奶奶',image:pic.id}],bgm:'none',res:'720p',ratio:'9:16',auto:true,provider,...extra},owner)
   assert.ok(result.id,result.error)
 }
 return {root,call,create,state:async owner=>(await call('list',null,owner))[0],tick:async()=>{app.tick();await flush()},restart(change){
   const db=JSON.parse(readFileSync(file))
   change?.(db.projects[0]);writeFileSync(file,JSON.stringify(db));app=createDrama(opts)
 }}
}
test('提交丢失停止本项目，继续跟踪已受理分段，重启不重发',async t=>{
 let posts=0,polls=0
 const a=setup(t,{submit:async()=>{if(++posts===1)throw Error('timeout');return 'known'},poll:async()=>{polls++;return {status:'processing'}}})
 await a.create();await a.tick();a.restart();await a.tick();await a.tick()
 const p=await a.state()
 assert.equal(posts,2);assert.equal(polls,2)
 assert.deepEqual(p.clips.map(x=>x.status),['结果未知','生成中','待生成','待生成'])
 assert.match((await a.call('generate',p)).error,/异常/)
})
test('两笔未知不占其他供应商名额，同渠道仍限两路',async t=>{
 const posts=[]
 const a=setup(t,{submit:async p=>{posts.push(p.provider);throw Error('timeout')}})
 await a.create();await a.tick();await a.create('b');await a.tick()
 assert.equal(posts.length,2)
 await a.create('c','wan');await a.tick()
 assert.deepEqual(posts,['relay','relay','wan','wan'])
})
test('原单编号恢复只做查询，查询异常自动重试有上限',async t=>{
 let posts=0,polls=0,now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const a=setup(t,{submit:async()=>{posts++;throw Error('offline')},poll:async(_,id)=>{assert.match(id,/^original-/);polls++;throw Error('offline')}},id=>'original-'+id)
 await a.create();await a.tick();a.restart();await a.tick()
 assert.equal(polls,2)
 for(let i=0;i<6;i++){now+=61000;await a.tick()}
 assert.equal(polls,8);assert.equal(posts,2)
 const p=await a.state();assert.equal(p.clips[0].retryAt,0);assert.equal(p.clips[2].status,'待生成')
})
test('分镜校验失败后仅重跑分镜，旧版本错误草稿也能恢复',async t=>{
 let plans=0,analysis=0
 const a=setup(t,{analyze:async()=>{analysis++;return {rows:['甲','乙','丙','丁'].map(text=>({text}))}},plan:p=>{
   if(++plans===1)return {groups:draft().groups.slice(0,1)}
   assert.match(p.planError,/遗漏/)
   const next=draft()
   next.groups.forEach(({shots:[shot]},i)=>{delete shot.lines;shot.endLine=i})
   return next
 }})
 const source=(await a.call('upload?ext=mp4',Buffer.from('0000ftypisom'))).id
 await a.create('a','wan',{kind:'video',source,auto:false})
 const p=await a.state();assert.equal(p.phase,'分析中断');assert.equal(p.draft,undefined)
 a.restart(x=>{x.draft={groups:draft().groups.slice(0,1)}})
 await a.call('retryAnalysis',p)
 assert.equal((await a.state()).phase,'待审稿')
 assert.equal(plans,2);assert.equal(analysis,1)
})
test('商品图与学习资料只读一次，错误信息进入修正提示',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'drama-recovery-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'test.ppm'),Buffer.concat([Buffer.from('P6 64 64 255\n'),Buffer.alloc(64*64*3,150)]))
 let vision=0,learning=0,plans=0
 t.mock.method(globalThis,'fetch',async(_,o)=>{
   const b=JSON.parse(o.body)
   if(b.model==='vision')vision++
   else if(++plans===2)assert.match(b.messages[0].content,/遗漏/)
   return Response.json({choices:[{message:{content:b.model==='vision'?'摆件':'{}'}}]})
 })
 const ops=providers({keys:{deepseekApiKey:'test',arkApiKey:'test'},vision:'vision',deep:'https://mock.invalid',learn:()=>{learning++;return 'example'}},dir,id=>join(dir,id),()=>assert.fail('识别商品无需外链'))
 const p={kind:'video',rows:[{text:'摆件'}],actors:[],productImage:'test.ppm'}
 await ops.plan(p);p.planError='原句有遗漏';await ops.plan(p)
 assert.deepEqual([vision,learning,plans],[1,1,2])
})
test('供应商明确失败也停止后续排队，只有人工重做时恢复提交',async t=>{
 let posts=0
 const a=setup(t,{submit:async()=>String(++posts),poll:async()=>({status:'failed'})})
 await a.create();await a.tick();await a.tick();await a.tick()
 const p=await a.state()
 assert.equal(p.phase,'已暂停');assert.equal(posts,2)
 assert.deepEqual(p.clips.map(x=>x.status),['失败','失败','待生成','待生成'])
 assert.ok((await a.call('redo',{id:p.id,rev:p.rev,index:0,group:p.plan.groups[0]})).ok)
 await a.tick();assert.equal(posts,3)
})

test('原片按原句绑定两人，试听后交换并持久化，同设备复用分析',async t=>{
 let calls=0
 const samples=['A','B'].map((speakerId,i)=>({speakerId,voice:String(i).repeat(32)+'.wav',length:3}))
 const a=setup(t,{analyze:async(id,extract)=>{
   assert.equal(extract,true);calls++
   return {samples,rows:['A','B','A','B'].map(speakerId=>({speakerId,text:'好'}))}
 },plan:()=>{const d=draft();for(const i of [1,3])d.groups[i].shots[0].speaker='孙女';return d}})
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const config={kind:'video',source:src.id,actors:[],defaultVoice:'source',auto:false,voiceConsent:true}
 await a.create('a','wan',config)
 let p=await a.state()
 assert.deepEqual(p.bindings.map(b=>b.voice),samples.map(s=>s.voice))
 const save=bindings=>a.call('save',{id:p.id,rev:p.rev,plan:p.plan,bindings})
 assert.match((await save(p.bindings.map(b=>({...b,voice:samples[0].voice})))).error,/重复/)
 assert.match((await save(p.bindings.map(b=>({...b,voice:'bad'})))).error,/无效/)
 assert.ok((await save(p.bindings.map((b,i)=>({...b,voice:samples[1-i].voice})))).ok)
 a.restart();p=await a.state()
 assert.ok((await a.call('generate',{id:p.id,rev:p.rev,trial:true})).ok)
 assert.deepEqual((await a.state()).clips.slice(0,2).map(x=>x.ref.audio[0]),[samples[1].voice,samples[0].voice])
 await a.create('a','wan',config);assert.equal(calls,1)
 assert.equal((await a.call('list',null,'b')).length,0)
})
test('无授权不提取，识别不确定暂停，选择自由生成后允许继续',async t=>{
 const a=setup(t,{analyze:async()=>({samples:[],rows:Array.from({length:4},()=>({text:'嗯',speakerId:'0',unknownSpeaker:true}))})})
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const pic=await a.call('upload?ext=jpg',Buffer.from([255,216,255,217]))
 const cfg={kind:'video',source:src.id,actors:[{name:'奶奶',image:pic.id,voiceMode:'source'}]}
 assert.match((await a.call('new',{...cfg,product:'摆件',productImage:pic.id,bgm:'none',provider:'seed',ratio:'9:16',res:'720p'})).error,/授权/)
 await a.create('a','seed',{...cfg,voiceConsent:true})
 const p=await a.state()
 assert.equal(p.phase,'待审稿')
 assert.equal(p.bindings[0].mode,'pending')
 assert.match((await a.call('generate',p)).error,/确认音色/)
 assert.ok((await a.call('save',{id:p.id,rev:p.rev,plan:p.plan,bindings:[{name:'奶奶',mode:'free'}]})).ok)
 assert.ok((await a.call('generate',await a.state())).ok)
 assert.deepEqual((await a.state()).clips[0].ref.audio,[])
})
test('原片真实切音，按人匹配，排除重叠、过短及静音',async t=>{
 const {samplesFor}=await import('./voices.mjs')
 const {execFileSync}=await import('node:child_process')
 const dir=mkdtempSync(join(tmpdir(),'voice-cut-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=id=>join(dir,id)
 const wav=file('input.wav')
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=f=310:d=3:r=24000','-f','lavfi','-i','sine=f=710:d=3:r=24000','-f','lavfi','-i','anullsrc=r=24000:cl=mono:d=4','-filter_complex','[0:a][1:a][2:a]concat=n=3:v=0:a=1',wav])
 const rows=[['a',0,2],['b',3,5],['c',6,9],['d',2,2.9],['e',0,1.9],['f',0,2]]
 const asRows=arr=>arr.map(([speakerId,start,end])=>({speakerId,start,end,text:speakerId}))
 const samples=await samplesFor(asRows(rows.slice(0,4)),wav,file)
 assert.deepEqual(samples.map(s=>s.speakerId),['a','b'])
 for(const [i,s] of samples.entries()){
   const pcm=execFileSync('ffmpeg',['-v','error','-i',file(s.voice),'-f','s16le','-'])
   let crossings=0
   for(let k=2;k<pcm.length;k+=2)if(pcm.readInt16LE(k-2)<=0&&pcm.readInt16LE(k)>0)crossings++
   assert.ok(Math.abs(crossings/s.length-[310,710][i])<1)
 }
 assert.deepEqual(await samplesFor(asRows(rows.slice(4)),wav,file),[])
})

test('默认480P，增强异常不重复生成，重启可续查，只有带原声的1080P进入交付',async t=>{
 const {execFileSync}=await import('node:child_process')
 const dir=mkdtempSync(join(tmpdir(),'drama-hd-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const make=(size,sound,rate=24)=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:r='+rate+':s='+size+':d=4',...(sound?['-f','lavfi','-i','sine=f=360:d=4','-c:a','aac']:[]),'-c:v','libx264','-threads','1','-f','mp4','-movflags','frag_keyframe+empty_moov','pipe:1'])
 const {checkSource}=await import('./enhance.mjs')
 const mismatch=join(dir,'mismatch.mp4')
 writeFileSync(mismatch,make('480x854',true,6))
 await assert.rejects(checkSource(mismatch,'9:16'),/音画时间/)
 const raw=make('480x854',true),cloud=make('1080x1920',false)
 let posts=0,uploads=0,captions=0,done=false
 const a=setup(t,{
   plan:()=>({groups:[draft().groups[0]]}),
   submit:async p=>{assert.equal(p.res,'480p');posts++;return 'generation'},
   poll:async()=>({url:'raw'}),
   download:async(url,path)=>writeFileSync(path,url==='raw'?raw:cloud),
   uploadSource:async path=>{assert.deepEqual(readFileSync(path),raw);return 'uri'},
   submitEnhance:async()=>{if(++uploads===1)throw Error('timeout');return 'second'},
   pollEnhance:async task=>task==='first'?{failed:true,message:'增强失败'}:done?{url:'hd'}:{},
   captions:async()=>{captions++;return [{text:'甲',start:0,end:1}]}
 })
 const wait=async status=>{
   for(let i=0;i<150;i++){
     const p=await a.state()
     if(p.clips[0].status===status)return p
     await new Promise(r=>setTimeout(r,20))
   }
   throw Error(JSON.stringify((await a.state()).clips))
 }
 await a.create('a','relay',{text:'甲',res:undefined})
 await a.tick();await a.tick();await wait('待增强')
 await a.tick();let p=await wait('增强结果未知')
 assert.equal(captions,0);assert.equal(p.clips[0].versions.length,0)
 a.restart();await a.tick()
 assert.equal(uploads,1)
 assert.ok((await a.call('deliver',p)).error)
 assert.ok((await a.call('resumeEnhance',{...p,index:0,task:'first'})).ok)
 await a.tick();p=await wait('增强失败')
 assert.ok((await a.call('resumeEnhance',{...p,index:0,confirmed:true})).ok)
 await a.tick();await wait('增强中');a.restart();await a.tick()
 assert.equal(captions,0);assert.equal(uploads,2)
 done=true;await a.tick();p=await wait('已完成')
 assert.equal(posts,1);assert.equal(uploads,2);assert.equal(captions,1)
 const v=p.clips[0].versions[0]
 assert.equal(v.enhanced,true)
 assert.equal(p.phase,'等待轻剪')
 assert.ok((await a.call('deliver',p)).error)
 assert.equal((await a.call('claim',{})).parts[0].id,v.id)
})
test('拒绝低清增强结果，横版编码偏差标准化并保留生成原声',async t=>{
 const {finishEnhance}=await import('./enhance.mjs')
 const {execFileSync}=await import('node:child_process')
 const dir=mkdtempSync(join(tmpdir(),'drama-hd-check-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const [src,cloud,out]=['src','hd','out'].map(s=>join(dir,s+'.mp4'))
 const make=(file,size,hz)=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:r=6:s='+size+':d=2','-f','lavfi','-i','sine=f='+hz+':d=2','-c:a','aac','-c:v','libx264','-threads','1',file])
 make(src,'854x480',310);make(cloud,'1918x1080',740)
 await assert.rejects(finishEnhance(src,src,out,'16:9'),/1080P/)
 await finishEnhance(src,cloud,out,'16:9')
 const audio=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-map','0:a:0','-c','copy','-f','adts','pipe:1'])
 assert.deepEqual(audio(src),audio(out))
})
test('LA 短暂查询异常退避后继续原任务，不丢队列、不重下单',async t=>{
 let posts=0
 const a=setup(t,{submit:async()=>String(++posts),poll:async(_p,id)=>{if(id==='1')throw Error('网络异常');return {status:'running'}}})
 await a.create('a','la',{res:'480p'})
 await a.tick();await a.tick()
 const p=await a.state()
 assert.equal(posts,4)
 assert.equal(p.clips[0].status,'查询暂停')
 assert.ok(p.clips[0].retryAt)
 assert.equal(p.auto,true)
 assert.equal(p.clips[2].status,'生成中')
 assert.ok((await a.call('resume',{...p,index:0})).ok)
 await a.tick()
 assert.equal(posts,4)
 assert.equal((await a.state()).clips[0].task,'1')
})

test('审稿冲突定位到段和镜头，拒绝保存，修正后只查一次，重启后生成复用',async t=>{
 let calls=0
 const a=setup(t,{review:async prompt=>{
   calls++
   const data=JSON.parse(prompt.split('\n').at(-1))
   assert.deepEqual(data.targets,[2])
   const shot=data.scenes[1].shots[0]
   return {results:[shot.action==='书桌'?{segment:2,shot:1,ok:false,reason:'书桌与床头柜不一致'}:{segment:2,ok:true}]}
 }})
 await a.create('a','relay',{auto:false})
 const p=await a.state(),shot=p.plan.groups[1].shots[0]
 shot.action='书桌';shot.text='放床头柜'
 const r=await a.call('save',p)
 assert.deepEqual(r.conflict,{segment:2,shot:1});assert.match(r.error,/床头柜/)
 assert.equal((await a.state()).plan.groups[1].shots[0].text,'乙')
 shot.action='床头柜'
 assert.ok((await a.call('save',p)).ok)
 a.restart()
 assert.ok((await a.call('generate',await a.state())).ok)
 assert.equal(calls,2)
})
test('旧项目已改台词、服务异常和空结果都不能绕过审核进入试生成',async t=>{
 let tries=0
 const a=setup(t,{review:async()=>{if(!tries++)throw Error('secret');return {results:[]}}})
 await a.create('a','relay',{auto:false})
 a.restart(p=>{p.plan.groups[0].shots[0].text='床头柜'})
 const p=await a.state()
 assert.match((await a.call('generate',{...p,trial:true})).error,/审核暂时不可用/)
 assert.match((await a.call('generate',p)).error,/不完整/)
 assert.ok((await a.state()).clips.every(x=>x.status==='待生成'))
})
test('单段重做先审后提交，改动作也触发，冲突不替换原版本',async t=>{
 const a=setup(t,{review:async()=>({results:[{segment:1,shot:1,ok:false,reason:'地点不一致'}]})})
 await a.create('a','relay',{auto:false});a.restart(p=>{p.clips[0].status='失败'})
 const p=await a.state(),group=p.plan.groups[0]
 group.shots[0].action='改到床头柜'
 assert.match((await a.call('redo',{id:p.id,index:0,rev:p.rev,group})).error,/地点不一致/)
 assert.equal((await a.state()).plan.groups[0].shots[0].action,'点头')
 assert.equal((await a.state()).clips[0].status,'失败')
})
test('审核仅用分镜文字及角色场景，编辑中并发生成被拒绝',async t=>{
 let finish,requests=0
 t.mock.method(globalThis,'fetch',async(url,o)=>{
   requests++
   assert.equal(url,'https://mock.invalid/chat/completions')
   const b=JSON.parse(o.body)
   assert.equal(b.response_format.type,'json_object')
   const content=b.messages[0].content
   assert.match(content,/床头柜/);assert.match(content,/书桌/)
   assert.doesNotMatch(content,/\.jpg|\.mp4/)
   await new Promise(resolve=>{finish=resolve})
   return Response.json({choices:[{message:{content:'{"results":[{"segment":1,"ok":true}]}'}}]})
 })
 const ops=providers({keys:{deepseekApiKey:'test'},deep:'https://mock.invalid'},'',null,()=>{})
 const a=setup(t,{review:ops.review})
 await a.create('a','relay',{auto:false})
 const p=await a.state()
 p.plan.groups[0].shots[0].action='展示书桌'
 p.plan.groups[0].shots[0].text='也能放床头柜'
 const saving=a.call('save',p)
 await flush()
 assert.match((await a.call('generate',p)).error,/处理中/)
 finish()
 assert.ok((await saving).ok)
 assert.equal(requests,1)
})

test('LA 双设备共用 5 个名额，增强不占生成名额，重启后按原任务补空位',async t=>{
 const attempts=new Set()
 let hd=0
 const a=setup(t,{
   submit:async(p,g,r,key)=>{assert.ok(!attempts.has(key));attempts.add(key);return String(attempts.size)},
   poll:async()=>({status:'running'}),
   uploadSource:async()=> 'source',submitEnhance:async()=>String(++hd),pollEnhance:async()=>({})
 },undefined,undefined,5)
 for(const owner of ['a','b'])await a.create(owner,'la',{res:'480p'})
 await a.tick();await a.tick()
 assert.equal(attempts.size,5)
 assert.equal((await a.state('a')).clips.filter(x=>x.status==='排队').length,3)
 a.restart(p=>{for(const x of p.clips.slice(0,3)){x.status='待增强';x.enhance={source:'a'.repeat(32)+'.mp4'}}})
 for(let n=0;n<8;n++)await a.tick()
 assert.equal(attempts.size,8)
 assert.equal(hd,2)
 const clips=[...(await a.state('a')).clips,...(await a.state('b')).clips]
 assert.equal(clips.filter(x=>x.status==='生成中').length,5)
 assert.equal(clips.filter(x=>x.status==='增强中').length,2)
 assert.equal(clips.filter(x=>x.status==='待增强').length,1)
})
test('LA 5 个未返回的请求不能重复提交，503 保留原名额并停止该项目',async t=>{
 const requests=[]
 const a=setup(t,{submit:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),poll:async()=>({status:'running'})},undefined,undefined,5)
 for(const owner of ['a','b'])await a.create(owner,'la',{res:'480p'})
 await a.tick();await a.tick();assert.equal(requests.length,5)
 requests[0].reject(Error('HTTP 503 media_processing_pending'))
 requests.slice(1).forEach((r,i)=>r.resolve(String(i+1)))
 await flush();await a.tick();assert.equal(requests.length,5)
 assert.equal((await a.state('b')).clips[0].status,'结果未知')
 assert.equal((await a.state('b')).phase,'已暂停')
})
test('LA 试前两段仍只提交两段',async t=>{
 let posts=0
 const a=setup(t,{submit:async()=>String(++posts),poll:async()=>({status:'running'})})
 await a.create('a','la',{res:'480p',auto:false})
 assert.ok((await a.call('generate',{...await a.state(),trial:true})).ok)
 await a.tick();await a.tick();assert.equal(posts,2)
})

test('奶奶和旁白误拆为两份原声：待审稿合并、撤销、重启和五段提交',async t=>{
 const samples=['a','b'].map(speakerId=>({speakerId,voice:speakerId.repeat(32)+'.wav',length:4.8}))
 let reviews=0
 const a=setup(t,{
   analyze:async()=>({samples,rows:['a','a','a','b','b'].map((speakerId,i)=>({speakerId,text:'第'+i+'句'}))}),
   plan:()=>({groups:[0,1,2,3,4].map(i=>({seconds:6,start:'坐',end:'笑',shots:[{action:i>=3?'展示商品':'对镜头说话',speaker:i>=3?'旁白':'奶奶',seconds:6,lines:[i]}]}))}),
   tone:async()=>({pitch:193,brightness:.2}),
   review:async prompt=>{
     reviews++
     if(prompt.startsWith('复核原片'))return {kind:'same',name:'奶奶'}
     return {results:JSON.parse(prompt.split('\n').at(-1)).targets.map(segment=>({segment,ok:true}))}
   }
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const pic=await a.call('upload?ext=jpg',Buffer.from([255,216,255,217]))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,actors:[{name:'奶奶',image:pic.id,voiceMode:'source'}],voiceConsent:true})
 let p=await a.state()
 assert.equal(p.phase,'待审稿')
 assert.equal(p.speakerReview.kind,'same')
 assert.equal(p.bindings.length,2)
 assert.match((await a.call('generate',p)).error,/独立旁白/)
 a.restart(x=>{delete x.speakerReview})
 p=await a.state()
 const merge=()=>a.call('save',{id:p.id,rev:p.rev,plan:p.plan,merge:{single:true,target:'奶奶'},bindings:p.bindings.slice(0,1)})
 assert.ok((await merge()).ok)
 p=await a.state()
 assert.equal(p.solo,'奶奶')
 assert.equal(p.bindings.length,1)
 assert.equal(p.plan.groups[4].shots[0].offscreen,true)
 assert.equal(p.plan.groups[0].shots[0].offscreen,undefined)
 assert.ok((await a.call('undoSpeaker',p)).ok)
 p=await a.state()
 assert.equal(p.bindings.length,2)
 assert.equal(p.plan.groups[4].shots[0].speaker,'旁白')
 assert.ok((await merge()).ok)
 a.restart()
 p=await a.state()
 assert.ok((await a.call('generate',p)).ok)
 p=await a.state()
 for(const clip of p.clips){
   assert.deepEqual(clip.ref.audio,[samples[0].voice])
   assert.match(clip.ref.prompt,/唯一说话人是奶奶/)
 }
 assert.match((await a.call('undoSpeaker',p)).error,/撤销/)
 assert.ok(reviews>=2)
})
test('新建单人连续口播：多声纹待手选，不按识别编号创建旁白',async t=>{
 const samples=['a','b'].map(speakerId=>({speakerId,voice:speakerId.repeat(32)+'.wav',length:4.8}))
 const a=setup(t,{
   analyze:async()=>({samples,rows:['a','a','b','b'].map(speakerId=>({speakerId,text:'讲述'}))}),
   plan:()=>{const d=draft();d.groups[3].shots[0].speaker='旁白';return d},
   review:async()=>({results:[1,2,3,4].map(segment=>({segment,ok:true}))})
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const pic=await a.call('upload?ext=jpg',Buffer.from([255,216,255,217]))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,actors:[{name:'奶奶',image:pic.id,voiceMode:'source'}],voiceConsent:true,soloTalk:true})
 const p=await a.state()
 assert.equal(p.solo,'奶奶')
 assert.deepEqual(p.bindings.map(b=>b.mode),['pending'])
 assert.equal(p.plan.groups[3].shots[0].offscreen,true)
 const body={id:p.id,rev:p.rev,plan:p.plan,bindings:[{name:'奶奶',mode:'source',voice:samples[1].voice}]}
 assert.ok((await a.call('save',body)).ok)
 assert.ok((await a.call('generate',await a.state())).ok)
 for(const x of (await a.state()).clips)assert.deepEqual(x.ref.audio,[samples[1].voice])
})
test('待审稿补图与合并旁白同时保存，保留原声，不改其他项目，不重新分析',async t=>{
 let analyses=0
 const samples=['a','b'].map(speakerId=>({speakerId,voice:speakerId.repeat(32)+'.wav',length:4.8}))
 const a=setup(t,{
   analyze:async()=>{analyses++;return {samples,rows:['a','a','b','b'].map(speakerId=>({speakerId,text:'讲述'}))}},
   plan:()=>{const d=draft();d.groups[0].shots[0].action='奶奶扶住摆台两侧边框';d.groups[2].shots[0].speaker=d.groups[3].shots[0].speaker='旁白';return d},
   review:async()=>({results:[1,2,3,4].map(segment=>({segment,ok:true}))})
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const photo=async (n,owner='a')=>(await a.call('upload?ext=jpg',Buffer.from([255,216,255,n,217]),owner)).id
 await a.create('a','wan',{kind:'video',source:src.id,auto:false,quality:true,actors:[],defaultVoice:'source',voiceConsent:true})
 const p=await a.state()
 assert.deepEqual(p.angleIssues,['','','',''])
 const side=await photo(1),back=await photo(2),image=await photo(3)
 const body={id:p.id,rev:p.rev,plan:p.plan,merge:{single:true,target:'奶奶'},bindings:p.bindings.slice(0,1),
   photos:{actors:[{name:'奶奶',image}],views:{side,back}}}
 assert.match((await a.call('save',{...body,photos:{views:{side:await photo(4,'b')}}})).error,/图片不可用/)
 assert.match((await a.call('save',{...body,photos:{views:{side:p.productImage}}})).error,/同一张/)
 assert.equal((await a.state()).actors.length,0)
 const res=await a.call('save',body)
 assert.ok(res.ok,res.error)
 a.restart()
 const q=await a.state()
 assert.equal(q.actors[0].image,image)
 assert.equal(q.solo,'奶奶')
 assert.equal(q.plan.warnings.length,0)
 assert.ok((await a.call('generate',q)).ok)
 for(const x of (await a.state()).clips){
   assert.deepEqual(x.ref.images,[p.productImage,side,back,image])
   assert.deepEqual(x.ref.audio,[samples[0].voice])
 }
 assert.equal(analyses,1)
})

test('视频成功后下载异常仍累计，重启后按任务去重，不泄露其他设备账目',async t=>{
 const events=[]
 let id=0
 const a=setup(t,{
   submit:async()=>String(++id),poll:async()=>({url:'https://test.invalid/video'}),
   download:async()=>{throw Error('下载异常')}
 },undefined,e=>{events.push(e);return {costCny:0.504}})
 await a.create('a','la',{res:'480p'})
 await a.tick();await a.tick()
 const p=await a.state()
 assert.ok(events.length>0)
 assert.ok(events.every(e=>e.meta.dramaProjectId===p.id))
 assert.equal(p.book,undefined)
 assert.equal(p.bill.total,Number((events.length*.504).toFixed(4)))
 assert.equal(p.bill.pending,true)
 assert.deepEqual(await a.call('list',null,'b'),[])
 const count=events.length
 a.restart(p=>{for(const clip of p.clips)if(clip.task)clip.status='生成中';else clip.status='待生成'})
 await a.tick()
 assert.equal(events.length,count)
 assert.equal((await a.state()).bill.total,p.bill.total)
})

test('审稿列出多段，单项修正不改原稿，忽略只允许本项目同一稿的已确认建议',async t=>{
 let calls=0
 const a=setup(t,{review:async prompt=>{
   const data=JSON.parse(prompt.split('\n').at(-1))
   if(data.editable)return {edits:[{segment:1,shot:1,action:'改为扶稳',speaker:'旁白',text:'不能改台词',seconds:12}]}
   calls++
   return {results:data.targets.map(segment=>({segment,shot:1,ok:false,kind:'continuity',reason:'请核对移动位置'}))}
 }})
 await a.create('a','relay',{auto:false})
 const p=await a.state()
 p.plan.groups[0].shots[0].action='移到书桌'
 p.plan.groups[1].shots[0].action='扶正摆台'
 const body={id:p.id,rev:p.rev,plan:p.plan}
 const r=await a.call('save',body)
 assert.equal(r.issues.length,2);assert.ok(r.reviewKey)
 const suggestion=await a.call('suggestEdits',{id:p.id,rev:p.rev,key:r.reviewKey,only:0})
 assert.deepEqual(suggestion.edits,[{id:'a0-0',before:'移到书桌',after:'改为扶稳'}])
 assert.equal((await a.state()).plan.groups[0].shots[0].action,'点头')
 assert.match((await a.call('save',{...body,approval:{key:r.reviewKey,ignore:[0]}})).error,/变化/)
 const approval={key:r.reviewKey,ignore:[0,1]}
 const other=structuredClone(body)
 other.plan.groups[0].shots[0].text='变更后不可绕过审核'
 assert.match((await a.call('save',{...other,approval})).error,/变化/)
 assert.ok((await a.call('save',{...body,approval})).ok)
 assert.equal(calls,1)
 const next=await a.state()
 assert.equal(next.plan.groups[0].shots[0].action,'移到书桌')
 assert.ok(next.clips.every(x=>x.status==='待生成'))
 assert.ok((await a.call('generate',{id:p.id,rev:next.rev,trial:true})).ok)
 assert.equal(calls,1)
})
test('生成时允许明确忽略创意建议，不可把试生成扩大为全片，不能重复下单',async t=>{
 const a=setup(t,{review:async()=>({results:[{segment:1,shot:1,ok:false,reason:'重复搬放'}]})})
 await a.create('a','relay',{auto:false})
 a.restart(p=>{p.plan.groups[0].shots[0].action='从床头柜搬到书桌'})
 const p=await a.state(),body={id:p.id,rev:p.rev,trial:true}
 const r=await a.call('generate',body)
 assert.ok(r.reviewKey)
 const approval={key:r.reviewKey,ignore:[0]}
 assert.match((await a.call('generate',{...body,trial:false,approval})).error,/变化/)
 assert.ok((await a.call('generate',{...body,approval})).ok)
 assert.ok((await a.call('generate',{...body,approval})).error)
 assert.equal((await a.state()).clips.filter(c=>c.status==='排队').length,2)
})

test('H3、LA 和 SD XX 共用十个并发名额，重启后保留规格且不重复提交',async t=>{
 const posts=[]
 const a=setup(t,{submit:async p=>String(posts.push([p.provider,p.res])),poll:async()=>({status:'running'})})
 await a.create('a','la',{res:'480p'})
 await a.create('b','h3',{res:'768p'})
 await a.create('c','sdxx',{res:'480p'})
 await a.tick();await a.tick()
 assert.ok(posts.some(([model,res])=>model==='sdxx'&&res==='480p'))
 assert.equal(posts.length,10)
 assert.ok(posts.some(([model,res])=>model==='h3'&&res==='768p'))
 assert.ok(posts.some(([model,res])=>model==='la'&&res==='480p'))
 a.restart();await a.tick()
 assert.equal(posts.length,10)
 assert.equal((await a.state('b')).res,'768p')
})

test('第三方限流降低共用名额，受理未知不重发，冷却后逐步恢复',async t=>{
 let now=Date.now(),posts=0
 t.mock.method(Date,'now',()=>now)
 const a=setup(t,{submit:async()=>{if(++posts===1)throw Object.assign(Error('busy'),{status:429});return String(posts)},poll:async()=>({status:'running'})})
 await a.create('a','la',{res:'480p'})
 await a.tick()
 const first=posts
 assert.equal((await a.state()).generationLimit,5)
 assert.equal((await a.state()).clips[0].status,'结果未知')
 await a.create('b','h3',{res:'1080p'})
 await a.tick();assert.equal(posts,first)
 now+=31000;await a.tick();assert.equal(posts,5)
 now+=61000;await a.tick();assert.equal(posts,6)
 assert.equal((await a.state()).clips[0].status,'结果未知')
})

test('轻剪可选进度只返回本设备的生成摘要，不占用交付任务',async t=>{
 const a=setup(t,{submit:async()=> '123',poll:async()=>({status:'running'})})
 await a.create('a','h3',{res:'1080p'})
 await a.tick()
 assert.deepEqual(await a.call('claim',{}),{})
 assert.deepEqual(await a.call('claim',{progressVersion:1},'b'),{})
 const {progress}=await a.call('claim',{progressVersion:1})
 assert.equal(progress.product,'摆件')
 assert.equal(progress.total,4)
 assert.equal(progress.done,0)
 assert.equal(progress.step,'生成与核对')
 assert.deepEqual(Object.keys(progress).sort(),['done','elapsed','product','step','total'])
})

test('原片造型全程复用、只改商品片段，未授权不可抽取',async t=>{
 const face='b'.repeat(32)+'.jpg',voice='c'.repeat(32)+'.wav'
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:['原话','安静独处','可以买红袜','新年快乐'].map(text=>({text,speakerId:'0'})),samples:[{speakerId:'0',voice,length:4}]}),
   guide:async()=>({zones:[{line:2,type:'product',span:'买红袜'}],uncertain:[],people:[{name:'奶奶',look:'酒红色盘扣上衣',times:[2]}]}),
   portrait:async()=>face,
   review:async()=>({ok:true,targetQuote:'摆台',edits:[]}),
   plan:p=>{p.learningInfo={exact:1};return {...draft(),patches:[{line:0,from:'原话',to:'乱改'},{line:2,from:'买红袜',to:'摆上摆台'}]}}
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const cfg={kind:'video',source:src.id,quality:true,actors:[],voiceConsent:true,defaultVoice:'source',auto:false,smartTransfer:true,sourceCast:true}
 await assert.rejects(a.create('a','wan',cfg),/形象/)
 await a.create('a','wan',{...cfg,portraitConsent:true})
 const p=await a.state()
 assert.equal(p.phase,'待审稿',p.error)
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),['原话','安静独处','可以摆上摆台','新年快乐'])
 assert.equal(p.actors[0].image,face)
 assert.equal(p.bindings[0].voice,voice)
 assert.equal(p.plan.patches.length,1)
 assert.equal(p.guide.missing.length,0)
 assert.ok(!p.plan.warnings.some(x=>x.includes('没有固定演员')))
})

test('原片选帧的同一参考和声音覆盖口播、特写与回镜，自动审核通过后排队',async t=>{
 const face='d'.repeat(32)+'.jpg',voice='e'.repeat(32)+'.wav'
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:['原话','安静独处','可以买红袜','新年快乐'].map((text,i)=>({text,speakerId:'0',start:i*4,end:i*4+3})),samples:[{speakerId:'0',voice,length:4}]}),
   guide:async()=>({zones:[{line:2,type:'product',span:'买红袜'}],uncertain:[],people:[{name:'奶奶',look:'酒红色盘扣上衣',times:[2]}]}),
   portrait:async()=>face,
   review:async prompt=>prompt.startsWith('商品转移独立复核')?{ok:true,targetQuote:'摆台',edits:[]}:({results:JSON.parse(prompt.split('\n').at(-1)).targets.map(segment=>({segment,ok:true}))}),
   plan:p=>{
     p.learningInfo={exact:1}
     const d=draft()
     Object.assign(d.groups[2].shots[0],{speaker:'旁白',action:'商品正面特写，无人入镜',offscreen:true})
     return {...d,patches:[{line:2,from:'买红袜',to:'摆上摆台'}]}
   }
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,actors:[],voiceConsent:true,portraitConsent:true,defaultVoice:'source',auto:true,smartTransfer:true,sourceCast:true})
 const p=await a.state()
 assert.equal(p.phase,'分段生成',JSON.stringify([p.error,p.plan?.warnings]))
 assert.equal(p.plan.groups[2].shots[0].speaker,'奶奶')
 assert.ok(p.clips.every(x=>x.ref.prompt.includes('酒红色盘扣上衣')))
 assert.ok(p.clips.every(x=>x.ref.images.includes(face)&&x.ref.audio[0]===voice))
})

for(const [provider,noFrame] of [['la',false],['sdxx',false],['h3',false],['h3',true]])test(noFrame?'自动场景截图不可用时不使用带遮挡的截图，按描述完成交付':provider+' 只审文案：原片取图、纠正分镜、重查画面、保留确认稿并自动交付，不重复提交',async t=>{
 const {execFileSync}=await import('node:child_process')
 const media=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=480x854:d=4:r=24','-f','lavfi','-i','sine=f=360:d=4','-c:a','aac','-c:v','libx264','-threads','1','-f','mp4','-movflags','frag_keyframe+empty_moov','pipe:1'])
 const hd=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=1080x1920:d=4:r=24','-c:v','libx264','-threads','1','-f','mp4','-movflags','frag_keyframe+empty_moov','pipe:1'])
 const lines=['三羊开泰摆台','放在书桌上']
 let checks=0,posts=0,judged=0,recognitions=0,framesChecked=0,recovered=false
 const a=setup(t,{
   analyze:async()=>({duration:4,rows:['三羊开泰摆台','放在床头柜上'].map((text,i)=>({text,start:i*2,end:i*2+1.9,speakerId:1}))}),
   checkRoomFrame:async()=>({clean:++framesChecked>1&&!noFrame,reason:'花字遮挡'}),
   plan:()=>({rooms:[{id:'A',name:'卧室',times:[1]}],groups:draft().groups.slice(0,2).map((g,i)=>({...g,room:'A',shots:[{...g.shots[0],action:i?'放在床头柜上':'正面展示'}]}))}),
   review:async prompt=>{
     if(prompt.startsWith('商品转移独立复核'))return {ok:true,targetQuote:'三羊开泰摆台',edits:[]}
     if(prompt.includes('分镜修订员'))return {edits:[{segment:2,shot:1,action:'放在书桌上',text:'绝不能替换用户台词'}]}
     return {results:[{segment:1,ok:true},++judged<=2?{segment:2,shot:1,ok:false,kind:'dialogue',reason:'位置不符',spoken:lines[1],visualQuote:'床头柜'}:{segment:2,ok:true}]}
   },
   submit:async(p,g)=>String(++posts),poll:async()=>({url:'test'}),
   uploadSource:async path=>path,submitEnhance:async path=>path,pollEnhance:async()=>({url:'hd'}),
   download:async(url,path)=>writeFileSync(path,url==='hd'?hd:media),
   checkFrames:async()=>{if(!checks++)throw Error('offline');return '商品边缘可能模糊'},
   captions:async id=>{
     if(posts>2){
       if(noFrame&&!recovered)throw Error('HTTP 503')
       if(noFrame)return [{text:lines[1],start:.1,end:3.8}]
       return [{text:'声音有差异',start:.1,end:3.8}]
     }
     if(!recognitions++){
       if(provider==='la')throw Error('HTTP 503')
       return []
     }
     const p=await a.state()
     const i=p.clips.findIndex(x=>x.versions.some(v=>v.id===id))
     return [{text:lines[i],start:.1,end:3.8}]
   }
 })
 const source=(await a.call('upload?ext=mp4',media)).id
 await a.create('a',provider,{source,kind:'video',quality:true,roomMode:'frame',visualCheck:true,res:provider!=='h3'?'480p':'1080p',auto:false})
 async function wait(phase){
   for(let i=0;i<250;i++){
     const p=await a.state()
     if(p.error||p.clips?.some(x=>x.issue))throw Error(p.error||p.clips.find(x=>x.issue).issue)
     if(!p.working&&p.phase===phase)return p
     await a.tick();await new Promise(r=>setTimeout(r,20))
   }
   const p=await a.state()
   throw Error(JSON.stringify([p.phase,p.clips?.map(x=>[x.status,x.versions[0]?.warning])]))
 }
 const p=await wait('待审稿')
 const body={id:p.id,rev:p.rev,lines,confirmed:true,cap:8}
 assert.equal((await a.call('quoteCopy',body)).seconds,8)
 assert.ok((await a.call('approveCopy',{...body,cap:7})).error)
 assert.equal(posts,0)
 assert.ok((await a.call('approveCopy',body)).ok)
 assert.ok((await a.call('approveCopy',body)).error)
 const done=await wait('等待轻剪')
 assert.equal(done.plan.groups[1].shots[0].action,'放在书桌上')
 assert.ok(done.clips.every(c=>!!c.versions[0].enhanced===(provider!=='h3')))
 assert.ok(done.clips.every(c=>!c.reviewReason&&c.versions[0].warning));assert.equal(posts,2);assert.equal(checks,3);assert.equal(recognitions,3);if(noFrame){
   assert.ok(framesChecked>0)
   assert.equal(done.rooms[0].skip,true)
   assert.ok(!done.rooms[0].image)
 }else{
   assert.equal(framesChecked,2)
   assert.notEqual(done.rooms[0].frameAt,1)
 }
 const job=await a.call('claim',{})
 assert.deepEqual(job.parts.map(x=>x.rows[0].text),lines)
 if(process.env.DRAMA_COMPOSE_TEST){
   const {compose}=await import(process.env.DRAMA_COMPOSE_TEST)
   for(const [i,part] of job.parts.entries())writeFileSync(join(a.root,i+'.mp4'),readFileSync(join(a.root,'drama-v1',part.id)))
   const out=await compose(job,{dir:a.root})
   assert.ok(readFileSync(out).length>1000)
 }
 assert.ok((await a.call('finish',{id:p.id,job:job.job,lease:job.lease,name:'test.mp4'})).ok)
 assert.equal((await a.state()).phase,'已交付')
 if(provider!=='h3')return
 a.restart(x=>{if(noFrame)delete x.outputs})
 const first=await a.state()
 assert.deepEqual(first.outputs.map(o=>o.versions),[[1,1]])
 const redo=await a.call('redo',{id:p.id,rev:first.rev,index:1,group:first.plan.groups[1]})
 assert.ok(redo.ok,JSON.stringify(redo))
 // A redo with a different transcript or an ASR outage must not silently ship.
 let held
 for(let j=0;j<160;j++){
   held=await a.state()
   if(held.error)break
   await a.tick();await new Promise(r=>setTimeout(r,20))
 }
 assert.match(held.error,/第 2 段语音待处理/)
 assert.equal(held.outputs.length,1)
 assert.ok(held.clips[1].reviewReason)
 assert.deepEqual(await a.call('claim',{}),{})
 assert.ok((await a.call('deliver',held)).error)
 if(noFrame){
   assert.ok((await a.call('select',{...held,index:1,version:1,accept:true})).error)
   recovered=true
   assert.ok((await a.call('inspect',{...held,index:1})).ok)
 }else{
   assert.ok((await a.call('select',{...held,index:1,version:1,accept:true})).ok)
   assert.ok((await a.call('deliver',await a.state())).ok)
 }
 const next=await wait('等待轻剪')
 assert.equal(posts,3)
 assert.equal(next.clips[1].reviewReason,'')
 assert.ok((await a.call('select',{id:p.id,rev:next.rev,index:1,version:0})).error)
 a.restart()
 const second=await a.call('claim',{})
 assert.notEqual(second.job,job.job)
 assert.equal(second.parts[0].id,job.parts[0].id)
 assert.notEqual(second.parts[1].id,job.parts[1].id)
 assert.equal(second.parts[1].rows[0].text,noFrame?lines[1]:'声音有差异')
 if(process.env.DRAMA_COMPOSE_TEST){
   const {compose}=await import(process.env.DRAMA_COMPOSE_TEST)
   for(const [i,part] of second.parts.entries())writeFileSync(join(a.root,i+'.mp4'),readFileSync(join(a.root,'drama-v1',part.id)))
   assert.ok(readFileSync(await compose(second,{dir:a.root})).length>1000)
 }
 const receipt={id:p.id,job:second.job,lease:second.lease,name:'test2.mp4'}
 assert.ok((await a.call('finish',receipt)).ok)
 assert.ok((await a.call('finish',receipt)).error)
 a.restart()
 assert.deepEqual((await a.state()).outputs.map(o=>[o.name,o.versions]),[['test.mp4',[1,1]],['test2.mp4',[1,2]]])
 assert.deepEqual(await a.call('claim',{}),{})
 if(noFrame){
   a.restart(x=>{
     x.delivery=null;x.phase='分段生成';x.autoCompose=true
     x.clips[1].status='核对中';delete x.clips[1].versions[1].rows
   })
   await wait('等待轻剪')
   assert.equal(posts,3)
   assert.equal((await a.call('claim',{})).parts[1].rows[0].text,lines[1])
 }
})

test('鸿运袜转三羊开泰：分镜已换、台词零替换时自动补改，仅重试文字，双重复核阻止旧品提交',async t=>{
 const original=['开头保留','五人要穿红','穿一双鸿运袜','七星连珠，脚踏七星']
 const target=['开头保留','家里添点红','摆上三羊开泰摆台','三只吉羊，寓意新春吉祥']
 let posts=0,plans=0,mode='bad'
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:original.map((text,i)=>({text,speakerId:0,start:i*4,end:i*4+3}))}),
   guide:async()=>({zones:[{line:2,type:'product',span:'鸿运袜'}],people:[],uncertain:[]}),
   plan:p=>{plans++;p.learningInfo={exact:3};return {...draft(),patches:[{line:2,from:'不存在的片段',to:'三羊开泰摆台'}]}},
   submit:async()=>{posts++;return 'unexpected'},
   review:async prompt=>{
     if(!prompt.startsWith('商品转移独立复核'))return {results:[1,2,3,4].map(segment=>({segment,ok:true}))}
     const {input}=JSON.parse(prompt.split('\n').at(-1))
     if(input[2].current===original[2])return {ok:false,edits:original.slice(1).map((from,i)=>({id:i+2,from,to:target[i+1]}))}
     return {ok:mode==='good',targetQuote:'三羊开泰摆台',edits:[]}
   }
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const cfg={kind:'video',source:src.id,quality:true,product:'三羊开泰摆台',auto:true,smartTransfer:true}
 await a.create('a','wan',cfg)
 let p=await a.state()
 assert.equal(p.phase,'待审稿',p.error)
 assert.equal(p.productCheck.failed,true)
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),original)
 assert.ok((await a.call('generate',{id:p.id,rev:p.rev})).error)
 await a.tick();assert.equal(posts,0)
 mode='good'
 assert.ok((await a.call('repairProduct',{id:p.id,rev:p.rev,confirmed:true})).ok)
 p=await a.state()
 assert.equal(p.phase,'待审稿',p.error)
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),target)
 assert.equal(plans,1);assert.equal(posts,0)
 await a.create('a','wan',cfg)
 p=await a.state()
 assert.equal(p.phase,'分段生成',JSON.stringify([p.error,p.plan.warnings]))
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),target)
 assert.ok(p.clips.every(x=>!/(鸿运袜|脚踏七星|穿红)/.test(x.ref.prompt)))
})

test('非精简模式也检查商品，误放行后自动重转，保留开场，提交前再查用户编辑',async t=>{
 const lines=['过年啦','属羊、扭牛的朋友','穿一双鸿运袜','脚踏七星']
 let calls=0,posts=0
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:lines.map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:0}))}),
   submit:async()=>{posts++;return 'bad'},
   review:async prompt=>{
     assert.ok(prompt.startsWith('商品转移独立复核'))
     calls++
     const {feedback,input}=JSON.parse(prompt.split('\n').at(-1))
     if(calls===2){
       assert.ok(feedback)
       return {ok:false,edits:[{id:3,from:lines[2],to:'摆上三羊开泰摆台'},{id:4,from:lines[3],to:'新春好彩头'}]}
     }
     return {ok:true,targetQuote:input[2].current,edits:[]}
   }
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,product:'三羊开泰摆台',auto:false,smartTransfer:false})
 const p=await a.state()
 assert.equal(calls,3)
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),['过年啦','属羊、属牛的朋友','摆上三羊开泰摆台','新春好彩头'])
 const bad=['过年啦','属羊、属牛的朋友','摆上三羊开泰摆台','脚踏七星']
 await a.call('approveCopy',{id:p.id,rev:p.rev,confirmed:true,lines:bad,cap:16})
 await a.tick()
 const next=await a.state()
 assert.equal(next.productCheck.failed,true)
 assert.equal(next.plan.groups[3].shots[0].text,bad[3])
 assert.equal(posts,0)
})

for(const silent of [true,false])test(silent?'有台词的 H3 视频无音轨时不能交付': '只审文案授权一次局部返工，保留原版并复核新版本，干净段不重生成',async t=>{
 const {execFileSync}=await import('node:child_process')
 const media=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=blue:s=180x320:d=4',...(silent?[]:['-f','lavfi','-i','sine=f=360:d=4','-c:a','aac']),'-c:v','libx264','-f','mp4','-movflags','frag_keyframe+empty_moov','pipe:1'])
 let directs=0
 const posts=[]
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:['三羊开泰摆台','摆在桌上','新年快乐','阖家幸福'].map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:0}))}),
   effects:async()=>[{style:'烟花',position:'顶部',start:0,end:4}],
   checkFrames:async(p,g)=>g===p.plan.groups[1]&&directs===0?'商品变形':'',
   direct:async()=>[[],directs++?[]:[{kind:'product',reason:'商品变形'}],[],[]],
   review:async prompt=>prompt.startsWith('商品转移独立复核')?{ok:true,targetQuote:'三羊开泰摆台',edits:[]}:({results:[1,2,3,4].map(segment=>({segment,ok:true}))}),
   submit:async(p,g,ref)=>{posts.push(ref.prompt);return String(posts.length)},poll:async()=>({url:'test'}),
   download:async(url,path)=>writeFileSync(path,media),
   captions:async id=>{
     const p=await a.state(),i=p.clips.findIndex(c=>c.versions.some(v=>v.id===id))
     return [{text:p.rows[i].text,start:.1,end:3.6}]
   }
 })
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','h3',{source,product:'三羊开泰摆台',kind:'video',quality:true,visualCheck:true,director:true,keepEffects:true,res:'1080p',auto:false})
 const p=await a.state()
 assert.ok((await a.call('approveCopy',{id:p.id,rev:p.rev,lines:p.rows.map(r=>r.text),confirmed:true,cap:16,allowOneRedo:true})).ok)
 for(let n=0;n<200;n++){await a.tick();await new Promise(r=>setTimeout(r,15));if((await a.state()).phase===(silent?'已暂停':'等待轻剪'))break}
 const done=await a.state()
 if(silent){
   assert.equal(done.phase,'已暂停')
   assert.ok(done.clips.some(c=>c.issue?.includes('没有音轨')))
   assert.equal(directs,0)
   return
 }
 assert.equal(done.phase,'等待轻剪',JSON.stringify([done.error,done.directorResult,done.clips.map(c=>[c.status,c.issue])]))
 assert.equal(posts.length,5)
 assert.match(posts[0],/无字烟花/)
 assert.match(posts[4],/本次修正/)
 assert.deepEqual(done.clips.map(c=>c.versions.length),[1,2,1,1])
 assert.equal(done.clips[1].selected,1)
 assert.equal(directs,2)
})

test('原片人物图首次失败，旧待审任务自动补选，保留文案且未绑定前不下单',async t=>{
 const face='d'.repeat(32)+'.jpg'
 let ok=false,posts=0,plans=0
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:['三羊开泰摆台','摆在桌上','新年快乐','阖家幸福'].map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:0}))}),
   guide:async()=>({people:[{name:'奶奶',times:[2]}],zones:[],uncertain:[]}),
   plan:()=>{plans++;return draft()},
   portrait:async()=>ok?face:null,
   review:async prompt=>prompt.startsWith('商品转移独立复核')?{ok:true,targetQuote:'三羊开泰摆台',edits:[]}:({results:[1,2,3,4].map(segment=>({segment,ok:true}))}),
   submit:async()=>String(++posts)
 })
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','wan',{source,kind:'video',actors:[],product:'三羊开泰摆台',quality:true,soloTalk:true,portraitConsent:true,sourceCast:true,auto:false})
 let p=await a.state()
 assert.equal(p.actors.length,0)
 const lines=['三羊开泰摆台','摆在桌上','新春快乐','阖家幸福']
 const approve=()=>a.call('approveCopy',{id:p.id,rev:p.rev,confirmed:true,cap:16,lines})
 assert.ok((await approve()).ok)
 p=await a.state()
 assert.match(p.error,/未选到清晰/)
 assert.equal(p.plan.groups[2].shots[0].text,lines[2])
 assert.equal(posts,0)
 a.restart(x=>{delete x.portraitIssue})
 ok=true
 assert.ok((await approve()).ok)
 p=await a.state()
 assert.equal(p.phase,'分段生成',p.error)
 assert.equal(p.actors[0].name,'主讲人')
 assert.ok(p.clips.every(c=>c.ref.images.includes(face)))
 assert.equal(plans,1)
})

test('旧任务商品核对误报，人工放行绑定本稿，保留分镜审核且不重复提交',async t=>{
 const lines=['过年啦','有人说要穿红','三羊开泰摆台','新年快乐']
 let audits=0
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:lines.map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:0}))}),
   review:async prompt=>{
     if(prompt.startsWith('商品转移独立复核'))return {ok:false,edits:[]}
     audits++
     return {results:[1,2,3,4].map(segment=>({segment,ok:true}))}
   }
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,product:'三羊开泰摆台',auto:false,smartTransfer:false})
 a.restart(p=>{p.productCheck={failed:true};p.error='第4句仍有原商品、用法或图案。商品文案未通过核对'})
 const p=await a.state()
 const body={id:p.id,rev:p.rev,lines,confirmed:true,cap:16,manualProduct:true}
 assert.ok((await a.call('approveCopy',body)).error)
 body.manualKey=(await a.call('quoteCopy',body)).manualKey
 assert.ok(body.manualKey)
 assert.ok((await a.call('approveCopy',{...body,lines:[...lines.slice(0,3),'改过了']})).error)
 assert.ok((await a.call('approveCopy',{...body,cap:8})).error)
 assert.ok((await a.call('approveCopy',body)).ok)
 const done=await a.state()
 assert.equal(done.phase,'分段生成',done.error)
 assert.equal(done.productCheck.manual,true)
 assert.deepEqual(done.plan.groups.map(g=>g.shots[0].text),lines)
 assert.equal(audits,1)
 assert.ok((await a.call('approveCopy',body)).error)
})

test('选帧超时自动缩图重试，历史人物照随确认稿绑定，拒绝跨设备素材',async t=>{
 const lines=['三羊开泰摆台','摆在桌上','新春快乐','阖家幸福']
 const attempts=[]
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:lines.map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:0}))}),
   guide:async()=>({people:[{name:'奶奶',times:[2]}],zones:[],uncertain:[]}),
   portrait:async(p,c)=>{
     attempts.push(c)
     throw Object.assign(Error('视觉识别超时'),{portraitStep:'视觉识别'})
   },
   review:async prompt=>prompt.startsWith('商品转移独立复核')?{ok:true,targetQuote:'三羊开泰摆台',edits:[]}:({results:[1,2,3,4].map(segment=>({segment,ok:true}))})
 })
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','wan',{source,kind:'video',actors:[],product:'三羊开泰摆台',quality:true,soloTalk:true,portraitConsent:true,sourceCast:true,auto:false})
 const p=await a.state()
 assert.match(p.portraitIssue,/视觉识别超时/)
 assert.equal(attempts.length,2)
 assert.ok(attempts[1].compact&&attempts[1].times.length<=2)
 const submit=async owner=>{
   const image=(await a.call('upload?ext=jpg',Buffer.from([255,216,255,218,255,217]),owner)).id
   return a.call('approveCopy',{id:p.id,rev:p.rev,confirmed:true,cap:16,lines,portraits:[{name:'主讲人',image}]})
 }
 assert.ok((await submit('b')).error)
 assert.ok((await submit('a')).ok)
 const next=await a.state()
 assert.equal(next.phase,'分段生成',next.error)
 assert.ok(next.clips.every(c=>c.ref.images.includes(next.actors[0].image)))
 assert.equal(next.portraitIssue,undefined)
 assert.equal(attempts.length,2)
})

for(const auto of [false,true])test('人物选图失败后'+(auto?'已授权全自动按描述生成':'原任务确认文案后按描述生成')+'，不循环选图，保留声音与文案',async t=>{
 const lines=['三羊开泰摆台','摆在桌上','新春快乐','阖家幸福']
 let picks=0,checks=0
 const voice='b'.repeat(32)+'.wav'
 const a=setup(t,{
   analyze:async()=>({duration:16,rows:lines.map((text,i)=>({text,start:i*4,end:i*4+3,speakerId:'0'})),samples:[{voice,length:4,speakerId:'0'}]}),
   guide:async()=>({people:[{name:'奶奶',look:'酒红色盘扣上衣',times:[2]}],zones:[],uncertain:[]}),
   portrait:async()=>{picks++;return null},
   review:async prompt=>{
     if(prompt.startsWith('商品转移独立复核')){checks++;return {ok:true,targetQuote:lines[0],edits:[]}}
     return {results:[1,2,3,4].map(segment=>({segment,ok:true}))}
   }
 })
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','wan',{source,kind:'video',quality:true,product:lines[0],actors:[],voiceConsent:true,defaultVoice:'source',sourceCast:true,portraitConsent:true,smartTransfer:true,auto,useDescription:auto})
 let p=await a.state()
 const initial=picks
 assert.ok(initial>0)
 assert.ok(p.timing.steps.some(x=>x.unsuccessful&&x.end))
 if(!auto){
   assert.equal(p.phase,'待审稿')
   const approve=()=>a.call('approveCopy',{id:p.id,rev:p.rev,lines,confirmed:true,cap:16,useDescription:true})
   const old={id:p.id,rev:p.rev,lines,confirmed:true,cap:16}
   assert.ok((await a.call('approveCopy',old)).ok)
   p=await a.state()
   assert.equal(p.phase,'待审稿')
   assert.equal(picks,initial)
   assert.ok((await approve()).ok)
   assert.ok((await approve()).error)
   p=await a.state()
 }
 assert.equal(p.phase,'分段生成',JSON.stringify([p.error,p.plan?.warnings]))
 assert.deepEqual(p.descriptionRoles,['奶奶'])
 assert.equal(picks,initial)
 assert.equal(checks,1)
 assert.ok(p.clips.every(x=>x.ref.prompt.includes('酒红色盘扣上衣')&&x.ref.audio[0]===voice))
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),lines)
})

test('第2段超过15秒，报价不改原稿，确认后自动扩容排队且不漏发续段',async t=>{
 const lines=['甲','新年好，'.repeat(27),'丙','丁']
 const a=setup(t,{review:async()=>({results:Array.from({length:5},(_,i)=>({segment:i+1,ok:true}))})})
 await a.create('a','h3',{auto:false,quality:true,res:'1080p'})
 a.restart(p=>{
   p.adaptive=true;p.plan.layout={mainCount:4,max:15,style:'talk'}
   p.allowedSeconds=Array.from({length:12},(_,i)=>i+4);p.segmentMax=15
 })
 const p=await a.state()
 const body={id:p.id,rev:p.rev,confirmed:true,lines}
 const quote=await a.call('quoteCopy',body)
 assert.equal(quote.segments,5,JSON.stringify(quote))
 assert.equal((await a.state()).clips.length,4)
 assert.ok((await a.call('approveCopy',{...body,cap:quote.seconds-1})).error)
 assert.ok((await a.call('approveCopy',{...body,cap:quote.seconds})).ok)
 const ready=await a.state()
 assert.equal(ready.phase,'分段生成',ready.error)
 assert.equal(ready.clips.length,5)
 assert.ok(ready.clips.every(c=>c.status==='排队'))
 assert.equal(ready.plan.groups.flatMap(g=>g.shots).map(s=>s.text).join(''),lines.join(''))
})

for(const choice of ['奶奶','旁白',undefined,'高级设置'])test('审稿处理不确定的旁白，使用已确认音色：'+(choice??'旧页面'),async t=>{
 const samples=['a','b'].map(speakerId=>({speakerId,voice:speakerId.repeat(32)+'.wav',length:4.8}))
 const lines=['第一句','第二句','第三句','这个摆件']
 const a=setup(t,{
   analyze:async()=>({samples,rows:lines.map((text,i)=>({speakerId:i<2?'a':'b',text}))}),
   plan:()=>{const d=draft();for(const g of d.groups.slice(2))Object.assign(g.shots[0],{speaker:'旁白',action:'商品正面特写，无人入镜'});return d},
   review:async prompt=>prompt.startsWith('商品转移独立复核')?{ok:true,targetQuote:'摆件',edits:[]}:prompt.startsWith('复核原片')?{kind:'uncertain'}:{results:[1,2,3,4].map(segment=>({segment,ok:true}))}
 })
 const src=await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))
 const pic=await a.call('upload?ext=jpg',Buffer.from([255,216,255,217]))
 await a.create('a','wan',{kind:'video',source:src.id,quality:true,actors:[{name:'奶奶',image:pic.id,voiceMode:'source'}],voiceConsent:true,auto:false})
 let p=await a.state()
 assert.equal(p.speakerReview?.kind,'uncertain')
 const body={id:p.id,rev:p.rev,confirmed:true,cap:16,narratorChoice:choice,lines}
 if(choice==='高级设置'){
   const old='旁白身份存疑，请在高级设置核对说话人'
   a.restart(x=>{x.error=old})
   assert.equal((await a.state()).error,old)
   assert.ok((await a.call('generate',body)).error)
   assert.equal((await a.state()).error,old)
   const result=await a.call('generate',{...body,confirmNarrator:true})
   assert.ok(result.ok,result.error)
   p=await a.state()
   assert.equal(p.phase,'分段生成')
   assert.equal(p.speakerReview.kind,'separate')
   assert.equal(p.error,'')
   assert.ok(!p.plan.warnings.some(w=>w.includes('检测到主讲和旁白')))
   assert.equal(p.clips[2].ref.audio[0],samples[1].voice)
   a.restart(x=>{x.error=old})
   assert.equal((await a.state()).error,'')
   a.restart(x=>{x.error='交付异常'})
   assert.equal((await a.state()).error,'交付异常')
   return
 }
 assert.ok((await a.call('approveCopy',body)).ok)
 p=await a.state()
 assert.equal(p.phase,'分段生成',p.error)
 assert.deepEqual(p.plan.groups.map(g=>g.shots[0].text),lines)
 assert.equal(p.plan.groups[2].shots[0].speaker,choice??'旁白')
 assert.equal(p.clips[0].ref.audio[0],samples[0].voice)
 if(!choice)assert.equal(p.bindings.length,2)
 assert.equal(p.clips[2].ref.audio[0],samples[choice==='奶奶'?0:1].voice)
 if(choice==='奶奶')assert.ok(p.plan.groups[2].shots[0].offscreen)
})
test('视觉分析失败重启后复用已完成的分离和逐字稿',async t=>{
 let separated=0,resumed=0
 const a=setup(t,{analyze:async(id,extract,onStage,saved,checkpoint)=>{
   if(!saved){
     separated++
     checkpoint({duration:16,rows:['甲','乙','丙','丁'].map(text=>({text}))})
     throw Error('视觉超时')
   }
   resumed++
   return {...saved,visual:'ok'}
 }})
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','wan',{kind:'video',source,auto:false})
 const p=await a.state()
 assert.equal(p.phase,'分析中断')
 a.restart()
 await a.call('retryAnalysis',p)
 assert.equal((await a.state()).phase,'待审稿')
 assert.equal(separated,1)
 assert.equal(resumed,1)
})
test('纯旁白无需模型人声，混合段保留现场对白，历史重配不再提交视频且保留旧版',async t=>{
 const {execFileSync}=await import('node:child_process')
 const media=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=240x420:d=4:r=12','-c:v','libx264','-threads','1','-f','mp4','-movflags','frag_keyframe+empty_moov','pipe:1'])
 let posts=0,repairs=0,attempts=0
 const a=setup(t,{
   submit:async(p,g,r)=>{posts++;assert.equal(r.dubMode,'pure');assert.deepEqual(r.audio,[]);return 'remote'},
   poll:async()=>({url:'video'}),download:async(url,path)=>writeFileSync(path,media),
   repair:async(p,ref,v,id,track)=>{
     assert.equal(ref.voice,'b'.repeat(32)+'.wav')
     repairs++
     assert.equal(track.windows[0].text,'新年快乐')
     assert.equal(track.windows[0].start,track.pure?0:1)
     writeFileSync(join(a.root,'drama-v1',id),media)
   },
   captions:async()=>{attempts++;return repairs===1?[{text:'新年快乐',start:.2,end:3}]:
   [{text:'开场',start:.1,end:.9},{text:'新年快乐',start:1.1,end:2.85},{text:'结束',start:3.1,end:3.9}]}
 })
 await a.create('a','h3',{res:'1080p',auto:false})
 a.restart(p=>{
   const voice='b'.repeat(32)+'.wav'
   Object.assign(p,{kind:'video',quality:true,speechFlow:true,uniformNarrator:true,dubMixed:true,voiceConsent:true,extract:true,
     bindings:[{name:'旁白',mode:'source',voice,length:4}],samples:[{voice}],rows:[{text:'新年快乐'}]})
   p.plan.groups=p.plan.groups.slice(0,1);p.clips=p.clips.slice(0,1)
   const g=p.plan.groups[0]
   Object.assign(g.shots[0],{speaker:'旁白',text:'新年快乐',lines:[0]})
   p.clips[0].status='排队'
   p.clips[0].ref={dubMode:'pure',audio:[],images:[],prompt:'无台词'}
   p.phase='分段生成';p.autoCompose=true
 })
 for(let n=0;n<120;n++){
   const s=await a.state()
   if(s.phase==='等待轻剪'||s.error||s.clips[0].issue)break
   await a.tick();await new Promise(r=>setTimeout(r,15))
 }
 const ready=await a.state()
 assert.equal(ready.phase,'等待轻剪',ready.error||ready.clips[0].issue)
 assert.equal(ready.clips[0].selected,1)
 assert.equal(ready.clips[0].versions[1].dubbed,'pure')
 assert.equal(attempts,1)
 const job=await a.call('claim',{})
 assert.equal(job.parts[0].rows[0].text,'新年快乐')
 await a.call('finish',{id:ready.id,job:job.job,lease:job.lease,name:'test.mp4'})
 a.restart(p=>{
   const clip=p.clips[0],v=clip.versions[clip.selected]
   v.group.shots=['开场','新年快乐','结束'].map((text,i)=>({seconds:i===1?2:1,speaker:i===1?'旁白':'甲',text}))
   delete v.dubbed;delete v.dubRequired
   v.rows=[{text:'开场',start:.1,end:.9},{text:'多余乱说',start:1.1,end:2.85},{text:'结束',start:3.1,end:3.9}]
   p.plan.groups[0]=v.group
 })
 const current=await a.state()
 assert.ok(current.clips[0].canDub)
 assert.ok((await a.call('redub',current)).error)
 assert.ok((await a.call('redub',{...current,confirmed:true})).ok)
 const updated=await a.state()
 assert.equal(updated.clips[0].versions[2]?.dubbed,'mixed',updated.error)
 assert.equal(updated.outputs.length,1)
 assert.equal(updated.phase,'分段生成')
 assert.equal(posts,1);assert.equal(repairs,2)
 assert.ok((await a.call('redub',{...updated,confirmed:true})).error)
})

test('同设备同角度商品缓存跨任务及重启，换图、换角度、换设备重新识别',async t=>{
 let calls=0
 const mock={productVersion:'v1',productView:async()=>String(++calls)}
 const a=setup(t,mock)
 await a.create()
 a.restart()
 await a.create()
 assert.equal(calls,1)
 await a.create('b')
 assert.equal(calls,2)
 const {id}=await a.call('upload?ext=jpg',Buffer.from([255,216,255,1,217]))
 await a.create('a','relay',{views:{side:id}})
 assert.equal(calls,3)
 await a.create('a','relay',{views:{back:id}})
 assert.equal(calls,4)
})

test('原片与商品、装饰与切入点同时开始，分镜读取完整结果',async t=>{
 const seen=[]
 const a=setup(t,{
   analyze:async()=>{seen.push('原片');await flush();seen.push('原片结束');return {duration:16,rows:['甲','乙','丙','丁'].map((text,i)=>({text,start:i*4,end:i*4+3}))}},
   productView:async()=>{seen.push('商品');return '正面金边'},
   effects:async()=>{seen.push('装饰');await flush();seen.push('装饰结束');return []},
   guide:async()=>{seen.push('切入');return {zones:[],people:[],missing:[],uncertain:[]}},
   plan:p=>{seen.push(p.productView);return draft()}
 })
 const source=(await a.call('upload?ext=mp4',Buffer.from('1234ftyp0000'))).id
 await a.create('a','relay',{source,kind:'video',quality:true,smartTransfer:true,keepEffects:true,auto:false})
 for(let n=0;n<10&&!seen.includes('正面金边');n++)await flush()
 assert.deepEqual(seen,['原片','商品','原片结束','装饰','切入','装饰结束','正面金边'])
})
