import test from 'node:test'
import assert from 'node:assert/strict'
import {dramaTransfer} from './transfer.mjs'
import {fileURLToPath} from 'node:url'

const id='a'.repeat(32)+'.mp4'
const env={OSS_BUCKET:'demo',OSS_ACCESS_KEY_ID:'example',OSS_ACCESS_KEY_SECRET:'private',OSS_REGION:'test',OSS_USE_INTERNAL:'0'}
const options=()=>({db:{},save(){},path:()=>fileURLToPath(import.meta.url),env})
test('enhanced clip uploads once, signs transiently and cleans up only its own prefix',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,o)=>{
   calls.push([o.method,new URL(url).pathname])
   if(o.body)await new Response(o.body).arrayBuffer()
   return new Response(null,{status:204})
 })
 const opts=options(),transfer=dramaTransfer(opts)
 assert.deepEqual(await transfer.link('../'+id),{})
 transfer.warm(id)
 const [a,b]=await Promise.all([transfer.link(id),transfer.link(id)])
 assert.ok(a.size>0&&a.size===b.size)
 assert.ok(new URL(a.url).searchParams.has('Signature'))
 assert.ok(!JSON.stringify(opts.db).includes('Signature'))
 await dramaTransfer(opts).link(id)
 opts.db.transfers[id].until=0
 opts.db.transfers['../other']={...opts.db.transfers[id]}
 await transfer.cleanup()
 assert.deepEqual(calls,['PUT','DELETE'].map(m=>[m,'/drama-delivery-v1/'+id]))
 assert.equal(opts.db.transfers[id],undefined)
})
test('missing config, disabled transfers and failed uploads keep platform fallback',async t=>{
 let requests=0
 t.mock.method(globalThis,'fetch',async(url,o)=>{
   requests++;await new Response(o.body).arrayBuffer()
   return new Response('failure',{status:403})
 })
 for(const override of [{env:{}},{disabled:true},{env:{...env,DRAMA_OSS:'0'}},{}]){
   const transfer=dramaTransfer({...options(),...override})
   assert.deepEqual(await transfer.link(id),{})
   assert.deepEqual(await transfer.link(id),{})
 }
 assert.equal(requests,1)
})

test('轻剪 fast 接口可加速已有 H3 两档及增强片段，不签发原片、增强前文件或其他设备素材',async t=>{
 const {createDrama}=await import('./service.mjs')
 const {mkdtempSync,writeFileSync,mkdirSync,rmSync}=await import('node:fs')
 const {tmpdir}=await import('node:os')
 const {join}=await import('node:path')
 const {createHash}=await import('node:crypto')
 const root=mkdtempSync(join(tmpdir(),'h3-delivery-')),dir=join(root,'drama-v1')
 mkdirSync(dir)
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const device='a'.repeat(32),owner=createHash('sha256').update(device).digest('hex')
 const ids=[1,2,3,4,5].map(n=>String(n).repeat(32)+'.mp4')
 const files=Object.fromEntries(ids.map(id=>[id,{owner}]))
 for(const id of ids)writeFileSync(join(dir,id),'test')
 const projects=['768p','1080p','480p'].map((res,i)=>({id:String(i),owner,res,provider:i===2?'la':'h3',source:ids[3],
   clips:[{status:'已完成',selected:0,versions:[{id:ids[i],enhanced:i===2}]}]}))
 projects[2].clips[0].enhance={source:ids[4]}
 writeFileSync(join(dir,'projects.json'),JSON.stringify({projects,files,cache:{}}))
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,o)=>{
   calls.push(new URL(url).pathname)
   await new Response(o.body).arrayBuffer()
   return new Response(null,{status:204})
 })
 t.mock.method(globalThis,'setInterval',()=>({unref(){}}))
 const old=process.env
 let app
 try{
   process.env={...env,OSS_MEDIA_PUBLIC_ENDPOINT:'https://oss.invalid'}
   app=createDrama({root,keys:{}})
 }finally{process.env=old}
 async function fast(id,key=device){
   let response
   await app.handle({method:'GET',headers:{'x-drama-device':key}},{writeHead(){},end(s){response=JSON.parse(s)}},new URL('http://localhost/api/drama/fast?id='+id))
   return response
 }
 assert.ok(!(await fast(ids[0],'b'.repeat(32))).url)
 for(const id of ids.slice(3))assert.deepEqual(await fast(id),{})
 assert.equal(calls.length,0)
 for(const id of ids.slice(0,3)){
   const result=await fast(id)
   assert.equal(result.size,4)
   assert.equal(new URL(result.url).pathname,'/drama-delivery-v1/'+id)
   assert.equal((await fast(id)).size,4)
 }
 assert.equal(calls.length,3)
})
