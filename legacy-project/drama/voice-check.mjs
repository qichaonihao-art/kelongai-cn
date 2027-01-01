import { createMediaProcessExecutor } from '../media-process-queue.mjs';
import {tracks} from './enhance.mjs'
import {spoken} from './narration.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,writeFile,rm} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {createAliyunVoiceService,ALIYUN_VOICE_MODEL} from '../aliyun-voice.mjs'
const exec=createMediaProcessExecutor(promisify(execFile))
const ff=(...args)=>exec('ffmpeg',['-nostdin','-v','error','-threads','1','-protocol_whitelist','file,pipe',...args],{encoding:'buffer',timeout:90000,maxBuffer:8e6})
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
// Coarse acoustic warning, not speaker identification. Discard quiet/unvoiced frames.
export function profile(samples){
 const pitch=[],brightness=[],levels=[]
 for(let i=0;i+400<=samples.length;i+=320){
   let energy=0,diff=0
   for(let j=i+1;j<i+320;j++){energy+=samples[j]**2;diff+=(samples[j]-samples[j-1])**2}
   if(energy<320*150**2)continue
   let best=.62,period=0
   for(let lag=20;lag<=100;lag++){
     let a=0,b=0,c=0
     for(let j=i;j<i+280;j++){
       const x=samples[j],y=samples[j+lag]
       a+=x*y;b+=x*x;c+=y*y
     }
     const score=a/Math.sqrt(b*c)-lag*.001
     if(score>best){best=score;period=lag}
   }
   if(period){levels.push(10*Math.log10(energy/320));pitch.push(8000/period);brightness.push(diff/energy)}
 }
 if(pitch.length<12)return null
 return {level:median(levels),pitch:median(pitch),brightness:median(brightness)}
}
export async function measureTone(path,start,end){
 const clip=Number.isFinite(start)&&Number.isFinite(end)&&end>start&&start>=0
 const {stdout}=await ff(...(clip?['-ss',String(start)]:[]),'-i',path,'-vn','-t',clip?String(Math.min(30,end-start)):'30','-ar','8000','-ac','1','-af','highpass=f=85','-f','s16le','pipe:1')
 return profile(new Int16Array(stdout.buffer,stdout.byteOffset,stdout.length/2))
}
export function deviation(a,b){
 if(!a||!b)return 'unknown'
 const pitch=Math.abs(Math.log2(a.pitch/b.pitch)),color=Math.abs(Math.log2(a.brightness/b.brightness))
 if(pitch>.25&&color>.55)return 'strong'
 return pitch>.18||color>.85?'suspect':'ok'
}
// Never replace a visible line or another speaker's performance.
export function uniformVoice(p,shots,ref){
 return !!(p.uniformNarrator&&p.voiceConsent&&p.extract&&ref?.name==='旁白'&&ref.mode==='source'&&ref.voice&&
   shots.length&&shots.every(s=>s.speaker==='旁白'))
}
export function makeRepair(keys,file,probe,service,record){
 service??=createAliyunVoiceService({onUsage:({model,usage,textLength})=>record?.({
   category:'audio',provider:'aliyun',subType:'tts',unit:'char',model,status:'succeeded',
   quantity:Number(usage?.characters)||textLength,inputTokens:Number(usage?.input_tokens??usage?.input_tokens_details?.text_tokens)||0,
   outputTokens:Number(usage?.output_tokens??usage?.output_tokens_details?.audio_tokens)||0,
   meta:{exactUsage:!!usage,missingUsage:!(usage?.input_tokens||usage?.input_tokens_details?.text_tokens||usage?.output_tokens||usage?.output_tokens_details?.audio_tokens)}
 }),apiBase:process.env.ALIYUN_VOICE_API_BASE_URL||process.env.DASHSCOPE_API_BASE_URL||undefined,createRetryDelaysMs:[]})
 const inflight=new Map()
 return async function repair(p,ref,v,target,text,save){
   const apiKey=keys.aliyunApiKey||keys.dashscopeApiKey
   if(!apiKey)throw Error('未配置配音')
   const key=p.id+ref.voice
   p.dramaVoices??={}
   if(!p.dramaVoices[ref.voice]){
     if(!inflight.has(key)){
       if(p.enrolling?.[ref.voice])throw Error('音色创建状态待核对')
       p.enrolling??={};p.enrolling[ref.voice]=true;save()
       inflight.set(key,(async()=>{
         try{
           const ext=ref.voice.split('.').pop()
           const audioData='data:audio/'+ext+';base64,'+(await readFile(file(ref.voice))).toString('base64')
           const result=await service.create({apiKey,preferredName:'drama',audioData})
           p.dramaVoices[ref.voice]=result.output.voice
           delete p.enrolling[ref.voice];save()
         }catch(e){
           if((e.statusCode>=400&&e.statusCode<500)||/timeout|fetch|ECONN|ENOTFOUND|network|abort/i.test(String(e.message))){
             delete p.enrolling[ref.voice];save()
           }
           throw e
         }
       })().finally(()=>inflight.delete(key)))
     }
     await inflight.get(key)
   }
   const voice=p.dramaVoices[ref.voice]
   const synth=async(line,rate)=>{
     for(let i=0;i<6;i++){
       try{return await service.synthesize({apiKey,model:ALIYUN_VOICE_MODEL,voice,text:line,...(rate&&rate!==1?{rate}:{})})}
       catch(e){if(!/音色正在准备/.test(e.message)||i===5)throw e;await wait(3000)}
     }
   }
   if(typeof text==='object')return muxNarration(file(v.id),file(target),v.seconds,text,synth,probe)
   const wav=await synth(spoken(text).replace(/(\d)\s*[×xX*]\s*(?=\d)/g,'$1乘以'))
   const tmp=file(target)+'.wav'
   try{
     await writeFile(tmp,wav,{flag:'wx',mode:0o600})
     const start=Math.min(.25,v.rows[0]?.start??0)
     const span=v.seconds-start-.4
     const speed=Math.max(.9,await probe(tmp)/span)
     if(!Number.isFinite(speed)||speed>1.12)throw Error('语速不适合')
     await ff('-i',file(v.id),'-i',tmp,'-map','0:v:0','-map','1:a:0','-c:v','copy','-af','atempo='+speed+',adelay='+Math.round(start*1000)+':all=1,apad','-t',String(v.seconds),'-ar','48000','-ac','2','-c:a','aac','-b:a','192k',file(target))
     if(Math.abs(await probe(file(target))-v.seconds)>.12)throw Error('时长有偏差')
   }finally{await rm(tmp,{force:true})}
 }
}

