import test from 'node:test';
import assert from 'node:assert/strict';
import { openCopyQueue, QueueConflict } from './src/lib/copyQueueStore';

// Transaction-level stand-in for environments without a browser.
test('50 files survive reopening, progress does not recopy media, clear rejects stale writes', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const records = new Map<string, unknown>();
  let copies = 0;
  const db = {
    close() {},
    transaction() {
      const pending: (() => void)[] = [];
      let aborted = false;
      const tx = {
        abort() { aborted = true; },
        oncomplete: () => {}, onabort: () => {},
        objectStore: () => ({
          get(key: string) {
            const read = { result: structuredClone(records.get(key)), onsuccess: () => {} };
            pending.push(() => read.onsuccess());
            return read;
          },
          put(value: unknown, key: string) {
            if (key !== 'draft') copies++;
            records.set(key, structuredClone(value));
          },
          delete(key: string) { records.delete(key); },
        }),
      };
      queueMicrotask(() => {
        while (pending.length) pending.shift()!();
        if (aborted) tx.onabort(); else tx.oncomplete();
      });
      return tx;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open() {
      const req = { result: db, onsuccess: () => {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  const draft = {
    rows: Array.from({length:50}, (_, i) => ({
      key: String(i), revisions: ['修改后文案'],
      sourceId: i < 32 ? String(i + 1) : undefined,
      result: i < 30 ? {audioUrl: '/audio/' + i} : undefined,
      jobId: i === 30 || i === 31 ? 'job' + i : undefined,
      file: new File(['video' + i], i + '.mp4'),
    })),
    batchImages: {source:null, target:new File(['picture'], 'picture.jpg')},
  };
  const open = () => openCopyQueue<typeof draft>();
  const first = await open();
  await first.save(draft);
  await first.save(draft);
  assert.equal(copies, 19);
  first.close();
  const next = await open();
  const data = next.initial!;
  assert.equal(data.rows.length,50);
  assert.equal(data.rows.filter(r=>r.result).length,30);
  assert.equal(data.rows[29].result?.audioUrl,'/audio/29');
  assert.equal(data.rows[30].jobId,'job30');
  assert.equal(data.rows[31].jobId,'job31');
  assert.equal(await data.rows[49].file.text(),'video49');
  assert.equal(await data.batchImages.target.text(),'picture');
  assert.deepEqual(data.rows[30].revisions,['修改后文案']);
  const stale = await open();
  data.rows[32].sourceId='uploaded';
  await next.save(data);
  assert.equal(records.size,19);
  await next.save(null);
  await assert.rejects(stale.save(draft),QueueConflict);
  assert.equal(records.size,1);
  assert.equal((await open()).initial,null);
});
