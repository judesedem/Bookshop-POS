// Purpose: Integration tests for Idempotency-Key on every money and stock write besides sales.
// Proves a double tap or retry records exactly one payment, delivery, return, or adjustment.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

/**
 * Seed a supplier, a product with stock, a customer, and one credit sale of 2 units (balance 10000).
 *
 * @param {import('../src/store/index.js').store} store - Isolated test store.
 * @returns {Promise<{ supplier: object, product: object, customer: object, sale: object }>} Seeded records.
 */
async function seedShop(store) {
  const supplier = {
    supplier_id: generateId(),
    name: 'Aki-Ola Publications',
    phone: null,
    active: true,
  };
  const product = {
    product_id: generateId(),
    barcode: null,
    type: 'book',
    name: 'Core Maths JHS 1',
    level_id: generateId(),
    brand_id: null,
    supplier_id: supplier.supplier_id,
    selling_price: 5000,
    latest_cost: 3000,
    quantity: 20,
    low_stock_level: 2,
    active: true,
  };
  const customer = {
    customer_id: generateId(),
    name: 'Ama Mensah',
    phone: null,
    type: 'customer',
    credit_limit: null,
    active: true,
  };
  const sale = {
    sale_id: generateId(),
    bill_no: 'B-000001',
    sold_at: '2026-12-01T09:00:00.000Z',
    customer_id: customer.customer_id,
    amount_paid: 0,
    idempotency_key: generateId(),
  };

  await store.transaction((draft) => {
    draft.supplier.push(supplier);
    draft.product.push(product);
    draft.customer.push(customer);
    // Why: A delivery gives the supplier a balance of 60000 so supplier payments are allowed.
    const deliveryId = generateId();
    draft.delivery.push({
      delivery_id: deliveryId,
      supplier_id: supplier.supplier_id,
      delivered_at: '2026-11-30T09:00:00.000Z',
      idempotency_key: generateId(),
    });
    draft.delivery_item.push({
      delivery_id: deliveryId,
      product_id: product.product_id,
      quantity: 20,
      unit_cost: 3000,
    });
    draft.sale.push(sale);
    draft.sale_item.push({
      sale_id: sale.sale_id,
      product_id: product.product_id,
      quantity: 2,
      unit_price: 5000,
      unit_cost: 3000,
    });
    draft.counters.bill_no = 1;
  });

  return { supplier, product, customer, sale };
}

/**
 * Build one valid request body per protected endpoint from the seeded records.
 *
 * @param {{ supplier: object, product: object, customer: object, sale: object }} shop - Seeded records.
 * @returns {Array<{ path: string, collection: string, body: object, changed: object }>} Endpoint cases.
 */
function buildCases(shop) {
  return [
    {
      path: '/api/v1/customer-payments',
      collection: 'customer_payment',
      body: { customer_id: shop.customer.customer_id, amount: 4000, note: 'cash' },
      changed: { customer_id: shop.customer.customer_id, amount: 3000, note: 'cash' },
    },
    {
      path: '/api/v1/supplier-payments',
      collection: 'supplier_payment',
      body: { supplier_id: shop.supplier.supplier_id, amount: 10000 },
      changed: { supplier_id: shop.supplier.supplier_id, amount: 10000, note: 'different' },
    },
    {
      path: '/api/v1/deliveries',
      collection: 'delivery',
      body: {
        supplier_id: shop.supplier.supplier_id,
        lines: [{ product_id: shop.product.product_id, quantity: 20, unit_cost: 3000 }],
      },
      changed: {
        supplier_id: shop.supplier.supplier_id,
        lines: [{ product_id: shop.product.product_id, quantity: 21, unit_cost: 3000 }],
      },
    },
    {
      path: '/api/v1/sale-returns',
      collection: 'sale_return',
      body: {
        sale_id: shop.sale.sale_id,
        product_id: shop.product.product_id,
        quantity: 1,
        reason: 'torn cover',
      },
      changed: {
        sale_id: shop.sale.sale_id,
        product_id: shop.product.product_id,
        quantity: 1,
        reason: 'wrong book',
      },
    },
    {
      path: '/api/v1/supplier-returns',
      collection: 'supplier_return',
      body: { product_id: shop.product.product_id, quantity: 2, unit_cost: 3000 },
      changed: { product_id: shop.product.product_id, quantity: 2, unit_cost: 2500 },
    },
    {
      path: '/api/v1/stock-adjustments',
      collection: 'stock_adjustment',
      body: { product_id: shop.product.product_id, quantity: -1, reason: 'damaged' },
      changed: { product_id: shop.product.product_id, quantity: -1, reason: 'lost' },
    },
  ];
}

