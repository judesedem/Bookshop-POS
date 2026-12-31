// Purpose: Check the rules that protect money and access: the login token, Idempotency-Key, 401
// handling, error wording, and the figures joined together in api/shop.js.
// Run with "npm test" (Node's built-in test runner, no extra packages).

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { api } from '../src/api/client.js';
import { ApiError, errorText } from '../src/api/errors.js';
import { session } from '../src/api/session.js';
import { breakdown, buildLedger, listAll, loadSuppliers, summariseSale } from '../src/api/shop.js';
import { billNumber, isPhone } from '../src/lib/format.js';

let requests;
function answer(handler) {
  requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    const { status = 200, body = { data: null } } = handler({ url, ...options });
    return new Response(JSON.stringify(body), { status });
  };
}

beforeEach(() => session.end());

test('login keeps the token and later requests send it', async () => {
  answer(({ url }) => ({ body: { data: url.endsWith('/auth/login') ? { token: 'abc' } : [] } }));
  await api.login('shopkeeper', 'secret-word');
  await api.get('/levels');
  assert.equal(requests[0].headers.Authorization, undefined);
  assert.equal(requests[1].headers.Authorization, 'Bearer abc');
});

test('a wrong password is not reported as an expired session', async () => {
  answer(() => ({ status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'x' } } }));
  await assert.rejects(api.login('shopkeeper', 'nope'), /Wrong username or password/);
  assert.equal(session.wasExpired(), false);
});

test('401 ends the session, but not a newer one', async () => {
  session.start('old');
  answer(() => {
    session.start('new');
    return { status: 401 };
  });
  await assert.rejects(api.get('/levels'));
  assert.equal(session.getToken(), 'new');

  answer(() => ({ status: 401 }));
  await assert.rejects(api.get('/levels'));
  assert.equal(session.getToken(), null);
  assert.equal(session.wasExpired(), true);
});

test('money writes carry their key and report a replay', async () => {
  answer(() => ({ status: requests.length === 1 ? 201 : 200, body: { data: { sale_id: '1' } } }));
  const first = await api.postOnce('/sales', {}, 'key-1');
  const retry = await api.postOnce('/sales', {}, 'key-1');
  assert.deepEqual(
    requests.map((r) => r.headers['Idempotency-Key']),
    ['key-1', 'key-1'],
  );
  assert.equal(first.replayed, false);
  assert.equal(retry.replayed, true);
  assert.throws(() => api.postOnce('/sales', {}, null), /needs an Idempotency-Key/);
});

test('no answer from the server counts as uncertain', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('failed');
  };
  await assert.rejects(
    api.postOnce('/sales', {}, 'k'),
    (err) => err.isUncertain && err.code === 'NETWORK_ERROR',
  );
});

test('a sale stays unconfirmed until an answer proves it was not saved', () => {
  const after = (status, before) => new ApiError(status, 'X', 'x').mayBeSaved(before);
  assert.equal(after(0, false), true);
  assert.equal(after(503, false), true);
  assert.equal(after(409, true), false);
  // An expired login refuses the retry before the server looks for the earlier attempt.
  assert.equal(after(401, true), true);
  assert.equal(after(401, false), false);
  assert.equal(after(422, true), true);
});

test('listAll reads every page in order', async () => {
  answer(({ url }) => {
    const page = Number(new URLSearchParams(url.split('?')[1]).get('page'));
    return { body: { data: [page], meta: { total_pages: 6 } } };
  });
  assert.deepEqual(await listAll('/products'), [1, 2, 3, 4, 5, 6]);
});

test('a supplier missing from the balances list is settled', async () => {
  answer(({ url }) => {
    const data = url.includes('/suppliers/balances')
      ? [{ supplier_id: 'a', balance_owed: 700 }]
      : url.includes('/suppliers')
        ? [
            { supplier_id: 'b', name: 'B' },
            { supplier_id: 'a', name: 'A' },
          ]
        : [{ supplier_id: 'a', quantity: 3, latest_cost: 100, active: true }];
    return { body: { data, meta: { total_pages: 1 } } };
  });
  const [a, b] = await loadSuppliers();
  assert.deepEqual(
    [a.name, a.balance, a.status, a.titles, a.stock_value],
    ['A', 700, 'open', 1, 300],
  );
  assert.deepEqual([b.name, b.balance, b.status], ['B', 0, 'settled']);
});

test('the ledger runs oldest first with a running balance', () => {
  const ledger = buildLedger(
    {
      deliveries: [
        {
          delivery_id: 'd',
          delivered_at: '2026-12-01T08:00:00.000Z',
          total: 1000,
          lines: [{ product_id: 'p', quantity: 10 }],
        },
      ],
      payments: [
        { payment_id: 'm', paid_at: '2026-12-03T08:00:00.000Z', amount: 300, note: 'MoMo' },
      ],
      returns: [
        {
          return_id: 'r',
          returned_at: '2026-12-02T08:00:00.000Z',
          product_id: 'p',
          quantity: 2,
          total: 200,
          reason: 'Damaged',
        },
      ],
    },
    () => 'Maths',
  );
  assert.deepEqual(
    ledger.map((e) => [e.type, e.amount, e.balance]),
    [
      ['delivery', 1000, 1000],
      ['return', -200, 800],
      ['payment', -300, 500],
    ],
  );
});

test('sale status and net total follow its returns', () => {
  const sale = { total: 900, voided: false, lines: [{ quantity: 2 }, { quantity: 1 }] };
  assert.equal(summariseSale(sale, []).status, 'completed');
  assert.deepEqual(
    [summariseSale(sale, [{ quantity: 1, refund_total: 300 }])].map((s) => [
      s.status,
      s.net_total,
      s.units,
    ]),
    [['partially_returned', 600, 3]],
  );
  assert.equal(summariseSale(sale, [{ quantity: 3, refund_total: 900 }]).status, 'returned');
  assert.equal(
    summariseSale({ ...sale, voided: true }, [{ quantity: 3, refund_total: 900 }]).status,
    'voided',
  );
});

test('breakdown totals rows by group, highest revenue first', () => {
  const rows = [
    { type: 'pen', units: 1, revenue: 10, profit: 1 },
    { type: 'book', units: 2, revenue: 50, profit: 5 },
    { type: 'pen', units: 1, revenue: 10, profit: 1 },
  ];
  assert.deepEqual(
    breakdown(rows, (r) => ({ key: r.type, label: r.type })).map((g) => [
      g.key,
      g.units,
      g.revenue,
    ]),
    [
      ['book', 2, 50],
      ['pen', 2, 20],
    ],
  );
});

test('errors are worded for the shopkeeper', () => {
  assert.match(
    errorText(409, { details: [{ code: 'INSUFFICIENT_STOCK', requested: 4, available: 3 }] }),
    /4 requested, 3 available/,
  );
  assert.match(
    errorText(400, { details: [{ code: 'INACTIVE', field: 'lines.0.product_id' }] }),
    /chosen product is hidden/,
  );
  assert.match(errorText(429, {}), /Wait a minute/);
});

test('receipt numbers and phone numbers', () => {
  assert.equal(billNumber('12'), 'B-000012');
  assert.equal(billNumber('#b-000012'), 'B-000012');
  assert.equal(billNumber(''), '');
  assert.equal(isPhone('024 111 2222'), true);
  assert.equal(isPhone('+233 24 123 4567'), true);
  assert.equal(isPhone('123'), false);
});
