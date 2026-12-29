// Purpose: Integration tests for customer payments, customer balances, and the credit-limit warning on sales.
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
 * }} options - Product fields.
 * @returns {Promise<Record<string, unknown>>} Seeded product.
 */
async function seedProduct(store, options) {
  const product = {
    product_id: generateId(),
    barcode: null,
    type: 'book',
    name: options.name ?? 'Social Studies JHS 1',
    level_id: generateId(),
    brand_id: null,
    supplier_id: options.supplier_id,
    selling_price: options.selling_price ?? 5000,
    latest_cost: options.latest_cost ?? 3000,
    quantity: options.quantity ?? 50,
    low_stock_level: 5,
    active: true,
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
    name: overrides.name ?? 'Ama Serwaa',
    phone: '0242222222',
    type: 'customer',
    credit_limit: overrides.credit_limit === undefined ? 20000 : overrides.credit_limit,
    active: overrides.active ?? true,
  };

  await store.transaction((draft) => {
    draft.customer.push(customer);
  });

  return customer;
}

/**
 * Mark an existing customer as inactive inside the isolated test store.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @param {string} customerId - Customer UUID to deactivate.
 * @returns {Promise<void>}
 */
async function deactivateCustomer(store, customerId) {
  await store.transaction((draft) => {
    // Why: Stored records are frozen, so a change replaces the record instead of editing it.
    const index = draft.customer.findIndex((c) => c.customer_id === customerId);
    if (index !== -1) {
      draft.customer[index] = { ...draft.customer[index], active: false };
    }
  });
}

