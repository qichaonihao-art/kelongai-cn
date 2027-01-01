import {deliveryReview,speechHold,speechRetry,withSubtitleText} from './captions.mjs'
import {shotOffscreen} from './plan.mjs'
import {planSpeechPatch} from './voice-check.mjs'
import {heuristicJudge,safeToAutoPass} from './speech-judge.mjs'

const READABLE_RE=/[^\s\p{P}]/u

export function recordHeal(p,entry){
  p.healLog??=[]
  p.healLog.push({...entry,at:Date.now()})
  if(p.healLog.length>30)p.healLog.splice(0,p.healLog.length-30)
}

// Map approved script text onto ASR rows while keeping exact ASR timestamps.
export function alignTextToRows(rows,expected){
  if(!Array.isArray(rows)||!rows.length||!String(expected||'').trim())return null
  const expChars=Array.from(String(expected))
  const readableIdx=[]
  for(let i=0;i<expChars.length;i++)if(READABLE_RE.test(expChars[i]))readableIdx.push(i)
  const expLen=readableIdx.length
  const rowLens=rows.map(r=>Array.from(String(r?.text||'')).filter(c=>READABLE_RE.test(c)).length)
  const gotLen=rowLens.reduce((a,b)=>a+b,0)
  if(!expLen||!gotLen)return null
  let prevPos=0,cumGot=0
  const out=[]
  for(let k=0;k<rows.length;k++){
    cumGot+=rowLens[k]
    if(k===rows.length-1){
      out.push(withSubtitleText(rows[k],expChars.slice(prevPos).join('').trim()||rows[k].text))
      break
    }
    let targetCount=expLen===gotLen?cumGot:Math.round((cumGot/gotLen)*expLen)
    targetCount=Math.max(1,Math.min(expLen-1,targetCount))
    let cutPos=(readableIdx[targetCount-1]??0)+1
    while(cutPos<expChars.length&&/[，。！？；、,.!?;:：”’」』）】]/.test(expChars[cutPos]))cutPos++
    if(cutPos<=prevPos)cutPos=Math.min(expChars.length,prevPos+1)
    const slice=expChars.slice(prevPos,cutPos).join('').trim()
    out.push(withSubtitleText(rows[k],slice||rows[k].text))
    prevPos=cutPos
  }
  return out
}

function stripSpeechWarning(warning){
  return String(warning||'').split(' · ')
    .filter(s=>s&&!/实说与|审定稿|确认文案|字幕纠错/.test(s))
    .join(' · ')
}

