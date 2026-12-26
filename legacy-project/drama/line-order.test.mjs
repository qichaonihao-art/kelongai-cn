import test from 'node:test'
import assert from 'node:assert/strict'
import {expandLines,assertOrder} from './line-order.mjs'
import {validate,instructions} from './plan.mjs'
const p={kind:'video',actors:[],rows:['甲','乙','乙','丁'].map(text=>({text,speakerId:0}))}
const draft=(...ends)=>({groups:ends.map(endLine=>({start:'a',end:'b',seconds:5,shots:[{action:'展示',speaker:'甲',seconds:5,endLine}]}))})
test('一次连续分配，空镜不占句，重复文案保留，替换只作用于目标句',()=>{
 const d=draft(0,null,2,3)
 d.patches=[{line:2,from:'乙',to:'丙'}]
 const result=expandLines(p,d)
 assert.deepEqual(result.groups.map(g=>g.shots[0].lines),[[0],[],[1,2],[3]])
 assert.deepEqual(validate(p,result).groups.map(g=>g.shots[0].text),['甲','','乙丙','丁'])
 assert.equal(expandLines(p,result),result)
 assert.match(instructions(p),/"line":3,"text":"丁"/)
})
test('拦截漏句、越界、倒序、混用及跨角色，不自行猜测',()=>{
 for(const d of [draft(2),draft(3,3),draft(-1),draft(2,1,3),draft(4),draft("3")])assert.throws(()=>expandLines(p,d))
 const d=draft(3);d.groups[0].shots[0].lines=[3]
 assert.throws(()=>expandLines(p,d),/不符/)
 assert.throws(()=>expandLines({...p,rows:[...p.rows,{text:'戊',speakerId:1}]},draft(4)),/多个说话人/)
 assert.throws(()=>assertOrder(p.rows,[0,1,1,3]),/遗漏编号 2，重复编号 1/)
 assert.throws(()=>assertOrder(p.rows,[0,2,1,3]),/乱序/)
})
test('原创、旧稿与手动编辑继续使用原句数组',()=>{
 const d=draft(3);assert.equal(expandLines({kind:'idea'},d),d)
 const old=expandLines(p,d);old.groups[0].shots[0].text='人工修改'
 assert.equal(validate(p,old,true).groups[0].shots[0].text,'人工修改')
})
