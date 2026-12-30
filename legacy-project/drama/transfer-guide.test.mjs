import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {readGuide,protectDraft,portrait,learningInfo} from './transfer-guide.mjs'
import {buildLearningContext} from '../model-learning.mjs'
test('同款优先于其他收藏，不污染已有学习调用',()=>{
 const records=['锦鲤聚财摆台','三阳开泰摆件','五路财神摆台','三羊开泰挂画'].map((name,i)=>({id:String(i),updatedAt:'2026',starred:i!==1,status:'ready',analysis:{product:{name,category:i===3?'挂画':'摆台'},expressions:['新年快乐'],rules:[]}}))
 const profile={target:{name:'三羊开泰摆台',category:'摆台',theme:'锦鲤聚财'}}
 const before=buildLearningContext(records,profile)
 const data=buildLearningContext(records,profile,{dramaTransfer:true})
 assert.deepEqual(learningInfo(data).names,['三阳开泰摆件'])
 assert.equal(learningInfo(data).exact,1)
 assert.equal(buildLearningContext(records,profile),before)
})
test('句内仅保留允许的替换，模型误改前半句或遗漏时转人工核对',()=>{
 const p={smartTransfer:true,rows:[{text:'你好'},{text:'过年穿红袜'}],duration:15}
 p.guide=readGuide(p,{zones:[{line:1,type:'bridge',span:'穿红袜'}],people:[{name:'甲',times:[-1,10,22]}]})
 assert.deepEqual(p.guide.people[0].times,[10])
 assert.deepEqual(protectDraft(p,{patches:[{line:1,from:'过年穿红袜',to:'新春快乐'}]}).patches,[])
 assert.deepEqual(p.guide.missing,[1])
})
test('原片候选图审核裁切后仅保存一张，拒绝不可靠画面并清理',async t=>{
 const root=mkdtempSync(join(tmpdir(),'cast-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const path=id=>join(root,id)
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=320x480:d=2','-c:v','libx264',path('source.mp4')])
 const run=clean=>portrait({source:'source.mp4'},{name:'奶奶',times:[.2,1]},path,async parts=>{assert.equal(parts.length,3);return {clean,index:1,box:[100,50,900,700]}})
 assert.equal(await run(false),null)
 const fail=(source,judge)=>portrait({source},{name:'主讲人',times:[.2],compact:true},path,judge)
 await assert.rejects(fail('missing.mp4',()=>null),/无法截取/)
 await assert.rejects(fail('source.mp4',()=>{throw Object.assign(Error('secret'),{name:'TimeoutError'})}),/^Error: 视觉识别超时$/)
 await assert.rejects(fail('source.mp4',()=>{throw Error('HTTP 503 secret')}),/^Error: 视觉识别失败（HTTP 503）$/)
 await assert.rejects(fail('source.mp4',()=>({})),/识别结果解析失败/)
 const id=await run(true)
 assert.ok(statSync(path(id)).size>100)
 assert.equal(readdirSync(root).length,2)
})
test('一句话有铺垫和商品时，接受完整引用但拒绝偷改铺垫',()=>{
 const p={smartTransfer:true,rows:[{text:'过年了，穿红袜。'}],duration:4}
 p.guide=readGuide(p,{zones:[{line:0,type:'product',span:'穿红袜'}]})
 const convert=to=>protectDraft(p,{patches:[{line:0,from:p.rows[0].text,to}]}).patches
 assert.deepEqual(convert('过年了，摆好摆台。'),[{line:0,from:'穿红袜',to:'摆好摆台'}])
 assert.deepEqual(convert('发财了，摆好摆台。'),[])
})

test('补选只用主讲人出镜时段并避开切镜，不将多人姓名硬配给主讲人',async()=>{
 const {portraitChoices}=await import('./transfer-guide.mjs')
 const p={duration:20,rows:[{start:0,end:8},{start:8,end:20}],cuts:[2.16],
  plan:{groups:[{shots:[{text:'你好',speaker:'主讲人',lines:[0]},{text:'介绍商品',speaker:'主讲人',offscreen:true,lines:[1]}]}]},
  guide:{people:[{name:'奶奶',times:[4],look:'红衣'}]}}
 const choices=portraitChoices(p,'主讲人',true)
 assert.ok(choices.length&&choices.length<=2)
 assert.ok(choices.every(x=>x.name==='主讲人'&&x.look==='红衣'&&x.times.every(t=>t<8&&Math.abs(t-2.16)>.18&&t!==4)))
 p.guide.people.push({name:'孙女',times:[10]})
 assert.deepEqual(portraitChoices(p,'主讲人',true),[])
})
test('选人时过滤黑帧，精简轮只送一张，保存时从原分辨率裁剪',async t=>{
 const root=mkdtempSync(join(tmpdir(),'portrait-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const path=id=>join(root,id)
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=720x1280:d=2:r=5','-vf',"drawbox=color=black:t=fill:enable='lt(t,0.6)'",'-c:v','libx264',path('s.mp4')])
 const run=(times,compact)=>portrait({source:'s.mp4'},{name:'主讲人',times,compact},path,async parts=>{
   assert.equal(parts.length,compact?2:3)
   return {clean:true,index:0,box:[100,100,900,900]}
 })
 assert.equal(await run([.2],false),null)
 await run([.2,.8,1.4],false)
 const id=await run([.8,1.4],true)
 const height=execFileSync('ffprobe',['-v','error','-show_entries','stream=height','-of','csv=p=0',path(id)])
 assert.ok(Number(height)>900)
})
test('无推荐帧时两轮候选错开，跳过转场、其他人和离镜段',async()=>{
 const {portraitChoices}=await import('./transfer-guide.mjs')
 const p={duration:12,rows:[0,4,8].map(start=>({start,end:start+4})),cuts:[2],
  guide:{people:[{name:'甲',times:[2,6,11]},{name:'乙',times:[6]}]},
  plan:{groups:[{shots:['甲','乙','甲'].map((speaker,i)=>({speaker,lines:[i],text:'话',offscreen:i===2}))}]}}
 const choices=portraitChoices(p,'甲')
 assert.equal(choices.length,2)
 const times=choices.flatMap(c=>c.times)
 assert.equal(new Set(times).size,times.length)
 assert.ok(times.every(t=>t<4&&Math.abs(t-2)>=.18))
 p.plan.groups[0].shots[0].offscreen=true
 assert.deepEqual(portraitChoices(p,'甲'),[])
})
test('纯旁白原片中的出镜人物也可按原片秒数自动提取人物造型',async()=>{
 const {portraitChoices}=await import('./transfer-guide.mjs')
 const p={duration:40,rows:[{start:0,end:10}],cuts:[5],
  guide:{people:[{name:'藏青中山装大叔',look:'中年男子穿藏青中山装',times:[1.2,5.05,8.4]}]},
  plan:{groups:[{shots:[{speaker:'旁白',lines:[0],text:'家里摆一个弥勒摆件'}]}]}}
 const choices=portraitChoices(p,'藏青中山装大叔')
 assert.equal(choices.length,1)
 assert.deepEqual(choices[0].times,[1.2,8.4])
})
test('人物选框兼容小数坐标、轻微越界和字符串编号，不误报解析失败',async t=>{
 const root=mkdtempSync(join(tmpdir(),'box-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const path=id=>join(root,id)
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=320x480:d=2','-c:v','libx264',path('source.mp4')])
 const id1=await portrait({source:'source.mp4'},{name:'主讲人',times:[.2]},path,async()=>({clean:true,index:'0',box:[0.1,0.1,0.9,0.8]}))
 assert.ok(statSync(path(id1)).size>100)
 const id2=await portrait({source:'source.mp4'},{name:'主讲人',times:[.2]},path,async()=>({clean:true,index:0,box:[-10,50,1010,750]}))
 assert.ok(statSync(path(id2)).size>100)
})
