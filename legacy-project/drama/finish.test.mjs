import test from 'node:test'
import assert from 'node:assert/strict'
import {compareCast,subtitleRows,visualResult} from './finish.mjs'
import {catalog} from './scenes.mjs'
const clip=(id,name,pitch)=>({selected:0,status:'已完成',versions:[{id,group:{shots:[{speaker:name,text:'祝您新年事事顺心'}]},rows:[{start:0,end:3,text:'祝您新年事事顺心'}],tone:{pitch,brightness:.2,level:60}}]})
test('并发倒序完成后按首段同角色重查，保留其他警告及已确认状态',()=>{
 const p={quality:true,clips:[clip('a','甲',150),clip('b','乙',280),clip('c','甲',270)]}
 const v=p.clips[2].versions[0]
 v.warning='画面待核对';v.accepted=true
 p.clips[0].status='生成中';compareCast(p)
 assert.ok(v.accepted)
 p.clips[0].status='已完成';compareCast(p)
 assert.match(v.warning,/第1段的声线/);assert.equal(v.accepted,false)
 assert.equal(p.clips[1].versions[0].warning,undefined)
 v.accepted=true;compareCast(p);assert.ok(v.accepted)
 p.clips[0]=clip('d','甲',270);compareCast(p)
 assert.equal(v.warning,'画面待核对')
})
test('同一说话人语速、响度异常独立提醒，多人段跳过',()=>{
 const p={quality:true,clips:[clip('a','甲',180),clip('b','甲',180)]}
 const v=p.clips[1].versions[0];v.tone.level=49;v.rows[0].end=5
 compareCast(p);assert.match(v.warning,/语速、响度/)
})
test('人工校对不改识别稿，保留句时间，变长时废弃旧字时间',()=>{
 const rows=[{text:'三阳开泰百面店',start:1,end:4,words:[{}]}]
 const [v]=subtitleRows(rows,['三羊开泰摆台面'])
 assert.equal(v.end,4);assert.equal(rows[0].text,'三阳开泰百面店')
 assert.equal(subtitleRows(rows,['三羊开泰'])[0].words,undefined)
 for(const data of [[],[''],['{abc}'],['a\nb']])assert.throws(()=>subtitleRows(rows,data))
})
test('抽检失败不冒充通过',()=>{
 assert.throws(()=>visualResult({}))
 assert.equal(visualResult({issues:['开头左上角有关闭叉']}),'开头左上角有关闭叉')
})
test('相同证据复用房间，保留不同地点',()=>{
 const draft={rooms:['A','B','C'].map(id=>({name:'书房',id,times:id==='C'?[5]:[2]})),groups:[{room:'A'},{room:'C'}],inserts:[{room:'B'}]}
 assert.equal(catalog({duration:10},draft).length,2)
 assert.equal(draft.inserts[0].room,'A')
})
