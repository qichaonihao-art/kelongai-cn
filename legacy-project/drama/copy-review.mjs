import {splitGroup} from './copy-split.mjs'
import {validate,check,conflict,viewRule} from './plan.mjs'
import {lipFixes} from './continuity.mjs'
import {reviewEdits,suggestEdits} from './consistency.mjs'

// Only dialogue is accepted from the compact editor. Keep all shot and asset IDs.
export function approvedCopy(p,lines,cap){
 const plan=structuredClone(p.plan)
 const speech=plan.groups.flatMap(g=>g.shots.filter(s=>s.text))
 check(speech.length&&Array.isArray(lines)&&speech.length===lines.length,'文案行数已变化，请刷新')
 speech.forEach((s,i)=>{
   check(typeof lines[i]==='string'&&lines[i].trim()&&lines[i].length<=2000,'请填写第'+(i+1)+'句台词')
   s.text=lines[i].trim()
 })
 let offset=0
 const main=[],inserts=plan.groups.filter(x=>x.at!=null)
 const max=Math.min(p.segmentMax||15,plan.layout?.max||15)
 const sizes=(p.allowedSeconds||Array.from({length:max},(_,i)=>i+1)).filter(n=>n>=4&&n<=max).sort((a,b)=>a-b)
 for(const g of plan.groups){
   if(g.at!=null)continue
   const extra=g.shots.map((s,j)=>{
     if(!s.text)return 0
     const n=[...s.text.replace(/[\s\p{P}]/gu,'')].length
     return Math.max(0,Math.ceil(10*(n/4.5+(j===g.shots.length-1 ? 0.4 : 0)-s.seconds)-1e-7))
   })
   // Borrow only surplus time from adjacent speech in the same continuous take.
   // Keep silent beats, explicit cues, inserts and the final breathing space intact.
   if(extra.some(Boolean)&&!plan.groups.some(x=>x.at!=null)&&
      ![g.start,g.end,...g.shots.map(s=>s.action)].some(t=>/\d\s*(?:秒|s\b|[:：])/i.test(t))){
     for(let j=0;j<g.shots.length;j++){
       const shot=g.shots[j]
       if(!extra[j])continue
       for(const k of [j+1,j-1]){
         const donor=g.shots[k]
         if(!donor?.text||donor.speaker!==shot.speaker||!!donor.offscreen!==!!shot.offscreen)continue
         const chars=[...donor.text.replace(/[\s\p{P}]/gu,'')].length
         const floor=Math.max(2,chars/4+(k===g.shots.length-1 ? .4 : 0))
         const spare=Math.floor((donor.seconds-floor)*10+1e-7)
         const take=Math.min(extra[j],spare,Math.floor(donor.seconds*2))
         if(take<=0)continue
         donor.seconds=+(donor.seconds-take/10).toFixed(6)
         shot.seconds=+(shot.seconds+take/10).toFixed(6)
         extra[j]-=take
       }
     }
   }
   const need=g.seconds+Math.ceil(extra.reduce((a,b)=>a+b,0)/10)
   const size=sizes.find(n=>n>=need)
   const original=g.seconds
   if(size){
     const delta=size-original
     if(delta){
       extra[extra.length-1]+=delta*10-extra.reduce((a,b)=>a+b,0)
       g.shots.forEach((s,j)=>{s.seconds=+(s.seconds+extra[j]/10).toFixed(6)})
       g.seconds=size
     }
     main.push(g)
   }else{
     main.push(...splitGroup(p,g,sizes))
   }
   const next=main.reduce((sum,x)=>sum+x.seconds,0)
   for(const insert of inserts)if(insert.at>=offset+original)insert.at+=next-offset-original
   offset=next
 }
 check(main.length+inserts.length<=24,'自动拆分后超过 24 段，请分成多个项目')
 plan.groups=[...main,...inserts]
 if(plan.layout)plan.layout.mainCount=main.length
 // Only the server's own reflow may change the validated group count.
 const result=validate({...p,plan},plan,true)
 check(Number.isInteger(cap)&&cap<=360&&(result.billable??result.duration)<=cap,'超过本次确认的计费秒数，请核对台词长度')
 return result
}

export async function alignPictures(p,ops){
 const plan=structuredClone(p.plan)
 // The original is visual context only. Explicitly approved words take precedence.
 p={...p,copyApproved:true}
 // One extra text audit for unusable model responses, never retry away a real conflict.
 let retried=false
 async function audit(candidate){
   try{return await reviewEdits(p,candidate,ops)}
   catch(e){
     if(retried||e.issues||!/^画面与台词审核结果不完整|^原片对照未能定位当前分镜|^审核引用与当前分镜不符/.test(e.message))throw e
     retried=true
     return reviewEdits(p,candidate,ops)
   }
 }
 for(const [id,action] of Object.entries(lipFixes(plan))){
   const [i,j]=id.split('-')
   Object.assign(plan.groups[i].shots[j],{action,offscreen:false})
 }
 const issues=plan.groups.flatMap((g,i)=>{
   const reason=conflict(p,g)
   return reason?[{segment:i+1,message:reason+'。'+viewRule(p)}]:[]
 })
 if(!issues.length){
   try{return {plan,hash:await audit(plan)}}
   catch(e){if(!e.issues)throw e;issues.push(...e.issues)}
 }
 const optional=list=>list?.length&&list.every(x=>x.label==='分镜衔接'&&x.level==='建议')
 const fallback=optional(issues)?structuredClone(plan):null
 try{
   const edits=await suggestEdits(p,plan,ops,issues)
   for(const {id,after} of edits){
     const [i,j]=id.slice(1).split('-'),g=plan.groups[i]
     if(id[0]==='a')g.shots[j].action=after
     if(id[0]==='f')g.shots[j].offscreen=after
     if(id[0]==='o')g.start=after
     if(id[0]==='e')g.end=after
   }
   const fixed=validate(p,plan,true)
   for(const g of fixed.groups)check(!conflict(p,g),conflict(p,g))
   check(edits.length,'画面未能自动匹配文案。'+issues[0].message)
   return {plan:fixed,hash:await audit(fixed)}
 }catch(e){
   if(!fallback||e.issues&&!optional(e.issues))throw e
   return {plan:fallback}
 }
}
