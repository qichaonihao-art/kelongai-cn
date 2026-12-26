import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {productContent,providerIssue} from './vision-input.mjs'

test('正背图按顺序内嵌，缩小识别图但不修改原始文件',async t=>{
 const root=mkdtempSync(join(tmpdir(),'drama-vision-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const file=id=>join(root,id)
 const refs=[['正面','front.png'],['背面','back.webp']]
 for(const [,id] of refs)execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:s=1200x2400','-frames:v','1',file(id)])
 const before=refs.map(([,id])=>readFileSync(file(id)))
 const input=await productContent(refs,file)
 for(const [i,[label,id]] of refs.entries()){
   assert.ok(input[2*i].text.includes(label))
   const url=input[2*i+1].image_url.url
   assert.match(url,/^data:image\/jpeg;base64,/)
   const size=execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height','-of','csv=p=0','pipe:0'],{input:Buffer.from(url.split(',')[1],'base64')})
   assert.equal(size.toString().trim(),'768,1536')
   assert.deepEqual(readFileSync(file(id)),before[i])
 }
 writeFileSync(file('back.webp'),'broken')
 await assert.rejects(productContent(refs,file),/商品背面图无法转换/)
})
test('参数异常返回阶段、类别和请求号，不回显原始素材地址或授权内容',()=>{
 const msg=providerIssue('豆包识别商品',{status:400,headers:new Headers({'x-request-id':'trace-42'})},{error:{code:'InvalidParameter',message:'failed to download image https://private/secret?auth=123'}})
 assert.equal(msg,'豆包识别商品 · HTTP 400 · InvalidParameter · 请核对素材下载 · 请求号 trace-42')
})
