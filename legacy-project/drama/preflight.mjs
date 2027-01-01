import {spoken} from './narration.mjs'
import {shotOffscreen} from './plan.mjs'

const READABLE_RE=/[^\s\p{P}]/gu
const PAUSE_RE=/[，。！？；、,.!?;:]/gu
const SPEC_DENSE_RE=/(?:\d+(?:\.\d+)?|[一二三四五六七八九十两]+)\s*(?:厘米|公分|毫米|cm|mm|克|千克|公斤|毫升|ml|元|块|折|寸|米)(?:\s*(?:乘以?|[x×*]))?/i
const DANGLING_START_RE=/^(?:而且|并且|但是|不过|所以|然后|接着|于是|同时|或者)/

const charCount=s=>(spoken(String(s||'')).match(READABLE_RE)||[]).length
const pauseCount=s=>(String(s||'').match(PAUSE_RE)||[]).length

// Estimate the speaker's real speaking pace (readable chars / sec) from original ASR rows.
// Falls back to 3.8 chars/sec if source rows are unavailable or too short.
export function estimateSpeakerPace(rows){
  if(!Array.isArray(rows)||!rows.length)return 3.8
  let totalChars=0,totalSec=0
  for(const r of rows){
    const start=Number(r?.start),end=Number(r?.end)
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start+.25)continue
    const span=end-start
    const chars=charCount(r.text)
    if(chars<2||span>20)continue
    // Subtract internal pause time so we measure active articulation speed.
    const pauses=Math.max(0,pauseCount(r.text)-1)*.18
    const active=Math.max(.2,span-Math.min(span*.35,pauses))
    totalChars+=chars
    totalSec+=active
  }
  if(totalChars<12||totalSec<2.5)return 3.8
  const cps=totalChars/totalSec
  return Math.round(Math.max(2.6,Math.min(5.2,cps))*100)/100
}

// Estimate how many seconds a line will take to speak naturally, including punctuation pauses and tail margin.
export function estimateSpeechSeconds(text,charsPerSec=3.8){
  const chars=charCount(text)
  if(!chars)return 0
  const pauses=pauseCount(text)
  const pauseSec=pauses*.18
  return Number(((chars/charsPerSec)+pauseSec+.35).toFixed(2))
}

function pickAllowedSeconds(needed,current,maxSeg,allowed){
  if(Array.isArray(allowed)&&allowed.length){
    const valid=allowed.filter(n=>Number.isInteger(n)&&n>=current&&n<=maxSeg).sort((a,b)=>a-b)
    return valid.find(n=>n>=needed)??valid.at(-1)??current
  }
  return Math.min(maxSeg,Math.max(current,Math.ceil(needed)))
}

function distributeDelta(shots,delta){
  if(!(delta>0)||!shots?.length)return
  const spokenShots=shots.filter(s=>String(s.text||'').trim())
  const targets=spokenShots.length?spokenShots:shots
  // Give extra seconds to the densest spoken shots first so integer sum stays exact.
  const ranked=[...targets].sort((a,b)=>(charCount(b.text)/Math.max(1,b.seconds))-(charCount(a.text)/Math.max(1,a.seconds)))
  for(let left=delta,idx=0;left>0;left--,idx=(idx+1)%ranked.length){
    ranked[idx].seconds=Number(ranked[idx].seconds||0)+1
  }
}

// Run pre-flight feasibility checks and safe auto-optimizations before spending money on video generation.
// Mutates plan in-place safely (preserving shot sum invariants) and returns { pace, fixes, warnings, tips }.
export function preflightPlan(p,plan){
  const fixes=[],warnings=[],tips=[]
  if(!plan?.groups?.length)return {pace:3.8,fixes,warnings,tips}
  const pace=estimateSpeakerPace(p?.rows)
  const maxSeg=Math.min(Number(p?.segmentMax)||15,15)
  const allowed=Array.isArray(p?.allowedSeconds)&&p.allowedSeconds.length?p.allowedSeconds:null
  let totalAdded=0
  const maxTotalAdd=p?.auto&&Number(p?.limit)>0
    ?Math.max(0,Math.floor(Number(p.limit)-(Number(plan.billable??plan.duration)||0)))
    :12

  for(const [i,g] of plan.groups.entries()){
    if(g.at!=null||!Array.isArray(g.shots)||!g.shots.length)continue
    // 1. Ensure pure product close-up shots with speech are explicitly marked offscreen:true
    // so video prompts keep mouths closed and downstream auto-repair can freely patch audio.
    for(const s of g.shots){
      if(s.text&&s.speaker&&s.speaker!=='旁白'&&!s.offscreen&&shotOffscreen(g,s)){
        s.offscreen=true
        fixes.push({segment:i+1,kind:'offscreen',detail:`第 ${i+1} 段纯特写镜头已自动标记为画外音，方便无损修音`})
      }
    }

    const segText=g.shots.map(s=>s.text||'').join('').trim()
    if(!segText)continue
    const est=estimateSpeechSeconds(segText,pace)
    const chars=charCount(segText)

    // 2. Voice-aware speech density check + safe auto-expansion
    if(est>g.seconds*1.08){
      const desired=Math.min(maxSeg,Math.ceil(est))
      const candidate=pickAllowedSeconds(desired,g.seconds,maxSeg,allowed)
      const delta=candidate-g.seconds
      if(delta>0&&totalAdded+delta<=maxTotalAdd){
        const prevSec=g.seconds
        g.seconds=candidate
        distributeDelta(g.shots,delta)
        totalAdded+=delta
        fixes.push({
          segment:i+1,
          kind:'duration',
          from:prevSec,
          to:candidate,
          detail:`第 ${i+1} 段台词偏密（${chars}字/${prevSec}秒，按原片语速约需${Math.ceil(est)}秒），已自动延长至 ${candidate} 秒防抢词`,
        })
      }
    }

    // Re-check after any expansion; if still overcrowded, emit actionable warning.
    if(est>g.seconds*1.18){
      warnings.push(`第 ${i+1} 段台词仍偏密（${chars}字/${g.seconds}秒，按原片语速约需 ${Math.ceil(est)} 秒），建议拆分或精简几字以免语速过快`)
    }

    // 3. Flag dense spec lines on on-screen talking heads as a gentle tip
    const onScreenSpec=g.shots.some(s=>s.text&&!s.offscreen&&s.speaker!=='旁白'&&SPEC_DENSE_RE.test(s.text))
    if(onScreenSpec&&chars/Math.max(1,g.seconds)>3.8){
      tips.push(`第 ${i+1} 段含尺寸/参数且台词偏密，建议尽量用商品特写画外音呈现，降低口播念错风险`)
    }

    // 4. Flag dangling conjunction starts (segment 2+) that tempt video models to ad-lib a subject
    if(i>0&&DANGLING_START_RE.test(segText)){
      tips.push(`第 ${i+1} 段以连接词开头（「${segText.slice(0,4)}…」），已加强防抢词提示`)
    }
  }

  if(totalAdded>0){
    const mainDur=plan.groups.filter(g=>g.at==null).reduce((n,g)=>n+Number(g.seconds||0),0)
    const billDur=plan.groups.reduce((n,g)=>n+Number(g.seconds||0),0)
    plan.duration=mainDur
    if(plan.billable!=null)plan.billable=billDur
  }

  return {pace,fixes,warnings,tips}
}
