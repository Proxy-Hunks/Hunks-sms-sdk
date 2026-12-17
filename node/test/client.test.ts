import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HunksSMS, AuthenticationError, InsufficientBalanceError, RateLimitError, ServerError, ValidationError,
  NotFoundError, TimeoutError, CodeTimeoutError, ConnectionError, HunksError,
} from '../src/index.js';
import { mock } from './mock.js';

const mk = (baseUrl: string, extra = {}) => new HunksSMS({ apiKey: 'k_test', baseUrl, maxRetries: 2, ...extra });

test('sends X-API-Key, unwraps envelope, builds query', async () => {
  const m = await mock(() => ({ data: { serviceCode: 'wa', countryId: 187, userPrice: 0.5, available: 9, currency: 'USD' } }));
  const p = await mk(m.baseUrl).virtualNumbers.price('wa', 187);
  assert.equal(p.userPrice, 0.5);
  assert.equal(m.calls[0]!.headers['x-api-key'], 'k_test');
  assert.equal(m.calls[0]!.path, '/api/v1/reseller/virtual-numbers/price');
  assert.equal(m.calls[0]!.query.get('service'), 'wa');
  assert.match(String(m.calls[0]!.headers['user-agent']), /hunks-sms-node/);
  m.close();
});

test('countries/services/history map list payloads', async () => {
  const m = await mock((c) => {
    if (c.path.endsWith('/countries')) return { data: { countries: [{ id: 1 }], total: 1 } };
    if (c.path.endsWith('/services')) return { data: { services: [{ code: 'wa' }], total: 1 } };
    return { data: { activations: [{ activationId: 'a1' }], total: 1, limit: 20, offset: 0 } };
  });
  const c = mk(m.baseUrl);
  assert.equal((await c.virtualNumbers.countries())[0]!.id, 1);
  assert.equal((await c.virtualNumbers.services(1))[0]!.code, 'wa');
  const h = await c.virtualNumbers.history({ limit: 20 });
  assert.equal(h.items[0]!.activationId, 'a1');
  assert.equal(m.calls[2]!.query.get('limit'), '20');
  assert.equal(m.calls[2]!.query.has('offset'), false);
  m.close();
});

test('buy posts JSON and is NOT retried on 500', async () => {
  const m = await mock(() => ({ status: 500, errors: [{ message: 'Failed to buy number: x', code: 500 }] }));
  await assert.rejects(mk(m.baseUrl).virtualNumbers.buy('wa', 187), ServerError);
  assert.equal(m.calls.length, 1);
  assert.deepEqual(m.calls[0]!.body, { service: 'wa', country: 187 });
  m.close();
});

test('GET is retried on 500 then succeeds', async () => {
  const m = await mock((_c, n) => (n < 3 ? { status: 500 } : { data: { balance: 4.2, currency: 'USD' } }));
  const b = await mk(m.baseUrl).account.balance();
  assert.equal(b.balance, 4.2);
  assert.equal(m.calls.length, 3);
  m.close();
});

test('429 is retried for any method and honours Retry-After, then surfaces RateLimitError', async () => {
  const m = await mock(() => ({ status: 429, headers: { 'retry-after': '0.01' }, errors: [{ message: 'Too many', code: 429 }] }));
  const t0 = Date.now();
  await assert.rejects(mk(m.baseUrl, { maxRetries: 1 }).virtualNumbers.buy('wa', 1), (e: any) => e instanceof RateLimitError && e.status === 429);
  assert.equal(m.calls.length, 2);
  assert.ok(Date.now() - t0 < 2000);
  m.close();
});

test('error mapping', async () => {
  const cases: [number, string, any][] = [
    [401, 'Invalid API key', AuthenticationError],
    [403, 'Forbidden', AuthenticationError],
    [404, 'No', NotFoundError],
    [400, 'Insufficient balance', InsufficientBalanceError],
    [400, 'Number is no longer available', ValidationError],
  ];
  for (const [status, message, Cls] of cases) {
    const m = await mock(() => ({ status, errors: [{ message, code: status, customData: { a: 1 } }] }));
    await assert.rejects(mk(m.baseUrl).rentals.rent('US', 't'), (e: any) => {
      assert.ok(e instanceof Cls, `${status} -> ${Cls.name}`);
      assert.equal(e.message, message);
      assert.equal(e.status, status);
      assert.deepEqual(e.errors[0].customData, { a: 1 });
      return true;
    });
    m.close();
  }
});

test('insufficient balance reported on a 500 is still typed', async () => {
  const m = await mock(() => ({ status: 500, errors: [{ message: 'Failed: Insufficient balance', code: 500 }] }));
  await assert.rejects(mk(m.baseUrl).rentals.rent('US', 't'), InsufficientBalanceError);
  m.close();
});

test('non-JSON error page (proxy) -> ServerError, GET retried', async () => {
  const m = await mock(() => ({ status: 503, raw: '<html>H12</html>' }));
  await assert.rejects(mk(m.baseUrl, { maxRetries: 1 }).account.balance(), ServerError);
  assert.equal(m.calls.length, 2);
  m.close();
});

test('timeout', async () => {
  const m = await mock(() => ({ hang: true }));
  await assert.rejects(mk(m.baseUrl, { timeoutMs: 50, maxRetries: 0 }).account.balance(), TimeoutError);
  m.close();
});

