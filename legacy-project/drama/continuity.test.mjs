import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange} from './strategy.mjs'
import {prepare,validate} from './plan.mjs'
import {matchVoices} from './voices.mjs'
import {deviation,profile} from './voice-check.mjs'
import {reviewEdits} from './consistency.mjs'
function fixture(){
 const p={quality:true,kind:'video',extract:true,defaultVoice:'source',actors:[{name:'主讲',image:'host'}],adaptive:true,segmentMax:30,scene:'studio',productImage:'front',samples:[{speakerId:'1',voice:'v.wav',length:4}],rows:['辞旧迎新','三羊开泰'].map(text=>({text,speakerId:'1'}))}
 const draft={strategy:'talk',groups:['主讲','旁白'].map((speaker,i)=>({seconds:10,start:'摆台已放好',end:'摆台静止',shots:[{speaker,action:i?'书桌展示':'对镜头',seconds:10,lines:[i]}]})),inserts:[{at:5,seconds:9,action:'床头柜展示'}]}
 return {p,draft}
}
test('同一人画外音绑定原声，书桌和辅助画面不引用主景，额外不超30%',()=>{
 const {p,draft}=fixture()
 p.plan=validate(p,arrange(p,draft))
 assert.equal(p.plan.layout.style,'talk')
 assert.equal(p.plan.billable,26)
 p.bindings=matchVoices(p)
 assert.equal(p.bindings.length,1)
 const refs=p.plan.groups.map(g=>prepare(p,g))
 assert.ok(refs[0].images.includes('studio'))
 assert.ok(!refs[1].images.includes('studio'))
 assert.match(refs[1].prompt,/本人|主讲画外音/)
 assert.deepEqual(refs[1].audio,['v.wav'])
 assert.deepEqual(refs[2].audio,[])
 assert.match(refs[2].prompt,/床头灯/)
})
test('不同说话人不能误绑定，超长文案预留尾音',()=>{
 const {p,draft}=fixture()
 p.rows[1].speakerId='2';p.rows[0].text='字'.repeat(45)
 const r=arrange(p,draft)
 assert.equal(r.layout.style,'standard')
 assert.equal(r.groups[1].shots[0].speaker,'旁白')
 assert.equal(r.groups[0].seconds,11)
})
test('首次全片核对、无变动使用缓存、跨段矛盾拦截',async()=>{
 const {p,draft}=fixture()
 p.plan=validate(p,arrange(p,draft))
 let count=0
 const ops={review:async prompt=>{
   count++
   assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)).targets,[1,2,3])
   return {results:[1,2,3].map(segment=>({segment,ok:true}))}
 }}
 p.reviewHash=await reviewEdits(p,p.plan,ops)
 await reviewEdits(p,p.plan,ops)
 assert.equal(count,1)
 p.plan.groups[0].end='重复拿起'
 await assert.rejects(reviewEdits(p,p.plan,{review:async()=>({results:[{segment:1,ok:false,shot:1,reason:'重复动作'},{segment:2,ok:true},{segment:3,ok:true}]})}),/重复动作/)
})
test('无声不猜测，单项差异仅提示，双项明显差异标记',()=>{
 assert.equal(profile(new Int16Array(16000)),null)
 const a={pitch:170,brightness:.2}
 assert.equal(deviation(a,a),'ok')
 assert.equal(deviation(a,{...a,pitch:260}),'suspect')
 assert.equal(deviation(a,{pitch:260,brightness:.39}),'strong')
})

test('原片红布不能当作摆台新台词，复核不带原稿，真实地点冲突仍拦截',async()=>{
 const shot={action:'三羊开泰摆台竖直扶稳，轻放书桌中央',text:'提前备好一个三羊开泰摆台，端端正正摆稳，放家里台面上。'}
 const plan={groups:[{seconds:12,shots:[shot]}]}
 const p={plan,quality:true,roomMode:'frame',rooms:[],rows:[{text:'红布叠放枕头下'}],product:'三羊开泰摆台'}
 let calls=0,second={segment:1,ok:true}
 const wrong={segment:1,shot:1,ok:false,kind:'dialogue',reason:'台词却是红布',spoken:'红布',visualQuote:'书桌中央'}
 const ops={review:async prompt=>{
   calls++
   const data=JSON.parse(prompt.split('\n').at(-1))
   assert.equal(data.scenes[0].shots[0].text,shot.text)
   if(calls%2){
     assert.deepEqual(data.originalReferenceOnly.source,p.rows)
     return {results:[wrong]}
   }
   assert.ok(!prompt.includes('红布'))
   return {results:[second]}
 }}
 assert.ok(await reviewEdits(p,plan,ops))
 assert.equal(calls,2)
 second=wrong
 await assert.rejects(reviewEdits(p,plan,ops),/无需修改台词/)
 shot.text='现在放在床头柜上'
 second={...wrong,reason:'摆放位置不一致',spoken:'床头柜'}
 await assert.rejects(reviewEdits(p,plan,ops),/书桌中央.*床头柜/)
 const fidelity={...second,kind:'fidelity',reason:'遗漏原有祝福'}
 await assert.rejects(reviewEdits(p,plan,{review:async()=>({results:[fidelity]})}),/遗漏原有祝福/)
})

import {lipFixes} from './continuity.mjs'
test('单人出镜闭唇与离镜续讲冲突，保留原台词、商品特写、其他角色和独立旁白',()=>{
 const shot={speaker:'A女性50岁',offscreen:true,text:'这是辞旧迎新的一份念想，也是给自己攒下的底气。',action:'中景平拍固定，承接摆台稳立床头柜；A双手离开底座后交叠于身前，站在床头柜旁，低头看摆台，随后抬眼看向镜头，神态欣慰温和；摆台静止、正面朝镜头，全程无人触碰，A双唇闭合。'}
 const plan={groups:[{shots:[shot,{...shot,action:'只露手，摆台正面朝镜头。'},{...shot,action:'B看向镜头，A双唇闭合。'}]}]}
 const fixes=lipFixes(plan)
 assert.deepEqual(Object.keys(fixes),['0-0'])
 assert.match(fixes['0-0'],/A自然开口讲述/)
 assert.ok(shot.action.endsWith('双唇闭合。'))
 plan.groups[0].shots[1].speaker='旁白'
 assert.deepEqual(lipFixes(plan),{})
})

test('移到书桌后露脸讲话按出镜处理，保留前段商品特写',()=>{
 const shot={speaker:'A女性50岁',offscreen:true,text:'也可以端正摆在书桌上面，家人经常能看到的地方就行。',action:'0—3秒：近景微俯拍，A女性50岁双手从床头柜上抬起已放稳的三羊开泰摆台，移到深色木质书桌；3秒切中景平拍，A女性50岁在书桌后，双手扶摆台边缘，面部入镜，面向镜头自然开口，神态细致温和。'}
 assert.equal(lipFixes({groups:[{shots:[shot]}]})['0-0'],shot.action)
})
