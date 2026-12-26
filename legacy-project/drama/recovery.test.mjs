import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {createDrama} from './service.mjs'
import {providers} from './providers.mjs'

const draft=()=>({groups:[0,1,2,3].map(i=>({seconds:4,start:'坐',end:'笑',shots:[{action:'点头',speaker:'奶奶',seconds:4,lines:[i]}]}))})
const flush=()=>new Promise(r=>setImmediate(r))
function setup(t,overrides={},lookupDramaTask){
 const root=mkdtempSync(join(tmpdir(),'drama-safe-'))
 t.after(()=>rmSync(root,{force:true,recursive:true}))
 const file=join(root,'drama-v1','projects.json')
 const opts={root,lookupDramaTask,mock:{plan:draft,...overrides}}
 let app=createDrama(opts)
 async function call(op,body,owner='a'){
   const req=Readable.from([Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{}))])
   req.method='POST';req.headers={'x-drama-device':owner.repeat(32)}
   const res={writeHead(){},end(s){this.result=JSON.parse(s)}}
   await app.handle(req,res,new URL('http://localhost/api/drama/'+op))
   await flush()
   return res.result
 }
 async function create(owner='a',provider='relay',extra={}){
   const pic=await call('upload?ext=jpg',Buffer.from([255,216,255,217]),owner)
   const result=await call('new',{kind:'text',text:'甲\n乙\n丙\n丁',productImage:pic.id,product:'摆件',actors:[{name:'奶奶',image:pic.id}],bgm:'none',res:'720p',ratio:'9:16',auto:true,provider,...extra},owner)
   assert.ok(result.id,result.error)
 }
 return {call,create,state:async owner=>(await call('list',null,owner))[0],tick:async()=>{app.tick();await flush()},restart(change){
   const db=JSON.parse(readFileSync(file))
   change?.(db.projects[0]);writeFileSync(file,JSON.stringify(db));app=createDrama(opts)
 }}
}
test('提交丢失停止本项目，继续跟踪已受理分段，重启不重发',async t=>{
 let posts=0,polls=0
 const a=setup(t,{submit:async()=>{if(++posts===1)throw Error('timeout');return 'known'},poll:async()=>{polls++;return {status:'processing'}}})
 await a.create();await a.tick();a.restart();await a.tick();await a.tick()
 const p=await a.state()
 assert.equal(posts,2);assert.equal(polls,2)
 assert.deepEqual(p.clips.map(x=>x.status),['结果未知','生成中','待生成','待生成'])
 assert.match((await a.call('generate',p)).error,/异常/)
})
test('两笔未知不占其他供应商名额，同渠道仍限两路',async t=>{
 const posts=[]
 const a=setup(t,{submit:async p=>{posts.push(p.provider);throw Error('timeout')}})
 await a.create();await a.tick();await a.create('b');await a.tick()
 assert.equal(posts.length,2)
 await a.create('c','wan');await a.tick()
 assert.deepEqual(posts,['relay','relay','wan','wan'])
})
test('原单编号恢复只做查询，查询异常自动重试有上限',async t=>{
 let posts=0,polls=0,now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const a=setup(t,{submit:async()=>{posts++;throw Error('offline')},poll:async(_,id)=>{assert.match(id,/^original-/);polls++;throw Error('offline')}},id=>'original-'+id)
 await a.create();await a.tick();a.restart();await a.tick()
 assert.equal(polls,2)
 for(let i=0;i<6;i++){now+=61000;await a.tick()}
 assert.equal(polls,8);assert.equal(posts,2)
 const p=await a.state();assert.equal(p.clips[0].retryAt,0);assert.equal(p.clips[2].status,'待生成')
})
test('分镜校验失败后仅重跑分镜，旧版本错误草稿也能恢复',async t=>{
 let plans=0,analysis=0
 const a=setup(t,{analyze:async()=>{analysis++;return {rows:['甲','乙','丙','丁'].map(text=>({text}))}},plan:p=>{
   if(++plans===1)return {groups:draft().groups.slice(0,1)}
   assert.match(p.planError,/遗漏/)
   return draft()
 }})
 const source=(await a.call('upload?ext=mp4',Buffer.from('0000ftypisom'))).id
 await a.create('a','wan',{kind:'video',source,auto:false})
 const p=await a.state();assert.equal(p.phase,'分析中断');assert.equal(p.draft,undefined)
 a.restart(x=>{x.draft={groups:draft().groups.slice(0,1)}})
 await a.call('retryAnalysis',p)
 assert.equal((await a.state()).phase,'待审稿')
 assert.equal(plans,2);assert.equal(analysis,1)
})
test('商品图与学习资料只读一次，错误信息进入修正提示',async t=>{
 let vision=0,learning=0,plans=0
 t.mock.method(globalThis,'fetch',async(_,o)=>{
   const b=JSON.parse(o.body)
   if(b.model==='vision')vision++
   else if(++plans===2)assert.match(b.messages[0].content,/遗漏/)
   return Response.json({choices:[{message:{content:b.model==='vision'?'摆件':'{}'}}]})
 })
 const ops=providers({keys:{deepseekApiKey:'test',arkApiKey:'test'},vision:'vision',deep:'https://mock.invalid',learn:()=>{learning++;return 'example'}},'',null,()=> 'https://mock.invalid/img')
 const p={actors:[]}
 await ops.plan(p);p.planError='原句有遗漏';await ops.plan(p)
 assert.deepEqual([vision,learning,plans],[1,1,2])
})
test('供应商明确失败也停止后续排队，只有人工重做时恢复提交',async t=>{
 let posts=0
 const a=setup(t,{submit:async()=>String(++posts),poll:async()=>({status:'failed'})})
 await a.create();await a.tick();await a.tick();await a.tick()
 const p=await a.state()
 assert.equal(p.phase,'已暂停');assert.equal(posts,2)
 assert.deepEqual(p.clips.map(x=>x.status),['失败','失败','待生成','待生成'])
 assert.ok((await a.call('redo',{id:p.id,rev:p.rev,index:0,group:p.plan.groups[0]})).ok)
 await a.tick();assert.equal(posts,3)
})
