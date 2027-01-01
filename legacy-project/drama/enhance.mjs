import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {createReadStream,statSync} from 'node:fs'
import {writeFile,rm} from 'node:fs/promises'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {check} from './plan.mjs'
const exec=createMediaProcessExecutor(promisify(execFile))
const first=(...values)=>values.find(v=>typeof v==='string'&&v.trim())?.trim()
function outputUrl(data){
 const queue=[data.result,data.output,data.data,data]
 for(let i=0;i<queue.length&&i<100;i++){
   const obj=queue[i]
   if(!obj||typeof obj!=='object')continue
   const url=first(obj.video_url,obj.videoUrl,obj.url,obj.output_url,obj.outputUrl)
   if(url)return url
   for(const val of Object.values(obj))if(val&&typeof val==='object'&&val!==data.result&&val!==data.output&&val!==data.data)queue.push(val)
 }
}
function uploadHeaders(raw){
 if(!Array.isArray(raw))return raw||{}
 const headers={}
 for(const h of raw){
   const name=first(h?.key,h?.name,h?.header,h?.header_name)
   const value=first(h?.value,h?.header_value)
   if(name&&value)headers[name]=value
 }
 return headers
}

// Match the library's MediaKit AIGC settings, but keep all task IDs and files in drama.
export function enhancer({keys,mediaBase}){
 async function api(route,body){
   const key=keys?.mediakitApiKey
   check(key&&mediaBase,'未配置 MediaKit 增强服务')
   const r=await fetch(mediaBase+'/api/v1/'+route,{
     headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
     method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)})
   const data=await r.json().catch(()=>null)
   if(!r.ok||!data||data.success===false){
     const error=Error(first(data?.error?.message,data?.message)||'增强接口异常 HTTP '+r.status)
     error.rejected=[400,401,403,404,413,422].includes(r.status)
     throw error
   }
   return data
 }
 return {
   async uploadSource(file){
     const data=await api('tools-sync/request-media-upload-url',{})
     const obj=data.result||data.data?.result||data.data
     const uri=first(obj?.file_id,obj?.fileId),url=first(obj?.upload_url,obj?.uploadUrl)
     check(uri&&url&&new URL(url).protocol==='https:','未获得增强上传地址')
     const r=await fetch(url,{method:(obj.method||'PUT').toUpperCase(),headers:{
       ...uploadHeaders(obj.upload_headers||obj.uploadHeaders),'Content-Type':'video/mp4','Content-Length':String(statSync(file).size)
     },body:createReadStream(file),duplex:'half',signal:AbortSignal.timeout(300000)})
     await r.body?.cancel().catch(()=>{})
     check(r.ok,'增强原片上传失败 HTTP '+r.status)
     return uri
   },
   async submitEnhance(uri){
     const obj=await api('tools/enhance-video',{video_url:uri,scene:'aigc',tool_version:'standard',resolution:'1080p'})
     const task=first(obj.task_id,obj.taskId,obj.data?.task_id,obj.data?.taskId)
     check(task,'增强未返回任务编号，请核对服务商记录')
     return task
   },
   async pollEnhance(task){
     const data=await api('tasks/'+encodeURIComponent(task))
     const status=first(data.status,data.data?.status,data.result?.status)?.toLowerCase()
     if(['failed','error','expired','cancelled','canceled'].includes(status)){
       return {failed:true,message:first(data.error?.message,data.message,data.result?.message)||'服务商返回增强失败'}
     }
     if(['completed','succeeded','success','done'].includes(status)){
       const url=outputUrl(data)
       check(url,'增强结果缺少下载地址')
       return {url}
     }
     check(status,'增强查询未返回状态')
     return {}
   }
 }
}
const input=file=>['-protocol_whitelist','file,pipe','-threads','1','-i',file]
export async function tracks(file){
 const r=await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','stream=codec_type,codec_name,width,height,duration,start_time:format=duration','-of','json',file],{timeout:30000})
 const {streams,format}=JSON.parse(r.stdout)
 const video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio')
 const duration=Number(video?.duration||format.duration)
 check(video?.width&&video.height&&duration>0,'视频画面或时长无效')
 return {video,audio,duration}
}
export async function checkSource(file,ratio,visualOnly=false){
 const {video,audio,duration}=await tracks(file)
 if(!visualOnly)check(audio,'生成的视频没有音轨，未提交增强')
 if(!visualOnly)check(Math.abs(duration-Number(audio.duration))<=.2&&Math.abs(Number(video.start_time||0)-Number(audio.start_time||0))<=.1,'生成视频的音画时间不符，未提交增强')
 check(Math.abs((video.width/video.height)/(ratio==='9:16'?9/16:16/9)-1)<.05,'生成视频的画幅不符，未提交增强')
}
// Keep generated dialogue even when MediaKit drops or re-encodes the soundtrack.
export async function finishEnhance(source,cloud,target,ratio,visualOnly=false){
 const original=await tracks(source)
 const {video,duration}=await tracks(cloud)
 const [w,h]=ratio==='9:16'?[1080,1920]:[1920,1080]
 if(!visualOnly)check(original.audio,'生成的视频没有音轨，请核对原任务')
 check(Math.abs(original.duration-duration)<=.2,'增强后画面时长有偏差')
 check(video.width>=w*.96&&video.height>=h*.96&&Math.abs((video.width/video.height)/(w/h)-1)<.035,'增强画面未达到 1080P 或方向不符')
 const copy=video.width===w&&video.height===h&&video.codec_name==='h264'
 const picture=copy?['-c:v','copy']:['-vf','scale='+w+':'+h+':force_original_aspect_ratio=increase,crop='+w+':'+h+',setsar=1','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-threads','1']
 const sound=visualOnly?['-an']:original.audio.codec_name==='aac'?['-c:a','copy']:['-c:a','aac','-b:a','192k']
 await exec('ffmpeg',['-nostdin','-v','error','-filter_threads','1',...input(cloud),...input(source),'-map','0:v:0',...(visualOnly?[]:['-map','1:a:0']),...picture,...sound,'-movflags','+faststart',target],{timeout:600000,killSignal:'SIGKILL'})
 const out=await tracks(target)
 check(out.video.width===w&&out.video.height===h&&(visualOnly||out.audio&&Math.abs(out.duration-Number(out.audio.duration))<=.2&&Math.abs(Number(out.video.start_time||0)-Number(out.audio.start_time||0))<=.1),'增强成片音画校验未通过')
 return out.duration
}

