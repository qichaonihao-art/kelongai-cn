const digits='零一二三四五六七八九'
function number(n){
 n=Number(n)
 return n<10?digits[n]:(n<20?'':digits[Math.floor(n/10)])+'十'+(n%10?digits[n%10]:'')
}
function clock(h,m){
 return number(h)+'点'+(+m===0?'整':(+m<10?'零':'')+number(m)+'分')
}
export function spoken(text){
 return String(text||'')
  .replace(/(^|[^\d:：])(2[0-3]|[01]?\d)[:：]([0-5]\d)(?![\d:：])/g,(_,pre,h,m)=>pre+clock(h,m))
  .replace(/(上午|下午|晚上|早上|凌晨|中午|早晨|日的|号的|从|至|到)(2[0-3]|[01]?\d)([0-5]\d)(?=开始|结束|截止|开播)/g,(whole,pre,h,m)=>{
    if(/^(从|至|到)$/.test(pre)&&(!/月.{1,4}[日号]|上午|下午|凌晨|晚上|早晨|早上|中午|[点时]|\d[:：]\d/.test(text)||/^(19|20)$/.test(h)))return whole
    return pre+clock(h,m)
  })
  .replace(/(?<!\d)(2[0-3]|[01]?\d)[点时]([0-5]?\d)分(?!钟)/g,(_,h,m)=>clock(h,m))
  .replace(/(?<!\d)(1[0-2]|0?[1-9])月(3[01]|[12]\d|0?[1-9])([日号])/g,(_,m,d,unit)=>number(m)+'月'+number(d)+unit)
  .replace(/(20\d{2})([甲乙丙丁戊己庚辛壬癸])/gu,'$1，$2')
}
export function cleanAction(s){
 return String(s??'').replace(/(^|[。；，,;])\s*(?:画面)?(?:顶部|上方|下方|底部|居中)?(?:叠加|显示|出现|弹出|添加)?(?:字幕|花字|大字标题|屏幕文字)(?:显示|出现|弹出)?[：:]?\s*(?:“[^”]*”|「[^」]*」|[^。；，,;]*)/g,'$1')
}
