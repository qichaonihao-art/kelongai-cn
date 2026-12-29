import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {voiceRoute,fitWindows,safeCuts} from './voice-route.mjs'
import {muxNarration} from './voice-check.mjs'
import {probe} from './providers.mjs'
import {prepare} from './plan.mjs'
import {speechHold} from './captions.mjs'
const p={kind:'video',quality:true,provider:'h3',extract:true,speechFlow:true,voiceConsent:true,uniformNarrator:true,dubMixed:true,
 product:'摆件',productImage:'a.jpg',actors:[],facts:'20×25公分，可以摆放在玄关书桌床头柜',cast:'男',bindings:['甲','旁白'].map((name,i)=>({name,mode:'source',voice:i+'.wav',length:4})),samples:[{voice:'0.wav'},{voice:'1.wav'}]}
const shot=(speaker,text,offscreen=false)=>({speaker,text,offscreen,seconds:1,action:'正面展示'})
const g={start:'开头',end:'结束',seconds:4,shots:[shot('甲','开场'),shot('旁白','第一句。'),shot('旁白','第二句。'),shot('甲','收尾',true)]}
test('分配声音时只去掉独立旁白，人物离镜仍按姓名绑定，不向视频模型传旁白原声或营销资料',()=>{
 const route=voiceRoute(p,g)
 assert.deepEqual(route.windows,[{start:1,end:3,text:'第一句。第二句。'}])
 assert.equal(route.pure,false)
 for(const key of ['voiceConsent','extract','uniformNarrator','dubMixed'])assert.equal(voiceRoute({...p,[key]:false},g),null)
 assert.equal(voiceRoute({...p,solo:'甲'},g),null)
 const mixed=prepare(p,g)
 assert.deepEqual(mixed.audio,['0.wav'])
 assert.match(mixed.prompt,/开场.*\n.*\n.*\n.*收尾/)
 assert.doesNotMatch(mixed.prompt,/第一句|第二句|玄关书桌床头柜/)
 const pure=prepare(p,{...g,shots:g.shots.slice(1,3)})
 assert.equal(pure.dubMode,'pure')
 assert.deepEqual(pure.audio,[])
 assert.doesNotMatch(pure.prompt,/第一句|第二句/)
 assert.deepEqual(prepare({...p,uniformNarrator:false},g).audio,['0.wav','1.wav'])
 assert.equal(safeCuts([{start:.1,end:1.3}],route.windows),false)
 assert.equal(safeCuts([{start:.1,end:.95},{start:3.1,end:3.9}],route.windows),true)
 assert.throws(()=>fitWindows(route,1.1))
})
test('诊断包九段超量台词全部拦截，字幕编辑不能掩盖跑稿',()=>{
 for(const [n,m] of [[59,94],[22,38],[39,56],[32,45],[20,32],[23,36],[14,23],[28,55],[44,61]]){
   const text='甲'.repeat(n)
   assert.ok(speechHold(p,{group:{shots:[{text}]},rows:[{text:text+'乙'.repeat(m-n)}],customRows:[{text}]}))
 }
})
test('真实 FFmpeg 混合段前后对白不动、中间换声，纯画面无音轨可配音，视频流不重编码',async t=>{
 const root=mkdtempSync(join(tmpdir(),'dub-mix-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const f=name=>join(root,name+'.mp4')
 const ff=(...args)=>execFileSync('ffmpeg',['-v','error',...args],{maxBuffer:4e6})
 ff('-f','lavfi','-i','testsrc2=s=240x320:d=4:r=12','-f','lavfi','-i','sine=f=350:d=4','-c:v','libx264','-c:a','aac',f('src'))
 ff('-i',f('src'),'-an','-c:v','copy',f('silent'))
 const synth=async()=>ff('-f','lavfi','-i','sine=f=900:d=1.8','-ar','24000','-f','wav','pipe:1')
 const hash=id=>ff('-i',f(id),'-map','0:v','-c','copy','-f','hash','-').toString()
 // Decode once from the beginning. AAC seek preroll and near-zero noise
 // can produce false zero crossings, so measure both test tones directly.
 const verify=(id,pure,offset=0)=>{
   const b=ff('-i',f(id),'-vn','-ar','16000','-ac','1','-f','s16le','-')
   for(const [t,hz] of [[.2,pure?0:350],[1.6,900],[3.25,pure?0:350]]){
     const start=Math.round((offset+t)*16000),n=6400
     assert.ok(b.length>=2*(start+n))
     const samples=Array.from({length:n},(_,i)=>b.readInt16LE(2*(start+i)))
     const rms=Math.sqrt(samples.reduce((s,x)=>s+x*x,0)/n)
     if(!hz){assert.ok(rms<10,id+' expected silence at '+t+' RMS '+rms);continue}
     const amplitude=freq=>{
       let a=0,c=0
       for(const [i,x] of samples.entries()){
         const angle=2*Math.PI*freq*i/16000
         a+=Math.sin(angle)*x;c+=Math.cos(angle)*x
       }
       return 2*Math.hypot(a,c)/n
     }
     const wanted=amplitude(hz),other=amplitude(hz===350?900:350)
     assert.ok(wanted>200&&wanted>other*20,id+' at '+t+' expected '+hz+' Hz, amplitudes '+wanted+' vs '+other)
   }
 }
 for(const pure of [false,true]){
   const id=pure?'pure':'mixed'
   await muxNarration(f(pure?'silent':'src'),f(id),4,{windows:voiceRoute(p,g).windows,pure},synth,probe)
   assert.equal(hash(id),hash('src'))
   assert.ok(Math.abs(await probe(f(id))-4)<.05)
   verify(id,pure)
 }
 if(process.env.DRAMA_COMPOSE_TEST){
   const {compose}=await import(process.env.DRAMA_COMPOSE_TEST)
   copyFileSync(f('mixed'),f('0'));copyFileSync(f('pure'),f('1'))
   const parts=[0,1].map(()=>({seconds:4,rows:[{start:1.1,end:2.9,text:'中间旁白'}]}))
   const result=await compose({parts,sub:true},{dir:root})
   assert.ok(Math.abs(await probe(result)-8)<.15)
   verify('render',false);verify('render',true,4)
 }
 await assert.rejects(muxNarration(f('src'),f('long'),4,{windows:[{start:0,end:1,text:'太长'}],pure:true},synth,probe),/无法自然读完/)
})
test('付费纠偏仅限明确授权的单次严重口播偏差，旁白、空识别和已返工项目不再次下单',async()=>{
 const {speechRetry}=await import('./captions.mjs')
 const v={group:{shots:[shot('甲','这是确认的口播')],seconds:6},rows:[{text:'额外的摆放介绍这是确认的口播'}]}
 const project={...p,copyRun:true,auto:true,redoSeconds:6,allowSpeechRedo:true,clips:[{versions:[v],selected:0}]}
 const retry=speechRetry(project)
 assert.equal(retry.i,0)
 for(const change of [{redoUsed:retry},{auto:false},{allowSpeechRedo:false},{redoSeconds:4}])assert.equal(speechRetry({...project,...change}),undefined)
 v.dubRequired=true
 assert.equal(speechRetry(project),undefined)
 delete v.dubRequired
 v.rows=[]
 assert.equal(speechRetry(project),undefined)
})