// Concatenate approved subtitle-free segments into one clean full video for Video Library archiving.
// Normalizes each segment sequentially into MPEG-TS (stream-copying matching H.264 video so 2C2G servers
// never OOM from opening 6+ 1080P decoders at once), then muxes with zero re-encoding in <1s.
export async function concatDramaParts(parts,target,ratio='9:16'){
 check(Array.isArray(parts)&&parts.length>0,'缺少待拼接的分段')
 const firstInfo=await tracks(parts[0].file)
 const portrait=ratio==='9:16'
 const targetW=firstInfo.video.width>0?firstInfo.video.width:(portrait?720:1280)
 const targetH=firstInfo.video.height>0?firstInfo.video.height:(portrait?1280:720)
 const w=targetW%2?targetW-1:targetW,h=targetH%2?targetH-1:targetH
 const tsFiles=[],mergedRows=[]
 const listPath=target+'.concat.txt'
 let offset=0
 try{
   for(let i=0;i<parts.length;i++){
     const part=parts[i]
     const info=i===0?firstInfo:await tracks(part.file)
     const ts=target+'.part'+i+'.ts'
     tsFiles.push(ts)
     const sameVideo=info.video.width===w&&info.video.height===h&&info.video.codec_name==='h264'
     const vArgs=sameVideo
       ?['-c:v','copy','-bsf:v','h264_mp4toannexb']
       :['-vf',`scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=30,format=yuv420p`,'-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-threads','1']
     if(part.mute||!info.audio){
       await exec('ffmpeg',['-nostdin','-v','error','-y','-filter_threads','1',
         '-protocol_whitelist','file,pipe','-threads','1','-i',part.file,
         '-f','lavfi','-i',`anullsrc=r=48000:cl=stereo:d=${info.duration.toFixed(3)}`,
         '-map','0:v:0','-map','1:a:0',...vArgs,'-c:a','aac','-ar','48000','-ac','2','-b:a','192k','-shortest','-f','mpegts',ts],
         {timeout:180000,killSignal:'SIGKILL'})
     }else{
       await exec('ffmpeg',['-nostdin','-v','error','-y','-filter_threads','1',
         '-protocol_whitelist','file,pipe','-threads','1','-i',part.file,
         '-map','0:v:0','-map','0:a:0',...vArgs,'-c:a','aac','-ar','48000','-ac','2','-b:a','192k','-f','mpegts',ts],
         {timeout:180000,killSignal:'SIGKILL'})
     }
     for(const row of part.rows||[]){
       const start=Math.round((offset+(Number(row.start)||0))*1000)/1000
       const end=Math.round((offset+(Number(row.end)||0))*1000)/1000
       const shifted={...row,start,end}
       if(Array.isArray(row.words)){
         shifted.words=row.words.map(wd=>({...wd,start:Math.round((offset+(Number(wd.start)||0))*1000)/1000,end:Math.round((offset+(Number(wd.end)||0))*1000)/1000}))
       }
       mergedRows.push(shifted)
     }
     offset+=info.duration
   }
   await writeFile(listPath,tsFiles.map(f=>"file '"+f.replace(/'/g,"'\\''")+"'").join('\n')+'\n')
   await exec('ffmpeg',['-nostdin','-v','error','-y','-protocol_whitelist','file,pipe','-f','concat','-safe','0','-i',listPath,'-c','copy','-bsf:a','aac_adtstoasc','-movflags','+faststart',target],{timeout:180000,killSignal:'SIGKILL'})
   const out=await tracks(target)
   return {duration:out.duration,width:out.video.width,height:out.video.height,rows:mergedRows}
 }finally{
   await rm(listPath,{force:true}).catch(()=>{})
   for(const ts of tsFiles)await rm(ts,{force:true}).catch(()=>{})
 }
}

// Mix optional background music gently into an archived library copy without re-encoding video.
// Uses -stream_loop -1 instead of aloop=size=2e9 so memory stays tiny on 2C2G servers.
export async function mixDramaBgm(videoPath,bgmPath,targetPath,bgmVolume=0.16){
 const info=await tracks(videoPath)
 const fadeStart=Math.max(0,info.duration-1.5)
 const graph=`[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${info.duration.toFixed(3)},afade=t=out:st=${fadeStart.toFixed(3)}:d=1.5,volume=${bgmVolume}[bgm];`+
   `[0:a]aresample=48000,aformat=channel_layouts=stereo[v];`+
   `[v][bgm]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[out]`
 await exec('ffmpeg',['-nostdin','-v','error','-y','-filter_threads','1',
   '-protocol_whitelist','file,pipe','-i',videoPath,
   '-protocol_whitelist','file,pipe','-stream_loop','-1','-i',bgmPath,
   '-filter_complex',graph,'-map','0:v:0','-map','[out]',
   '-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',targetPath],{timeout:300000,killSignal:'SIGKILL'})
 return tracks(targetPath)
}
