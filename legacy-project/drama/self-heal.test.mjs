import test from 'node:test'
import assert from 'node:assert/strict'
import {judgeSpeech,heuristicJudge,normalizeVerdict,safeToAutoPass} from './speech-judge.mjs'
import {estimateSpeakerPace,estimateSpeechSeconds,preflightPlan} from './preflight.mjs'
import {healClipSpeech,pickSmartSpeechRetry,alignTextToRows} from './self-heal.mjs'
import {speechHold} from './captions.mjs'

test('语义裁判：同音误识别自动放行，但数字/否定词/缺字改动严格拦截',async()=>{
  // 1. Unseen product homophone -> LLM says pass -> safeToAutoPass approves
  const mockFetch=async()=>({
    ok:true,
    json:async()=>({output_text:JSON.stringify({verdict:'pass',reason:'同音识别误差，实际未说错',correction:''})}),
  })
  const res=await judgeSpeech(
    {product:'金山弥勒摆件',expected:'这款金山弥勒摆件放台面刚刚好',recognized:'这款金山米乐摆件放台面刚刚好',offscreen:false,seconds:5,hasVoiceClone:true},
    {keys:{arkApiKey:'test-key'},model:'doubao-lite',request:mockFetch},
  )
  assert.equal(res.verdict,'pass')
  assert.equal(res.source,'llm')

  // 2. Safety guardrail: LLM says pass, but number changed (20 vs 30) -> overridden!
  const numChanged=normalizeVerdict(
    {verdict:'pass',reason:'差不多'},
    {expected:'二十厘米乘二十五厘米',recognized:'三十厘米乘二十五厘米',offscreen:false,hasVoiceClone:true},
  )
  assert.notEqual(numChanged.verdict,'pass')
  assert.equal(safeToAutoPass('不要贴在墙上','要贴在墙上'),false)
  assert.equal(safeToAutoPass('摆在台面上大小刚好','摆在台面上'),false)

  // 3. Heuristic fallback catches leading ad-lib with targeted correction
  const adlib=heuristicJudge({
    expected:'得按老规矩来，木质板材，亮金色包边。',
    recognized:'大家快看啊，得按老规矩来，木质板材，亮金色包边。',
    offscreen:false,
    hasVoiceClone:true,
  })
  assert.equal(adlib.verdict,'redo_video')
  assert.match(adlib.correction,/开头多加了/)
})

test('生成前体检：回放真实第3段（老人慢语速+8秒塞34字）自动延长秒数防翻车，并标记纯特写画外音',()=>{
  // Simulate slow elderly speaker (~3.1 chars/sec) from original video ASR rows
  const slowRows=[
    {start:0.0,end:4.2,text:'咱们家这件摆台，做工特别讲究，'},
    {start:4.4,end:8.9,text:'摆在客厅玄关或者书桌台面上都合适。'},
  ]
  const pace=estimateSpeakerPace(slowRows)
  assert.ok(pace>=2.6&&pace<=3.6,'expected slow speaker pace, got '+pace)

  const plan={
    duration:14,
    billable:14,
    warnings:[],
    groups:[
      {
        seconds:6,
        shots:[{seconds:6,speaker:'婆婆',offscreen:false,text:'你看这个做工多精细。',action:'婆婆微笑面对镜头讲述'}],
      },
      {
        seconds:8,
        shots:[{
          seconds:8,
          speaker:'婆婆',
          offscreen:false,
          text:'得按老规矩来，二十厘米乘二十五厘米，木质板材，亮金色包边，摆在台面上大小刚好。',
          action:'纯商品特写缓慢扫过木质板材和亮金色包边细节，不露人脸',
        }],
      },
    ],
  }
  const p={rows:slowRows,segmentMax:15,auto:true,limit:30}
  const estBefore=estimateSpeechSeconds(plan.groups[1].shots[0].text,pace)
  assert.ok(estBefore>10,'34 chars at slow pace should need >10s, got '+estBefore)

  const pf=preflightPlan(p,plan)
  assert.ok(plan.groups[1].seconds>=11,'tight 8s segment should auto-expand to >=11s, got '+plan.groups[1].seconds)
  assert.equal(plan.groups[1].shots[0].seconds,plan.groups[1].seconds,'shot seconds must stay synced with group seconds')
  assert.equal(plan.groups[1].shots[0].offscreen,true,'pure product close-up should be auto-marked offscreen:true')
  assert.equal(plan.duration,plan.groups[0].seconds+plan.groups[1].seconds)
  assert.ok(pf.fixes.some(f=>f.kind==='duration'&&f.segment===2))
  assert.ok(pf.fixes.some(f=>f.kind==='offscreen'&&f.segment===2))
})

