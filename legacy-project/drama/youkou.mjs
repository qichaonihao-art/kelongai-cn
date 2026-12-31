import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {setTimeout as wait} from 'node:timers/promises'
import {readFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {check} from './plan.mjs'

const exec=createMediaProcessExecutor(promisify(execFile))
const root='https://api.youkou.cc/v1'
export const isYoukou=p=>['la','h3','sdxx'].includes(p.provider)
const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp',mp3:'audio/mpeg',wav:'audio/wav'}
export function laTask(value){
 const id=String(value??'').replace(/^video_/,'')
 check(/^[1-9]\d{0,29}$/.test(id),'请核对 LA 任务编号')
 return id
}
function taskFrom(data){
 const path=data.status_url?new URL(data.status_url,root+'/').pathname:''
 const fromUrl=path.match(/\/tasks\/(\d+)\/?$/)?.[1]
 const ids=[data.task_id,data.id].filter(x=>x!=null)
 const safe=ids.filter(x=>typeof x!=='number'||Number.isSafeInteger(x))
 check(fromUrl||ids.length===safe.length,'LA 回执编号精度不足')
 const id=laTask(fromUrl??safe[0])
 for(const value of safe)check(laTask(value)===id,'LA 回执编号不一致')
 return id
}
const choices=f=>[f?.values,f?.enum,f?.allowed_values].find(Array.isArray)
function verifyInput(fields,{ratio,seconds,images,audios,prompt}){
 const specs={aspect_ratio:ratio,duration_seconds:seconds,input_images:images||undefined,input_audios:audios||undefined,prompt}
 for(const [name,value] of Object.entries(specs)){
   const f=fields[name]
   if(value==null||!f)continue
   check(f.status===undefined||f.status==='supported','LA 当前目录不支持 '+name+'，尚未下单')
   if(name==='aspect_ratio'||name==='duration_seconds'){
     const options=choices(f)
     if(options)check(options.some(v=>String(v)===String(value)),'LA 不支持 '+name+' 的值 '+value)
     if(name==='duration_seconds')check(value>=(f.min??0)&&value<=(f.max??Infinity),'LA 分段时长超出范围')
   }else if(name.startsWith('input_')){
     check(value>=(f.min_count??0)&&value<=(f.max_count??f.maxItems??Infinity),'LA '+name+' 数量超出当前模型限制')
   }else{
     check([...value].length<=Math.min(20000,f.max_length??20000)&&Buffer.byteLength(value)<=Math.min(80000,f.max_bytes??80000),'LA 提示词过长，请精简商品说明或人物设定')
   }
 }
}
function errorHint(error,key,detail){
 const code=error?.code
 const param=error?.param||error?.field||error?.details?.[0]?.field||error?.details?.[0]?.param||(Array.isArray(detail?.detail?.[0]?.loc)?detail.detail[0].loc.join('.'):null)
 return [code,param].filter(x=>typeof x==='string'&&(!key||!x.includes(key))&&/^[a-z][a-z0-9_.[\]-]{0,55}$/.test(x)).join(' · ')
}
function reason(status){
 return ({401:'密钥无效',402:'余额不足',403:'请检查密钥权限',404:'未找到模型、素材或任务',413:'素材过大',429:'请求过于频繁'})[status]||'请核对服务商记录'
}
export function createLA(file,key,request=fetch,{h3=false,sdxx=false,gate={next:0},sleep=wait}={}){
 const model=sdxx?'sd2.6 Flash 按秒 XX':h3?'MiniMax H3视频生成':'Wan3.0-Video'
 const media=new Map()
 // Limit allocation before reading each file, across all channels.
 gate.waiters??=[]
 gate.uploads??=0
 async function limitedUpload(p,id,onRetry){
   if(gate.uploads>=3)await new Promise(resolve=>gate.waiters.push(resolve))
   else gate.uploads++
   try{
     ensureActive(p)
     if(Date.now()<gate.cooldown)throw Object.assign(Error('服务商限流，稍后继续'),{laCancelled:true})
     return await upload(p,id,onRetry)
   }finally{
     const next=gate.waiters.shift()
     if(next)next()
     else gate.uploads--
   }
 }
 // Space actual POSTs after shared uploads resolve. Never wait for video generation.

 let validUntil=0,checking,contract,resolutions
 async function call(route,options={},timeout=60000){
   check(key,'请先配置剧情剪辑的第三方密钥 DRAMA_YOUKOU_API_KEY')
   const r=await request(root+route,{...options,headers:{Authorization:'Bearer '+key,...options.headers},redirect:'manual',signal:AbortSignal.timeout(timeout)})
   if(!r.ok){
     const detail=await r.json().catch(()=>null)
     const stage=route==='/catalog'?'读取目录':route==='/media/uploads'?'上传素材':route==='/videos'?'提交视频':'查询任务'
     const hint=errorHint(detail?.error,key,detail)
     const rawMsg=String(detail?.error?.message||detail?.message||'').replace(/https?:\/\/\S+/g,'[url]').slice(0,240)
     if(rawMsg&&(!key||!rawMsg.includes(key)))console.warn('[drama-youkou]',model,stage,'HTTP',r.status,hint,rawMsg)
     const err=Error('LA '+stage+' HTTP '+r.status+'，'+reason(r.status)+(hint?' · '+hint:''))
     if(route==='/videos'&&r.status===503&&detail?.error?.code==='media_processing_pending'){
       err.message='LA 提示素材仍在处理，本段是否受理尚未确认。请核对本段时长和开场画面，勿重复下单（503 · media_processing_pending）'
     }
     if(r.status===429)gate.cooldown=Date.now()+30000
     err.status=r.status
     err.rejected=[400,401,402,403,404,413,415,422].includes(r.status)
     throw err
   }
   return r
 }
 async function readCatalog(){
   if(Date.now()<validUntil)return contract
   checking??=(async()=>{
     const catalog=await (await call('/catalog')).json().catch(()=>null)
     const rows=catalog?.data
     check(Array.isArray(rows),'LA 模型目录返回格式异常，无法确认可用规格')
     check(rows.length,'LA 模型目录为空，未开放任何可见模型，请检查密钥的目录读取权限和所属站点')
     // Published names may appear alongside stable mdl_ IDs. Never match display labels or other Wan channels.
     const named=rows.filter(m=>[m?.model,m?.id,m?.name].includes(model))
     check(named.length,'LA 目录返回 '+rows.length+' 个模型，未找到调用名 '+model+'，请核对服务商当前目录及密钥所属站点')
     const paths=['/v1/videos','/videos']
     const videos=named.filter(m=>paths.some(path=>m.endpoint===path||Array.isArray(m.endpoints)&&m.endpoints.includes(path)||m.parameters?.[path]?.fields))
     check(videos.length,'LA 目录中有 '+model+'，但未列出 /v1/videos 视频生成接口')
     check(videos.length===1,'LA 目录有多条同名视频记录，请核对服务商目录')
     const item=videos[0]
     check(item.api_status!=='temporarily_delisted','LA 模型暂时下架，请稍后重试')
     check(item.available!==false,'LA 目录标记此模型暂不可用，请核对服务商状态')
     // The endpoint contract lists allowed resolution strings under fields.resolution.values.
     // Never infer support from pricing, input limits, or another channel.
     const fields=paths.map(path=>item.parameters?.[path]?.fields?.resolution).filter(Boolean)
     const lists=[]
     for(const field of fields){
       check(field.status===undefined||field.status==='supported','LA 目录未确认分辨率参数可用，未提交')
       const options=choices(field)
       if(options)lists.push(options)
     }
     if(!lists.length&&Array.isArray(item.resolutions))lists.push(item.resolutions)
     if(!lists.length){
       const keys=Object.keys(fields[0]||{}).filter(k=>/^[a-z_]{1,32}$/.test(k)).slice(0,10)
       throw Error('LA 目录缺少分辨率列表，未提交。resolution 字段：'+(keys.join('、')||'无'))
     }
     resolutions=lists[0].filter(r=>lists.every(options=>options.includes(r)))
     if(!h3)check(lists.every(options=>options.includes('480P')),'LA 目录未列出 480P，已停止，不切换其他规格')
     contract=item.parameters?.['/v1/videos']?.fields??item.parameters?.['/videos']?.fields??{}
     validUntil=Date.now()+300000
     return contract
   })().finally(()=>{checking=null})
   return checking
 }
 async function ready(input={}){
   const fields=await readCatalog()
   if(sdxx){
     check(input.res==='480p','LA 仅支持 480P 增强')
     check(input.seconds==null||Number.isInteger(input.seconds)&&input.seconds>=4&&input.seconds<=30,'LA 每段仅支持 4 至 30 秒')
     check((input.images||0)<=10&&(input.audios||0)<=5&&(!input.audios||input.images),'LA 最多 10 张图、5 段音频，声音需要搭配图片')
   }
   if(h3){
     check(['768p','1080p'].includes(input.res)&&resolutions.includes(input.res),'H3 目录未开放所选清晰度，未提交')
     check((input.images||0)<=9&&(input.audios||0)<=3&&(!input.audios||input.images),'H3 最多 9 张图、3 段音频，音频需要搭配图片')
     check(input.seconds==null||Number.isInteger(input.seconds)&&input.seconds>=4&&input.seconds<=15,'H3 每段仅支持 4 至 15 秒')
   }
   verifyInput({...fields,duration_seconds:fields.duration_seconds??fields.seconds},input)
   return fields
 }
 function ensureActive(p){
   if(p.phase==='已暂停')throw Object.assign(Error('项目已暂停，本段未提交'),{laCancelled:true,beforeSend:true})
 }
 // Only retry the file transfer. A /videos timeout may already represent a paid order.
 async function sendFile(p,blob,ext,onRetry){
   const delays=[2000,6000]
   for(let i=0;;i++){
     ensureActive(p)
     const body=new FormData()
     body.append('file',blob,'reference.'+ext)
     const start=Date.now()
     try{
       const r=await call('/media/uploads',{method:'POST',body},120000)
       const data=await r.json()
       check(r.status===201&&data&&typeof data.media_id==='string'&&data.media_id,'LA 素材上传未返回编号')
       return data
     }catch(e){
       const timeout=e.name==='TimeoutError'||[408,504].includes(e.status)
       const transient=timeout||[502,503].includes(e.status)||['ECONNRESET','ETIMEDOUT','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(e.cause?.code??e.code)
       if(!transient){
         if(e instanceof SyntaxError)throw Error('LA 素材上传回执异常，本段未提交视频')
         throw e
       }
       const issue='LA 上传素材'+(timeout?'超时':'连接异常')+(e.status?' HTTP '+e.status:'')+'（'+(blob.type.startsWith('audio')?'音频':'图片')+'）'
       if(i>=delays.length)throw Error(issue+'，已尝试 3 次，本段未提交视频。请稍后重试本段')
       onRetry?.({attempt:i+1,ms:Date.now()-start,bytes:blob.size},issue)
       await sleep(delays[i]+Math.floor(Math.random()*500))
     }
   }
 }
 async function upload(p,id,onRetry){
   let ext=id.split('.').pop(),bytes
   if(ext==='m4a'){
     const result=await exec('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',file(id),'-vn','-ar','24000','-ac','1','-c:a','pcm_s16le','-f','wav','pipe:1'],{encoding:'buffer',timeout:30000,maxBuffer:15*1024*1024})
     bytes=result.stdout;ext='wav'
     bytes.writeUInt32LE(bytes.length-8,4)
     const pos=bytes.indexOf('data',12)
     check(pos>=12,'声音格式转换失败')
     bytes.writeUInt32LE(bytes.length-pos-8,pos+4)
   }else bytes=await readFile(file(id))
   check(mime[ext]&&bytes.length<=(mime[ext].startsWith('audio')?15:sdxx?30:20)*1024*1024,'LA 素材格式或大小超限')
   const data=await sendFile(p,new Blob([bytes],{type:mime[ext]}),ext,onRetry)
   check(data.status==='ready','LA 参考素材尚未确认就绪，未提交视频，请稍后重试')
   if(h3&&mime[ext].startsWith('audio')&&Number.isFinite(Number(data.duration_seconds))&&Number(data.duration_seconds)<2){
     throw Error('H3 参考声音不足 2 秒（实测 '+Number(data.duration_seconds).toFixed(2)+' 秒），请更换更长音频')
   }
   return {media_id:data.media_id}
 }
 function reference(p,id,onRetry){
   ensureActive(p)
   const k=p.id+':'+id
   const old=media.get(k)
   if(old&&old.until>Date.now())return old.pending
   for(const [name,item] of media)if(item.until<=Date.now())media.delete(name)
   if(media.size>=256)media.delete(media.keys().next().value)
   const pending=limitedUpload(p,id,onRetry).catch(e=>{if(media.get(k)?.pending===pending)media.delete(k);throw e})
   media.set(k,{pending,until:Date.now()+3600000})
   return pending
 }
 async function submit(p,g,ref,attempt,onRetry){
   let body
   try{
     if(h3)check(['768p','1080p'].includes(p.res)&&['9:16','16:9'].includes(p.ratio),'H3 仅允许 768P 或 1080P')
     else check(p.res==='480p'&&['9:16','16:9'].includes(p.ratio),'LA 仅允许 480P')
     check(Number.isInteger(g.seconds)&&g.seconds>=(g.at!=null?2:4)&&g.seconds<=(p.adaptive?Math.min(30,p.segmentMax):15),'分段时长不符')
     check(ref.images.length<=10&&ref.audio.length<=5&&attempt,'请检查 LA 参考素材和分段编号')
     const prompt=ref.prompt.replace(/^(图\d+：|音频\d+仅参考)/gm,'@$1')
     const fields=await ready({res:p.res,ratio:p.ratio,seconds:g.seconds,images:ref.images.length,audios:ref.audio.length,prompt})
     check(prompt.trim()&&[...prompt].length<=(sdxx?15000:20000)&&Buffer.byteLength(prompt)<=(sdxx?60000:80000),'请检查 LA 提示词长度')
     // The shared gate limits file reads and uploads across all projects.
     const ids=[...ref.images,...ref.audio],uploaded=[]
     let next=0,failure
     async function consume(){
       while(!failure&&next<ids.length){
         const i=next++
         try{uploaded[i]=await reference(p,ids[i],onRetry)}catch(e){failure??=e}
       }
     }
     await Promise.all([consume(),consume(),consume()])
     if(failure)throw failure
     const input_images=uploaded.slice(0,ref.images.length),input_audios=uploaded.slice(ref.images.length)
     const payload={model,prompt,resolution:h3?p.res:'480P',aspect_ratio:p.ratio,duration_seconds:g.seconds}
     if(input_images.length)payload.input_images=input_images
     if(input_audios.length)payload.input_audios=input_audios
     if(!sdxx&&!h3&&fields.count?.status==='supported')payload.count=1
     if(!sdxx&&!h3&&fields.output_format?.status==='supported'&&choices(fields.output_format)?.includes('mp4'))payload.output_format='mp4'
     body=JSON.stringify(payload)
   }catch(e){throw Object.assign(e,{beforeSend:true})}
   const slot=Math.max(Date.now(),gate.next)
   gate.next=slot+2000
   const delay=slot-Date.now()
   if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay))
   ensureActive(p)
   if(Date.now()<gate.cooldown)throw Object.assign(Error('服务商限流，稍后继续'),{laCancelled:true,beforeSend:true})
   const r=await call('/videos',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':attempt},body},120000)
   check(r.status===202,'LA 提交结果未知，请核对原任务')
   const data=await r.json().catch(()=>null)
   check(data,'LA 已受理但回执无法读取，请核对原任务，不要重新提交')
   return taskFrom(data)
 }
 async function poll(task){
   const id=laTask(task)
   const data=await (await call('/tasks/'+id)).json().catch(()=>null)
   check(data,'LA 查询响应格式异常，保留原任务编号')
   if(data.id!=null||data.task_id!=null||data.status_url)check(taskFrom(data)===id,'LA 任务编号不一致')
   const raw=String(data.status||'').trim().toLowerCase()
   const status=raw==='in_progress'?'running':raw
   if(status==='failed')return {status,issue:errorHint(data.error,key)}
   return {status,url:status==='completed'?root+'/tasks/'+id+'/content':null}
 }
 async function content(task){
   const url=root+'/tasks/'+laTask(task)+'/content'
   const r=await request(url,{headers:{Authorization:'Bearer '+key},redirect:'manual',signal:AbortSignal.timeout(180000)})
   if(r.status===200)return r
   await r.body?.cancel().catch(()=>{})
   check([301,302,303,307,308].includes(r.status)&&r.headers.get('location'),'LA 原任务下载失败，请恢复查询')
   const target=new URL(r.headers.get('location'),url)
   check(target.protocol==='https:'&&!target.username&&!target.password,'无效的 LA 下载地址')
   // The signed storage URL must never receive the platform credential.
   try{
     const cdn=await request(target.href,{redirect:'error',signal:AbortSignal.timeout(180000)})
     if(cdn.status===200)return cdn
     await cdn.body?.cancel().catch(()=>{})
   }catch{/* Fall back to the original task's authenticated stream, never another order. */}
   return call('/tasks/'+laTask(task)+'/content?delivery=stream',{},180000)
 }
 function label(fn){
   if(!h3&&!sdxx)return fn
   return async(...args)=>{
     try{return await fn(...args)}catch(e){
       if(typeof e.message==='string'&&e.message.includes('LA '))e.message=e.message.replace('LA ',sdxx?'SD 2.6 Flash XX ':'MiniMax H3 ')
       throw e
     }
   }
 }
 return {ready:label(ready),submit:label(submit),poll:label(poll),content:label(content)}
}
