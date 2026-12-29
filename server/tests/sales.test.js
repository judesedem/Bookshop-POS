// Purpose: Integration tests for /api/v1/sales covering pricing snapshots, stock, bill_no, races, and idempotency.
// Seeds isolated products, customers, and deliveries per test via createTestApp() with no shared state.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

/**
 * Insert a supplier directly into the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @returns {Promise<{ supplier_id: string, name: string, phone: string, active: boolean }>} Seeded supplier.
 */
async function seedSupplier(store) {
  const supplier = {
    supplier_id: generateId(),
    name: 'Aki-Ola Publications',
    phone: '0240000000',
    active: true,
  };

  await store.transaction((draft) => {
    draft.supplier.push(supplier);
  });

  return supplier;
}

/**
 * Insert a product directly into the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @param {{
 *   supplier_id: string,
 *   name?: string,
 *   selling_price?: number,
 *   latest_cost?: number,
 *   quantity?: number,
 *   active?: boolean,
 * }} options - Product fields.
 * @returns {Promise<Record<string, unknown>>} Seeded product.
 */
async function seedProduct(store, options) {
  const product = {
    product_id: generateId(),
    barcode: null,
    type: 'book',
    name: options.name ?? 'Core Maths JHS 1',
    level_id: generateId(),
    brand_id: null,
    supplier_id: options.supplier_id,
    selling_price: options.selling_price ?? 5000,
    latest_cost: options.latest_cost ?? 3200,
    quantity: options.quantity ?? 0,
    low_stock_level: 5,
    active: options.active ?? true,
  };

  await store.transaction((draft) => {
    draft.product.push(product);
  });

  return product;
}

/**
 * Insert a customer directly into the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @param {{ name?: string, active?: boolean }} [overrides={}] - Field overrides.
 * @returns {Promise<Record<string, unknown>>} Seeded customer.
 */
async function seedCustomer(store, overrides = {}) {
  const customer = {
    customer_id: generateId(),
    name: overrides.name ?? 'Kwame Mensah',
    phone: '0241111111',
    type: 'customer',
    credit_limit: 50000,
    active: overrides.active ?? true,
  };

  await store.transaction((draft) => {
    draft.customer.push(customer);
  });

  return customer;
}

