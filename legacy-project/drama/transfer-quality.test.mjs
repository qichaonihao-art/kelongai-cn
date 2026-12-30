import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectSpeech,deliveryReview} from './captions.mjs'
import {fitSpeech} from './continuity.mjs'
import {uniformVoice} from './voice-check.mjs'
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
