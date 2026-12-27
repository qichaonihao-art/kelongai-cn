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
