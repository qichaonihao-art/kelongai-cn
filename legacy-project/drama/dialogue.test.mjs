import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange} from './strategy.mjs'
import {validate,prepare,instructions} from './plan.mjs'
import {cleanTakes,matchVoices} from './voices.mjs'
import {approvedCopy} from './copy-review.mjs'
import {checkTurns} from './dialogue-check.mjs'
import {speechHold} from './captions.mjs'
import {portraitChoices} from './transfer-guide.mjs'
import {measureTone} from './voice-check.mjs'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

function fixture(names=['妈妈','女儿','妈妈'],lengths=[5,4,5]){
 const order=[...new Set(names)]
 let time=0
 const rows=names.map((name,i)=>{
   const start=time
   time+=lengths[i]
   return {text:['放在哪？','就摆在书桌上。','好。','好。'][i],speakerId:String(order.indexOf(name)),start,end:time-.2}
 })
 const p={quality:true,kind:'video',adaptive:true,extract:true,speechFlow:true,provider:'h3',segmentMax:15,
  duration:time,productImage:'front.jpg',product:'摆台',views:{},rows,
  actors:order.filter(name=>name!=='旁白').map(name=>({name,image:name+'.jpg'})),
  samples:order.map((name,i)=>({speakerId:String(i),voice:name+'.wav',length:3}))}
 const shots=names.map((speaker,i)=>({lines:[i],speaker,seconds:lengths[i],action:speaker+'看向对方'}))
 const draft={strategy:'dialogue',groups:[{start:'妈妈居左',end:'两人微笑',seconds:time,shots}]}
 function plan(){
   p.plan=validate(p,arrange(p,draft))
   p.bindings=matchVoices(p)
   return p.plan.groups
 }
 return {p,draft,plan,shots}
}
test('多人长问答按轮次拆开，保留时长、原始音色、说话人及改稿顺序',()=>{
 const {p,plan}=fixture()
 const groups=plan()
 assert.deepEqual(groups.map(g=>g.seconds),[5,4,5])
 assert.equal(p.plan.billable,14)
 assert.deepEqual(groups.map(g=>prepare(p,g).audio),[['妈妈.wav'],['女儿.wav'],['妈妈.wav']])
 assert.match(instructions(p),/原片各轮发言范围/)
 const lines=['摆哪里？','放在书桌上。','好啊。']
 const revised=approvedCopy(p,lines,14)
 assert.deepEqual(revised.groups.flatMap(g=>g.shots.map(s=>s.text)),lines)
 assert.deepEqual(revised.groups.flatMap(g=>g.shots.map(s=>s.speaker)),['妈妈','女儿','妈妈'])
})
test('短问答与离镜反打留在原段，按姓名分配参考，不重复附上同一声音',()=>{
 const {p,plan,shots}=fixture(undefined,[2,3,2])
 shots[1].offscreen=true
 const [g]=plan()
 const ref=prepare(p,g)
 assert.deepEqual(ref.audio,['妈妈.wav','女儿.wav'])
 assert.match(ref.prompt,/女儿本人离镜继续讲/)
 assert.match(ref.prompt,/听者只以眼神/)
 assert.equal(g.shots.length,3)
})
test('同场已分好的不同发言人不重新合并，连续交接与不可选的秒数不强拆',()=>{
 const {draft,plan,shots,p}=fixture(['甲','乙'],[5,5])
 shots[0].action='把商品递给乙'
 assert.equal(plan().length,1)
 shots[0].action='微笑'
 p.allowedSeconds=[10]
 assert.equal(plan().length,1)
 delete p.allowedSeconds
 draft.groups=shots.map(s=>({...draft.groups[0],seconds:5,shots:[s]}))
 assert.equal(plan().length,2)
})
test('三人快问快答绑定三份独立声音，不擅自复用或把反应镜头当旁白',()=>{
 const {plan,p}=fixture(['甲','乙','丙'],[2,3,2])
 const [g]=plan()
 assert.deepEqual(prepare(p,g).audio,['甲.wav','乙.wav','丙.wav'])
 assert.equal(p.plan.layout.style,'drama')
 p.bindings[2].voice=p.bindings[0].voice
 assert.throws(()=>prepare(p,g),/同一份参考/)
})
test('对话加独立旁白按原身份保留，单人口播与旁白保持原有策略',()=>{
 const {plan,p}=fixture(['甲','乙','旁白'],[2,3,2])
 const [g]=plan()
 assert.deepEqual(prepare(p,g).audio,['甲.wav','乙.wav','旁白.wav'])
 const duo=fixture(['甲','旁白'],[5,5])
 assert.equal(duo.plan().length,1)
 assert.doesNotMatch(prepare(duo.p,duo.p.plan.groups[0]).prompt,/多人对白按时间轴/)
})
test('原片交叠只截取隔离干净的时段，取图避开另一发言人',()=>{
 const {p,plan}=fixture(['甲','乙'],[4,4])
 p.rows[0].end=5
 plan()
 const takes=cleanTakes(p.rows)
 assert.equal(takes.get('0')[0].end,3.88)
 assert.equal(takes.get('1')[0].start,5.12)
 p.guide={people:[{name:'甲',times:[4.5,2]}]}
 assert.ok(portraitChoices(p,'甲').flatMap(x=>x.times).every(t=>t<4))
 assert.equal(cleanTakes([{speakerId:0,start:0,end:2},{speakerId:1,start:0,end:2}]).size,0)
})
test('逐轮比对只看本段编号和原始样本，识别分句和数字重排不误报，疑似互换仅提示',async()=>{
 const {p,plan}=fixture(undefined,[2,3,2])
 const [g]=plan()
 const rows=p.rows.map(r=>({...r,speakerId:r.speakerId==='0'?'9':'8'}))
 rows.splice(1,1,{...rows[1],text:'就摆在',end:3},{...rows[1],text:'书桌上。',start:3})
 const v={id:'clip',seconds:7,group:g,rows}
 const a={pitch:240,brightness:2},b={pitch:110,brightness:.5}
 const ops={tone:(id,start)=>id==='妈妈.wav'?a:id==='女儿.wav'?b:start===2?b:a}
 await checkTurns(p,g,v,ops)
 assert.equal(v.dialogue.compared,3)
 assert.equal(v.dialogue.note,undefined)
 rows[1].speakerId=rows[2].speakerId='9'
 await checkTurns(p,g,v,{tone:(id,start)=>id==='clip'?start===2?a:b:ops.tone(id)})
 assert.equal(v.dialogue.suspect,3)
 assert.match(v.dialogue.note,/同一声音/)
 assert.ok(!speechHold(p,v))
})
test('重复短句按位置核对，缺失编号、跨角色合句、文案差异不臆测声线',async()=>{
 const {p,plan}=fixture(['甲','乙','甲','乙'],[2,2,2,2])
 const split=plan()
 assert.deepEqual(split.map(g=>g.seconds),[4,4])
 for(const [i,group] of split.entries()){
   const clip={seconds:4,rows:p.rows.slice(i*2,i*2+2).map(r=>({...r,start:r.start-i*4,end:r.end-i*4}))}
   await checkTurns(p,group,clip,{})
   assert.equal(clip.dialogue.aligned,2)
   assert.equal(clip.dialogue.note,undefined)
 }
 p.allowedSeconds=[8]
 const [g]=plan()
 const v={seconds:8,rows:p.rows.map(r=>({...r,unknownSpeaker:true}))}
 await checkTurns(p,g,v,{})
 assert.equal(v.dialogue.known,0)
 assert.equal(v.dialogue.aligned,4)
 v.rows.splice(2,2,{text:'好，好。',start:4,end:7.9})
 await checkTurns(p,g,v,{})
 assert.equal(v.dialogue.aligned,2)
 v.rows[0].text='不一样'
 await checkTurns(p,g,v,{})
 assert.equal(v.dialogue.aligned,0)
 assert.equal(v.dialogue.note,undefined)
})
test('真实 FFmpeg 分时测量只读取本轮声音',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'turn-audio-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const path=join(dir,'two.wav')
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=f=125:d=2','-f','lavfi','-i','sine=f=250:d=2','-filter_complex','[0:a][1:a]concat=n=2:v=0:a=1',path])
 for(const [start,pitch] of [[0,125],[2,250]])assert.ok(Math.abs((await measureTone(path,start,start+1.8)).pitch-pitch)<5)
})
test('反打切换第一发言人后，角色与原始音色编号仍一一对应',()=>{
 const {p,plan}=fixture(['甲','乙','乙','甲'],[2,2,2,2])
 const groups=plan()
 const first=groups[0]
 const reverse={...first,shots:[...first.shots].reverse()}
 assert.deepEqual(prepare(p,reverse).audio,prepare(p,first).audio)
 assert.match(prepare(p,reverse).prompt,/音频1仅参考甲/)
 assert.match(prepare(p,reverse).prompt,/音频2仅参考乙/)
})
