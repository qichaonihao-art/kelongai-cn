// Only fixed labels and numeric metrics cross the diagnostics boundary.
// Never persist raw errors, prompts, paths, media, account details or vendor IDs.
import {appendFileSync,readFileSync,renameSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {billFor} from './billing.mjs'
import {sameMeasurement} from './captions.mjs'
import {stepFor} from './timeline.mjs'

const phases='分析中 分析中断 待审稿 分段生成 已暂停 等待轻剪 合成中 合成失败 已交付'.split(' ')
const states='待生成 排队 提交中 生成中 待增强 提交增强中 增强中 核对中 待核对 查询暂停 结果未知 增强暂停 增强失败 增强结果未知 失败 已完成'.split(' ')
const steps=[...phases,...states,...'等待分析 解析原片、识别台词与镜头 复用原片分析 辨认原片无字装饰 定位商品切入点，保留原话 复用商品识别 识别商品 编排分镜 从原片选取人物造型 从原片补选主讲人出镜画面 缩小候选图重试人物识别 补齐演员与场景 核对口播商品和使用方式 准备场景图 局部修复场景 换帧局部修复 匹配角色音色 复核主讲人与旁白 审核全片连续性 等待审稿 核对已确认文案中的商品 检查场景与人物 按确认文案核对并修正画面 对照原片检查全片衔接 分段已齐 生成、增强与核对 生成与核对 等待处理异常 等待继续生成 轻剪合成 复用人声与音乐分离 精简预览重试视觉分析 原片预处理 人声与音乐分离 原片视觉分析 原片音色与配乐 上传原片 链接解析'.split(' ')]
const actions={redub:'旁白重配',patchSpeech:'原声修错字',new:'新建任务',upload:'素材上传','import-link':'链接解析',quoteCopy:'文案报价',approveCopy:'确认文案',repairProduct:'重新转移商品',retryPortrait:'重选人物',retryAnalysis:'重新分析',save:'保存分镜',redo:'单段重做',generate:'生成分段',inspect:'重查语音',select:'切换版本或字幕',resumeEnhance:'恢复增强',resume:'恢复查询',deliver:'交给轻剪',claim:'轻剪接单',finish:'轻剪合成',room:'处理场景',bind:'绑定原任务',halt:'停止排队',suggestEdits:'修正分镜',recheckPicture:'复查画面',recheckDirector:'复查衔接'}
const labels=[...steps,...Object.values(actions),...'口播纠偏 分段下载 增强下载 语音交付核对 语音识别 画面抽检 商品复核 选取人物 场景回退 文案手动放行 分段排队 分镜自动拆段 成片检查 轻剪重新接单 本地处理排队 分析预览编码 商品缓存命中 商品视觉处理 装饰处理 切入点处理 场景候选处理 识别用时 抽检用时 轻剪下载 轻剪配乐 轻剪编码 轻剪校验'.split(' ')]
const rules=[
 [/上传素材(?:超时| HTTP 408)/,'参考素材上传超时'],[/上传素材连接异常/,'参考素材连接异常'],
 [/旁白过长|旁白时间不足/,'旁白时长不足'],[/边界重叠|重配旁白时间/,'对白切点冲突'],[/重配台词|重配语音/,'重配未通过核对'],[/旁白重配|音色创建状态/,'旁白重配异常'],
 [/旁白身份|核对说话人/,'说话人待核对'],[/末尾几乎无停顿|尾字/,'尾音风险'],[/语速|响度/,'语速或响度异常'],
 [/人物裁剪|人物图保存|识别结果解析|未返回有效 JSON/,'人物选帧处理失败'],[/抽检未完成/,'未完成抽检'],[/小数点/,'数字读法差异'],
 [/(商品|摆台|图案|边框|印字).{0,30}(虚化|模糊|不完整|缺失|消失|失焦|半透明|涂抹|融合|遮挡)/,'商品清晰度风险'],
 [/乱码|叠字|内嵌文字|花字|马赛克|水印|双字幕/,'画面文字或残留'],[/全片对照|画面抽检/,'画面一致性'],
 [/台词太长|可能说不完|模型单段最多/,'台词超时'],[/本款名称|商品名|商品品类/,'商品名称或品类不符'],[/商品文案|商品转移|原商品|旧品/,'商品转移未通过'],
 [/原句|遗漏|乱序/,'原句顺序或覆盖'],[/画面与台词|分镜衔接|审核引用|审核结果/,'分镜一致性'],[/口型|闭唇/,'口型冲突'],[/音色|声线/,'音色异常'],[/未识别到人声|没有音轨|无人声/,'缺少人声或音轨'],
 [/实说|字幕|语音识别/,'语音或字幕差异'],[/密钥|鉴权|授权|未配置/,'配置或权限'],[/超时|timeout|timed out/i,'服务超时'],[/限流|并发|容量/,'服务限流'],[/media_processing_pending/i,'素材处理中'],[/validation_error|InvalidParameter|参数/i,'参数校验'],
 [/取帧|截图|抽帧/,'取帧失败'],[/人物照|人物图|出镜|选帧/,'人物参考不足'],[/遮挡|场景图|场景库/,'场景参考异常'],[/描述生成|仅用描述/,'改用文字描述'],[/增强/,'增强异常'],[/磁盘|空间不足/,'存储空间不足'],[/网络|fetch failed|ECONN/i,'网络异常'],[/版本已更新|状态已|请刷新/,'任务状态变化'],[/计费秒数|预算/,'超出预算'],[/HTTP/i,'服务返回错误'],[/缺少|不存在|过期/,'素材或配置缺失']
]
const reasons=[...rules.map(([,name])=>name),'其他异常','阶段中断','识别结果为空']
const pick=(value,values)=>values.includes(value)?value:'其他'
const num=v=>Number.isFinite(v)?v:null
const stamp=v=>Math.max(0,num(v)||0)
const normalized=s=>typeof s==='string'?s.replace(/[\s\p{P}]/gu,''):''
const count=s=>[...normalized(s)].length
const sanitizePrompt=s=>typeof s==='string'&&s.trim()?s.replace(/https?:\/\/\S+/gi,'[url]').replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g,'[redacted]').slice(0,4000):null
const step=s=>pick(String(s||'').split(' · ')[0].replace(/^准备场景图 .*/,'准备场景图'),labels)
export function classify(error){
 const message=['TimeoutError','AbortError'].includes(error?.name)?'服务超时':String(error?.message||error||'')
 const http=message.match(/(?:HTTP\s*|异常\s*|状态码\s*)([45]\d\d)\b/i)
 return {reason:rules.find(([re])=>re.test(message))?.[1]||'其他异常',...(http?{http:Number(http[1])}:{})}
}
function eventFields(e){
 const row={at:stamp(e.at),step:step(e.step),result:pick(e.result,['完成','开始','异常','提醒','人工操作','恢复'])}
 if(e.reason)row.reason=pick(e.reason,reasons)
 for(const k of ['http','segment','shot','ms','attempt','seconds','characters','requiredSeconds','segments','bytes','changes','maxSeconds','candidates','compact'])
   if(Number.isFinite(e[k]))row[k]=e[k]
 return row
}
function lengths(plan,lines){
 let i=0
 return (plan?.groups||[]).flatMap((g,segment)=>g.shots.map((s,j)=>{
   const characters=s.text?count(lines?.[i++]??s.text):0
   return {segment:segment+1,shot:j+1,seconds:num(s.seconds),characters,
     requiredSeconds:characters?Math.ceil((characters/4.5+(j===g.shots.length-1 ? .4 : 0))*10)/10:0}
 }))
}
// Two bounded files per binding. Append only on transitions, never on polling or heartbeats.
export function monitor(root){
 const failures=new Set()
 function file(owner){
   if(!/^[0-9a-f]{64}$/.test(owner))throw Error('invalid scope')
   return join(root,'flow-'+owner+'.jsonl')
 }
 function record(p,label,result,metrics={},error){
   try{
     const target=file(p.owner)
     const row=eventFields({...metrics,at:Date.now(),step:label,result,...(error?classify(error):{})})
     if((statSync(target,{throwIfNoEntry:false})?.size||0)>=1024*1024)renameSync(target,target+'.prev')
     appendFileSync(target,JSON.stringify({id:p.id,...row})+'\n',{mode:0o600})
   }catch{if(p?.owner)failures.add(p.owner)}
 }
 function action(p,op,b,error){
   try{
     if(!Object.hasOwn(actions,op))return
     const metrics={}
     if(Number.isInteger(b?.index)&&p.clips?.[b.index])metrics.segment=b.index+1
     if(error?.issues?.length){
       const first=error.issues[0]
       metrics.segment=first.segment
       metrics.shot=first.shot
     }
     if(error&&Array.isArray(b?.lines)){
       const segment=Number(error.message?.match(/第\s*(\d+)\s*段/)?.[1])
       const shots=lengths(p.plan,b.lines).filter(s=>s.segment===segment)
       const longest=shots.sort((a,b)=>(b.requiredSeconds-b.seconds)-(a.requiredSeconds-a.seconds))[0]
       if(longest)Object.assign(metrics,longest,{maxSeconds:p.segmentMax||15})
     }
     record(p,actions[op],error?'异常':'人工操作',metrics,error)
   }catch{/* An invalid draft must not affect the original response. */}
 }
 function report(owner,list,days,id,now=Date.now()){
   const start=now-days*86400000
   const selected=list.filter(p=>p.owner===owner&&(id?p.id===id:p.created>=start))
   const byId=new Map(selected.map(p=>[p.id,[]])),intake=[]
   let partial=failures.has(owner)
   const target=file(owner)
   for(const path of [target+'.prev',target]){
     let data
     try{data=readFileSync(path,'utf8')}catch(e){if(e.code!=='ENOENT')partial=true;continue}
     for(const line of data.split('\n')){
       if(!line)continue
       try{
         const e=JSON.parse(line)
         if(byId.has(e.id))byId.get(e.id).push(eventFields(e))
         else if(!id&&!e.id&&e.at>=start)intake.push(eventFields(e))
       }catch{partial=true}
     }
   }
   const tasks=selected.map((p,i)=>snapshot(p,i+1,byId.get(p.id),now))
   return {schema:'drama-flow-1',generatedAt:now,days:id?null:days,partial,summary:summarize(tasks),intake,tasks}
 }
 return {record,action,report}
}

