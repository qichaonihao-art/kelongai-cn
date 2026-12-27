import {checkPauses} from './speech-flow.mjs'
import {deviation} from './voice-check.mjs'

// Keep recognition, approved dialogue and explicitly edited subtitles separate.
export function subtitleRows(rows,texts){
 if(!Array.isArray(texts)||!rows?.length||texts.length!==rows.length)throw Error('字幕行数变化，请刷新')
 return rows.map((row,i)=>{
   const text=texts[i]
   if(text===row.text)return row
   if(typeof text!=='string'||!text.trim()||text.length>row.text.length+20||/[{}<>\\\x00-\x1f]/.test(text))throw Error('请检查第'+(i+1)+'行字幕')
   const result={...row,text:text.trim()}
   if(result.text.replace(/[\s\p{P}]/gu,'').length!==row.text.replace(/[\s\p{P}]/gu,'').length)delete result.words
   return result
 })
}
function rate(v){
 const span=v.rows.reduce((n,r)=>n+Math.max(0,r.end-r.start),0)
 const count=v.rows.map(r=>r.text).join('').replace(/[\s\p{P}]/gu,'').length
 return span>=2&&count>=8?count/span:0
}
export function compareCast(p){
 if(!p.quality)return
 checkPauses(p)
 const first=new Map(),prev=new Map()
 for(const [i,x] of p.clips.entries()){
   const v=x.versions[x.selected]
   if(!v?.rows||x.status!=='已完成')continue
   const names=new Set(v.group.shots.filter(s=>s.text).map(s=>s.speaker))
   if(names.size!==1)continue
   const name=[...names][0]
   const base=first.get(name),last=prev.get(name)
   const issues=[]
   let ref=base
   if(base){
     // Look for smaller simultaneous shifts in pitch and timbre on H3.
     const drift=(a,b)=>p.provider==='h3'&&a&&b&&
       Math.abs(Math.log2(a.pitch/b.pitch))>.115&&Math.abs(Math.log2(a.brightness/b.brightness))>.40
     if(['suspect','strong'].includes(deviation(v.tone,base.v.tone))||drift(v.tone,base.v.tone))issues.push('声线')
     else if(last&&last!==base&&['suspect','strong'].includes(deviation(v.tone,last.v.tone))){issues.push('声线');ref=last}
     const a=rate(v),b=rate(base.v)
     if(a&&b&&Math.max(a/b,b/a)>(p.provider==='h3'?1.30:1.38))issues.push('语速')
     const db=Math.abs(v.tone?.level-base.v.tone?.level)
     if(db>7)issues.push('响度')
   }else if(v.tone)first.set(name,{v,i})
   if(v.tone)prev.set(name,{v,i})
   const note=issues.length?name+'与第'+(ref.i+1)+'段的'+issues.join('、')+'差异较大，请对比试听':''
   const key=note?ref.v.id+note:''
   if((v.compareKey||'')===key)continue
   const prior=(v.warning||'').split(' · ').filter(s=>s&&s!==v.compareNote)
   v.compareNote=note;v.compareKey=key;v.compareIndex=note?ref.i:null
   v.warning=[...prior,note].filter(Boolean).join(' · ')
   if(note)v.accepted=false
 }
}
export function visualResult(data){
 if(!Array.isArray(data?.issues)||data.issues.some(s=>typeof s!=='string'||!s.trim()))throw Error('画面检查返回异常')
 return data.issues.slice(0,3).map(s=>s.trim().slice(0,100)).join('、')
}