describe('Stage 10: /api/v1/sales', () => {
  let app;
  let store;
  let authHeader;
  let cleanup;

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('creates a sale (201), copies selling_price and latest_cost, decreases stock, and assigns bill_no', async () => {
    const supplier = await seedSupplier(store);
    const book = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'English JHS 2',
      selling_price: 4500,
      latest_cost: 2800,
      quantity: 10,
    });
    const key = generateId();

    const res = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', key)
      .send({
        sold_at: '2026-11-20T12:00:00Z',
        lines: [{ product_id: book.product_id, quantity: 3 }],
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      sale_id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      ),
      bill_no: 'B-000001',
      sold_at: '2026-11-20T12:00:00.000Z',
      customer_id: null,
      customer_name: null,
      amount_paid: 13500,
      idempotency_key: key,
      lines: [
        {
          sale_id: res.body.data.sale_id,
          product_id: book.product_id,
          product_name: book.name,
          quantity: 3,
          unit_price: 4500,
          line_total: 13500,
        },
      ],
      total: 13500,
      balance_due: 0,
      voided: false,
      voided_at: null,
    });

    const updatedProduct = store.read('product').find((p) => p.product_id === book.product_id);
    expect(updatedProduct.quantity).toBe(7);

    // The stored line keeps the buying price for reports, and the name for later receipts.
    expect(store.read('sale_item')).toEqual([
      {
        sale_id: res.body.data.sale_id,
        product_id: book.product_id,
        product_name: book.name,
        quantity: 3,
        unit_price: 4500,
        unit_cost: 2800,
      },
    ]);
  });

  it('issues consecutive bill numbers and does not consume a bill_no on a failed sale', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 5,
    });

    const first = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: product.product_id, quantity: 2 }] });
    expect(first.status).toBe(201);
    expect(first.body.data.bill_no).toBe('B-000001');

    // Failed over-stock sale (requesting 10 when only 3 left) must NOT advance bill_no.
    const failed = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: product.product_id, quantity: 10 }] });
    expect(failed.status).toBe(409);

    const second = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: product.product_id, quantity: 1 }] });
    expect(second.status).toBe(201);
    expect(second.body.data.bill_no).toBe('B-000002');
  });

  it('gives 10 concurrent sales unique bill numbers and accurate final stock', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 25,
    });

    const requests = Array.from({ length: 10 }, () =>
      request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send({ lines: [{ product_id: product.product_id, quantity: 2 }] }),
    );

    const responses = await Promise.all(requests);
    for (const res of responses) {
      expect(res.status).toBe(201);
    }

    const billNumbers = responses.map((r) => r.body.data.bill_no);
    expect(new Set(billNumbers).size).toBe(10);

    const updated = store.read('product').find((p) => p.product_id === product.product_id);
    expect(updated.quantity).toBe(5);
  });

  it('handles the last-unit race so only one of two concurrent sales of 1 succeeds', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 1,
    });

    const [firstRes, secondRes] = await Promise.all([
      request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send({ lines: [{ product_id: product.product_id, quantity: 1 }] }),
      request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send({ lines: [{ product_id: product.product_id, quantity: 1 }] }),
    ]);

    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const updated = store.read('product').find((p) => p.product_id === product.product_id);
    expect(updated.quantity).toBe(0);
  });

  it('rejects invalid products, duplicates, bad quantities, client-sent prices/totals, bad payment, and bad customers', async () => {
    const supplier = await seedSupplier(store);
    const activeProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 2000,
      quantity: 10,
    });
    const inactiveProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      active: false,
      quantity: 10,
    });
    const activeCustomer = await seedCustomer(store, { name: 'Active Buyer' });
    const inactiveCustomer = await seedCustomer(store, { name: 'Old Buyer', active: false });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    const invalidPayloads = [
      // Unknown product
      { lines: [{ product_id: missingUuid, quantity: 1 }] },
      // Inactive product
      { lines: [{ product_id: inactiveProduct.product_id, quantity: 1 }] },
      // Duplicate product lines
      {
        lines: [
          { product_id: activeProduct.product_id, quantity: 1 },
          { product_id: activeProduct.product_id, quantity: 2 },
        ],
      },
      // Quantity 0, negative, fractional
      { lines: [{ product_id: activeProduct.product_id, quantity: 0 }] },
      { lines: [{ product_id: activeProduct.product_id, quantity: -1 }] },
      { lines: [{ product_id: activeProduct.product_id, quantity: 1.5 }] },
      // Empty lines
      { lines: [] },
      // Client-sent unit_price, total, or bill_no (unknown fields)
      { lines: [{ product_id: activeProduct.product_id, quantity: 1, unit_price: 100 }] },
      { total: 100, lines: [{ product_id: activeProduct.product_id, quantity: 1 }] },
      { bill_no: 'B-999999', lines: [{ product_id: activeProduct.product_id, quantity: 1 }] },
      // amount_paid above total (total is 2000)
      { amount_paid: 2500, lines: [{ product_id: activeProduct.product_id, quantity: 1 }] },
      // Credit sale (amount_paid < total) without customer_id
      { amount_paid: 1000, lines: [{ product_id: activeProduct.product_id, quantity: 1 }] },
      // Unknown customer
      {
        customer_id: missingUuid,
        amount_paid: 1000,
        lines: [{ product_id: activeProduct.product_id, quantity: 1 }],
      },
      // Inactive customer
      {
        customer_id: inactiveCustomer.customer_id,
        amount_paid: 1000,
        lines: [{ product_id: activeProduct.product_id, quantity: 1 }],
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Valid credit sale with active customer succeeds.
    const creditSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: activeCustomer.customer_id,
        amount_paid: 1000,
        lines: [{ product_id: activeProduct.product_id, quantity: 1 }],
      });
    expect(creditSale.status).toBe(201);
    expect(creditSale.body.data.customer_id).toBe(activeCustomer.customer_id);
    expect(creditSale.body.data.amount_paid).toBe(1000);
    expect(creditSale.body.data.total).toBe(2000);
  });

  it('keeps original sale_item unit_price and unit_cost even after the product price changes', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 4000,
      latest_cost: 2500,
      quantity: 10,
    });

    const created = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: product.product_id, quantity: 2 }] });
    expect(created.status).toBe(201);

    // Change product selling_price and latest_cost afterwards.
    await store.transaction((draft) => {
      const index = draft.product.findIndex((p) => p.product_id === product.product_id);
      draft.product[index] = { ...draft.product[index], selling_price: 9999, latest_cost: 7777 };
    });

    const fetched = await request(app)
      .get(`/api/v1/sales/${created.body.data.sale_id}`)
      .set(authHeader);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.total).toBe(8000);
    expect(fetched.body.data.lines[0]).toMatchObject({
      unit_price: 4000,
      line_total: 8000,
    });
    // Why: unit_cost is the shop's buying price, so it stays on the stored item for reports
    // but is never sent in a sale response that a front end might print on a receipt.
    expect(fetched.body.data.lines[0]).not.toHaveProperty('unit_cost');
    expect(store.read('sale_item')[0]).toMatchObject({ unit_price: 4000, unit_cost: 2500 });
  });

  it('rolls back atomically when one line is valid and another line exceeds stock', async () => {
    const supplier = await seedSupplier(store);
    const validProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Notebook A4',
      quantity: 10,
    });
    const lowStockProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Ruler 30cm',
      quantity: 2,
    });

    const res = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        lines: [
          { product_id: validProduct.product_id, quantity: 3 },
          { product_id: lowStockProduct.product_id, quantity: 5 },
        ],
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.message).toContain('Ruler 30cm');
    expect(res.body.error.message).toContain('2');

    // Confirm nothing changed in stock, sales, sale_items, or bill_no counter.
    expect(
      store.read('product').find((p) => p.product_id === validProduct.product_id).quantity,
    ).toBe(10);
    expect(
      store.read('product').find((p) => p.product_id === lowStockProduct.product_id).quantity,
    ).toBe(2);
    expect(store.read('sale')).toEqual([]);
    expect(store.read('sale_item')).toEqual([]);
    expect(store.read('counters')).toEqual({ bill_no: 0 });
  });

  it('enforces Idempotency-Key: replays with 200, rejects payload mismatch with 422, handles concurrent replay, and rejects missing/bad keys', async () => {
    const supplier = await seedSupplier(store);
    const prodA = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Book A',
      quantity: 10,
    });
    const prodB = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Book B',
      quantity: 10,
    });

    // Missing or malformed Idempotency-Key -> 400.
    const missingKey = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .send({ lines: [{ product_id: prodA.product_id, quantity: 1 }] });
    expect(missingKey.status).toBe(400);

    const badKey = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', 'not-a-uuid')
      .send({ lines: [{ product_id: prodA.product_id, quantity: 1 }] });
    expect(badKey.status).toBe(400);

    // Same key + same payload (lines reversed on retry) -> first 201, second 200, stock deducted once.
    const replayKey = generateId();
    const first = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', replayKey)
      .send({
        lines: [
          { product_id: prodA.product_id, quantity: 2 },
          { product_id: prodB.product_id, quantity: 1 },
        ],
      });
    expect(first.status).toBe(201);

    const replay = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', replayKey)
      .send({
        lines: [
          { product_id: prodB.product_id, quantity: 1 },
          { product_id: prodA.product_id, quantity: 2 },
        ],
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(first.body.data);
    expect(store.read('sale')).toHaveLength(1);
    expect(store.read('product').find((p) => p.product_id === prodA.product_id).quantity).toBe(8);

    // Same key + DIFFERENT payload -> 422.
    const mismatch = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', replayKey)
      .send({ lines: [{ product_id: prodA.product_id, quantity: 5 }] });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error.code).toBe('UNPROCESSABLE_ENTITY');

    // Same key sent concurrently twice -> exactly one sale created ([200, 201]).
    const concurrentKey = generateId();
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', concurrentKey)
        .send({ lines: [{ product_id: prodB.product_id, quantity: 3 }] }),
      request(app)
        .post('/api/v1/sales')
        .set(authHeader)
        .set('Idempotency-Key', concurrentKey)
        .send({ lines: [{ product_id: prodB.product_id, quantity: 3 }] }),
    ]);

    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 201]);
    expect(c1.body.data).toEqual(c2.body.data);
    expect(store.read('sale')).toHaveLength(2);
    expect(store.read('product').find((p) => p.product_id === prodB.product_id).quantity).toBe(6);
  });

  it('lists sales newest first with filters and limit cap, and supports get by ID and 404', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 20,
    });
    const customer = await seedCustomer(store);

    const s1 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        sold_at: '2026-11-01T10:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(s1.status).toBe(201);

    const s2 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        sold_at: '2026-11-10T10:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(s2.status).toBe(201);

    const s3 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        sold_at: '2026-11-20T10:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(s3.status).toBe(201);

    const allRes = await request(app).get('/api/v1/sales').set(authHeader);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.map((s) => s.sale_id)).toEqual([
      s3.body.data.sale_id,
      s2.body.data.sale_id,
      s1.body.data.sale_id,
    ]);
    expect(allRes.body.meta).toEqual({ page: 1, limit: 20, total: 3, total_pages: 1 });

    const byCustomer = await request(app)
      .get(`/api/v1/sales?customer_id=${customer.customer_id}`)
      .set(authHeader);
    expect(byCustomer.status).toBe(200);
    expect(byCustomer.body.data.map((s) => s.sale_id)).toEqual([s2.body.data.sale_id]);

    const byBillNo = await request(app)
      .get(`/api/v1/sales?bill_no=${s1.body.data.bill_no}`)
      .set(authHeader);
    expect(byBillNo.status).toBe(200);
    expect(byBillNo.body.data.map((s) => s.sale_id)).toEqual([s1.body.data.sale_id]);

    const byDate = await request(app)
      .get('/api/v1/sales?from=2026-11-05&to=2026-11-15')
      .set(authHeader);
    expect(byDate.status).toBe(200);
    expect(byDate.body.data.map((s) => s.sale_id)).toEqual([s2.body.data.sale_id]);

    const overLimit = await request(app).get('/api/v1/sales?limit=101').set(authHeader);
    expect(overLimit.status).toBe(400);

    const getOne = await request(app).get(`/api/v1/sales/${s2.body.data.sale_id}`).set(authHeader);
    expect(getOne.status).toBe(200);
    expect(getOne.body.data).toEqual(s2.body.data);

    const missing = await request(app)
      .get('/api/v1/sales/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 401 UNAUTHORIZED on every sales endpoint when called without a token', async () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const [postRes, listRes, getRes] = await Promise.all([
      request(app).post('/api/v1/sales').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/sales'),
      request(app).get(`/api/v1/sales/${id}`),
    ]);

    for (const res of [postRes, listRes, getRes]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
