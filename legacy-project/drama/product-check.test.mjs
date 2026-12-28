import test from 'node:test'
import assert from 'node:assert/strict'
import {evidenceIssue} from './product-check.mjs'

test('核对口播款式，防止只改一两个字、只换目标名称或带入旧使用方式',()=>{
 const check=(original,current,quote)=>evidenceIssue({product:'三羊开泰摆台'},[{id:1,original,current}],quote)
 assert.ok(check('穿一双鸿运袜','祝大家三阳开泰','三阳开泰'))
 assert.ok(check('穿一双鸿运袜','穿双鸿运袜','鸿运袜'))
 assert.ok(check('穿一双鸿运袜','锦鲤聚财摆台','摆台'))
 assert.ok(check('红布叠好放枕头下','三羊开泰摆台，红布叠好放枕头下','摆台'))
 assert.ok(check('贴画贴在墙上','三羊开泰摆台贴在墙上','摆台'))
 assert.equal(check('穿一双鸿运袜','以前要穿红，今年摆上三阳开泰摆台','三阳开泰摆台'),'')
 assert.equal(check('穿一双鸿运袜','摆上三羊开泰摆台','鸿运袜').length>0,true)
})

test('穿红习俗不当作袜子，确实残留时指出当前稿的词',()=>{
 const issue=current=>evidenceIssue({product:'三羊开泰摆台'},[{id:4,original:'穿一双鸿运袜',current}],'三羊开泰摆台')
 assert.equal(issue('有人说过年要穿红，摆上三羊开泰摆台'),'')
 assert.match(issue('三羊开泰摆台，穿双鸿运袜'),/第4句含「穿双鸿运袜」/)
})
