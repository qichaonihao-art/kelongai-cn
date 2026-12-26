import {onRequestPost as extractPost} from '../copypilot-api/extract.js'
import {parseWechatChannelWithYuanbao} from '../wechat-channels.mjs'
import {readFile,rm} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {Transform} from 'node:stream'
import {lookup} from 'node:dns/promises'
import {isIP} from 'node:net'
import http from 'node:http'
import https from 'node:https'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {check} from './plan.mjs'
const exec=promisify(execFile)
const max=180e6
export function shareUrl(text){
 check(typeof text==='string'&&text.length<=6000,'请粘贴一条分享链接')
 const urls=[...new Set(text.match(/https?:\/\/[^\s<>"“”，。！、；【】]+/gi))]
 check(urls.length===1,urls.length?'每次只能解析一条视频链接':'未找到链接，请粘贴完整分享内容')
 const url=urls[0].replace(/[）)\]》'’!?；;,.]+$/g,'')
 let u
 try{u=new URL(url)}catch{throw Error('无法识别分享链接')}
 check(!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!isIP(u.hostname)&&!u.hostname.startsWith('['),'请使用平台分享链接')
 return url
}
async function resolveShare(url,root){
 const u=new URL(url)
 if(/(^|\.)weixin\.qq\.com$/i.test(u.hostname)&&u.pathname.startsWith('/sph/')){
   let config
   for(const path of [process.env.WECHAT_CHANNEL_CONFIG_FILE||join(root,'wechat-channel-config.local.json'),join(root,'wechat-channel-config.json')]){
     try{config=JSON.parse(await readFile(path,'utf8'));break}catch{}
   }
   return parseWechatChannelWithYuanbao(url,config?.cookie||process.env.WECHAT_SPH_COOKIE)
 }
 const request=new Request('https://platform.invalid/api/cp/extract',{method:'POST',body:JSON.stringify({url})})
 const response=await extractPost({request,env:process.env})
 const result=await response.json()
 check(response.ok&&result.ok,result.message||'链接解析失败，请检查作品是否公开')
 return result.data
}
export function candidates(data){
 const detail=data?.aweme_detail||data?.itemInfo?.itemStruct||data
 const video=detail?.video||data?.video
 const found=new Map()
 function add(raw,score){
   if(typeof raw!=='string')return
   const url=raw.replace(/\\u0026/g,'&').replace(/&amp;/g,'&').trim()
   if(!/^https?:\/\//i.test(url)||/\.(?:m3u8|mpd|jpg|png|webp)(?:[?#]|$)/i.test(url))return
   if(/playwm|watermark=1|[?&]wm=1/i.test(url))score-=90
   found.set(url,Math.max(score,found.get(url)??-Infinity))
 }
 for(const [key,score] of [['play_addr_h264',100],['play_addr',90],['download_addr',80],['play_api',70]]){
   const list=video?.[key]?.url_list
   if(Array.isArray(list))for(const url of list)add(url,score)
 }
 add(data?.originVideoUrl,85);add(data?.videoUrl,75);add(detail?.video_url,70)
 if(Array.isArray(data?.videoUrls))for(const url of data.videoUrls)add(url,65)
 const queue=[data]
 for(let i=0;i<queue.length&&i<5000;i++){
   const obj=queue[i]
   if(!obj||typeof obj!=='object')continue
   for(const [key,val] of Object.entries(obj)){
     if(val&&typeof val==='object')queue.push(val)
     if(typeof val==='string'&&(/^(video_?url|play_?url|download_?url)$/i.test(key)||/\.m(?:p4|ov)(?:[?#]|$)|video\/tos|douyinvod|mime=video|googlevideo\.com\/videoplayback|kwaicdn|yximgs|tiktokcdn|hdslb/i.test(val)))add(val,10)
   }
 }
 if(Array.isArray(data?.videos?.items))for(const item of data.videos.items)add(item?.url,item?.hasAudio===false?-50:95)
 return [...found].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([url])=>url)
}

function referer(host){
 for(const [pattern,domain] of [[/douyin|zjcdn|byte|pstatp|snssdk/,'douyin.com'],[/tiktok/,'tiktok.com'],[/kuaishou|yximgs|ksapis|kwaicdn/,'kuaishou.com'],[/bilibili|hdslb/,'bilibili.com'],[/xiaohongshu|xhscdn/,'xiaohongshu.com'],[/instagram|fbcdn/,'instagram.com'],[/youtube|googlevideo/,'youtube.com']]){
   if(pattern.test(host))return 'https://www.'+domain+'/'
 }
}
function publicAddress(ip){
 const [a,b]=ip.split('.').map(Number)
 return isIP(ip)===4&&a>0&&a<224&&![10,127].includes(a)&&!(a===100&&b>=64&&b<=127)&&
   !(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&[0,168].includes(b))&&!(a===198&&[18,19].includes(b))
}
// Resolve and pin each hop independently. No platform credentials are forwarded.
async function media(url,signal){
 for(let i=0;i<5;i++){
   const u=new URL(url)
   check(['http:','https:'].includes(u.protocol)&&!u.port&&!u.username&&!u.password&&!u.hostname.startsWith('['),'视频地址不可用')
   const {address}=await lookup(u.hostname,{family:4})
   check(publicAddress(address),'视频地址不可用')
   const stream=await new Promise((resolve,reject)=>{
     const client=u.protocol==='https:'?https:http
     client.get(u,{signal,agent:false,family:4,lookup:(_h,_o,cb)=>cb(null,address,4),headers:{
       'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
       referer:referer(u.hostname)||u.origin+'/',accept:'video/*,application/octet-stream;q=0.9,*/*;q=0.5'
     }},resolve).once('error',reject)
   })
   if(stream.statusCode===200)return stream
   stream.destroy()
   check([301,302,303,307,308].includes(stream.statusCode)&&stream.headers.location,'视频地址已失效')
   url=new URL(stream.headers.location,u).href
 }
 throw Error('视频地址跳转过多')
}
async function inspect(file){
 const {stdout}=await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','mov','-show_entries','stream=codec_type:format=duration','-of','json',file],{timeout:20000})
 const {streams,format}=JSON.parse(stdout)
 const duration=Number(format?.duration)
 check(streams?.some(s=>s.codec_type==='video')&&duration>0,'没有有效视频画面')
 check(duration<=180,'参考视频超过 3 分钟，请截短后上传')
 check(streams.some(s=>s.codec_type==='audio'),'视频缺少音轨，请换用有声音的原片')
 return duration
}
export async function importShare({text,root,file,progress,signal,resolve=resolveShare,open=media}){
 const url=shareUrl(text)
 progress('正在解析分享链接…')
 const data=await resolve(url,root)
 const urls=candidates(data)
 check(urls.length,'未解析到视频，请确认链接指向公开视频')
 const title=String(data.title||data.desc||data.aweme_detail?.desc||data.itemInfo?.itemStruct?.desc||data.note?.title||'参考视频').slice(0,80)
 let failure='视频载入失败，请重新复制链接或使用本地上传'
 const deadline=Date.now()+180000
 for(const [i,candidate] of urls.entries()){
   signal.throwIfAborted()
   if(Date.now()>=deadline)break
   progress(i?'正在尝试备用地址（'+(i+1)+'/'+urls.length+'）…':'解析成功，正在载入原片…')
   let stream
   try{
     const timeout=AbortSignal.timeout(Math.max(1,Math.min(75000,deadline-Date.now())))
     stream=await open(candidate,AbortSignal.any([signal,timeout]))
     const total=Number(stream.headers['content-length'])||0
     check(total<=max,'参考视频超过 180 MB，请压缩后上传')
     let size=0,at=0
     const hash=createHash('sha256')
     const guard=new Transform({transform(chunk,enc,cb){
       size+=chunk.length
       if(size>max)return cb(Error('参考视频超过 180 MB，请压缩后上传'))
       hash.update(chunk)
       if(Date.now()-at>300){
         at=Date.now()
         progress('正在载入 '+(size/1e6).toFixed(1)+' MB'+(total?' / '+(total/1e6).toFixed(1)+' MB':''))
       }
       cb(null,chunk)
     }})
     await pipeline(stream,guard,createWriteStream(file,{flags:'wx',mode:0o600}),{signal})
     check(size&&(!total||size===total),'下载不完整')
     progress('正在检查画面、时长和音轨…')
     const duration=await inspect(file)
     return {title,size,duration,hash:hash.digest('hex')}
   }catch(e){
     stream?.destroy()
     await rm(file,{force:true})
     if(/^参考视频超过 3/.test(e.message))throw e
     if(/^(参考视频超过|视频缺少|没有有效)/.test(e.message))failure=e.message
   }
 }
 throw Error(failure)
}
