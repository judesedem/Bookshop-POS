// Purpose: Integration tests for credit_limit=0 fix, customer returns (sale_return), and stock adjustments.
// Seeds isolated suppliers, products, and customers per test via createTestApp() with no shared state.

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
    name: options.name ?? 'Integrated Science JHS 2',
    level_id: generateId(),
    brand_id: null,
    supplier_id: options.supplier_id,
    selling_price: options.selling_price ?? 5000,
    latest_cost: options.latest_cost ?? 3000,
    quantity: options.quantity ?? 20,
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
 * @param {{ name?: string, credit_limit?: number | null, active?: boolean }} [overrides={}] - Field overrides.
 * @returns {Promise<Record<string, unknown>>} Seeded customer.
 */
async function seedCustomer(store, overrides = {}) {
  const customer = {
    customer_id: generateId(),
    name: overrides.name ?? 'Akosua Boateng',
    phone: '0243333333',
    type: 'customer',
    credit_limit: overrides.credit_limit === undefined ? 20000 : overrides.credit_limit,
    active: overrides.active ?? true,
  };

  await store.transaction((draft) => {
    draft.customer.push(customer);
  });

  return customer;
}

describe('Stage 12: Credit limit 0 fix, sale returns, and stock adjustments', () => {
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

  it('treats credit_limit 0 as no credit allowed (warns on credit sale, not on cash) and null as no limit', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 4000,
    });
    const zeroLimitCustomer = await seedCustomer(store, {
      name: 'No Credit Buyer',
      credit_limit: 0,
    });
    const nullLimitCustomer = await seedCustomer(store, {
      name: 'Unlimited Buyer',
      credit_limit: null,
    });

    // Fully paid sale to credit_limit=0 customer -> NO warning.
    const cashRes = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: zeroLimitCustomer.customer_id,
        amount_paid: 4000,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(cashRes.status).toBe(201);
    expect(cashRes.body.warnings).toBeUndefined();

    // Credit sale leaving balance 1000 (> 0): refused until confirmed, then 201 WITH the warning.
    const creditBody = {
      customer_id: zeroLimitCustomer.customer_id,
      amount_paid: 3000,
      lines: [{ product_id: product.product_id, quantity: 1 }],
    };
    const refused = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send(creditBody);
    expect(refused.status).toBe(409);
    expect(refused.body.error.details[0]).toMatchObject({
      code: 'CREDIT_LIMIT_EXCEEDED',
      credit_limit: 0,
      balance_owed: 1000,
    });

    const creditRes = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ ...creditBody, confirm_credit_limit: true });
    expect(creditRes.status).toBe(201);
    expect(creditRes.body.warnings).toEqual([
      expect.objectContaining({
        code: 'CREDIT_LIMIT_EXCEEDED',
        message: expect.stringContaining('1000'),
        credit_limit: 0,
        balance_before: 0,
        balance_owed: 1000,
      }),
    ]);

    const zeroBal = await request(app)
      .get(`/api/v1/customers/${zeroLimitCustomer.customer_id}/balance`)
      .set(authHeader);
    expect(zeroBal.status).toBe(200);
    expect(zeroBal.body.data).toMatchObject({
      balance_owed: 1000,
      credit_limit: 0,
      over_limit: true,
    });

    // Customer with credit_limit: null never warns and over_limit is false.
    const nullRes = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: nullLimitCustomer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(nullRes.status).toBe(201);
    expect(nullRes.body.warnings).toBeUndefined();

    const nullBal = await request(app)
      .get(`/api/v1/customers/${nullLimitCustomer.customer_id}/balance`)
      .set(authHeader);
    expect(nullBal.status).toBe(200);
    expect(nullBal.body.data).toMatchObject({
      balance_owed: 8000,
      credit_limit: null,
      over_limit: false,
    });
  });

  it('restocks on sale return, uses original sale_item price, splits credit vs cash, and never drops balance below 0', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
      latest_cost: 3000,
      quantity: 10,
    });
    const customer = await seedCustomer(store, { credit_limit: 50000 });

    // Credit sale: 3 * 5000 = 15000, paid 8000 -> owes 7000. Stock drops to 7.
    const creditSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        amount_paid: 8000,
        lines: [{ product_id: product.product_id, quantity: 3 }],
      });
    expect(creditSale.status).toBe(201);

    // Change product selling_price afterwards; return MUST still use original 5000.
    await store.transaction((draft) => {
      const index = draft.product.findIndex((p) => p.product_id === product.product_id);
      draft.product[index] = { ...draft.product[index], selling_price: 9000 };
    });

    // Return 2 units -> refund_total = 10000: 7000 reduces debt to 0, 3000 is cash_refunded!
    const returnRes = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: creditSale.body.data.sale_id,
        product_id: product.product_id,
        quantity: 2,
        reason: 'Wrong class level',
      });
    expect(returnRes.status).toBe(201);
    expect(returnRes.body.data).toMatchObject({
      sale_id: creditSale.body.data.sale_id,
      product_id: product.product_id,
      quantity: 2,
      refund_total: 10000,
      credit_applied: 7000,
      cash_refunded: 3000,
      reason: 'Wrong class level',
    });

    // Stock increased from 7 to 9; latest_cost unchanged at 3000.
    const updatedProd = store.read('product').find((p) => p.product_id === product.product_id);
    expect(updatedProd.quantity).toBe(9);
    expect(updatedProd.latest_cost).toBe(3000);

    // Customer balance is now 0 (never negative!).
    const balAfter = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(balAfter.status).toBe(200);
    expect(balAfter.body.data.balance_owed).toBe(0);

    // Fully paid sale return -> 100% cash_refunded, balance stays 0.
    const paidSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(paidSale.status).toBe(201);

    const cashReturn = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: paidSale.body.data.sale_id,
        product_id: product.product_id,
        quantity: 1,
        reason: 'Changed mind',
      });
    expect(cashReturn.status).toBe(201);
    expect(cashReturn.body.data).toMatchObject({
      refund_total: 9000,
      credit_applied: 0,
      cash_refunded: 9000,
    });

    const balFinal = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(balFinal.status).toBe(200);
    expect(balFinal.body.data.balance_owed).toBe(0);
  });

  it('enforces sale return validation, cumulative limits, concurrent return race, and atomic rollback', async () => {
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
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    const sale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: prodA.product_id, quantity: 4 }] });
    expect(sale.status).toBe(201);
    const saleId = sale.body.data.sale_id;

    const badPayloads = [
      { sale_id: missingUuid, product_id: prodA.product_id, quantity: 1, reason: 'Bad' },
      { sale_id: saleId, product_id: prodB.product_id, quantity: 1, reason: 'Not on sale' },
      { sale_id: saleId, product_id: prodA.product_id, quantity: 0, reason: 'Zero' },
      { sale_id: saleId, product_id: prodA.product_id, quantity: -1, reason: 'Neg' },
      { sale_id: saleId, product_id: prodA.product_id, quantity: 1.5, reason: 'Frac' },
      { sale_id: saleId, product_id: prodA.product_id, quantity: 1 },
      {
        sale_id: saleId,
        product_id: prodA.product_id,
        quantity: 1,
        reason: 'Extra',
        refund_total: 100,
      },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/sale-returns')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Over-returnable fails cleanly (atomic rollback: stock stays 6, no return stored).
    const tooMany = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: saleId,
        product_id: prodA.product_id,
        quantity: 5,
        reason: 'Too many',
      });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.message).toContain('4');
    expect(store.read('product').find((p) => p.product_id === prodA.product_id).quantity).toBe(6);
    expect(store.read('sale_return')).toEqual([]);

    // Cumulative limit: 3 succeeds, then 2 fails with 409 (only 1 returnable left).
    const partial1 = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: saleId,
        product_id: prodA.product_id,
        quantity: 3,
        reason: 'First partial',
      });
    expect(partial1.status).toBe(201);

    const partial2 = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: saleId,
        product_id: prodA.product_id,
        quantity: 2,
        reason: 'Exceeds remaining 1',
      });
    expect(partial2.status).toBe(409);
    expect(partial2.body.error.message).toContain('1');

    // Concurrent race on a fresh sale of 2 units: two concurrent returns of 2 -> [201, 409].
    const sale2 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: prodB.product_id, quantity: 2 }] });
    expect(sale2.status).toBe(201);

    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/sale-returns')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({
          sale_id: sale2.body.data.sale_id,
          product_id: prodB.product_id,
          quantity: 2,
          reason: 'Concurrent 1',
        }),
      request(app)
        .post('/api/v1/sale-returns')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({
          sale_id: sale2.body.data.sale_id,
          product_id: prodB.product_id,
          quantity: 2,
          reason: 'Concurrent 2',
        }),
    ]);

    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    // Stock started at 10, sold 2 -> 8, returned 2 once -> back to 10.
    expect(store.read('product').find((p) => p.product_id === prodB.product_id).quantity).toBe(10);
  });

  it('applies positive/negative stock adjustments without changing latest_cost, rejects invalid ones, and guards concurrent races', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Atlas',
      latest_cost: 4200,
      quantity: 10,
    });
    const inactiveProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      active: false,
      quantity: 5,
    });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    const plusRes = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: product.product_id,
        quantity: 5,
        reason: 'stocktake',
      });
    expect(plusRes.status).toBe(201);
    expect(plusRes.body.data.unit_cost).toBe(4200);

    const minusRes = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: product.product_id,
        quantity: -3,
        reason: 'damaged',
      });
    expect(minusRes.status).toBe(201);

    const afterAdj = store.read('product').find((p) => p.product_id === product.product_id);
    expect(afterAdj.quantity).toBe(12);
    expect(afterAdj.latest_cost).toBe(4200);

    // Negative adjustment exceeding stock (12) -> 409 with current stock in message, nothing changed.
    const tooNegative = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: product.product_id,
        quantity: -15,
        reason: 'lost',
      });
    expect(tooNegative.status).toBe(409);
    expect(tooNegative.body.error.message).toContain('12');
    expect(store.read('product').find((p) => p.product_id === product.product_id).quantity).toBe(
      12,
    );

    const badPayloads = [
      { product_id: product.product_id, quantity: 0, reason: 'stocktake' },
      { product_id: product.product_id, quantity: 1.5, reason: 'stocktake' },
      { product_id: product.product_id, quantity: -1 },
      { product_id: product.product_id, quantity: -1, reason: 'not-in-enum' },
      { product_id: missingUuid, quantity: 1, reason: 'stocktake' },
      { product_id: product.product_id, quantity: 1, reason: 'stocktake', unit_cost: 100 },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/stock-adjustments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Why: Correcting the stock of an inactive product is allowed; it is not new business (F10).
    const inactiveRes = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: inactiveProduct.product_id, quantity: 1, reason: 'stocktake' });
    expect(inactiveRes.status).toBe(201);

    // Two concurrent negative adjustments of -8 against stock 12 -> one 201 and one 409, final stock 4.
    const [a1, a2] = await Promise.all([
      request(app)
        .post('/api/v1/stock-adjustments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({
          product_id: product.product_id,
          quantity: -8,
          reason: 'lost',
        }),
      request(app)
        .post('/api/v1/stock-adjustments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({
          product_id: product.product_id,
          quantity: -8,
          reason: 'damaged',
        }),
    ]);

    expect([a1.status, a2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    expect(store.read('product').find((p) => p.product_id === product.product_id).quantity).toBe(4);
  });

  it('lists and fetches sale returns and stock adjustments with filters, limit cap, and 404s', async () => {
    const supplier = await seedSupplier(store);
    const prodA = await seedProduct(store, { supplier_id: supplier.supplier_id, quantity: 20 });
    const prodB = await seedProduct(store, { supplier_id: supplier.supplier_id, quantity: 20 });
    const cust = await seedCustomer(store);

    const saleA = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: cust.customer_id,
        lines: [{ product_id: prodA.product_id, quantity: 5 }],
      });
    expect(saleA.status).toBe(201);

    const saleB = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: prodB.product_id, quantity: 5 }] });
    expect(saleB.status).toBe(201);

    const r1 = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: saleA.body.data.sale_id,
        product_id: prodA.product_id,
        quantity: 1,
        reason: 'Damaged',
        returned_at: '2026-11-02T10:00:00Z',
      });
    expect(r1.status).toBe(201);

    const r2 = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: saleB.body.data.sale_id,
        product_id: prodB.product_id,
        quantity: 1,
        reason: 'Wrong item',
        returned_at: '2026-11-12T10:00:00Z',
      });
    expect(r2.status).toBe(201);

    const retByCust = await request(app)
      .get(`/api/v1/sale-returns?customer_id=${cust.customer_id}`)
      .set(authHeader);
    expect(retByCust.status).toBe(200);
    expect(retByCust.body.data.map((r) => r.return_id)).toEqual([r1.body.data.return_id]);

    const retByDate = await request(app)
      .get('/api/v1/sale-returns?from=2026-11-10&to=2026-11-20')
      .set(authHeader);
    expect(retByDate.status).toBe(200);
    expect(retByDate.body.data.map((r) => r.return_id)).toEqual([r2.body.data.return_id]);

    const retOverLimit = await request(app).get('/api/v1/sale-returns?limit=101').set(authHeader);
    expect(retOverLimit.status).toBe(400);

    const retById = await request(app)
      .get(`/api/v1/sale-returns/${r1.body.data.return_id}`)
      .set(authHeader);
    expect(retById.status).toBe(200);
    expect(retById.body.data).toEqual(r1.body.data);

    const retMissing = await request(app)
      .get('/api/v1/sale-returns/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(retMissing.status).toBe(404);

    // Stock adjustments list + get by ID + 404.
    const adj1 = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: prodA.product_id,
        quantity: -1,
        reason: 'damaged',
        adjusted_at: '2026-11-03T10:00:00Z',
      });
    expect(adj1.status).toBe(201);

    const adj2 = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: prodB.product_id,
        quantity: 2,
        reason: 'stocktake',
        adjusted_at: '2026-11-15T10:00:00Z',
      });
    expect(adj2.status).toBe(201);

    const adjByProd = await request(app)
      .get(`/api/v1/stock-adjustments?product_id=${prodB.product_id}`)
      .set(authHeader);
    expect(adjByProd.status).toBe(200);
    expect(adjByProd.body.data.map((a) => a.adjustment_id)).toEqual([adj2.body.data.adjustment_id]);

    const adjOverLimit = await request(app)
      .get('/api/v1/stock-adjustments?limit=101')
      .set(authHeader);
    expect(adjOverLimit.status).toBe(400);

    const adjById = await request(app)
      .get(`/api/v1/stock-adjustments/${adj1.body.data.adjustment_id}`)
      .set(authHeader);
    expect(adjById.status).toBe(200);
    expect(adjById.body.data).toEqual(adj1.body.data);

    const adjMissing = await request(app)
      .get('/api/v1/stock-adjustments/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(adjMissing.status).toBe(404);
  });

  it('returns 401 UNAUTHORIZED on every sale-return and stock-adjustment endpoint without a token', async () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const responses = await Promise.all([
      request(app).post('/api/v1/sale-returns').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/sale-returns'),
      request(app).get(`/api/v1/sale-returns/${id}`),
      request(app).post('/api/v1/stock-adjustments').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/stock-adjustments'),
      request(app).get(`/api/v1/stock-adjustments/${id}`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