const READABLE_RE=/[^\s\p{P}]/u
const normSpeech=s=>spoken(String(s||'')).toLowerCase().replace(/[\s\p{P}]/gu,'')
 .replaceAll('合家幸福','阖家幸福').replaceAll('三阳开泰','三羊开泰')
 .replaceAll('定位羊年','丁未羊年').replaceAll('百田面','摆台面')
 .replaceAll('减下的底气','攒下的底气').replaceAll('锦里聚财','锦鲤聚财')

function splitExpectedToRows(expected,rows){
 const expChars=Array.from(String(expected||''))
 const readableIdx=[]
 for(let i=0;i<expChars.length;i++)if(READABLE_RE.test(expChars[i]))readableIdx.push(i)
 const expLen=readableIdx.length
 const rowLens=rows.map(r=>Array.from(spoken(String(r?.text||''))).filter(c=>READABLE_RE.test(c)).length)
 const gotLen=rowLens.reduce((a,b)=>a+b,0)
 if(!expLen||!gotLen)return null
 const chunks=[]
 let prevPos=0,cumGot=0
 for(let k=0;k<rows.length;k++){
   cumGot+=rowLens[k]
   if(k===rows.length-1){
     chunks.push(expChars.slice(prevPos).join('').trim())
     break
   }
   let targetCount=expLen===gotLen?cumGot:Math.round((cumGot/gotLen)*expLen)
   targetCount=Math.max(1,Math.min(expLen-1,targetCount))
   let cutPos=(readableIdx[targetCount-1]??0)+1
   while(cutPos<expChars.length&&/[，。！？；、,.!?;:：”’」』）】]/.test(expChars[cutPos]))cutPos++
   if(expLen!==gotLen){
     // Snap to nearest punctuation boundary within +/-4 readable chars when lengths differ slightly.
     let best=cutPos,bestDist=Infinity
     for(let d=-4;d<=4;d++){
       const idx=targetCount+d
       if(idx<1||idx>=expLen)continue
       const p0=(readableIdx[idx-1]??0)+1
       if(p0<expChars.length&&/[，。！？；、,.!?;:]/.test(expChars[p0])){
         let p1=p0+1
         while(p1<expChars.length&&/[”’」』）】]/.test(expChars[p1]))p1++
         if(p1>prevPos&&Math.abs(d)<bestDist){best=p1;bestDist=Math.abs(d)}
       }
     }
     cutPos=best
   }
   if(cutPos<=prevPos)cutPos=Math.min(expChars.length,prevPos+1)
   chunks.push(expChars.slice(prevPos,cutPos).join('').trim())
   prevPos=cutPos
 }
 return chunks.every(Boolean)?chunks:null
}

