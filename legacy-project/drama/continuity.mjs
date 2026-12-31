import {joinDetails} from './speech-flow.mjs'
// Identity belongs to the speaker. Off-screen is a camera choice.
export function identity(p,draft){
 const shots=draft.groups.flatMap(g=>g.shots).filter(s=>s.lines?.length)
 const owners=new Map()
 for(const s of shots){
   if(!s.speaker||s.speaker==='旁白')continue
   for(const i of s.lines){
     const r=p.rows[i]
     if(!r||r.unknownSpeaker||r.speakerId==null)continue
     if(!owners.has(r.speakerId))owners.set(r.speakerId,new Set())
     owners.get(r.speakerId).add(s.speaker)
   }
 }
 for(const s of shots){
   if(s.speaker!=='旁白')continue
   const ids=new Set(s.lines.map(i=>p.rows[i]?.unknownSpeaker?null:p.rows[i]?.speakerId))
   const names=owners.get([...ids][0])
   if(ids.size===1&&names?.size===1&&(p.speechFlow||p.extract||draft.strategy==='talk')){
     s.speaker=[...names][0];s.offscreen=true
   }
 }
}
export const places={bed:'卧室床头柜，清楚可见床头、床头灯',desk:'书房书桌，可见书本、笔筒',entry:'入户玄关柜，可见入户门',other:'按本段描述的独立环境拍摄',detail:'商品局部特写，环境虚化'}
export function scene(g){
 if(Object.hasOwn(places,g.scene))return g.scene
 if(g.scene==='main')return 'main'
 const action=g.shots.map(s=>s.action).join(' ')
 if(/床头柜|卧室/.test(action))return 'bed'
 if(/书桌|书房/.test(action))return 'desk'
 if(/玄关|入户/.test(action))return 'entry'
 if(/商品特写|摆台特写/.test(action))return 'detail'
 return 'main'
}
export function context(p,g){
 const groups=p.plan?.groups||[],index=groups.indexOf(g)
 const prev=groups[index-1],next=groups[index+1]
 const samePrev=!!(prev&&prev.at==null&&prev.room===g.room&&scene(prev)===scene(g))
 return [
  p.roomMode?'':places[scene(g)]||'主场景，保持人物、机位、光线与背景一致',
  samePrev?'承接上一段结束状态，保留同一背景墙面、窗帘、灯光与陈设，不凭空增减人物，且上段已放稳的商品不得再次拿起重放：'+prev.end:'',
  next&&next.at==null&&next.room===g.room&&scene(next)===scene(g)?'收尾衔接下一段开场，保留左右手、朝向与商品位置：'+next.start:'',
  !samePrev&&prev&&prev.at==null&&g.at==null?'前段动作仅供衔接，不重演，换景时不继承前景家具：'+(prev.end||prev.shots.map(s=>s.action).join(' ')).slice(-80):'',
  index===groups.length-1?'全片结尾镜头最后一句提前0.5秒说完，留自然微笑和安静尾帧，避免收尾戛然而止。':'',
  '同一角色无论出镜或画外音，年龄感、声线、音量、语速和口音不变。语句完整，自然换气，最后一句提前0.4秒说完，留安静尾帧。'
 ].filter(Boolean)
}
const length=s=>Array.from(String(s).replace(/[\s\p{P}]/gu,'')).length
function shotPace(p,s){
 if(p.kind!=='video'||!s.lines?.length)return 4.35
 const first=p.rows[s.lines[0]],last=p.rows[s.lines.at(-1)]
 const span=Number.isFinite(first?.start)&&Number.isFinite(last?.end)&&last.end>first.start?last.end-first.start:0
 const orig=length(s.lines.map(i=>p.rows[i]?.text||'').join(''))
 return span>=1.5&&orig>=6?Math.min(6.8,Math.max(4.35,orig/span)):4.35
}
export function fitSpeech(p,draft){
 joinDetails(p,draft)
 const texts=p.rows.map(x=>x.text)
 for(const x of draft.patches||[])if(texts[x.line])texts[x.line]=texts[x.line].replace(x.from,()=>x.to)
 let offset=0
 for(const g of draft.groups){
   const needs=g.shots.map(s=>length(s.lines?.map(i=>texts[i]).join('')||s.text||'')/shotPace(p,s))
   const extra=needs.map((n,i)=>n?Math.max(0,n+(i===needs.length-1 ? 0.4 : 0)-g.shots[i].seconds):0)
   const extraSum=extra.reduce((a,b)=>a+b,0)
   const wanted=g.seconds+(extraSum>=0.5?Math.ceil(extraSum):0)
   const max=Math.min(15,p.segmentMax||15)
   const size=(p.allowedSeconds||Array.from({length:15},(_,i)=>i+1)).find(n=>n>=wanted&&n<=max)
   if(size>g.seconds){
     const delta=size-g.seconds
     for(const x of draft.inserts||[])if(x.at>=offset+g.seconds)x.at+=delta
     let left=delta
     for(const [i,s] of g.shots.entries()){
       const add=i===g.shots.length-1?left:Math.floor(extra[i]*10)/10
       s.seconds+=add;left-=add
     }
     g.seconds=size
   }else if(p.kind==='video'&&!draft.inserts?.length&&!g.shots.some(s=>!(s.lines?.length||s.text)&&s.seconds>=2)){
     const hasTiming=g.shots.some(s=>s.lines?.length&&Number.isFinite(p.rows[s.lines[0]]?.start)&&Number.isFinite(p.rows[s.lines.at(-1)]?.end))
     const totalNeed=needs.reduce((a,b)=>a+b,0)
     if(hasTiming&&totalNeed>0){
       const ideal=Math.max(4,Math.min(max,Math.ceil(totalNeed+0.6)))
       const trimmed=(p.allowedSeconds||Array.from({length:15},(_,i)=>i+1)).find(n=>n>=ideal&&n<=max)
       if(trimmed&&g.seconds>=trimmed+2){
         const old=g.seconds
         g.seconds=trimmed
         if(g.shots.length===1)g.shots[0].seconds=trimmed
         else{
           let left=trimmed
           g.shots.forEach((s,j)=>{
             if(j===g.shots.length-1)s.seconds=Math.round(left*10)/10
             else{
               const cap=Math.max(0.5,left-0.5*(g.shots.length-1-j))
               s.seconds=Math.min(cap,Math.max(0.5,Math.round(s.seconds*trimmed/old*10)/10))
               left-=s.seconds
             }
           })
         }
       }
     }
   }
   offset+=g.seconds
 }
 // Only remove idle time from untimed, single-shot drafts before review.
 if(p.kind!=='video'||!(p.duration>0)||draft.inserts?.length)return
 const target=Math.ceil(p.duration*1.15)
 const slack=[]
 for(const g of draft.groups){
   const s=g.shots[0]
   if(g.shots.length!==1||!s?.lines?.length||/秒|时间码|\d[:：]\d/.test(s.action))continue
   const chars=length(s.lines.map(i=>texts[i]).join(''))
   if(!chars||Math.abs(s.seconds-g.seconds)>.01)continue
   const min=Math.max(4,Math.ceil(chars/4.35+.4),Math.ceil(g.seconds*.8))
   for(let n=min;n<g.seconds;n++)if(!p.allowedSeconds||p.allowedSeconds.includes(n))slack.push({g,s,n,left:n-min})
 }
 for(const {g,s,n} of slack.sort((a,b)=>b.left-a.left)){
   if(offset<=target)break
   if(n>=g.seconds||offset-(g.seconds-n)<target)continue
   offset-=g.seconds-n
   s.seconds=g.seconds=n
 }
}
export function budget(p,main,inserts,notes){
 const duration=main.reduce((n,g)=>n+g.seconds,0)
 let left=Math.floor(duration*.3)
 const out=[]
 for(const x of inserts){
   if(!Number.isFinite(x.at)||!Number.isInteger(x.seconds)||x.seconds<2)throw Error('请核对辅助镜头起点和时长')
   const n=Math.min(left,x.seconds,15,Math.floor(duration-x.at))
   const size=p.allowedSeconds?Math.max(0,...p.allowedSeconds.filter(v=>v<=n)):n
   if(size!==x.seconds)notes.push('辅助画面已根据可用时长及主线30%上限调整，请核对切点')
   if(size>=2&&out.length+main.length<24){out.push({...x,seconds:size});left-=size}
 }
 return out
}

