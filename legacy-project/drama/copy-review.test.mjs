import test from 'node:test'
import assert from 'node:assert/strict'
import {approvedCopy,alignPictures} from './copy-review.mjs'
const project=()=>({quality:true,kind:'video',actors:[],rows:[{text:'原台词'}],allowedSeconds:[4,6,8,10,12,15],segmentMax:15,
 clips:[{status:'待生成'}],plan:{groups:[{start:'开场',end:'结束',seconds:4,shots:[{lines:[0],seconds:4,speaker:'奶奶',text:'原台词',action:'正面手持商品'}]}]}})
test('按确认稿适配可用时长，守住用户确认金额对应的秒数，不截字和篡改原稿',()=>{
 const p=project(),lines=['这个三羊开泰摆台摆在书桌上很好看也很喜庆']
 const plan=approvedCopy(p,lines,6)
 assert.equal(plan.duration,6)
 assert.equal(plan.groups[0].shots[0].text,lines[0])
 assert.equal(p.plan.groups[0].shots[0].text,'原台词')
 assert.throws(()=>approvedCopy(p,lines,4),/计费/)
 assert.throws(()=>approvedCopy(p,[' '],4),/请填写/)
 assert.throws(()=>approvedCopy(p,['字'.repeat(80)],15),/精简/)
})
test('AI 修完仍然冲突时拦截，不允许模型替换文案或绕过审核',async()=>{
 const p=project()
 let attempts=0
 const ops={review:async q=>q.includes('分镜修订员')?{edits:[{segment:1,shot:1,action:'故意错配',text:'改写'}]}:
   (++attempts,{results:[{segment:1,shot:1,ok:false,reason:'商品不符',kind:'dialogue'}]})}
 await assert.rejects(alignPictures(p,ops),/商品不符/)
 assert.equal(attempts,2)
 assert.equal(p.plan.groups[0].shots[0].text,'原台词')
 assert.equal(p.plan.groups[0].shots[0].action,'正面手持商品')
})

test('同人连续镜头先借相邻空余时间，不动其他说话人或明确的切镜秒数',()=>{
 const p=project()
 p.plan.groups[0].seconds=8
 const shots=p.plan.groups[0].shots
 p.rows.push({text:'下一句'})
 shots.push({...shots[0],lines:[1],text:'下一句'})
 const lines=['一'.repeat(21),'下一句']
 const result=approvedCopy(p,lines,8)
 assert.equal(result.duration,8)
 assert.deepEqual(result.groups[0].shots.map(s=>s.seconds),[4.7,3.3])
 assert.deepEqual(result.groups[0].shots.map(s=>s.text),lines)
 shots[0].action='第4秒切换'
 assert.equal(approvedCopy(p,lines,10).duration,10)
 shots[0].action='正面近景'
 shots[1].speaker='孙女'
 assert.equal(approvedCopy(p,lines,10).duration,10)
})

test('模型漏审镜头只补查一次，仍然漏审就停，不能默认通过',async()=>{
 for(const recover of [true,false]){
   let calls=0
   const p=project()
   const result=alignPictures(p,{review:async()=>({results:++calls===2&&recover?[{segment:1,ok:true}]:[]})})
   if(recover)assert.deepEqual((await result).plan,p.plan)
   else await assert.rejects(result,/不完整/)
   assert.equal(calls,2)
 }
})

test('重复摆放建议修复失败可继续，闭唇口型问题仍拦截',async()=>{
 for(const reason of ['重复摆放','口型矛盾']){
   const p=project()
   const result=alignPictures(p,{review:async q=>q.includes('分镜修订员')?{edits:[]}:{results:[{segment:1,shot:1,ok:false,reason,kind:'continuity'}]}})
   if(reason==='重复摆放')assert.deepEqual((await result).plan,p.plan)
   else await assert.rejects(result)
 }
})
