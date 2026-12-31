import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createLA,laTask} from './youkou.mjs'
import {prepare} from './plan.mjs'

const base='https://api.youkou.cc/v1',p={id:'one',res:'480p',ratio:'9:16'},g={seconds:10}
const catalog=()=>Response.json({data:[{model:'Wan3.0-Video',resolutions:['480P'],endpoint:'/v1/videos'}]})
const ref={images:['a.jpg'],audio:[],prompt:'图1：商品'}
test('LA 缺少密钥、未开放、非480P均不能提交，保留原分段编号',async()=>{
 let n=0
 const api=createLA(null,'test',async()=>{n++;return Response.json({data:[]})})
 await assert.rejects(createLA(null,'',()=>{n++}).ready(),/密钥/)
 for(const res of ['720p','1080p'])await assert.rejects(api.submit({...p,res},g,ref,'sample01'),/480P/)
 assert.equal(n,0)
 await assert.rejects(api.submit(p,g,ref,'sample01'),e=>e.beforeSend&&/未开放/.test(e.message))
 assert.equal(n,1)
 assert.equal(laTask('video_122'),'122')
 assert.throws(()=>laTask('../abc'))
})
test('LA 跨段复用图片和声音，M4A 转 WAV，按顺序引用，不把原片送入生成',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'la-test-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const path=name=>join(dir,name)
 writeFileSync(path('a.jpg'),Buffer.from([255,216,255,217]))
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=d=2','-c:a','aac',path('v.m4a')])
 const uploads=[],orders=[]
 const api=createLA(path,'test',async(url,o)=>{
   assert.equal(o.headers.Authorization,'Bearer test')
   assert.equal(o.redirect,'manual')
   if(url===base+'/catalog')return catalog()
   if(url===base+'/media/uploads'){
     assert.deepEqual([...o.body.keys()],['file'])
     const f=o.body.get('file')
     uploads.push(f.type)
     if(f.type==='audio/wav')assert.equal(Buffer.from(await f.arrayBuffer()).toString('ascii',8,12),'WAVE')
     return Response.json({media_id:f.type,status:'ready'},{status:201})
   }
   assert.equal(url,base+'/videos')
   const b=JSON.parse(o.body)
   assert.deepEqual(b,{model:'Wan3.0-Video',resolution:'480P',aspect_ratio:'9:16',duration_seconds:10,
     prompt:'@图1：商品\n@音频1仅参考奶奶音色',input_images:[{media_id:'image/jpeg'}],input_audios:[{media_id:'audio/wav'}]})
   orders.push(o.headers['Idempotency-Key'])
   return Response.json({id:orders.length,status_url:'/v1/tasks/'+orders.length},{status:202})
 })
 const run=id=>api.submit(p,g,{...ref,prompt:ref.prompt+'\n音频1仅参考奶奶音色',audio:['v.m4a']},id)
 assert.deepEqual(await Promise.all([run('attempt01'),run('attempt02')]),['1','2'])
 assert.deepEqual(uploads,['image/jpeg','audio/wav'])
 assert.deepEqual(orders,['attempt01','attempt02'])
})
test('LA 查询原任务并取回视频，签名地址不携带密钥，失败不重发',async()=>{
 let calls=0
 const api=createLA(null,'test',async(url,o)=>{
   calls++
   if(url===base+'/tasks/77')return Response.json({status:'completed',id:'77'})
   if(url===base+'/tasks/77/content')return Response.redirect('https://storage.invalid/out.mp4',302)
   assert.equal(url,'https://storage.invalid/out.mp4')
   assert.equal(o.headers,undefined)
   return new Response('done')
 })
 assert.equal((await api.poll('77')).status,'completed')
 assert.equal(await (await api.content('77')).text(),'done')
 assert.equal(calls,3)
 let orders=0
 const lost=createLA(null,'test',async url=>{
   if(url.endsWith('/catalog'))return catalog()
   orders++;throw Error('timeout')
 })
 await assert.rejects(lost.submit(p,g,{...ref,images:[]},'attempt03'),/timeout/)
 assert.equal(orders,1)
})
test('LA 目录兼容公开调用名、稳定编号和多端点，严格检查480P',async()=>{
 const ready=(...data)=>createLA(null,'test',async url=>{
   assert.equal(url,base+'/catalog')
   return Response.json({data})
 }).ready()
 const item={id:'Wan3.0-Video',endpoints:['/v1/videos'],resolutions:['480P']}
 await ready(item)
 await ready({name:item.id,model:'mdl_abc',parameters:{'/v1/videos':{fields:{resolution:{status:'supported',allowed_values:['480P']}}}}})
 await assert.rejects(ready({...item,id:'Wan3.0-Video-BL'}),/未找到调用名/)
 await assert.rejects(ready({...item,endpoints:['/v1/chat/completions']}),/视频生成接口/)
 await assert.rejects(ready({...item,available:false}),/暂不可用/)
 await assert.rejects(ready({...item,api_status:'temporarily_delisted'}),/暂时下架/)
 await assert.rejects(ready({...item,resolutions:['720P']}),/480P/)
 await assert.rejects(ready(item,item),/多条同名/)
})
test('LA 从视频端点 resolution.values 校验，预检只查目录，建单锁定 480P',async()=>{
 for(const path of ['/v1/videos','/videos']){
  const requests=[]
  const row={id:'mdl_example',name:'Wan3.0-Video',endpoints:[path],parameters:{[path]:{fields:{resolution:{status:'supported',values:['480P','720P','1080P'],default:'480P'}}}}}
  const api=createLA(null,'test',async(url,opts)=>{
   requests.push(url)
   if(url===base+'/catalog')return Response.json({data:[row]})
   assert.equal(url,base+'/videos')
   assert.equal(JSON.parse(opts.body).resolution,'480P')
   return Response.json({id:'123'},{status:202})
  })
  await api.ready()
  assert.deepEqual(requests,[base+'/catalog'])
  await api.submit(p,g,{...ref,images:[]},'sample01')
  assert.deepEqual(requests,[base+'/catalog',base+'/videos'])
 }
})
test('LA 不依据默认值、价格或其他模型的分辨率提交，也不忽略端点禁用',async()=>{
 const check=resolution=>createLA(null,'test',async()=>Response.json({data:[{
  name:'Wan3.0-Video',endpoints:['/v1/videos'],pricing:{resolution:'480P'},
  parameters:{'/v1/videos':{fields:{resolution}}}
 }]})).ready()
 await assert.rejects(check({status:'supported',values:['720P'],default:'480P'}),/未列出 480P/)
 await assert.rejects(check({status:'unsynced',values:['480P']}),/未确认/)
 await assert.rejects(check({status:'supported',default:'480P'}),/缺少分辨率列表/)
})
test('端点声明不支持的比例、时长、参考图或音频在上传前拦截，缓存仍逐次校验',async()=>{
 let calls=0
 const api=createLA(null,'test',async url=>{
  calls++;assert.equal(url,base+'/catalog')
  return Response.json({data:[{id:'mdl_demo',name:'Wan3.0-Video',parameters:{'/v1/videos':{fields:{
   resolution:{status:'supported',values:['480P']},aspect_ratio:{status:'supported',values:['9:16']},
   duration_seconds:{status:'supported',values:['10']},input_images:{status:'supported',max_count:1},
   input_audios:{status:'unsupported'},prompt:{max_length:10}
  }}}}]})
 })
 await api.ready({ratio:'9:16',seconds:10,images:1})
 for(const spec of [{ratio:'16:9'},{seconds:9},{images:2},{audios:1},{prompt:'很长的提示词'.repeat(4)}])await assert.rejects(api.ready(spec),/LA/)
 await assert.rejects(api.submit(p,g,{...ref,audio:['a.wav']},'a'),e=>e.beforeSend&&/input_audios/.test(e.message))
 assert.equal(calls,1)
})
test('进行中不误停，回执编号冲突不跟错任务',async()=>{
 const poll=data=>createLA(null,'test',async()=>Response.json(data)).poll('72')
 assert.equal((await poll({status:'in_progress',id:'video_72'})).status,'running')
 await assert.rejects(poll({id:73,status_url:'/v1/tasks/72',status:'completed'}),/不一致/)
 await assert.rejects(poll({id:'73',task_id:72,status:'completed'}),/不一致/)
})
test('签名下载异常改用原任务流式下载，不重新生成，不向 CDN 发送密钥',async()=>{
 const calls=[]
 const api=createLA(null,'test',async(url,o)=>{
  calls.push(url)
  assert.ok(!o.method||o.method==='GET')
  if(url.startsWith('https://cdn.invalid')){assert.equal(o.headers,undefined);return new Response('',{status:403})}
  assert.equal(o.headers.Authorization,'Bearer test')
  if(url.endsWith('?delivery=stream'))return new Response('video')
  return Response.redirect('https://cdn.invalid/file',302)
 })
 assert.equal(await (await api.content(23)).text(),'video')
 assert.deepEqual(calls,[base+'/tasks/23/content','https://cdn.invalid/file',base+'/tasks/23/content?delivery=stream'])
})
test('报错显示接口阶段和字段，不输出服务商原始消息和鉴权信息',async()=>{
 const api=createLA(null,'test',async()=>Response.json({error:{message:'sensitive',code:'validation_error',param:'resolution'}},{status:400}))
 await assert.rejects(api.ready(),e=>/读取目录 HTTP 400/.test(e.message)&&/resolution/.test(e.message)&&!e.message.includes('sensitive'))
})
test('LA 素材未就绪不创建视频，也不缓存无效编号',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'la-ready-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'a.jpg'),Buffer.from([255,216,255,217]))
 let uploads=0,orders=0
 const api=createLA(id=>join(dir,id),'test',async url=>{
   if(url===base+'/catalog')return catalog()
   if(url===base+'/media/uploads')return Response.json({media_id:'image',status:++uploads===1?'processing':'ready'},{status:201})
   orders++;return Response.json({task_id:123},{status:202})
 })
 await assert.rejects(api.submit(p,g,ref,'k'),e=>e.beforeSend&&/就绪/.test(e.message))
 assert.equal(orders,0)
 assert.equal(await api.submit(p,g,ref,'k'),'123')
 assert.equal(uploads,2);assert.equal(orders,1)
})
test('LA 503 受理未知不自动重发，项目暂停后取消尚未发出的错峰请求',async()=>{
 const project={...p,phase:'分段生成'}
 const posts=[]
 const api=createLA(null,'test',async(url,options)=>{
   if(url===base+'/catalog')return catalog()
   posts.push(options.headers['Idempotency-Key'])
   return Response.json({error:{code:'media_processing_pending'}},{status:503})
 })
 const submit=id=>api.submit(project,g,{images:[],audio:[],prompt:'摆件'},id)
 const first=submit('first').catch(e=>{project.phase='已暂停';throw e})
 const second=submit('second')
 await assert.rejects(first,e=>!e.rejected&&!e.beforeSend&&/尚未确认/.test(e.message))
 await assert.rejects(second,e=>e.laCancelled&&e.beforeSend)
 assert.deepEqual(posts,['first'])
})

