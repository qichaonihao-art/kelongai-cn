// Short-lived progress only. Never store API credentials, request headers or media bytes.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const DAY = 86_400_000;

export function createTaskCheckpoints(directory, now = Date.now) {
  mkdirSync(directory, {recursive:true});
  const db = new DatabaseSync(path.join(directory, 'task-checkpoints.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS checkpoints(
      scope TEXT NOT NULL, id TEXT NOT NULL, expires INTEGER NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(scope,id));
    CREATE INDEX IF NOT EXISTS checkpoint_expiry ON checkpoints(expires);`);
  const put = db.prepare('INSERT OR REPLACE INTO checkpoints VALUES(?,?,?,?)');
  const get = db.prepare('SELECT payload FROM checkpoints WHERE scope=? AND id=? AND expires>?');
  const drop = db.prepare('DELETE FROM checkpoints WHERE scope=? AND id=?');
  const prune = db.prepare('DELETE FROM checkpoints WHERE expires<=?');
  const list = db.prepare('SELECT id,expires,payload FROM checkpoints WHERE scope=? AND expires>?');
  function cleanup() { prune.run(now()); }
  cleanup();
  const timer = setInterval(() => {
    try { cleanup(); } catch (e) { console.warn('[checkpoints] cleanup',e.code); }
  }, 600_000);
  timer.unref();
  return {
    put(scope, id, value, expires) {
      try {
        put.run(scope,String(id),expires,JSON.stringify(value));
        return true;
      } catch (error) {
        // A failed checkpoint must not turn already-paid work into a failed job.
        console.warn('[checkpoints] write failed',scope,error.code);
        return false;
      }
    },
    get(scope, id) {
      const row = get.get(scope,String(id),now());
      return row && JSON.parse(row.payload);
    },
    delete(scope, id) {
      try { drop.run(scope,String(id)); }
      catch (e) { console.warn('[checkpoints] delete failed',scope,e.code); }
    },
    entries(scope) { return list.all(scope,now()).map(row=>[row.id,JSON.parse(row.payload),row.expires]); },
    close() { clearInterval(timer); db.close(); },
  };
}

// Unknown provider outcomes must never trigger a background paid retry.
export function readSavedJob(store, scope, id) {
  const job = store?.get(scope,id);
  if (job && ['queued','running'].includes(job.status)) {
    job.errorCode = 'JOB_INTERRUPTED';
    job.error = job.status === 'queued' ? '服务重启时任务尚在排队，请手动继续。'
      : '处理期间服务重启，最后一次请求可能已计费。请核对后手动继续，已完成的步骤将尽量复用。';
    job.status = 'failed';
  }
  return job;
}
