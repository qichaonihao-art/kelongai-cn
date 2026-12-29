import {ensemble} from './dialogue.mjs'
import {spoken} from './narration.mjs'
import {deviation} from './voice-check.mjs'

const key=s=>spoken(s).toLowerCase().replace(/[\s\p{P}]/gu,'')
// ASR numbers are local to one clip. Never equate them with source IDs.
// Align by ordered character offsets, including repeated replies like 好/好.
export async function checkTurns(p,g,v,ops){
 delete v.dialogue
 if(!ensemble(p)||new Set(g.shots.filter(s=>s.text).map(s=>s.speaker)).size<2)return
 let time=0,script='',actual=''
 const turns=[]
 for(const [i,s] of g.shots.entries()){
   const start=time
   time+=s.seconds
   const word=key(s.text)
   if(!word)continue
   const from=script.length
   script+=word
   turns.push({index:i+1,name:s.speaker,start,end:time,from,to:script.length,rows:[]})
 }
 const report=v.dialogue={turns:turns.length,aligned:0,known:0,compared:0,shared:0,changed:0,late:0,suspect:0}
 for(const r of v.rows||[]){
   const from=actual.length
   actual+=key(r.text)
   if(from===actual.length)continue
   const t=turns.find(t=>t.from<=from&&t.to>=actual.length)
   if(t)t.rows.push(r)
 }
 if(script!==actual)return
 const owners=new Map(),ids=new Map(),profiles=new Map()
 const sample=async(id,start,end)=>{
   try{return await ops.tone(id,start,end)}catch{return null}
 }
 for(const t of turns){
   if(!t.rows.length||t.rows.map(r=>key(r.text)).join('')!==script.slice(t.from,t.to))continue
   report.aligned++
   const first=t.rows[0].start,last=t.rows.at(-1).end
   if(first<t.start-.6||last>t.end+.6)report.late++
   const labels=new Set(t.rows.map(r=>r.unknownSpeaker||r.speakerId==null?'':String(r.speakerId).trim()))
   if(!labels.has('')&&labels.size>1)report.changed++
   if(labels.size===1&&!labels.has('')){
     const [id]=labels
     report.known++
     if(owners.has(id)&&owners.get(id)!==t.name)report.shared++
     if(ids.has(t.name)&&ids.get(t.name)!==id)report.changed++
     owners.set(id,t.name);ids.set(t.name,id)
   }
   if(!ops.tone||!(last-first>=1.2&&first>=0&&last<=v.seconds+.1))continue
   const ref=p.bindings?.find(b=>b.name===t.name)??p.actors?.find(a=>a.name===t.name)
   if(!ref?.voice)continue
   if(!profiles.has(ref.voice))profiles.set(ref.voice,await sample(ref.voice))
   const base=profiles.get(ref.voice)
   if(!base)continue
   const tone=await sample(v.id,first,last)
   if(!tone)continue
   report.compared++
   t.tone=tone;t.base=base
 }
 const risks=[]
 for(const t of turns){
   if(!t.tone||deviation(t.tone,t.base)!=='strong')continue
   if(turns.some(x=>x.name!==t.name&&x.base&&deviation(t.tone,x.base)==='ok')){
     report.suspect++
     risks.push('镜头'+t.index+'的声音更接近另一角色')
   }
 }
 if(report.shared)risks.push('不同角色被识别成同一声音')
 if(report.changed)risks.push('同一角色的声音编号发生变化')
 if(report.late)risks.push('发言时间偏离分镜')
 if(risks.length)report.note=risks.join('，')+'，建议对照试听'
}
