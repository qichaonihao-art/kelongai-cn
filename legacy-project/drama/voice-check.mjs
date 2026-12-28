import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,writeFile,rm} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {createAliyunVoiceService,ALIYUN_VOICE_MODEL} from '../aliyun-voice.mjs'
const exec=promisify(execFile)
const ff=(...args)=>exec('ffmpeg',['-nostdin','-v','error','-threads','1','-protocol_whitelist','file,pipe',...args],{encoding:'buffer',timeout:90000,maxBuffer:2e6})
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
export async function measureTone(path){
 const {stdout}=await ff('-i',path,'-vn','-t','30','-ar','8000','-ac','1','-af','highpass=f=85','-f','s16le','pipe:1')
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
         const ext=ref.voice.split('.').pop()
         const audioData='data:audio/'+ext+';base64,'+(await readFile(file(ref.voice))).toString('base64')
         const result=await service.create({apiKey,preferredName:'drama',audioData})
         p.dramaVoices[ref.voice]=result.output.voice
         delete p.enrolling[ref.voice];save()
       })().finally(()=>inflight.delete(key)))
     }
     await inflight.get(key)
   }
   const voice=p.dramaVoices[ref.voice]
   let wav
   for(let i=0;i<6;i++){
     try{wav=await service.synthesize({apiKey,model:ALIYUN_VOICE_MODEL,voice,text});break}
     catch(e){if(!/音色正在准备/.test(e.message)||i===5)throw e;await wait(3000)}
   }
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
