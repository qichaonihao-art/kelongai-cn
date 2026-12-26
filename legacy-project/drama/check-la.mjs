// Run on the platform host. Read only: no project, media upload or paid task.
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {parse} from 'dotenv'
import {createLA} from './youkou.mjs'
try{
 const env=parse(readFileSync(new URL('../.env',import.meta.url)))
 const key=env.DRAMA_YOUKOU_API_KEY?.trim()
 if(!key)throw Error('缺少 DRAMA_YOUKOU_API_KEY')
 const api=createLA(null,key,(url,opts)=>{
   if(url!=='https://api.youkou.cc/v1/catalog'||(opts.method||'GET')!=='GET')throw Error('自检仅允许读取目录')
   return fetch(url,opts)
 })
 const fields=await api.ready({ratio:'9:16',seconds:10,images:1})
 console.log('LA 目录已确认 480P，未创建视频任务')
 for(const name of ['aspect_ratio','duration_seconds','input_images','input_audios']){
  const f=fields[name]
  const options=f?.values??f?.enum??f?.allowed_values
  const values=Array.isArray(options)?options.filter(v=>/^[0-9:]{1,8}$/.test(String(v))).join(' / '):''
  console.log(name,f?.status==='supported'?'支持':f?.status==='unsupported'?'不支持':'未明确声明',values|| (Number.isInteger(f?.max_count)?'上限 '+f.max_count:''))
 }
 for(const tool of ['ffmpeg','ffprobe'])execFileSync(tool,['-version'],{stdio:'ignore',timeout:5000})
 console.log('已找到 FFmpeg 和 FFprobe')
 if(!env.MEDIAKIT_API_KEY?.trim())throw Error('请核对 MEDIAKIT_API_KEY 增强配置')
 console.log('检测到增强密钥配置，未验证余额、生成权限和增强服务可用性')
}catch(e){
 console.error('自检未通过：',String(e.message).replace(/https?:\/\/\S+/g,'[地址]').slice(0,220))
 process.exitCode=1
}
