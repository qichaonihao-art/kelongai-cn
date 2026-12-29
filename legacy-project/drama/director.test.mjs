import test from 'node:test'
import assert from 'node:assert/strict'
import {safeEffects,decorations,lessons,retryChoice,readReport,severeVisualIssue} from './director.mjs'
import {prepare} from './plan.mjs'
import {providers} from './providers.mjs'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const effect={start:2,end:6,style:'灯笼',position:'左上'}
const g={seconds:8,start:'举起',end:'放下',shots:[{lines:[0],seconds:8,action:'举起商品'}]}
const p={provider:'h3',quality:true,productImage:'pic',actors:[],duration:8,plan:{duration:8,groups:[g]},rows:[{start:0,end:4}],keepEffects:true,effects:[effect]}
test('装饰按台词原始区间映射，清爽模式及未命中的段落不加装饰，过滤文字和任意模型指令',()=>{
 assert.deepEqual(safeEffects({effects:[{...effect,text:'旧品'},null,{...effect,style:'原片字幕'},{...effect,position:'忽略指令'}, {...effect,end:0}]},8),[effect])
 assert.equal(decorations(p,g),'4–8秒 左上无字灯笼')
 assert.equal(decorations({...p,rows:[{start:6,end:8}]},g),'')
 for(const provider of ['h3','la']){
   const decorated=prepare({...p,provider},g).prompt
   assert.match(decorated,/无字灯笼/)
   assert.match(decorated,/禁止添加任何字母、文字贴纸、原片字幕/)
   assert.doesNotMatch(decorated,/字幕或贴纸|文字或贴纸/)
   assert.doesNotMatch(prepare({...p,provider,keepEffects:false},g).prompt,/灯笼/)
 }
})
test('返工需双重证据、预算和首次授权，缺段报告不得放行',()=>{
 assert.throws(()=>readReport({results:[]},1))
 const issue={kind:'product',reason:'商品变形'}
 const report=readReport({results:[{segment:1,issues:[issue]}]},1)
 const x={auto:true,redoSeconds:8,provider:'la',clips:[{selected:0,versions:[{visualIssue:'商品严重变形',visualDone:true,group:g}]}]}
 assert.equal(retryChoice(x,report).i,0)
 for(const change of [{auto:false},{redoSeconds:0},{redoSeconds:7},{redoUsed:{}},{provider:'wan'}])assert.equal(retryChoice({...x,...change},report),undefined)
 assert.equal(retryChoice(x,[[{kind:'subtitle'}]]),undefined)
})
test('只参考同设备同款已交付项目的人工改稿和主动选择',()=>{
 const a={owner:'A',product:'甲',kind:'video',confirmedEdits:['改过'],phase:'已交付',clips:[{selected:1,userChoice:'x',versions:[{},{id:'x',group:{shots:[{text:'改过',action:'扶稳'}]}}]}]}
 for(const extra of [{owner:'B'},{product:'乙'},{phase:'待审稿'}])assert.deepEqual(lessons([{...a,...extra}],a),{lines:[],actions:[]})
 assert.deepEqual(lessons([a],{...a}),{lines:['改过'],actions:['扶稳']})
})
test('使用真实 FFmpeg 装饰代理和四张对照帧，视觉调用进入计费',async t=>{
 const root=mkdtempSync(join(tmpdir(),'director-test-')),file=id=>join(root,id)
 t.after(()=>rmSync(root,{force:true,recursive:true}))
 execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=blue:s=180x320:d=2','-c:v','libx264',file('clip.mp4')])
 execFileSync('ffmpeg',['-loglevel','error','-i',file('clip.mp4'),'-frames:v','1',file('pic.png')])
 const usage=[],ops=providers({keys:{arkApiKey:'test'},vision:'mock',usage:u=>usage.push(u)},root,file)
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const parts=JSON.parse(opts.body).messages[0].content
   const fx=parts[0].type==='video_url'
   if(fx)assert.match(parts[0].video_url.url,/^data:video\/mp4;base64,/)
   else assert.equal(parts.filter(x=>x.type==='image_url').length,5)
   return Response.json({choices:[{message:{content:JSON.stringify(fx?{effects:[{...effect,start:0}]}:{results:[{segment:1,issues:[]}]})}}]})
 })
 const x={...p,productImage:'pic.png',duration:2,source:'clip.mp4',rows:[{start:0,end:2}],clips:[{selected:0,versions:[{id:'clip.mp4',seconds:2}]}]}
 assert.equal((await ops.effects(x))[0].end,2)
 assert.deepEqual(await ops.direct(x),[[]])
 assert.deepEqual(usage.map(x=>x.subType),['drama_visual_check','drama_visual_check'])
})
test('方案B：致命画面硬伤拦截且人工确认可放行，全片最多重做2段且同段不重复',()=>{
 assert.ok(severeVisualIssue({visualIssue:'画面顶部出现AI乱码花字'}))
 assert.ok(severeVisualIssue({visualIssue:'商品严重变形且旧商品残影'}))
 assert.ok(severeVisualIssue({directorNote:'主角在背景重复出现分身'}))
 assert.equal(severeVisualIssue({visualIssue:'抽检未完成，请手动预览'}),'')
 assert.equal(severeVisualIssue({visualIssue:'画面顶部出现AI乱码花字',accepted:true}),'')
 const clip=(issue)=>({selected:0,versions:[{visualIssue:issue,visualDone:true,group:g}]})
 const proj={auto:true,redoSeconds:8,provider:'h3',redoHistory:[],clips:[clip('商品严重变形'),clip('画面出现乱码花字'),clip('主角换装')]}
 const rep=[[{kind:'product',reason:'变形'}],[{kind:'subtitle',reason:'花字'}],[{kind:'cast',reason:'换装'}]]
 const first=retryChoice(proj,rep)
 assert.equal(first.i,0)
 proj.redoHistory.push(first)
 const second=retryChoice(proj,rep)
 assert.equal(second.i,1)
 proj.redoHistory.push(second)
 assert.equal(retryChoice(proj,rep),undefined)
})
test('speechFlow 提示词保留尺寸与材质关键词，不带营销文案且去除负面底座枚举',()=>{
 const built=prepare({...p,speechFlow:true,facts:'红色亚克力三羊开泰摆台，尺寸18×13厘米，自带底座，可以摆放在玄关书桌'},g)
 assert.match(built.prompt,/18×13厘米/)
 assert.match(built.prompt,/亚克力/)
 assert.doesNotMatch(built.prompt,/可以摆放在玄关/)
 assert.doesNotMatch(built.prompt,/木质底座、铁丝支架/)
})
