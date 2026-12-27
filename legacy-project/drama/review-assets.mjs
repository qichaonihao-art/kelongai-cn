import {check} from './plan.mjs'
import {speaking} from './speaker-review.mjs'

// Stage only photos. Do not import a historical actor's old voice or mutate the project on failure.
export function withPhotos(p,patch,owns){
 if(!patch)return p
 check(p.phase==='待审稿'&&p.clips.every(c=>c.status==='待生成'&&!c.versions.length),'首次生成前才能补充参考图')
 const actors=p.actors.map(a=>({...a})),views={...p.views}
 const photo=id=>check(typeof id==='string'&&/\.(jpg|png|webp)$/.test(id)&&owns(p.owner,id),'参考图片不可用，请重新选择')
 for(const [key,id] of Object.entries(patch.views||{})){
   check(['side','back','detail'].includes(key),'商品角度无效')
   photo(id);views[key]=id
 }
 const names=speaking(p.plan)
 for(const {name,image} of patch.actors||[]){
   photo(image)
   check(name!=='旁白'&&names.includes(name),'请为当前分镜中的演员选择照片')
   const actor=actors.find(a=>a.name===name)
   if(actor){actor.image=image;delete actor.frameRef}
   else actors.push({name,image,length:0,voiceMode:p.bindings?.some(b=>b.name===name)?'source':'free'})
 }
 check(actors.length<=3,'最多绑定三位演员')
 const photos=[p.productImage,...Object.values(views),...actors.map(a=>a.image)]
 check(new Set(photos).size===photos.length,'不同角度和演员不能使用同一张图片')
 return {...p,views,actors,reviewHash:undefined}
}
