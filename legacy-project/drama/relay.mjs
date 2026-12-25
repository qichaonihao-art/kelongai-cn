import {buildApimartWanPayload,normalizeApimartWanTask} from '../apimart-video.mjs'
import {check} from './plan.mjs'

// Only the existing admission service may reserve or release relay capacity.
export function relay({relayRuntime: gate, relayBase:base, keys}){
 const headers=()=>({Authorization:'Bearer '+keys.gptImageApiKey,'Content-Type':'application/json'})
 const owner=id=>{
   check(/^[a-f0-9]{32}$/.test(id),'缺少剧情分段标识')
   return 'drama:'+id
 }
 return {
  async submit(p,g,prompt,refs,id){
    let body,key
    try{
      check(gate&&base&&keys.gptImageApiKey,'未配置第三方万相')
      key=owner(id)
      body=JSON.stringify(buildApimartWanPayload({prompt,media:refs,resolution:p.res,ratio:p.ratio,duration:g.seconds,audio:true,watermark:false}))
    }catch(e){throw Object.assign(e,{beforeSend:true})}
    const r=await gate.request(base+'/videos/generations',{method:'POST',headers:headers(),body,signal:AbortSignal.timeout(90000)},key)
    const data=await r.json().catch(()=>null)
    if(!r.ok||data?.error||(data?.code&&data.code!==200)){
      const status=r.ok?Number(data?.code):r.status
      const rejected=status>=400&&status<500&&![408,425,429].includes(status)
      throw Object.assign(Error('第三方万相提交异常 '+status),{rejected})
    }
    const task=data?.data?.[0]?.task_id
    check(typeof task==='string'&&/^[a-zA-Z0-9_-]+$/.test(task),'请核对第三方任务编号')
    return task
  },
  async poll(task){
    const r=await gate.request(base+'/tasks/'+encodeURIComponent(task)+'?language=zh',{headers:headers(),signal:AbortSignal.timeout(60000)})
    const data=await r.json()
    check(r.ok&&!data.error&&(!data.code||data.code===200)&&(!data.data?.id||data.data.id===task),'第三方查询结果异常，请恢复查询')
    const v=normalizeApimartWanTask(data)
    return {status:v.status,url:['completed','success','succeeded'].includes(v.status)?v.videoUrl:null}
  },
  bind(id,task){gate.bindTask(owner(id),task)},
  release(id){gate.release(owner(id))}
 }
}
