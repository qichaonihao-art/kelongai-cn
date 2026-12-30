import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const run=createMediaProcessExecutor(promisify(execFile))

// Measure both stems with the same stereo layout used by the editor.
async function integrated(file){
 const {stderr}=await run('ffmpeg',['-nostdin','-hide_banner','-threads','1','-protocol_whitelist','file,pipe','-i',file,'-vn','-af','aformat=channel_layouts=stereo,ebur128=framelog=verbose','-f','null','-'],{timeout:60000,maxBuffer:2e6})
 const i=Number(stderr.match(/\bI:\s*(-?[\d.]+) LUFS/)?.[1])
 if(!Number.isFinite(i)||i<=-65)throw Error('无法测量有效响度')
 return i
}
export async function musicProfile(voice,music,mixed=false){
 try{
   let speech=await integrated(voice)
   const bed=await integrated(music)
   // Old analysis caches have only the mixed source and the separated bed.
   if(mixed){
     const fraction=10**((bed-speech)/10)
     if(fraction>=.6)return null
     speech+=10*Math.log10(1-fraction)
   }
   return {gap:Math.round((speech-bed)*10)/10,estimated:mixed}
 }catch{return null}
}
export function mixFor(p){
 if(!['custom','source'].includes(p.bgm))return undefined
 const profile=p.bgm==='source'?p.musicProfile:null
 return {level:p.musicLevel||'match',gap:profile?.gap??13,mode:profile?(profile.estimated?'estimate':'source'):'balanced'}
}