describe('Stage 11: Customer payments, customer balances, and credit-limit warning', () => {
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

  it('tracks exact balance across a fully paid sale (0 debt), a credit sale, and a customer payment', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
    });
    const customer = await seedCustomer(store, { credit_limit: 20000 });

    // Fully paid sale (2 * 5000 = 10000, paid 10000) -> adds 0 debt.
    const cashSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        amount_paid: 10000,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(cashSale.status).toBe(201);

    const balAfterCash = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(balAfterCash.status).toBe(200);
    expect(balAfterCash.body.data).toEqual({
      customer_id: customer.customer_id,
      total_credit_sales: 0,
      total_paid: 0,
      balance_owed: 0,
      credit_limit: 20000,
      over_limit: false,
    });

    // Credit sale (3 * 5000 = 15000, paid 4000) -> adds 11000 debt.
    const creditSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        amount_paid: 4000,
        lines: [{ product_id: product.product_id, quantity: 3 }],
      });
    expect(creditSale.status).toBe(201);

    const balAfterCredit = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(balAfterCredit.status).toBe(200);
    expect(balAfterCredit.body.data).toEqual({
      customer_id: customer.customer_id,
      total_credit_sales: 11000,
      total_paid: 0,
      balance_owed: 11000,
      credit_limit: 20000,
      over_limit: false,
    });

    // Customer payment of 6000 -> balance drops to 5000.
    const paymentRes = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        customer_id: customer.customer_id,
        amount: 6000,
        note: 'Partial settlement',
      });
    expect(paymentRes.status).toBe(201);
    expect(paymentRes.body.data.note).toBe('Partial settlement');

    const balAfterPay = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(balAfterPay.status).toBe(200);
    expect(balAfterPay.body.data).toEqual({
      customer_id: customer.customer_id,
      total_credit_sales: 11000,
      total_paid: 6000,
      balance_owed: 5000,
      credit_limit: 20000,
      over_limit: false,
    });
  });

  it('validates customer payments, allows paying inactive customers, and rejects overpayments including concurrent races', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
    });
    const customer = await seedCustomer(store, { name: 'Kofi Boateng', credit_limit: 50000 });
    const inactiveCustomer = await seedCustomer(store, {
      name: 'Former Buyer',
      credit_limit: 50000,
    });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    // Credit sale of 10000 (paid 0) for active customer.
    const sale1 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(sale1.status).toBe(201);

    // Credit sale of 5000 (paid 0) for second customer, then deactivate them.
    const sale2 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: inactiveCustomer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(sale2.status).toBe(201);
    await deactivateCustomer(store, inactiveCustomer.customer_id);

    const badPayloads = [
      { customer_id: missingUuid, amount: 1000 },
      { customer_id: customer.customer_id, amount: 0 },
      { customer_id: customer.customer_id, amount: -500 },
      { customer_id: customer.customer_id, amount: 12.5 },
      { customer_id: customer.customer_id, amount: 1000, extra: 'not allowed' },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/customer-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Overpayment returns 409 and includes balance owed (10000).
    const overpay = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: customer.customer_id, amount: 12000 });
    expect(overpay.status).toBe(409);
    expect(overpay.body.error.code).toBe('CONFLICT');
    expect(overpay.body.error.message).toContain('10000');

    // Payment to INACTIVE customer with a balance succeeds (201).
    const inactivePay = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: inactiveCustomer.customer_id, amount: 3000 });
    expect(inactivePay.status).toBe(201);

    // Two concurrent payments of 6000 against a 10000 balance -> exactly one 201 and one 409.
    const [p1, p2] = await Promise.all([
      request(app)
        .post('/api/v1/customer-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({ customer_id: customer.customer_id, amount: 6000 }),
      request(app)
        .post('/api/v1/customer-payments')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send({ customer_id: customer.customer_id, amount: 6000 }),
    ]);

    expect([p1.status, p2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const bal = await request(app)
      .get(`/api/v1/customers/${customer.customer_id}/balance`)
      .set(authHeader);
    expect(bal.status).toBe(200);
    expect(bal.body.data.total_paid).toBe(6000);
    expect(bal.body.data.balance_owed).toBe(4000);

    // Sequential second payment exceeding remaining 4000 -> 409 with 4000 in message.
    const seqOver = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: customer.customer_id, amount: 5000 });
    expect(seqOver.status).toBe(409);
    expect(seqOver.body.error.message).toContain('4000');
  });

  it('returns non-blocking CREDIT_LIMIT_EXCEEDED warning only when a credit sale exceeds credit_limit, and omits it on replay', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
    });
    const limitedCustomer = await seedCustomer(store, {
      name: 'Limited Buyer',
      credit_limit: 8000,
    });
    const unlimitedCustomer = await seedCustomer(store, {
      name: 'Unlimited Buyer',
      credit_limit: null,
    });

    // 1. Walk-in cash sale -> no warnings.
    const walkIn = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({ lines: [{ product_id: product.product_id, quantity: 3 }] });
    expect(walkIn.status).toBe(201);
    expect(walkIn.body.warnings).toBeUndefined();

    // 2. Credit sale within limit (5000 <= 8000) -> no warnings.
    const withinLimit = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: limitedCustomer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(withinLimit.status).toBe(201);
    expect(withinLimit.body.warnings).toBeUndefined();

    // 3. Second credit sale would push balance from 5000 to 10000 (> 8000): refused with 409
    //    until the shopkeeper confirms, then 201 WITH the warning and the sale stored (Rule 6).
    const overLimitBody = {
      customer_id: limitedCustomer.customer_id,
      amount_paid: 0,
      lines: [{ product_id: product.product_id, quantity: 1 }],
    };
    const unconfirmed = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send(overLimitBody);
    expect(unconfirmed.status).toBe(409);
    expect(unconfirmed.body.error.details).toEqual([
      {
        field: 'customer_id',
        location: 'body',
        code: 'CREDIT_LIMIT_EXCEEDED',
        message: expect.stringContaining('10000'),
        credit_limit: 8000,
        balance_before: 5000,
        balance_owed: 10000,
      },
    ]);
    expect(store.read('sale')).toHaveLength(2);

    const overLimitKey = generateId();
    const overLimit = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', overLimitKey)
      .send({ ...overLimitBody, confirm_credit_limit: true });
    expect(overLimit.status).toBe(201);
    expect(overLimit.body.warnings).toEqual([
      {
        field: 'customer_id',
        location: 'body',
        code: 'CREDIT_LIMIT_EXCEEDED',
        message: expect.stringContaining('10000'),
        credit_limit: 8000,
        balance_before: 5000,
        balance_owed: 10000,
      },
    ]);

    const storedSale = await request(app)
      .get(`/api/v1/sales/${overLimit.body.data.sale_id}`)
      .set(authHeader);
    expect(storedSale.status).toBe(200);

    // 4. Idempotent replay of the over-limit sale -> 200 WITHOUT warnings.
    const replay = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', overLimitKey)
      .send({ ...overLimitBody, confirm_credit_limit: true });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(overLimit.body.data);
    expect(replay.body.warnings).toBeUndefined();

    // 5. Customer with no credit_limit (null) never warns even on large credit sales.
    const unlimitedSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: unlimitedCustomer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 5 }],
      });
    expect(unlimitedSale.status).toBe(201);
    expect(unlimitedSale.body.warnings).toBeUndefined();
  });

  it('lists non-zero customer balances (including inactive) sorted descending and returns 404 for unknown customer', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
    });
    const custLow = await seedCustomer(store, { name: 'Low', credit_limit: 10000 });
    const custHigh = await seedCustomer(store, { name: 'High', credit_limit: 10000 });
    const custZero = await seedCustomer(store, { name: 'Zero', credit_limit: 10000 });

    const sLow = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: custLow.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(sLow.status).toBe(201);

    const sHigh = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: custHigh.customer_id,
        amount_paid: 0,
        // Why: This sale takes High over its limit on purpose, so the shopkeeper confirms it.
        confirm_credit_limit: true,
        lines: [{ product_id: product.product_id, quantity: 3 }],
      });
    expect(sHigh.status).toBe(201);

    // Deactivate custLow after the sale; it must still appear with active: false.
    await deactivateCustomer(store, custLow.customer_id);

    const sZero = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: custZero.customer_id,
        amount_paid: 5000,
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(sZero.status).toBe(201);

    // /customers/balances must not be swallowed by /:customer_id/balance.
    const balancesRes = await request(app).get('/api/v1/customers/balances').set(authHeader);
    expect(balancesRes.status).toBe(200);
    expect(balancesRes.body.data).toEqual([
      {
        customer_id: custHigh.customer_id,
        name: custHigh.name,
        phone: custHigh.phone ?? null,
        active: true,
        total_credit_sales: 15000,
        total_paid: 0,
        balance_owed: 15000,
        credit_limit: 10000,
        over_limit: true,
      },
      {
        customer_id: custLow.customer_id,
        name: custLow.name,
        phone: custLow.phone ?? null,
        active: false,
        total_credit_sales: 5000,
        total_paid: 0,
        balance_owed: 5000,
        credit_limit: 10000,
        over_limit: false,
      },
    ]);
    expect(balancesRes.body.meta).toEqual({ page: 1, limit: 20, total: 2, total_pages: 1 });

    const missing = await request(app)
      .get('/api/v1/customers/550e8400-e29b-41d4-a716-446655440000/balance')
      .set(authHeader);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('filters customer payments by customer_id and date range, caps limit at 100, and supports get by ID', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 5000,
    });
    const custA = await seedCustomer(store, { name: 'Customer A' });
    const custB = await seedCustomer(store, { name: 'Customer B' });

    const sA = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: custA.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(sA.status).toBe(201);

    const sB = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: custB.customer_id,
        amount_paid: 0,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(sB.status).toBe(201);

    const p1 = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: custA.customer_id, amount: 2000, paid_at: '2026-11-02T10:00:00Z' });
    expect(p1.status).toBe(201);

    const p2 = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: custB.customer_id, amount: 3000, paid_at: '2026-11-12T10:00:00Z' });
    expect(p2.status).toBe(201);

    const byCustomer = await request(app)
      .get(`/api/v1/customer-payments?customer_id=${custA.customer_id}`)
      .set(authHeader);
    expect(byCustomer.status).toBe(200);
    expect(byCustomer.body.data.map((p) => p.payment_id)).toEqual([p1.body.data.payment_id]);

    const byDate = await request(app)
      .get('/api/v1/customer-payments?from=2026-11-10&to=2026-11-20')
      .set(authHeader);
    expect(byDate.status).toBe(200);
    expect(byDate.body.data.map((p) => p.payment_id)).toEqual([p2.body.data.payment_id]);

    const overLimit = await request(app).get('/api/v1/customer-payments?limit=101').set(authHeader);
    expect(overLimit.status).toBe(400);

    const byId = await request(app)
      .get(`/api/v1/customer-payments/${p1.body.data.payment_id}`)
      .set(authHeader);
    expect(byId.status).toBe(200);
    expect(byId.body.data).toEqual(p1.body.data);

    const missing = await request(app)
      .get('/api/v1/customer-payments/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missing.status).toBe(404);
  });

  it('returns 401 UNAUTHORIZED on every new customer credit endpoint without a token', async () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const responses = await Promise.all([
      request(app).post('/api/v1/customer-payments').set('Idempotency-Key', generateId()).send({}),
      request(app).get('/api/v1/customer-payments'),
      request(app).get(`/api/v1/customer-payments/${id}`),
      request(app).get('/api/v1/customers/balances'),
      request(app).get(`/api/v1/customers/${id}/balance`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
