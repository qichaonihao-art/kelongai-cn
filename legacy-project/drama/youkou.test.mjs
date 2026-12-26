import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createLA,laTask} from './youkou.mjs'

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
     return Response.json({media_id:f.type},{status:201})
   }
   assert.equal(url,base+'/videos')
   const b=JSON.parse(o.body)
   assert.deepEqual(b,{model:'Wan3.0-Video',count:1,resolution:'480P',aspect_ratio:'9:16',duration_seconds:10,output_format:'mp4',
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
