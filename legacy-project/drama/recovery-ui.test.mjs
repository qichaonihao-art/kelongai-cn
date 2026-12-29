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

test('历史任务按北京时间筛选，均价排除旧账和未交付任务',()=>{
 const ctx={}
 vm.runInNewContext(section('function elapsed(', 'function tickClock')+section('const costFlag','let costProject'),ctx)
 const now=Date.parse('2026-12-27T00:01:00+08:00')
 const item={product:'三羊开泰',created:now,phase:'已交付',bill:{total:3,duration:30},timing:{finishedAt:now+60000}}
 const all=[item,{...item,created:now-120000,bill:{total:null,partial:true}},{...item,phase:'待审稿',bill:{total:2}}]
 const stats=ctx.costStats(all)
 assert.equal(stats.count,2);assert.equal(stats.total,5);assert.equal(stats.average,3);assert.equal(stats.minute,6)
 assert.equal(ctx.filterJobs(all,1,'三羊',now).length,2)
 assert.equal(ctx.filterJobs(all,7,'三羊',now).length,3)
 assert.equal(ctx.filterJobs(all,0,'锦鲤',now).length,0)
})

test('任务历史查看费用、继续和复用仅回填表单，不提交生成或继承声音授权',()=>{
 const nodes={},$=k=>nodes[k]??={value:'',showModal(){this.open=true},close(){this.open=false}}
 const x={id:'1',product:'三羊开泰',actors:[{name:'奶奶'}],kind:'video',source:'one.mp4',phase:'已交付',created:1000,serverNow:41000,timing:{finishedAt:41000},bill:{total:4.158,rows:[{model:'LA',type:'drama',cost:4.158,count:4,seconds:33}],duration:33}}
 const ctx={list:[x],token:'a',sending:false,loadingLink:false,current:'',linked:'',value:k=>$(k).value,$,esc:String,confirm:()=>true,release(){},clearShare(){$('voiceConsent').checked=false},reuse:id=>{$('product').value=id},display(){},remote:String,refreshSlot(){},selected:new WeakMap(),addActor:a=>{$('actor').value=a.name},resolutionHint(){},toggle(){},estimate(){},switchProject:()=>true}
 vm.runInNewContext(section('function elapsed(','function tickClock')+section('const costLabels=', 'function statusFor'),ctx)
 ctx.openJobs()
 assert.match($('jobRows').innerHTML,/三羊开泰/)
 const click=act=>ctx.jobAction({target:{closest:()=>({dataset:{act},closest:()=>({dataset:{id:'1'}})})}})
 click('bill')
 assert.match($('billBody').innerHTML,/4.1580/)
 click('open');assert.equal($('projects').value,'1')
 $('voiceConsent').checked=true
 click('reuse')
 assert.equal(ctx.linked,x.source);assert.equal($('actor').value,'奶奶')
 assert.equal($('auto').checked,false);assert.equal($('voiceConsent').checked,false)
})

test('分镜修正先预览，可撤销，保留手工台词，不自动提交视频',async()=>{
 const nodes={},$=id=>nodes[id]??={value:'',showModal(){this.open=true},close(){this.open=false},querySelectorAll:()=>[],dispatchEvent(){}}
 const ctx={$,Event,esc:String,confirm:()=>true,alert:assert.fail,refreshBill(){},epoch:0,fitAllShots(){},btn:()=>'',dirty:true,changed:new Set([0]),rememberReview(){},
   edit:()=>({}),sending:false,p:{plan:{groups:[{}]},clips:[{status:'待生成'}]},api:async op=>{
     assert.equal(op,'suggestEdits')
     return {edits:[{id:'a0-0',before:'旧动作',after:'新动作'},{id:'f0-0',before:true,after:false}]}
   }}
 $('a0-0').value='旧动作';$('f0-0').checked=true;$('t0-0').value='用户台词'
 vm.runInNewContext(section('let reviewCase=', 'function showConflict'),ctx)
 await ctx.previewFix()
 assert.equal($('a0-0').value,'旧动作')
 assert.match($('fixBody').innerHTML,/修改后/)
 ctx.applyRevision()
 assert.equal($('a0-0').value,'新动作')
 assert.equal($('f0-0').checked,false)
 ctx.applyRevision(true)
 assert.equal($('a0-0').value,'旧动作')
 assert.equal($('f0-0').checked,true)
 assert.equal($('t0-0').value,'用户台词')
})

