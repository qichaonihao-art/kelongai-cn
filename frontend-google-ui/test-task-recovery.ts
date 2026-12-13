import test from 'node:test';
import assert from 'node:assert/strict';
import {pollCopyJob,UnconfirmedJob,loadSession,saveSession} from './src/lib/taskRecovery.ts';

test('read-only reconnect tolerates temporary errors and never resubmits',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  let calls=0;
  globalThis.fetch=async(url,opts)=>{
    assert.equal(url,'/api/copy-transfer/job/original');
    assert.equal(opts?.method??'GET','GET');
    calls++;
    if(calls===1) throw new Error('offline');
    if(calls===2) return new Response('bad gateway',{status:502});
    if(calls===3) return Response.json({status:'running',stage:'混音',percent:85});
    return Response.json({status:'completed',result:{outputId:'saved'}});
  };
  assert.deepEqual(await pollCopyJob('original',()=>{},undefined,undefined,1),{outputId:'saved'});
  assert.equal(calls,4);
  globalThis.fetch=async()=>Response.json({status:'failed',errorCode:'JOB_INTERRUPTED',error:'中断'});
  await assert.rejects(pollCopyJob('original',()=>{},undefined,undefined,1),UnconfirmedJob);
  globalThis.fetch=async()=>new Response('bad gateway',{status:502});
  await assert.rejects(pollCopyJob('original',()=>{},undefined,undefined,1),UnconfirmedJob);
});

test('draft recovery respects expiry and explicit removal',t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  const values=new Map<string,string>();
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem:(key:string)=>values.get(key),setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)
  }});
  t.after(()=>{if(previous) Object.defineProperty(globalThis,'sessionStorage',previous);else Reflect.deleteProperty(globalThis,'sessionStorage');});
  assert.ok(saveSession('key',{id:1},1000));
  assert.deepEqual(loadSession('key'),{id:1});
  saveSession('key',{id:2},-1);
  assert.equal(loadSession('key'),null);
  saveSession('key',{id:3},1000);
  saveSession('key',null,1000);
  assert.equal(loadSession('key'),null);
});

test('恢复原创与仿写只查旧任务，部分成功保留原候选编号',async t=>{
  const {pollOriginalTask,pollRewriteTask}=await import('./src/lib/copywriting.ts');
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    assert.equal(options?.method??'GET','GET');
    if(url==='/api/copy/tasks/original') return Response.json({status:'failed',copies:[{candidateId:'one',fullText:'已完成'}]});
    assert.equal(url,'/api/copy/tasks/rewrite');
    return Response.json({status:'done',versions:[{candidateId:'two',content:'仿写稿'}]});
  };
  const [copies,rewrite]=await Promise.all([pollOriginalTask('original'),pollRewriteTask('rewrite')]);
  assert.equal(copies[0].candidateId,'one');
  assert.equal(rewrite.versions[0].candidateId,'two');
});