// A source narrator may have been reassigned to the on-camera presenter.
// Only fix explicit facial cues for a single, unambiguous named speaker.
export function lipFixes(plan){
 const shots=plan.groups.flatMap(g=>g.shots)
 const names=new Set(shots.filter(s=>s.text).map(s=>s.speaker))
 if(names.size!==1||names.has('旁白'))return {}
 const fixes={}
 plan.groups.forEach((g,i)=>g.shots.forEach((s,j)=>{
   if(!s.text||!s.speaker||!s.offscreen||g.at!=null)return
   const a=s.action
   if(typeof a!=='string'||/不露脸|背对镜头|不入画|遮挡|仅露|只露|侧背|离镜|切至|切到|切回|画外|旁白|他人|协助|另一|其他人|众人|听众|合影|口罩|闭口不语|内心/.test(a))return
   const aliases=[s.speaker]
   if(/^[A-Z](?:女性|男性|女|男|\d)/.test(s.speaker))aliases.push(s.speaker[0])
   const who=aliases.find(n=>a.includes(n))
   if(!who||!/(?:抬眼|抬头|目光|直视|面向|看向|面对|正对|望向)[^，。；]{0,8}镜头|嘴部可见|口型可见/.test(a))return
   const closed=['双唇闭合','双唇紧闭','嘴唇闭合','闭着嘴'].find(t=>a.includes(who+t))
   const direct=a.slice(a.lastIndexOf(who)+who.length)
   const returns=/面部入镜|露脸|正脸入镜/.test(direct)&&/面向镜头(?:自然)?开口|对镜(?:自然)?开口/.test(direct)&&!/未开口|不开口|禁止|避免|闭合/.test(direct)
   if(!closed&&!a.includes(who+'开口')&&!returns)return
   if([...a.matchAll(/(?:^|[，。；、\s])([A-Z])(?![a-z])/g)].some(m=>!aliases.includes(m[1])))return
   fixes[i+'-'+j]=closed?a.replace(who+closed,who+'自然开口讲述，嘴部可见时口型与台词同步'):a
 }))
 return fixes
}
