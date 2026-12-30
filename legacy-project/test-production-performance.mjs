import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createVideoSubmissions, fingerprintSubmission } from './video-submissions.mjs';
import { createTaskCheckpoints } from './task-checkpoints.mjs';
import { createMediaProcessExecutor } from './media-process-queue.mjs';
import { createReferenceCache } from './reference-cache.mjs';

test('receipt survives restart, rejects changed payload, never retries unknown outcomes', async t => {
  const dir = await mkdtemp(join(tmpdir(),'receipts-'));
  const store = createTaskCheckpoints(dir);
  t.after(async () => { store.close(); await rm(dir,{recursive:true,force:true}); });
  const a = createVideoSubmissions(store);
  const hash = text => fingerprintSubmission({files:[new File([text],'ref.jpg')],prompt:'private'});
  const first = await hash('100');
  const second = await hash('101');
  assert.notEqual(first, second);
  let calls=0, release;
  const run = finish => { calls++; return new Promise(resolve => {
    release = () => { finish(200,{taskId:'model-1',response:{private:true}}); resolve(); };
  }); };
  assert.equal(a.start('id', first, run).code, 202);
  assert.equal(a.start('id', first, run).code, 202);
  assert.equal(a.start('id', second, run).code, 409);
  await tick();
  assert.equal(createVideoSubmissions(store).start('id',first,run).data.uncertain,true);
  release();
  await tick();
  assert.equal(createVideoSubmissions(store).start('id',first,run).data.taskId,'model-1');
  assert.doesNotMatch(JSON.stringify(store.entries('video-submit')),/private|ref.jpg/);
  a.start('timeout',first, finish => finish(504));
  await tick();
  assert.equal(a.start('timeout',first,run).data.uncertain,true);
  assert.equal(calls,1);
  assert.equal(createVideoSubmissions({get:()=>null,put:()=>false}).start('no',first,run).code,503);
});

test('two services share two audio slots, exclusive video runs before later audio', async () => {
  const order=[], release=[];
  const make = () => createMediaProcessExecutor(async (cmd,args) => {
    order.push(args.at(-1));
    assert.equal(args.filter(arg => arg === '-threads').length, 2);
    await new Promise(resolve=>release.push(resolve));
  });
  const a=make(), b=make();
  const audio=(exec,file)=>exec('ffmpeg',['-threads','1','-i','speech.wav', file]);
  const tasks=[audio(a,'a.mp3'),audio(b,'b.mp3'),b('ffmpeg',['-i','v.mp4','out.mp4']),audio(a,'c.mp3')];
  await tick();
  assert.deepEqual(order,['a.mp3','b.mp3']);
  release.shift()(); await tick();
  assert.equal(order.length,2);
  release.shift()(); await tick();
  assert.equal(order.at(-1),'out.mp4');
  release.shift()(); await tick();
  assert.equal(order.at(-1),'c.mp3');
  release.shift()();
  await Promise.all(tasks);
});

