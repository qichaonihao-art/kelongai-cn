import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {monitor} from './monitor.mjs'
import {createDrama} from './service.mjs'
import {createHash} from 'node:crypto'
const device='a'.repeat(32),owner=createHash('sha256').update(device).digest('hex')
const secret='sk-private-NOT-IN-DIAGNOSTICS'
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'flow-test-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 return root
}
function project(){
 return {owner,id:'project-123',phase:'待审稿',created:Date.now()-40000,product:secret,source:secret,
   timing:{steps:[{label:'准备场景图 0 / 2 · '+secret,start:10,end:2010},{label:'等待审稿',start:Date.now()-18000}]},
   book:{items:[{model:secret,type:secret,cost:.23,key:secret}]},actors:[{name:secret,image:secret}],
   rooms:[{name:secret,error:'截图失败 '+secret}],provider:'h3',res:'1080p',
   clips:[{status:'待生成',selected:-1,versions:[]}],
   plan:{groups:[{seconds:6,shots:[{seconds:6,text:secret,action:secret}]}]}}
}
test('异常只记分类、数字和时长，重启可读，同一任务多次异常按任务去重',t=>{
 const root=setup(t),m=monitor(root),p=project()
 for(let i=0;i<2;i++)m.action(p,'quoteCopy',{lines:['字'.repeat(36)]},Error('第 1 段台词太长 '+secret))
 m.record(p,'轻剪合成','异常',{token:secret},Error('HTTP 503 media_processing_pending https://secret.invalid/'+secret))
 m.record(p,'准备场景图 0 / 2 · '+secret,'完成',{ms:321})
 const data=monitor(root).report(owner,[p],7)
 const report=JSON.stringify(data)
 for(const x of [report,readFileSync(join(root,readdirSync(root)[0]),'utf8')]){
   assert.ok(!x.includes(secret)&&!x.includes('secret.invalid')&&!x.includes(owner)&&!x.includes('字字'))
 }
 assert.ok(!report.includes(p.id))
 assert.equal(data.tasks[0].events[0].characters,36)
 assert.equal(data.tasks[0].events[2].http,503)
 assert.equal(data.tasks[0].events[2].reason,'素材处理中')
 assert.deepEqual(data.summary.problems[0],{name:'文案报价',reason:'台词超时',tasks:1,count:2})
 assert.ok(!data.summary.slow.some(x=>x.name==='等待审稿'))
 assert.ok(data.tasks[0].reviewMs>=18000)
 assert.equal(data.tasks[0].cost.yuan,.23)
})
test('只读接口按设备和任务隔离，失败报价、上传异常与旧任务可查，不修改任务',async t=>{
 const root=setup(t),p=project(),dir=join(root,'drama-v1')
 createDrama({root,mock:{}})
 const old={...p,id:'old',created:Date.now()-12*86400000}
 const db=JSON.stringify({projects:[p,old],files:{},cache:{}})
 writeFileSync(join(dir,'projects.json'),db)
 const app=createDrama({root,mock:{}})
 async function call(path,body,token=device){
   const req=Readable.from([Buffer.from(JSON.stringify(body??{}))])
   req.headers={'x-drama-device':token};req.method=body?'POST':'GET'
   const res={writeHead(){},end(json){this.data=JSON.parse(json)}}
   await app.handle(req,res,new URL('https://example.org/api/drama/'+path))
   return res.data
 }
 assert.ok((await call('quoteCopy',{id:p.id,lines:[],rev:p.rev})).error)
 assert.ok((await call('upload?ext=bad',{name:secret})).error)
 const all=await call('monitor?days=30')
 assert.equal(all.tasks.length,2)
 assert.equal(all.intake.length,1)
 assert.equal((await call('monitor')).tasks.length,1)
 const current=await call('monitor?id='+p.id)
 assert.equal(current.tasks[0].events[0].step,'文案报价')
 assert.equal(current.intake.length,0)
 assert.equal((await call('monitor',null,'b'.repeat(32))).tasks.length,0)
 assert.ok((await call('monitor?id='+p.id,null,'b'.repeat(32))).error)
 assert.ok((await call('monitor',null,'')).error)
 assert.equal(readFileSync(join(dir,'projects.json'),'utf8'),db)
})
test('日志损坏或写入失败不影响任务，旧事件只能输出白名单字段',t=>{
 const root=setup(t),p=project(),m=monitor(root)
 writeFileSync(join(root,'flow-'+owner+'.jsonl'),'broken\n'+JSON.stringify({id:p.id,at:1,step:secret,reason:secret,auth:secret}))
 const data=m.report(owner,[p],7)
 assert.ok(data.partial)
 assert.ok(!JSON.stringify(data).includes(secret))
 rmSync(root,{recursive:true,force:true})
 assert.doesNotThrow(()=>m.record(p,'生成中','开始'))
})
test('监控界面展示诊断并可独立打开，用户输入不进入导出或 HTML',t=>{
 const html=readFileSync(new URL('index.html',import.meta.url),'utf8')
 new Function(html.split('<script>')[1].split('</script>')[0])
 const view=new Function('esc','elapsed','cnDate',html.slice(html.indexOf('function flowView('),html.indexOf('async function exportFlow('))+';return flowView')(String,String,String)
 const m=monitor(setup(t)),p=project()
 m.record(p,'商品复核','异常',{},Error('请明确说出本款名称'))
 const result=view(m.report(owner,[p],7))
 assert.match(result,/商品名称或品类不符/)
 assert.ok(!result.includes(secret))
})
test('浏览器请求失败只保留固定标签，不带链接、设备或任务编号，同类短期去重',()=>{
 const html=readFileSync(new URL('index.html',import.meta.url),'utf8')
 const {noteBrowser,browserSnapshot}=new Function('current',html.slice(html.indexOf('const browserEvents='),html.indexOf('let flowData,'))+';return {noteBrowser,browserSnapshot}')(secret)
 for(let n=0;n<4;n++)noteBrowser('file?token='+secret,503)
 noteBrowser('upload')
 noteBrowser(secret)
 const data=browserSnapshot(secret)
 assert.equal(data.length,2)
 assert.equal(data[0].count,4)
 assert.equal(browserSnapshot('',7).length,3)
 assert.ok(!JSON.stringify(data).includes(secret))
})
test('并发分段单独统计生成等待、下载和增强，计算瓶颈时排除人工等待',t=>{
 const root=setup(t),p=project()
 const events=[['生成中',1,100],['生成中',2,200],['分段下载',2,2400,200],['分段下载',1,5600,500],['增强中',1,6000],['增强下载',1,8000,400]]
 writeFileSync(join(root,'flow-'+owner+'.jsonl'),events.map(([step,segment,at,ms])=>JSON.stringify({id:p.id,step,segment,at,ms,result:ms?'完成':'开始'})).join('\n'))
 p.clips.push({...p.clips[0]})
 const r=monitor(root).report(owner,[p],7)
 assert.deepEqual(r.tasks[0].clips.map(c=>c.generationWaitMs),[5000,2000])
 assert.equal(r.tasks[0].clips[0].enhancementWaitMs,1600)
 assert.equal(r.summary.slow.find(s=>s.name==='等待生成结果').averageMs,3500)
})
test('模型对比区分已恢复的拦截、人工放行与重做，语音仅比较文字不输出原文',t=>{
 const m=monitor(setup(t)),p=project()
 p.phase='已交付';p.sub=true
 p.clips=[{selected:0,status:'已完成',versions:[{rows:[{text:'私密识别'}]}]}]
 m.record(p,'商品复核','异常',{},Error('商品文案未通过'))
 m.record(p,'文案手动放行','人工操作')
 m.action(p,'redo',{index:0})
 const r=m.report(owner,[p],7)
 assert.deepEqual(r.summary.models,[{model:'h3 · 1080p',tasks:1,delivered:1,interrupted:1,manualOverride:1,segmentRedo:1,automaticSplit:0}])
 assert.equal(r.tasks[0].clips[0].speech,'识别有差异')
 assert.ok(!JSON.stringify(r).includes('私密识别'))
})
test('诊断区分尺寸等价、原声差异和尾音风险，隐藏台词',t=>{
 const m=monitor(setup(t)),p=project()
 p.plan.groups[0].shots=[{speaker:'旁白',text:secret+'20×25公分'}]
 p.clips=[{status:'已完成',selected:0,versions:[{toneDelta:'strong',pitchShift:4.2,rows:[{text:secret+'20乘以25厘米'}],warning:'末尾几乎无停顿 · 音色与参考差异较大'}]}]
 const task=m.report(owner,[p],7).tasks[0],c=task.clips[0]
 assert.ok(!JSON.stringify(task).includes(secret))
 assert.equal(c.pitchShiftSemitones,4.2)
 assert.equal(c.firstDifference,null)
 assert.equal(c.speech,'尺寸读法一致')
 assert.equal(c.narratorOnly,true)
 assert.deepEqual(c.warnings,['尾音风险','音色异常'])
})
test('诊断包导出分段提示词与参考计数，并脱敏链接和密钥',t=>{
 const root=setup(t),m=monitor(root),p=project()
 p.clips=[{status:'已完成',selected:0,versions:[{seconds:6,rows:[],group:p.plan.groups[0],ref:{images:['a','b'],audio:['v1'],prompt:'平拍固定，参考 https://oss.invalid/a.jpg 与 '+secret+' 展示摆台'}}]}]
 const data=m.report(owner,[p],7)
 const clip=data.tasks[0].clips[0]
 assert.match(clip.prompt,/平拍固定/)
 assert.match(clip.prompt,/\[url\]/)
 assert.match(clip.prompt,/\[redacted\]/)
 assert.ok(!clip.prompt.includes(secret)&&!clip.prompt.includes('oss.invalid'))
 assert.deepEqual(clip.refs,{images:2,audio:1})
})
