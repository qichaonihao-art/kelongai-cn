import {resolveOssMediaConfig, uploadFileToOss, deleteOssObject, buildOssSignedInlineUrl} from '../oss-psd-transfer.mjs'

// Only immutable delivery outputs. Keep the platform copy for fallback.
export function dramaTransfer({db,path,save,disabled,env=process.env}){
 const cfg=disabled?null:resolveOssMediaConfig(env)
 const enabled=cfg&&env.DRAMA_OSS!=='0'&&cfg.publicOrigin.startsWith('https://')
 const valid=id=>/^[a-f0-9]{32}\.mp4$/.test(id)
 const key=id=>'drama-delivery-v1/'+id
 const records=db.transfers||={}
 const busy=new Map()
 let tail=Promise.resolve(),retryAfter=0
 const ready=id=>records[id]?.bucket===cfg.bucket&&records[id].size>0&&records[id].until>Date.now()+1000*1000
 function warm(id){
   if(!enabled||!valid(id)||ready(id)||Date.now()<retryAfter)return
   if(busy.has(id))return busy.get(id)
   const task=tail.then(async()=>{
     if(Date.now()<retryAfter)return
     // Persist a cleanup record before PUT, even if we crash or lose the response.
     records[id]={bucket:cfg.bucket,until:Date.now()+18*3600000,size:0}
     save()
     const result=await uploadFileToOss(cfg,{filePath:path(id),objectKey:key(id),contentType:'video/mp4',timeoutMs:30000})
     records[id].size=result.size
     save()
   }).catch(()=>{retryAfter=Date.now()+60000;console.warn('剧情视频片段 OSS 暂不可用，保留平台下载')}).finally(()=>busy.delete(id))
   busy.set(id,task)
   tail=task
   return task
 }
 async function link(id){
   if(!enabled||!valid(id))return {}
   const pending=warm(id)
   if(pending)await Promise.race([pending,new Promise(resolve=>setTimeout(resolve,1200).unref())])
   if(!ready(id))return {}
   return {url:buildOssSignedInlineUrl(cfg,key(id),{ttlSeconds:900,quantizeSeconds:60}),size:records[id].size}
 }
 async function cleanup(){
   if(!cfg)return
   for(const [id,item] of Object.entries(records)){
     if(!valid(id)||item.bucket!==cfg.bucket||item.until>Date.now()||busy.has(id))continue
     const task=deleteOssObject(cfg,key(id),{timeoutMs:10000}).then(()=>{delete records[id];save()})
       .catch(()=>console.warn('剧情 OSS 临时片段清理失败，稍后重试')).finally(()=>busy.delete(id))
     busy.set(id,task)
     await task
   }
 }
 return {warm,link,cleanup}
}
