import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectSpeech,deliveryReview,speechRetry} from './captions.mjs'
import {fitSpeech,context} from './continuity.mjs'
import {uniformVoice} from './voice-check.mjs'
import {prepare,validate,shotOffscreen} from './plan.mjs'
test('尺寸同义口播保留原时间和文案，颠倒长宽、单位数值或小数点仍提示',async()=>{
 const p={kind:'video',quality:true,sub:true}
 for(const [expected,text,ok] of [
  ['20×25公分','二十乘二十五厘米',true],['20cm×25cm','20乘以25公分',true],
  ['20×25公分','25乘以20公分',false],['20×25公分','20乘以25毫米',false],
  ['20×25公分','2.0×25公分',false],['20×25公分','20乘以26公分',false]
 ]){
   const group={shots:[{text:expected}]},v={group,rows:[{text,start:.2,end:2}]}
   await inspectSpeech(p,group,v,{})
   assert.equal(!v.warning,ok,text)
   assert.equal(!deliveryReview(p,v).block,ok,text)
   assert.deepEqual(v.rows,[{text,start:.2,end:2}])
   assert.equal(group.shots[0].text,expected)
 }
})
test('只压缩有余量的未标时间单镜，不改变文案或插镜',()=>{
 const p={kind:'video',duration:15,rows:[{text:'甲'},{text:'乙'}],allowedSeconds:[8,9,10]}
 const draft={groups:[0,1].map(i=>({seconds:10,shots:[{seconds:10,lines:[i],action:i?'第9秒转身':'看镜头'}]}))}
 const saved=structuredClone(draft)
 fitSpeech(p,draft)
 assert.deepEqual(draft.groups.map(g=>g.seconds),[8,10])
 assert.deepEqual(draft.groups[0].shots[0].lines,[0])
 assert.equal(draft.groups[0].shots[0].seconds,8)
 saved.inserts=[{at:2}]
 fitSpeech(p,saved)
 assert.deepEqual(saved.groups.map(g=>g.seconds),[10,10])
 // Fast speaker (57 chars in 10s): must not inflate 10s -> 14s, and should trim 14s -> 11s
 const fastText='穿金戴银都不如在家放一个金山弥勒摆件家中放弥勒是古人的智慧明年就是红羊年了你把它放家里放一段时间你就得后悔后悔没早点摆'
 const fastP={kind:'video',duration:10,rows:[{text:fastText,start:0,end:10}],allowedSeconds:[4,5,6,7,8,9,10,11,12,13,14,15]}
 const fast10={groups:[{seconds:10,shots:[{seconds:10,lines:[0],action:'约5秒切特写'}]}]}
 fitSpeech(fastP,fast10)
 assert.equal(fast10.groups[0].seconds,10)
 const fast14={groups:[{seconds:14,shots:[{seconds:14,lines:[0],action:'约5秒切特写'}]}]}
 fitSpeech(fastP,fast14)
 assert.equal(fast14.groups[0].seconds,11)
})
test('仅明确授权的纯旁白可固定重配，离镜本人、混讲、缺原声均不触发',()=>{
 const p={uniformNarrator:true,extract:true,voiceConsent:true},ref={name:'旁白',mode:'source',voice:'sample.wav'}
 const narrator={speaker:'旁白'},host={speaker:'甲',offscreen:true}
 assert.equal(uniformVoice(p,[narrator],ref),true)
 for(const key of Object.keys(p))assert.equal(uniformVoice({...p,[key]:false},[narrator],ref),false)
 for(const shots of [[host],[host,narrator],[]])assert.equal(uniformVoice(p,shots,ref),false)
 assert.equal(uniformVoice(p,[narrator],{...ref,voice:''}),false)
})

test('按镜按需传人物图，纯商品特写不硬塞房间全景图，我手中这款空镜给提醒',()=>{
 const p={
   kind:'video',provider:'h3',quality:true,speechFlow:true,roomMode:'auto',
   product:'金山弥勒摆件',productImage:'prod.jpg',facts:'20厘米乘以25厘米，木质',
   rows:[{text:'穿金戴银都不如放摆件',start:0,end:4},{text:'我手中这款20×25公分',start:4,end:8}],
   actors:[{name:'左侧老年男性主讲人',image:'oldman.jpg',frameRef:true}],
   bindings:[{name:'左侧老年男性主讲人',mode:'source',voice:'v1.wav',length:4},{name:'旁白',mode:'source',voice:'v2.wav',length:4}],
   samples:[{voice:'v1.wav'},{voice:'v2.wav'}],
   rooms:[{id:'A',name:'会客室',description:'中式圆桌暖光',image:'roomA.jpg',audited:'roomA.jpg'},{id:'B',name:'茶几',description:'客厅木茶几',image:'roomB.jpg',audited:'roomB.jpg'}]
 }
 const plan=validate(p,{groups:[
   {room:'A',seconds:5,start:'左侧老年男性主讲人扶摆件',end:'摆件放稳',shots:[{seconds:5,speaker:'左侧老年男性主讲人',lines:[0],action:'中景介绍，约2秒切特写再切回'}]},
   {room:'B',seconds:5,start:'茶几上的摆件特写',end:'光线扫过',shots:[{seconds:5,speaker:'旁白',lines:[1],action:'商品正面大特写微距扫光展示细节'}]}
 ]})
 assert.ok(plan.warnings.some(w=>w.includes('我手中这款')))
 const seg1=prepare(p,plan.groups[0])
 assert.ok(seg1.images.includes('oldman.jpg'))
 assert.ok(seg1.images.includes('roomA.jpg'))
 assert.match(seg1.prompt,/切商品特写时说话人不停顿/)
 const seg2=prepare(p,plan.groups[1])
 assert.equal(seg2.images.includes('oldman.jpg'),false)
 assert.equal(seg2.images.includes('roomB.jpg'),false)
 assert.match(seg2.prompt,/纯商品大特写镜头/)
})

