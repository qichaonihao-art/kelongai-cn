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
   const synth=async line=>{
     for(let i=0;i<6;i++){
       try{return await service.synthesize({apiKey,model:ALIYUN_VOICE_MODEL,voice,text:line})}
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

// Replace only the requested windows. Trim in samples rather than using a
// frame-level volume envelope, which can bleed the old voice across a cut.
export async function muxNarration(source,target,duration,{windows,pure},synth,probe){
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
 if(!pure){
   const original=await decode(source,'anull',duration)
   if(original.length<at(duration-.2))throw Error('人物原声时长不足')
   original.copy(pcm)
 }
 let cursor=0
 try{
   for(const [i,w] of windows.entries()){
     if(!(cursor<=w.start&&w.start<w.end&&w.end<=duration))throw Error('旁白时间异常')
     const path=target+'.'+i+'.wav'
     tmp.push(path)
     const line=spoken(w.text).replace(/(\d)\s*[×xX*]\s*(?=\d)/g,'$1乘以')
     await writeFile(path,await synth(line),{flag:'wx',mode:0o600})
     const seconds=await probe(path),span=w.end-w.start
     const pad=Math.min(.28,span*.08)
     const speed=Math.max(.94,seconds/(span-pad))
     if(!(seconds>0&&speed<=1.08))throw Error('旁白过长，无法自然读完')
     const delay=Math.round(Math.min(.12,(span-seconds/speed)*.36)*1000)
     const voice=await decode(path,'atempo='+speed,span+.2)
     const start=at(w.start),end=at(w.end),offset=start+at(delay/1000)
     if(!voice.length||offset+voice.length>end)throw Error('旁白过长，无法自然读完')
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
     cursor=w.end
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