test('忽略逐项确认且保留试生成范围，取消不会提交',()=>{
 const nodes={},$=k=>nodes[k]??={}
 const requests=[]
 const ctx={$,sending:false,btn:()=>'',esc:String,p:{clips:[{status:'待生成'},{status:'待生成'}]},showConflict(){},confirm:()=>false,run:fn=>fn(),api:(op,b)=>requests.push({op,b})}
 vm.runInNewContext(section('let reviewCase=', 'function showConflict'),ctx)
 ctx.displayIssues({review:{op:'generate',key:'case',body:{trial:true},issues:[{segment:1,shot:1},{segment:2,shot:1}]}})
 ctx.toggleIgnore(0);ctx.toggleIgnore(1)
 assert.equal(requests.length,0)
 ctx.confirm=()=>true
 ctx.toggleIgnore(1)
 assert.equal(requests.length,1)
 assert.equal(requests[0].b.trial,true)
 assert.deepEqual([...requests[0].b.approval.ignore],[0,1])
})

test('H3 默认 768P，切换 1080P 同步估价，返回 LA 恢复 480P 增强',()=>{
 const nodes={provider:{value:'h3'},res:{value:'1080p',options:['480p','720p','1080p','768p'].map(value=>({value}))},resolutionHint:{}}
 const ctx={$:k=>nodes[k],value:k=>nodes[k].value}
 vm.runInNewContext(section('function resolutionHint','function sceneOptions')+section('function cost(','function estimate('),ctx)
 ctx.resolutionHint(true)
 assert.equal(nodes.res.value,'768p')
 assert.match(ctx.cost(33,'h3',nodes.res.value),/0.8316/)
 nodes.res.value='1080p'
 ctx.resolutionHint()
 assert.match(ctx.cost(33,'h3',nodes.res.value),/1.6170/)
 nodes.provider.value='la'
 ctx.resolutionHint(true)
 assert.equal(nodes.res.value,'480p')
 assert.equal(nodes.res.disabled,true)
 assert.match(ctx.cost(33),/4.158/)
})

test('转移摘要列出同款和待核对原句，定位对应镜头并转义素材文本',()=>{
 const ctx={p:{rows:[{text:'开头'},{start:29,text:'穿红袜'}],actors:[{name:'奶奶',frameRef:true}],
   guide:{zones:[{line:1,type:'product'}],uncertain:[1]},learningInfo:{exact:1,names:['三羊开泰']},
   plan:{patches:[{line:1,from:'红袜',to:'<新商品>'}],groups:[{shots:[{lines:[0]},{lines:[1]}]}]}},
   btn:(name,fn)=>name+fn,esc:s=>String(s||'').replaceAll('<','&lt;')}
 vm.runInNewContext(section('function guideSummary','function reviewPhotos'),ctx)
 const summary=ctx.guideSummary()
 assert.match(summary,/保留 1 句，调整 1 句/)
 assert.match(summary,/约 29 秒/)
 assert.match(summary,/同款 1 条/)
 assert.match(summary,/优先核对.*goToSpeech\(0,1\)/)
 assert.ok(!summary.includes('<新商品>'))
})

test('简洁审稿和高级分镜共享同一个台词输入框，切换不丢修改、不重复提交',async()=>{
 const home={append(label){label.parentElement=this}}
 const slot={dataset:{copy:'t0-0'},append:home.append}
 const label={parentElement:home}
 const field={parentElement:label,value:'修改后的台词'}
 const nodes={copyDesk:{querySelectorAll:()=>[slot]},advancedReview:{open:false,dataset:{}},'t0-0':field}
 const calls=[]
 const ctx={p:{id:'a',rev:4,plan:{groups:[]},provider:'la'},$:k=>nodes[k],fitAllShots(){},sending:false,
   value:id=>nodes[id].value,materialSummary:()=>'',cost:()=>'',confirm:()=>true,
   api:async(op,b)=>{calls.push([op,b]);return {seconds:8,duration:8}}}
 ctx.run=fn=>ctx.done=fn()
 vm.runInNewContext(section('function copyDesk()', 'function draw(poll'),ctx)
 ctx.switchReview();assert.equal(label.parentElement,slot)
 nodes.advancedReview.open=true;ctx.switchReview();assert.equal(label.parentElement,home)
 nodes.advancedReview.open=false;ctx.switchReview()
 ctx.approveCopy();await ctx.done
 assert.deepEqual(calls.map(x=>x[0]),['quoteCopy','approveCopy'])
 assert.equal(calls[1][1].lines[0],field.value)
 assert.equal(calls[1][1].cap,8)
})