describe('Idempotency-Key on payments, deliveries, returns, and adjustments', () => {
  let app;
  let store;
  let authHeader;
  let cleanup;
  let shop;

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp());
    shop = await seedShop(store);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('rejects every write without a valid Idempotency-Key header and saves nothing', async () => {
    for (const testCase of buildCases(shop)) {
      const before = store.read(testCase.collection).length;

      const missing = await request(app).post(testCase.path).set(authHeader).send(testCase.body);
      expect(missing.status, `missing key on ${testCase.path}`).toBe(400);
      expect(missing.body.error.code).toBe('VALIDATION_ERROR');
      expect(missing.body.error.message).toContain('Idempotency-Key header must be a valid UUID');

      const invalid = await request(app)
        .post(testCase.path)
        .set(authHeader)
        .set('Idempotency-Key', 'not-a-uuid')
        .send(testCase.body);
      expect(invalid.status, `invalid key on ${testCase.path}`).toBe(400);

      expect(store.read(testCase.collection)).toHaveLength(before);
    }
  });

  it('records a double tap (two concurrent identical requests) exactly once', async () => {
    for (const testCase of buildCases(shop)) {
      const before = store.read(testCase.collection).length;
      const key = generateId();
      const send = () =>
        request(app)
          .post(testCase.path)
          .set(authHeader)
          .set('Idempotency-Key', key)
          .send(testCase.body);

      const [first, second] = await Promise.all([send(), send()]);

      expect([first.status, second.status].sort(), testCase.path).toEqual([200, 201]);
      expect(second.body.data).toEqual(first.body.data);
      expect(store.read(testCase.collection), testCase.path).toHaveLength(before + 1);
    }
  });

  it('keeps money and stock correct after a double tap on each write', async () => {
    const cases = buildCases(shop);
    const key = () => generateId();
    const twice = async (testCase) => {
      const k = key();
      for (let i = 0; i < 2; i += 1) {
        await request(app)
          .post(testCase.path)
          .set(authHeader)
          .set('Idempotency-Key', k)
          .send(testCase.body);
      }
    };

    // Customer owed 10000; one 4000 payment must leave 6000 (it left 2000 before the fix).
    await twice(cases[0]);
    const customerBalance = await request(app)
      .get(`/api/v1/customers/${shop.customer.customer_id}/balance`)
      .set(authHeader);
    expect(customerBalance.body.data.balance_owed).toBe(6000);

    // Stock started at 20; one delivery of 20 must give 40 (it gave 60 before the fix).
    await twice(cases[2]);
    expect(store.read('product')[0].quantity).toBe(40);

    // One returned book from the credit sale: credited once, restocked once.
    await twice(cases[3]);
    const returns = store.read('sale_return');
    expect(returns).toHaveLength(1);
    expect(returns[0].refund_total).toBe(5000);
    expect(store.read('product')[0].quantity).toBe(41);

    // One write-off of 1 unit.
    await twice(cases[5]);
    expect(store.read('product')[0].quantity).toBe(40);
  });

  it('replays a payment that cleared the whole balance instead of failing the overpayment check', async () => {
    const key = generateId();
    const body = { customer_id: shop.customer.customer_id, amount: 10000 };

    const first = await request(app)
      .post('/api/v1/customer-payments')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send(body);
    expect(first.status).toBe(201);

    // Why: The balance is now 0, so a fresh 10000 payment would be a 409 overpayment. A retry with
    // the same key must instead tell the client the payment is already saved.
    const retry = await request(app)
      .post('/api/v1/customer-payments')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send(body);
    expect(retry.status).toBe(200);
    expect(retry.body.data.payment_id).toBe(first.body.data.payment_id);

    const fresh = await request(app)
      .post('/api/v1/customer-payments')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send(body);
    expect(fresh.status).toBe(409);
  });

  it('returns 422 when a key is reused with a different request, and saves nothing new', async () => {
    for (const testCase of buildCases(shop)) {
      const key = generateId();
      const first = await request(app)
        .post(testCase.path)
        .set(authHeader)
        .set('Idempotency-Key', key)
        .send(testCase.body);
      expect(first.status, testCase.path).toBe(201);
      const afterFirst = store.read(testCase.collection).length;

      const reused = await request(app)
        .post(testCase.path)
        .set(authHeader)
        .set('Idempotency-Key', key)
        .send(testCase.changed);
      expect(reused.status, testCase.path).toBe(422);
      expect(reused.body.error.code).toBe('UNPROCESSABLE_ENTITY');
      expect(store.read(testCase.collection)).toHaveLength(afterFirst);
    }
  });

  it('treats a retry that omits the date as the same request, but a different date as a new one', async () => {
    const key = generateId();
    const withDate = {
      supplier_id: shop.supplier.supplier_id,
      amount: 5000,
      paid_at: '2026-12-01T10:00:00.000Z',
    };

    const first = await request(app)
      .post('/api/v1/supplier-payments')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send(withDate);
    expect(first.status).toBe(201);

    const sameDateOtherFormat = await request(app)
      .post('/api/v1/supplier-payments')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send({ ...withDate, paid_at: '2026-12-01T10:00:00Z' });
    expect(sameDateOtherFormat.status).toBe(200);

    const otherDate = await request(app)
      .post('/api/v1/supplier-payments')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send({ ...withDate, paid_at: '2026-11-30T10:00:00.000Z' });
    expect(otherDate.status).toBe(422);

    const omitted = { supplier_id: shop.supplier.supplier_id, amount: 2500 };
    const omittedKey = generateId();
    const created = await request(app)
      .post('/api/v1/supplier-payments')
      .set(authHeader)
      .set('Idempotency-Key', omittedKey)
      .send(omitted);
    const retried = await request(app)
      .post('/api/v1/supplier-payments')
      .set(authHeader)
      .set('Idempotency-Key', omittedKey)
      .send(omitted);
    expect(created.status).toBe(201);
    expect(retried.status).toBe(200);
    expect(retried.body.data.paid_at).toBe(created.body.data.paid_at);
  });

  it('matches delivery lines regardless of their order on retry', async () => {
    const second = {
      product_id: generateId(),
      barcode: null,
      type: 'book',
      name: 'English JHS 1',
      level_id: generateId(),
      brand_id: null,
      supplier_id: shop.supplier.supplier_id,
      selling_price: 4000,
      latest_cost: 2500,
      quantity: 0,
      low_stock_level: 2,
      active: true,
    };
    await store.transaction((draft) => {
      draft.product.push(second);
    });

    const key = generateId();
    const lineA = { product_id: shop.product.product_id, quantity: 5, unit_cost: 3000 };
    const lineB = { product_id: second.product_id, quantity: 7, unit_cost: 2500 };

    const first = await request(app)
      .post('/api/v1/deliveries')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send({ supplier_id: shop.supplier.supplier_id, lines: [lineA, lineB] });
    const reordered = await request(app)
      .post('/api/v1/deliveries')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send({ supplier_id: shop.supplier.supplier_id, lines: [lineB, lineA] });

    expect(first.status).toBe(201);
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.delivery_id).toBe(first.body.data.delivery_id);
    expect(reordered.body.data.total).toBe(5 * 3000 + 7 * 2500);
  });

  it('still records two separate payments when the client sends two different keys', async () => {
    const body = { customer_id: shop.customer.customer_id, amount: 4000 };
    const [a, b] = await Promise.all([
      request(app)
        .post('/api/v1/customer-payments')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send(body),
      request(app)
        .post('/api/v1/customer-payments')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send(body),
    ]);

    expect([a.status, b.status]).toEqual([201, 201]);
    expect(store.read('customer_payment')).toHaveLength(2);
  });
});