test('H3 普通版两档直出，校验时长、素材和调用名，不发送万相专用参数',async()=>{
 const model='MiniMax H3视频生成'
 const row={model,parameters:{'/v1/videos':{fields:{resolution:{values:['768p','1080p']},seconds:{min:4,max:15},count:{status:'supported'}}}}}
 const other={...row,model:model+'自部署30s'}
 await assert.rejects(createLA(null,'test',async()=>Response.json({data:[other]}),{h3:true}).ready({res:'768p'}),/未找到调用名/)
 for(const res of ['768p','1080p']){
   let sent
   const api=createLA(()=>new URL('youkou.test.mjs',import.meta.url),'test',async(url,o)=>{
     if(url===base+'/catalog')return Response.json({data:[other,row]})
     if(url===base+'/media/uploads')return Response.json({media_id:o.body.get('file').type,status:'ready'},{status:201})
     assert.equal(url,base+'/videos')
     sent=JSON.parse(o.body)
     return Response.json({id:123,status_url:'/v1/tasks/123'},{status:202})
   },{h3:true})
   for(const bad of [{res:'480p'},{seconds:16},{seconds:3},{images:10},{audios:1,images:0},{images:2,audios:4}])
     await assert.rejects(api.ready({res,...bad}))
   assert.equal(sent,undefined)
   await api.submit({...p,res},g,{...ref,audio:['v.wav']},'sample01')
   assert.deepEqual(sent,{model,resolution:res,aspect_ratio:'9:16',duration_seconds:10,prompt:'@图1：商品',input_images:[{media_id:'image/jpeg'}],input_audios:[{media_id:'audio/wav'}]})
 }
})