// Plan a low-cost TTS speech patch aligned to the clip's existing ASR sentence windows.
// Widened tolerance: up to +-4 chars or +-25% of expected length; also rescues silent clips in full mode.
export function planSpeechPatch(p,v,{mode}={}){
 if(!p?.quality||p.kind!=='video'||p.cleaned||!p.voiceConsent||!p.extract)return null
 if(!v?.group?.shots?.length||!Array.isArray(v.rows)||!(v.seconds>0))return null
 const shots=v.group.shots.filter(s=>s.text?.trim())
 if(!shots.length)return null
 const speaker=shots[0].speaker
 if(!speaker||shots.some(s=>s.speaker!==speaker))return null
 const ref=p.bindings?.find(b=>b.name===speaker)??p.actors?.find(a=>a.name===speaker)
 if(ref?.mode!=='source'||!ref.voice||!p.samples?.some(s=>s.voice===ref.voice))return null
 const expected=shots.map(s=>s.text).join('')
 const expLen=Array.from(spoken(expected)).filter(c=>READABLE_RE.test(c)).length
 if(!expLen)return null
 const validRows=v.rows.filter(r=>r?.text?.trim()&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start+.15)
 if(!validRows.length){
   // Rescue silent / unrecognized clips directly in full mode using the clip span.
   if(v.seconds<1.5)return null
   const start=Math.min(.2,v.seconds*.05),end=Math.max(start+.5,v.seconds-.15)
   return {
     ref,mode:'full',pure:true,
     windows:[{start,end,flexStart:.05,flexEnd:Math.max(end,v.seconds-.1),text:expected}],
     changedRows:1,totalRows:1,
   }
 }
 const recognized=validRows.map(r=>r.text).join('')
 const gotLen=Array.from(spoken(recognized)).filter(c=>READABLE_RE.test(c)).length
 if(!gotLen)return null
 const maxDiff=Math.max(4,Math.round(expLen*.25))
 if(Math.abs(gotLen-expLen)>maxDiff)return null
 const speechDiff=normSpeech(recognized)!==normSpeech(expected)
 const toneDrifted=v.toneDelta==='suspect'||v.toneDelta==='strong'
 if(!speechDiff&&!toneDrifted)return null
 const chunks=splitExpectedToRows(expected,validRows)
 if(!chunks)return null
 const aligned=validRows.map((r,idx)=>({
   start:Math.max(0,r.start),
   end:Math.min(v.seconds,r.end),
   text:chunks[idx],
   changed:normSpeech(r.text)!==normSpeech(chunks[idx]),
 }))
 const changedCount=aligned.filter(x=>x.changed).length
 const preferFull=mode==='full'||(!mode&&(toneDrifted||aligned.length===1||changedCount===aligned.length||!changedCount))
 const chosenMode=preferFull?'full':'partial'
 const targetRows=chosenMode==='full'?aligned:aligned.filter(x=>x.changed)
 if(!targetRows.length)return null
 // Merge adjacent windows with tiny gap (in full mode, merge gaps <0.55s so arbitrary ASR
 // mid-sentence splits don't chop one natural sentence into cramped TTS fragments).
 const mergeGap=chosenMode==='full'?.55:.15
 const windows=[]
 for(const item of targetRows){
   const prev=windows.at(-1)
   if(prev&&item.start-prev.end<mergeGap){
     prev.end=item.end
     prev.text+=item.text
   }else windows.push({start:item.start,end:item.end,text:item.text})
 }
 if(chosenMode==='partial'){
   for(const w of windows){
     const prevRow=aligned.filter(r=>r.end<=w.start+.01).at(-1)
     const nextRow=aligned.find(r=>r.start>=w.end-.01)
     const minStart=prevRow?Math.min(w.start,prevRow.end+.05):0
     const maxEnd=nextRow?Math.max(w.end,nextRow.start-.05):Math.max(w.end,v.seconds-.15)
     w.start=Math.max(minStart,w.start-.05)
     w.end=Math.min(maxEnd,w.end+.05)
     w.flexStart=minStart
     w.flexEnd=maxEnd
   }
 }else{
   // In full mode we replace the whole track, so each window may expand into unused
   // silence up to the next sentence (or clip end - 0.15s) if TTS speaks slightly slower.
   for(let j=0;j<windows.length;j++){
     const w=windows[j]
     const prevEnd=j>0?windows[j-1].end+.06:0
     const nextStart=j+1<windows.length?windows[j+1].start-.06:Math.max(w.end,v.seconds-.15)
     w.flexStart=Math.min(w.start,j===0?Math.min(w.start,.2):prevEnd)
     w.flexEnd=Math.max(w.end,nextStart)
   }
 }
 if(windows.some(w=>!((w.flexEnd??w.end)-(w.flexStart??w.start)>=.35)))return null
 return {
   ref,
   mode:chosenMode,
   pure:chosenMode==='full',
   windows,
   changedRows:chosenMode==='full'?aligned.length:changedCount,
   totalRows:aligned.length,
 }
}

