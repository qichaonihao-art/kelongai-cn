import {ensemble,divideTurns} from './dialogue.mjs'
import {speechRules} from './speech-flow.mjs'
// Keep speech on one timeline. Cutaway times use seconds on the planned main timeline.
import {identity,fitSpeech,budget,scene} from './continuity.mjs'
const styles={talk:'单人主场景',dialogue:'同场对话',drama:'多人剧情',scenes:'多场景',product:'商品展示',standard:'按原分镜'}
export function strategyPrompt(p){
 if(!p.adaptive)return ''
 const insertMin=['h3','sdxx'].includes(p.provider)?4:2
 return [
 '先基于人物、画面变化、说话人和动作判断整片类型，新增顶层 strategy 字段，取 talk 单人同场连续讲述（允许短暂插画面）、dialogue 同场对话、drama 多人复杂剧情、scenes 实质性多场景切换、product 纯商品展示。不要因偶尔商品特写误判为换场。另写 reason 一句具体依据。',
 '主线 groups 按完整句、动作结束和自然停顿划分基础段，每段4到15秒、最多4镜。talk 不足15秒的连续句子可合成一镜。系统会按镜头和停顿将相邻主讲段组合到最多'+p.segmentMax+'秒，同场对话至多'+Math.min(20,p.segmentMax)+'秒。不要强行凑满。人物位置、朝向、服装、相机、手和商品状态在段尾和下段开场衔接。多人剧情不拆动作，多场景在换场切开，纯商品依展示动作分段。',
 ...(p.speechFlow?[speechRules]:['仅 talk 发现主讲声音连续但画面短暂离开人物展示商品/环境，单独输出顶层 inserts 数组，例如 [{"at":25,"seconds":5,"action":"玄关桌上商品正面特写，镜头推进"}]。at 为新主线从0开始的秒数，seconds 为'+insertMin+'至15整数秒。按原片实际切镜映射，短于'+insertMin+'秒不单独生成。严禁自行添加原片没有的插镜，其他类型给空数组。辅助总秒数不超过主线30%，每个镜头按可选秒数安排，优先真实使用环境。所有插镜不得重叠，不得超出主线。',
 '有插镜时主线依然完整拍摄主讲人，原句与台词时长全部保留，不在主线重复安排该特写，不改为旁白；插镜无台词、无口型、不占主线时间。尽量让主线自然停顿的段界落在插镜内。原台词不变，只替换必要商品信息。']),
 JSON.stringify({allowedSeconds:p.allowedSeconds,sourceSeconds:p.duration,candidateCuts:p.cuts||[]})].join('\n')
}
function boundaryScore(p,g,time,inserts,scale){
 const last=g.shots.flatMap(s=>s.lines).at(-1)
 const gap=Number(p.rows[last+1]?.start)-Number(p.rows[last]?.end)
 const pause=Number.isFinite(gap)?Math.min(1,Math.max(0,gap)):0
 const hidden=inserts.some(x=>x.at+.2<=time&&x.at+x.seconds-.2>=time)
 const nearCut=p.cuts?.some(t=>Math.abs(t*scale-time)<.35)
 return (hidden?8:0)+pause*3+(nearCut?1:0)
}
function combine(p,groups,max,inserts){
 const times=[0]
 for(const g of groups)times.push(times.at(-1)+g.seconds)
 const scale=times.at(-1)/(p.duration||times.at(-1))
 const best=[{score:0,groups:[]}]
 for(let i=0;i<groups.length;i++){
  if(!best[i])continue
  const shots=[]
  for(let j=i;j<groups.length;j++){
   const seconds=times[j+1]-times[i]
   shots.push(...groups[j].shots)
   if(p.quality&&(scene(groups[i])!==scene(groups[j])||groups[i].room!==groups[j].room))break
   if(seconds>max||shots.length>4)break
   if(p.allowedSeconds&&!p.allowedSeconds.includes(seconds))continue
   const score=best[i].score+20+Math.max(0,Math.min(max,12)-seconds)*.4-
    (j+1===groups.length?0:boundaryScore(p,groups[j],times[j+1],inserts,scale))
   if(!best[j+1]||score<best[j+1].score)best[j+1]={score,groups:[...best[i].groups,
    {seconds,...(p.quality?{scene:scene(groups[i]),...(p.roomMode?{room:groups[i].room}:{})}:{}),start:groups[i].start,end:groups[j].end,shots:[...shots]}]}
  }
 }
 return best[groups.length]?.groups||groups
}
export function arrange(p,draft){
 if(!p.adaptive)return draft
 if(p.quality){draft=structuredClone(draft);identity(p,draft);fitSpeech(p,draft)}
 const main=draft.groups
 if(!Array.isArray(main)||!main.length||main.length>24||main.some(g=>!Array.isArray(g?.shots)||!Number.isInteger(g.seconds)))throw Error('请重新核对主线分段')
 const roles=new Set(main.flatMap(g=>g.shots.filter(s=>s.lines?.length).map(s=>s.speaker)))
 const voices=new Set(p.rows.filter(r=>!r.unknownSpeaker&&r.speakerId!=null).map(r=>r.speakerId))
 let style=Object.hasOwn(styles,draft.strategy)?draft.strategy:'standard'
 const notes=[]
 if(style==='standard')notes.push('未能确认原片类型，请先核对主线分段')
 if(style==='talk'&&(roles.size!==1||roles.has('旁白')||voices.size>1)){
  style='standard';notes.push('主讲人与台词标注不一致，保留原分段，请核对角色和插镜')
 }
 if(style==='dialogue'&&(roles.size>2||voices.size>2))style='drama'
 const max=Math.min(p.segmentMax,style==='talk'?30:style==='dialogue'?20:15)
 if(style!=='talk'&&draft.inserts?.length)notes.push('原片类型与辅助画面不一致，已暂停自动生成，请核对镜头')
 let inserts=style==='talk'&&Array.isArray(draft.inserts)?[...draft.inserts].sort((a,b)=>a.at-b.at):[]
 if(inserts.length>12)throw Error('辅助镜头过多，请核对原片')
 if(p.quality)inserts=budget(p,main,inserts,notes)
 let groups=ensemble(p,main)?divideTurns(p,main,max):
   style==='talk'||style==='dialogue'?combine(p,main,max,inserts):[...main]
 const mainCount=groups.length
 for(const x of inserts){
  if(typeof x.action!=='string'||!x.action.trim())throw Error('辅助镜头缺少动作')
  groups.push({...(p.roomMode?{room:x.room}:{}),at:x.at,seconds:x.seconds,start:'按参考图构图',end:'完成展示',shots:[{seconds:x.seconds,lines:[],speaker:'',text:'',action:x.action}]})
 }
 return {...draft,groups,layout:{style,label:styles[style],max,mainCount,notes,reason:String(draft.reason||'').slice(0,150)}}
}
