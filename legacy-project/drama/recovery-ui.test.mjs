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
