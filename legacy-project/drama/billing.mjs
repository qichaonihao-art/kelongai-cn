import {AsyncLocalStorage} from 'node:async_hooks'
import {randomUUID} from 'node:crypto'

// Scope each request, queued analysis and parallel clip separately. Never infer
// the owner from the last active tab, timestamps or the product name.
export function projectMeter(record,save){
 const scope=new AsyncLocalStorage()
 const run=(project,fn)=>scope.run({project},fn)
 const bind=project=>{scope.getStore().project=project}
 function usage(entry){
   const p=scope.getStore()?.project
   if(!p)return record?.(entry)
   const book=p.book??={partial:true,items:[]}
   const eventKey=entry.eventKey||'drama:call:'+randomUUID()
   if(book.items.some(x=>x.key===eventKey))return
   try{
     const receipt=record?.({...entry,eventKey,meta:{...entry.meta,module:'drama',dramaProjectId:p.id}})
     if(receipt?.duplicate)return
     const cost=receipt?.costCny
     book.items.push({key:eventKey,at:Date.now(),type:entry.subType,model:entry.model,
       seconds:entry.durationSeconds,units:entry.quantity,tokens:(entry.inputTokens||0)+(entry.outputTokens||0),
       cost:Number.isFinite(cost)?cost:null})
     save()
   }catch{book.partial=true}
 }
 return {run,bind,usage}
}

export function billFor(p){
 const items=p.book?.items||[],rows=new Map()
 let total=0,partial=!p.book||!!p.book.partial
 for(const x of items){
   const key=JSON.stringify([x.type,x.model])
   if(!rows.has(key))rows.set(key,{type:x.type,model:x.model,count:0,cost:0,seconds:0,tokens:0})
   const row=rows.get(key)
   row.count++;row.seconds+=x.seconds||0;row.tokens+=x.tokens||0
   if(x.cost==null){partial=true;row.unknown=true;continue}
   total+=x.cost;row.cost+=x.cost
 }
 const pending=p.clips?.some(x=>/未知|查询暂停|失败/.test(x.status))||false
 const duration=p.delivery?.parts?.reduce((sum,x)=>sum+x.seconds,0)||p.plan?.duration||0
 return {total:partial&&!items.some(x=>x.cost!=null)?null:Number(total.toFixed(4)),partial,pending,duration,rows:[...rows.values()]}
}