test('局部返工必须主动勾选，勾选不触发高级编辑，也不改动台词',async()=>{
 const nodes={detail:{},allowOneRedo:{checked:true},advancedReview:{dataset:{}},copyDesk:{querySelectorAll:()=>[]}}
 const ctx={$:id=>nodes[id],p:{id:'p',rev:3,director:true,provider:'h3',plan:{groups:[]}},sending:false,
   cost:()=>'',materialSummary:()=>'',confirm:text=>text.includes('额外生成一段')}
 ctx.api=async(op,b)=>{if(op==='approveCopy')ctx.body=b;return {duration:10,seconds:10}}
 ctx.run=fn=>ctx.pending=fn()
 vm.runInNewContext(section("$('detail').oninput=",'let token=')+section('function approveCopy(', 'function draw(poll'),ctx)
 nodes.detail.oninput({target:{id:'allowOneRedo'}})
 assert.equal(nodes.advancedReview.dataset.modified,undefined)
 ctx.approveCopy();await ctx.pending
 assert.equal(ctx.body.allowOneRedo,true)
 assert.doesNotMatch(html.match(/<input [^>]*id=allowOneRedo[^>]*>/)[0],/checked/)
 assert.match(html,/value=clean>干净画面.*value=keep>保留氛围/)
})

test('商品误报可人工放行，取消费用确认时不生成',async()=>{
 const nodes={advancedReview:{dataset:{}},copyDesk:{querySelectorAll:()=>[{dataset:{copy:'line'}}]}}
 let accepted=false,submitted
 const ctx={$:id=>nodes[id],value:()=> '我确认的台词',p:{id:'p',rev:3,product:'摆台',provider:'h3',plan:{groups:[]}},sending:false,
   cost:()=>'',materialSummary:()=>'',confirm:text=>accepted&&text.includes('跳过商品复核')}
 ctx.api=async(op,b)=>{if(op==='approveCopy')submitted=b;return {duration:10,seconds:10,manualKey:'quote'}}
 ctx.run=fn=>ctx.pending=fn()
 vm.runInNewContext(section('function approveCopy(', 'function draw(poll'),ctx)
 ctx.approveCopy(true);await assert.rejects(ctx.pending,/已取消/)
 assert.equal(submitted,undefined)
 accepted=true
 ctx.approveCopy(true);await ctx.pending
 assert.equal(submitted.manualKey,'quote')
 assert.equal(submitted.manualProduct,true)
 assert.equal(submitted.lines[0],'我确认的台词')
})

test('人物框选只输出选区，不打码、不提前上传、不清空文案',async()=>{
 const events=[],calls=[],draws=[]
 const pen={drawImage(){},fillRect(){},strokeRect(){}}
 const canvas={getContext:()=>pen,setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:200,height:300})}
 const nodes={frameCanvas:canvas,frameHelp:{textContent:'场景'},quickPortrait0:{isConnected:true,dispatchEvent:e=>events.push(e.type)},
   frameChoices:{replaceChildren(){},append(){}},grabDialog:{showModal(){},close(){this.onclose()}}}
 const crop={getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1))}),toBlob:cb=>cb(new Blob(['jpeg']))}
 const ctx={$:id=>nodes[id]??={},missingPeople:()=>['主讲人'],p:{id:'p',rev:2,duration:6,plan:{groups:[{shots:[{speaker:'主讲人',lines:[0]}]}]},rows:[{start:0,end:2}]},
   sending:false,dirty:true,File,Event,DataTransfer:class{files=[];items={add:f=>this.files.push(f)}},
   document:{createElement:tag=>tag==='canvas'?crop:{}},api:async(op,b)=>{calls.push(op);return {}},
   createImageBitmap:async()=>({width:400,height:600,close(){}})}
 vm.runInNewContext(section('let grab,serial=','function roomLibrary('),ctx)
 ctx.openPortrait(0)
 await new Promise(r=>setImmediate(r))
 assert.equal(nodes.useFrame.disabled,true)
 canvas.onpointerdown({isPrimary:true,button:0,clientX:130,clientY:170})
 canvas.onpointerup({isPrimary:true,clientX:30,clientY:20})
 assert.equal(nodes.useFrame.disabled,false)
 nodes.useFrame.onclick()
 assert.deepEqual(draws,[[60,40,200,300,0,0,200,300]])
 assert.deepEqual(events,['change','input'])
 assert.deepEqual(calls,['still'])
 assert.equal(nodes.quickPortrait0.files[0].type,'image/jpeg')
 assert.equal(ctx.dirty,true)
})