function snapshot(p,index,events,now){
 const bill=billFor(p),current=step(stepFor(p))
 const timeline=(p.timing?.steps||[]).map(s=>({
   step:step(s.label),start:stamp(s.start),ms:Math.max(0,(num(s.end)??now)-stamp(s.start)),
   status:s.failed?'中断':s.end==null?'进行中':'结束'
 }))
 const clips=(p.clips||[]).map((c,i)=>{
   const v=c.versions?.[c.selected],g=v?.group||p.plan?.groups?.[i]
   const history=events.filter(e=>e.segment===i+1)
   const script=g?.shots.map(s=>s.text).join('')||'',raw=v?.rows?.map(r=>r.text).join('')||''
   const expected=normalized(script),recognized=normalized(raw)
   const sameSize=sameMeasurement(script,raw)
   const heard=[...recognized]
   const mismatch=[...expected].findIndex((x,i)=>x!==heard[i])
   const voiced=g?.shots.filter(s=>s.text)||[]
   const began=history.findLast(e=>e.step===c.status&&e.result==='开始')
   const elapsedToDownload=state=>{
     const start=history.findLast(e=>e.step===state&&e.result==='开始')
     const end=history.find(e=>e.at>=start?.at&&e.step===(state==='生成中'?'分段下载':'增强下载')&&e.result==='完成')
     return end?Math.max(0,end.at-start.at-end.ms):null
   }
   return {segment:i+1,stageMs:began?Math.max(0,now-began.at):null,status:pick(c.status,states),seconds:num(g?.seconds),actualSeconds:num(v?.seconds),
     generationWaitMs:elapsedToDownload('生成中'),enhancementWaitMs:elapsedToDownload('增强中'),
     overlay:g?.at!=null,versions:c.versions?.length||0,selected:v?c.selected+1:null,
     speech:!expected?'无台词':!Array.isArray(v?.rows)?'待识别':!recognized?'未识别':expected===recognized?'文字一致':sameSize?'尺寸读法一致':'识别有差异',
     expectedChars:count(script),recognizedChars:count(raw),
     firstDifference:!expected||!recognized||expected===recognized||sameSize?null:(mismatch<0?count(script):mismatch)+1,
     narratorOnly:!!voiced.length&&voiced.every(s=>s.speaker==='旁白'),voiceRepaired:!!v?.repaired,
     dubMode:pick(v?.dubbed||v?.ref?.dubMode,['pure','mixed']),dubAttempted:!!(v?.dubAttempt||v?.dubbed),
     ...(v?.dubIssue?{dubIssue:classify(v.dubIssue).reason}:{}),
     ...(v?.dialogue?{dialogue:Object.fromEntries(['turns','aligned','known','compared','shared','changed','late','suspect'].map(k=>[k,num(v.dialogue[k])]))}:{}),
     pitchShiftSemitones:num(v?.pitchShift),toneDelta:pick(v?.toneDelta,['ok','suspect','strong','unknown']),
     subtitleMode:!p.sub?'关闭':!v?'待生成':v.customRows?'手动校对':v.applyEdits?'已纠错':expected&&!recognized?'估算时间':'随识别',
     retries:stamp(c.retries),enhanced:!!v?.enhanced,visualChecked:!!v?.visualDone,voiceRows:v?.rows?.length??null,
     ...(sanitizePrompt(v?.ref?.prompt||c.ref?.prompt)?{prompt:sanitizePrompt(v?.ref?.prompt||c.ref?.prompt),refs:{images:(v?.ref||c.ref)?.images?.length||0,audio:(v?.ref||c.ref)?.audio?.length||0}}:{}),
     ...(c.issue?{issue:classify(c.issue)}:{}),warnings:[...new Set([v?.visualIssue,v?.warning,v?.directorNote].filter(Boolean).flatMap(x=>String(x).split(' · ').filter(y=>y!=='画面抽检')).map(x=>classify(x).reason))]}
 })
 const last=timeline.at(-1)
 return {index,created:stamp(p.created),phase:pick(p.phase,phases),current:last?.status==='进行中'?last.step:current,
   model:pick(p.provider,['h3','la','sdxx','relay','wan','seed']),resolution:pick(p.res,['480p','720p','768p','1080p']),
   elapsedMs:Math.max(0,(num(p.timing?.finishedAt)??now)-stamp(p.created)),reviewMs:timeline.filter(t=>t.step==='等待审稿').reduce((n,x)=>n+x.ms,0),
   sourceSeconds:num(p.duration),plannedSeconds:num(p.plan?.duration),billableSeconds:num(p.plan?.billable??p.plan?.duration),
   settings:{uniformNarrator:!!p.uniformNarrator,subtitles:!!p.sub,sourceCast:!!p.sourceCast,copyRun:!!p.copyRun,visualCheck:!!p.visualCheck,keepEffects:!!p.keepEffects,music:pick(p.bgm,['source','custom','none'])},
   assets:{sourcePortraits:p.actors?.filter(a=>a.frameRef&&a.image).length||0,actors:p.actors?.length||0,voices:p.bindings?.length||0,descriptionRoles:p.descriptionRoles?.length||0,
     rooms:(p.rooms||[]).map(r=>({image:!!r.image,reused:!!r.reused,descriptionOnly:!!r.skip,repairs:stamp(r.repairCount),...(r.error?{issue:classify(r.error)}:{})}))},
   copy:{editedLines:p.confirmedEdits?.length||0,productCorrections:p.productChanges?.length||0,
     exactProductMention:p.product&&p.plan?normalized(p.plan.groups.flatMap(g=>g.shots.map(s=>s.text)).join('')).includes(normalized(p.product)):null},
   productCheck:p.productCheck?.manual?'人工放行':p.productCheck?.failed?'未通过':p.productCheck?.key?'通过':'未记录',
   ...(p.error?{issue:classify(p.error)}:{}),outputs:p.outputs?.length||0,
   cost:{yuan:num(bill.total),partial:!!bill.partial,pending:!!bill.pending,items:bill.rows.map(r=>({
     type:pick(r.type,['drama','drama_enhance','drama_guide','drama_analyze','drama_portrait','drama_plan','drama_product','drama_review','drama_separate','drama_visual_check','drama_room','drama_scene','drama_person0','drama_person1','drama_person2','drama_captions','asr','tts']),
     count:r.count,tokens:num(r.tokens),seconds:num(r.seconds),yuan:num(r.cost),unknown:!!r.unknown}))},
   shots:lengths(p.plan),clips,timeline,events}
}
function summarize(tasks){
 const problems=new Map(),times=new Map(),models=new Map()
 for(const t of tasks){
   const model=t.model+' · '+t.resolution
   if(!models.has(model))models.set(model,{model,tasks:0,delivered:0,interrupted:0,manualOverride:0,segmentRedo:0,automaticSplit:0})
   const stats=models.get(model)
   stats.tasks++
   if(t.phase==='已交付')stats.delivered++
   if(t.events.some(e=>e.result==='异常')||t.timeline.some(s=>s.status==='中断'))stats.interrupted++
   if(t.productCheck==='人工放行'||t.events.some(e=>e.step==='文案手动放行'))stats.manualOverride++
   if(t.events.some(e=>e.step==='单段重做'&&e.result==='人工操作'))stats.segmentRedo++
   if(t.events.some(e=>e.step==='分镜自动拆段'))stats.automaticSplit++
   const seen=new Set()
   function issue(name,reason){
     const key=name+' · '+reason
     if(!problems.has(key))problems.set(key,{name,reason,tasks:0,count:0})
     const row=problems.get(key)
     row.count++
     if(!seen.has(key)){row.tasks++;seen.add(key)}
   }
   for(const c of t.clips){
     for(const [label,ms] of [['等待生成结果',c.generationWaitMs],['等待增强结果',c.enhancementWaitMs]]){
       if(ms==null)continue
       if(!times.has(label))times.set(label,[])
       times.get(label).push(ms)
     }
   }
   for(const e of t.events)if(e.result==='完成'&&e.ms!=null){
     if(!times.has(e.step))times.set(e.step,[])
     times.get(e.step).push(e.ms)
   }
   for(const e of t.events)if(e.result==='异常'||e.result==='提醒')issue(e.step,e.reason||'其他异常')
   for(const s of t.timeline){
     if(s.status==='中断'&&!t.events.some(e=>e.step===s.step&&e.result==='异常'&&e.at>=s.start&&e.at<=s.start+s.ms+100))issue(s.step,'阶段中断')
     if(s.status!=='结束'||['等待审稿','等待继续生成','已暂停','等待处理异常'].includes(s.step))continue
     if(!times.has(s.step))times.set(s.step,[])
     times.get(s.step).push(s.ms)
   }
   if(t.productCheck==='未通过'&&!t.events.some(e=>e.reason?.includes('商品'))&&!t.issue?.reason.includes('商品'))issue('商品复核','商品转移未通过')
   for(const r of t.assets.rooms)if(r.issue&&!t.events.some(e=>e.reason===r.issue.reason))issue('准备场景图',r.issue.reason)
   if(t.issue&&!t.events.some(e=>e.reason===t.issue.reason))issue(t.current,t.issue.reason)
   for(const c of t.clips)for(const reason of new Set([c.issue?.reason,...c.warnings].filter(Boolean)))
     if(!t.events.some(e=>e.segment===c.segment&&e.reason===reason))issue('分段检查',reason)
 }
 const slow=[...times].map(([name,values])=>{
   values.sort((a,b)=>a-b)
   return {name,samples:values.length,averageMs:Math.round(values.reduce((n,v)=>n+v,0)/values.length),p95Ms:values[Math.ceil(values.length*.95)-1]}
 }).sort((a,b)=>b.averageMs-a.averageMs)
 return {models:[...models.values()],tasks:tasks.length,delivered:tasks.filter(t=>t.phase==='已交付').length,
   blocked:tasks.filter(t=>['分析中断','已暂停','合成失败'].includes(t.phase)).length,
   redo:tasks.filter(t=>t.clips.some(c=>c.versions>1)).length,
   problems:[...problems.values()].sort((a,b)=>b.tasks-a.tasks||b.count-a.count),slow}
}
