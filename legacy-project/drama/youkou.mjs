import {readFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {check} from './plan.mjs'

const exec=promisify(execFile)
const root='https://api.youkou.cc/v1'
const model='Wan3.0-Video'
const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp',mp3:'audio/mpeg',wav:'audio/wav'}
export function laTask(value){
 const id=String(value??'').replace(/^video_/,'')
 check(/^[1-9]\d{0,29}$/.test(id),'请核对 LA 任务编号')
 return id
}
function taskFrom(data){
 const id=data.task_id??data.id
 const path=data.status_url?new URL(data.status_url,root+'/').pathname:''
 const fromUrl=path.match(/\/tasks\/(\d+)\/?$/)?.[1]
 if(fromUrl&&id!=null&&typeof id==='string'&&/^(video_)?\d+$/.test(id))check(laTask(id)===fromUrl,'LA 回执编号不一致')
 if(!fromUrl&&typeof id==='number')check(Number.isSafeInteger(id),'LA 回执编号精度不足')
 return laTask(fromUrl??id)
}
function reason(status){
 return ({401:'密钥无效',402:'余额不足',403:'请检查密钥权限',404:'未找到模型、素材或任务',413:'素材过大',429:'请求过于频繁'})[status]||'请核对服务商记录'
}
export function createLA(file,key,request=fetch){
 const media=new Map()
 let validUntil=0,checking
 async function call(route,options={},timeout=60000){
   check(key,'请先配置剧情剪辑的 LA 密钥 DRAMA_YOUKOU_API_KEY')
   const r=await request(root+route,{...options,headers:{Authorization:'Bearer '+key,...options.headers},redirect:'manual',signal:AbortSignal.timeout(timeout)})
   if(!r.ok){
     await r.body?.cancel().catch(()=>{})
     const err=Error('LA '+r.status+'，'+reason(r.status))
     err.rejected=[400,401,402,403,404,413,415,422].includes(r.status)
     throw err
   }
   return r
 }
 async function ready(){
   if(Date.now()<validUntil)return
   checking??=(async()=>{
     const catalog=await (await call('/catalog')).json()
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
       const options=[field.values,field.enum,field.allowed_values].find(Array.isArray)
       if(options)lists.push(options)
     }
     if(!lists.length&&Array.isArray(item.resolutions))lists.push(item.resolutions)
     if(!lists.length){
       const keys=Object.keys(fields[0]||{}).filter(k=>/^[a-z_]{1,32}$/.test(k)).slice(0,10)
       throw Error('LA 目录缺少分辨率列表，未提交。resolution 字段：'+(keys.join('、')||'无'))
     }
     check(lists.every(options=>options.includes('480P')),'LA 目录未列出 480P，已停止，不切换其他规格')
     validUntil=Date.now()+300000
   })().finally(()=>{checking=null})
   return checking
 }
 async function upload(id){
   let ext=id.split('.').pop(),bytes
   if(ext==='m4a'){
     const result=await exec('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',file(id),'-vn','-ar','24000','-ac','1','-c:a','pcm_s16le','-f','wav','pipe:1'],{encoding:'buffer',timeout:30000,maxBuffer:15*1024*1024})
     bytes=result.stdout;ext='wav'
     bytes.writeUInt32LE(bytes.length-8,4)
     const pos=bytes.indexOf('data',12)
     check(pos>=12,'声音格式转换失败')
     bytes.writeUInt32LE(bytes.length-pos-8,pos+4)
   }else bytes=await readFile(file(id))
   check(mime[ext]&&bytes.length<=(mime[ext].startsWith('audio')?15:20)*1024*1024,'LA 素材格式或大小超限')
   const body=new FormData()
   body.append('file',new Blob([bytes],{type:mime[ext]}),'reference.'+ext)
   const r=await call('/media/uploads',{method:'POST',body},120000)
   const data=await r.json()
   check(r.status===201&&typeof data.media_id==='string'&&data.media_id,'LA 素材上传未返回编号')
   return {media_id:data.media_id}
 }
 function reference(project,id){
   const k=project+':'+id
   const old=media.get(k)
   if(old&&old.until>Date.now())return old.pending
   for(const [name,item] of media)if(item.until<=Date.now())media.delete(name)
   if(media.size>=256)media.delete(media.keys().next().value)
   const pending=upload(id).catch(e=>{media.delete(k);throw e})
   media.set(k,{pending,until:Date.now()+3600000})
   return pending
 }
 async function submit(p,g,ref,attempt){
   let body
   try{
     check(p.res==='480p'&&['9:16','16:9'].includes(p.ratio),'LA 仅允许 480P')
     check(Number.isInteger(g.seconds)&&g.seconds>=4&&g.seconds<=15,'分段时长不符')
     check(ref.images.length<=10&&ref.audio.length<=5&&attempt,'请检查 LA 参考素材和分段编号')
     await ready()
     const input_images=[],input_audios=[]
     for(const id of ref.images)input_images.push(await reference(p.id,id))
     for(const id of ref.audio)input_audios.push(await reference(p.id,id))
     const prompt=ref.prompt.replace(/^(图\d+：|音频\d+仅参考)/gm,'@$1')
     body=JSON.stringify({model,prompt,count:1,resolution:'480P',aspect_ratio:p.ratio,duration_seconds:g.seconds,
       output_format:'mp4',input_images,...(input_audios.length?{input_audios}:{})})
   }catch(e){throw Object.assign(e,{beforeSend:true})}
   const r=await call('/videos',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':attempt},body},120000)
   check(r.status===202,'LA 提交结果未知，请核对原任务')
   return taskFrom(await r.json())
 }
 async function poll(task){
   const id=laTask(task)
   const data=await (await call('/tasks/'+id)).json()
   if(data.id!=null||data.task_id!=null||data.status_url)check(taskFrom(data)===id,'LA 任务编号不一致')
   const status=String(data.status||'').toLowerCase()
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
   return request(target.href,{redirect:'error',signal:AbortSignal.timeout(180000)})
 }
 return {ready,submit,poll,content}
}
