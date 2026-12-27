// Use wall time across queues, manual reviews, restarts and editor handoffs.
export function stepFor(p,stage){
 const phase=p.phase
 if(phase==='分段生成'&&stage==='对照原片检查全片衔接')return stage
 if(phase==='分析中')return stage||'等待分析'
 if(phase==='待审稿')return stage||'等待审稿'
 if(phase==='合成中'||phase==='合成失败')return '轻剪合成'
 if(phase!=='分段生成')return phase
 const clips=p.clips||[]
 if(clips.length&&clips.every(x=>x.status==='已完成'))return '等待确认交付'
 if(clips.some(x=>/^(排队|提交中|生成中|待增强|提交增强中|增强中|核对中)$/.test(x.status)||x.retryAt&&x.status==='查询暂停'))
   return p.res==='480p'?'生成、增强与核对':'生成与核对'
 return clips.some(x=>x.status!=='已完成'&&x.status!=='待生成')?'等待处理异常':'等待继续生成'
}
export function track(p,stage,now=Date.now()){
 const t=p.timing
 if(!t)return
 const last=t.steps.at(-1)
 if(p.phase==='已交付'&&t.finishedAt!=null)return
 const failed=['分析中断','合成失败'].includes(p.phase)
 const label=failed&&p.phase==='分析中断'?last?.label||'分析':stepFor(p,stage)
 if(last?.label===label&&!!last.failed===failed)return
 if(last&&last.end==null){
   last.end=now
   if(failed||label==='等待处理异常'||label==='已暂停')last.failed=true
   if(failed&&last.label===label)return
 }
 if(p.phase==='已交付'){t.finishedAt=now;return}
 delete t.finishedAt
 t.steps.push({label,start:now,...(failed?{failed:true,end:now}:{})})
}
