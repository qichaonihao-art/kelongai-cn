import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareDirect, importDirect } from './library-direct.mjs';
const config = { bucket:'test', accessKeySecret:'secret', accessKeyId:'id', prefix:'library',
  useInternal:true, publicOrigin:'https://public.invalid', internalOrigin:'https://internal.invalid' };
test('OSS ticket limits scope, size and replay; imports only from internal endpoint', async t => {
  assert.equal(prepareDirect(config, -1, 'video/mp4'), null);
  assert.equal(prepareDirect(config, 42, 'text/html'), null);
  const { fields, id } = prepareDirect(config, 3, 'video/mp4');
  const policy = JSON.parse(Buffer.from(fields.policy, 'base64'));
  assert.deepEqual(policy.conditions.at(-1), ['content-length-range',3,3]);
  assert.equal(policy.conditions[1].key, fields.key);
  assert.ok(!JSON.stringify(fields).includes('secret'));
  let deleted = false, length = 2;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).origin, config.internalOrigin);
    assert.equal(new URL(url).pathname, '/' + fields.key);
    if (options.method === 'DELETE') deleted = true;
    return new Response('abc', { headers: { 'content-length': String(length) } });
  });
  await assert.rejects(importDirect(id, 'video/webm', assert.fail), /凭证/);
  await assert.rejects(importDirect(id, 'video/mp4', assert.fail), /校验/);
  length = 3;
  await importDirect(id, 'video/mp4', async (stream, size) => {
    assert.equal(size, 3);
    let data = '';
    for await (const chunk of stream) data += chunk;
    assert.equal(data, 'abc');
  });
  assert.ok(deleted);
  await assert.rejects(importDirect(id, 'video/mp4', assert.fail), /凭证/);
});
