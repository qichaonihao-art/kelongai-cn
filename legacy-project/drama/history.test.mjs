import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrama} from './service.mjs'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createServer} from 'node:http'
import {once} from 'node:events'
test('历史按绑定隔离、去重，原片和图片提供私有封面，不返回提取的人声',async t=>{
 const root=mkdtempSync(join(tmpdir(),'drama-media-'))
 let app=createDrama({root,mock:{}})
 const server=createServer((q,r)=>app.handle(q,r,new URL(q.url,'http://localhost')))
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>{server.close();rmSync(root,{force:true,recursive:true})})
 const call=(op,body,owner='a')=>fetch('http://127.0.0.1:'+server.address().port+'/api/drama/'+op,{method:body?'POST':'GET',body,headers:{'X-Drama-Device':owner.repeat(32),'X-Drama-Name':encodeURIComponent('测试素材')}})
 const ff=process.env.DRAMA_FFMPEG||'ffmpeg'
 // Minimal valid 1x1 lossless WebP so tests do not require ffmpeg libwebp encoder.
 const tinyWebp=Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64')
 for(const ext of ['mp4','jpg','png','webp','wav']){
  const path=join(root,'clip.'+ext)
  if(ext==='webp')writeFileSync(path,tinyWebp)
  else execFileSync(ff,['-nostdin','-v','error','-f','lavfi','-i',ext==='wav'?'sine=d=1':'color=red:s=90x160:d=1',...(['jpg','png'].includes(ext)?['-frames:v','1']:[]),path])
  const put=async()=> (await call('upload?ext='+ext,readFileSync(path))).json()
  const {id}=await put()
  assert.ok(id);assert.equal((await put()).id,id)
  const r=await call('poster?id='+id)
  if(ext==='wav')assert.ok(!r.ok)
  else{
   assert.equal(r.headers.get('content-type'),'image/jpeg',ext)
   assert.equal(Buffer.from(await r.arrayBuffer()).readUInt16BE(),0xffd8)
  }
  assert.ok(!(await call('poster?id='+id,null,'b')).ok)
 }
 const dbFile=join(root,'drama-v1','projects.json')
 const db=JSON.parse(readFileSync(dbFile))
 const item=Object.values(db.files)[0]
 db.files['c'.repeat(32)+'.wav']={...item,sample:true}
 db.files['b'.repeat(32)+'.mp4']={...item,importedAt:Date.now()-90000000}
 writeFileSync(dbFile,JSON.stringify(db))
 app=createDrama({root,mock:{}})
 const visual=Object.keys(db.files).filter(id=>/\.(jpg|png|webp|mp4)$/.test(id)&&!db.files[id].importedAt)
 const batch=await Promise.all([...visual,...visual].map(id=>call('poster?id='+id)))
 for(const r of batch){
   assert.equal(r.status,200)
   assert.equal(Buffer.from(await r.arrayBuffer()).readUInt16BE(),0xffd8)
 }
 assert.ok(!(await call('poster?id='+visual[0],null,'b')).ok)
 const history=await (await call('history')).json()
 assert.equal(history.length,5)
 assert.ok(history.every(x=>x.name==='测试素材'&&!x.hash&&!x.owner))
 assert.deepEqual(await (await call('history',null,'b')).json(),[])
})