test('场景图与演员造型复用同一原片截图时，prepare 去重并复用同一图号避免 H3 422',()=>{
 const proj={
   provider:'h3',res:'1080p',ratio:'9:16',product:'摆台',facts:'实情',productImage:'prod.jpg',views:{},
   roomMode:'frame',rooms:[{id:'A',name:'客厅',description:'木桌',image:'same.jpg',audited:'same.jpg',frameAt:1.5}],
   actors:[{name:'奶奶',image:'same.jpg',frameRef:true}]
 }
 const group={room:'A',seconds:6,start:'开场',end:'结束',shots:[{seconds:6,speaker:'奶奶',text:'你好',action:'对镜头'}]}
 const built=prepare(proj,group)
 assert.deepEqual(built.images,['prod.jpg','same.jpg'])
 assert.match(built.prompt,/图2：本镜环境/)
 assert.match(built.prompt,/图2：奶奶/)
 assert.doesNotMatch(built.prompt,/图3：/)
})

function uploadFixture(statuses,{sleep=async()=>{},orderStatus=202,h3=true}={}){
 const uploads=[],orders=[],retries=[]
 const project={...p,res:h3?'1080p':'480p',phase:'分段生成'}
 const row={model:'MiniMax H3视频生成',resolutions:['1080p'],endpoint:'/v1/videos'}
 const api=createLA(()=>new URL('youkou.test.mjs',import.meta.url),'test',async(url,o)=>{
   if(url===base+'/catalog')return h3?Response.json({data:[row]}):catalog()
   if(url===base+'/media/uploads'){
     const file=o.body.get('file')
     assert.ok(file.size>0)
     uploads.push(file.type)
     const status=statuses.shift()??201
     if(status instanceof Error)throw status
     return Response.json(status===201?{media_id:'ref'+uploads.length,status:'ready'}:{},{status})
   }
   assert.equal(url,base+'/videos')
   orders.push({key:o.headers['Idempotency-Key'],body:JSON.parse(o.body)})
   return Response.json({id:123},{status:orderStatus})
 },{h3,sleep})
 const submit=(id,refs=ref)=>api.submit(project,g,refs,id,(metrics,issue)=>retries.push({metrics,issue}))
 return {submit,uploads,orders,retries,project}
}

