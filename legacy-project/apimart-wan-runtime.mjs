import { createHash, randomUUID } from 'node:crypto';

const terminal = status => ['completed', 'succeeded', 'success', 'failed', 'cancelled', 'canceled', 'expired'].includes(String(status).toLowerCase());

// Only the relay uses this service. Reservations survive restarts and cover all devices.
export function createApimartWanRuntime({ getDb, baseUrl, getToken, fetchImpl = (...args) => fetch(...args), limit = 4, now = Date.now }) {
  let initialized = false;
  let reconciliation;
  let checkedAt = -Infinity;
  const cache = new Map();
  const pending = new Map();
  let uploadTail = Promise.resolve();
  function db() {
    const database = getDb();
    if (!initialized) {
      database.exec(`CREATE TABLE IF NOT EXISTS apimart_wan_admissions (
        owner TEXT PRIMARY KEY, task_id TEXT, phase TEXT NOT NULL, updated_at INTEGER NOT NULL
      ); CREATE INDEX IF NOT EXISTS idx_apimart_wan_admissions_phase ON apimart_wan_admissions(phase)`);
      // Adopt tasks submitted by the old scheduler before accepting any new work.
      if (database.prepare("SELECT 1 FROM sqlite_master WHERE name='painting_batch_runs'").get()) {
        database.prepare(`INSERT OR IGNORE INTO apimart_wan_admissions(owner, task_id, phase, updated_at)
          SELECT 'batch:' || t.id, replace(t.seedance_task_id, 'apimart-wan3_', ''),
            CASE WHEN t.seedance_task_id <> '' THEN 'active' ELSE 'unknown' END, ?
          FROM painting_batch_tasks t JOIN painting_batch_runs r ON t.batch_run_id=r.batch_run_id
          WHERE r.model='apimart-wan3.0-video' AND t.status NOT IN ('completed','video_succeeded','saving_to_library')
          AND (t.seedance_task_id <> '' OR t.status IN ('submitting_seedance','needs_review'))`).run(now());
      }
      if (database.prepare("SELECT 1 FROM sqlite_master WHERE name='person_replacement_jobs'").get()) {
        const insert = database.prepare('INSERT OR IGNORE INTO apimart_wan_admissions VALUES (?, ?, ?, ?)');
        for (const row of database.prepare('SELECT id, data FROM person_replacement_jobs').all()) {
          const job = JSON.parse(row.data);
          if (job.model !== 'apimart-wan3.0-video' || job.stage === 'completed' || job.generatedUrl || job.generationTaskFailed) continue;
          if (job.generationTaskId || ['submitting_generation', 'awaiting_confirmation'].includes(job.stage)) {
            insert.run(`edit:${row.id}`, job.generationTaskId || null, job.generationTaskId ? 'active' : 'unknown', now());
          }
        }
      }
      initialized = true;
    }
    return database;
  }
  function observe(id, payload) {
    if (payload?.data?.id && payload.data.id !== id) return;
    if (terminal(payload?.data?.status)) db().prepare("UPDATE apimart_wan_admissions SET phase='done', updated_at=? WHERE task_id=?").run(now(), id);
  }
  async function reconcile() {
    if (reconciliation) return reconciliation;
    if (now() - checkedAt < 10000) return;
    checkedAt = now();
    reconciliation = (async () => {
      const rows = db().prepare("SELECT DISTINCT task_id FROM apimart_wan_admissions WHERE phase='active'").all();
      await Promise.all(rows.map(async row => {
        try {
          const response = await fetchImpl(`${baseUrl}/tasks/${encodeURIComponent(row.task_id)}?language=zh`, {
            headers: { Authorization: `Bearer ${getToken()}` }, signal: AbortSignal.timeout(15000),
          });
          const payload = await response.json();
          if (response.ok && !payload.error && (!payload.code || payload.code === 200)) observe(row.task_id, payload);
        } catch { /* Query failure never authorizes another paid submission. */ }
      }));
    })();
    try { await reconciliation; } finally { reconciliation = null; }
  }
  function reserve(owner) {
    const database = db();
    database.exec('BEGIN IMMEDIATE');
    try {
      const previous = database.prepare('SELECT phase FROM apimart_wan_admissions WHERE owner=?').get(owner);
      if (previous && previous.phase !== 'done') throw Object.assign(new Error('原第三方请求尚未确认结束，请先查询原任务，避免重复扣费。'), { statusCode: 409, definite: true });
      const count = database.prepare("SELECT COUNT(*) AS n FROM apimart_wan_admissions WHERE phase <> 'done'").get().n;
      if (count >= limit) throw Object.assign(new Error(`第三方视频正在排队：全站最多同时 ${limit} 个在途任务，请稍后再试。`), { statusCode: 429, definite: true, apimartCapacity: true });
      database.prepare("INSERT OR REPLACE INTO apimart_wan_admissions VALUES (?, NULL, 'unknown', ?)").run(owner, now());
      database.exec('COMMIT');
    } catch (error) { database.exec('ROLLBACK'); throw error; }
  }
  function release(owner) { db().prepare("UPDATE apimart_wan_admissions SET phase='done', updated_at=? WHERE owner=?").run(now(), owner); }
  function bindTask(owner, id) {
    db().prepare("INSERT OR REPLACE INTO apimart_wan_admissions VALUES (?, ?, 'active', ?)").run(owner, id, now());
  }
  async function request(url, options = {}, owner = `manual:${randomUUID()}`) {
    const { apimartOwner, ...upstreamOptions } = options;
    owner = apimartOwner || owner;
    options = upstreamOptions;
    const address = String(url);
    if (address === `${baseUrl}/videos/generations` && options.method === 'POST' && JSON.parse(options.body || '{}').model === 'wan3.0-video') {
      await reconcile();
      reserve(owner);
      // There is deliberately no retry here: a lost response may already be charged.
      const response = await fetchImpl(url, options);
      const payload = await response.clone().json().catch(() => null);
      const id = payload?.data?.[0]?.task_id;
      if (response.ok && !payload?.error && (!payload?.code || payload.code === 200) && id) {
        db().prepare("UPDATE apimart_wan_admissions SET task_id=?, phase='active', updated_at=? WHERE owner=?").run(id, now(), owner);
      } else if ((response.status >= 400 && response.status < 500 && ![408, 504].includes(response.status))
        || (response.ok && Number(payload?.code) >= 400 && Number(payload?.code) < 500)) release(owner);
      return response;
    }
    const response = await fetchImpl(url, options);
    if (address.startsWith(`${baseUrl}/tasks/`) && (!options.method || options.method === 'GET')) {
      const id = decodeURIComponent(new URL(address).pathname.split('/').at(-1));
      const payload = await response.clone().json().catch(() => null);
      if (response.ok && !payload?.error && (!payload?.code || payload.code === 200)) observe(id, payload);
    }
    return response;
  }
  async function uploadImage(file) {
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || bytes.length > 20 * 1024 * 1024) {
      throw Object.assign(new Error('第三方参考图仅支持 JPEG、PNG、WebP，且不能超过20MB。'), { statusCode: 400 });
    }
    const hash = createHash('sha256').update(getToken()).update(file.type).update(bytes).digest('hex');
    const existing = cache.get(hash);
    if (existing && existing.expires > now()) return existing.url;
    if (pending.has(hash)) return pending.get(hash);
    const upload = uploadTail.catch(() => {}).then(async () => {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: file.type }), file.name || 'reference.jpg');
      const response = await fetchImpl(`${baseUrl}/uploads/images?retention_days=3`, {
        method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: form, signal: AbortSignal.timeout(60000),
      });
      const payload = await response.json().catch(() => null);
      const url = payload?.url || payload?.data?.url;
      if (!response.ok || payload?.error || !/^https:\/\//i.test(url || '')) {
        throw Object.assign(new Error(`第三方参考图托管失败：${payload?.error?.message || payload?.message || `HTTP ${response.status}`}。尚未提交视频任务。`), { statusCode: 502 });
      }
      const expires = Math.min(now() + 12 * 3600000, Date.parse(payload.expires_at || payload.data?.expires_at || '') - 3600000 || Infinity);
      cache.delete(hash);
      cache.set(hash, { url, expires });
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      return url;
    });
    pending.set(hash, upload);
    uploadTail = upload;
    try { return await upload; } finally { pending.delete(hash); }
  }
  return { request, uploadImage, release, reconcile, bindTask };
}
