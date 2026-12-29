// The camera can leave the host without changing speaker. Only the explicit
// narrator role is replaced. The time axis is always the approved shot list.
export function voiceRoute(p,g){
 if(!p.quality||p.kind!=='video'||p.solo||g.at!=null||!p.uniformNarrator||!p.voiceConsent||!p.extract)return null
 const voiced=g.shots.filter(s=>s.text?.trim())
 if(!voiced.some(s=>s.speaker==='旁白'))return null
 const pure=voiced.every(s=>s.speaker==='旁白')
 if(!pure&&!p.dubMixed)return null
 const ref=p.bindings?.find(b=>b.name==='旁白')
 if(ref?.mode!=='source'||!ref.voice||!p.samples?.some(s=>s.voice===ref.voice))return null
 const windows=[]
 let t=0
 for(const s of g.shots){
   const start=t
   t=Math.round((t+s.seconds)*1000)/1000
   if(!s.text?.trim()||s.speaker!=='旁白')continue
   const prev=windows.at(-1)
   if(prev&&prev.end===start){
     prev.end=t
     prev.text+=s.text
   }else windows.push({start,end:t,text:s.text})
 }
 return {ref,pure,windows}
}

export function fitWindows(route,duration){
 const windows=route.windows.map(w=>({...w,end:Math.min(w.end,duration)}))
 if(windows.some(w=>!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end-w.start<.45))throw Error('旁白时间不足')
 return windows
}

// A sentence spanning a cut can be an on-camera line. Never trim it blindly.
export function safeCuts(rows,windows){
 return rows.every(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.start<r.end&&
   !windows.some(w=>[w.start,w.end].some(t=>r.start<t-.06&&r.end>t+.06)))
}
