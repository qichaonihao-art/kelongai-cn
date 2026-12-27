import test from 'node:test'
import assert from 'node:assert/strict'
import {validate,prepare,instructions,productRefs} from './plan.mjs'
const project={productImage:'front.jpg',product:'锦鲤摆台',views:{},kind:'idea',rows:[],actors:[{name:'奶奶',image:'person.jpg'}]}
const group=action=>({start:'正面',end:'正面',seconds:6,shots:[{action,lines:[],seconds:6}]})
test('正面和细节图不授权侧背镜头，人物侧面和对白不触发限制',()=>{
 const p={...project,views:{detail:'d.jpg'}}
 assert.match(instructions(p),/仅正面/)
 for(const a of ['展示摆件背面支架','镜头环绕摆台','展示商品侧面厚度']){
  const g=group(a)
  assert.equal(validate(p,{groups:[g]}).warnings.length,1)
  assert.throws(()=>prepare(p,g),/需要|缺少/)
 }
 const g=group('奶奶侧面微笑，禁止展示摆台背面')
 g.shots[0].text='看摆台背面'
 assert.deepEqual(prepare(p,g).images,['front.jpg','d.jpg','person.jpg'])
})
test('正侧允许半环绕，正背允许切镜，连续绕背须有侧面',()=>{
 const side={...project,views:{side:'s.jpg'}},back={...project,views:{back:'b.jpg'}}
 prepare(side,group('镜头半环绕至摆台侧面'))
 assert.throws(()=>prepare(side,group('镜头360度环绕摆台')),/需要/)
 assert.throws(()=>prepare(side,{...group('微笑'),end:'展示摆台背面'}),/背面/)
 prepare(back,group('直接切至摆台背面'))
 assert.throws(()=>prepare(back,{...group('微笑'),start:'镜头绕拍摆件'}),/需要/)
})
test('多视图顺序稳定，场景和三名演员编号同步',()=>{
 const p={...project,views:{back:'b',detail:'d',side:'s'},scene:'room',actors:['甲','乙','丙'].map(name=>({name,image:name}))}
 const r=prepare(p,group('镜头360度环绕摆台'))
 assert.deepEqual(r.images,['front.jpg','s','b','d','room','甲','乙','丙'])
 assert.match(r.prompt,/图3：.*背面/)
 assert.match(r.prompt,/图5：固定场景/)
 assert.match(r.prompt,/图8：丙/)
 assert.match(instructions(p),/正面、侧面、背面、细节/)
})
test('历史单图项目保留原图，向生成模型提示正面限制',()=>{
 const p={...project,views:undefined}
 assert.deepEqual(productRefs(p),[['正面','front.jpg']])
 assert.match(prepare(p,group('正面推近')).prompt,/仅正面/)
})
test('抓握边框、家具位置、人物侧身不等于商品侧拍',()=>{
 const p={...project,views:{back:'b'}}
 for(const s of ['奶奶与灰袖、白袖协助者双手扶住摆台两侧边框，将摆台在桌中央摆正摆稳','奶奶侧面微笑着托住摆台侧边','在桌侧边放好摆台','双手扶住三羊开泰摆台两侧边框']){
   assert.doesNotThrow(()=>prepare(p,group(s)))
 }
 for(const s of ['扶住摆台两侧边框并展示商品侧面','切到商品侧边特写','镜头侧拍商品厚度']){
   assert.throws(()=>prepare(p,group(s)),/缺少侧面图/)
 }
})
