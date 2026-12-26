import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {track} from './timeline.mjs'
const fresh=()=>({phase:'分析中',timing:{steps:[]}})
test('analysis retry preserves the interruption and does not duplicate on save',()=>{
 const p=fresh()
 track(p,'识别商品',10);track(p,'识别商品',15);track(p,'编排分镜',20)
 p.phase='分析中断';track(p,null,31);track(p,null,41)
 p.phase='分析中';track(p,'等待分析',45)
 assert.deepEqual(p.timing.steps,[{label:'识别商品',start:10,end:20},{label:'编排分镜',start:20,end:31,failed:true},{label:'等待分析',start:45}])
})
test('review, parallel clips, editor retries, delivery and reopening',()=>{
 const p=fresh()
 const set=(phase,now)=>{p.phase=phase;track(p,null,now)}
 set('待审稿',100)
 p.res='480p';p.clips=[{status:'增强中'},{status:'生成中'}]
 set('分段生成',200)
 p.clips[0].status='已完成';set('分段生成',250)
 p.clips[1].status='已完成';set('分段生成',350)
 set('等待轻剪',400);set('合成中',500);set('合成失败',550)
 set('等待轻剪',700);set('合成中',800);set('已交付',900);set('已交付',1000)
 assert.equal(p.timing.steps[1].end,350)
 assert.equal(p.timing.steps[4].failed,true)
 assert.equal(p.timing.finishedAt,900)
 assert.equal(p.timing.steps.at(-1).end,900)
 set('分段生成',1100);assert.equal(p.timing.finishedAt,undefined)
 const old={phase:'已交付'};track(old,null,1234);assert.equal(old.timing,undefined)
})
test('live clock uses server offset and freezes after delivery, even after reopening the page',()=>{
 const code=readFileSync(new URL('./index.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0]
 new Function(code)
 const fields={},get=id=>fields[id]??={dataset:{},replaceChildren(){}}
 const clock={now:()=>100}
 const {journey,tickClock}=new Function('$','performance','document','esc','setInterval',code.slice(code.indexOf('const received='),code.indexOf('function statusFor('))+';return {journey,tickClock}')(get,clock,{querySelectorAll:()=>Object.values(fields).filter(x=>x.dataset.startMs!=null)},String,()=>{})
 const p={created:1000,serverNow:62000,phase:'分析中',timing:{steps:[]}}
 journey(p);assert.equal(get('totalTime').textContent,'00:01:01')
 clock.now=()=>2100;tickClock();assert.equal(get('totalTime').textContent,'00:01:03')
 journey({...p,phase:'已交付',timing:{steps:[],finishedAt:90062000}})
 clock.now=()=>55555;tickClock();assert.equal(get('totalTime').textContent,'25:01:01')
 journey({...p,phase:'已交付',timing:null});assert.equal(get('totalTime').textContent,'未记录')
 journey(null);assert.ok(get('elapsedBox').hidden)
})