test('connection refused', async () => {
  await assert.rejects(mk('http://127.0.0.1:1/api', { maxRetries: 0 }).account.balance(), ConnectionError);
});

test('apiKey required', () => {
  assert.throws(() => new HunksSMS({ apiKey: '' }), HunksError);
});

test('ids are URL-encoded and required', async () => {
  const m = await mock(() => ({ data: { activationId: 'a/b', status: 'waiting', code: null, fullText: null, verificationType: null, phoneNumber: '+1' } }));
  const c = mk(m.baseUrl);
  await c.virtualNumbers.status('a/b');
  assert.ok(m.calls[0]!.path.endsWith('/status/a%2Fb'));
  assert.throws(() => c.virtualNumbers.status(''), HunksError);
  m.close();
});

test('waitForCode returns when completed', async () => {
  const m = await mock((_c, n) => ({ data: n < 3
    ? { activationId: 'a', status: 'waiting', code: null, fullText: null, verificationType: null, phoneNumber: '+1' }
    : { activationId: 'a', status: 'completed', code: '123456', fullText: 'Your code 123456', verificationType: 'sms', phoneNumber: '+1' } }));
  const s = await mk(m.baseUrl).virtualNumbers.waitForCode('a', { intervalMs: 1000, timeoutMs: 10_000 });
  assert.equal(s.code, '123456');
  assert.equal(m.calls.length, 3);
  m.close();
});

test('waitForCode times out, optionally cancels', async () => {
  const m = await mock((c) => c.path.includes('/cancel/')
    ? { data: { activationId: 'a', status: 'cancelled', refundAmount: 0.5, balance: 1, currency: 'USD' } }
    : { data: { activationId: 'a', status: 'waiting', code: null, fullText: null, verificationType: null, phoneNumber: '+1' } });
  const c = mk(m.baseUrl);
  await assert.rejects(c.virtualNumbers.waitForCode('a', { intervalMs: 1000, timeoutMs: 1500 }), CodeTimeoutError);
  assert.ok(!m.calls.some((x) => x.path.includes('/cancel/')));
  await assert.rejects(c.virtualNumbers.waitForCode('a', { intervalMs: 1000, timeoutMs: 1500, cancelOnTimeout: true }), CodeTimeoutError);
  assert.ok(m.calls.some((x) => x.path.includes('/cancel/')));
  m.close();
});

test('waitForCode stops on cancelled and on abort', async () => {
  const m = await mock(() => ({ data: { activationId: 'a', status: 'cancelled', code: null, fullText: null, verificationType: null, phoneNumber: '+1' } }));
  await assert.rejects(mk(m.baseUrl).virtualNumbers.waitForCode('a'), /cancelled/);
  m.close();
  const m2 = await mock(() => ({ data: { activationId: 'a', status: 'waiting', code: null, fullText: null, verificationType: null, phoneNumber: '+1' } }));
  const ac = new AbortController();
  setTimeout(() => ac.abort(new Error('stop')), 100);
  await assert.rejects(mk(m2.baseUrl).virtualNumbers.waitForCode('a', { signal: ac.signal, intervalMs: 5000 }), /stop/);
  m2.close();
});

test('rentals + webhook routes', async () => {
  const m = await mock((c) => {
    if (c.path.endsWith('/rental/available')) return { data: { numbers: [{ e164: '+1415***23', token: 'tok', monthlyPrice: 3, currency: 'USD' }], total: 1, country: 'US' } };
    if (c.method === 'POST' && c.path.endsWith('/rental/numbers')) return { data: { rentalId: 'r1', e164: '+14155550123', monthlyPrice: 3, currency: 'USD' } };
    if (c.method === 'GET' && c.path.endsWith('/rental/numbers')) return { data: { rentals: [{ rentalId: 'r1' }], total: 1 } };
    if (c.path.includes('/rental/messages/')) return { data: { messages: [{ body: 'hi' }], total: 1 } };
    if (c.path.endsWith('/auto-renew')) return { data: { rentalId: 'r1', autoRenew: true } };
    if (c.path.endsWith('/webhook/test')) return { data: { message: 'Test event dispatched.' } };
    return { data: { webhookUrl: 'https://x.dev/h', webhookEnabled: true, webhookSecret: 'whsec_new' } };
  });
  const c = mk(m.baseUrl);
  const a = await c.rentals.available('US', { limit: 5 });
  assert.equal(a.numbers[0]!.token, 'tok');
  assert.equal(m.calls[0]!.query.get('limit'), '5');
  assert.equal((await c.rentals.rent('US', 'tok')).rentalId, 'r1');
  assert.deepEqual(m.calls[1]!.body, { country: 'US', token: 'tok' });
  assert.equal((await c.rentals.list()).total, 1);
  assert.equal((await c.rentals.messages('r1')).items[0]!.body, 'hi');
  assert.equal((await c.rentals.setAutoRenew('r1', true)).autoRenew, true);
  assert.equal(m.calls[4]!.method, 'PATCH');
  assert.deepEqual(m.calls[4]!.body, { autoRenew: true });
  const w = await c.webhook.update({ webhookUrl: 'https://x.dev/h', enabled: true, regenerateSecret: true });
  assert.equal(w.webhookSecret, 'whsec_new');
  assert.equal(m.calls[5]!.method, 'PATCH');
  assert.equal((await c.webhook.get()).webhookEnabled, true);
  assert.match((await c.webhook.test()).message, /dispatched/);
  m.close();
});