test('审稿缺图时随费用确认提交描述模式，已选图片优先',async()=>{
 const nodes={advancedReview:{dataset:{}},copyDesk:{querySelectorAll:()=>[]},quickPortrait0:{files:[]}}
 const ctx={$:id=>nodes[id],p:{id:'p',rev:3,sourceCast:true,provider:'h3',plan:{groups:[]}},sending:false,
   missingPeople:()=>['主讲人'],chosen:el=>el.files[0],upload:async()=> 'actor.jpg',
   cost:()=>'',materialSummary:()=>'',confirm:()=>true}
 ctx.api=async(op,b)=>{if(op==='approveCopy')ctx.body=b;return {duration:10,seconds:10}}
 ctx.run=fn=>ctx.pending=fn()
 vm.runInNewContext(section('function approveCopy(', 'function draw(poll'),ctx)
 ctx.approveCopy();await ctx.pending
 assert.equal(ctx.body.useDescription,true)
 nodes.quickPortrait0.files.push({})
 ctx.approveCopy();await ctx.pending
 assert.ok(!ctx.body.useDescription)
 assert.equal(ctx.body.portraits[0].image,'actor.jpg')
})

test('旁白存疑默认保留原分工，确认同人时建议本人续讲，修改旁白不触发高级设置未保存',()=>{
 const nodes={detail:{},advancedReview:{dataset:{}}}
 const ctx={rememberReview(){},p:{speakerReview:{kind:'uncertain'}},roleNames:()=>['奶奶','旁白'],esc:x=>x,$:id=>nodes[id],dirty:false}
 vm.runInNewContext(section("$('detail').oninput=",'let token=')+section('function copyNarrator()', 'function copyDesk()'),ctx)
 assert.match(ctx.copyNarrator(),/value="旁白" selected/)
 ctx.p.speakerReview.strong=true
 assert.match(ctx.copyNarrator(),/value="旁白" selected/)
 ctx.p.speakerReview.strong=false
 ctx.roleNames=()=>['奶奶','孙女','旁白']
 assert.match(ctx.copyNarrator(),/value="旁白" selected/)
 ctx.p.speakerReview={kind:'same',name:'奶奶'}
 assert.match(ctx.copyNarrator(),/value="奶奶" selected/)
 nodes.detail.oninput({target:{id:'copyNarrator'}})
 assert.equal(nodes.advancedReview.dataset.modified,undefined)
})

test('整片收费确认只响应当前明确提交，取消、Esc 和重复打开不沿用上次批准',async()=>{
 let onClose
 const dialog={open:false,returnValue:'submit',showModal(){this.open=true},
   addEventListener(name,fn,options){assert.equal(name,'close');assert.equal(options.once,true);onClose=fn}}
 const body={items:[],replaceChildren(){this.items=[]},append(...nodes){this.items.push(...nodes)}}
 const ctx={$:id=>({productionDialog:dialog,productionSummary:body})[id],document:{createElement:()=>({})}}
 vm.runInNewContext(section('async function confirmProduction','function draw(poll'),ctx)
 const sections=[['生成费','¥1.89'],['本次素材','<img src=x>']]
 const initial=ctx.confirmProduction(sections)
 assert.equal(dialog.returnValue,'')
 assert.equal(body.items[3].textContent,'<img src=x>')
 assert.equal(await ctx.confirmProduction(sections),false)
 dialog.returnValue='submit';dialog.open=false;onClose()
 assert.equal(await initial,true)
 const cancelled=ctx.confirmProduction(sections)
 assert.equal(dialog.returnValue,'')
 dialog.open=false;onClose()
 assert.equal(await cancelled,false)
})
test('长任务默认仅列最近四步，展开后自动刷新不收起，切换项目重置',()=>{
 const fields={},get=id=>fields[id]??={dataset:{},querySelector:()=>null,replaceChildren(){}}
 const ctx={$:get,performance:{now:()=>100},document:{querySelectorAll:()=>[]},esc:String,setInterval:()=>{}}
 vm.runInNewContext(section('const received=', 'const costLabels='),ctx)
 const steps=Array.from({length:9},(_,i)=>({start:1000*i,end:i===8?null:1000*(i+1),label:'环节'+i}))
 const item={id:'a',created:0,serverNow:10000,phase:'分析中',timing:{steps}}
 const trail=get('journey')
 ctx.journey(item)
 assert.doesNotMatch(trail.innerHTML,/环节4/)
 assert.match(trail.innerHTML,/环节5/)
 assert.match(trail.innerHTML,/环节8/)
 ctx.toggleTrail()
 ctx.journey({...item,serverNow:12000})
 assert.match(trail.innerHTML,/环节0/)
 assert.match(trail.innerHTML,/收起记录/)
 ctx.journey({...item,id:'b'})
 assert.doesNotMatch(trail.innerHTML,/环节0/)
 assert.match(trail.innerHTML,/全部 9 步/)
})
