import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {musicProfile,mixFor} from './music.mjs'
test('原片双轨响度、缓存估算和无声回退',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'drama-music-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const tone=(name,volume)=>{
  const file=join(dir,name+'.wav')
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=600:duration=3','-af','volume='+volume,file])
  return file
 }
 const a=tone('voice','1'),b=tone('bed','-13dB'),c=tone('silent','0')
 const profile=await musicProfile(a,b)
 assert.ok(Math.abs(profile.gap-13)<.25)
 assert.equal((await musicProfile(a,b,true)).estimated,true)
 assert.equal(await musicProfile(a,c),null)
 assert.equal(await musicProfile(c,b),null)
 assert.equal(await musicProfile(b,a,true),null)
})
test('只有原片配乐继承原比例，自选音乐与旧任务有默认值',()=>{
 const data={bgm:'source',musicProfile:{gap:10},musicLevel:'strong'}
 assert.deepEqual(mixFor(data),{gap:10,level:'strong',mode:'source'})
 assert.equal(mixFor({...data,bgm:'custom'}).gap,13)
 assert.equal(mixFor({...data,bgm:'none'}),undefined)
 assert.deepEqual(mixFor({bgm:'source'}),{gap:13,level:'match',mode:'balanced'})
})
