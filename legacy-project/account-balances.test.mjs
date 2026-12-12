import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAliyunSignedUrl,
  buildVolcengineSignedRequest,
  createAccountBalanceService,
} from './account-balances.mjs';

test('Volcengine and Aliyun signers build valid signed requests', () => {
  const now = new Date('2026-12-12T03:00:00.000Z');
  const volc = buildVolcengineSignedRequest({
    accessKey: 'AKTEST123',
    secretKey: 'SKTEST456',
    now,
  });
  assert.equal(volc.url, 'https://billing.volcengineapi.com/?Action=QueryBalanceAcct&Version=2022-01-01');
  assert.equal(volc.headers['X-Date'], '20261212T030000Z');
  assert.match(volc.headers.Authorization, /^HMAC-SHA256 Credential=AKTEST123\/20261212\/cn-north-1\/billing\/request, SignedHeaders=host;x-content-sha256;x-date, Signature=[a-f0-9]{64}$/);

  const aliyunUrl = buildAliyunSignedUrl({
    accessKeyId: 'LTAI_TEST',
    accessKeySecret: 'SECRET_TEST',
    now,
    nonce: 'nonce123',
  });
  assert.ok(aliyunUrl.startsWith('https://business.aliyuncs.com/?'));
  assert.match(aliyunUrl, /Action=QueryAccountBalance/);
  assert.match(aliyunUrl, /Signature=/);
});

test('createAccountBalanceService parses both balances, caches results, and handles unconfigured state', async () => {
  let calls = 0;
  const service = createAccountBalanceService({
    getCredentials: () => ({
      volcAccessKey: 'AK1',
      volcSecretKey: 'SK1',
      aliyunAccessKeyId: 'LTAI1',
      aliyunAccessKeySecret: 'ASEC1',
    }),
    fetchImpl: async (url) => {
      calls += 1;
      if (String(url).includes('billing.volcengineapi.com')) {
        return new Response(JSON.stringify({
          Result: { AvailableBalance: '1,234.56', CashBalance: '1,200.00', ArrearsBalance: '0.00', CreditLimit: '0' },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        Success: true,
        Code: '200',
        Data: { AvailableAmount: '88.90', AvailableCashAmount: '88.90', CreditAmount: '0.00', Currency: 'CNY' },
      }), { status: 200 });
    },
  });

  const first = await service.getBalances();
  assert.equal(first.fromCache, false);
  assert.equal(calls, 2);
  assert.equal(first.accounts[0].status, 'ok');
  assert.equal(first.accounts[0].availableBalance, 1234.56);
  assert.equal(first.accounts[1].status, 'ok');
  assert.equal(first.accounts[1].availableBalance, 88.9);

  const second = await service.getBalances();
  assert.equal(second.fromCache, true);
  assert.equal(calls, 2);

  const unconfigured = createAccountBalanceService({ getCredentials: () => ({}) });
  const emptyRes = await unconfigured.getBalances();
  assert.equal(emptyRes.accounts[0].status, 'unconfigured');
  assert.equal(emptyRes.accounts[1].status, 'unconfigured');
});
