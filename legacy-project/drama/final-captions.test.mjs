import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {inspectSpeech,finalRows,chooseSubtitle,subtitlePreview,deliveryReview,deliveryPreview} from './captions.mjs'
import {subtitleRows} from './finish.mjs'
const html=readFileSync(new URL('index.html',import.meta.url),'utf8')
const script=html.split('<script>').at(-1).split('</script>')[0]
const text='这是辞旧迎新的一份念想，也是给自己攒下的底气。'
const raw=text.replace('攒','减')
const make=()=>({rows:[{start:0,end:5,text:raw}],group:{shots:[{text}]}})
const inspect=v=>inspectSpeech({quality:true,speechFlow:true,sub:true},v.group,v,{})
test('确认声线保留自动纠错，手动覆盖也不会被清空',async()=>{
 const v=make()
 await inspect(v)
 assert.equal(v.warning,'')
 v.warning='声线差异'
 const clip={selected:0,versions:[v]}
 chooseSubtitle(v,{accept:true})
 assert.deepEqual(subtitlePreview(clip).finalTexts,[text])
 assert.equal(v.rows[0].text,raw)
 assert.equal(finalRows(v)[0].end,5)
 v.accepted=false
 chooseSubtitle(v,{subtitleOnly:true},subtitleRows(v.rows,['改过的字幕']))
 assert.equal(v.accepted,false)
 chooseSubtitle(v,{accept:true})
 assert.equal(finalRows(v)[0].text,'改过的字幕')
 chooseSubtitle(v,{subtitleOnly:true,applyEdits:false})
 assert.equal(finalRows(v)[0].text,raw)
 chooseSubtitle(v,{subtitleOnly:true,applyEdits:true})
 assert.equal(finalRows(v)[0].text,text)
})
test('新旧选择状态与编辑框、交付文字一致',async()=>{
 new vm.Script(script)
 const v=make()
 await inspect(v)
 const clip={selected:0,versions:[v]}
 const nodes={proofTitle:{},proofLines:{},proofForm:{},proof:{showModal(){}}}
 const ctx={esc:x=>x,btn:x=>x,dirty:false,$:k=>nodes[k],p:{clips:[]}}
 vm.runInNewContext(script.slice(script.indexOf('function captionCard('),script.indexOf('function send(op')),ctx)
 for(const flag of [false,true]){
   v.accepted=true;v.applyEdits=flag
   const x=ctx.p.clips[0]=subtitlePreview(clip)
   const actual=finalRows(v)[0].text
   const body=ctx.captionCard(x,0)
   assert.ok(body.includes('<p>'+actual+'</p>'))
   assert.equal(body.includes('采用字幕建议'),!flag)
   ctx.proofread(0)
   assert.ok(nodes.proofLines.innerHTML.includes('>'+actual+'</textarea>'))
 }
})
test('漏词、数字变化和相似但内容不同的句子不自动覆盖',async()=>{
 for(const other of [text.slice(3),text.replace('一','二'),text.replace('底气','勇气')]){
   const v=make();v.rows[0].text=other
   await inspect(v)
   assert.ok(v.warning);assert.equal(finalRows(v)[0].text,other)
 }
})
test('模型纠错只在完整匹配原定台词时自动采用',async()=>{
 for(const to of ['里','边']){
   const v={rows:[{text:'摆在家理'}]}
   await inspectSpeech({quality:true,sub:true},{shots:[{text:'摆在家里'}]},v,{suggest:async()=>[{line:0,from:'理',to}]})
   assert.equal(v.applyEdits,to==='里')
 }
})
test('不因模型建议自动翻转方位',async()=>{
 const v={rows:[{text:'摆在左边'}]}
 await inspectSpeech({quality:true,sub:true},{shots:[{text:'摆在右边'}]},v,{suggest:async()=>[{line:0,from:'左',to:'右'}]})
 assert.ok(v.warning)
 assert.equal(finalRows(v)[0].text,'摆在左边')
})

test('等长纠错和手改同步逐字时间，保留成语，原始识别记录不变',async()=>{
 const raw='三阳开泰，2027定位羊年'
 const row={text:raw,start:0,end:4,words:[{text:'三阳开泰',start:0,end:1},{text:'2027定位羊年',start:1,end:4}]}
 const v={rows:[row],group:{shots:[{text:'三阳开泰，2027丁未羊年'}]}}
 await inspect(v)
 assert.equal(finalRows(v)[0].words[1].text,'2027丁未羊年')
 assert.equal(finalRows(v)[0].words[1].start,1)
 assert.equal(finalRows(v)[0].words[0].text,'三阳开泰')
 assert.equal(subtitleRows([row],[raw.replace('阳','羊')])[0].words[0].text,'三羊开泰')
 assert.equal(subtitleRows([{...row,words:[{text:'不对应'}]}],[raw.replace('阳','羊')])[0].words,undefined)
 assert.equal(row.words[1].text,'2027定位羊年')
})

const video={quality:true,kind:'video',sub:true}
test('已完成的旧任务允许直接交付，保留时间和用户主动选择的字幕',()=>{
 const v={rows:[{start:0,end:3,text:'合家幸福'}],group:{shots:[{text:'阖家幸福'}]},warning:'画面抽检未完成 · 声线差异'}
 const clip={selected:0,versions:[v],status:'已完成'}
 const preview=deliveryPreview(video,clip)
 assert.equal(preview.reviewReason,'')
 assert.deepEqual(preview.finalTexts,['阖家幸福'])
 assert.deepEqual(deliveryReview(video,v).corrected,[{start:0,end:3,text:'阖家幸福'}])
 assert.equal(v.rows[0].text,'合家幸福')
 chooseSubtitle(v,{applyEdits:false})
 assert.deepEqual(deliveryPreview(video,clip).finalTexts,['合家幸福'])
 assert.equal(deliveryReview(video,v).corrected,undefined)
 const ctx={}
 vm.runInNewContext(script.slice(script.indexOf('function needsReview('),script.indexOf('function journey(')),ctx)
 assert.equal(ctx.needsReview(preview),false)
 assert.equal(ctx.needsReview({...preview,reviewReason:'实说与确认文案有差异'}),true)
})
test('语气词和画面提醒不拦截，改字幕不能掩盖实说错商品、数字、方位、否定或漏句',()=>{
 const text='三羊开泰摆台放左边，不要放两件。'
 const v={group:{shots:[{text}]},warning:'声线差异',customRows:[{text}]}
 for(const raw of ['鸿运袜放左边，不要放两件。',text.replace('两','三'),text.replace('左','右'),text.replace('不',''),text.split('，')[0]]){
   assert.ok(deliveryReview(video,{...v,rows:[{text:raw}]}).block)
 }
 assert.equal(deliveryReview(video,{...v,rows:[{text:text+'呀'}]}).block,'')
 assert.ok(deliveryReview(video,{...v,rows:[],accepted:true}).silent)
 assert.equal(deliveryReview(video,{group:{shots:[{text:''}]},rows:[],warning:'抽检超时'}).block,'')
})
