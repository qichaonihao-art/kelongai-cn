// A speaking turn belongs to the character, even over a reaction shot.
export function ensemble(p,groups=p.plan?.groups){
 if(!p.quality||p.kind!=='video'||p.solo)return false
 const names=new Set()
 for(const g of groups||[])for(const s of g.shots||[]){
   if((s.lines?.length||s.text)&&s.speaker&&s.speaker!=='旁白')names.add(s.speaker)
 }
 return names.size>1
}

export function dialogueGuide(p){
 if(!p.quality||p.solo||p.kind!=='video')return ''
 const runs=[]
 for(const [i,r] of p.rows.entries()){
   const id=r.unknownSpeaker||r.speakerId==null?null:String(r.speakerId)
   if(runs.at(-1)?.id===id)runs.at(-1).to=i
   else runs.push({id,from:i,to:i})
 }
 return [
  '若原片为多人对话，先按原声、出镜口型和上下句建立固定角色表，cast 写清姓名、关系、衣着、初始站位，沿用提供的演员名。称呼、亲属关系和姓名不要交替作 speaker。声音编号仅指原声，未知编号结合上下文判断，不能按出场先后硬配。独立旁白不参与角色互答。',
  '保留问答、打断意图、停顿及反应，短应答单独一镜，可和提问同段。多人抢话按原句先后错开，不能吞字或合成一人。长对白优先在换人且动作完成处分段。同一段最多三位发声者（含旁白）。每镜写明说话者、听者反应、视线与手持物，反打不越轴。start/end 写明左右站位和商品在谁手里或何处。接物完成后才松手。商品变更时问句、回答、指代和动作一起调整，别改无关铺垫。',
  new Set(runs.map(x=>x.id).filter(x=>x!=null)).size>1?'原片各轮发言范围（from 到 to 均含，编号从0开始，不跨编号合镜）：'+JSON.stringify(runs):''
 ].filter(Boolean).join('\n')
}

export const staging='多人对白按时间轴轮流讲，只允许当前发言人开口，离镜续讲时镜内人闭口。听者只以眼神、表情或点头回应，不跟读、不抢答。换人不交换造型、音色和站位。反打保持视线相对，按动作延续持物和交接状态。仅拍本镜指定人物。'

// Cut at existing boundaries only. Never round or pad a turn to buy another clip.
export function divideTurns(p,groups,max){
 if(!ensemble(p,groups))return groups
 const out=[]
 let free=24-groups.length
 const valid=n=>Number.isInteger(n)&&n>=4&&n<=max&&(!p.allowedSeconds||p.allowedSeconds.includes(n))
 function split(g){
   if(free>0&&g.seconds>=8&&g.shots.length>1){
     let t=0
     for(let i=1;i<g.shots.length;i++){
       const a=g.shots[i-1],b=g.shots[i]
       t=Math.round((t+a.seconds)*1000)/1000
       if(!valid(t)||!valid(g.seconds-t)||!a.lines?.length||!b.lines?.length||a.speaker===b.speaker)continue
       if(/秒|时间码|[0-9][:：][0-9]/.test(g.shots.map(s=>s.action).join(' ')))continue
       const chars=a.lines.map(k=>p.rows[k]?.text||'').join('').replace(/[\s\p{P}]/gu,'').length
       if(chars>(a.seconds-.4)*4.35)continue
       if(/递给|接过|交接|接住|伸手|递出|递向|尚未|正在/.test(a.action+b.action))continue
       const bridge='保持'+a.speaker+'发言结束时的站位、视线和商品位置，'+b.speaker+'准备接话'
       free--
       split({...g,seconds:t,shots:g.shots.slice(0,i),end:bridge})
       split({...g,seconds:g.seconds-t,shots:g.shots.slice(i),start:bridge})
       return
     }
   }
   out.push(g)
 }
 for(const g of groups)split(g)
 return out
}