test('H3 408 只重传中断的音频，原图片和提交编号不变',async()=>{
 const {submit,uploads,orders,retries}=uploadFixture([201,408,201])
 await submit('one',{...ref,audio:['voice.wav']})
 assert.deepEqual(uploads,['image/jpeg','audio/wav','audio/wav'])
 assert.equal(orders.length,1)
 assert.equal(orders[0].key,'one')
 assert.deepEqual(orders[0].body.input_images,[{media_id:'ref1'}])
 assert.deepEqual(orders[0].body.input_audios,[{media_id:'ref3'}])
 assert.match(retries[0].issue,/HTTP 408.*音频/)
})
test('多段共享同一上传重试，连续超时不下单，手动重试可恢复',async()=>{
 const {submit,uploads,orders,retries}=uploadFixture([408,408,408,201])
 const results=await Promise.allSettled([submit('a'),submit('b')])
 for(const x of results){
   assert.equal(x.status,'rejected')
   assert.ok(x.reason.beforeSend)
   assert.match(x.reason.message,/MiniMax H3 上传素材超时 HTTP 408.*未提交视频/)
 }
 assert.equal(uploads.length,3)
 assert.equal(retries.length,2)
 assert.equal(orders.length,0)
 await submit('c')
 assert.equal(uploads.length,4)
 assert.equal(orders.length,1)
})
test('本地超时和断连可恢复，暂停时不再上传或下单',async()=>{
 const a=uploadFixture([new DOMException('timeout','TimeoutError'),new TypeError('fetch failed',{cause:{code:'ECONNRESET'}}),201],{h3:false})
 await a.submit('a')
 assert.equal(a.uploads.length,3)
 assert.equal(a.orders.length,1)
 const b=uploadFixture([408,201],{sleep:async()=>{b.project.phase='已暂停'}})
 await assert.rejects(b.submit('b'),e=>e.laCancelled&&e.beforeSend)
 assert.equal(b.uploads.length,1)
 assert.equal(b.orders.length,0)
})
test('素材参数或权限错误不重传，视频下单 408 绝不重发',async()=>{
 for(const status of [400,401,403,413,422]){
   const a=uploadFixture([status])
   await assert.rejects(a.submit('a'),e=>e.beforeSend&&e.rejected)
   assert.equal(a.uploads.length,1)
   assert.equal(a.orders.length,0)
 }
 const b=uploadFixture([201],{orderStatus:408})
 await assert.rejects(b.submit('b'),e=>!e.beforeSend&&!e.rejected&&/提交视频 HTTP 408/.test(e.message))
 assert.equal(b.orders.length,1)
 assert.equal(b.retries.length,0)
})

