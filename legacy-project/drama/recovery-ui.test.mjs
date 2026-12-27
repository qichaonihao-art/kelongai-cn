import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8')
const html=read('index.html')
const section=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)))
test('刷新恢复当前项目和未保存的分镜，不存文件，版本变化不覆盖',()=>{
 const memory=new Map()
 const nodes={detail:{contains:()=>true,querySelectorAll:()=>[nodes['t0-0'],nodes['f0-0'],nodes.v1]},'t0-0':{id:'t0-0',value:'审稿台词'},'f0-0':{id:'f0-0',type:'checkbox',checked:true},v1:{type:'file',id:'v1',value:'file'},msg:{}}
 const ctx={sessionStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},token:'test',dirty:true,changed:new Set([0]),current:'',p:{id:'p',rev:1,plan:{}},$:k=>nodes[k],fitAllShots(){}}
 memory.set('drama.current.v2','"p"')
 vm.runInNewContext(section('let retryTimer','function switchProject'),ctx)
 assert.equal(ctx.current,'p')
 ctx.rememberReview()
 assert.ok(!memory.get('drama.review.v2.p').includes('file'))
 nodes['t0-0'].value='';nodes['f0-0'].checked=false
 ctx.restoreReview()
 assert.equal(nodes['t0-0'].value,'审稿台词');assert.ok(nodes['f0-0'].checked)
 ctx.p.rev=2;nodes['t0-0'].value='新版本';ctx.restoreReview()
 assert.equal(nodes['t0-0'].value,'新版本')
})
test('后台重启时只接管剧情页面导航，不缓存接口，不重发生成请求',async()=>{
 const listeners={}
 const ctx={self:{location:{origin:'https://test'},addEventListener:(k,v)=>listeners[k]=v},Response,URL,RECOVERY_HTML:read('reconnect.html'),fetch:async()=>new Response('bad',{status:502})}
 vm.runInNewContext(read('reconnect-worker.js'),ctx)
 function hit(path,method='GET',mode='navigate'){
   let response
   listeners.fetch({request:{url:'https://test'+path,mode,method},respondWith:r=>response=r})
   return response
 }
 assert.equal(hit('/api/drama/generate','POST'),undefined)
 assert.equal(hit('/api/drama/file?id=1'),undefined)
 assert.equal(hit('/api/drama/','GET','cors'),undefined)
 assert.equal(hit('/'),undefined)
 assert.match(await (await hit('/api/drama/')).text(),/重新连接/)
 ctx.fetch=async()=>new Response('working')
 assert.equal(await (await hit('/api/drama/')).text(),'working')
})
test('补图从历史选择，预检反映缺图与实际音色，旧的错误不再显示',async()=>{
 const p={actors:[],phase:'待审稿',views:{back:'b'},clips:[{status:'待生成',versions:[]}],bindings:[{name:'奶奶',voice:'a'}],samples:[{voice:'a'}],plan:{groups:[{shots:[{text:'讲述',speaker:'奶奶'}]}],warnings:['缺少侧面图，请改为正面展示']},angleIssues:['']}
 const ctx={p,esc:x=>x,btn:x=>x,$:x=>x,chosen:x=>x==='castPhoto0',upload:async()=>'person.jpg'}
 vm.runInNewContext(section('function missingPeople','function roleControls'),ctx)
 assert.match(ctx.reviewPhotos(),/奶奶 · 补充人物照/)
 assert.equal((await ctx.selectedPhotos()).actors[0].image,'person.jpg')
 assert.match(ctx.materialSummary(p.plan.groups),/原片声音 1/)
 assert.equal(ctx.currentWarnings().length,0)
})

test('同款补齐缺图和调整，隔离同名异款，支持原样复用及清空',()=>{
 const base={product:'三羊开泰摆台',productImage:'front',category:'摆台',facts:'25×20'}
 const list=[{...base,id:'old',created:1,views:{side:'side',back:'oldBack'},tip:'只拍正面'},
   {...base,id:'other',created:2,productImage:'other',views:{detail:'otherDetail'},tip:'其他款'},
   {...base,id:'last',created:3,views:{back:'back'},tip:''}]
 const nodes={},savedViews={}
 const ctx={list,savedViews,angles:{photo:'front',side:'side',back:'back',closeup:'detail'},$:k=>nodes[k]??={},esc:String,libraryId:'',rememberFacts(){},previewView(){}}
 vm.runInNewContext(section('const viewLabels=', 'function voiceFields()'),ctx)
 ctx.updateLibrary();ctx.reuse('all-last')
 assert.equal(savedViews.photo,'front')
 assert.equal(savedViews.side,'side')
 assert.equal(savedViews.back,'back')
 assert.equal(savedViews.closeup,undefined)
 assert.equal(nodes.tip.value,'只拍正面')
 ctx.reuse('last')
 assert.equal(savedViews.side,undefined)
 assert.equal(nodes.tip.value,'')
 ctx.reuse('old');ctx.reuse('')
 assert.equal(savedViews.photo,undefined)
 assert.equal(nodes.tip.value,'')
})
test('预览复用预加载播放器，流链接失效才回退下载',async()=>{
 const calls=[],box={replaceChildren(v){this.node=v}}
 const ctx={token:'test',File:class {},setTimeout,clearTimeout,release(){},attach(n){n.src='blob'},$:()=>box,
   document:{createElement:type=>({type,play:async()=>{},load(){},removeAttribute(){}})},api:async op=>{calls.push(op);return {url:'/api/drama/stream/'+'a'.repeat(32)}}}
 box.showModal=()=>{box.open=true}
 vm.runInNewContext(section('let warmPreview',"$('viewer').onclose"),ctx)
 const warm=ctx.preparePreview('one')
 await ctx.inspectMedia({id:'one'},'video','原片')
 assert.equal(box.node,warm.video)
 assert.deepEqual(calls,['stream-link?id=one'])
 box.node.onerror()
 await Promise.resolve()
 assert.deepEqual(calls,['stream-link?id=one','file?id=one'])
 const music=ctx.preparePreview('music.wav','audio')
 await ctx.inspectMedia({id:'music.wav',fast:true},'audio','试听分离配乐')
 assert.equal(box.node,music.video)
 assert.equal(box.node.type,'audio')
 assert.deepEqual(calls.slice(2),['stream-link?id=music.wav'])
})

test('一键出镜同步修改动作和离镜勾选，保护手动修改',()=>{
 const shot={speaker:'A女性50岁',action:'A双唇闭合'}
 const nodes={'a0-0':{value:shot.action,dispatchEvent(){this.saved=true}},'f0-0':{checked:true}}
 const ctx={p:{plan:{groups:[{shots:[shot]}]},lipFixes:{'0-0':'A开口'}},$:k=>nodes[k],value:()=>shot.speaker,Event,fitReview(){},alert(){}}
 vm.runInNewContext(section('function applyLipFix','function edit(i)'),ctx)
 ctx.applyLipFix(0,0,{})
 assert.equal(nodes['a0-0'].value,'A开口')
 assert.equal(nodes['f0-0'].checked,false)
 assert.ok(nodes['a0-0'].saved)
 nodes['a0-0'].value='自定义动作';nodes['f0-0'].checked=true
 ctx.applyLipFix(0,0,{})
 assert.equal(nodes['a0-0'].value,'自定义动作')
})