// Tiered self-healing for a single completed clip:
// L1: Semantic judge auto-pass for ASR homophones / harmless format differences (zero cost)
// L2a: Automatic cloned-voice speech patch (partial or full, with native TTS rate) for fixable typos
export async function healClipSpeech({p,g,clip,v,segment,ops,patchClip,save,recordFlow}){
  if(!p?.quality||p.kind!=='video'||!v||v.accepted||v.dubRequired)return {healed:false,status:'skip'}
  const hold=speechHold(p,v)
  if(!hold)return {healed:false,status:'clean'}
  const shots=(g?.shots||[]).filter(s=>s.text?.trim())
  if(!shots.length)return {healed:false,status:'no_speech'}
  const expected=shots.map(s=>s.text).join('')
  const recognized=(v.rows||[]).map(r=>r.text||'').join('')
  const speaker=shots[0].speaker
  const singleSpeaker=Boolean(speaker&&shots.every(s=>s.speaker===speaker))
  const pureOffscreen=shots.every(s=>s.speaker==='旁白'||shotOffscreen(g,s))
  const ref=singleSpeaker?(p.bindings?.find(b=>b.name===speaker)??p.actors?.find(a=>a.name===speaker)):null
  const hasVoiceClone=Boolean(
    singleSpeaker&&p.voiceConsent&&p.extract&&ops?.repair&&
    ref?.mode==='source'&&ref.voice&&p.samples?.some(s=>s.voice===ref.voice)
  )

  // L1: Semantic speech arbiter (only when ASR actually captured speech)
  let judge=v.judge
  if(recognized.trim()&&!v.judgeDone){
    const ctx={product:p.product||'',expected,recognized,offscreen:pureOffscreen,seconds:v.seconds,hasVoiceClone}
    try{
      judge=typeof ops?.judgeSpeech==='function'?await ops.judgeSpeech(ctx):heuristicJudge(ctx)
    }catch{
      judge=heuristicJudge(ctx)
    }
    v.judge=judge
    v.judgeDone=true
    if(judge?.verdict==='pass'&&safeToAutoPass(expected,recognized)){
      const aligned=alignTextToRows(v.rows,expected)
      if(aligned)v.approvedRows=aligned
      v.autoPass=true
      v.autoSpelling=true
      v.applyEdits=true
      v.warning=stripSpeechWarning(v.warning)
      v.selfHealed='语义核对通过（同音识别已自动校正字幕）'
      recordHeal(p,{segment,tier:'L1',action:'语义核对放行',reason:judge.reason,outcome:'ok'})
      recordFlow?.(p,'智能自愈','完成',{segment,tier:'L1',action:'语义核对放行',reason:judge.reason})
      save?.()
      return {healed:true,tier:'L1',action:'pass',judge}
    }
  }

  // L2a: Low-cost automatic cloned-voice speech patch (offscreen or minor on-screen typo)
  const canAutoPatch=Boolean(
    hasVoiceClone&&typeof patchClip==='function'&&!v.autoPatchAttempted&&!v.repaired&&
    (pureOffscreen||judge?.verdict==='patch_partial'||judge?.verdict==='patch_full')
  )
  if(canAutoPatch){
    const mode=pureOffscreen||judge?.verdict==='patch_full'?'full':undefined
    const plan=planSpeechPatch(p,v,{mode})
    if(plan){
      const prevSelected=clip.selected
      v.autoPatchAttempted=true
      save?.()
      const ok=await patchClip(p,g,clip,v,plan).catch(()=>false)
      if(ok&&clip.selected!==prevSelected){
        const patched=clip.versions[clip.selected]
        const stillBlocked=Boolean(speechHold(p,patched))
        const tailOk=patched.seconds-(patched.rows?.at(-1)?.end??0)>=.08
        if(!stillBlocked&&tailOk){
          const label=plan.mode==='full'?'已自动全段原声重配':'已自动局部修错字'
          patched.selfHealed=label
          patched.warning=stripSpeechWarning(patched.warning)
          recordHeal(p,{segment,tier:'L2',action:label,reason:judge?.reason||'口播错字自动修复',outcome:'ok'})
          recordFlow?.(p,'智能自愈','完成',{segment,tier:'L2',action:label,mode:plan.mode})
          save?.()
          return {healed:true,tier:'L2',action:'patch',mode:plan.mode,judge}
        }
        // Roll back to original clip if patched version didn't cleanly pass verification
        clip.selected=prevSelected
        recordHeal(p,{segment,tier:'L2',action:'自动修音复检未通过',reason:'已保留原版，转入后续策略',outcome:'fallback'})
        save?.()
      }
    }
  }

  return {healed:false,status:'unresolved',judge}
}

// Smart batch-level redo selector: prefers semantic judge's targeted correction prompt,
// falls back to deterministic speechRetry(p).
export function pickSmartSpeechRetry(p){
  const used=Array.isArray(p.redoHistory)?p.redoHistory:(p.redoUsed?[p.redoUsed]:[])
  const maxRedos=Number.isInteger(p.redoMax)?p.redoMax:(Array.isArray(p.redoHistory)?2:1)
  if(!p.auto||!p.copyRun||!p.allowSpeechRedo||used.length>=maxRedos||!p.redoSeconds||!['la','h3','sdxx'].includes(p.provider))return null
  for(const [i,c] of p.clips.entries()){
    if(used.some(r=>r.i===i))continue
    const v=c.versions[c.selected]
    if(!v?.rows?.length||v.accepted||v.repaired||v.dubRequired||v.group.seconds>p.redoSeconds||
       v.group.shots.some(s=>s.text&&s.speaker==='旁白')||!speechHold(p,v))continue
    if(v.judge?.verdict==='redo_video'&&v.judge.correction){
      return {i,kind:'speech',previous:c.selected,correction:v.judge.correction,reason:v.judge.reason}
    }
  }
  return speechRetry(p)||null
}