function measureActiveRms(pcm){
 let sum=0,count=0
 const frame=960*4 // 20ms stereo 16-bit
 for(let at=0;at+frame<=pcm.length;at+=frame){
   let e=0
   for(let p=at;p<at+frame;p+=2){const s=pcm.readInt16LE(p);e+=s*s}
   const rms=Math.sqrt(e/(frame/2))
   if(rms>220){sum+=e;count+=frame/2}
 }
 return count?Math.sqrt(sum/count):0
}

// Replace only the requested windows. Trim in samples rather than using a
// frame-level volume envelope, which can bleed the old voice across a cut.
export async function muxNarration(source,target,duration,{windows,pure,minSpeed=.94,maxSpeed=1.08,matchLevel=false,nativeRate=false},synth,probe){
 const tmp=[]
 const rate=48000,at=t=>Math.round(t*rate)*4 // stereo signed 16-bit PCM
 if(!(duration>0&&duration<=31)||!windows.length)throw Error('旁白时间异常')
 const decode=async(path,filter,span)=>{
   const {stdout}=await ff('-i',path,'-vn','-af',filter,'-t',String(span),'-ac','2','-ar',String(rate),'-f','s16le','pipe:1')
   return stdout
 }
 // Build the complete audio track before muxing. A video stream copy can
 // finish before FFmpeg's multi-input concat filter has drained its audio.
 const pcm=Buffer.alloc(at(duration))
 let targetRms=0
 if(!pure){
   const original=await decode(source,'anull',duration)
   if(original.length<at(duration-.2))throw Error('人物原声时长不足')
   original.copy(pcm)
   if(matchLevel)targetRms=measureActiveRms(original)
 }
 let cursor=0
 try{
   for(const [i,w] of windows.entries()){
     if(!(cursor<=w.start&&w.start<w.end&&w.end<=duration))throw Error('旁白时间异常')
     const path=target+'.'+i+'.wav'
     tmp.push(path)
     const line=spoken(w.text).replace(/(\d)\s*[×xX*]\s*(?=\d)/g,'$1乘以')
     await writeFile(path,await synth(line),{flag:'wx',mode:0o600})
     let seconds=await probe(path)
     let winStart=w.start,winEnd=w.end
     let span=winEnd-winStart
     let pad=Math.min(.28,span*.08)
     let speed=Math.max(minSpeed,seconds/(span-pad))
     if(speed>maxSpeed&&(w.flexEnd>winEnd||w.flexStart<winStart)){
       const availStart=Math.max(cursor,w.flexStart??winStart)
       const availEnd=Math.min(duration,w.flexEnd??winEnd)
       if(availEnd-availStart>span){
         winStart=availStart;winEnd=availEnd
         span=winEnd-winStart
         pad=Math.min(.22,span*.06)
         speed=Math.max(minSpeed,seconds/(span-pad))
       }
     }
     if(nativeRate&&seconds>0&&speed>maxSpeed&&speed<=1.85){
       const targetRate=Math.min(1.5,Math.max(1.12,Math.round(speed*.96*100)/100))
       await writeFile(path,await synth(line,targetRate),{mode:0o600})
       seconds=await probe(path)
       speed=Math.max(minSpeed,seconds/(span-pad))
     }
     if(!(seconds>0&&speed<=maxSpeed))throw Error(maxSpeed>1.08?'字数或时长差异过大，语速会失真，建议单段重做':'旁白过长，无法自然读完')
     const delay=Math.round(Math.min(.12,Math.max(0,(span-seconds/speed)*.36))*1000)
     const voice=await decode(path,'atempo='+speed,span+.2)
     if(matchLevel&&targetRms>0){
       const voiceRms=measureActiveRms(voice)
       if(voiceRms>120){
         const gain=Math.max(.45,Math.min(2.2,targetRms/voiceRms))
         for(let pos=0;pos+2<=voice.length;pos+=2){
           const scaled=Math.round(voice.readInt16LE(pos)*gain)
           voice.writeInt16LE(Math.max(-32768,Math.min(32767,scaled)),pos)
         }
       }
     }
     const start=at(winStart),end=at(winEnd),offset=start+at(delay/1000)
     if(!voice.length||offset+voice.length>end)throw Error(maxSpeed>1.08?'字数或时长差异过大，语速会失真，建议单段重做':'旁白过长，无法自然读完')
     const fadeFrames=Math.min(Math.round(rate*.035),Math.floor((end-start)/8))
     for(let f=0;f<fadeFrames;f++){
       const gOut=1-(f+1)/fadeFrames,gIn=(f+1)/fadeFrames
       for(const ch of [0,2]){
         const pOut=start+f*4+ch,pIn=end-(fadeFrames-f)*4+ch
         if(pOut+2<=pcm.length)pcm.writeInt16LE(Math.round(pcm.readInt16LE(pOut)*gOut),pOut)
         if(pIn>=start&&pIn+2<=pcm.length)pcm.writeInt16LE(Math.round(pcm.readInt16LE(pIn)*gIn),pIn)
       }
     }
     if(end-fadeFrames*4>start+fadeFrames*4)pcm.fill(0,start+fadeFrames*4,end-fadeFrames*4)
     const vFade=Math.min(Math.round(rate*.02),Math.floor(voice.length/8))
     for(let f=0;f<vFade;f++){
       const g=(f+1)/vFade
       for(const ch of [0,2]){
         const head=f*4+ch,tail=voice.length-(vFade-f)*4+ch
         voice.writeInt16LE(Math.round(voice.readInt16LE(head)*g),head)
         voice.writeInt16LE(Math.round(voice.readInt16LE(tail)*(1-g)),tail)
       }
     }
     for(let pos=0;pos+2<=voice.length;pos+=2){
       const dst=offset+pos
       const mixed=Math.max(-32768,Math.min(32767,pcm.readInt16LE(dst)+voice.readInt16LE(pos)))
       pcm.writeInt16LE(mixed,dst)
     }
     cursor=winEnd
   }
   const raw=target+'.pcm'
   tmp.push(raw)
   await writeFile(raw,pcm,{flag:'wx',mode:0o600})
   await ff('-i',source,'-f','s16le','-ar',String(rate),'-ac','2','-i',raw,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k',target)
   const out=await tracks(target)
   if(!out.audio||!Number.isFinite(+out.audio.duration)||Math.abs(out.duration-duration)>.12||
      Math.abs(+out.audio.duration-out.duration)>.12||Math.abs(Number(out.audio.start_time||0)-Number(out.video.start_time||0))>.1)
     throw Error('旁白音画时长异常')
 }finally{await Promise.all(tmp.map(f=>rm(f,{force:true})))}
}
