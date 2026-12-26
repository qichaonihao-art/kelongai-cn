import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange} from './strategy.mjs'
import {validate,prepare} from './plan.mjs'
const example=()=>{
 const seconds=[13,14,11,12],start=[0,13,27,38]
 const p={kind:'video',adaptive:true,provider:'la',segmentMax:30,product:'摆件',productImage:'front.jpg',scene:'room.png',views:{},duration:50,cuts:[25,30],
 actors:[{name:'婆婆',image:'person.jpg',voice:'role.wav',length:3}],rows:seconds.map((n,i)=>({text:'第'+i+'句',speakerId:1,start:start[i],end:start[i]+n-.2}))}
 const draft={strategy:'talk',inserts:[{at:25,seconds:5,action:'玄关摆台正面特写'}],groups:seconds.map((n,i)=>({start:'坐',end:'微笑',seconds:n,shots:[{speaker:'婆婆',seconds:n,lines:[i],action:'对镜头讲话'}]}))}
 return {p,draft}
}
test('50秒主讲 + 5秒辅助：合并为27和23秒、插镜跨段，保留每句和主讲音色',()=>{
 const {p,draft}=example()
 p.plan=validate(p,arrange(p,draft))
 assert.deepEqual(p.plan.groups.map(g=>g.seconds),[27,23,5])
 assert.equal(p.plan.duration,50);assert.equal(p.plan.billable,55)
 assert.deepEqual(p.plan.groups.flatMap(g=>g.shots.flatMap(s=>s.lines)),[0,1,2,3])
 const [a,b,c]=p.plan.groups
 for(const g of [a,b])assert.deepEqual(prepare(p,g).audio,['role.wav'])
 const ref=prepare(p,c)
 assert.deepEqual(ref.images,['front.jpg']);assert.deepEqual(ref.audio,[])
 assert.equal(c.at,25)
 const edited=structuredClone(p.plan)
 edited.groups[2].at=22
 assert.equal(validate(p,edited,true).groups[2].at,22)
 edited.groups[2].at=48
 assert.throws(()=>validate(p,edited,true),/超出/)
})
test('主讲不可合并多个音色，复杂剧情、商品和多场景保留边界，低上限不越界',()=>{
 const {p,draft}=example()
 for(const strategy of ['drama','scenes','product'])assert.equal(arrange(p,{...draft,strategy}).groups.length,4)
 assert.ok(arrange({...p,segmentMax:15},draft).groups.every(x=>x.seconds<=15))
 p.rows[2].speakerId=2
 const plan=validate(p,arrange(p,draft))
 assert.equal(plan.groups.length,4);assert.ok(plan.warnings.length)
 assert.equal(plan.layout.style,'standard')
})
test('同场对白最多20秒，非LA旧项目不改变原有15秒限制',()=>{
 const {p,draft}=example()
 for(const g of draft.groups)g.seconds=g.shots[0].seconds=10
 draft.strategy='dialogue'
 assert.deepEqual(arrange(p,draft).groups.map(x=>x.seconds),[20,20])
 p.adaptive=false
 assert.equal(arrange(p,draft),draft)
 draft.groups[0].seconds=20
 assert.throws(()=>validate(p,draft),/15秒/)
})
test('禁止插镜重叠、夹带对白和不支持的时长',()=>{
 const {p,draft}=example()
 draft.inserts.push({...draft.inserts[0],at:28})
 assert.throws(()=>validate(p,arrange(p,draft)),/重叠/)
 draft.inserts.pop()
 const d=arrange(p,draft)
 d.groups.at(-1).shots[0].text='插话'
 assert.throws(()=>validate(p,d),/台词/)
 p.allowedSeconds=[4,5,6]
 assert.throws(()=>validate(p,arrange(p,draft)),/可选范围/)
})