test('分级自愈引擎：L1同音静默放行 -> L2a自动原声修错字(含失败回滚) -> L2b智能纠偏重做',async()=>{
  const makeProject=()=>({
    quality:true,kind:'video',auto:true,copyRun:true,allowSpeechRedo:true,
    provider:'h3',redoSeconds:15,redoMax:2,voiceConsent:true,extract:true,
    product:'金山弥勒摆件',
    samples:[{voice:'v1.wav'}],
    bindings:[{name:'婆婆',mode:'source',voice:'v1.wav'}],
    actors:[{name:'婆婆',mode:'source',voice:'v1.wav'}],
    clips:[],
  })

  // Case 1: L1 silent auto-pass on unseen ASR homophone
  const p1=makeProject()
  const g1={seconds:6,shots:[{seconds:6,speaker:'婆婆',text:'这尊弥勒招财纳福摆台面刚好',action:'婆婆面对镜头微笑介绍'}]}
  const v1={
    id:'c1.mp4',seconds:6,group:g1,
    rows:[{start:0.2,end:5.2,text:'这尊弥勒招材那福摆台面刚好'}],
    warning:'实说与审定稿有差异，请试听',
  }
  const clip1={versions:[v1],selected:0,status:'已完成'}
  p1.clips=[clip1]
  assert.ok(speechHold(p1,v1),'initially blocked by ASR homophone')

  const r1=await healClipSpeech({
    p:p1,g:g1,clip:clip1,v:v1,segment:1,
    ops:{
      repair:async()=>{},
      judgeSpeech:async()=>({verdict:'pass',reason:'招材那福为招财纳福同音识别误差',correction:'',source:'llm'}),
    },
  })
  assert.equal(r1.healed,true)
  assert.equal(r1.tier,'L1')
  assert.equal(speechHold(p1,v1),'','L1 auto-pass must clear speechHold')
  assert.equal(v1.approvedRows[0].text,'这尊弥勒招财纳福摆台面刚好')
  assert.equal(p1.healLog.length,1)
  assert.equal(p1.healLog[0].tier,'L1')

  // Case 2: L2a automatic cloned-voice speech patch for 1-char typo on on-screen clip
  const p2=makeProject()
  const g2={seconds:6,shots:[{seconds:6,speaker:'婆婆',text:'摆在台面上大小刚好。',action:'婆婆面对镜头讲解'}]}
  const v2={
    id:'c2.mp4',seconds:6,group:g2,
    rows:[{start:0.2,end:4.8,text:'白在台面上大小刚好。'}],
    warning:'实说与审定稿有差异，请试听',
  }
  const clip2={versions:[v2],selected:0,status:'已完成'}
  p2.clips=[clip2]

  let patchCalled=0
  const r2=await healClipSpeech({
    p:p2,g:g2,clip:clip2,v:v2,segment:1,
    ops:{
      repair:async()=>{},
      judgeSpeech:async()=>({verdict:'patch_partial',reason:'首字念错，可局部原声修错字',correction:'',source:'llm'}),
    },
    patchClip:async(_p,g,clip)=>{
      patchCalled++
      const fixed={id:'c2_fixed.mp4',seconds:6,group:g,rows:[{start:0.2,end:4.9,text:'摆在台面上大小刚好。'}],repaired:true}
      clip.selected=clip.versions.push(fixed)-1
      return true
    },
  })
  assert.equal(patchCalled,1)
  assert.equal(r2.healed,true)
  assert.equal(r2.tier,'L2')
  assert.equal(clip2.selected,1)
  assert.equal(speechHold(p2,clip2.versions[1]),'')
  assert.equal(p2.healLog[0].outcome,'ok')

  // Case 3: L2a safe rollback when patched clip still fails speechHold -> escalates to L2b pickSmartSpeechRetry
  const p3=makeProject()
  const g3={seconds:8,shots:[{seconds:8,speaker:'婆婆',text:'木质板材，亮金色包边。',action:'婆婆面对镜头讲解'}]}
  const v3={
    id:'c3.mp4',seconds:8,group:g3,
    rows:[{start:0.2,end:6.5,text:'你快看看啊这个木质板材，亮金色包边。'}],
    warning:'实说与审定稿有差异，请试听',
  }
  const clip3={versions:[v3],selected:0,status:'已完成'}
  p3.clips=[clip3]

  const r3=await healClipSpeech({
    p:p3,g:g3,clip:clip3,v:v3,segment:1,
    ops:{
      repair:async()=>{},
      judgeSpeech:async()=>({verdict:'redo_video',reason:'开头多说5字',correction:'第0秒直接从「木质板材」开口',source:'llm'}),
    },
    patchClip:async()=>true,
  })
  assert.equal(r3.healed,false)
  const retry=pickSmartSpeechRetry(p3)
  assert.ok(retry)
  assert.equal(retry.i,0)
  assert.equal(retry.correction,'第0秒直接从「木质板材」开口')

  // alignTextToRows handles multi-row split cleanly
  const aligned=alignTextToRows(
    [{start:0,end:2,text:'得按老规矩来'},{start:2.1,end:5,text:'摆在台面上刚好'}],
    '得按老规矩来，摆在台面上刚好',
  )
  assert.equal(aligned.length,2)
  assert.equal(aligned.map(r=>r.text).join(''),'得按老规矩来，摆在台面上刚好')
})
