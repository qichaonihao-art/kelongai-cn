import { createHash } from 'node:crypto';
import { DAY } from './task-checkpoints.mjs';

export async function fingerprintSubmission(body) {
  const hash = createHash('sha256');
  async function visit(value) {
    if (value instanceof Blob) {
      hash.update(JSON.stringify(['file', value.name, value.type, value.size]));
      for await (const chunk of value.stream()) hash.update(chunk);
    } else if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      if (!Array.isArray(value)) keys.sort();
      hash.update(JSON.stringify([Array.isArray(value), keys]));
      for (const key of keys) await visit(value[key]);
    } else hash.update(JSON.stringify([value]));
  }
  await visit(body);
  return hash.digest('hex');
}

// Only receipts survive restart. Never replay a potentially paid POST.
export function createVideoSubmissions(store) {
  const active = new Map();
  const scope = 'video-submit';
  const unknown = { code: 409, data: { uncertain: true, error: '提交结果待核实，请核对模型任务记录，避免重复计费。' } };
  function lookup(id) {
    const current = active.get(id);
    if (current) return current;
    const saved = store.get(scope, id);
    return saved?.code === 202 ? { ...unknown, fingerprint: saved.fingerprint } : saved;
  }
  function read(id) {
    const {code, data} = lookup(id) || {code:404, data:{error:'未找到提交记录'}};
    return {code, data};
  }
  function start(id, fingerprint, run, onPending) {
    const prior = lookup(id);
    if (prior) return prior.fingerprint === fingerprint ? read(id)
      : {code:409, data:{error:'提交编号已用于其他内容'}};
    if ([...active.values()].filter(job => job.code === 202).length >= 4) return {code:429, data:{error:'已有多条视频正在提交，请稍后再试'}};
    const job = {code:202, data:{submissionId:id}, fingerprint};
    if (!store.put(scope,id,job,Date.now()+DAY)) return {code:503, data:{error:'提交记录保存失败，未发送模型请求'}};
    active.set(id, job);
    function finish(code, data) {
      if (job.code !== 202) return;
      if (code === 200 && data?.taskId) {
        job.code = 200;
        job.data = {taskId:data.taskId, provider:data.provider, status:'queued'};
      } else if (data?.beforeSubmit) {
        job.code = 422;
        job.data = {error:'素材准备失败，尚未提交生成。' + String(data.error || '').slice(0,300)};
      } else if (code >= 500 || code === 408 || code === 200) {
        Object.assign(job, unknown);
        if (data?.diagnostic?.requestId) {
          job.data = {...unknown.data, error: (data.diagnostic.message || unknown.data.error)
            + '（请求编号：' + data.diagnostic.requestId + '）'};
        }
      } else {
        job.code = code;
        job.data = {error:String(data?.error || '提交失败').slice(0,600)};
      }
      if (store.put(scope,id,job,Date.now()+DAY)) active.delete(id);
      else setTimeout(() => active.delete(id), DAY).unref();
    }
    const pending = Promise.resolve().then(() => run(finish)).catch(() => finish(500)).finally(() => finish(500));
    onPending?.(pending);
    return {code:202, data:job.data};
  }
  return {read, start};
}
