// A camera cut does not end a speaker's turn. Keep original sentence indices intact.
export const speechRules='先按原片声音分配每句角色，画面人物另判。本人出镜填姓名和 offscreen:false，商品、空镜或他人入镜时本人继续说，仍填本人姓名和 offscreen:true。只有原片存在独立解说声音才可填旁白。主讲跨切点时将出镜、特写、回到本人写进同一镜 action（标注相对秒数及何时嘴部可见），整句只分配一次，原片没有停顿就不要留白。短特写在组内切换，inserts 为空数组，不另生成覆盖片。只在原片真实停顿处安排无声镜。每组承接上一组已完成动作、持物状态和朝向，不重复摆放。'

const detail=s=>/特写|空镜|商品展示|产品展示|细节展示/.test(s.action)
const gap=(p,a,b)=>p.rows[b?.lines?.[0]]?.start-p.rows[a?.lines?.at(-1)]?.end
function sameTurn(p,a,b){
 if(!a?.lines?.length||!b?.lines?.length||a.speaker!==b.speaker||!a.speaker)return false
 const id=r=>r&&!r.unknownSpeaker?r.speakerId:null
 const x=id(p.rows[a.lines.at(-1)])
 return x!=null&&x===id(p.rows[b.lines[0]])&&gap(p,a,b)<.55
}

// Fold an isolated cutaway into an adjacent compatible segment without adding time.
function foldDetails(p,groups){
 for(let i=1;i<groups.length-1;i++){
   const g=groups[i],s=g.shots[0]
   if(g.shots.length!==1||s.lines?.length||s.text||!detail(s)||g.seconds!==s.seconds)continue
   const a=groups[i-1],b=groups[i+1]
   if(!sameTurn(p,a.shots.at(-1),b.shots[0]))continue
   const can=h=>{
     const duration=h.seconds+g.seconds
     return h.room===g.room&&(g.room||g.scene===h.scene||g.scene==='detail')&&
       duration<=Math.min(p.segmentMax||15,15)&&(!p.allowedSeconds||p.allowedSeconds.includes(duration))
   }
   if(can(a)){a.shots.push(s);a.end=g.end;a.seconds+=g.seconds}
   else if(can(b)){b.shots.unshift(s);b.start=g.start;b.seconds+=g.seconds}
   else continue
   groups.splice(i--,1)
 }
}
export function joinDetails(p,draft){
 if(!p.speechFlow)return
 foldDetails(p,draft.groups)
 for(const [index,g] of draft.groups.entries()){
   for(let i=0;i<g.shots.length;i++){
     const s=g.shots[i]
     if(s.lines?.length||s.text||!detail(s))continue
     const left=g.shots[i-1],right=g.shots[i+1]
     if(!left&&!right)continue
     const a=left||draft.groups[index-1]?.shots.at(-1),b=right||draft.groups[index+1]?.shots[0]
     if(!sameTurn(p,a,b))continue
     // Put the cut on the denser side. Never split a sentence or invent dialogue.
     const density=t=>t.lines.reduce((n,k)=>n+p.rows[k].text.length,0)/t.seconds
     const target=left&&(!right||density(a)>density(b))?a:b
     const first=target===a?a:s,last=target===a?s:b
     target.action='前'+first.seconds+'秒'+first.action+'，随后'+last.seconds+'秒'+last.action+'。切换画面时本人不停讲，特写不补人脸'
     target.seconds+=s.seconds
     g.shots.splice(i--,1)
   }
 }
}

export function speechWarnings(p,groups){
 const notes=[],owners=new Map()
 let prev,silent=0
 for(const [i,g] of groups.entries()){
   if(g.at!=null)continue
   for(const s of g.shots){
     if(!s.text){silent+=s.seconds;continue}
     const ids=new Set(s.lines.map(k=>p.rows[k]).filter(r=>r&&!r.unknownSpeaker&&r.speakerId!=null).map(r=>r.speakerId))
     const id=[...ids][0]
     if(ids.size!==1)notes.push('第'+(i+1)+'段请核对原片说话人')
     else if(owners.has(id)&&owners.get(id)!==s.speaker)notes.push('第'+(i+1)+'段原片同一声音标为'+owners.get(id)+'和'+s.speaker+'，请核对姓名和本人画外续讲')
     else owners.set(id,s.speaker)
     if(silent>=1&&prev&&gap(p,prev,s)<.55)notes.push('第'+(i+1)+'段台词前安排了'+silent+'秒无声画面，原片在连续讲话，请核对')
     silent=0;prev=s
   }
 }
 return [...new Set(notes)]
}

export function checkPauses(p){
 if(!p.speechFlow)return
 let prev
 for(const x of p.clips){
   const v=x.versions[x.selected]
   if(!v||x.status!=='已完成'){prev=null;continue}
   if(v.group.at!=null)continue
   const shots=v.group.shots.filter(s=>s.text)
   const rows=v.rows||[],notes=[]
   if(shots.length&&!rows.length)notes.push('本段有台词但未识别到人声')
   if(shots.length&&rows.length){
     const clean=s=>s.replace(/[\s\p{P}]/gu,'')
     const actual=clean(rows.map(r=>r.text).join('')),planned=clean(shots.map(s=>s.text).join(''))
     if(prev&&prev.shot.speaker===shots[0].speaker){
       for(let n=Math.min(32,actual.length,prev.actual.length);n>=5;n--){
         const prefix=actual.slice(0,n)
         if(!prev.actual.endsWith(prefix))continue
         if(!(planned.startsWith(prefix)&&prev.planned.endsWith(prefix)))notes.push('与上段疑似重复说了“'+prefix+'”')
         break
       }
     }
     if(prev){
       const pause=prev.tail+rows[0].start
       if(pause>=1.4&&gap(p,prev.shot,shots[0])<.7)notes.push('接上段停了'+pause.toFixed(1)+'秒')
     }
     const lines=shots.flatMap(s=>s.lines)
     const longest=Math.max(0,...lines.slice(1).map((k,i)=>p.rows[k]?.start-p.rows[lines[i]]?.end))
     for(let j=1;j<rows.length;j++){
       const d=rows[j].start-rows[j-1].end
       if(d>=1.4&&d>longest+.6)notes.push('段内'+rows[j-1].end.toFixed(1)+'秒处停了'+d.toFixed(1)+'秒')
     }
     prev={actual,planned,tail:Math.max(0,v.seconds-rows.at(-1).end),shot:shots.at(-1)}
   }else if(!shots.length&&prev)prev.tail+=v.seconds
   else prev=null
   const note=notes.length?notes.join('，')+'，请试听人声衔接':''
   if((v.pauseNote||'')===note)continue
   v.warning=[...(v.warning||'').split(' · ').filter(t=>t&&t!==v.pauseNote),note].filter(Boolean).join(' · ')
   v.pauseNote=note
   if(note)v.accepted=false
 }
}
