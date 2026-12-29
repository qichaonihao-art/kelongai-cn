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
 assert.throws(()=>approvedCopy(p,['字'.repeat(80)],15),/计费/)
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

test('长口播按标点自动续段，保留每个字、说话人和原句顺序，插镜跟随后段',()=>{
 const p=project(),g=p.plan.groups[0]
 p.adaptive=true;p.roomMode='frame';p.rooms=[{id:'room'}];g.room='room'
 g.shots[0].offscreen=true
 p.plan.layout={mainCount:2,max:15,style:'talk'}
 p.rows.push({text:'下一句'})
 p.plan.groups.push({...g,shots:[{...g.shots[0],lines:[1]}]},
   {...g,at:4,shots:[{...g.shots[0],speaker:'',text:'',lines:[]}]})
 const text='甲'.repeat(39)+'。'+'乙'.repeat(41)+'！'
 const result=approvedCopy(p,[text,'下一句'],360)
 assert.equal(result.layout.mainCount,3)
 const {groups}=result
 assert.equal(groups[3].at,groups[0].seconds+groups[1].seconds)
 assert.equal(result.billable,result.duration+4)
 assert.ok(groups.every(g=>g.room==='room'&&p.allowedSeconds.includes(g.seconds)))
 const shots=groups.slice(0,2).flatMap(g=>g.shots)
 assert.ok(shots.every(s=>s.offscreen&&s.speaker==='奶奶'))
 assert.equal(shots[0].text.at(-1),'。')
 assert.equal(shots.map(s=>s.text).join(''),text)
 assert.deepEqual(shots.flatMap(s=>s.lines),[0])
 assert.equal(p.plan.groups.length,3)
 assert.equal(p.plan.layout.mainCount,2)
 assert.deepEqual(approvedCopy({...p,plan:result},[...shots.map(s=>s.text),'下一句'],result.billable),result)
})
test('超出单段上限时优先沿镜头边界拆分，不混用两位演员',()=>{
 const p=project(),g=p.plan.groups[0]
 p.rows.push({text:'第二句'})
 g.seconds=12;g.shots[0].seconds=6
 g.shots.push({...g.shots[0],speaker:'小王',lines:[1]})
 const lines=['一'.repeat(35),'二'.repeat(38)]
 const plan=approvedCopy(p,lines,360)
 assert.deepEqual(plan.groups.map(g=>g.shots[0].text),lines)
 assert.deepEqual(plan.groups.map(g=>g.shots[0].speaker),['奶奶','小王'])
 assert.equal(plan.groups[0].end,plan.groups[1].start)
 assert.equal(plan.groups[1].end,g.end)
})
test('未给时长列表也按上限拆分，限制总费用、段数和超长单句',()=>{
 const p=project()
 delete p.allowedSeconds
 const text='春'.repeat(158)
 const plan=approvedCopy(p,[text],360)
 assert.equal(plan.groups.length,3)
 assert.ok(plan.groups.every(g=>g.seconds<=15))
 assert.equal(plan.groups.flatMap(g=>g.shots).map(s=>s.text).join(''),text)
 assert.throws(()=>approvedCopy(p,[text],plan.duration-1),/计费/)
 assert.throws(()=>approvedCopy(p,['春'.repeat(1800)],360),/24 段/)
})
test('长镜头按新时长调整动作时间，原句分别对应前后段，保留商品尺寸和台词里的秒数',()=>{
 const p=project(),g=p.plan.groups[0]
 const lines=['甲'.repeat(39)+'。','乙'.repeat(39)+'12秒。']
 p.rows=lines.map(text=>({text}))
 Object.assign(g.shots[0],{lines:[0,1],seconds:15,action:'0–15秒手持25厘米的摆台，第12秒微笑'})
 g.seconds=15
 const plan=approvedCopy(p,[lines.join('')],360)
 const shots=plan.groups.flatMap(g=>g.shots)
 assert.deepEqual(shots.map(s=>s.lines),[[0],[1]])
 assert.equal(shots[0].action,'0–10秒手持25厘米的摆台，第8秒微笑')
 assert.deepEqual(shots.map(s=>s.text),lines)
})
