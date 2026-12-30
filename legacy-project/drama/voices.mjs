import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {randomBytes} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {rm} from 'node:fs/promises'
import {check} from './plan.mjs'
const exec=createMediaProcessExecutor(promisify(execFile))

// Keep clean takes first. Only salvage isolated fragments if full lines are scarce.
export function cleanTakes(rows){
 const choices=new Map()
 for(const r of rows){
   if(r.unknownSpeaker||r.speakerId==null||r.end-r.start<.65)continue
   const collisions=rows.filter(x=>x!==r&&(x.unknownSpeaker||x.speakerId!==r.speakerId)&&x.start<r.end&&x.end>r.start)
   let spans=[r]
   for(const x of collisions)spans=spans.flatMap(a=>{
     if(a.end<=x.start-.12||a.start>=x.end+.12)return [a]
     return [{...a,end:x.start-.12},{...a,start:x.end+.12}].filter(t=>t.end-t.start>=.65)
   })
   for(const a of spans){
     if(!choices.has(r.speakerId))choices.set(r.speakerId,[])
     choices.get(r.speakerId).push(a===r?r:{...a,partial:true,text:'原片独白片段'})
   }
 }
 return choices
}
export async function samplesFor(rows,vocal,file){
 const choices=cleanTakes(rows)
 const out=[]
 for(const [speakerId,lines] of [...choices].slice(0,6)){
   const id=randomBytes(16).toString('hex')+'.wav'
   try{
     let left=4.8
     const parts=[]
     for(const r of lines.sort((a,b)=>Number(!!a.partial)-Number(!!b.partial)||(b.end-b.start)-(a.end-a.start))){
       if(left<.65||r.partial&&4.8-left>=2)break
       const len=Math.min(left,r.end-r.start)
       parts.push({start:r.start,end:r.start+len,text:r.text})
       left-=len
     }
     if(4.8-left<1.5)continue
     parts.sort((a,b)=>a.start-b.start)
     const filters=parts.map((r,i)=>'[0:a]atrim=start='+r.start+':end='+r.end+',asetpts=PTS-STARTPTS[a'+i+']')
     filters.push(parts.map((_,i)=>'[a'+i+']').join('')+'concat=n='+parts.length+':v=0:a=1,volumedetect[out]')
     const {stderr}=await exec('ffmpeg',['-nostdin','-v','info','-threads','1','-i',vocal,'-filter_complex',filters.join(';'),'-map','[out]','-ac','1','-ar','24000','-c:a','pcm_s16le',file(id)],{timeout:30000})
     const length=Number((await exec('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file(id)],{timeout:10000})).stdout)
     check(length>=1.5&&length<=5&&Number(stderr.match(/mean_volume: ([-.\d]+)/)?.[1])>-48,'样本不可用')
     out.push({speakerId,voice:id,length,text:parts.map(x=>x.text).join('…').slice(0,32)})
   }catch{await rm(file(id),{force:true}).catch(()=>{})}
 }
 return out
}

export function matchVoices(p){
 const roles=new Map(), speakers=new Map()
 for(const g of p.plan.groups)for(const s of g.shots){
   if(!s.text)continue
   if(!roles.has(s.speaker))roles.set(s.speaker,new Set())
   for(const i of s.lines){
     const row=p.rows[i],key=row.unknownSpeaker?null:row.speakerId
     roles.get(s.speaker).add(key)
     if(!speakers.has(key))speakers.set(key,new Set())
     speakers.get(key).add(s.speaker)
   }
 }
 return [...roles].flatMap(([name,ids])=>{
   const actor=p.actors.find(a=>a.name===name)
   if((actor?.voiceMode??(p.speechFlow&&p.extract?'source':p.defaultVoice))!=='source')return []
   const [key]=ids
   const sample=ids.size===1&&speakers.get(key)?.size===1&&p.samples?.find(s=>s.speakerId===key)
   return [{name,mode:sample?'source':'pending',voice:sample?.voice,length:sample?.length||0}]
 })
}

export async function revisedVoices(p,changes,measure){
 check(Array.isArray(changes)&&changes.length===p.bindings?.length,'音色列表已更新，请刷新')
 const used=new Set()
 const result=[]
 for(const [i,b] of changes.entries()){
   const {name}=p.bindings[i]
   check(b.name===name&&['source','upload','free'].includes(b.mode),'请为每位角色选择音色')
   if(b.mode==='free'){result.push({name,mode:'free',length:0});continue}
   const sample=p.samples.find(s=>s.voice===b.voice)
   if(b.mode==='source')check(sample,'原片音色无效，请核对角色')
   check(!used.has(b.voice),'音色重复，请核对角色')
   const length=b.mode==='source'?sample.length:await measure(b.voice)
   used.add(b.voice)
   result.push({name,mode:b.mode,voice:b.voice,length})
 }
 return result
}
