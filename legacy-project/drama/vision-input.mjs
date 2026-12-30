import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const exec=createMediaProcessExecutor(promisify(execFile))

// Bounded, in-memory copies for vision only. Do not replace assets used for generation.
export async function visionImage(path,label,preview=false){
 for(const [size,q] of preview==='portrait'?[[896,4],[640,5]]:preview==='single'?[[640,4],[512,5]]:preview?[[768,4],[512,5]]:[[1536,3],[1024,5]]){
   try{
     const {stdout}=await exec('ffmpeg',['-nostdin','-v','error','-threads','1','-protocol_whitelist','file,pipe',
       '-i',path,'-frames:v','1','-an','-filter_threads','1','-vf',
       "scale='min(iw,"+size+")':'min(ih,"+size+")':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
       '-threads','1','-pix_fmt','yuvj420p','-c:v','mjpeg','-q:v',String(q),'-f','image2pipe','pipe:1'],
       {encoding:'buffer',timeout:20000,maxBuffer:1_500_000})
     if(stdout.length>100&&stdout.readUInt16BE(0)===0xffd8&&stdout.readUInt16BE(stdout.length-2)===0xffd9)
       return {type:'image_url',image_url:{url:'data:image/jpeg;base64,'+stdout.toString('base64')}}
   }catch(e){if(e.code!=='ERR_CHILD_PROCESS_STDIO_MAXBUFFER')break}
 }
 throw Error('商品'+label+'图无法转换，请检查图片是否完整及服务器 FFmpeg 支持')
}
export async function productContent(refs,file){
 const parts=[]
 for(const [label,id] of refs){
   parts.push({type:'text',text:'同一件商品的'+label+'图'},await visionImage(file(id),label))
 }
 parts.push({type:'text',text:'按角度分别记录，未提供的角度不推断。仅描述图中商品真实可见的结构、外观、文字，注明实物上可辨的印字、印章和主体图案的位置及轮廓，区分屏幕叠字。禁止猜测材质尺寸或功能'})
 return parts
}

// Never send the raw response, signed links, or request payload back to the UI.
export function providerIssue(stage,r,data){
 const err=data?.error||data||{}
 const safe=v=>typeof v==='string'&&/^[a-zA-Z0-9_.:-]{1,75}$/.test(v)&&!/^sk-/i.test(v)?v:''
 const field=String(err.param||'')+' '+String(err.message||'')
 const reason=[
   [/download|fetch image|fetch url|下载/i,'素材下载'],
   [/too large|exceeds.*size|payload size|文件大小/i,'请求或素材大小'],
   [/aspect ratio|dimensions|width|height|resolution|分辨率/i,'画面尺寸或比例'],
   [/image|jpeg|webp|png|图片/i,'图片输入'],
   [/video_url|fps|视频/i,'视频输入'],
   [/context length|tokens|上下文/i,'上下文长度'],
   [/thinking|reasoning_effort/i,'推理参数'],
   [/response_format/i,'输出格式'],
   [/model|模型/i,'模型参数']
 ].find(([pattern])=>pattern.test(field))?.[1]
 const id=safe(r.headers?.get?.('x-request-id')||r.headers?.get?.('x-tt-logid')||data?.request_id||err.request_id)
 return [stage||'供应商返回异常','HTTP '+r.status,safe(err.code||data?.code),reason?'请核对'+reason:'',id?'请求号 '+id:''].filter(Boolean).join(' · ')
}
