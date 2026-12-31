import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createUsageStatsService} from '../usage-stats.mjs'
import {projectMeter,billFor} from './billing.mjs'
import {suggest} from './captions.mjs'

test('并发项目独立核算，LA 33 秒、重做、增强和模型费用与动态监测一致',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const stats=createUsageStatsService({getDb:()=>db,minDate:null})
 stats.savePricingOverrides({'media:mediakit-enhance-video:per_minute':.3})
 const a={id:'a',book:{items:[]}},b={id:'b',book:{items:[]}}
 let persisted
 const meter=projectMeter(stats.recordUsage,()=>{persisted=structuredClone(a)})
 const video={category:'video',subType:'drama',provider:'la',model:'la-wan3.0-video',resolution:'480p',durationSeconds:33,eventKey:'v1'}
 await Promise.all([meter.run(a,async()=>{
   await new Promise(r=>setImmediate(r))
   meter.usage(video);meter.usage(video)
   assert.equal(billFor(a).total,4.158)
   meter.usage({...video,eventKey:'redo',durationSeconds:4})
   meter.usage({category:'media',subType:'drama_enhance',model:'mediakit-enhance-video',durationSeconds:60})
 }),meter.run(b,async()=>{
   await Promise.resolve()
   meter.usage({category:'text',subType:'drama_review',model:'deepseek-flash',inputTokens:1000000})
   meter.usage({category:'audio',subType:'asr',model:'volc.seedasr.auc',unit:'second',durationSeconds:360})
 })])
 assert.equal(billFor(a).total,4.962)
 assert.equal(billFor(b).total,.58)
 assert.equal(billFor(persisted).total,4.962)
 assert.equal(billFor(a).rows[0].count,2)
 assert.equal(db.prepare("SELECT count(*) AS n FROM ai_usage_ledger WHERE json_extract(meta_json,'$.dramaProjectId')='a'").get().n,3)
 assert.equal(stats.getUsageStats({range:'today'}).summary.totalCostCny,5.542)
 stats.savePricingOverrides({'media:mediakit-enhance-video:per_minute':.5})
 assert.equal(billFor(a).total,4.962)
})
test('旧项目不补算，未定价和未知扣费单独标记',()=>{
 const p={id:'old',clips:[{status:'结果未知'}]}
 assert.equal(billFor(p).total,null)
 const meter=projectMeter(()=>({costCny:null}),()=>{})
 meter.run(p,()=>meter.usage({category:'text',model:'unknown'}))
 assert.equal(billFor(p).total,null)
 assert.equal(billFor(p).pending,true)
 assert.equal(billFor(p).partial,true)
})
test('字幕纠错缺少用量、Nano 缺价格与千问 TTS token 计费正确核算',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const stats=createUsageStatsService({getDb:()=>db,minDate:null})
 const p={id:'c',book:{items:[]}}
 const meter=projectMeter(stats.recordUsage,()=>{})
 await meter.run(p,async()=>{
   meter.usage({category:'image',subType:'drama_room',provider:'apimart',model:'gemini-nano-banana-3',quantity:1,unit:'count',meta:{nanoCostCny:0.18}})
   meter.usage({category:'audio',subType:'tts',provider:'aliyun',model:'qwen-audio-3.1-tts-flash',unit:'char',quantity:20,inputTokens:100000,outputTokens:50000})
   const b1=billFor(p)
   assert.equal(b1.partial,false)
   assert.equal(b1.total,0.93)
   await suggest([{text:'三阳开泰',start:0,end:1}],'三羊开泰',{arkApiKey:'k'},'doubao-seed-2-1-lite-260915',async()=>Response.json({output_text:'{"edits":[]}'}),'三羊开泰',meter.usage)
   const b2=billFor(p)
   assert.equal(b2.partial,true)
   assert.equal(b2.total,0.93)
 })
})

test('第三方 H3 两档按秒计费，独立于其他 MiniMax 渠道',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const meter=projectMeter(createUsageStatsService({getDb:()=>db,minDate:null}).recordUsage,()=>{})
 for(const [resolution,expected] of [['768p',.252],['1080p',.49]]){
   const p={id:resolution,book:{items:[]}}
   await meter.run(p,()=>meter.usage({category:'video',subType:'drama',provider:'h3',model:'youkou-minimax-h3',resolution,durationSeconds:10,eventKey:resolution}))
   assert.equal(billFor(p).total,expected)
 }
})

test('SD XX 按每秒一毛核算，增强独立计费',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const stats=createUsageStatsService({getDb:()=>db,minDate:null})
 const p={id:'sdxx',book:{items:[]}}
 const meter=projectMeter(stats.recordUsage,()=>{})
 await meter.run(p,async()=>{
   meter.usage({category:'video',subType:'drama',provider:'sdxx',model:'youkou-sd26-flash-xx',resolution:'480p',durationSeconds:30,eventKey:'sdxx1'})
 })
 assert.equal(billFor(p).total,3)
})
