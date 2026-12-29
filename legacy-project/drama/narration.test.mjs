import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spoken,cleanAction} from './narration.mjs'
import {inspectSpeech} from './captions.mjs'
import {prepare} from './plan.mjs'
test('只读出明确时间，保留其他数字和时长',()=>{
 assert.equal(spoken('从2月4日的946开始，至1146结束'),'从二月四日的九点四十六分开始，至十一点四十六分结束')
 assert.equal(spoken('从2027开始'),'从2027开始')
 assert.equal(spoken('09:05至11：00'),'九点零五分至十一点整')
 assert.equal(spoken('946件，1146元，25×20，15分钟，12:00:03'),'946件，1146元，25×20，15分钟，12:00:03')
})
test('H3台词只发声，商品印字和原稿保留',()=>{
 const p={provider:'h3',productImage:'p.jpg',product:'摆台',actors:[{name:'A',image:'p.jpg',voice:'a.wav',length:4}]}
 const g={shots:[{speaker:'A',action:'顶部字幕“新年”，展示商品印字',text:'本命年9:46',seconds:5}]}
 const result=prepare(p,g)
 assert.match(result.prompt,/九点四十六分/);assert.match(result.prompt,/第0帧/);assert.match(result.prompt,/命字清晰/)
 assert.doesNotMatch(result.prompt,/新年/);assert.match(result.prompt,/商品印字/)
 assert.deepEqual(result.images,['p.jpg']);assert.deepEqual(result.audio,['a.wav'])
 assert.equal(g.shots[0].text,'本命年9:46')
 assert.equal(cleanAction('展示摆台文字三羊开泰'),'展示摆台文字三羊开泰')
})
test('逐位念时间时不自动把实说改成正确稿',async()=>{
 const v={rows:[{text:'946开始'}]}
 await inspectSpeech({sub:true},{shots:[{text:'9:46开始'}]},v,{})
 assert.match(v.warning,/时间/)
})

test('实物印章与屏幕叠字分离，主镜、重做与独立插镜都保护商品',()=>{
 for(const provider of ['h3','la'])for(const quality of [true,false])for(const at of [undefined,0]){
   const p={provider,quality,productImage:'front.jpg',product:'摆台',facts:'左侧笑迎百福和红印章',actors:[],
     rooms:[{id:'A',name:'茶室',image:'room.jpg',audited:'room.jpg',frameAt:12}]}
   const g={at,room:'A',shots:[{action:'切回中景，展示商品',seconds:5}]}
   const {prompt,images}=prepare(p,g)
   assert.deepEqual(images,['front.jpg','room.jpg'])
   assert.match(prompt,/左侧笑迎百福和红印章/)
   assert.match(prompt,/仅远处背景可虚化/)
   assert.match(prompt,/印字、印章、图案及图中面孔均属实物/)
   assert.doesNotMatch(prompt,/忽略所有参考图|严禁生成任何内嵌文字|画面严禁出现任何内嵌文字|贴纸、红印章/)
 }
})
