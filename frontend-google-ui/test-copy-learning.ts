import test from 'node:test';
import assert from 'node:assert/strict';
import { feedCopyToModelLearning, regenerateCopy, rewriteCopy, saveCopyLibraryItem } from './src/lib/copywriting.ts';

test('换版与存库保留来源，普通学习不当爆款，仿写按候选回执展示',async t=>{
  const prior=globalThis.fetch;
  t.after(()=>{globalThis.fetch=prior;});
  const receipts=['first','retry','first'].map(id=>({id}));
  const item={candidateId:'new',parentCandidateId:'old',taskId:'task',referenceUseId:'use',fullText:'牡丹摆台'};
  const marks:boolean[]=[];
  globalThis.fetch=async(url,opts)=>{
    const body=JSON.parse(String(opts?.body || '{}'));
    switch(url){
      case '/api/copy/regenerate':
        assert.equal(body.target.parentCandidateId,'old');
        assert.equal(body.target.taskId,'task');
        return Response.json({copy:item});
      case '/api/copy/library':
        assert.equal(body.candidateId,item.candidateId);
        assert.equal(body.referenceUseId,item.referenceUseId);
        return Response.json({item});
      case '/api/model-learning/capture':
        marks.push(body.markAsHit);
        return Response.json({id:'sample'});
      case '/api/copy/rewrite':return Response.json({taskId:'task'});
      case '/api/copy/tasks/task':return Response.json({status:'done',learningUsage:{id:'retry'},
        versions:receipts.map((learningUsage,i)=>({candidateId:'c'+i,learningUsage}))});
      default:throw new Error('Unexpected request');
    }
  };
  const next=await regenerateCopy({}, {taskId:'task',parentCandidateId:'old',mode:'stable',direction:'开头',targetLength:150});
  const saved=await saveCopyLibraryItem({candidateId:next.candidateId,referenceUseId:next.referenceUseId,fullText:next.fullText});
  for(const starred of [false,true])await feedCopyToModelLearning({text:saved.fullText,starred,candidateId:saved.candidateId});
  assert.deepEqual(marks,[false,true]);
  const result=await rewriteCopy('家里客厅再小也别空',{});
  assert.deepEqual(result.versions.map(v=>v.learningUsage),receipts);
});
