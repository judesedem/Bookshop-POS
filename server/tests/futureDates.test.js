// Purpose: Integration tests proving future-dated records (>5 minutes ahead) are rejected with 400
// on all 7 timestamped write endpoints, while slight clock skew (+30s) and past dates are accepted.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

describe('Future-dated record validation across all 7 write endpoints', () => {
  let ctx;
  let supplierId;
  let productId;
  let customerId;
  let saleId;

  const pastIso = '2025-06-15T10:00:00.000Z';

  /**
   * Build an ISO timestamp offset from the current clock.
   *
   * @param {number} offsetMs - Milliseconds to add to Date.now().
   * @returns {string} UTC ISO datetime string.
   */
  function isoFromNow(offsetMs) {
    return new Date(Date.now() + offsetMs).toISOString();
  }

  beforeEach(async () => {
    ctx = await createTestApp();
    supplierId = generateId();
    productId = generateId();
    customerId = generateId();

    // Why: Seed supplier, product, and customer directly in the store (matching other Stage 8–13 tests)
    // so we can exercise all 7 timestamped write endpoints cleanly.
    await ctx.store.transaction((draft) => {
      draft.supplier.push({
        supplier_id: supplierId,
        name: 'Accra Books',
        phone: '0240000001',
        active: true,
      });
      draft.product.push({
        product_id: productId,
        name: 'Primary Maths 1',
        supplier_id: supplierId,
        quantity: 0,
        latest_cost: 1500,
        selling_price: 2500,
        low_stock_level: 2,
        active: true,
      });
      draft.customer.push({
        customer_id: customerId,
        name: 'St. Mary School',
        phone: '0240000002',
        credit_limit: 100000,
        active: true,
      });
    });

    const deliveryRes = await request(ctx.app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(ctx.authHeader)
      .send({
        supplier_id: supplierId,
        delivered_at: pastIso,
        lines: [{ product_id: productId, quantity: 20, unit_cost: 1500 }],
      });
    expect(deliveryRes.status).toBe(201);

    const saleRes = await request(ctx.app)
      .post('/api/v1/sales')
      .set(ctx.authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customerId,
        amount_paid: 0,
        sold_at: pastIso,
        lines: [{ product_id: productId, quantity: 10 }],
      });
    expect(saleRes.status).toBe(201);
    saleId = saleRes.body.data.sale_id;
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('rejects future dates (>5m ahead) with 400 VALIDATION_ERROR on all 7 endpoints', async () => {
    const tenMinutesAhead = isoFromNow(10 * 60 * 1000);

    const cases = [
      {
        path: '/api/v1/deliveries',
        body: {
          supplier_id: supplierId,
          delivered_at: tenMinutesAhead,
          lines: [{ product_id: productId, quantity: 1, unit_cost: 1500 }],
        },
      },
      {
        path: '/api/v1/sales',
        headers: { 'Idempotency-Key': generateId() },
        body: {
          amount_paid: 2500,
          sold_at: tenMinutesAhead,
          lines: [{ product_id: productId, quantity: 1 }],
        },
      },
      {
        path: '/api/v1/supplier-payments',
        body: {
          supplier_id: supplierId,
          amount: 1000,
          paid_at: tenMinutesAhead,
        },
      },
      {
        path: '/api/v1/customer-payments',
        body: {
          customer_id: customerId,
          amount: 1000,
          paid_at: tenMinutesAhead,
        },
      },
      {
        path: '/api/v1/supplier-returns',
        body: {
          product_id: productId,
          quantity: 1,
          unit_cost: 1500,
          returned_at: tenMinutesAhead,
        },
      },
      {
        path: '/api/v1/sale-returns',
        body: {
          sale_id: saleId,
          product_id: productId,
          quantity: 1,
          reason: 'Damaged cover',
          returned_at: tenMinutesAhead,
        },
      },
      {
        path: '/api/v1/stock-adjustments',
        body: {
          product_id: productId,
          quantity: -1,
          reason: 'damaged',
          adjusted_at: tenMinutesAhead,
        },
      },
    ];

    for (const testCase of cases) {
      const req = request(ctx.app)
        .post(testCase.path)
        .set(ctx.authHeader)
        .set('Idempotency-Key', generateId());
      if (testCase.headers) {
        req.set(testCase.headers);
      }
      const res = await req.send(testCase.body);

      expect(res.status, `Expected 400 for ${testCase.path}`).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('accepts a date a few seconds ahead (+30s clock skew) and a past date', async () => {
    const thirtySecondsAhead = isoFromNow(30 * 1000);

    const skewRes = await request(ctx.app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(ctx.authHeader)
      .send({
        supplier_id: supplierId,
        delivered_at: thirtySecondsAhead,
        lines: [{ product_id: productId, quantity: 2, unit_cost: 1500 }],
      });
    expect(skewRes.status).toBe(201);

    const pastRes = await request(ctx.app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(ctx.authHeader)
      .send({
        product_id: productId,
        quantity: 1,
        reason: 'stocktake',
        adjusted_at: pastIso,
      });
    expect(pastRes.status).toBe(201);
  });
});
