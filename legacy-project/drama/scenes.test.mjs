import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDrama} from './service.mjs'
import {prepare} from './plan.mjs'
import {providers} from './providers.mjs'
import {arrange} from './strategy.mjs'
import {mkdtempSync,writeFileSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
test('相同地点跨段复用，插镜只带商品与当前地点，换房间不能合并',()=>{
 const p={quality:true,roomMode:'auto',adaptive:true,actors:[],productImage:'product',segmentMax:30,rooms:[{id:'A',image:'hall'},{id:'B',image:'desk'}],rows:[{text:'甲'},{text:'乙'}]}
 const groups=['A','B'].map((room,i)=>({room,seconds:10,shots:[{lines:[i],speaker:'女',seconds:10,action:'展示'}]}))
 const plan=arrange(p,{groups,strategy:'talk',inserts:[{room:'B',at:2,seconds:4,action:'桌面'}]})
 assert.deepEqual(plan.groups.map(x=>x.room),['A','B','B'])
 assert.deepEqual(prepare(p,plan.groups.at(-1)).images,['product','desk'])
})
test('Nano 场景请求携带参考帧链接，自由生成不携带',async()=>{
 const calls=[]
 const ops=providers({keys:{},nano:async(a,b,data)=>{calls.push(data);return {task_id:'t'}}},'',null,id=>'https://test.invalid/'+id)
 await ops.draw('test','9:16',['a','b']);await ops.draw('test','9:16')
 assert.deepEqual(calls[0].image_urls,['https://test.invalid/a','https://test.invalid/b'])
 assert.ok(!calls[1].image_urls)
})
test('真实抽帧、五张上限、旧项目复用、按张确认、设备隔离和恢复查询',async t=>{
 const root=mkdtempSync(join(tmpdir(),'rooms-'))
 t.after(()=>rmSync(root,{force:true,recursive:true}))
 const file=join(root,'test.mp4')
 execFileSync(process.env.DRAMA_FFMPEG||'ffmpeg',['-v','error','-f','lavfi','-i','color=red:s=180x320:d=2','-c:v','libx264',file])
 const rooms=Array.from({length:6},(_,i)=>({name:'地点'+i,id:'R'+i,times:[.2+i*.1]}))
 const groups=[...rooms,rooms[0]].map((r,i)=>({room:r.id,seconds:4,start:'坐',end:'笑',shots:[{speaker:'主讲',action:'看镜头',lines:[i],seconds:4}]}))
 let draws=0,stop=false
 const mock={analyze:async()=>({rows:groups.map(()=>({text:'测试'})),duration:2}),plan:async()=>structuredClone({rooms,groups}),
   draw:async(prompt,size,refs)=>{assert.equal(readFileSync(join(root,'drama-v1',refs[0])).readUInt16BE(),0xffd8);return 'task'+(++draws)},
   picture:async()=>stop?null:'ok',download:async(_,out)=>writeFileSync(out,'ok')}
 const app=createDrama({root,mock})
 async function call(op,body,user='a'){
   const req=Readable.from([Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{}))])
   req.method='POST';req.headers={'x-drama-device':user.repeat(32)}
   const res={writeHead(){},end(s){this.result=Buffer.isBuffer(s)?s:JSON.parse(s)}}
   await app.handle(req,res,new URL('http://localhost/api/drama/'+op))
   return res.result
 }
 const state=async()=>{
   for(let i=0;i<300;i++){
     const [p]=await call('list')
     if(!p.working){assert.equal(p.phase,'待审稿',p.error);return p}
     await new Promise(r=>setTimeout(r,20))
   }
   throw Error('timeout')
 }
 const source=(await call('upload?ext=mp4',readFileSync(file))).id
 const pic=(await call('upload?ext=jpg',Buffer.from([255,216,255,217]))).id
 const body={quality:true,roomMode:'auto',kind:'video',source,productImage:pic,product:'摆台',provider:'la',ratio:'9:16',bgm:'none'}
 assert.ok((await call('new',body)).id)
 let p=await state()
 assert.equal(draws,5);assert.match(p.rooms[5].error,/上限/)
 assert.equal(prepare(p,p.plan.groups[6]).images[1],p.rooms[0].image)
 const room=extra=>call('room',{id:p.id,rev:p.rev,roomIndex:5,...extra})
 assert.ok((await room({})).error)
 stop=true;await room({confirmed:true});p=await state()
 assert.equal(draws,6);assert.ok(p.rooms[5].job.remote)
 stop=false;await room({resume:true});p=await state()
 assert.equal(draws,6);assert.ok(p.rooms[5].image)
 await call('new',body);p=await state()
 assert.equal(draws,6);assert.ok(p.rooms.every(r=>r.image))
 assert.ok((await room({file:pic})).ok);p=await state()
 assert.equal(p.rooms[5].image,pic)
 assert.deepEqual(await call('list',null,'b'),[])
 assert.equal(readdirSync(join(root,'drama-v1')).filter(x=>x.endsWith('.jpg')).length,1)
 // Switching an existing reviewed project to a real screenshot is free.
 const at={id:p.id,rev:p.rev,time:0.4}
 const jpeg=await call('still',at)
 assert.equal(jpeg.readUInt16BE(),0xffd8)
 assert.ok((await call('still',at,'b')).error)
 assert.ok((await call('still',{...at,time:2})).error)
 const frame=(await call('upload?ext=jpg',jpeg)).id
 await room({file:frame,frameAt:0.4,masked:true});p=await state()
 assert.match(p.rooms[5].message,/已打码/)
 assert.equal(prepare(p,p.plan.groups[5]).images[1],frame)
 await call('new',{...body,roomMode:'frame'});p=await state()
 assert.equal(draws,6)
 assert.ok(p.rooms.every(r=>r.frameAt===r.times[0]&&r.image&&!r.generated))
 assert.deepEqual(readFileSync(join(root,'drama-v1',p.rooms[2].image)),jpeg)
 assert.equal(prepare(p,p.plan.groups[6]).images[1],p.rooms[0].image)
 assert.match(prepare(p,p.plan.groups[6]).prompt,/原片截图/)
 await call('new',{...body,roomMode:'frame',scene:pic});p=await state()
 assert.equal(p.rooms[0].image,pic)
 assert.ok(p.rooms[1].frameAt>0)
 assert.equal(draws,6)
})
