import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {Readable} from 'node:stream'
import {importShare,shareUrl,candidates} from './link.mjs'
import {createDrama} from './service.mjs'

const text='复制这条文字，打开抖音 https://v.douyin.com/abc/。看看锦鲤摆件'
const good='https://example.invalid/ok.mp4'
const bad='https://example.invalid/bad.mp4'
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'drama-online-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const clip=(seconds,sound=true)=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=96x144:r=2:d='+seconds,...(sound?['-f','lavfi','-i','anullsrc=r=16000:cl=mono:d='+seconds]:[]),'-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
 const bytes=clip(2),silent=clip(2,false)
 const open=async url=>{
   const buf=url===good?bytes:silent
   return Object.assign(Readable.from([buf]),{headers:{'content-length':String(buf.length)}})
 }
 return {root,open,file:join(root,'tmp.mp4'),progress:()=>{},signal:new AbortController().signal,bytes,clip,text}
}
test('处理分享文字、去重，拒绝空输入和多条链接',()=>{
 assert.equal(shareUrl(text),'https://v.douyin.com/abc/')
 assert.throws(()=>shareUrl('没有链接'))
 assert.throws(()=>shareUrl(text+' '+bad))
 assert.deepEqual(candidates({videos:{items:[{url:bad,hasAudio:false},{url:good,hasAudio:true}]},videoUrls:[good]}),[good,bad])
})
test('真实解析模块处理模拟的抖音和微信响应，选择带音轨的原片',async t=>{
 const f=fixture(t)
 const fetch=global.fetch,key=process.env.TIKHUB_API_KEY,config=process.env.WECHAT_CHANNEL_CONFIG_FILE
 process.env.TIKHUB_API_KEY='offline'
 process.env.WECHAT_CHANNEL_CONFIG_FILE=join(f.root,'wechat.json')
 writeFileSync(process.env.WECHAT_CHANNEL_CONFIG_FILE,'{"cookie":"fixture"}')
 t.after(()=>{global.fetch=fetch
   if(key===undefined)delete process.env.TIKHUB_API_KEY;else process.env.TIKHUB_API_KEY=key
   if(config===undefined)delete process.env.WECHAT_CHANNEL_CONFIG_FILE;else process.env.WECHAT_CHANNEL_CONFIG_FILE=config
 })
 global.fetch=async url=>{
   if(url.includes('/douyin/'))return Response.json({data:{aweme_detail:{desc:'锦鲤',video:{play_addr:{url_list:[bad,good]}}}}})
   if(url.includes('yuanbao.tencent.com'))return Response.json({data:{wx_export_id:'id',playable_url:'https://example.invalid/?token=t&eid=e'}})
   if(url.includes('channels.weixin.qq.com'))return Response.json({errCode:0,data:{feedInfo:{description:'摆台',videoUrl:good}}})
   throw Error('unexpected call')
 }
 assert.equal((await importShare(f)).title,'锦鲤')
 assert.deepEqual(readFileSync(f.file),f.bytes)
 rmSync(f.file)
 const wechat=await importShare({...f,text:'https://weixin.qq.com/sph/test'})
 assert.match(wechat.title,/摆台/)
 assert.equal(readFileSync(process.env.WECHAT_CHANNEL_CONFIG_FILE,'utf8'),'{"cookie":"fixture"}')
})
test('超长、过大、无音轨、错误媒体不留下半成品',async t=>{
 const f=fixture(t)
 for(const [bytes,size,pattern] of [[f.clip(181),0,/3 分钟/],[f.bytes,180000001,/180 MB/],[f.clip(2,false),0,/音轨/],[Buffer.from('bad'),0,/载入失败/]]){
   const open=async()=>Object.assign(Readable.from([bytes]),{headers:{'content-length':size}})
   await assert.rejects(importShare({...f,open,resolve:async()=>({videoUrl:good})}),pattern)
   assert.equal(existsSync(f.file),false)
 }
})
test('在线导入、进度、原片预览、隔离与去重、直接进入分析',async t=>{
 const f=fixture(t)
 let analyzed
 const app=createDrama({root:f.root,mock:{resolveShare:async()=>({videoUrls:[bad,good]}),openMedia:f.open,
   analyze:async id=>{analyzed=id;return {rows:[{text:'锦鲤'}]}},
   plan:async()=>({groups:[{seconds:4,start:'坐',end:'笑',shots:[{seconds:4,speaker:'奶奶',lines:[0],action:'拿起摆件'}]}]})
 }})
 const server=createServer((req,res)=>app.handle(req,res,new URL(req.url,'http://localhost')))
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>server.close())
 const api=(op,body,device='a')=>fetch('http://127.0.0.1:'+server.address().port+'/api/drama/'+op,{method:body?'POST':'GET',headers:{'x-drama-device':device.repeat(32)},body:Buffer.isBuffer(body)?body:JSON.stringify(body)})
 async function load(){
   const events=(await (await api('import-link',{text})).text()).trim().split('\n').map(x=>JSON.parse(x))
   assert.ok(events.some(e=>e.message?.includes('备用')))
   assert.equal(events.at(-1).type,'done')
   return events.at(-1).id
 }
 const source=await load()
 assert.equal((await api('stream-link?id='+source,undefined,'b')).status,400)
 const link=await (await api('stream-link?id='+source)).json()
 const stream=(range,method='GET',cookie='')=>fetch('http://127.0.0.1:'+server.address().port+link.url,{method,headers:{cookie,...(range?{range}:{})}})
 const wav=Buffer.alloc(1024*1024)
 wav.write('RIFF');wav.write('WAVE',8)
 const music=await (await api('upload?ext=wav',wav)).json()
 const audio=await (await api('stream-link?id='+music.id)).json()
 const start=await fetch('http://127.0.0.1:'+server.address().port+audio.url,{headers:{range:'bytes=0-4095'}})
 assert.equal(start.status,206)
 assert.equal(start.headers.get('content-type'),'audio/wav')
 assert.deepEqual(Buffer.from(await start.arrayBuffer()),wav.subarray(0,4096))
 const head=await stream(null,'HEAD')
 assert.equal(head.status,200)
 assert.equal(+head.headers.get('content-length'),f.bytes.length)
 for(const [range,start,end] of [['bytes=0-31',0,32],['bytes=-10',f.bytes.length-10,f.bytes.length],['bytes=100-',100,f.bytes.length]]){
   const part=await stream(range)
   assert.equal(part.status,206)
   assert.equal(part.headers.get('content-range'),'bytes '+start+'-'+(end-1)+'/'+f.bytes.length)
   assert.deepEqual(Buffer.from(await part.arrayBuffer()),f.bytes.subarray(start,end))
 }
 assert.equal((await stream('bytes=4-2')).status,416)
 assert.equal((await stream('bytes=0-2','GET','other=session')).status,403)
 assert.equal(await load(),source)
 assert.equal(analyzed,undefined)
 assert.equal((await api('file?id='+source,undefined,'b')).status,400)
 assert.deepEqual(Buffer.from(await (await api('file?id='+source)).arrayBuffer()),f.bytes)
 const pic=await (await api('upload?ext=jpg',Buffer.from([255,216,255,217]))).json()
 const project=await (await api('new',{kind:'video',source,productImage:pic.id,product:'摆件',provider:'wan',res:'720p',ratio:'9:16',bgm:'source'})).json()
 assert.ok(project.id,project.error)
 assert.equal(analyzed,source)
 assert.equal((await (await api('list')).json())[0].phase,'待审稿')
})
