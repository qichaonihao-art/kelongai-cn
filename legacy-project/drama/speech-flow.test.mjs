import {test} from 'node:test'
import assert from 'node:assert/strict'
import {arrange} from './strategy.mjs'
import {prepare,validate,instructions} from './plan.mjs'
import {matchVoices} from './voices.mjs'
import {checkPauses} from './speech-flow.mjs'
import {inspectSpeech} from './captions.mjs'

function project(ids){
 return {speechFlow:true,quality:true,kind:'video',adaptive:true,segmentMax:30,extract:true,defaultVoice:'free',
   actors:['A','B'].map(name=>({name,image:name+'.jpg',voiceMode:'source'})),
   rows:ids.map((speakerId,i)=>({speakerId,start:i*3,end:i*3+2.9,text:'这是第'+i+'句话'})),
   samples:[...new Set(ids)].map(speakerId=>({speakerId,voice:speakerId+'.wav',length:3}))}
}
const shot=(speaker,i)=>({speaker,seconds:3,lines:[i],action:'自然讲话'})
const group=shots=>({shots,seconds:shots.reduce((t,s)=>t+s.seconds,0),start:'站立',end:'微笑'})
function plan(p,groups){
 p.plan=validate(p,arrange(p,{strategy:'scenes',groups}))
 p.bindings=matchVoices(p)
 return p.plan.groups
}
test('单人跨场景与多人同框仍锁定原声，独立旁白单独绑定，重做不读取成片',()=>{
 const p=project(['a','b','a','n'])
 const [one,two]=plan(p,[group([shot('A',0),shot('B',1)]),group([shot('旁白',2),shot('旁白',3)])])
 assert.equal(two.shots[0].speaker,'A')
 assert.ok(two.shots[0].offscreen)
 assert.equal(two.shots[1].speaker,'旁白')
 p.clips=[{versions:[{id:'previous.mp4'}]}]
 for(const g of [one,two,one,two])assert.deepEqual(prepare(p,g).audio,g===one?['a.wav','b.wav']:['a.wav','n.wav'])
 p.bindings[0].voice='previous.mp4'
 assert.throws(()=>prepare(p,one),/原片声音缺失/)
})
test('中途特写共同计时，保留原片有意停顿',()=>{
 for(const pause of [false,true]){
   const p=project(['a','a'])
   if(pause)p.rows[1].start+=2
   const [g]=plan(p,[group([shot('A',0),{action:'摆台特写',seconds:2,lines:[]},shot('A',1)])])
   assert.equal(g.shots.length,pause?3:2)
   assert.equal(p.plan.billable,8)
   assert.match(prepare(p,g).prompt,/摆台特写/)
   assert.equal(prepare(p,g).prompt.includes('无台词'),pause)
   assert.doesNotMatch(instructions(p),/单独输出顶层 inserts/)
 }
})
test('跨段和段内断声标出秒数，重复核验不重复提示',()=>{
 const p=project(['a','a','a','a'])
 const gs=plan(p,[group([shot('A',0),shot('A',1)]),group([shot('A',2),shot('A',3)])])
 p.clips=gs.map(group=>({selected:0,status:'已完成',versions:[{seconds:6,group,rows:[{start:1,end:2},{start:4,end:5}]}]}))
 const v=p.clips[1].versions[0]
 checkPauses(p);checkPauses(p)
 assert.match(v.warning,/接上段停了2.0秒/)
 assert.equal(v.warning.split('段内').length,2)
})
test('同音词严格对照审定稿，只动字幕，不掩盖实说缺字',async()=>{
 const p={speechFlow:true,sub:true},g={shots:[{text:'2027丁未羊年，三羊开泰'}]}
 const v={rows:[{text:'2027定位羊年'},{text:'三阳开泰'}]}
 await inspectSpeech(p,g,v,{})
 assert.equal(v.edits.length,2);assert.equal(v.warning,'');assert.ok(v.applyEdits)
 assert.equal(v.rows[0].text,'2027定位羊年')
 v.rows[1].text='三阳开'
 await inspectSpeech(p,g,v,{})
 assert.match(v.warning,/差异/)
})
test('独立特写并回同场景，异地特写不强并，改名不能丢失绑定',()=>{
 for(const room of ['bed','desk']){
   const p=project(['a','a'])
   const detail={...group([{action:'商品特写',lines:[],seconds:4}]),room,scene:'detail'}
   const side=i=>({...group([{...shot('A',i),seconds:6}]),room:'bed'})
   const groups=plan(p,[side(0),detail,side(1)])
   assert.equal(groups.length,room==='bed'?2:3)
   assert.equal(p.plan.billable,16)
   if(room==='desk')assert.match(p.plan.warnings.join(''),/无声画面/)
   groups[0].shots[0].speaker='旁白'
   assert.throws(()=>prepare(p,groups[0]),/没有对应/)
 }
})
test('ASR管时间+审定稿管文字：同音/近音含百字自动对齐，原稿定位羊年告警，漏词提示',async()=>{
 const p={speechFlow:true,sub:true},g={shots:[{text:'老话说三羊开泰摆台面，家人幸福过羊年'}]}
 const v={rows:[{start:0,end:2.4,text:'老话说三阳开泰百田面',words:[{text:'老话说',begin_time:0,end_time:600},{text:'三阳开泰',begin_time:600,end_time:1500},{text:'百田面',begin_time:1500,end_time:2400}]},{start:2.5,end:4.5,text:'家人幸福过羊年'}]}
 await inspectSpeech(p,g,v,{})
 assert.equal(v.warning,'')
 assert.equal(v.applyEdits,true)
 assert.equal(v.rows[0].text,'老话说三阳开泰百田面')
 assert.equal(v.approvedRows[0].text,'老话说三羊开泰摆台面')
 assert.equal(v.approvedRows[0].words[2].text,'摆台面')
 assert.equal(v.approvedRows[0].words[2].begin_time,1500)
 const v2={rows:[{text:'2027定位羊年'}]}
 await inspectSpeech(p,{shots:[{text:'2027定位羊年'}]},v2,{})
 assert.match(v2.warning,/丁未羊年/)
 const proj=project(['a'])
 proj.rows[0].text='摆在家里上面'
 proj.rooms=[{id:'A',name:'卧室',description:'暖光',image:'frame-1',frameAt:1.2}]
 const gs=plan(proj,[{...group([{...shot('A',0),seconds:6}]),room:'A'}])
 assert.match(proj.plan.warnings.join(''),/在家里上面/)
 const prompt=prepare(proj,gs[0]).prompt
 assert.match(prompt,/后期叠加层禁止添加字幕/)
 assert.match(prompt,/底座与支架结构全片保持唯一/)
 assert.match(prompt,/禁止裁切额头/)
})
test('动态生僻字读音提示按段命中，年份与汉字间仅在视频提示词加轻停顿',()=>{
 const proj=project(['a','a'])
 proj.rows[0].text='2027丁未羊年备好貔貅摆件'
 proj.rows[1].text='2027年祝您顺心'
 proj.bindings=[{name:'A',mode:'auto'}]
 proj.plan=validate(proj,{
   pronunciations:[{term:'丁未',reading:'dīng wèi'},{term:'貔貅',reading:'pí xiū'},{term:'',reading:'bad'}],
   groups:[{...group([{...shot('A',0),seconds:6}]),room:'A'},{...group([{...shot('A',1),seconds:6}]),room:'A'}]
 })
 assert.equal(proj.plan.pronunciations.length,2)
 const p0=prepare(proj,proj.plan.groups[0]).prompt
 const p1=prepare(proj,proj.plan.groups[1]).prompt
 assert.equal(proj.plan.groups[0].shots[0].text,'2027丁未羊年备好貔貅摆件')
 assert.match(p0,/2027，丁未羊年/)
 assert.match(p0,/“丁未”读作 dīng wèi；“貔貅”读作 pí xiū/)
 assert.match(p1,/2027年祝您顺心/)
 assert.doesNotMatch(p1,/重点读音清晰/)
})

test('跨段意外复读和无声给出提示，正常重复与替换成功后清除提示',()=>{
 const clip=(text,actual,i)=>({status:'已完成',selected:0,versions:[{seconds:5,rows:[{text:actual,start:0,end:4.7}],group:{shots:[{speaker:'奶奶',text,lines:[i]}]}}]})
 const p={speechFlow:true,rows:[{end:4},{start:4}],clips:[clip('给家里添喜气','给家里添喜气',0),clip('新年好彩头','给家里添喜气，新年好彩头',1)]}
 const v=p.clips[1].versions[0]
 checkPauses(p)
 assert.match(v.warning,/重复/)
 v.group.shots[0].text=v.rows[0].text
 checkPauses(p)
 assert.equal(v.warning,'')
 v.rows=[]
 checkPauses(p)
 assert.match(v.warning,/未识别到人声/)
})
