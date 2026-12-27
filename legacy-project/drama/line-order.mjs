// Only model drafts use endLine. Saved plans, manual edits and overlays keep lines[].
export function expandLines(p,draft){
 if(p.kind==='idea'||!Array.isArray(draft?.groups))return draft
 const shots=draft.groups.flatMap(g=>Array.isArray(g?.shots)?g.shots:[])
 if(!shots.some(s=>s&&Object.hasOwn(s,'endLine')))return draft
 let cursor=0
 const groups=draft.groups.map((g,i)=>({...g,shots:g.shots.map((s,j)=>{
   const where='第'+(i+1)+'段第'+(j+1)+'镜'
   if(!s||!Object.hasOwn(s,'endLine'))throw Error(where+'缺少截止句编号，无声镜头请填 null')
   const {endLine,...shot}=s
   if(endLine!==null&&(!Number.isInteger(endLine)||endLine<cursor||endLine>=p.rows.length))
     throw Error(where+'截止句编号重复、乱序或越界。下一原句编号 '+cursor+'，末句编号 '+(p.rows.length-1))
   const lines=endLine===null?[]:Array.from({length:endLine-cursor+1},(_,k)=>cursor+k)
   if(s.lines!==undefined&&JSON.stringify(s.lines)!==JSON.stringify(lines))throw Error(where+'原句列表与截止编号不符')
   if(!lines.length&&String(s.text??'').trim())throw Error(where+'无声镜头不应包含台词')
   const speakers=new Set(lines.map(k=>p.rows[k]).filter(r=>!r.unknownSpeaker&&r.speakerId!=null).map(r=>r.speakerId))
   if(!p.solo&&speakers.size>1)throw Error(where+'原句编号 '+cursor+' 到 '+endLine+' 有多个说话人，请按角色分镜')
   cursor+=lines.length
   return {...shot,lines}
 })}))
 assertOrder(p.rows,groups.flatMap(g=>g.shots.flatMap(s=>s.lines)))
 return {...draft,groups}
}
export function assertOrder(rows,seen){
 const first=rows.findIndex((_,i)=>seen[i]!==i)
 if(first===-1&&seen.length===rows.length)return
 const used=new Set(),repeat=new Set()
 for(const n of seen){if(used.has(n))repeat.add(n);used.add(n)}
 const missing=rows.map((_,i)=>i).filter(i=>!used.has(i))
 const problems=[]
 if(missing.length)problems.push('遗漏编号 '+missing.slice(0,8).join('、'))
 if(repeat.size)problems.push('重复编号 '+[...repeat].slice(0,8).join('、'))
 if(!problems.length)problems.push('乱序，应为编号 '+first+'，实际为 '+seen[first])
 throw Error('原稿共 '+rows.length+' 句（编号从 0 开始），分镜'+problems.join('，')+'。请重新生成分镜')
}
