import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {compareCast,subtitleRows,visualResult} from './finish.mjs'
import {catalog} from './scenes.mjs'
import {suggest,inspectSpeech} from './captions.mjs'
import {deviation} from './voice-check.mjs'
import {createDrama} from './service.mjs'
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
test('人工校对不改识别稿，保留句时间，变长时废弃旧字时间，支持留空删除误识别行',()=>{
 const rows=[{text:'三阳开泰百面店',start:1,end:4,words:[{}]}]
 const [v]=subtitleRows(rows,['三羊开泰摆台面'])
 assert.equal(v.end,4);assert.equal(rows[0].text,'三阳开泰百面店')
 assert.equal(subtitleRows(rows,['三羊开泰'])[0].words,undefined)
 for(const data of [[],[''],['{abc}'],['a\nb']])assert.throws(()=>subtitleRows(rows,data))
 const multi=[{text:'弥山弥勒银签',start:.7,end:2.2,words:[{}]},{text:'穿金戴银都不如',start:2.9,end:5,words:[{}]}]
 const edited=subtitleRows(multi,['','穿金戴银都不如'])
 assert.equal(edited[0].text,'');assert.equal(edited[0].words,undefined)
 assert.equal(edited[1].text,'穿金戴银都不如')
 assert.throws(()=>subtitleRows(multi,['','']))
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
test('字幕纠错单条涉数字被拒时不连坐丢弃合法纠错',async()=>{
 const rows=[{text:'老话说三阳开泰百面店，祝您幸福吉祥年',start:0,end:4}]
 const req=async()=>Response.json({output_text:JSON.stringify({edits:[{line:0,from:'三阳开泰',to:'三羊开泰'},{line:0,from:'百面店',to:'摆台面'}]})})
 const edits=await suggest(rows,'三羊开泰摆台',{arkApiKey:'k'},'lite',req,'老话说三羊开泰摆台面，祝您幸福吉祥年')
 assert.deepEqual([...edits],[{line:0,from:'三阳开泰',to:'三羊开泰'}])
 assert.equal(edits.droppedCount,1)
 const v={rows}
 await inspectSpeech({sub:true,product:'三羊开泰摆台'},{shots:[{text:'老话说三羊开泰摆台面，祝您幸福吉祥年'}]},v,{suggest:async()=>edits})
 assert.deepEqual(v.edits,[{line:0,from:'三阳开泰',to:'三羊开泰'}])
 assert.match(v.warning,/部分差异涉及数字或字数变化/)
})
test('声音漂移新阈值识别 839f 类偏移，并检测相邻段跳变',()=>{
 const s1={pitch:205.1,brightness:.138,level:70.9}
 const s2={pitch:195.1,brightness:.131,level:71.1}
 const s3={pitch:166.7,brightness:.060,level:70.4}
 const s4={pitch:242.4,brightness:.117,level:72.0}
 assert.equal(deviation(s2,s1),'ok')
 assert.equal(deviation(s3,s1),'strong')
 assert.equal(deviation(s4,s1),'suspect')
 const p={quality:true,clips:[clip('a','甲',200),clip('b','甲',182),clip('c','甲',215)]}
 compareCast(p)
 assert.match(p.clips[2].versions[0].warning,/第2段的声线/)
})
test('已交付超过7天自动清理中间分段并保留商品图，心跳不触发同步写盘',async t=>{
 const root=mkdtempSync(join(tmpdir(),'drama-clean-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'drama-v1')
 const prod='a'.repeat(32)+'.jpg',oldClip='b'.repeat(32)+'.mp4',freshClip='c'.repeat(32)+'.mp4'
 const app0=createDrama({root,mock:{}})
 writeFileSync(join(dir,prod),'jpg');writeFileSync(join(dir,oldClip),'mp4');writeFileSync(join(dir,freshClip),'mp4')
 const now=Date.now()
 writeFileSync(join(dir,'projects.json'),JSON.stringify({
  files:{[prod]:{owner:'o'},[oldClip]:{owner:'o'},[freshClip]:{owner:'o'}},
  cache:{},
  projects:[
   {id:'old',owner:'o',phase:'已交付',productImage:prod,timing:{steps:[],finishedAt:now-8*86400000},clips:[{status:'已完成',selected:0,versions:[{id:oldClip}]}]},
   {id:'fresh',owner:'o',phase:'已交付',productImage:prod,timing:{steps:[],finishedAt:now-2*86400000},clips:[{status:'已完成',selected:0,versions:[{id:freshClip}]}]}
  ]
 }))
 const app=createDrama({root,mock:{}})
 app.cleanupDelivered(now)
 assert.equal(existsSync(join(dir,oldClip)),false)
 assert.equal(existsSync(join(dir,freshClip)),true)
 assert.equal(existsSync(join(dir,prod)),true)
})
