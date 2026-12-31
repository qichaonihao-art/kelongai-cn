import test from 'node:test'
import assert from 'node:assert/strict'
import {localSlots,together,recognizeProduct} from './performance.mjs'

test('五个状态查询在两个本地处理槽满时仍可运行，完成后按顺序移交',async()=>{
 const busy=new Set(['a','b','submit']),submitting=new Set(['submit'])
 const slots=localSlots(busy,submitting),resumed=[]
 for(let i=0;i<5;i++){
   assert.ok(slots.full()&&slots.canPoll())
   slots.begin(i);busy.add(i)
 }
 assert.equal(slots.canPoll(),false)
 const pending=[0,1,2,3].map(i=>slots.acquire(i).then(()=>resumed.push(i)))
 slots.release(4)
 slots.release('submit')
 await Promise.resolve()
 assert.deepEqual(resumed,[])
 slots.release('a');slots.release('b')
 await Promise.resolve()
 assert.deepEqual(resumed,[0,1])
 slots.release(1);slots.release(0)
 await Promise.all(pending)
 assert.deepEqual(resumed,[0,1,2,3])
 assert.ok(slots.full())
 slots.release(2);slots.release(3)
 assert.equal(busy.size,0)
})
test('并行分支失败仍等待另一支安全退出',async()=>{
 const events=[]
 await assert.rejects(together(async()=>{events.push(1);await Promise.resolve();events.push(3)},()=>{events.push(2);throw Error('stop')}),/stop/)
 assert.deepEqual(events,[1,2,3])
})
test('商品缓存不保存失败、空结果或无哈希的请求，过期重取，限制容量',async()=>{
 const db={}
 await assert.rejects(recognizeProduct(db,'k',async()=>{throw Error('fail')}))
 await assert.rejects(recognizeProduct(db,'k',async()=>' '))
 await recognizeProduct(db,false,async()=>'ok')
 assert.deepEqual(db.productCache,{})
 await recognizeProduct(db,'k',async()=>'old')
 db.productCache.k.until=1
 assert.deepEqual(await recognizeProduct(db,'k',async()=>'new'),{value:'new',hit:false})
 for(let i=0;i<140;i++)await recognizeProduct(db,'k'+i,async()=>'ok')
 assert.equal(Object.keys(db.productCache).length,128)
})
