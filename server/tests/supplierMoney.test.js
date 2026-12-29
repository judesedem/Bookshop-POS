// Purpose: Integration tests for supplier payments, supplier returns, and supplier balances.
// Seeds isolated suppliers, products, and deliveries per test via createTestApp() with no shared state.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

/**
 * Insert a supplier directly into the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @param {{ name?: string, active?: boolean }} [overrides={}] - Field overrides.
 * @returns {Promise<{ supplier_id: string, name: string, phone: string, active: boolean }>} Seeded supplier.
 */
async function seedSupplier(store, overrides = {}) {
  const supplier = {
    supplier_id: generateId(),
    name: overrides.name ?? 'Aki-Ola Publications',
    phone: '0240000000',
    active: overrides.active ?? true,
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
 *   quantity?: number,
 *   latest_cost?: number,
 *   active?: boolean,
 * }} options - Product fields.
 * @returns {Promise<Record<string, unknown>>} Seeded product.
 */
async function seedProduct(store, options) {
  const product = {
    product_id: generateId(),
    barcode: null,
    type: 'book',
    name: options.name ?? 'Integrated Science JHS 1',
    level_id: generateId(),
    brand_id: null,
    supplier_id: options.supplier_id,
    selling_price: 5000,
    latest_cost: options.latest_cost ?? 0,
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
 * Mark an existing supplier as inactive inside the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @param {string} supplierId - Supplier UUID to deactivate.
 * @returns {Promise<void>}
 */
async function deactivateSupplier(store, supplierId) {
  await store.transaction((draft) => {
    // Why: Stored records are frozen, so a change replaces the record instead of editing it.
    const index = draft.supplier.findIndex((supplier) => supplier.supplier_id === supplierId);
    if (index !== -1) {
      draft.supplier[index] = { ...draft.supplier[index], active: false };
    }
  });
}

describe('Stage 9: Supplier payments, supplier returns, and supplier balances', () => {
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

  it('tracks supplier balance across delivery, payment, and return (including negative credit balance)', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, { supplier_id: supplier.supplier_id });

    // Delivery: 10 units * 2000 pesewas = 20000 pesewas owed.
    const deliveryRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 10, unit_cost: 2000 }],
      });
    expect(deliveryRes.status).toBe(201);

    const afterDelivery = await request(app)
      .get(`/api/v1/suppliers/${supplier.supplier_id}/balance`)
      .set(authHeader);
    expect(afterDelivery.status).toBe(200);
    expect(afterDelivery.body.data).toEqual({
      supplier_id: supplier.supplier_id,
      total_delivered: 20000,
      total_paid: 0,
      total_returned: 0,
      balance_owed: 20000,
    });

    // Payment: 12000 pesewas -> balance drops to 8000.
    const paymentRes = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        amount: 12000,
        note: 'First installment',
      });
    expect(paymentRes.status).toBe(201);
    expect(paymentRes.body.data.note).toBe('First installment');

    const afterPayment = await request(app)
      .get(`/api/v1/suppliers/${supplier.supplier_id}/balance`)
      .set(authHeader);
    expect(afterPayment.body.data).toEqual({
      supplier_id: supplier.supplier_id,
      total_delivered: 20000,
      total_paid: 12000,
      total_returned: 0,
      balance_owed: 8000,
    });

    // Return: 5 units * 2000 = 10000 pesewas -> balance becomes -2000 (supplier owes us credit).
    const returnRes = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: product.product_id,
        quantity: 5,
        unit_cost: 2000,
        reason: 'Damaged covers',
      });
    expect(returnRes.status).toBe(201);
    expect(returnRes.body.data.total).toBe(10000);
    expect(returnRes.body.data.supplier_id).toBe(supplier.supplier_id);

    const afterReturn = await request(app)
      .get(`/api/v1/suppliers/${supplier.supplier_id}/balance`)
      .set(authHeader);
    expect(afterReturn.body.data).toEqual({
      supplier_id: supplier.supplier_id,
      total_delivered: 20000,
      total_paid: 12000,
      total_returned: 10000,
      balance_owed: -2000,
    });
  });

  it('validates supplier payments and rejects overpayments (including across two payments)', async () => {
    const activeSupplier = await seedSupplier(store, { name: 'Active Publisher' });
    const product = await seedProduct(store, { supplier_id: activeSupplier.supplier_id });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    // Delivery creates 10000 pesewas of debt.
    const deliveryRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 5, unit_cost: 2000 }],
      });
    expect(deliveryRes.status).toBe(201);

    const badPayloads = [
      { supplier_id: missingUuid, amount: 1000 },
      { supplier_id: activeSupplier.supplier_id, amount: 0 },
      { supplier_id: activeSupplier.supplier_id, amount: -500 },
      { supplier_id: activeSupplier.supplier_id, amount: 100.5 },
      { supplier_id: activeSupplier.supplier_id, amount: 1000, extra: 'not allowed' },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/supplier-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Single payment above balance -> 409 and message includes current balance (10000).
    const tooLarge = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: activeSupplier.supplier_id, amount: 15000 });
    expect(tooLarge.status).toBe(409);
    expect(tooLarge.body.error.code).toBe('CONFLICT');
    expect(tooLarge.body.error.message).toContain('10000');

    // Two payments that together exceed 10000: first succeeds (6000), second fails (5000 > 4000).
    const firstPay = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: activeSupplier.supplier_id, amount: 6000 });
    expect(firstPay.status).toBe(201);

    const secondPay = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: activeSupplier.supplier_id, amount: 5000 });
    expect(secondPay.status).toBe(409);
    expect(secondPay.body.error.code).toBe('CONFLICT');
    expect(secondPay.body.error.message).toContain('4000');
  });

  it('allows only one of two concurrent payments of 6000 against a 10000 balance', async () => {
    const supplier = await seedSupplier(store, { name: 'Concurrent Publisher' });
    const product = await seedProduct(store, { supplier_id: supplier.supplier_id });

    const deliveryRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 5, unit_cost: 2000 }],
      });
    expect(deliveryRes.status).toBe(201);

    const [firstRes, secondRes] = await Promise.all([
      request(app)
        .post('/api/v1/supplier-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({ supplier_id: supplier.supplier_id, amount: 6000 }),
      request(app)
        .post('/api/v1/supplier-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({ supplier_id: supplier.supplier_id, amount: 6000 }),
    ]);

    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const balanceRes = await request(app)
      .get(`/api/v1/suppliers/${supplier.supplier_id}/balance`)
      .set(authHeader);
    expect(balanceRes.status).toBe(200);
    expect(balanceRes.body.data.total_paid).toBe(6000);
    expect(balanceRes.body.data.balance_owed).toBe(4000);
  });

  it('shows an inactive supplier with a balance in /suppliers/balances, allows paying it, rejects overpayment and new deliveries', async () => {
    const supplier = await seedSupplier(store, { name: 'Retired Publisher' });
    const product = await seedProduct(store, { supplier_id: supplier.supplier_id });

    const deliveryRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 4, unit_cost: 2500 }],
      });
    expect(deliveryRes.status).toBe(201);

    // Deactivate the supplier after the delivery so it still has a 10000 balance owed.
    await deactivateSupplier(store, supplier.supplier_id);

    const balancesRes = await request(app).get('/api/v1/suppliers/balances').set(authHeader);
    expect(balancesRes.status).toBe(200);
    expect(balancesRes.body.data).toEqual([
      {
        supplier_id: supplier.supplier_id,
        name: supplier.name,
        phone: supplier.phone ?? null,
        active: false,
        total_delivered: 10000,
        total_paid: 0,
        total_returned: 0,
        balance_owed: 10000,
      },
    ]);

    // Paying an inactive supplier within its balance succeeds.
    const payRes = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supplier.supplier_id, amount: 4000 });
    expect(payRes.status).toBe(201);

    // Paying above the remaining 6000 balance still returns 409 CONFLICT.
    const overpayRes = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supplier.supplier_id, amount: 7000 });
    expect(overpayRes.status).toBe(409);
    expect(overpayRes.body.error.code).toBe('CONFLICT');

    // A new delivery to the inactive supplier still fails with 400.
    const blockedDelivery = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 1, unit_cost: 2500 }],
      });
    expect(blockedDelivery.status).toBe(400);
    expect(blockedDelivery.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('decreases stock on supplier return without changing latest_cost, and rejects invalid or over-stock returns', async () => {
    const supplier = await seedSupplier(store, { name: 'Sedco' });
    const inactiveSupplier = await seedSupplier(store, { name: 'Inactive', active: false });
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 8,
      latest_cost: 3500,
    });
    const inactiveSupplierProduct = await seedProduct(store, {
      supplier_id: inactiveSupplier.supplier_id,
      quantity: 5,
      latest_cost: 1000,
    });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    // Valid return with a different credit unit_cost (3000) must NOT change latest_cost (3500).
    const okRes = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: product.product_id,
        quantity: 3,
        unit_cost: 3000,
        reason: 'Misprinted pages',
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.total).toBe(9000);

    const afterReturn = store.read('product').find((p) => p.product_id === product.product_id);
    expect(afterReturn.quantity).toBe(5);
    expect(afterReturn.latest_cost).toBe(3500);

    // Over-stock return (quantity 6 > remaining stock 5) -> 409 and stock/records stay unchanged.
    const overStock = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: product.product_id, quantity: 6, unit_cost: 3000 });
    expect(overStock.status).toBe(409);
    expect(overStock.body.error.code).toBe('CONFLICT');

    const unchangedProduct = store.read('product').find((p) => p.product_id === product.product_id);
    expect(unchangedProduct.quantity).toBe(5);
    expect(store.read('supplier_return')).toHaveLength(1);

    const badPayloads = [
      { product_id: missingUuid, quantity: 1, unit_cost: 1000 },
      { product_id: product.product_id, quantity: 0, unit_cost: 1000 },
      { product_id: product.product_id, quantity: -1, unit_cost: 1000 },
      { product_id: product.product_id, quantity: 1.5, unit_cost: 1000 },
      { product_id: product.product_id, quantity: 1, unit_cost: -10 },
      { product_id: product.product_id, quantity: 1, unit_cost: 10.5 },
      { product_id: product.product_id, quantity: 1, unit_cost: 1000, total: 9999 },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/supplier-returns')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Why: Returning stock to an inactive supplier reverses existing business, so it is allowed (F10).
    const inactiveReturn = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: inactiveSupplierProduct.product_id, quantity: 1, unit_cost: 1000 });
    expect(inactiveReturn.status).toBe(201);
  });

  it('lists non-zero supplier balances (active and inactive) sorted descending and returns 404 for unknown supplier', async () => {
    const supLow = await seedSupplier(store, { name: 'Low Debt' });
    const supHigh = await seedSupplier(store, { name: 'High Debt' });
    const supZero = await seedSupplier(store, { name: 'Settled' });

    const pLow = await seedProduct(store, { supplier_id: supLow.supplier_id });
    const pHigh = await seedProduct(store, { supplier_id: supHigh.supplier_id });
    const pZero = await seedProduct(store, { supplier_id: supZero.supplier_id });

    const dLow = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supLow.supplier_id,
        lines: [{ product_id: pLow.product_id, quantity: 2, unit_cost: 1000 }],
      });
    expect(dLow.status).toBe(201);

    const dHigh = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supHigh.supplier_id,
        lines: [{ product_id: pHigh.product_id, quantity: 5, unit_cost: 2000 }],
      });
    expect(dHigh.status).toBe(201);

    const dZero = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supZero.supplier_id,
        lines: [{ product_id: pZero.product_id, quantity: 3, unit_cost: 1000 }],
      });
    expect(dZero.status).toBe(201);

    const payZero = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supZero.supplier_id, amount: 3000 });
    expect(payZero.status).toBe(201);

    // /suppliers/balances must not be swallowed by /:supplier_id/balance.
    const balancesRes = await request(app).get('/api/v1/suppliers/balances').set(authHeader);
    expect(balancesRes.status).toBe(200);
    expect(balancesRes.body.data).toEqual([
      {
        supplier_id: supHigh.supplier_id,
        name: supHigh.name,
        phone: supHigh.phone ?? null,
        active: true,
        total_delivered: 10000,
        total_paid: 0,
        total_returned: 0,
        balance_owed: 10000,
      },
      {
        supplier_id: supLow.supplier_id,
        name: supLow.name,
        phone: supLow.phone ?? null,
        active: true,
        total_delivered: 2000,
        total_paid: 0,
        total_returned: 0,
        balance_owed: 2000,
      },
    ]);

    const unknownBalance = await request(app)
      .get('/api/v1/suppliers/550e8400-e29b-41d4-a716-446655440000/balance')
      .set(authHeader);
    expect(unknownBalance.status).toBe(404);
    expect(unknownBalance.body.error.code).toBe('NOT_FOUND');
  });

  it('filters payments and returns by supplier_id and date range, caps limit at 100, and supports get by ID', async () => {
    const supA = await seedSupplier(store, { name: 'Supplier A' });
    const supB = await seedSupplier(store, { name: 'Supplier B' });
    const prodA = await seedProduct(store, { supplier_id: supA.supplier_id });
    const prodB = await seedProduct(store, { supplier_id: supB.supplier_id });

    const dA = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supA.supplier_id,
        lines: [{ product_id: prodA.product_id, quantity: 10, unit_cost: 2000 }],
      });
    expect(dA.status).toBe(201);

    const dB = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supB.supplier_id,
        lines: [{ product_id: prodB.product_id, quantity: 10, unit_cost: 2000 }],
      });
    expect(dB.status).toBe(201);

    const pay1 = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supA.supplier_id, amount: 1000, paid_at: '2026-11-02T10:00:00Z' });
    expect(pay1.status).toBe(201);

    const pay2 = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supB.supplier_id, amount: 2000, paid_at: '2026-11-12T10:00:00Z' });
    expect(pay2.status).toBe(201);

    const payBySup = await request(app)
      .get(`/api/v1/supplier-payments?supplier_id=${supA.supplier_id}`)
      .set(authHeader);
    expect(payBySup.status).toBe(200);
    expect(payBySup.body.data.map((p) => p.payment_id)).toEqual([pay1.body.data.payment_id]);

    const payByDate = await request(app)
      .get('/api/v1/supplier-payments?from=2026-11-10&to=2026-11-20')
      .set(authHeader);
    expect(payByDate.status).toBe(200);
    expect(payByDate.body.data.map((p) => p.payment_id)).toEqual([pay2.body.data.payment_id]);

    const payOverLimit = await request(app)
      .get('/api/v1/supplier-payments?limit=101')
      .set(authHeader);
    expect(payOverLimit.status).toBe(400);

    const payById = await request(app)
      .get(`/api/v1/supplier-payments/${pay1.body.data.payment_id}`)
      .set(authHeader);
    expect(payById.status).toBe(200);
    expect(payById.body.data).toEqual(pay1.body.data);

    const missingPay = await request(app)
      .get('/api/v1/supplier-payments/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missingPay.status).toBe(404);

    // Supplier returns filtering, limit cap, and get by ID.
    const ret1 = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: prodA.product_id,
        quantity: 2,
        unit_cost: 2000,
        returned_at: '2026-11-03T10:00:00Z',
      });
    expect(ret1.status).toBe(201);

    const ret2 = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        product_id: prodB.product_id,
        quantity: 1,
        unit_cost: 2000,
        returned_at: '2026-11-15T10:00:00Z',
      });
    expect(ret2.status).toBe(201);

    const retBySup = await request(app)
      .get(`/api/v1/supplier-returns?supplier_id=${supB.supplier_id}`)
      .set(authHeader);
    expect(retBySup.status).toBe(200);
    expect(retBySup.body.data.map((r) => r.return_id)).toEqual([ret2.body.data.return_id]);

    const retByDate = await request(app)
      .get('/api/v1/supplier-returns?from=2026-11-01&to=2026-11-05')
      .set(authHeader);
    expect(retByDate.status).toBe(200);
    expect(retByDate.body.data.map((r) => r.return_id)).toEqual([ret1.body.data.return_id]);

    const retOverLimit = await request(app)
      .get('/api/v1/supplier-returns?limit=101')
      .set(authHeader);
    expect(retOverLimit.status).toBe(400);

    const retById = await request(app)
      .get(`/api/v1/supplier-returns/${ret1.body.data.return_id}`)
      .set(authHeader);
    expect(retById.status).toBe(200);
    expect(retById.body.data).toEqual(ret1.body.data);

    const missingRet = await request(app)
      .get('/api/v1/supplier-returns/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missingRet.status).toBe(404);
  });

  it('returns 401 UNAUTHORIZED on every new endpoint when called without a token', async () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const checks = [
      request(app).post('/api/v1/supplier-payments').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/supplier-payments'),
      request(app).get(`/api/v1/supplier-payments/${id}`),
      request(app).post('/api/v1/supplier-returns').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/supplier-returns'),
      request(app).get(`/api/v1/supplier-returns/${id}`),
      request(app).get('/api/v1/suppliers/balances'),
      request(app).get(`/api/v1/suppliers/${id}/balance`),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