test('reference reuse coalesces work, separates variants, evicts and invalidates replacements', async t => {
  const dir=await mkdtemp(join(tmpdir(),'refs-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const spec={imagePath:join(dir,'ref.jpg')};
  await writeFile(spec.imagePath,'one');
  const cache=createReferenceCache({maxBytes:5});
  let calls=0;
  const get=(variant='file')=>cache(spec,variant,()=>String(++calls).repeat(4));
  assert.deepEqual(await Promise.all([get(),get()]),['1111','1111']);
  assert.equal(await get('inline'),'2222');
  assert.equal(await get(),'3333');
  await writeFile(spec.imagePath,'second');
  assert.equal(await get(),'4444');
  await assert.rejects(cache(spec,'error',()=>{throw Error('transient');}));
  assert.equal(await get('error'),'5555');
});

test('manual video returns before upstream, repeated POST recovers the same provider task', async t => {
  const root = await mkdtemp(join(tmpdir(),'video-post-'));
  process.env.RUNTIME_STATE_DIR = root;
  process.env.KELONG_SKIP_LISTEN = '1';
  process.env.SEEDANCE_API_KEY = 'test';
  const original = globalThis.fetch;
  t.after(async () => { globalThis.fetch = original; await rm(root,{recursive:true,force:true}); });
  let calls = 0, release;
  globalThis.fetch = async () => {
    calls++;
    await new Promise(resolve => { release = resolve; });
    return Response.json({id:'remote-id'});
  };
  const server = await import('./server.mjs');
  async function submit(prompt) {
    const listeners = {};
    const req = {headers:{host:'localhost','x-video-submission-id':'f'.repeat(32)},
      on(event,cb){listeners[event]=cb;return this;}};
    const res = {writeHead(code){this.code=code;},end(body){this.body=JSON.parse(body);}};
    queueMicrotask(()=>{listeners.data(JSON.stringify({prompt,model:'doubao-seedance-2-6-flash-261215',resolution:'480p',ratio:'9:16',duration:6}));listeners.end();});
    await server.handleSeedanceCreateTask(req,res);
    return res;
  }
  assert.equal((await submit('原始素材')).code,202);
  await tick();
  assert.equal((await submit('原始素材')).code,202);
  assert.equal((await submit('更改素材')).code,409);
  release();
  await tick();
  assert.equal((await submit('原始素材')).body.taskId,'remote-id');
  assert.equal(calls,1);
});

test('slow OSS falls back to local range; uploaded archive keeps its Chinese filename', async t => {
  const { PassThrough } = await import('node:stream');
  const { buffer } = await import('node:stream/consumers');
  const { mkdir } = await import('node:fs/promises');
  const { randomUUID } = await import('node:crypto');
  const root = await mkdtemp(join(tmpdir(),'oss-temp-'));
  process.env.RUNTIME_STATE_DIR = root;
  process.env.KELONG_SKIP_LISTEN = '1';
  const { handlePublicMediaRequest } = await import('./server.mjs');
  Object.assign(process.env, { OSS_BUCKET:'test', OSS_REGION:'test', OSS_ACCESS_KEY_ID:'test',
    OSS_ACCESS_KEY_SECRET:'test', OSS_PUBLIC_ENDPOINT:'https://public.test', OSS_INTERNAL_ENDPOINT:'https://internal.test',
    OSS_USE_INTERNAL:'1' });
  const name = randomUUID() + '_copy_package.tar.gz';
  const file = new URL('./.runtime-uploads/'+name,import.meta.url);
  await mkdir(new URL('.',file), {recursive:true});
  await writeFile(file,'example');
  let uploads=0, finish;
  const original = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = original;
    await rm(file,{force:true});
    await rm(root,{recursive:true,force:true});
  });
  globalThis.fetch = async (url,options) => {
    uploads++;
    assert.equal(new URL(url).host,'internal.test');
    await buffer(options.body);
    await new Promise(resolve=>{finish=resolve;});
    return new Response(null,{status:200});
  };
  async function read() {
    const res = new PassThrough();
    res.writeHead = (code,headers)=>Object.assign(res,{code,headers});
    const data = buffer(res);
    await handlePublicMediaRequest({ method:'GET', url:'/uploads/'+name+'?download=1&filename=文案合集.tar.gz',
      headers:{'user-agent':'Mozilla', range:'bytes=0-2'} },res,name);
    return {code:res.code, headers:res.headers, bytes:await data};
  }
  const local = await read();
  assert.equal(local.code,206);
  assert.equal(String(local.bytes),'exa');
  assert.match(local.headers['Content-Disposition'],/attachment/);
  finish(); await tick();
  const cloud = await read();
  assert.equal(cloud.code,302);
  const dest = new URL(cloud.headers.Location);
  assert.equal(dest.host,'public.test');
  assert.ok(dest.searchParams.get('response-content-disposition').includes(encodeURIComponent('文案合集.tar.gz')));
  assert.equal(uploads,1);
});
