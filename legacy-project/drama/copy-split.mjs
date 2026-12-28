import {check} from './plan.mjs'

const count=text=>[...text.replace(/[\s\p{P}]/gu,'')].length
const words=new Intl.Segmenter('zh',{granularity:'word'})

// Keep the approved string verbatim. Prefer sentence boundaries near a balanced
// cut and only fall back to a character boundary for unbroken long tokens.
function splitText(text,limit,product){
 const parts=[]
 while(count(text)>limit){
   const length=count(text),n=Math.ceil(length/limit)
   check(n<=24,'当前文案超过 24 段容量，请分成多个项目')
   const min=Math.max(1,length-(n-1)*limit),ideal=length/n
   const ends=new Set()
   for(const {index,segment} of words.segment(text)){
     ends.add(index+segment.length)
     if(index>limit*8)break
   }
   const protectedEnds=new Set()
   for(const token of new Set([product,...(text.match(/\d+(?:[.:：]\d+)*(?:年|月|日|元|秒|厘米|%|点)?/gu)||[])])){
     if(!token||count(token)>limit)continue
     for(let i=text.indexOf(token);i>=0;i=text.indexOf(token,i+token.length)){
       for(let j=1;j<token.length;j++)protectedEnds.add(i+j)
     }
   }
   let at=0,used=0,score=Infinity,cut=0
   for(const char of text){
     at+=char.length
     used+=count(char)
     if(used>limit)break
     if(used<min)continue
     const penalty=/[。！？；!?;]/u.test(char)?0:/[，、,：:]/u.test(char)?5:ends.has(at)?18:35
     const cost=penalty+Math.abs(ideal-used)+(protectedEnds.has(at)?100:0)+
       (/^[，。！？；、,.!?;”」）]/u.test(text.slice(at))?45:0)
     if(cost<score){score=cost;cut=at}
   }
   check(cut,'无法为当前模型安排口播停顿')
   parts.push(text.slice(0,cut))
   text=text.slice(cut)
 }
 parts.push(text)
 return parts
}

// Map each original sentence once, even when one sentence spans two takes.
function sourceLines(p,shot,parts){
 const lines=parts.map(()=>[])
 const weights=shot.lines.map(id=>count(p.rows[id]?.text||'')||1)
 const total=weights.reduce((n,x)=>n+x,0)
 const length=count(shot.text)
 let offset=0,index=0,end=count(parts[0])
 shot.lines.forEach((id,i)=>{
   while(index+1<parts.length&&offset*length>=end*total)end+=count(parts[++index])
   lines[index].push(id)
   offset+=weights[i]
 })
 return lines
}

// Only retime explicit shot-relative cues, never measurements or dialogue.
function retime(action,from,to){
 if(from<=to)return action
 const stamp=n=>String(Math.round(Number(n)*to/from*10)/10)
 return action.replace(/(\d+(?:\.\d+)?)(?:\s*[-—–~至]\s*(\d+(?:\.\d+)?))?秒/g,(raw,a,b)=>
   Number(b??a)>from?raw:stamp(a)+(b?'–'+stamp(b):'')+'秒')
}

export function splitGroup(p,g,sizes){
 const max=sizes.at(-1)
 check(max>=4,'所选模型缺少可用的主线时长')
 const limit=Math.floor((max-.4)*4.5)
 const shots=g.shots.flatMap(s=>{
   const parts=splitText(s.text,limit,p.product)
   if(parts.length===1)return [s]
   const lines=sourceLines(p,s,parts)
   return parts.map((text,i)=>({
     ...s,text,seconds:0,lines:lines[i],originalSeconds:i?0:s.seconds,
     action:i?'保持上一镜结束时的构图、人物位置和商品状态，不重复操作。'+
       (s.offscreen||s.speaker==='旁白'?'保持画外讲述，说话人不入镜。':s.speaker+'继续自然开口讲述，口型同步。'):s.action
   }))
 })
 // Only cut between shots. Minimize billed duration and unnecessary transitions.
 const best=[{cost:0,groups:[]}]
 for(let i=0;i<shots.length;i++){
   if(!best[i])continue
   for(let end=i+1;end<=Math.min(i+4,shots.length);end++){
     const batch=shots.slice(i,end).map((s,j)=>{
       const needed=s.text?Math.ceil(count(s.text)/4.5*10)+(i+j===end-1?4:0):0
       return {...s,seconds:Math.max(s.seconds,needed/10)}
     })
     const total=batch.reduce((n,s)=>n+s.seconds,0)
     const seconds=sizes.find(n=>n>=total-1e-7)
     if(!seconds)continue
     const cost=best[i].cost+seconds+2
     if(best[end]?.cost<=cost)continue
     batch.at(-1).seconds=+(batch.at(-1).seconds+seconds-total).toFixed(6)
     const bridge='延续本场景中人物朝向、手势与商品位置，动作自然衔接'
     best[end]={cost,groups:[...best[i].groups,{...g,seconds,shots:batch,
       start:i?bridge:g.start,end:end===shots.length?g.end:bridge}]}
   }
 }
 const result=best[shots.length]?.groups
 check(result,'无法按当前模型的可用时长拆分镜头')
 for(const group of result)for(const shot of group.shots){
   if(shot.originalSeconds)shot.action=retime(shot.action,shot.originalSeconds,shot.seconds)
   delete shot.originalSeconds
 }
 return result
}
