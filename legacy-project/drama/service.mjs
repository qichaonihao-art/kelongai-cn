import {localSlots,recognizeProduct,together} from './performance.mjs'
import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {lessons,retryChoice,remedies,safeEffects,severeVisualIssue} from './director.mjs'
import {checkTransfer,verifyTransfer,copyKey,needsProductCheck,manualProductKey} from './product-check.mjs'
import {approvedCopy,alignPictures} from './copy-review.mjs'
import {protectDraft,portraitChoices} from './transfer-guide.mjs'
import {projectMeter,billFor} from './billing.mjs'
import {nanoEstimate} from '../nano-banana-image.mjs'
import {withPhotos} from './review-assets.mjs'
import {conflict} from './plan.mjs'
import {secondLook,mergeRoles,enforceSolo,speaking} from './speaker-review.mjs'
import {mixFor} from './music.mjs'
import {dramaTransfer} from './transfer.mjs'
import {checkTurns} from './dialogue-check.mjs'
import {expandLines} from './line-order.mjs'
import {catalog,sceneCandidates,frames,cleanPrompt,still} from './scenes.mjs'
import {identity,fitSpeech,lipFixes} from './continuity.mjs'
import {voiceRoute,fitWindows,safeCuts} from './voice-route.mjs'
import {deviation,planSpeechPatch} from './voice-check.mjs'
import {preflightPlan} from './preflight.mjs'
import {healClipSpeech,pickSmartSpeechRetry,recordHeal} from './self-heal.mjs'
import {reviewEdits,signature,suggestEdits} from './consistency.mjs'
import {track,stepFor} from './timeline.mjs'
import {arrange} from './strategy.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const runPoster=createMediaProcessExecutor(promisify(execFile))
const cleanName=v=>String(v||'').replace(/[\/\\\x00-\x1f]/g,' ').trim().slice(0,160)
import {monitor} from './monitor.mjs'
import {laTask,isYoukou} from './youkou.mjs'
import {enhancer,finishEnhance,checkSource,tracks,concatDramaParts,mixDramaBgm} from './enhance.mjs'
import {importShare} from './link.mjs'
import {matchVoices,revisedVoices} from './voices.mjs'
import {compareCast,subtitleRows} from './finish.mjs'
import {inspectSpeech,finalRows,deliveryPreview,deliveryReview,speechHold,speechRetry,chooseSubtitle} from './captions.mjs'
import {statfsSync,readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,createReadStream,statSync,rmSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {createWriteStream} from 'node:fs'
import {Transform} from 'node:stream'
import {check,validate,prepare,shotOffscreen,productRefs} from './plan.mjs'
import {providers,probe} from './providers.mjs'
const uid=()=>randomBytes(16).toString('hex')
const sha=s=>createHash('sha256').update(s).digest('hex')
const asset=/^[a-f0-9]{32}\.(mp4|jpg|png|webp|mp3|wav|m4a|mov)$/
const msg=e=>String(e.message).replace(/https?:\/\/\S+/g,'[地址]').slice(0,220)
function limited(limit){return new Transform({transform(b,_,cb){limit-=b.length;cb(limit<0?Error('素材过大'):null,b)}})}
export function createDrama(c){
 const root=join(c.root,'drama-v1')
 mkdirSync(root,{recursive:true,mode:0o700})
 const flow=monitor(root)
 const state=join(root,'projects.json')
 const db=existsSync(state)?JSON.parse(readFileSync(state,'utf8')):{projects:[],files:{},cache:{}}
 function save(){
   for(const p of db.projects)if(p.timing)track(p,stages.get(p.id))
   writeFileSync(state+'.tmp',JSON.stringify(db),{mode:0o600,flush:true})
   renameSync(state+'.tmp',state)
 }
 function reserve(){
   if(c.mock)return
   const disk=statfsSync(root)
   check(disk.bavail*disk.bsize>5*1024**3,'磁盘剩余不足5GB，已暂停新素材写入')
 }
 const taking=new Set()
 // Native video elements cannot send X-Drama-Device. Issue a temporary
 // session-bound capability for one file, never put the device key in a URL.
 const streams=new Map()
 const streamTypes={wav:'audio/wav',mp3:'audio/mpeg',m4a:'audio/mp4',mp4:'video/mp4',mov:'video/quicktime'}
 function streamMedia(req,res,id){
   const file=path(id),size=statSync(file).size,range=req.headers.range
   let start=0,end=size-1
   const headers={'Content-Type':streamTypes[id.split('.')[1]],'Accept-Ranges':'bytes','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'}
   if(range!==undefined){
     const m=/^bytes=(\d*)-(\d*)$/i.exec(range)
     if(m?.[1]){
       start=Number(m[1])
       if(m[2])end=Math.min(end,Number(m[2]))
     }else start=Math.max(0,size-Number(m?.[2]||0))
     if(start>end){
       res.writeHead(416,{...headers,'Content-Range':'bytes */'+size})
       return res.end()
     }
     headers['Content-Range']='bytes '+start+'-'+end+'/'+size
   }
   res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1})
   if(req.method==='HEAD'||!size)return res.end()
   const input=createReadStream(file,{start,end})
   res.once('close',()=>input.destroy())
   input.on('error',()=>res.destroy()).pipe(res)
 }
 const pins=new Map()
 const path=id=>{check(asset.test(id),'无效文件');return join(root,id)}
 // Only completed output versions qualify, never raw uploads or pre-enhancement sources.
 const canTransfer=(p,v)=>v.enhanced===true||p.postEnhance===true||(p.provider==='h3'&&['768p','1080p'].includes(p.res))
 const transfer=dramaTransfer({db,path,save,disabled:c.mock})
 function publish(id){
   check(c.base?.startsWith('https://'),'缺少 PUBLIC_BASE_URL')
   const pin=uid();pins.set(pin,{id,expires:Date.now()+3600000})
   return c.base+'/api/drama/out/'+pin
 }
 const meter=projectMeter(c.usage,save)
 const ops=c.mock||providers({...c,usage:meter.usage},root,path,publish)
 const hd=c.mock||enhancer(c)
 const stoppedHD=x=>['增强失败','增强暂停','增强结果未知'].includes(x.status)
 const runningHD=x=>['待增强','提交增强中','增强中'].includes(x.status)
 let analysis=Promise.resolve()
 async function image(p,key,prompt,task=(p.art[key]||={state:'new'})){
   if(task.id)return task.id
   if(task.state==='new'){
     reserve();task.state='submitting';save()
     task.remote=await ops.draw(prompt,key==='scene'||key==='room'?p.ratio:'1:1',task.refs)
     check(task.remote,'请到供应商核实图片提交结果');save()
   }
   check(task.remote,'图片提交状态不明，禁止重复提交，请核对供应商后台')
   for(let i=0;i<90;i++){
     if(!c.mock)await new Promise(r=>setTimeout(r,8000))
     const url=await ops.picture(task.remote,task)
     if(!url)continue
     meter.usage({meta:{nanoCostCny:task.costCny??nanoEstimate('1K')},eventKey:'drama:image:'+task.remote,category:'image',subType:'drama_'+key,provider:'apimart',model:'gemini-nano-banana-3',status:'succeeded',quantity:1,unit:'count'})
     const id=uid()+'.png'
     if(c.mock)await ops.download(url,path(id))
     else{
       check(new URL(url).protocol==='https:','图片地址异常')
       const r=await fetch(url,{signal:AbortSignal.timeout(90000)})
       check(r.ok,'图片下载失败')
       await pipeline(r.body,limited(20e6),createWriteStream(path(id)))
     }
     task.id=id;task.state='ready';db.files[id]={owner:p.owner};save()
     return id
   }
   throw Error('图片仍在生成，可稍后继续查询')
 }
 async function auditRoom(p,id){
   try{
     const result=await ops.checkRoomFrame(id,p.keepEffects)
     if(typeof result?.clean==='boolean')return result
   }catch{}
   throw Error('场景检查未完成，请重查或仅用描述')
 }
 async function cleanRoom(p,r){
   const task=r.cleanup
   if(!task.id&&task.state==='new')check(task.refs?.[0]===r.pendingImage,'请换图后再试')
   const decor=p.keepEffects?'保留不遮挡主体的无字喜庆装饰，去掉带字及遮挡主体的贴纸。':'清除所有贴纸和装饰特效。'
   const id=await image(p,'room',decor+'只局部修复参考照片，除遮挡区域和旧商品外保留原画面、家具、颜色、光线和构图。移除所有叠加字幕、花字、红印章、平台角标、水印、界面、马赛克、涂抹块以及原片中的旧商品，按周围真实桌面和背景纹理自然补全，不得以模糊、色块、虚化代替修复。打码的人脸请移除整个人并补全背景，禁止猜测五官。只输出一张照片。',task)
   const audit=await auditRoom(p,id)
   if(!audit.clean)throw Object.assign(Error('修复后仍有遮挡，请换图或仅用描述'),{dirtyFrame:true})
   Object.assign(r,{image:id,audited:id,manual:false,generated:true,skip:false,message:(Number.isFinite(r.frameAt)?'原片 '+r.frameAt+' 秒 · ':'')+'已局部修复并复检通过'})
   delete r.warning;delete r.error;delete r.pendingImage;delete r.masked
 }
 async function verifyRoom(p,r,repair=false,masked=false){
   const id=r.pendingImage||r.image
   if(masked)r.masked=true
   r.pendingImage=id;delete r.image;delete r.audited
   r.message='待检查，未用于生成'
   const audit=masked?{clean:false,reason:'手动打码'}:await auditRoom(p,id)
   if(audit.clean){
     Object.assign(r,{image:id,audited:id,message:'场景检查通过',skip:false})
     delete r.pendingImage;delete r.warning;delete r.error
     return
   }
   r.warning='已拦截：'+String(audit.reason||'画面有遮挡').slice(0,80)
   if(!repair)throw Error('请修复场景、换图或仅用描述')
   r.cleanup={state:'new',refs:[id]}
   await cleanRoom(p,r)
 }
 function reserveCleanup(p,r,id=r.pendingImage){
   // Count submissions, including a second candidate and unresolved remote jobs.
   p.frameRepairs??=p.rooms.filter(x=>x.cleanup).length
   if(p.frameRepairs>=5)return false
   p.frameRepairs++
   r.cleanup={state:'new',refs:[id]}
   return true
 }
 function reusableFrame(p,r){
   if(p.roomMode==='frame'&&!r.manual&&!r.pendingImage&&!r.cleanup&&r.times?.length&&db.files[p.source]?.hash){
     return db.projects.filter(x=>x!==p&&x.owner===p.owner&&x.phase==='已交付'&&x.roomMode==='frame'&&
         x.ratio===p.ratio&&!!x.keepEffects===!!p.keepEffects&&db.files[x.source]?.hash===db.files[p.source].hash)
         .flatMap(x=>x.rooms||[]).find(a=>a.name===r.name&&a.image&&a.audited===a.image&&!a.warning&&!a.skip&&!a.manual&&
           Number.isFinite(a.frameAt)&&r.times.some(t=>Math.abs(t-a.frameAt)<.5)&&db.files[a.image]?.owner===p.owner&&existsSync(path(a.image)))
   }
 }
 const candidates=new WeakMap()
 function discardFrames(pool){
   for(const {id} of pool)if(!db.files[id])rmSync(path(id),{force:true})
 }
 async function prepareFrames(p,r,times){
   const pool=[]
   let ranked,rankNote
   try{
     for(const time of times){
       const [id]=await (ops.frames||frames)(p.source,[time],path).catch(()=>[])
       if(id)pool.push({id,time})
     }
     if(pool.length&&ops.rankRoomFrames){
       try{ranked=await ops.rankRoomFrames(pool.map(x=>x.id),r,p.keepEffects)}
       catch{rankNote='批量比较不可用，改为逐帧检查'}
     }
     return {key:JSON.stringify(times),pool,ranked,rankNote}
   }catch(e){discardFrames(pool);throw e}
 }
 async function warmRoom(p){
   if(p.roomMode!=='frame')return
   const r=p.rooms.find(r=>!r.skip&&!r.manual&&!r.cleanup&&!r.pendingImage&&!r.image&&
     p.plan.groups.some(g=>g.room===r.id)&&!reusableFrame(p,r))
   if(!r)return
   const times=sceneCandidates(p,r)
   if(!times.length)return
   const start=Date.now()
   try{
     reserve()
     const prepared=await prepareFrames(p,{...r,times:r.times?.length?r.times:times},times)
     candidates.set(r,prepared)
     flow.record(p,'场景候选处理','完成',{ms:Date.now()-start,candidates:prepared.pool.length})
   }catch(e){flow.record(p,'场景候选处理','提醒',{},e)}
 }
 async function selectFrame(p,r){
   const times=sceneCandidates(p,r)
   if(!times.length)throw Error('缺少该场景的原片时间，请点「从原片取图」指定秒数')
   if(!r.times?.length){
     r.times=times;r.estimatedTimes=true
     if(p.phase==='分析中'&&!p.autoTransfer){p.auto=false;p.roomReview=true}
   }
   const pending=candidates.get(r)
   const prepared=pending&&pending.key===JSON.stringify(times)?pending:await prepareFrames(p,r,times)
   const {pool,ranked,rankNote}=prepared
   try{
     r.sampleCount=pool.length
     if(!pool.length)throw Error('原片取图失败，请换图或仅用描述')
     if(rankNote)r.rankNote=rankNote
     else delete r.rankNote
     const order=ranked??pool.slice(0,3).map((_,i)=>({index:i+1,clean:true}))
     if(!order.length)throw Error('未找到匹配地点的清晰全景')
     const blocked=[]
     let checked=0
     for(const row of order){
       const candidate=pool[row.index-1]
       if(!row.clean){
         blocked.push({...candidate,score:row.score,reason:'截图存在字幕或叠加元素'})
         continue
       }
       if(checked++>=3)continue
       const audit=await auditRoom(p,candidate.id).catch(()=>null)
       if(!audit)continue
       if(!audit.clean){blocked.push({...candidate,score:row.score,reason:audit.reason});continue}
       const {id,time}=candidate
       db.files[id]={owner:p.owner}
       Object.assign(r,{image:id,audited:id,frameAt:time,generated:false,manual:false,skip:false,message:'原片截图 · '+time+' 秒 · 已检查'})
       delete r.warning;delete r.error;delete r.pendingImage
       return
     }
     if(!blocked.length)throw Error('场景检查未完成，请重试选帧或换图')
     blocked.sort((a,b)=>(b.score??0)-(a.score??0))
     const second=blocked.find(x=>Math.abs(x.time-blocked[0].time)>.4)??blocked[1]
     for(const [i,frame] of [blocked[0],second].entries()){
       if(!frame)break
       const {id,time,reason}=frame
       const authorized=p.cleanFrames&&p.phase==='分析中'&&reserveCleanup(p,r,id)
       if(i&&!authorized)break
       r.pendingImage=id
       db.files[id]={owner:p.owner}
       Object.assign(r,{frameAt:time,warning:'已拦截：'+String(reason||'遮挡').slice(0,60),message:'原片截图未用于生成'})
       if(!authorized)throw Error('请修复场景、换图或仅用描述')
       r.repairCount=i+1
       stage(p,(i?'换帧局部修复 · ':'局部修复场景 · ')+r.name)
       try{await cleanRoom(p,r);return}
       catch(e){
         // A timeout or unknown receipt must never create a second paid job.
         if(!e.dirtyFrame||i||!second||!p.retryFrame)throw e
         r.firstCleanup=r.cleanup
       }
     }
     throw Error('修复后仍有遮挡，请换图或仅用描述')
   }finally{
     for(const {id} of pool)if(!db.files[id])rmSync(path(id),{force:true})
   }
 }
 async function makeRoom(p,r){
   if(p.roomMode==='frame'){
     if(r.cleanup)return cleanRoom(p,r)
     if(r.pendingImage)throw Error('请检查场景或换图')
     reserve()
     return selectFrame(p,r)
   }
   const task=r.job??={state:'new'}
   const auto=p.roomMode==='auto'
   if(auto&&!r.times.length)throw Error('没有可靠的原片时间，请上传场景图或改用分镜描述')
   if(auto&&task.state==='new'&&!task.refs){
     reserve()
     task.refs=await (ops.frames||frames)(p.source,r.times,path)
     save()
   }
   let id
   try{id=await image(p,'room',cleanPrompt(r,auto),task)}
   finally{
     // A resumed task polls its existing remote ID. Never resubmit frames on recovery.
     for(const ref of task.refs||[])rmSync(path(ref),{force:true})
     delete task.refs
   }
   delete r.frameAt;r.image=id;r.manual=false;r.generated=true;r.message='已生成';r.skip=false
   delete r.error;delete r.warning;delete r.pendingImage;delete r.masked;delete r.cleanup
   await verifyRoom(p,r)
   save()
 }
 function useDescription(r){
   if(r.image)r.pendingImage??=r.image
   delete r.image;delete r.audited;delete r.frameAt
   r.skip=true;r.message='未获得合格场景图，已自动使用分镜场景描述'
 }
 async function buildRooms(p){
   const used=p.rooms.filter(r=>p.plan.groups.some(g=>g.room===r.id))
   let done=0
   const jobs=[]
   for(const r of used){
     if(r.skip)continue
     if(r.image){
       if(r.audited!==r.image)try{await verifyRoom(p,r,false,r.masked)}catch(e){r.error=msg(e)}
       continue
     }
     if(p.roomMode==='manual'){r.skip=true;r.message='按分镜描述，可上传替换';continue}
     const reusable=reusableFrame(p,r)
     if(reusable){
         Object.assign(r,{image:reusable.image,audited:reusable.image,frameAt:reusable.frameAt,generated:!!reusable.generated,reused:true,message:'已复用同一原片的已检查场景'})
         continue
     }
     if(p.roomMode==='auto'&&!r.job){
       const match=db.projects.find(x=>x!==p&&x.owner===p.owner&&x.source===p.source&&x.ratio===p.ratio&&x.roomMode==='auto'&&
         x.rooms?.some(prev=>sameRoom(prev,r)))
       function sameRoom(prev){
         return prev.generated&&prev.image&&existsSync(path(prev.image))&&prev.name===r.name&&
           prev.times.some(t=>r.times.some(u=>Math.abs(t-u)<1))
       }
       if(match){
         r.image=match.rooms.find(prev=>sameRoom(prev)).image
         try{await verifyRoom(p,r);r.message='已复用同一原片场景'}catch(e){r.error=msg(e)}
         continue
       }
     }
     if(p.roomMode!=='frame'&&jobs.length>=8){r.error='超过自动生成上限，请单独确认或上传';continue}
     jobs.push(r)
   }
   const total=jobs.length
   async function worker(){
     while(jobs.length){
       const r=jobs.shift()
       stage(p,'准备场景图 '+done+' / '+total+' · '+r.name)
       try{await makeRoom(p,r)}catch(e){r.error=msg(e)}
       done++;save()
     }
   }
   await Promise.all([worker(),worker()])
   if(p.autoTransfer&&p.roomMode==='frame'){
     for(const r of used)if(!r.manual&&!r.skip&&(!r.image||r.audited!==r.image||r.warning))useDescription(r)
     if(used.every(r=>r.skip||r.audited&&r.image===r.audited)){
       delete p.roomReview
     }
   }
   if(used.some(r=>!r.image&&!r.skip)||p.roomReview){
     p.auto=false
     p.plan.warnings.push('请核对场景库和各段对应地点，缺图可上传或选择仅按描述')
   }
 }
 // Only expire abandoned link previews and delivered intermediate clips (>7d). Never remove uploaded media or reusable assets.
 function referencedFile(id,skip){
   return db.projects.some(p=>p!==skip&&(p.source===id||p.productImage===id||p.scene===id||p.track===id||p.music===id||
     Object.values(p.views||{}).includes(id)||p.actors?.some(a=>a.image===id||a.voice===id)||
     p.rooms?.some(r=>r.image===id||r.pendingImage===id||r.cleanup?.id===id)||p.speakerUndo?.bindings?.some(b=>b.voice===id)||p.bindings?.some(b=>b.voice===id)||p.samples?.some(s=>s.voice===id)||
     p.clips?.some(x=>x.enhance?.source===id||x.versions?.some(v=>v.id===id))))
 }
 function cleanupDelivered(now=Date.now()){
   let changed=false
   for(const p of db.projects){
     const doneAt=p.timing?.finishedAt||p.delivery?.finishedAt||p.cancelledAt||0
     if(pending.has(p.id)||!['已交付','已取消'].includes(p.phase)||p.cleaned||!doneAt||now-doneAt<7*86400000)continue
     for(const x of p.clips||[]){
       if(x.enhance?.source&&!referencedFile(x.enhance.source,p)){rmSync(path(x.enhance.source),{force:true});delete db.files[x.enhance.source]}
       for(const v of x.versions||[]){
         if(v.pendingDub&&!referencedFile(v.pendingDub,p)){rmSync(path(v.pendingDub),{force:true});delete db.files[v.pendingDub];delete v.pendingDub}
         if(v.id&&!referencedFile(v.id,p)){rmSync(path(v.id),{force:true});delete db.files[v.id]}
       }
     }
     p.cleaned=now;changed=true
   }
   const cacheEntries=Object.entries(db.cache||{})
   if(cacheEntries.length>30||cacheEntries.some(([,v])=>v?.cachedAt&&now-v.cachedAt>=14*86400000)){
     const kept=cacheEntries.filter(([,v])=>!v?.cachedAt||now-v.cachedAt<14*86400000)
       .sort((a,b)=>(b[1]?.cachedAt||0)-(a[1]?.cachedAt||0)).slice(0,30)
     const keepKeys=new Set(kept.map(([k])=>k))
     for(const [k] of cacheEntries)if(!keepKeys.has(k)){delete db.cache[k];changed=true}
   }
   if(changed)save()
 }
 function expirePreviews(){
   let changed=false
   for(const [id,meta] of Object.entries(db.files)){
     if(!meta.importedAt||Date.now()-meta.importedAt<86400000||db.projects.some(p=>p.source===id))continue
     rmSync(path(id),{force:true});delete db.files[id];changed=true
   }
   if(changed)save()
 }
 if(!c.mock)setInterval(()=>{try{expirePreviews();cleanupDelivered();void transfer.cleanup()}catch(e){console.warn('剧情预览清理失败',msg(e))}},3600000).unref()
 const leases=new Map()
 const stages=new Map()
 function stage(p,label){
   stages.set(p.id,label)
   save()
 }
 const imports=new Set()
 const pending=new Set()
 const reviewing=new Set()
 const reviews=new Map()
 function activeReview(p,key){
   const r=reviews.get(key)
   check(r&&r.id===p.id&&r.rev===p.rev&&r.until>Date.now(),'审稿结果已过期，请重新核对当前稿件')
   return r
 }
 async function audit(p,plan,scope,requestHash,approval){
   const rev=p.rev
   reviewing.add(p.id)
   try{
     enforceSolo(scope,plan)
     if(scope.checkProductBeforeSubmit)await verifyTransfer(p,plan,ops)
     if(approval){
       const r=activeReview(p,approval.key)
       check(r.requestHash===requestHash&&r.hash===signature(plan.groups)&&Array.isArray(approval.ignore)&&r.issues.every((_,i)=>approval.ignore.includes(i)),'稿件或审核项已变化，请重新核对')
       reviews.delete(approval.key)
       return r.hash
     }
     let hash
     try{hash=await reviewEdits(scope,plan,ops)}
     catch(e){
       if(e.issues&&rev===p.rev){
         for(const [key,r] of reviews)if(r.until<=Date.now())reviews.delete(key)
         if(reviews.size>=128)reviews.delete(reviews.keys().next().value)
         e.reviewKey=uid()
         reviews.set(e.reviewKey,{id:p.id,rev,until:Date.now()+1800000,requestHash,hash:signature(plan.groups),issues:e.issues,plan})
       }
       throw e
     }
     check(p.rev===rev&&!pending.has(p.id)&&p.delivery?.state!=='合成中','审核期间项目发生变化，请刷新后重试')
     return hash
   }finally{reviewing.delete(p.id)}
 }
 function queue(p,work,{heavy=false}={}){
   check(!pending.has(p.id),'任务处理中')
   p.error='';pending.add(p.id);save()
   const runWork=()=>meter.run(p,work).then(()=>{
     if(p.rooms&&p.plan?.warnings&&!p.roomReview&&p.plan.groups.every(g=>p.rooms.some(r=>r.id===g.room&&(r.skip||r.image&&r.audited===r.image))))
       p.plan.warnings=p.plan.warnings.filter(s=>!s.startsWith('请核对场景库'))
   }).catch(e=>{flow.record(p,stepFor(p,stages.get(p.id)),'异常',{},e);p.error=msg(e);if(p.phase==='分析中')p.phase='分析中断'}).finally(()=>{pending.delete(p.id);stages.delete(p.id);save()}).catch(e=>console.warn('剧情计划存储失败',msg(e)))
   if(heavy)analysis=analysis.then(runWork)
   else void runWork()
 }
 function installDraft(p,plan){
   if(p.clips&&p.clips.length!==plan.groups.length){
     check(p.clips.every(c=>c.status==='待生成'&&!c.versions.length),'已有生成素材，不能重新拆段')
     p.clips=plan.groups.map(()=>({versions:[],selected:-1,status:'待生成'}))
     delete p.reviewHash
   }
   p.plan=plan
 }
 async function repairProduct(p){
   stage(p,'核对口播商品和使用方式')
   const {plan,changes}=await checkTransfer(p,p.plan,ops,true)
   if(changes.length){
     p.productChanges=changes
     delete p.reviewHash
   }
   installDraft(p,plan)
   p.productCheck={key:copyKey(p,plan)}
   p.plan.warnings=p.plan.warnings.filter(x=>!/^商品转移未完成|^请核对标记的衔接句|^未可靠定位商品/.test(x))
 }
 async function fillPortraits(p,retry){
   const spokenNames=speaking(p.plan).filter(n=>n!=='旁白')
   const visualText=(p.plan?.groups||[]).flatMap(g=>[g.start,...g.shots.map(s=>s.action),g.end]).join(' ')
   const visualNames=(p.guide?.people||[]).filter(x=>x?.name&&x.name!=='旁白'&&Array.isArray(x.times)&&x.times.length&&!spokenNames.includes(x.name)&&(!spokenNames.length||visualText.includes(x.name))).map(x=>x.name)
   const names=[...spokenNames,...visualNames]
   const missing=names.filter(n=>!p.actors.some(a=>a.name===n&&a.image))
   if(p.portraitIssue)p.plan.warnings=p.plan.warnings.filter(x=>x!==p.portraitIssue)
   delete p.portraitIssue
   if(!missing.length)return
   const markFailure=()=>{
     const step=p.timing?.steps.at(-1)
     if(step&&!step.end&&step.label===stages.get(p.id))step.unsuccessful=true
   }
   stage(p,retry?'从原片补选主讲人出镜画面':'从原片选取人物造型')
   const problems=[]
   for(const name of missing){
     if(p.actors.length>=6){problems.push('演员已达六人上限');break}
     const choices=portraitChoices(p,name,retry)
     const hash=db.files[p.source]?.hash
     let image
     // Only a confirmed frame from the identical source and unambiguous role is reusable.
     if(choices.length&&hash){
       for(const old of db.projects){
         if(old===p||old.owner!==p.owner||old.phase!=='已交付'||!old.sourceCast||db.files[old.source]?.hash!==hash)continue
         const ref=old.actors?.find(a=>a.frameRef&&a.name===name&&a.image)
         if(ref&&db.files[ref.image]?.owner===p.owner&&existsSync(path(ref.image))){image=ref.image;break}
       }
     }
     const errors=[]
     for(let i=0;!image&&i<choices.length&&i<2;i++){
       const candidate=choices[i],started=Date.now()
       const compact=errors.length>0
       if(compact){
         markFailure()
         stage(p,'缩小候选图重试人物识别 · '+name)
       }
       try{
         const times=compact?candidate.times.slice(0,2):candidate.times
         image=await ops.portrait(p,{...candidate,compact,times,legacy:errors.some(x=>/HTTP (400|422)/.test(x))})
         flow.record(p,'选取人物',image?'完成':'提醒',{attempt:i+1,candidates:times.length,ms:Date.now()-started,compact:Number(compact)},image?undefined:'未找到人物图')
       }catch(e){
         flow.record(p,'选取人物','提醒',{attempt:i+1,ms:Date.now()-started,compact:Number(compact)},e)
         const reason=e.portraitStep?e.message:'人物选帧服务异常'
         errors.push(reason)
         if(/HTTP (401|403)|密钥未配置/.test(reason))break
         if(i===0&&choices.length===1&&e.portraitStep==='视觉识别')choices.push({...candidate,times:candidate.times.slice(-2)})
       }
     }
     if(image){
       db.files[image]??={owner:p.owner}
       p.actors.push({name,image,frameRef:true,length:0})
       continue
     }
     const why=!choices.length?'没有可靠的出镜时间或角色对应关系':errors.length?[...new Set(errors)].join('、'):'未选到清晰无遮挡的正脸'
     problems.push('「'+name+'」'+why)
   }
   if(problems.length){markFailure();p.portraitIssue=problems.join('；')}
   else p.plan.warnings=p.plan.warnings.filter(x=>!x.startsWith('没有固定演员')&&!x.startsWith('未找到足够清晰的原片人物照')&&!names.some(n=>x===n+'尚未绑定演员照片'||x.startsWith('「'+n+'」')))
 }
 function setPortraitFallback(p,names){
   if(names.length)flow.record(p,'选取人物','提醒',{changes:names.length},'描述生成')
   p.descriptionRoles=names
   const issue=p.portraitIssue
   delete p.portraitIssue
   p.plan.warnings=p.plan.warnings.filter(x=>x!==issue&&!x.startsWith('没有固定演员')&&!x.startsWith('未找到足够清晰的原片人物照')&&!names.some(n=>x===n+'尚未绑定演员照片'))
 }
 async function productAnalysis(p){
   if(p.draft||p.productView||!ops.productView)return
   const start=Date.now()
   if(!p.source)stage(p,'识别商品')
   const inputs=productRefs(p).map(([label,id])=>{
     const file=db.files[id]
     return [label,file?.owner===p.owner&&file.hash]
   })
   const key=ops.productVersion&&inputs.every(([,hash])=>hash)&&sha(JSON.stringify([p.owner,ops.productVersion,inputs]))
   try{
     const {value,hit}=await recognizeProduct(db,key,()=>ops.productView(p))
     p.productView=value
     if(hit&&!p.source)stage(p,'复用商品识别')
     flow.record(p,hit?'商品缓存命中':'商品视觉处理','完成',{ms:Date.now()-start})
   }catch(e){flow.record(p,'商品视觉处理','异常',{ms:Date.now()-start},e);throw e}
 }
 function launch(p){
   p.timing??={steps:[],partial:true}
   stages.set(p.id,'等待分析')
   p.phase='分析中'
   queue(p,async()=>{
     await together(async()=>{
       if(p.source){
         const k=sha(p.owner+(db.files[p.source].hash||p.source)+(p.roomMode?'rooms-v1':'')+(p.extract?'voice-v2':'v2'))
         stage(p,db.cache[k]?'复用原片分析':'解析原片、识别台词与镜头')
         if(!db.cache[k]){
           // Same device, source hash, extraction consent and analysis mode as the full cache.
           const key='audio:'+k
           const prior=db.cache[key]
           const intact=prior&&[prior.music,...(prior.samples||[]).map(x=>x.voice)].filter(Boolean)
             .every(id=>db.files[id]?.owner===p.owner&&existsSync(path(id)))
           const a=await ops.analyze(p.source,p.extract,(label,e)=>{
             if(e)flow.record(p,'原片视觉分析','提醒',{attempt:1},e)
             stage(p,label)
           },intact?prior:undefined,part=>{
             for(const s of part.samples||[])db.files[s.voice]={owner:p.owner,sample:true}
             if(part.music)db.files[part.music]={owner:p.owner}
             db.cache[key]=part;save()
           },ms=>flow.record(p,'分析预览编码','完成',{ms}))
           delete db.cache[key]
           for(const sample of a.samples||[])db.files[sample.voice]={owner:p.owner,sample:true}
           if(a.music)db.files[a.music]={owner:p.owner}
           db.cache[k]={...a,cachedAt:Date.now()};save()
         }
         if(p.bgm==='source'&&db.cache[k].music&&!db.cache[k].musicProfile&&ops.estimateMusic){
           const profile=await ops.estimateMusic(p.source,db.cache[k].music)
           if(profile)db.cache[k].musicProfile=profile
         }
         Object.assign(p,db.cache[k])
         const samples=lessons(db.projects,p)
         if(samples.lines.length||samples.actions.length)p.lessons=samples
         if(p.provider==='h3'&&p.samples)p.samples=p.samples.filter(s=>s.length>=2)
       }
       if(p.source&&p.keepEffects)stage(p,'辨认原片无字装饰')
       else if((p.smartTransfer||p.sourceCast)&&(!p.guide||p.guide.failed))stage(p,'定位商品切入点，保留原话')
       await together(async()=>{
         if(p.source&&p.keepEffects){
           const start=Date.now()
           const prior=db.projects.find(x=>x!==p&&x.owner===p.owner&&x.keepEffects&&Array.isArray(x.effects)&&db.files[x.source]?.hash&&db.files[x.source].hash===db.files[p.source].hash)
           try{
             p.effects=safeEffects({effects:prior?.effects??await ops.effects(p)},p.duration)
             flow.record(p,'装饰处理','完成',{ms:Date.now()-start})
             delete p.effectError
           }catch{delete p.effects;p.effectError='未能识别原片装饰，本次按干净画面制作'}
         }
       },async()=>{
         if((p.smartTransfer||p.sourceCast)&&(!p.guide||p.guide.failed)){
           const start=Date.now()
           try{p.guide=await ops.guide(p);flow.record(p,'切入点处理','完成',{ms:Date.now()-start})}
           catch{p.guide={zones:[],people:[],uncertain:[],failed:true}}
         }
       })
     },()=>productAnalysis(p))
     // Accept old saved drafts only if valid. A failed retry must not reuse a rejected draft.
     function acceptDraft(draft){
       try{
         draft=expandLines(p,protectDraft(p,draft))
         if(p.narratorOnly)for(const g of draft.groups)for(const s of g.shots){
           if(!s.lines?.length)continue
           delete s.offscreen
           s.speaker='旁白'
         }
         if(p.solo)for(const g of draft.groups)for(const s of g.shots){
           if(!s.lines?.length)continue
           if(s.speaker==='旁白')s.offscreen=true
           s.speaker=p.solo
         }
         if(p.roomMode&&!p.rooms){
           p.rooms=catalog(p,draft)
           if(p.scene)Object.assign(p.rooms[0],{image:p.scene,manual:true,message:'已指定主场景'})
         }
         if(p.adaptive&&!draft.layout)draft=arrange(p,draft)
         if(p.quality&&!p.adaptive){
           const copy=structuredClone(draft)
           identity(p,copy);fitSpeech(p,copy);draft=copy
         }
         const plan=validate(p,draft)
         if(p.quality)for(const [key,action] of Object.entries(lipFixes(plan))){
           const [i,j]=key.split('-')
           for(const item of [plan,draft]){
             const shot=item.groups[i].shots[j]
             shot.action=action
             delete shot.offscreen
           }
         }
         p.cast=String(draft.cast||'')
         p.plan=plan;p.draft=draft;delete p.planError
       }catch(e){
         delete p.draft;delete p.plan;delete p.rooms;delete p.roomReview;p.planError=msg(e)
         throw e
       }
     }
     if(p.draft){try{acceptDraft(p.draft)}catch{/* This retry replaces the invalid legacy draft. */}}
     if(!p.draft){
       let next
       if(!ops.productView||!p.productView)stage(p,p.productView?'复用商品识别':'识别商品')
       try{next=await ops.plan(p,()=>stage(p,'编排分镜'))}catch(e){
         if(e instanceof SyntaxError)p.planError='输出不是有效 JSON，请检查格式与结尾是否完整'
         throw e
       }
       if(p.adaptive&&next)delete next.layout
       acceptDraft(next)
     }
     const draft=p.draft
     const rooms=p.rooms||[]
     try{
       if(p.sourceCast){
         const before=p.actors.length
         await together(()=>fillPortraits(p,false),()=>warmRoom(p))
         if(p.actors.length!==before)p.plan=validate(p,draft)
         if(p.portraitIssue)p.plan.warnings.push(p.portraitIssue)
       }
       if(p.art){
         stage(p,'补齐演员与场景')
         if(!p.actors.length){
           const names=[...new Set(p.plan.groups.flatMap(g=>g.shots.filter(s=>s.text&&s.speaker!=='旁白').map(s=>s.speaker)))]
           check(names.length<=3,'自动演员最多三位')
           const people=[]
           for(const [i,name] of names.entries()){
             const imageId=await image(p,'person'+i,'只画一个虚构演员：'+name+'。正面半身真实生活照，完整发型与衣着，纯色背景，无字，无商品，无其他人。剧本设定：'+p.cast)
             people.push({name,image:imageId,length:0})
           }
           p.actors=people
         }
         if(!p.roomMode&&!p.scene)p.scene=await image(p,'scene','按以下设定生成主要场景单张实拍空镜，禁止人物、文字、商品、分屏。'+p.cast)
         p.plan=validate(p,draft)
       }
       if(needsProductCheck(p)){
         try{await repairProduct(p)}
         catch(e){
           flow.record(p,'商品复核','异常',{},e)
           p.productCheck={failed:true,reason:e.message?.includes('商品文案未通过核对')?msg(e):''};p.auto=false
           p.plan.warnings.push('商品转移未完成，已暂停生成。请重新转移商品文案或修改台词后核对。')
         }
       }
       if(p.smartTransfer&&p.guide&&!p.productCheck?.key){
         const g=p.guide
         if(g.failed||!g.zones.length)p.plan.warnings.push('未可靠定位商品切入点，已保留原话，请核对转场和商品介绍')
         else if(g.missing.length||g.uncertain.length)p.plan.warnings.push('请核对标记的衔接句和商品介绍')
         if(!p.learningInfo?.exact&&g.zones.some(z=>z.type==='product'))p.plan.warnings.push('未匹配到同款学习文案，请核对商品寓意')
       }
       if(p.smartTransfer&&p.productCheck?.key&&!p.learningInfo?.exact&&p.guide?.zones?.some(z=>z.type==='product'))p.plan.warnings.push('未匹配到同款学习文案，请核对商品寓意')
       if(p.roomMode)await buildRooms(p)
     }finally{
       for(const r of rooms){
         const pending=candidates.get(r)
         if(pending){candidates.delete(r);discardFrames(pending.pool)}
       }
     }
     if(p.extract){
       stage(p,'匹配角色音色')
       p.samples??=[]
       p.bindings=matchVoices(p)
       if(p.bindings.some(a=>a.mode==='pending'))p.plan.warnings.push('部分角色无法可靠匹配，请在角色音色中试听并选择')
       if(!p.bindings.length)p.plan.warnings.push('没有找到需要提取音色的对白，请核对说话人')
       try{for(const g of p.plan.groups)prepare(p,g,{draftOnly:true})}catch(e){
         if(!p.bindings.some(a=>a.mode==='pending'))p.plan.warnings.push(msg(e))
       }
     }
     if(p.speechFlow&&speaking(p.plan).includes('旁白')&&speaking(p.plan).length>1){
       stage(p,'复核主讲人与旁白')
       p.speakerReview=await secondLook(p,ops)
       p.plan.warnings.push(narratorWarning)
     }
     if(p.quality&&p.kind==='video'){
       const pf=preflightPlan(p,p.plan)
       p.preflight={pace:pf.pace,fixes:pf.fixes,tips:pf.tips}
       for(const fix of pf.fixes)recordHeal(p,{segment:fix.segment,tier:'L0',action:fix.kind==='duration'?'生成前自动延长时间':'生成前标记画外音',reason:fix.detail,outcome:'ok'})
       for(const w of pf.warnings)p.plan.warnings.push(w)
     }
     p.clips=p.plan.groups.map(()=>({versions:[],selected:-1,status:'待生成'}))
     p.phase='待审稿'
     if(p.auto&&p.autoDescription&&p.sourceCast&&p.portraitIssue){
       setPortraitFallback(p,speaking(p.plan).filter(n=>n!=='旁白'&&!p.actors.some(a=>a.name===n&&a.image)))
     }
     if(p.auto&&(p.plan.billable??p.plan.duration)>p.limit)p.plan.warnings.push('超过自动生成秒数上限，请审稿')
     const blockingWarnings=p.plan.warnings.filter(w=>!/^未匹配到同款学习文案/.test(w))
     if(p.auto&&!blockingWarnings.length){
       if(p.quality){
         stage(p,'审核全片连续性')
         try{
           if(needsProductCheck(p)){
             const fixed=await alignPictures(p,ops)
             check(copyKey(p,fixed.plan)===p.productCheck.key,'修订后文案已变化，请重新核对')
             p.plan=fixed.plan;p.reviewHash=fixed.hash
           }else p.reviewHash=await reviewEdits(p,p.plan,ops)
         }
         catch(e){p.plan.warnings.push(msg(e));p.auto=false;return}
       }
       enqueue(p,p.clips.map((_,i)=>i))
     }
   },{heavy:true})
 }
 const uncertain=p=>p.clips?.some(x=>['结果未知','查询暂停'].includes(x.status))
 const blocked=p=>uncertain(p)||p.clips?.some(stoppedHD)||p.clips?.some(x=>x.status==='待核对')
 function hold(p){
   p.auto=false
   p.phase='已暂停'
   for(const x of p.clips){
     if(x.status==='排队'){
       x.status=x.versions.length?'失败':'待生成'
       x.issue='未提交，需手动继续'
     }
   }
 }
 const narratorWarning='检测到主讲和旁白，请试听并确认是否同一人'
 // Older projects can retain the previous review error after successful queueing.
 function projectView(p){
   if(!p.clips?.some(x=>x.status!=='待生成')||p.phase==='待审稿')return p
   const stale=/^(旁白身份存疑|请在确认全片文案处选择由谁继续讲)/.test(p.error)
   const warnings=p.plan?.warnings
   const changed=warnings?.includes(narratorWarning)
   if(!stale&&!changed)return p
   return {...p,error:stale?'':p.error,plan:changed?{...p.plan,warnings:warnings.filter(w=>w!==narratorWarning)}:p.plan}
 }
 function enqueue(p,indices,correction,confirmNarrator=false){
   check(!uncertain(p)&&!p.clips.some(stoppedHD),'请先处理本项目中未确认的分段或增强任务')
   check(p.res!=='480p'||c.mock||c.keys?.mediakitApiKey,'缺少 MediaKit 增强配置，尚未生成')
   if(p.roomMode)for(const i of indices){
     const r=p.rooms.find(r=>r.id===p.plan.groups[i].room)
     check(r&&(r.image||r.skip),'第'+(i+1)+'段「'+(r?.name||'场景')+'」缺少场景图。'+(r?.pendingImage?'请在项目场景库修复或换图':!r?.times?.length?'请在项目场景库点「自动选帧」或「从原片取图」':'请在项目场景库重新检查或手动取图'))
   }
   enforceSolo(p,p.plan)
   if(p.speechFlow){
     const names=new Set(p.plan.groups.flatMap(g=>g.shots.filter(s=>s.text).map(s=>s.speaker)))
     for(const b of p.bindings||[])if(names.has(b.name))check(b.mode!=='pending','请先为'+b.name+'确认音色')
   }
   if(p.sourceCast)for(const name of speaking(p.plan))check(name==='旁白'||p.descriptionRoles?.includes(name)||p.actors.some(a=>a.name===name&&a.image),'请先从原片补选「'+name+'」人物照')
   if(needsProductCheck(p))check(p.productCheck?.key===copyKey(p,p.plan),'商品文案尚未核对，请重新转移商品文案')
   const refs=indices.map(i=>prepare(p,p.plan.groups[i]))
   if(p.uniformNarrator&&!p.solo)for(const [j,i] of indices.entries()){
     const shots=p.plan.groups[i].shots.filter(s=>s.text)
     if(shots.some(s=>s.speaker==='旁白')&&(p.dubMixed||shots.every(s=>s.speaker==='旁白')))
       check(refs[j].dubMode,'请为独立旁白绑定原片声音，尚未提交视频')
   }
   if(refs.some(r=>r.dubMode)){
     check(ops.repair&&(c.mock||c.keys?.aliyunApiKey||c.keys?.dashscopeApiKey),'旁白重配缺少阿里云配置，未提交视频')
     const ref=p.bindings.find(b=>b.name==='旁白')
     check(c.mock||existsSync(path(ref.voice)),'原片旁白音色已过期，请重新绑定')
   }
   if(correction)refs[0].prompt+='\n本次修正：'+correction
   indices.forEach((i,j)=>Object.assign(p.clips[i],{status:'排队',retries:0,retryAt:0,lookupAt:0,attempt:uid(),ref:refs[j],task:'',issue:''}))
   if(p.phase==='待审稿'){
     p.error=''
     if(confirmNarrator){
       p.speakerReview={kind:'separate'}
       p.plan.warnings=p.plan.warnings.filter(w=>w!==narratorWarning)
     }
   }
   flow.record(p,'分段排队','开始',{segments:indices.length,seconds:indices.reduce((n,i)=>n+p.plan.groups[i].seconds,0)})
   rememberOutput(p);p.phase='分段生成';p.delivery=null;p.autoCompose=true;save()
 }
 async function checkPicture(p,g,v){
   try{v.visualIssue=await ops.checkFrames(p,g,v);v.visualDone=true}
   catch(e){
     flow.record(p,'画面抽检','提醒',{segment:p.plan.groups.indexOf(g)+1},e)
     v.visualDone=false
     const reason=/^(抽帧失败|商品正面图无法转换|豆包画面抽检 · HTTP|画面检查返回异常|模型未返回有效内容)/.test(e?.message)?msg(e):e?.name==='TimeoutError'?'视觉模型超时':'视觉服务或返回格式异常'
     v.visualIssue='抽检未完成（'+reason+'），请重查或手动预览'
   }
 }
 async function dubNarrator(p,g,clip,v,route){
   const resume=v.pendingDub&&db.files[v.pendingDub]?.owner===p.owner&&existsSync(path(v.pendingDub))
   const id=resume?v.pendingDub:uid()+'.mp4',segment=p.clips.indexOf(clip)+1,start=Date.now()
   const note=(result,err)=>flow.record(p,'旁白重配',result,{segment,ms:Date.now()-start,changes:route.windows.length},err)
   try{
     reserve()
     const windows=fitWindows(route,v.seconds)
     if(!route.pure&&!v.rows?.length)v.rows=await ops.captions(v.id)
     if(!route.pure&&(!v.rows?.length||!safeCuts(v.rows,windows)))throw Error('人物对白与旁白边界重叠，请调整分镜')
     if(!resume){
       v.dubAttempt=true;save()
       await ops.repair(p,route.ref,v,id,{windows,pure:route.pure},save)
       db.files[id]={owner:p.owner}
       v.pendingDub=id;save()
     }
     let rows
     for(let i=0;i<2;i++){
       try{rows=await ops.captions(id)}catch{}
       if(rows?.some(r=>r.text?.trim()))break
       if(!i&&!c.mock)await new Promise(resolve=>setTimeout(resolve,1500))
     }
     if(!rows?.length)throw Error('重配语音识别未完成')
     const fixed={id,seconds:v.seconds,task:v.task,group:structuredClone(g),ref:v.ref,enhanced:v.enhanced,
       enhanceTask:v.enhanceTask,visualDone:v.visualDone,visualIssue:v.visualIssue,rows,
       repaired:true,dubbed:route.pure?'pure':'mixed',dubRequired:true,accepted:false}
     await inspectSpeech(p,g,fixed,ops)
     const review=deliveryReview(p,fixed)
     if(review.block)throw Error('重配台词未通过核对')
     if(!route.pure){
       for(const w of windows){
         const text=rows.filter(r=>r.start>=w.start-.12&&r.end<=w.end+.12)
         if(deliveryReview(p,{group:{shots:[{text:w.text}]},rows:text}).block)throw Error('重配旁白时间与人物对白不符')
       }
     }
     if(route.pure&&ops.tone){
       try{
         fixed.tone=await ops.tone(id)
         const base=await ops.tone(route.ref.voice)
         fixed.toneDelta=deviation(fixed.tone,base)
         if(base?.pitch>0&&fixed.tone?.pitch>0)fixed.pitchShift=Math.round(120*Math.log2(fixed.tone.pitch/base.pitch))/10
       }catch{fixed.toneDelta='unknown'}
     }
     await checkTurns(p,g,fixed,ops)
     fixed.warning=[fixed.visualIssue&&'画面抽检 · '+fixed.visualIssue,fixed.toneDelta==='strong'&&'音色与参考差异较大，请试听'].filter(Boolean).join(' · ')
     db.files[id]={owner:p.owner}
     clip.selected=clip.versions.push(fixed)-1
     delete v.dubIssue;delete v.pendingDub
     note('完成')
     if(p.provider==='h3'&&canTransfer(p,fixed))transfer.warm(id)
     return true
   }catch(e){
     if(v.pendingDub!==id||e.message!=='重配语音识别未完成'){
       rmSync(path(id),{force:true});delete db.files[id];delete v.pendingDub
     }
     const reason=['旁白过长，无法自然读完','旁白时间不足','人物对白与旁白边界重叠，请调整分镜','重配语音识别未完成','重配台词未通过核对','重配旁白时间与人物对白不符','音色创建状态待核对','未配置配音'].includes(e.message)?e.message:'旁白重配失败，请核对语音服务'
     v.dubIssue=reason+(v.pendingDub?'，配音已保存，重试只核对声音':'，保留原版，未自动交付')
     note('异常',e)
     return false
   }
 }
 async function patchSpeechClip(p,g,clip,v,plan){
   const id=uid()+'.mp4',segment=p.clips.indexOf(clip)+1,start=Date.now()
   const note=(result,err)=>flow.record(p,'原声修错字',result,{segment,ms:Date.now()-start,mode:plan.mode,changes:plan.windows.length},err)
   try{
     reserve()
     await ops.repair(p,plan.ref,v,id,{
       windows:plan.windows,
       pure:plan.pure,
       minSpeed:.85,
       maxSpeed:1.25,
       matchLevel:!plan.pure,
       nativeRate:true,
     },save)
     let rows
     for(let attempt=0;attempt<2;attempt++){
       try{rows=await ops.captions(id)}catch{}
       if(rows?.some(r=>r.text?.trim()))break
       if(!attempt&&!c.mock)await new Promise(resolve=>setTimeout(resolve,1500))
     }
     if(!rows?.length)throw Error('修音后语音识别未完成')
     const fixed={id,seconds:v.seconds,task:v.task,group:structuredClone(g),ref:v.ref,enhanced:v.enhanced,
       enhanceTask:v.enhanceTask,visualDone:v.visualDone,visualIssue:v.visualIssue,rows,
       repaired:true,patched:plan.mode,accepted:false}
     await inspectSpeech(p,g,fixed,ops)
     if(ops.tone){
       try{
         fixed.tone=await ops.tone(id)
         const base=await ops.tone(plan.ref.voice)
         fixed.toneDelta=deviation(fixed.tone,base)
         if(base?.pitch>0&&fixed.tone?.pitch>0)fixed.pitchShift=Math.round(120*Math.log2(fixed.tone.pitch/base.pitch))/10
       }catch{fixed.toneDelta='unknown'}
     }
     const picture=fixed.visualIssue?'画面抽检 · '+fixed.visualIssue:''
     const speechWarn=fixed.warning&&!fixed.warning.startsWith('画面抽检')?fixed.warning:''
     fixed.warning=[
       speechWarn,
       picture,
       fixed.toneDelta==='strong'?'音色与参考差异较大，请试听':'',
     ].filter(Boolean).join(' · ')
     db.files[id]={owner:p.owner}
     clip.selected=clip.versions.push(fixed)-1
     delete v.patchIssue
     note('完成')
     if(p.provider==='h3'&&canTransfer(p,fixed))transfer.warm(id)
     return true
   }catch(e){
     rmSync(path(id),{force:true});delete db.files[id]
     const known=['字数或时长差异过大，语速会失真，建议单段重做','旁白时间异常','人物原声时长不足','修音后语音识别未完成','音色创建状态待核对','未配置配音']
     v.patchIssue=(known.includes(e.message)?e.message:'原声修错字失败，请核对语音服务')+'，已保留原版'
     note('异常',e)
     return false
   }
 }
 async function inspect(p,g,clip,v){
   delete v.dialogue
   const hasSpeech=g.shots.some(s=>s.text)
   const route=hasSpeech&&v.dubRequired&&!v.dubbed&&p.quality&&!v.dubAttempt?voiceRoute(p,g):null
   const recognize=async()=>{
     const start=Date.now()
     const rows=await ops.captions(v.id)
     flow.record(p,'识别用时','完成',{ms:Date.now()-start,segment:p.clips.indexOf(clip)+1})
     return rows
   }
   const [,first]=await together(async()=>{
     const start=Date.now()
     if(p.visualCheck&&!v.visualDone){
       await checkPicture(p,g,v)
       if(p.copyRun&&!v.visualDone&&!/HTTP · 4(?!29)|无法转换|超时/.test(v.visualIssue)){
         if(!c.mock)await new Promise(resolve=>setTimeout(resolve,1500))
         await checkPicture(p,g,v)
       }
       flow.record(p,'抽检用时',v.visualDone?'完成':'提醒',{ms:Date.now()-start,segment:p.clips.indexOf(clip)+1})
     }
   },async()=>hasSpeech&&!route?.pure?Promise.allSettled([recognize()]):null)
   const picture=v.visualIssue?'画面抽检 · '+v.visualIssue:''
   if(!hasSpeech){v.rows=[];v.warning=picture;return}
   if(route?.pure){
     v.rows=[]
     await dubNarrator(p,g,clip,v,route)
     return
   }
   // Retry recognition on the downloaded clip, never resubmit the video.
   let rows
   for(let attempt=0;attempt<2;attempt++){
     if(attempt&&!c.mock)await new Promise(resolve=>setTimeout(resolve,1800))
     try{
       if(!attempt&&first[0].status==='rejected')throw first[0].reason
       rows=attempt?await recognize():first[0].value
       if(Array.isArray(rows)&&rows.some(r=>r?.text?.trim()))break
       flow.record(p,'语音识别','提醒',{reason:'识别结果为空',segment:p.clips.indexOf(clip)+1,attempt:attempt+1})
       rows=null
     }catch(e){
       flow.record(p,'语音识别','提醒',{segment:p.clips.indexOf(clip)+1,attempt:attempt+1},e)
       rows=null
       if(!/(?:429|50[0234]|408|timeout|timed out|超时|限流|ECONNRESET|fetch failed|暂时不可用)/i.test([e.name,e.code,e.message,e.cause?.code].join(' ')))break
     }
   }
   if(!rows){
     v.rows=[]
     v.warning=[picture,'语音识别未完成，请试听成片'+(p.sub?'，字幕按确认稿估算时间':'')].filter(Boolean).join(' · ')
     return
   }
   v.rows=rows
   if(route){
     await dubNarrator(p,g,clip,v,route)
     return
   }
   await inspectSpeech(p,g,v,ops)
   if(!p.quality)return
   await checkTurns(p,g,v,ops)
   const warn=m=>{v.warning=[v.warning,m].filter(Boolean).join(' · ')}
   if(picture)warn(picture)
   if(v.seconds-v.rows.at(-1)?.end<.12)warn('末尾几乎无停顿，请试听尾字是否完整')
   const shots=g.shots.filter(s=>s.text)
   const name=shots[0].speaker
   if(shots.some(s=>s.speaker!==name))return
   const ref=p.bindings?.find(r=>r.name===name)??p.actors.find(a=>a.name===name)
   const pureOffscreen=shots.every(s=>s.speaker==='旁白'||shotOffscreen(g,s))
   const speechBroken=!!speechHold(p,v)
   let base=null,delta='unknown'
   if(ops.tone){
     try{
       const tone=v.tone=await ops.tone(v.id)
       base=ref?.voice?await ops.tone(ref.voice):null
       delta=v.toneDelta=deviation(tone,base)
       if(tone?.pitch>0&&base?.pitch>0)v.pitchShift=Math.round(120*Math.log2(tone.pitch/base.pitch))/10
       if(delta!=='unknown'&&delta!=='ok')warn('音高或音色与参考差异较大，请试听')
     }catch{warn('声音检测未完成，请试听原声')}
   }
   if(speechBroken){
     const healed=await healClipSpeech({
       p,g,clip,v,segment:p.clips.indexOf(clip)+1,ops,
       patchClip:patchSpeechClip,save,
       recordFlow:(proj,step,res,meta)=>flow.record(proj,step,res,meta),
     })
     if(healed.healed)return
   }
   const norm=s=>String(s||'').replace(/[\s\p{P}]/gu,'')
   const expLen=norm(shots.map(s=>s.text).join('')).length,gotLen=norm(v.rows.map(r=>r.text).join('')).length
   const majorMismatch=expLen>0&&(gotLen===0||Math.abs(gotLen-expLen)>Math.max(4,Math.ceil(expLen*.2)))
   const canRepairTone=delta==='strong'&&p.repair&&!majorMismatch
   const canRepairOffscreenSpeech=speechBroken&&pureOffscreen&&(p.repair||p.uniformNarrator)
   if((!canRepairTone&&!canRepairOffscreenSpeech)||!p.voiceConsent||ref?.mode!=='source'||!ref.voice||!ops.repair||
     v.repairAttempt||v.repaired||!pureOffscreen)return
   reserve()
   v.repairAttempt=true;save()
   const id=uid()+'.mp4'
   try{
     await ops.repair(p,ref,v,id,shots.map(s=>s.text).join(''),save)
     const fixedRows=await ops.captions(id)
     const fixedTone=ops.tone?await ops.tone(id).catch(()=>null):null
     const fixed={...v,id,repaired:true,accepted:false,applyEdits:false,rows:fixedRows,tone:fixedTone}
     await inspectSpeech(p,g,fixed,ops)
     const fixedDelta=fixedTone&&base?deviation(fixedTone,base):'ok'
     const okSpeech=canRepairOffscreenSpeech?!deliveryReview(p,fixed).block:!fixed.warning
     const okTail=fixed.seconds-(fixed.rows.at(-1)?.end??0)>=(canRepairOffscreenSpeech?.12:.15)
     const okTone=canRepairOffscreenSpeech?fixedDelta!=='strong':fixedDelta==='ok'
     if(!okSpeech||!okTail||!okTone)throw Error('未通过复核')
     fixed.toneDelta=fixedDelta
     if(fixedTone?.pitch>0&&base?.pitch>0)fixed.pitchShift=Math.round(120*Math.log2(fixedTone.pitch/base.pitch))/10
     fixed.warning=[canRepairOffscreenSpeech?'已按原声重配修正画外音口播，请试听确认。上一版保留原声':'已生成统一音色候选，请试听后确认。上一版保留原声',picture].filter(Boolean).join(' · ')
     db.files[id]={owner:p.owner}
     clip.selected=clip.versions.push(fixed)-1
     if(p.provider==='h3'&&canTransfer(p,fixed))transfer.warm(fixed.id)
   }catch{rmSync(path(id),{force:true});warn(canRepairOffscreenSpeech?'画外音口播重配未通过或服务不可用，已保留原声，不自动重试':'音色修复未通过或服务不可用，已保留原声，不自动重试')}
 }
 async function finishReview(p){
   if(pending.has(p.id))return
   pending.add(p.id)
   const selected=i=>p.clips[i].versions[p.clips[i].selected]
   try{
     stage(p,'对照原片检查全片衔接')
     const report=await ops.direct(p)
     for(const [i,issues] of report.entries()){
       const v=selected(i)
       const other=(v.warning||'').split(' · ').filter(t=>t&&t!==v.directorNote)
       v.directorNote=issues.length?'全片对照：'+issues.map(x=>x.reason).join('、'):''
       v.warning=[...other,v.directorNote].filter(Boolean).join(' · ')
       if(v.directorNote)v.accepted=false
     }
     p.directorResult=report.some(r=>r.length)?'全片对照发现异常，详见对应段落':'全片抽帧对照通过'
     p.redoHistory??=p.redoUsed?[p.redoUsed]:[]
     const activeRedo=p.redoHistory.find(r=>!r.decided)
     if(p.auto&&activeRedo){
       const {i,previous}=activeRedo,c=p.clips[i],before=c.versions[previous],after=selected(i)
       const score=v=>10*Number(!!speechHold(p,v))+5*Number(!!severeVisualIssue(v))+Number(!!v.directorNote)+Number(!!v.visualIssue)+
         3*Number((v.warning||'').split(' · ').some(s=>s&&s!==v.directorNote&&!s.startsWith('画面抽检')))
       if(score(after)>score(before)){
         c.selected=previous;c.ref=before.ref;c.task=before.task
         compareCast(p)
         p.directorResult='重做版问题较多，已恢复原版，请核对第 '+(i+1)+' 段'
       }else p.directorResult+='，已选用第 '+(i+1)+' 段重做版'
       activeRedo.decided=true
     }
     const retry=retryChoice(p,report)
     if(retry){
       const {i,kind}=retry
       p.redoHistory.push(retry)
       p.redoUsed=retry
       enqueue(p,[i],remedies[kind])
       p.directorResult='第 '+(i+1)+' 段两次检查均发现问题，已安排一次局部重做（'+p.redoHistory.length+'/2），保留原版'
       return
     }
     if(p.auto)autoDeliver(p)
   }catch{
     p.directorResult='全片对照未完成，已保留素材，可手动预览'
     if(p.auto&&p.clips.every(x=>x.status==='已完成'))autoDeliver(p)
   }finally{pending.delete(p.id);stages.delete(p.id);save()}
 }
 function autoDeliver(p){
   if(p.delivery||p.phase!=='分段生成'||!p.clips?.length||!p.clips.every(x=>x.status==='已完成'))return
   const blocked=p.clips.map((x,i)=>speechHold(p,x.versions[x.selected])?i+1:0).filter(Boolean)
   if(blocked.length){
     p.error='第 '+blocked.join('、')+' 段语音待处理，已保留素材，未交付轻剪。请查看对应分段。'
     delete p.autoCompose
     for(const segment of blocked)flow.record(p,'语音交付核对','提醒',{segment},speechHold(p,p.clips[segment-1].versions[p.clips[segment-1].selected]))
     return
   }
   const visualBlocked=p.quality&&p.kind==='video'?p.clips.map((x,i)=>severeVisualIssue(x.versions[x.selected])?i+1:0).filter(Boolean):[]
   if(visualBlocked.length){
     p.error='第 '+visualBlocked.join('、')+' 段画面存在硬伤，已暂停自动交付。可单段重做，或确认无碍后点击交付轻剪。'
     delete p.autoCompose
     for(const segment of visualBlocked)flow.record(p,'画面交付核对','提醒',{segment},severeVisualIssue(p.clips[segment-1].versions[p.clips[segment-1].selected]))
     return
   }
   try{deliver(p)}catch(e){flow.record(p,'交给轻剪','异常',{},e);p.auto=false;p.error=msg(e)}
 }
 function rememberOutput(p){
   const d=p.delivery
   if(d?.state!=='已交付'||!d.job||!d.result)return
   p.outputs??=[]
   if(!p.outputs.some(o=>o.job===d.job))p.outputs.push({
     job:d.job,name:d.result,finishedAt:d.finishedAt,versions:p.clips.map(c=>c.selected+1)
   })
 }
 async function archiveDramaToLibrary(p,videoFile,durationSeconds,width,height){
   if(typeof c.saveToLibrary!=='function'||!existsSync(videoFile))return null
   const bgmFile=p.bgm==='source'&&p.music?path(p.music):p.bgm==='custom'&&p.track?path(p.track):''
   let uploadFile=videoFile,tmpBgm=''
   try{
     if(bgmFile&&existsSync(bgmFile)){
       try{
         tmpBgm=path(uid()+'.mp4')
         const bgmVol=p.musicLevel==='strong'?0.22:p.musicLevel==='soft'?0.11:0.16
         await mixDramaBgm(videoFile,bgmFile,tmpBgm,bgmVol)
         uploadFile=tmpBgm
       }catch(bgmErr){
         console.warn('剧情成片入库混入BGM失败，改用原人声版本入库',msg(bgmErr))
         if(tmpBgm)try{rmSync(tmpBgm,{force:true})}catch{}
         tmpBgm='';uploadFile=videoFile
       }
     }
     const now=new Date()
     const stamp=`${now.getMonth()+1}月${now.getDate()}日_${String(now.getHours()).padStart(2,'0')}-${String(now.getMinutes()).padStart(2,'0')}`
     const item=await c.saveToLibrary({
       filePath:uploadFile,
       originalName:`${p.product||'剧情成片'}_${stamp}_1080P.mp4`,
       note:`剧情剪辑 · ${String(p.provider||'').toUpperCase()} · ${p.res==='1080p'?'1080P直出':'1080P增强'}`,
       width,height,durationSeconds,
       folderName:'剧情视频',
     })
     if(item?.id){p.libraryItemId=item.id;delete p.libraryError;save()}
     flow.record(p,'存入素材库','完成')
     return item
   }catch(e){
     p.libraryError=msg(e);save()
     flow.record(p,'存入素材库','异常',{},e)
     console.warn('剧情成片自动存入素材库失败',msg(e))
     return null
   }finally{
     if(tmpBgm)try{rmSync(tmpBgm,{force:true})}catch{}
   }
 }
 function deliver(p){
   check(p.clips.length&&p.clips.length===p.plan.groups.length,'分段尚未齐全')
   compareCast(p)
   const parts=p.clips.map((clip,i)=>{
     const v=clip.versions[clip.selected]
     if(!p.postEnhance)check(p.res!=='480p'||v?.enhanced===true,'必须先完成 1080P 增强')
     const review=deliveryReview(p,v)
     const hold=speechHold(p,v)
     check(!hold,'第 '+(i+1)+' 段：'+hold)
     check(Array.isArray(v?.rows)&&v.group?.shots,'缺少分段或字幕信息')
     check(existsSync(path(v.id))&&statSync(path(v.id)).size>0,'分段文件不存在或为空，请重做缺失段落')
     if(canTransfer(p,v))transfer.warm(v.id)
     const rows=(review.corrected||finalRows(v)).filter(r=>String(r.text||'').trim())
     const silent=!!(v.group?.shots?.length&&v.group.shots.every(s=>!s.text))
     return {id:v.id,rows,edits:[],seconds:v.seconds,...(silent?{mute:true}:{})}
   })
   const count=p.plan.layout?.mainCount??parts.length
   const inserts=parts.splice(count).map((part,i)=>({id:part.id,at:p.plan.groups[count+i].at,seconds:p.plan.groups[count+i].seconds}))
   const bgm=p.bgm==='source'?p.music:p.track
   const needsFullEnhance=p.postEnhance&&p.res!=='1080p'&&!inserts.length&&!c.mock&&Boolean(c.keys?.mediakitApiKey)
   if(needsFullEnhance){
     p.phase='合成增强中';p.error='';delete p.autoCompose;save()
     queue(p,async()=>{
       const clipsSnapshot=p.clips.map(c=>c.versions[c.selected])
       let doneCount=0
       const totalCount=parts.length
       stage(p,`并发增强 1080P（0/${totalCount}）`)
       const enhanceOne=async(pt,idx)=>{
         const ver=clipsSnapshot[idx]
         if(ver?.enhancedId&&existsSync(path(ver.enhancedId))){
           doneCount++
           stage(p,`并发增强 1080P（${doneCount}/${totalCount}）`)
           return {...pt,id:ver.enhancedId,seconds:ver.enhancedSeconds||pt.seconds}
         }
         if(ver?.enhanced&&existsSync(path(pt.id))){
           doneCount++
           stage(p,`并发增强 1080P（${doneCount}/${totalCount}）`)
           return pt
         }
         const cloudPath=path(uid()+'.mp4')
         const enhancedId=uid()+'.mp4',enhancedPath=path(enhancedId)
         try{
           reserve()
           const uri=await hd.uploadSource(path(pt.id))
           const task=await hd.submitEnhance(uri)
           check(task,`第 ${idx+1} 段增强未返回任务编号`)
           const deadline=Date.now()+10*60*1000
           let resultUrl=''
           while(Date.now()<deadline){
             await new Promise(resolve=>setTimeout(resolve,5000))
             const polled=await hd.pollEnhance(task)
             if(polled.failed)throw Error(polled.message||`第 ${idx+1} 段增强失败`)
             if(polled.url){resultUrl=polled.url;break}
           }
           check(resultUrl,`第 ${idx+1} 段增强超时，请重试交付`)
           await downloadVideo(resultUrl,cloudPath)
           const enhancedSeconds=await finishEnhance(path(pt.id),cloudPath,enhancedPath,p.ratio,Boolean(pt.mute))
           meter.usage({eventKey:'drama:enhance:'+task,category:'media',subType:'drama_enhance',provider:'volcengine',model:'mediakit-enhance-video',status:'succeeded',durationSeconds:enhancedSeconds,unit:'second'})
           db.files[enhancedId]={owner:p.owner}
           if(ver){ver.enhancedId=enhancedId;ver.enhancedSeconds=enhancedSeconds;save()}
           if(canTransfer(p,{enhanced:true}))transfer.warm(enhancedId)
           doneCount++
           stage(p,`并发增强 1080P（${doneCount}/${totalCount}）`)
           return {...pt,id:enhancedId,seconds:enhancedSeconds}
         }catch(e){
           rmSync(enhancedPath,{force:true});delete db.files[enhancedId]
           throw e
         }finally{
           rmSync(cloudPath,{force:true})
         }
       }
       try{
         const settled=await Promise.allSettled(parts.map((pt,idx)=>enhanceOne(pt,idx)))
         const failed=settled.map((r,idx)=>r.status==='rejected'?`第 ${idx+1} 段：${msg(r.reason)}`:'').filter(Boolean)
         if(failed.length)throw Error(failed.join('；')+'（其余已完成段已缓存，重试不会重复扣费）')
         const enhancedParts=settled.map(r=>r.value)
         p.delivery={job:uid(),parts:enhancedParts,bgm,musicMix:mixFor(p),sub:p.sub,state:'等待轻剪'}
         flow.record(p,'交给轻剪','完成',{segments:enhancedParts.length,enhanced:true})
         p.error='';p.phase='等待轻剪';save()
         if(typeof c.saveToLibrary==='function'){
           const archivePath=path(uid()+'.mp4')
           void concatDramaParts(enhancedParts.map(pt=>({file:path(pt.id),mute:!!pt.mute,seconds:pt.seconds,rows:pt.rows})),archivePath,p.ratio)
             .then(merged=>archiveDramaToLibrary(p,archivePath,merged.duration,merged.width,merged.height))
             .catch(e=>{p.libraryError=msg(e);save();flow.record(p,'存入素材库','异常',{},e);console.warn('剧情1080P成片自动入库失败',msg(e))})
             .finally(()=>{try{rmSync(archivePath,{force:true})}catch{}})
         }
       }catch(e){
         p.phase='分段生成';p.error='定稿增强失败：'+msg(e)
         throw e
       }
     })
     return
   }
   p.delivery={job:uid(),parts,...(inserts.length?{inserts}:{}),bgm,musicMix:mixFor(p),sub:p.sub,state:'等待轻剪'}
   flow.record(p,'交给轻剪','完成',{segments:p.clips.length})
   delete p.autoCompose;p.error='';p.phase='等待轻剪'
   if(p.postEnhance&&typeof c.saveToLibrary==='function'&&!c.mock&&!inserts.length){
     const archivePath=path(uid()+'.mp4')
     void concatDramaParts(parts.map(pt=>({file:path(pt.id),mute:!!pt.mute,seconds:pt.seconds,rows:pt.rows})),archivePath,p.ratio)
       .then(merged=>archiveDramaToLibrary(p,archivePath,merged.duration,merged.width,merged.height))
       .catch(e=>{p.libraryError=msg(e);save();flow.record(p,'存入素材库','异常',{},e);console.warn('剧情1080P成片自动入库失败',msg(e))})
       .finally(()=>{try{rmSync(archivePath,{force:true})}catch{}})
   }
 }
 async function downloadVideo(url,file,laId,provider){
   if(c.mock)return ops.download(url,file)
   check(new URL(url).protocol==='https:','不支持的结果地址')
   const r=laId?await ops[provider].content(laId):await fetch(url,{signal:AbortSignal.timeout(180000)})
   check(laId?r.status===200:r.ok,'下载失败')
   await pipeline(r.body,limited(220e6),createWriteStream(file,{flags:'wx'}))
 }
 const busy=new Set()
 // Only status GETs may bypass the two local processing slots.
 const laSubmitting=new Set()
 const slots=localSlots(busy,laSubmitting)
 const laLimit=Math.max(1,Math.min(10,Math.floor(Number(c.laLimit||process.env.DRAMA_CONCURRENCY)||10)))
 let activeLimit=laLimit,resumeAt=0,raiseAt=0
 function rateLimited(){
   const now=Date.now()
   if(now>=resumeAt)activeLimit=Math.max(1,Math.floor(activeLimit/2))
   resumeAt=now+30000
   raiseAt=resumeAt+60000
 }
 function generationLimit(){
   if(activeLimit<laLimit&&Date.now()>=raiseAt){
     activeLimit++
     raiseAt=Date.now()+60000
   }
   return activeLimit
 }
 const holdsSlot=(x,p)=>['提交中','生成中'].includes(x.status)||(p?.phase!=='已取消'&&['查询暂停','结果未知'].includes(x.status)&&(x.retryAt>0||!x.stuckAt||Date.now()-x.stuckAt<1800000))
 function fillLA(){
   if(c.busy?.()||Date.now()<resumeAt)return
   const projects=db.projects.filter(p=>isYoukou(p)&&p.clips)
   let slots=generationLimit()
   for(const p of projects)for(const x of p.clips){
     if(holdsSlot(x,p))slots--
   }
   for(const p of projects){
     if(slots<=0)break
     if(pending.has(p.id)||['已暂停','已取消'].includes(p.phase)||uncertain(p))continue
     for(const [i,x] of p.clips.entries()){
       if(slots<=0||['已暂停','已取消'].includes(p.phase))break
       if(x.status!=='排队'||busy.has(x))continue
       slots--
       laSubmitting.add(x)
       void processOne(p,i).catch(e=>console.warn('剧情视频提交失败',msg(e)))
     }
   }
 }
 function processOne(p,i){return meter.run(p,()=>processClip(p,i))}
 async function processClip(p,i){
   const clip=p.clips[i],g=p.plan.groups[i]
   const initial=clip.status,started=Date.now(),visualOnly=g.at!=null||clip.ref?.dubMode==='pure'
   let operation=initial
   const note=(label,result,metrics={},err)=>flow.record(p,label,result,{...metrics,segment:i+1},err)
   async function acquireLocal(){
     const start=Date.now()
     await slots.acquire(clip)
     note('本地处理排队','完成',{ms:Date.now()-start})
   }
   async function download(label,file,url,task,provider){
     operation=label
     const start=Date.now()
     await downloadVideo(url,file,task,provider)
     let bytes
     try{bytes=statSync(file).size}catch{/* Optional download metric. */}
     note(label,'完成',{ms:Date.now()-start,bytes})
     operation=initial
   }
   busy.add(clip)
   let partial
   try{
     if(clip.status==='排队'){
       try{reserve()}catch(e){clip.status='失败';clip.issue=msg(e);return}
       operation='提交中';clip.status='提交中';save()
       clip.task=await ops.submit(p,g,clip.ref,clip.attempt,(metrics,issue)=>{
         note('素材上传','提醒',metrics,issue)
         clip.issue='参考素材传输中断，正在自动重试（'+metrics.attempt+'/2）。本段尚未提交视频'
       })
       clip.issue=''
       check(clip.task,'未收到任务编号')
       clip.status='生成中';save();return
     }
     let id,seconds,enhanced=false
     if(clip.enhance){
       const job=clip.enhance
       if(!job.task){
         reserve()
         const uri=await hd.uploadSource(path(job.source))
         operation='提交增强中';clip.status='提交增强中';save()
         job.task=await hd.submitEnhance(uri)
         check(job.task,'未获得增强任务编号')
         clip.status='增强中';clip.issue='';clip.retries=0;save();return
       }
       const result=await hd.pollEnhance(job.task)
       if(result.failed){clip.status='增强失败';clip.issue=msg(Error(result.message));return}
       if(!result.url){clip.retries=0;return}
       await acquireLocal()
       reserve()
       const cloud=path(uid()+'.mp4')
       id=uid()+'.mp4';partial=path(id)
       try{
         await download('增强下载',cloud,result.url)
         seconds=await finishEnhance(path(job.source),cloud,partial,p.ratio,visualOnly)
       }finally{rmSync(cloud,{force:true})}
       meter.usage({eventKey:'drama:enhance:'+job.task,category:'media',subType:'drama_enhance',provider:'volcengine',model:'mediakit-enhance-video',status:'succeeded',durationSeconds:seconds,unit:'second'})
       enhanced=true
     }else{
       const result=await ops.poll(p,clip.task)
       clip.issue=''
       if(['failed','error','cancelled','canceled','expired'].includes(result.status)){clip.status='失败';if(isYoukou(p))clip.issue=(p.provider==='h3'?'H3':p.provider==='sdxx'?'SD 2.6 Flash XX':'LA')+' 原任务'+clip.task+' 未完成，请核实费用后再重做'+(result.issue?' · '+result.issue:'');return}
       if(!result.url){check(['queued','pending','running','in_queue','processing','submitted','waiting'].includes(result.status),'未获得有效结果，暂停查询');clip.retries=0;clip.retryAt=0;return}
       await acquireLocal()
       const vModel=({sdxx:'youkou-sd26-flash-xx',h3:'youkou-minimax-h3',la:'la-wan3.0-video',relay:'apimart-wan3.0-video',wan:'wan3.0-video',seed:'doubao-seedance-2-5-260628'})[p.provider]||p.provider
       meter.usage({eventKey:'drama:video:'+p.provider+':'+clip.task,category:'video',subType:'drama',provider:p.provider,model:vModel,status:'succeeded',durationSeconds:g.seconds,resolution:p.res,unit:'second'})
       reserve();id=uid()+'.mp4';partial=path(id)
       await download('分段下载',partial,result.url,isYoukou(p)?clip.task:null,p.provider)
       if(p.quality&&p.kind==='video'&&(p.res!=='480p'||p.postEnhance)){
         const media=await tracks(partial)
         seconds=media.duration
         if(!visualOnly&&g.shots.some(s=>s.text)&&!media.audio){
           clip.status='失败';clip.issue='本段有台词但视频没有音轨，请重做本段';rmSync(partial,{force:true});return
         }
       }else seconds=await probe(partial)
       check(seconds>0,'成片不可读取')
       if(p.res==='480p'&&!p.postEnhance){
         try{await checkSource(partial,p.ratio,visualOnly)}catch(e){
           clip.status='失败';clip.issue=msg(e);rmSync(partial,{force:true});return
         }
         clip.enhance={source:id};partial=null;clip.retryAt=0;clip.retries=0
         clip.status='待增强';save();return
       }
     }
     db.files[id]={owner:p.owner};partial=null;clip.retryAt=0;clip.retries=0;clip.issue=''
     const v={id,seconds,task:clip.task,group:structuredClone(g),ref:clip.ref,dubRequired:!!clip.ref?.dubMode}
     const source=clip.enhance?.source
     if(enhanced){v.enhanced=true;v.enhanceTask=clip.enhance.task;delete clip.enhance}
     clip.selected=clip.versions.push(v)-1;clip.status='核对中';save()
     if(source){try{rmSync(path(source),{force:true})}catch{}}
     operation='核对中'
     const inspectAt=Date.now()
     await inspect(p,g,clip,v)
     const finalV=clip.versions[clip.selected]
     if(finalV&&canTransfer(p,finalV))transfer.warm(finalV.id)
     note('核对中','完成',{ms:Date.now()-inspectAt})
     clip.status='已完成'
     compareCast(p)
     if(p.phase==='分段生成'&&p.clips.every(x=>x.status==='已完成')){
       p.redoHistory??=p.redoUsed?[p.redoUsed]:[]
       const activeSpeechRedo=p.redoHistory.find(r=>!r.decided&&r.kind==='speech')
       if(activeSpeechRedo){
         const {i:ri,previous}=activeSpeechRedo,rc=p.clips[ri],before=rc.versions[previous],after=rc.versions[rc.selected]
         if(speechHold(p,after)&&!speechHold(p,before)){rc.selected=previous;rc.ref=before.ref;rc.task=before.task;compareCast(p)}
         activeSpeechRedo.decided=true
       }
       const retry=pickSmartSpeechRetry(p)
       if(retry){
         p.redoHistory.push(retry)
         p.redoUsed=retry
         recordHeal(p,{segment:retry.i+1,tier:'L2',action:'自动纠偏重做',reason:retry.reason||'口播偏差超出修音范围',outcome:'retry'})
         try{
           enqueue(p,[retry.i],retry.correction||'上版有加词或漏句。只说本段指定台词，每句一次，不朗读音色样本、摆放说明和前后段。保持自然语速，禁止赶读。')
           flow.record(p,'口播纠偏','开始',{segment:retry.i+1,redoCount:p.redoHistory.length})
         }catch(e){
           flow.record(p,'口播纠偏','异常',{segment:retry.i+1},e)
           autoDeliver(p)
         }
       }else if(p.auto&&p.director)await finishReview(p)
       else autoDeliver(p)
     }
   }catch(e){
     if(partial){try{rmSync(partial,{force:true})}catch{}}
     clip.issue=msg(e)
     if(isYoukou(p)&&!clip.enhance&&e.status===429)rateLimited()
     if(clip.enhance){
       if(clip.status==='提交增强中')clip.status=e.rejected?'增强失败':'增强结果未知'
       else{
         clip.retries=(clip.retries||0)+1
         if(clip.retries<=3)clip.retryAt=Date.now()+15000*2**(clip.retries-1)
         else clip.status='增强暂停'
       }
       return
     }
     if(clip.status==='提交中'&&(e.apimartCapacity||e.laCancelled)){
       clip.status=['已暂停','已取消'].includes(p.phase)?(clip.versions.length?'失败':'待生成'):'排队'
       return
     }
     if(clip.status==='提交中'&&(e.beforeSend||e.rejected)){clip.status='失败';return}
     clip.status=clip.status==='提交中'?'结果未知':clip.status==='核对中'?'待核对':'查询暂停'
     if(['结果未知','查询暂停'].includes(clip.status))clip.stuckAt=Date.now()
     if(clip.status==='查询暂停'&&clip.task){
       clip.retries=(clip.retries||0)+1
       clip.retryAt=clip.retries<=3?Date.now()+15000*2**(clip.retries-1):0
     }
   }finally{
     if(/失败|暂停|未知|待核对/.test(clip.status)||clip.enhance&&clip.retryAt&&clip.issue)
       note(operation,'异常',{attempt:(clip.retries||0)||1,ms:Date.now()-started},clip.issue||clip.status)
     else if(initial!==clip.status){
       if(clip.status==='生成中'||clip.status==='增强中')note(operation,'完成',{ms:Date.now()-started})
       note(clip.status,clip.status==='已完成'?'完成':'开始')
     }
     const retryQuery=isYoukou(p)&&clip.status==='查询暂停'&&clip.retryAt
     if(!retryQuery&&(stoppedHD(clip)||['结果未知','查询暂停','失败','待核对'].includes(clip.status)))hold(p)
     slots.release(clip);save()
     if(!c.mock&&isYoukou(p)&&clip.status==='待增强')fillLA()
   }
 }
 for(const p of db.projects){
   rememberOutput(p)
   if(p.phase==='分析中'){p.phase='分析中断';track(p)}
   if(p.phase==='合成增强中'){p.phase='分段生成';p.error='上次整片增强因服务重启中断，请重新点击交付轻剪'}
   if((p.postEnhance||c.postEnhance)&&!p.libraryItemId&&typeof c.saveToLibrary==='function'&&p.delivery?.parts?.length&&['等待轻剪','合成中','已交付'].includes(p.phase)){
     const dParts=p.delivery.parts
     if(dParts.length===1&&existsSync(path(dParts[0].id))){
       const [outW,outH]=p.ratio==='9:16'?[1080,1920]:[1920,1080]
       void archiveDramaToLibrary(p,path(dParts[0].id),Number(dParts[0].seconds||p.plan?.duration||0),outW,outH)
     }else if(dParts.length>1&&dParts.every(pt=>existsSync(path(pt.id)))){
       const archivePath=path(uid()+'.mp4')
       void concatDramaParts(dParts.map(pt=>({file:path(pt.id),mute:!!pt.mute,seconds:pt.seconds,rows:pt.rows})),archivePath,p.ratio)
         .then(merged=>archiveDramaToLibrary(p,archivePath,merged.duration,merged.width,merged.height))
         .catch(e=>{p.libraryError=msg(e);save();console.warn('启动补录剧情成片入库失败',msg(e))})
         .finally(()=>{try{rmSync(archivePath,{force:true})}catch{}})
     }
   }
   for(const x of p.clips||[]){
     if(x.status==='提交增强中')x.status='增强结果未知'
     if(x.status==='提交中')x.status='结果未知'
     if(x.status==='核对中')x.status='待核对'
     if(x.status==='查询暂停'&&x.task&&x.retryAt==null)x.retryAt=Date.now()+15000
   }
   // Recover only an interrupted automatic handoff. Do not replay archived projects
   // or resubmit provider jobs, visual audits or paid voice repairs on startup.
   if(p.autoCompose&&p.phase==='分段生成'&&!p.delivery){
     const interrupted=p.clips.filter(x=>x.status==='待核对'&&!x.issue)
     if(interrupted.length)queue(p,async()=>{
       for(const x of interrupted){
         const v=x.versions[x.selected]
         if(!v?.group||!existsSync(path(v.id))){x.issue='素材缺失，请重做本段';hold(p);return}
         await inspect({...p,visualCheck:false,repair:false},v.group,x,v)
         x.status='已完成'
       }
       compareCast(p);autoDeliver(p)
     })
     else if(p.clips.every(x=>x.status==='已完成')){autoDeliver(p);save()}
   }
   if(uncertain(p)||p.clips?.some(stoppedHD)||(p.clips?.some(x=>x.status==='排队')&&p.clips.some(x=>x.status==='失败'||x.status==='待核对'&&!pending.has(p.id))))hold(p)
 }
 // Recover only a recorded task belonging to this exact attempt, never a new POST.
 function recover(p,x){
   if(x.status!=='结果未知'||p.provider!=='relay'||!c.lookupDramaTask||!x.attempt)return false
   let id
   try{id=c.lookupDramaTask(x.attempt)}catch{return false}
   if(typeof id!=='string'||!/^[-a-zA-Z0-9_]+$/.test(id))return false
   x.task=id;x.status='生成中';x.issue='已找回原任务，正在核对'
   if(!uncertain(p)&&!p.clips.some(stoppedHD))p.phase='分段生成';x.retries=0
   return true
 }
 const polled=new WeakMap()
 let order=0
 function tick(){
   for(const [k,v] of pins)if(v.expires<Date.now())pins.delete(k)
   const all=db.projects.flatMap(p=>(p.clips||[]).map((x,i)=>({x,p,i})))
   // Keep two local active workers. Uncertain remote orders hold only their own provider's quota.
   const used=new Map()
   let free=2,hdFree=2,updated=false
   const workersFull=slots.full
   for(const {x,p} of all){
     if(!isYoukou(p)&&(busy.has(x)||runningHD(x)||['提交中','生成中','核对中'].includes(x.status)))free--
     if(x.status==='提交增强中'||x.status==='增强中'||(x.status==='待增强'&&busy.has(x)))hdFree--
     if(p.provider==='relay'&&x.status==='结果未知'&&!busy.has(x)&&(x.lookupAt||0)<=Date.now()){
       x.lookupAt=Date.now()+60000
       if(recover(p,x)){updated=true;free--}
     }
     if(holdsSlot(x,p))used.set(p.provider,(used.get(p.provider)||0)+1)
   }
   if(updated)save()
   const queries=all.filter(({x})=>x.status==='生成中'||(runningHD(x)&&(!x.retryAt||Date.now()>=x.retryAt))||(x.status==='查询暂停'&&x.task&&x.retryAt&&Date.now()>=x.retryAt))
   queries.sort((a,b)=>(polled.get(a.x)||0)-(polled.get(b.x)||0))
   for(const {x,p,i} of queries){
     if(busy.has(x)||pending.has(p.id))continue
     const query=x.status==='增强中'&&x.enhance?.task||!x.enhance&&['生成中','查询暂停'].includes(x.status)&&x.task
     if(query ? !slots.canPoll() : workersFull())continue
     if(x.status==='待增强'){
       if(hdFree<=0)continue
       hdFree--
     }
     if(x.status==='查询暂停'&&x.task&&x.retryAt&&Date.now()>=x.retryAt){
       x.status='生成中';x.retryAt=0;if(!isYoukou(p))free--
     }
     if(query)slots.begin(x)
     polled.set(x,++order)
     if(x.status==='生成中'||runningHD(x))void processOne(p,i).catch(e=>console.warn('剧情查询失败',msg(e)))
   }
   for(const {x,p,i} of all){
     if(free<=0||workersFull()||c.busy?.())break
     if(isYoukou(p))continue
     if(x.status!=='排队'||pending.has(p.id)||['已暂停','已取消'].includes(p.phase)||uncertain(p))continue
     const count=used.get(p.provider)||0
     if(count>=2)continue
     used.set(p.provider,count+1);free--
     void processOne(p,i).catch(e=>console.warn('剧情任务存储失败',msg(e)))
   }
   fillLA()
 }
 if(!c.mock)setInterval(()=>{try{tick()}catch(e){console.warn('剧情队列暂停',msg(e))}},8000).unref()
 const owns=(owner,id)=>asset.test(id)&&db.files[id]?.owner===owner
 const posters=new Map()
 const pendingPosters=new Map(),posterWaiters=[]
 let rendering=0
 async function poster(id,res){
   check(/\.(mp4|mov|jpg|png|webp)$/.test(id),'该文件没有封面')
   const key=id
   let frame=posters.get(key)
   if(!frame){
     if(!pendingPosters.has(key)){
       check(posterWaiters.length<32,'封面加载繁忙，请重试')
       pendingPosters.set(key,renderPoster(id).finally(()=>pendingPosters.delete(key)))
     }
     frame=await pendingPosters.get(key)
   }
   res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'})
   res.end(frame)
 }
 async function renderPoster(id){
     if(rendering>=2)await new Promise(resolve=>posterWaiters.push(resolve))
     else rendering++
     try{
       const video=/\.(mp4|mov)$/.test(id)
       const {stdout}=await runPoster(process.env.DRAMA_FFMPEG||'ffmpeg',[
         '-nostdin','-v','error','-threads','1','-filter_threads','1','-protocol_whitelist','file,pipe',
         '-f',video?'mov':'image2pipe',...(video?['-ss','0.3']:[]),'-i',path(id),'-frames:v','1','-an',
         '-vf','scale=480:480:force_original_aspect_ratio=decrease','-threads','1','-c:v','mjpeg','-f','image2pipe','pipe:1'
       ],{timeout:10000,maxBuffer:512*1024,encoding:'buffer'})
       check(stdout.length,'缺少封面')
       if(posters.size>=40)posters.delete(posters.keys().next().value)
       posters.set(id,stdout)
       return stdout
     }catch{throw Error('封面暂不可用')}finally{
       const next=posterWaiters.shift()
       if(next)next()
       else rendering--
     }
 }
 function history(owner,list){
   const usage=new Map()
   const add=(p,id,role)=>{if(id&&!usage.has(id))usage.set(id,{role,product:p.product,created:p.created})}
   for(const p of list){
     add(p,p.source,'原片');add(p,p.productImage,'正面');add(p,p.views?.side,'侧面');add(p,p.views?.back,'背面');add(p,p.views?.detail,'细节')
     add(p,p.scene,'场景');add(p,p.track,'配乐')
     for(const a of p.actors){add(p,a.image,'造型 · '+a.name);add(p,a.voice,'音色 · '+a.name)}
     for(const a of p.bindings||[])if(a.mode==='upload')add(p,a.voice,'音色 · '+a.name)
   }
   return Object.entries(db.files).reverse().flatMap(([id,f])=>{
     if(f.owner!==owner||!f.hash||f.sample||!asset.test(id))return []
     const u=usage.get(id),expires=f.importedAt?f.importedAt+86400000:0
     if(expires&&expires<=Date.now())return []
     const type=/\.(mov|mp4)$/.test(id)?'video':/\.(wav|mp3|m4a)$/.test(id)?'audio':'image'
     return [{id,type,name:f.title||u?.product||'历史素材 '+id.slice(0,6),role:u?.role||'',product:u?.product||'',time:f.uploaded||f.importedAt||u?.created||0,expires}]
   }).sort((a,b)=>b.time-a.time)
 }
 const preview=(res,id)=>{
   const file=path(id)
   res.writeHead(200,{'Content-Length':statSync(file).size,'Content-Type':({jpg:'image/jpeg',png:'image/png',webp:'image/webp',wav:'audio/wav',mp3:'audio/mpeg',m4a:'audio/mp4',mp4:'video/mp4',mov:'video/quicktime'})[id.split('.')[1]],'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'})
   createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 }
 function handle(req,res,url){return meter.run(null,()=>request(req,res,url))}
 async function request(req,res,url){
  const op=url.pathname.slice('/api/drama/'.length)
  let subject,body
  const json=(o,code=200)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(o))}
  try{
    if(op.startsWith('out/')){
      const token=pins.get(op.slice(4));check(token?.expires>Date.now()&&['GET','HEAD'].includes(req.method),'链接过期');return preview(res,token.id)
    }
    if(op==='reconnect-worker.js'&&req.method==='GET'){
      const load=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
      res.writeHead(200,{'Content-Type':'application/javascript;charset=utf-8','Cache-Control':'no-cache'})
      return res.end('const RECOVERY_HTML='+JSON.stringify(load('reconnect.html'))+';\n'+load('reconnect-worker.js'))
    }
    if(!op&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(new URL('./index.html',import.meta.url)));return}
    if(op.startsWith('stream/')&&['GET','HEAD'].includes(req.method)){
      const t=streams.get(op.slice(7))
      if(!t||t.expires<=Date.now()||t.session!==sha(req.headers.cookie||'')||!owns(t.owner,t.id))return json({error:'预览已失效，请重新打开'},403)
      return streamMedia(req,res,t.id)
    }
    const device=req.headers['x-drama-device']
    check(/^[a-f0-9]{32}$/.test(device),'请绑定本机轻剪')
    const owner=sha(device)
    const list=db.projects.filter(p=>p.owner===owner)
    if(op==='monitor'&&req.method==='GET'){
      const id=url.searchParams.get('id')
      if(id!==null)check(id&&list.some(x=>x.id===id),'项目不存在')
      return json(flow.report(owner,list,url.searchParams.get('days')==='30'?30:7,id))
    }
    if(['upload','import-link','new'].includes(op))subject={owner}
    if(op==='stream-link'&&req.method==='GET'){
      const id=url.searchParams.get('id')
      check(owns(owner,id)&&streamTypes[id.split('.')[1]],'媒体不可用')
      const now=Date.now(),key=uid()
      for(const [k,t] of streams)if(t.expires<=now)streams.delete(k)
      if(streams.size>=512)streams.delete(streams.keys().next().value)
      streams.set(key,{id,owner,session:sha(req.headers.cookie||''),expires:now+900000})
      return json({url:'/api/drama/stream/'+key})
    }
    if(op==='bill'&&req.method==='GET'){
      const project=list.find(x=>x.id===url.searchParams.get('id'))
      check(project,'项目不存在')
      return json(billFor(project))
    }
    if(op==='history'&&req.method==='GET')return json(history(owner,list))
    if(op==='poster'&&req.method==='GET'){
      const id=url.searchParams.get('id')
      check(owns(owner,id),'素材不可用')
      return await poster(id,res)
    }
    if(op==='fast'&&req.method==='GET'){
      const id=url.searchParams.get('id')
      check(owns(owner,id),'文件不可用')
      const eligible=list.some(p=>p.clips?.some(x=>x.versions?.some(v=>v.id===id&&canTransfer(p,v))))
      return json(eligible?await transfer.link(id):{})
    }
    if(op==='file'){const id=url.searchParams.get('id');check(owns(owner,id),'文件不可用');return preview(res,id)}
    if(op==='list')return json(list.map(p=>({...projectView(p),generationLimit:isYoukou(p)?activeLimit:undefined,clips:p.clips?.map(x=>{
      const v=x.versions[x.selected]
      const canDub=!!(!p.cleaned&&v?.group&&!v.dubbed&&voiceRoute({...p,uniformNarrator:true,dubMixed:true},v.group))
      const patchPlan=!p.cleaned&&x.status==='已完成'&&v&&!v.dubbed?planSpeechPatch(p,v):null
      const canPatchSpeech=patchPlan?{mode:patchPlan.mode,changedRows:patchPlan.changedRows,totalRows:patchPlan.totalRows}:null
      return {...deliveryPreview(p,x),canDub,canPatchSpeech}
    }),book:undefined,bill:billFor(p),lipFixes:p.quality&&p.phase==='待审稿'&&p.plan?lipFixes(p.plan):undefined,angleIssues:p.phase==='待审稿'?p.plan?.groups.map(g=>conflict(p,g)):undefined,dramaVoices:undefined,enrolling:undefined,serverNow:Date.now(),currentStep:stepFor(p,stages.get(p.id)),stage:stages.get(p.id),working:pending.has(p.id),delivery:p.delivery?{state:p.delivery.state,result:p.delivery.result}:null})))
    check(req.method==='POST','不支持的请求')
    if(op==='upload'){
      reserve()
      check(/^(jpg|png|webp|mp4|m4a|mov|wav|mp3)$/.test(url.searchParams.get('ext')),'不支持该素材格式');const id=uid()+'.'+url.searchParams.get('ext')
      const file=path(id)
      try{
        const h=createHash('sha256')
        const cap=limited(id.endsWith('.mp4')||id.endsWith('.mov')?180e6:15e6)
        cap.on('data',b=>h.update(b))
        await pipeline(req,cap,createWriteStream(file,{flags:'wx'}))
        const fd=await import('node:fs/promises').then(fs=>fs.open(file))
        const header=Buffer.alloc(24)
        try{await fd.read(header)}finally{await fd.close()}
        const kind=id.split('.')[1]
        const sig=header.toString('hex'),tag=header.toString('latin1')
        check(({jpg:sig.startsWith('ffd8ff'),png:sig.startsWith('89504e470d0a1a0a'),webp:tag.slice(8,12)==='WEBP',mp3:tag.startsWith('ID3')||sig.startsWith('ff'),wav:tag.slice(8,12)==='WAVE'})[kind]??tag.slice(4,8)==='ftyp','素材格式与扩展名不符')
        let title=''
        try{title=cleanName(decodeURIComponent(req.headers['x-drama-name']||''))}catch{}
        const hash=h.digest('hex')
        const old=Object.keys(db.files).find(k=>owns(owner,k)&&db.files[k].hash===hash)
        if(old){
          rmSync(file)
          delete db.files[old].importedAt
          db.files[old].uploaded=Date.now();db.files[old].title||=title;save()
          return json({id:old})
        }
        db.files[id]={owner,hash,title,uploaded:Date.now()};save();return json({id})
      }catch(e){rmSync(file,{force:true});throw e}
    }
    let size=0,chunks=[]
    for await(const b of req){size+=b.length;check(size<500000,'请求过大');chunks.push(b)}
    const b=JSON.parse(Buffer.concat(chunks).toString()||'{}')
    if(op==='import-link'){
      reserve()
      check(!imports.has(owner)&&imports.size<2,'已有视频正在载入，请稍后重试')
      const id=uid()+'.mp4',file=path(id)
      const cancel=new AbortController()
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'})
      const emit=item=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(item)+'\n')}
      const progress=message=>emit({type:'progress',message})
      const heartbeat=setInterval(()=>emit({type:'ping'}),10000)
      res.once('close',()=>cancel.abort())
      imports.add(owner)
      try{
        const {hash,...info}=await importShare({text:b.text,root:c.root,file,signal:cancel.signal,progress,
          resolve:c.mock?.resolveShare,open:c.mock?.openMedia})
        cancel.signal.throwIfAborted()
        const old=Object.keys(db.files).find(k=>owns(owner,k)&&/\.(mp4|mov)$/.test(k)&&db.files[k].hash===hash&&existsSync(path(k)))
        if(old)rmSync(file,{force:true})
        else db.files[id]={owner,hash,title:cleanName(info.title),importedAt:Date.now()}
        if(old&&db.files[old].importedAt)db.files[old].importedAt=Date.now()
        save()
        emit({type:'done',id:old||id,...info})
      }catch(e){
        delete db.files[id];rmSync(file,{force:true})
        flow.action(subject,op,null,e)
        emit({type:'error',message:msg(e)})
      }finally{
        clearInterval(heartbeat);imports.delete(owner)
        if(!res.destroyed&&!res.writableEnded)res.end()
      }
      return
    }
    async function measure(id){
      check(owns(owner,id)&&!db.files[id].sample&&/\.(mp3|m4a|wav)$/.test(id),'请上传有效的参考音频')
      const length=await probe(path(id))
      check(length>=1&&length<=15,'参考音频应在1–15秒')
      return length
    }
    if(op==='new'){
      reserve()
      b.res??=b.provider==='h3'?'768p':'480p'
      if(b.provider==='h3')check(['768p','1080p'].includes(b.res),'H3 仅支持 768P 和 1080P')
      check(b.provider!=='sdxx'||b.res==='480p','SD 2.6 Flash XX 仅支持 480P 增强')
      check(b.provider!=='la'||b.res==='480p','LA 仅允许 480P 生成后增强至 1080P')
      check(b.res!=='480p'||c.mock||c.keys?.mediakitApiKey,'480P 自动增强需配置 MEDIAKIT_API_KEY')
      if(!c.mock){
        check(c.base?.startsWith('https://'),'请先配置平台 PUBLIC_BASE_URL')
        check(c.keys?.arkApiKey && c.keys.deepseekApiKey,'缺少豆包或 DeepSeek 配置，未提交分析')
        check(b.kind!=='video'||c.keys.mediakitApiKey,'缺少人声分离配置')
        check(!(b.art||b.kind==='video'&&['auto','free'].includes(b.roomMode))||c.keys.gptImageApiKey,'缺少参考图生成配置')
        if(!isYoukou(b))check(({relay:c.keys.gptImageApiKey,wan:c.keys.dashscopeApiKey,seed:c.keys.seedanceApiKey})[b.provider],'所选视频渠道未配置')
      }
      check(b.product?.trim()&&owns(owner,b.productImage),'缺少商品或图片')
      check(['video','idea','text'].includes(b.kind)&&['wan','seed','relay','la','h3','sdxx'].includes(b.provider)&&['9:16','16:9'].includes(b.ratio)&&(b.provider==='h3'||['480p','720p','1080p'].includes(b.res))&&!(b.provider==='seed'&&b.res==='1080p'),'设置错误')
      check(b.kind==='video'?owns(owner,b.source):b.text?.trim(),b.kind==='video'?'原片不存在或已过期，请清除后重新解析或上传':'缺少稿件')
      check(['none','source','custom'].includes(b.bgm)&&(b.bgm!=='custom'||owns(owner,b.track)),'请选择配乐')
      check(!b.scene||owns(owner,b.scene),'场景图片不存在')
      const views=b.views===undefined?{}:b.views
      check(views&&typeof views==='object'&&!Array.isArray(views),'商品角度格式错误')
      const seenImages=new Set([b.productImage])
      for(const [key,id] of Object.entries(views)){
        check(['side','back','detail'].includes(key)&&typeof id==='string'&&/\.(jpg|png|webp)$/.test(id)&&owns(owner,id),'商品参考图无效或不可用')
        check(!seenImages.has(id),'不同角度不能复用同一张商品图')
        seenImages.add(id)
      }
      const actors=[]
      check(/\.(jpg|png|webp)$/.test(b.productImage)&&(!b.scene||/\.(jpg|png|webp)$/.test(b.scene)),'请提供商品或场景图片')
      for(const a of b.actors||[]){
        check(/\.(jpg|png|webp)$/.test(a.image)&&a.name?.trim()&&owns(owner,a.image)&&(!a.voice||owns(owner,a.voice))&&actors.length<3&&!actors.some(x=>x.name===a.name),'演员信息无效')
        const voiceMode=a.voiceMode??(a.voice?'upload':'free')
        check(['source','upload','free'].includes(voiceMode),'音色来源无效')
        const voice=voiceMode==='upload'?a.voice:undefined
        const length=voiceMode==='upload'?await measure(voice):0
        if(b.provider==='h3'&&voice)check(length>=2,'H3 参考音频每段至少 2 秒')
        actors.push({name:a.name,image:a.image,voiceMode,voice,length})
      }
      const p={book:{items:[]},visualCheck:b.quality===true&&b.visualCheck===true,quality:b.quality===true,repair:b.quality===true&&b.repair===true,postEnhance:c.postEnhance===true,owner,id:uid(),actors,views,rev:0,rows:[],created:Date.now(),timing:{steps:[]}}
      for(const key of ['product','category','productImage','facts','tip','kind','scene','bgm','provider','ratio','res'])p[key]=String(b[key]||'')
      if(p.kind==='video'&&p.quality&&['frame','auto','manual','free'].includes(b.roomMode)){
        p.roomMode=b.roomMode;p.cleanFrames=b.roomMode==='frame'&&b.cleanFrames===true;p.retryFrame=p.cleanFrames&&b.retryFrame===true
        if(p.roomMode==='free')p.scene=''
        if(p.roomMode==='manual')check(p.scene,'请上传指定的主场景图片')
      }
      p.musicLevel=b.musicLevel??'match'
      check(['match','strong','soft'].includes(p.musicLevel),'请选择背景音乐强度')
      p.speechFlow=p.quality&&p.kind==='video'
      p.keepEffects=p.speechFlow&&b.keepEffects===true
      p.director=p.speechFlow&&p.visualCheck&&b.director===true
      // The video-transfer form explicitly sends smartTransfer even when minimal edits are off.
      if(p.speechFlow&&typeof b.smartTransfer==='boolean')p.autoTransfer=true
      if(p.speechFlow&&(b.smartTransfer===true||b.sourceCast===true)){
        p.smartTransfer=b.smartTransfer===true
        p.sourceCast=b.sourceCast===true&&!actors.length&&!b.art
        p.autoDescription=p.sourceCast&&b.auto===true&&b.useDescription===true
        if(p.sourceCast)check(b.portraitConsent===true,'请确认原片人物形象可用于本次生成')
      }
      if(p.speechFlow&&b.narratorOnly===true){
        check(b.soloTalk!==true,'单人连续口播和全片纯旁白不能同时开启')
        p.narratorOnly=true
      }
      if(p.speechFlow&&b.soloTalk===true){
        check(actors.length<=1&&actors[0]?.name!=='旁白','单人连续口播请只指定一位主讲人')
        p.solo=actors[0]?.name||'主讲人'
      }
      p.defaultVoice=!actors.length&&b.defaultVoice==='source'?'source':'free'
      p.extract=p.defaultVoice==='source'||actors.some(a=>a.voiceMode==='source')
      if(isYoukou(p)&&!c.mock){
        const plannedImages=1+Object.keys(views).length+actors.length+Number(Boolean(p.scene||['frame','auto','free'].includes(p.roomMode)))
        const plannedAudios=Number(Boolean(p.extract||actors.some(a=>a.voice)))
        const fields=await ops[p.provider].ready({res:p.res,ratio:p.ratio,images:plannedImages,audios:plannedAudios})
        if(p.kind==='video'||p.provider==='h3'){
          const d=fields.duration_seconds??fields.seconds
          const values=d?.values??d?.enum??d?.allowed_values
          const allowed=Array.from({length:29},(_,i)=>i+2).filter(n=>Array.isArray(values)?values.some(v=>Number(v)===n):n>=(d?.min??4)&&n<=(d?.max??15))
          .filter(n=>p.provider!=='sdxx'||n>=4)
          .filter(n=>p.provider!=='h3'||(n>=4&&n<=15))
          check(allowed.some(n=>n>=4),'所选模型没有可用的主线时长')
          p.adaptive=p.kind==='video';p.allowedSeconds=allowed;p.segmentMax=Math.max(...allowed)
        }
      }
      check(!p.extract||(p.kind==='video'&&b.voiceConsent===true),'提取音色需要参考视频和声音使用授权确认')
      if(p.extract)p.voiceConsent=true
      p.uniformNarrator=!!(p.speechFlow&&p.extract&&p.voiceConsent&&(b.uniformNarrator===true||p.narratorOnly===true))
      p.dubMixed=p.uniformNarrator&&b.dubMixed===true
      if(b.kind==='video'){check(/\.(mov|mp4)$/.test(b.source),'原片格式异常');p.source=b.source;p.sourceTitle=db.files[b.source].title||''}
      if(b.kind==='text')p.rows=b.text.split(/\n+/).filter(s=>s.trim()).map(text=>({text}))
      if(b.kind==='idea')p.idea=b.text
      if(b.bgm==='custom')p.track=b.track
      p.limit=Number(b.limit||120);check(Number.isInteger(p.limit)&&p.limit>=4&&p.limit<=360,'预算秒数不合法')
      if(b.art===true)p.art={};p.auto=b.auto===true;p.sub=b.sub!==false
      if(p.source)delete db.files[p.source].importedAt
      db.projects.unshift(p);launch(p);return json({id:p.id})
    }
    if(op==='claim'){
      const untilOf=item=>Math.max(item.delivery?.until||0,leases.get(item.id)||0)
      if(list.some(item=>item.delivery?.state==='合成中'&&untilOf(item)>Date.now()))return json({})
      const p=list.find(p=>(!p.delivery?.inserts?.length||b.overlayVersion===1)&&(p.delivery?.state==='等待轻剪'||p.delivery?.state==='合成中'&&untilOf(p)<Date.now()))
      // Older clients still receive the exact same claim response.
      const display=item=>({product:String(item.product||'').slice(0,60),elapsed:Math.max(0,Date.now()-(item.created||Date.now()))})
      if(!p){
        if(b.progressVersion!==1)return json({})
        const item=list.find(x=>x.phase==='分析中'||x.phase==='分段生成'&&!stepFor(x).startsWith('等待'))
        if(!item)return json({})
        const clips=item.clips||[]
        return json({progress:{...display(item),step:stepFor(item,stages.get(item.id)),total:clips.length,done:clips.filter(x=>x.status==='已完成').length}})
      }
      const until=Date.now()+90000
      flow.record(p,p.delivery.state==='合成中'?'轻剪重新接单':'轻剪接单','开始')
      Object.assign(p.delivery,{state:'合成中',lease:uid(),until})
      leases.set(p.id,until)
      p.timing??={steps:[],partial:true}
      p.phase='合成中';save();return json({id:p.id,...p.delivery,...(b.progressVersion===1?{progress:display(p)}:{})})
    }
    const p=list.find(x=>x.id===b.id);check(p,'项目不存在')
    subject=p;body=b
    meter.bind(p)
    const d=p.delivery
    if(['beat','finish'].includes(op)){
      check(d&&d.state==='合成中'&&d.job===b.job&&d.lease===b.lease,'任务已失效')
      const until=Date.now()+90000
      d.until=until;leases.set(p.id,until)
      if(op==='finish'){
        leases.delete(p.id)
        p.timing??={steps:[],partial:true}
        for(const [field,label] of Object.entries({download:'轻剪下载',music:'轻剪配乐',encode:'轻剪编码',verify:'轻剪校验'})){
          const ms=b.timings?.[field]
          if(Number.isSafeInteger(ms)&&ms>=0&&ms<=3600000)flow.record(p,label,'完成',{ms})
        }
        flow.record(p,'轻剪合成',b.error?'异常':'完成',{},b.error)
        d.state=p.phase=b.error?'合成失败':'已交付'
        if(!b.error)d.finishedAt=Date.now()
        d.result=String(b.error||b.name||('剧情-'+d.job+'.mp4')).slice(0,180)
        rememberOutput(p)
        save()
      }
      return json({ok:true})
    }
    check(!reviewing.has(p.id),'正在核对分镜，请稍候')
    check(!pending.has(p.id),'后台正在处理「'+(stages.get(p.id)||'当前任务')+'」，请稍候')
    check(d?.state!=='合成中','轻剪正在合成视频，请稍候')
    check(b.rev===p.rev,'页面状态已更新，请刷新后重试')
    check(d?.state!=='等待轻剪','已自动排队，请等轻剪完成后再修改')
    const i=b.index,x=p.clips?.[i]
    const requestHash=['save','redo','generate'].includes(op)?signature([op,{...b,approval:undefined}]):null
    if(op==='suggestEdits'){
      check(p.plan&&p.clips,'尚未生成分镜')
      const review=b.key?activeReview(p,b.key):null
      const plan=review?.plan||validate(p,b.plan,true)
      check(plan.groups.length===p.clips.length,'分镜结构已变化')
      const redo=b.redo
      if(redo!=null)check(Number.isInteger(redo)&&['已完成','失败','待核对'].includes(p.clips[redo]?.status),'不能重做该段')
      const rev=p.rev
      reviewing.add(p.id)
      try{
        const edits=await suggestEdits(p,plan,ops,review?.issues||[],b.only,redo)
        check(rev===p.rev,'项目已更新，请刷新后重试')
        return json({edits})
      }finally{reviewing.delete(p.id)}
    }
    if((op==='bind'||op==='confirmFailed')&&x&&recover(p,x)){
      save();throw Error('已找到原任务，正在查询，请刷新')
    }
    if(op==='still'){
      check(p.kind==='video'&&p.source&&(p.rooms||p.sourceCast)&&p.phase==='待审稿'&&p.clips.every(c=>c.status==='待生成'),'请在生成视频前选择原片截图')
      check(Number.isFinite(b.time)&&b.time>=0&&b.time<p.duration,'截图时间超出原片')
      check(!taking.has(owner)&&taking.size<2,'正在截图，请稍后再试')
      taking.add(owner)
      try{
        const jpg=await still(p.source,b.time,path).catch(()=>null)
        check(jpg,'无法读取此帧，请更换时间')
        res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private,no-store'})
        return res.end(jpg)
      }finally{taking.delete(owner)}
    }
    if(op==='room'){
      const r=Number.isInteger(b.roomIndex)&&p.rooms?.[b.roomIndex]
      check(r&&(['待审稿','已交付'].includes(p.phase)||p.clips?.every(c=>['已完成','待核对','失败','待生成'].includes(c.status)))&&p.phase!=='等待轻剪','请在任务空闲时处理场景')
      if(b.clean||b.recheck){
        check((!r.skip||r.pendingImage||r.cleanup)&&(!r.image||r.audited!==r.image),'场景无需再次处理')
        check(r.image||r.pendingImage||r.cleanup||p.roomMode==='frame','没有待检查的场景')
        if(b.clean)check(b.confirmed===true,'请确认修复费用')
        queue(p,async()=>{
          try{
            if(r.cleanup)await cleanRoom(p,r)
            else if(!r.image&&!r.pendingImage)await makeRoom(p,r)
            else await verifyRoom(p,r,b.clean===true,!!r.masked||/已打码/.test(r.message||''))
          }catch(e){r.error=msg(e)}
        })
      }else if(b.file){
        check(owns(owner,b.file)&&/\.(jpg|webp|png)$/.test(b.file),'请上传本设备的场景图片')
        const direct=Number.isFinite(b.frameAt)&&b.frameAt>=0&&b.frameAt<p.duration
        Object.assign(r,{image:b.file,reused:false,manual:true,generated:false,frameAt:direct?b.frameAt:null,message:direct?'原片截图 · '+b.frameAt+' 秒'+(b.masked?' · 已打码':''):'手动替换',skip:false})
        delete r.error;delete r.warning;delete r.cleanup;delete r.pendingImage;delete r.sampleCount;delete r.repairCount;delete r.rankNote;delete r.firstCleanup
        r.masked=!!b.masked
        queue(p,async()=>{try{await verifyRoom(p,r,false,r.masked)}catch(e){r.error=msg(e)}})
      }else if(b.skip===true){
        delete r.pendingImage;delete r.cleanup;delete r.warning;delete r.masked
        delete r.image;delete r.error;delete r.frameAt;delete r.reused
        Object.assign(r,{manual:false,generated:false,skip:true,message:'仅按分镜描述'})
      }else{
        check(['auto','free'].includes(p.roomMode),'请从原片取图或上传替换')
        check(p.roomMode!=='auto'||r.times.length,'请上传该地点的参考图')
        if(b.resume)check(r.job?.remote&&!r.job.id,'无可恢复的场景任务')
        else{check(b.confirmed===true,'请确认单张生成费用');delete r.job}
        queue(p,async()=>{
          try{await makeRoom(p,r)}catch(e){r.error=msg(e)}
        })
      }
      if(!p.roomReview&&!pending.has(p.id)&&p.plan.groups.every(g=>p.rooms.some(r=>r.id===g.room&&(r.image||r.skip))))
        p.plan.warnings=p.plan.warnings.filter(s=>!s.startsWith('请核对场景库'))
      delete p.reviewHash;p.auto=false
    }else if(op==='halt'&&p.clips?.some(x=>x.status==='排队')){
      hold(p)
    }else if(op==='cancel'&&!['已交付','已取消','合成中'].includes(p.phase)){
      p.auto=false;delete p.autoCompose;p.delivery=null;leases.delete(p.id);p.error=''
      for(const x of p.clips||[]){
        if(x.status==='排队'){x.status=x.versions.length?'失败':'待生成';x.issue='任务已取消'}
      }
      p.phase='已取消';p.cancelledAt=Date.now()
      flow.record(p,'取消任务','完成')
    }else if(op==='retryAnalysis'&&p.phase==='分析中断')launch(p)
    else if(op==='undoSpeaker'&&p.speakerUndo){
      check(p.clips.every(c=>c.status==='待生成'&&!c.versions.length),'已提交生成，无法撤销')
      const prev=p.speakerUndo
      const plan=structuredClone(p.plan)
      for(const [i,g] of plan.groups.entries())for(const [j,s] of g.shots.entries()){
        const old=prev.speakers[i]?.[j]
        check(old,'分镜结构发生变化，无法撤销')
        s.speaker=old.speaker;s.offscreen=old.offscreen
      }
      p.plan=validate(p,plan,true)
      p.bindings=prev.bindings;p.solo=prev.solo;p.narratorOnly=prev.narratorOnly;p.speakerReview=prev.review
      delete p.speakerUndo;delete p.reviewHash;p.auto=false
    }
    else if(op==='save'&&p.plan){
      check(p.clips.some(x=>x.status==='待生成'),'已生成段请使用单段重做')
      const merge=b.merge?mergeRoles(p,b.plan,b.merge):null
      const staged=withPhotos(p,b.photos,owns)
      const draft=validate(staged,b.plan,true)
      let mergedBindings=p.bindings?.filter(x=>!merge?.removed.includes(x.name))
      if(merge?.narratorOnly){
        const existing=p.bindings?.find(x=>x.name==='旁白')||p.bindings?.find(x=>x.mode==='source'&&x.voice)||p.bindings?.[0]
        const firstSample=p.samples?.[0]
        mergedBindings=[existing?{...existing,name:'旁白'}:firstSample?{name:'旁白',mode:'source',voice:firstSample.voice,length:firstSample.length}:{name:'旁白',mode:'free',length:0}]
      }
      const scope=merge?{...staged,bindings:mergedBindings,solo:merge.solo,narratorOnly:!!merge.narratorOnly,uniformNarrator:merge.narratorOnly?!!(p.extract&&p.voiceConsent):p.uniformNarrator}:staged
      if(merge)check(!scope.bindings?.length||b.bindings,'请确认保留的角色音色')
      check(draft.groups.length===p.clips.length,'分组数量变化')
      check(p.clips.every((x,i)=>x.status==='待生成'||JSON.stringify(draft.groups[i])===JSON.stringify(p.plan.groups[i])),'已生成段有改动，请选择该段重做，或先刷新')
      let bindings
      if(b.bindings){
        const rev=p.rev
        bindings=await revisedVoices(scope,b.bindings,measure)
        check(rev===p.rev&&!reviewing.has(p.id)&&!pending.has(p.id),'项目已更新，请刷新')
        if(!merge&&!b.photos)for(const [i,g] of draft.groups.entries())if(p.clips[i].status==='待生成')prepare({...scope,bindings},g,{draftOnly:true})
      }
      if(p.speechFlow&&bindings)for(const [j,old] of scope.bindings.entries()){
        if(old.voice===bindings[j].voice&&old.mode===bindings[j].mode)continue
        check(!p.plan.groups.some((g,k)=>p.clips[k].status!=='待生成'&&g.shots.some(s=>s.text&&s.speaker===old.name)),old.name+'已有生成段，不能中途更换参考音色')
      }
      if(merge||b.photos){
        for(const g of draft.groups)prepare({...scope,bindings:bindings??scope.bindings,plan:draft},g,{draftOnly:true})
      }
      const hash=await audit(p,draft,scope,requestHash,b.approval)
      if(merge){
        p.speakerUndo={speakers:p.plan.groups.map(g=>g.shots.map(({speaker,offscreen})=>({speaker,offscreen}))),bindings:p.bindings,solo:p.solo,narratorOnly:p.narratorOnly,review:p.speakerReview}
        p.solo=merge.solo;p.narratorOnly=!!merge.narratorOnly
        if(merge.narratorOnly&&p.extract&&p.voiceConsent)p.uniformNarrator=true
        p.bindings=scope.bindings;delete p.speakerReview;p.auto=false
      }
      if(b.photos){
        if(JSON.stringify(productRefs(p))!==JSON.stringify(productRefs(staged)))delete p.productView
        p.views=staged.views;p.actors=staged.actors;p.auto=false
        if(p.sourceCast&&speaking(draft).every(n=>n==='旁白'||p.actors.some(a=>a.name===n&&a.image))){
          setPortraitFallback(p,[])
          if(p.error?.includes('人物照')||p.error?.includes('原片取帧'))p.error=''
        }
      }
      if(bindings)p.bindings=bindings
      p.plan=draft;p.reviewHash=hash
    }else if(op==='retryPortrait'){
      check(p.sourceCast&&p.source&&p.phase==='待审稿'&&b.confirmed===true&&p.clips?.every(x=>x.status==='待生成'&&!x.versions.length),'只能在原片造型项目首次生成前补选')
      p.auto=false
      queue(p,async()=>{await fillPortraits(p,true)})
    }else if(op==='repairProduct'){
      check(b.confirmed===true&&p.kind==='video'&&p.quality&&p.phase==='待审稿'&&p.clips?.length&&p.clips.every(x=>x.status==='待生成'&&!x.versions.length),'仅限未生成的待审项目')
      p.auto=false
      queue(p,async()=>{
        try{await repairProduct(p)}
        catch(e){p.productCheck={failed:true,reason:e.message?.includes('商品文案未通过核对')?msg(e):''};throw e}
      })
    }else if(op==='quoteCopy'){
      check(p.phase==='待审稿'&&p.clips?.every(x=>x.status==='待生成'&&!x.versions.length),'项目状态已改变，请刷新')
      const plan=approvedCopy(p,b.lines,360)
      return json({segments:plan.groups.length,seconds:plan.billable??plan.duration,duration:plan.duration,manualKey:manualProductKey(p,plan)})
    }else if(op==='approveCopy'){
      check(b.confirmed===true&&p.quality&&p.phase==='待审稿'&&p.clips?.length&&p.clips.every(x=>x.status==='待生成'&&!x.versions.length),'请在首次生成前确认文案')
      const draft=approvedCopy(p,b.lines,b.cap)
      const manual=b.manualProduct===true
      if(manual)check(b.manualKey&&b.manualKey===manualProductKey(p,draft),'文案或项目状态已变化，请重新确认当前文案')
      const photos=b.portraits
      if(photos){
        check(p.sourceCast&&Array.isArray(photos)&&photos.length>0&&photos.length<=3&&new Set(photos.map(a=>a.name)).size===photos.length&&photos.every(a=>!p.actors.some(old=>old.name===a.name&&old.image)),'只能补选缺失的人物照')
      }
      const staged=photos?withPhotos(p,{actors:photos},owns):p
      const missing=p.sourceCast?speaking(draft).filter(n=>n!=='旁白'&&!staged.actors.some(a=>a.name===n&&a.image)):[]
      enforceSolo(staged,draft)
      if(photos){p.actors=staged.actors;delete p.reviewHash}
      const priorLines=p.plan.groups.flatMap(g=>g.shots.filter(s=>s.text).map(s=>s.text))
      p.confirmedEdits=b.lines.map(s=>s.trim()).filter((s,i)=>s!==priorLines[i]||p.confirmedEdits?.includes(s))
      p.allowSpeechRedo=b.allowOneRedo===true&&b.allowSpeechRedo===true
      p.redoSeconds=(p.director||p.allowSpeechRedo)&&b.allowOneRedo===true&&isYoukou(p)?Math.min(15,Math.max(...draft.groups.map(g=>g.seconds))):0
      if(draft.groups.length!==p.clips.length)flow.record(p,'分镜自动拆段','完成',{changes:draft.groups.length-p.clips.length,segments:draft.groups.length})
      if(manual)flow.record(p,'文案手动放行','人工操作')
      installDraft(p,draft);p.auto=false
      if(p.kind==='video')p.autoTransfer=true
      queue(p,async()=>{
        if(manual){
          p.productCheck={key:copyKey(p,draft),manual:true,confirmedAt:Date.now()}
          p.plan.warnings=p.plan.warnings.filter(x=>!/^商品转移未完成|^请核对标记的衔接句|^未可靠定位商品/.test(x))
        }else if(needsProductCheck(p)){
          if(p.productCheck?.key!==copyKey(p,draft))stage(p,'核对已确认文案中的商品')
          try{await verifyTransfer(p,draft,ops)}catch(e){p.productCheck={failed:true,reason:e.message?.includes('商品文案未通过核对')?msg(e):''};throw e}
        }
        if(p.sourceCast){
          // Never repeat a failed portrait lookup on every approval. Old clients
          // must explicitly opt in before a missing photo becomes text-only.
          if(missing.length&&b.useDescription!==true){
            if(!p.portraitIssue)await fillPortraits(p,true)
            check(!p.portraitIssue,p.portraitIssue+'。文案已保存。可使用人物描述继续，或手动选图。')
          }
          setPortraitFallback(p,b.useDescription===true?missing:[])
        }
        stage(p,'检查场景与人物')
        if(p.roomMode){
          const used=p.rooms.filter(r=>draft.groups.some(g=>g.room===r.id)&&!r.skip)
          for(const r of used){
            if(r.image&&r.audited===r.image&&!r.warning)continue
            try{
              if(r.cleanup)await cleanRoom(p,r)
              else if(r.image||r.pendingImage)await verifyRoom(p,r,false,r.masked||/已打码/.test(r.message||''))
              else if(p.roomMode==='frame')await makeRoom(p,r)
            }catch(e){r.error=msg(e)}
            if(!r.cleanup&&r.pendingImage&&r.warning&&p.cleanFrames&&b.repairScenes===true&&reserveCleanup(p,r)){
              stage(p,'局部修复场景 · '+r.name)
              try{await cleanRoom(p,r)}catch(e){r.error=msg(e)}
            }
            if(p.roomMode==='frame'&&!r.manual&&(!r.image||r.audited!==r.image||r.warning)){
              flow.record(p,'场景回退','提醒',{},r.error||'仅用描述')
              useDescription(r)
              continue
            }
            check(r.image&&r.audited===r.image,'场景「'+r.name+'」'+(r.error||'需要补图')+'。请展开高级设置处理，已保存文案。')
          }
        }
        const review=p.speakerReview
        const names=speaking(draft)
        if(review&&names.includes('旁白')&&review.kind!=='separate'){
          const choice=b.narratorChoice
          const target=choice??review.name
          const binding=p.bindings?.find(v=>v.name===target)
          const auto=review.kind==='same'&&binding?.mode==='source'&&binding.voice&&p.bindings.every(v=>v.name!=='旁白'||v.mode==='source')
          // Old clients omit the choice. Uncertainty alone must not merge or block existing roles.
          if(choice==='旁白'||(choice===undefined&&!auto)){
            p.speakerReview={kind:'separate'}
          }else{
            check(typeof target==='string'&&names.includes(target)&&target!=='旁白','请在确认全片文案处选择由谁继续讲，或保留独立旁白')
            check(binding?.mode!=='pending','请在高级设置确认「'+target+'」的音色')
            const speakers=draft.groups.map(g=>g.shots.map(({speaker,offscreen})=>({speaker,offscreen})))
            const merged=mergeRoles(p,draft,{from:'旁白',target})
            p.speakerUndo={speakers,bindings:p.bindings,solo:p.solo,review}
            p.solo=merged.solo
            p.bindings=p.bindings?.filter(v=>v.name!=='旁白')
            delete p.speakerReview
          }
          draft.warnings=draft.warnings.filter(w=>w!==narratorWarning)
          delete p.reviewHash
        }
        const pendingVoice=p.bindings?.find(v=>v.mode==='pending')
        check(!pendingVoice,'请在高级设置确认「'+pendingVoice?.name+'」的音色')
        stage(p,'按确认文案核对并修正画面')
        const {plan,hash}=await alignPictures(p,ops)
        p.plan=plan;p.reviewHash=hash
        p.auto=true;p.copyRun=true
        try{enqueue(p,p.clips.map((_,i)=>i))}
        catch(e){p.auto=false;delete p.copyRun;throw e}
      })
    }else if(op==='generate'){
      check(!blocked(p),'请先核对当前项目的异常分段')
      if(p.kind==='video'&&speaking(p.plan).includes('旁白')&&speaking(p.plan).length>1&&p.clips.every(x=>x.status==='待生成'))check(b.confirmNarrator===true,'请确认独立旁白，或先合并到主讲人')
      const indices=p.clips.map((_,i)=>i).filter(i=>p.clips[i].status==='待生成').slice(0,b.trial?2:24)
      check(indices.length,'无待生成分段')
      const hash=await audit(p,p.plan,{...p,checkProductBeforeSubmit:true},requestHash,b.approval)
      check(!blocked(p)&&indices.every(j=>p.clips[j].status==='待生成'),'分段状态已变化，请刷新')
      p.reviewHash=hash;enqueue(p,indices,undefined,b.confirmNarrator===true&&speaking(p.plan).includes('旁白'))
    }else if(op==='redub'){
      check(b.confirmed===true&&!p.cleaned&&p.voiceConsent&&p.extract&&ops.repair,'请先确认旁白重配及声音授权')
      check(['分段生成','已交付','合成失败'].includes(p.phase)&&p.clips.every(y=>y.status==='已完成'&&!busy.has(y)),'请等当前任务结束后再处理')
      const todo=[]
      for(const [index,clip] of p.clips.entries()){
        if(i!=null&&i!==index)continue
        const v=clip.versions[clip.selected]
        const route=voiceRoute({...p,uniformNarrator:true,dubMixed:true},v.group)
        if(!route||v.dubbed)continue
        if(v.pendingDub)check(db.files[v.pendingDub]?.owner===p.owner&&existsSync(path(v.pendingDub)),'已保存配音缺失，请核对服务端素材')
        check(existsSync(path(v.id))&&(c.mock||existsSync(path(route.ref.voice))),'视频或原片音色已过期')
        todo.push({clip,v,route})
      }
      check(todo.length,'没有可重配的原片旁白，请检查音色绑定')
      rememberOutput(p)
      queue(p,async()=>{
        let changed=0
        for(const {clip,v,route} of todo){
          stage(p,'旁白重配')
          if(await dubNarrator(p,v.group,clip,v,route)){
            changed++
            p.delivery=null;p.phase='分段生成';p.auto=false;delete p.autoCompose;delete p.directorResult
          }
          save()
        }
        if(changed)compareCast(p)
        if(changed<todo.length)p.error='有 '+(todo.length-changed)+' 段旁白未通过重配，请查看对应分段。原版已保留。'
      })
    }else if(op==='patchSpeech'&&x){
      check(b.confirmed===true&&!p.cleaned&&p.voiceConsent&&p.extract&&ops.repair,'请先确认原声修错字及声音授权')
      check(['分段生成','已交付','合成失败'].includes(p.phase)&&x.status==='已完成'&&!busy.has(x),'请等当前分段完成后再修音')
      const v=x.versions[x.selected]
      const mode=b.mode==='full'||b.mode==='partial'?b.mode:undefined
      const plan=planSpeechPatch(p,v,{mode})
      check(plan,'当前分段字数差异过大或缺少原片音色，暂不适合原声修错字，请单段重做')
      check(existsSync(path(v.id))&&(c.mock||existsSync(path(plan.ref.voice))),'视频或原片音色已过期')
      rememberOutput(p)
      queue(p,async()=>{
        stage(p,'原声修错字')
        if(await patchSpeechClip(p,v.group,x,v,plan)){
          p.delivery=null;p.phase='分段生成';p.auto=false;delete p.autoCompose;delete p.directorResult
          compareCast(p)
        }else if(v.patchIssue)p.error='第 '+(i+1)+' 段：'+v.patchIssue
        save()
      })
    }else if(op==='redo'&&x&&['已完成','失败','待核对'].includes(x.status)){
      check(!p.cleaned,'原分段已清理，无法单独重做，本机成片仍可使用')
      check(!uncertain(p)&&!p.clips.some(stoppedHD),'请先核对原任务')
      const draft=structuredClone(p.plan)
      draft.groups[i]=b.group
      const checked=validate(p,draft,true);prepare(p,checked.groups[i])
      const hash=await audit(p,checked,{...p,checkProductBeforeSubmit:true},requestHash,b.approval)
      check(!uncertain(p)&&!p.clips.some(stoppedHD)&&['已完成','失败','待核对'].includes(x.status),'分段状态已变化，请刷新')
      p.plan=checked;p.reviewHash=hash;p.auto=false;delete p.copyRun;delete p.directorResult;enqueue(p,[i])
    }else if(op==='resumeEnhance'&&x?.enhance&&stoppedHD(x)&&!busy.has(x)){
      const job=x.enhance
      if(x.status==='增强结果未知'&&b.task){
        check(typeof b.task==='string'&&/^[a-zA-Z0-9_-]{4,160}$/.test(b.task),'请核对增强任务编号')
        job.task=b.task
      }else if(x.status!=='增强暂停'||(b.confirmed===true&&job.task)){
        check(b.confirmed===true,'请先核实增强失败或未受理')
        delete job.task
      }
      x.status=job.task?'增强中':'待增强';x.retryAt=0;x.retries=0;x.issue=''
      p.auto=false
      if(!p.clips.some(stoppedHD)&&!uncertain(p))p.phase='分段生成'
    }else if(op==='resume'&&x?.status==='查询暂停'){
      x.status='生成中'
      x.retryAt=0;x.retries=0
      if(!uncertain(p)&&!p.clips.some(stoppedHD))p.phase='分段生成'
    }
    else if(op==='confirmFailed'&&x?.status==='结果未知'&&b.confirmed===true){
      if(p.provider==='relay')ops.channel.release(x.attempt)
      x.status='失败';x.issue='已人工核对未受理，未自动重提';p.auto=false
    }else if(op==='bind'&&x?.status==='结果未知'&&typeof b.task==='string'&&(isYoukou(p)||/^[\w-]{4,150}$/.test(b.task||''))){
      if(p.provider==='relay')ops.channel.bind(x.attempt,b.task)
      x.task=isYoukou(p)?laTask(b.task):b.task;x.status='生成中'
      if(!uncertain(p)&&!p.clips.some(stoppedHD))p.phase='分段生成'
    }
    else if(op==='recheckPicture'&&x?.status==='已完成'&&p.visualCheck&&p.phase!=='等待轻剪'){
      const v=x.versions[x.selected]
      check(v&&!v.visualDone&&existsSync(path(v.id)),'该版本已检查或素材已过期')
      queue(p,async()=>{
        const old='画面抽检 · '+v.visualIssue
        const other=(v.warning||'').replace(old,'').replace(/^ · | · $/g,'').replace(' ·  · ',' · ')
        await checkPicture(p,v.group,v)
        v.warning=[other,v.visualIssue&&'画面抽检 · '+v.visualIssue].filter(Boolean).join(' · ')
        if(v.visualIssue)v.accepted=false
      })
    }
    else if(op==='inspect'&&x&&(x.status==='待核对'||p.phase==='分段生成'&&x.status==='已完成'&&deliveryReview(p,x.versions[x.selected]).silent)){
      queue(p,async()=>{await inspect(p,p.plan.groups[i],x,x.versions[x.selected]);x.status='已完成';x.issue='';compareCast(p)
        if(p.clips.every(c=>c.status==='已完成')){p.phase='分段生成';autoDeliver(p)}
      })
    }else if(op==='select'&&Number.isInteger(b.version)&&x?.versions[b.version]&&['已完成','待核对','失败'].includes(x.status)){
      if(b.accept)check(!x.versions[b.version].dubRequired||x.versions[b.version].dubbed,'请先完成旁白重配')
      if(b.accept)check(!deliveryReview(p,x.versions[b.version]).silent,'没有识别到人声，不能直接确认')
      const custom=(b.accept||b.subtitleOnly)&&b.texts!=null?subtitleRows(x.versions[b.version].rows,b.texts):null
      if(!b.subtitleOnly&&!b.accept&&x.selected!==b.version)x.userChoice=x.versions[b.version].id
      if(x.selected!==b.version)delete p.directorResult
      rememberOutput(p);x.selected=b.version;p.delivery=null;p.auto=false;delete p.autoCompose
      const v=x.versions[x.selected]
      if(b.accept||b.subtitleOnly)chooseSubtitle(v,b,custom)
      p.plan.groups[i]=structuredClone(v.group);x.ref=v.ref;x.task=v.task;x.issue=''
      p.plan=validate(p,p.plan,true)
      x.status=v.rows?'已完成':'待核对';p.phase='分段生成';p.error='';compareCast(p)
    }else if(op==='recheckDirector'&&p.director&&p.phase==='分段生成'&&p.clips.every(c=>c.status==='已完成')){
      p.auto=false
      void finishReview(p)
    }else if(op==='deliver'&&!['合成中','合成增强中','等待轻剪','已交付'].includes(p.phase)&&p.clips.every(x=>x.status==='已完成'))deliver(p)
    else throw Error('当前状态不允许此操作')
    p.timing??={steps:[],partial:true}
    p.rev++;save();flow.action(p,op,b);json({ok:true})
  }catch(e){
    if(subject)flow.action(subject,op,body,e)
    if(!res.headersSent)json({error:msg(e),conflict:e.conflict,issues:e.issues,reviewKey:e.reviewKey},400);else res.destroy()}
 }
 return {handle,tick,cleanupDelivered}
}
