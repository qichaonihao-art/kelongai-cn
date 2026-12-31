// Always settle both branches before the caller can retry or remove temporary files.
export async function together(...tasks){
 const results=await Promise.allSettled(tasks.map(async task=>task()))
 for(const result of results)if(result.status==='rejected')throw result.reason
 return results.map(result=>result.value)
}

export async function recognizeProduct(db,key,read){
 const cache=db.productCache??={}
 const now=Date.now()
 for(const [id,row] of Object.entries(cache))if(!(row.until>now))delete cache[id]
 if(key&&cache[key])return {value:cache[key].value,hit:true}
 const value=await read()
 if(typeof value!=='string'||!value.trim())throw Error('商品识别未返回有效内容')
 if(key&&value.length<=8192){
   while(Object.keys(cache).length>=128)delete cache[Object.keys(cache)[0]]
   cache[key]={value,until:now+7*86400000}
 }
 return {value,hit:false}
}

// A completed GET must acquire a local slot before touching disk. Reserve the
// slot synchronously on wakeup, even if multiple requests finish together.
export function localSlots(busy,submitting){
 const remote=new Set(),waiting=[]
 const full=()=>busy.size-submitting.size-remote.size>=2
 function wake(){
   while(waiting.length&&!full()){
     const {clip,resolve}=waiting.shift()
     remote.delete(clip)
     resolve()
   }
 }
 return {
   full,
   canPoll:()=>remote.size-waiting.length<5,
   begin:clip=>remote.add(clip),
   acquire(clip){
     if(!remote.has(clip))return
     return new Promise(resolve=>{waiting.push({clip,resolve});wake()})
   },
   release(clip){
     remote.delete(clip);busy.delete(clip);submitting.delete(clip);wake()
   }
 }
}
