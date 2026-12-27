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
 for(const [i,g] of plan.groups.entries()){
   if(g.at!=null)continue
   const extra=g.shots.map((s,j)=>{
     if(!s.text)return 0
     const n=[...s.text.replace(/[\s\p{P}]/gu,'')].length
     return Math.max(0,Math.ceil(10*(n/4.5+(j===g.shots.length-1 ? 0.4 : 0)-s.seconds)-1e-7))
   })
   const need=g.seconds+Math.ceil(extra.reduce((a,b)=>a+b,0)/10)
   const max=Math.min(p.segmentMax||15,plan.layout?.max||15)
   const size=need===g.seconds?need:(p.allowedSeconds||[need]).find(n=>n>=need&&n<=max)
   check(size,'第 '+(i+1)+' 段台词太长，当前模型单段最多 '+max+' 秒，请精简这段文案')
   const delta=size-g.seconds
   offset+=g.seconds
   if(!delta)continue
   for(const insert of plan.groups)if(insert.at!=null&&insert.at>=offset)insert.at+=delta
   offset+=delta
   extra[extra.length-1]+=delta*10-extra.reduce((a,b)=>a+b,0)
   g.shots.forEach((s,j)=>{s.seconds+=extra[j]/10})
   g.seconds=size
 }
 const result=validate(p,plan,true)
 check(Number.isInteger(cap)&&cap<=360&&(result.billable??result.duration)<=cap,'超过本次确认的计费秒数，请核对台词长度')
 return result
}

export async function alignPictures(p,ops){
 const plan=structuredClone(p.plan)
 // The original is visual context only. Explicitly approved words take precedence.
 p={...p,copyApproved:true}
 for(const [id,action] of Object.entries(lipFixes(plan))){
   const [i,j]=id.split('-')
   Object.assign(plan.groups[i].shots[j],{action,offscreen:false})
 }
 const issues=plan.groups.flatMap((g,i)=>{
   const reason=conflict(p,g)
   return reason?[{segment:i+1,message:reason+'。'+viewRule(p)}]:[]
 })
 if(!issues.length){
   try{return {plan,hash:await reviewEdits(p,plan,ops)}}
   catch(e){if(!e.issues)throw e;issues.push(...e.issues)}
 }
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
 return {plan:fixed,hash:await reviewEdits(p,fixed,ops)}
}
