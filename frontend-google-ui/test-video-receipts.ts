import assert from 'node:assert/strict';
import { createSeedanceTask } from './src/lib/creative';

Object.assign(globalThis,{window:new EventTarget()});
const id = 'a'.repeat(32);
const options = {submissionId:id, model:'doubao-seedance-2-6-flash-261215',prompt:'测试',
  duration:6,resolution:'480p',ratio:'9:16',generateAudio:false,watermark:false} as const;
let posts=0, queries=0;
globalThis.fetch = async (input,init) => {
  if (init?.method === 'POST') {
    posts++;
    assert.equal(new Headers(init.headers).get('X-Video-Submission-Id'),id);
    throw new TypeError('connection lost');
  }
  queries++;
  assert.equal(input,'/api/seedance/submissions/'+id);
  if (queries === 1) return new Response('',{status:502});
  if (queries === 2) return Response.json({submissionId:id},{status:202});
  return Response.json({taskId:'recovered',status:'queued'});
};
assert.equal((await createSeedanceTask(options)).taskId,'recovered');
assert.equal(posts,1);
assert.equal(queries,3);
console.log('PASS: lost POST and transient GET recovered without another POST');