test('纯画外音特写自动识别为离镜、避免同景重复前段动作，且口播纠偏精准提示开头或结尾加词',()=>{
 const segOnCam={room:'A',start:'木桌后主讲人端坐',end:'主讲人微微前倾',shots:[{seconds:8,speaker:'主讲人',text:'开场一句。',action:'平视中景，主讲人端坐居中正对镜头，嘴唇随讲述自然张合'}]}
 const segMixed={room:'A',start:'桌面近景，主讲人画外音延续',end:'摆台特写',shots:[{seconds:12,speaker:'主讲人',text:'一个三羊开泰摆台。',action:'桌面正面近景起，主讲人画外音延续；约第3秒切回木桌后平视中景，主讲人正对镜头讲述'}]}
 const segProduct={room:'A',start:'桌面正面特写，主讲人画外音延续',end:'背面特写，画外音保持',shots:[{seconds:9,speaker:'主讲人',text:'得按老讲究来。',action:'桌面正面特写起，主讲人画外音持续；约第4秒切至背面特写，主讲人画外音延续'}]}
 const segBed={room:'B',start:'卧室床边，主讲人低头看摆台，画外音延续',end:'镜头停在床头柜摆台近景，画外音保持',shots:[{seconds:10,speaker:'主讲人',text:'拿回家稳稳摆在桌面。',action:'卧室平视中景起，主讲人站在床边低头看摆台，主讲人画外音持续'}]}

 assert.equal(shotOffscreen(segOnCam,segOnCam.shots[0]),false)
 assert.equal(shotOffscreen(segMixed,segMixed.shots[0]),false)
 assert.equal(shotOffscreen(segProduct,segProduct.shots[0]),true)
 assert.equal(shotOffscreen(segBed,segBed.shots[0]),true)

 const p={
   kind:'video',provider:'h3',quality:true,speechFlow:true,roomMode:'auto',
   product:'三羊开泰摆台',productImage:'prod.jpg',facts:'25厘米乘以20厘米，木质',
   actors:[{name:'主讲人',image:'host.jpg',frameRef:true}],
   bindings:[{name:'主讲人',mode:'source',voice:'v1.wav',length:4}],
   samples:[{voice:'v1.wav'}],
   rooms:[
     {id:'A',name:'靠窗室内桌前',description:'木桌窗花',image:'rA.jpg',audited:'rA.jpg'},
     {id:'B',name:'卧室',description:'床头柜',image:'rB.jpg',audited:'rB.jpg'},
   ],
   plan:{groups:[segOnCam,segMixed,segProduct,segBed]},
 }

 // Same room/scene does not duplicate 160-char prev action alongside 承接上一段结束状态
 const ctxMixed=context(p,segMixed).join('\n')
 assert.match(ctxMixed,/承接上一段结束状态/)
 assert.doesNotMatch(ctxMixed,/前段动作仅供衔接/)

 // Pure offscreen product closeup emits offscreen narration wording rather than lip-sync wording
 const refProduct=prepare(p,segProduct)
 assert.match(refProduct.prompt,/主讲人本人离镜继续讲，画内人物闭口/)
 assert.doesNotMatch(refProduct.prompt,/入镜时同步口型/)
 assert.match(refProduct.prompt,/本段全程画外音且画内人物闭口/)

 // speechRetry detects 3-char leading ad-lib and builds targeted opening correction
 const expected='一个三羊开泰摆台家里有属牛的老人会早早催着摆一个'
 const leadRetry=speechRetry({
   kind:'video',quality:true,provider:'h3',auto:true,copyRun:true,allowSpeechRedo:true,redoSeconds:12,
   clips:[{selected:0,versions:[{group:{seconds:12,shots:[{speaker:'主讲人',text:expected}]},rows:[{text:'就是买'+expected}]}]}],
 })
 assert.equal(leadRetry?.i,0)
 assert.match(leadRetry?.correction||'',/开头多加了多余词句/)
 assert.match(leadRetry?.correction||'',/一个三羊开泰/)

 // speechRetry detects trailing ad-lib and builds targeted ending correction
 const tailRetry=speechRetry({
   kind:'video',quality:true,provider:'h3',auto:true,copyRun:true,allowSpeechRedo:true,redoSeconds:12,
   clips:[{selected:0,versions:[{group:{seconds:12,shots:[{speaker:'主讲人',text:expected}]},rows:[{text:expected+'真的特别好'}]}]}],
 })
 assert.equal(tailRetry?.i,0)
 assert.match(tailRetry?.correction||'',/结尾多加了多余词句/)
})