test('SD 2.6 Flash XX 只发 480P，校验时长、图片音频绑定和目录，保留订单',async t=>{
 const name='sd2.6 Flash 按秒 XX'
 const dir=mkdtempSync(join(tmpdir(),'sdxx-test-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const path=id=>join(dir,id)
 for(const id of ['a.jpg','b.wav'])writeFileSync(path(id),'data')
 let uploads=0,posts=0
 const api=createLA(path,'test',async(url,options)=>{
   if(url.endsWith('/catalog'))return Response.json({data:[{name,parameters:{'/v1/videos':{fields:{
     resolution:{status:'supported',values:['480P','720P']},duration_seconds:{min:4,max:30}
   }}}}]})
   if(url.endsWith('/media/uploads'))return Response.json({status:'ready',media_id:'m'+(++uploads)},{status:201})
   if(url.endsWith('/tasks/42'))return Response.json({id:'42',status:'completed'})
   assert.equal(url,base+'/videos')
   posts++
   assert.equal(options.headers['Idempotency-Key'],'once')
   assert.deepEqual(JSON.parse(options.body),{model:name,resolution:'480P',aspect_ratio:'9:16',duration_seconds:30,
     input_images:[{media_id:'m1'}],input_audios:[{media_id:'m2'}],prompt:'@图1：商品'})
   return Response.json({id:'42'},{status:202})
 },{sdxx:true})
 await assert.rejects(api.submit({...p,res:'720p'},g,ref,'a'),/480P/)
 for(const seconds of [3,31])await assert.rejects(api.ready({...p,seconds}),/4 至 30/)
 await assert.rejects(api.ready({...p,audios:1,images:0}),/声音需要/)
 await assert.rejects(createLA(path,'test',async()=>catalog(),{sdxx:true}).ready(p),/未找到调用名/)
 const id=await api.submit({...p,adaptive:true,segmentMax:30},{seconds:30},{...ref,audio:['b.wav']},'once')
 assert.equal(id,'42')
 assert.equal((await api.poll(id)).status,'completed')
 assert.equal(posts,1)
})

test('三个渠道共用三个上传槽，失败后释放，不产生视频订单',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'shared-upload-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'a.jpg'),'jpeg')
 const gate={next:0}
 let peak=0,running=0,total=0,release
 const barrier=new Promise(resolve=>{release=resolve})
 const models=['Wan3.0-Video','MiniMax H3视频生成','sd2.6 Flash 按秒 XX']
 const apis=models.map((model,i)=>createLA(id=>join(dir,id),'test',async url=>{
   if(url.endsWith('/catalog'))return Response.json({data:[{model,resolutions:[i===1?'768p':'480P'],endpoint:'/v1/videos'}]})
   assert.ok(url.endsWith('/media/uploads'))
   total++
   peak=Math.max(peak,++running)
   if(total===3)release()
   await barrier
   running--
   return Response.json({},{status:422})
 },{gate,h3:i===1,sdxx:i===2}))
 await Promise.all(Array.from({length:10},(_,i)=>assert.rejects(apis[i%3].submit({...p,id:String(i),res:i%3===1?'768p':'480p'},g,ref,'k'+i),/422/)))
 assert.equal(total,10)
 assert.equal(peak,3)
 assert.equal(gate.uploads,0)
})

test('同一段参考图并发、乱序完成仍按输入顺序提交一次',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'la-order-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const images=['a.jpg','b.jpg','c.jpg','d.jpg']
 images.forEach((name,i)=>writeFileSync(join(dir,name),Buffer.from([255,216,255,i,217])))
 let active=0,peak=0,orders=0
 const api=createLA(id=>join(dir,id),'test',async(url,o)=>{
   if(url===base+'/catalog')return catalog()
   if(url===base+'/media/uploads'){
     peak=Math.max(peak,++active)
     const i=Buffer.from(await o.body.get('file').arrayBuffer())[3]
     await new Promise(done=>setTimeout(done,i?5:35))
     active--
     return Response.json({media_id:'id'+i,status:'ready'},{status:201})
   }
   orders++
   assert.deepEqual(JSON.parse(o.body).input_images,images.map((_,i)=>({media_id:'id'+i})))
   return Response.json({id:1,status_url:'/v1/tasks/1'},{status:202})
 })
 await api.submit(p,g,{...ref,images},'attempt01')
 assert.deepEqual([peak,orders],[3,1])
})
