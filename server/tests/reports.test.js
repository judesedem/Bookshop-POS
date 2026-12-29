// Purpose: Unit tests for pure report functions and Supertest integration tests for /api/v1/reports.
// Covers hand-calculated accounting math, UTC boundaries, tie-breaking, read-only safety, and auth.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  computeDashboard,
  computeSalesSummary,
  computeTopProducts,
} from '../src/services/report.service.js';
import { COLLECTION_NAMES } from '../src/store/index.js';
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
 *   selling_price?: number,
 *   latest_cost?: number,
 *   quantity?: number,
 *   low_stock_level?: number,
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
    selling_price: options.selling_price ?? 3500,
    latest_cost: options.latest_cost ?? 0,
    quantity: options.quantity ?? 0,
    low_stock_level: options.low_stock_level ?? 5,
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
    name: overrides.name ?? 'Ama Serwaa',
    phone: '0242222222',
    type: 'customer',
    credit_limit: overrides.credit_limit === undefined ? 50000 : overrides.credit_limit,
    active: overrides.active ?? true,
  };

  await store.transaction((draft) => {
    draft.customer.push(customer);
  });

  return customer;
}

/**
 * Capture every collection in the store so tests can prove reports never modify data.
 *
 * @param {import('../src/store/index.js').store} store - Test store instance.
 * @returns {Record<string, unknown>} Full snapshot of all collections and counters.
 */
function snapshotStore(store) {
  const snap = { counters: store.read('counters') };
  for (const name of COLLECTION_NAMES) {
    snap[name] = store.read(name);
  }
  return snap;
}

describe('Stage 13: Pure report unit tests', () => {
  it('breaks ties deterministically in computeTopProducts by name then product_id', () => {
    const snapshot = {
      products: [
        { product_id: 'b-id', name: 'Zebra Book' },
        { product_id: 'a-id-2', name: 'Alpha Book' },
        { product_id: 'a-id-1', name: 'Alpha Book' },
      ],
      sales: [{ sale_id: 's1', sold_at: '2026-11-10T10:00:00Z' }],
      saleItems: [
        { sale_id: 's1', product_id: 'b-id', quantity: 2, unit_price: 1000, unit_cost: 500 },
        { sale_id: 's1', product_id: 'a-id-2', quantity: 2, unit_price: 1000, unit_cost: 500 },
        { sale_id: 's1', product_id: 'a-id-1', quantity: 2, unit_price: 1000, unit_cost: 500 },
      ],
      saleReturns: [],
    };

    const ranked = computeTopProducts(snapshot, {
      from: '2026-11-01',
      to: '2026-11-30',
      sort_by: 'quantity',
      limit: 10,
    });

    expect(ranked.data.map((r) => r.product_id)).toEqual(['a-id-1', 'a-id-2', 'b-id']);
    expect(ranked.meta).toEqual({ page: 1, limit: 10, total: 3, total_pages: 1 });
  });

  it('groups across month boundaries with zeros for quiet months and builds dashboard from pure functions', () => {
    const snapshot = {
      products: [
        {
          product_id: 'p1',
          name: 'English',
          active: true,
          quantity: 3,
          low_stock_level: 5,
          latest_cost: 1000,
          supplier_id: 'sup1',
        },
      ],
      suppliers: [{ supplier_id: 'sup1', active: true }],
      customers: [],
      deliveries: [{ delivery_id: 'd1', supplier_id: 'sup1' }],
      deliveryItems: [{ delivery_id: 'd1', quantity: 3, unit_cost: 1000 }],
      supplierPayments: [],
      supplierReturns: [],
      sales: [
        { sale_id: 's1', customer_id: null, sold_at: '2026-10-31T23:00:00Z', amount_paid: 2500 },
      ],
      saleItems: [
        { sale_id: 's1', product_id: 'p1', quantity: 1, unit_price: 2500, unit_cost: 1000 },
      ],
      customerPayments: [],
      saleReturns: [],
    };

    const monthly = computeSalesSummary(snapshot, {
      from: '2026-10-30',
      to: '2026-12-02',
      group_by: 'month',
    });
    expect(monthly.buckets.map((b) => b.period)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(monthly.buckets[0].net_sales).toBe(2500);
    expect(monthly.buckets[1].net_sales).toBe(0);
    expect(monthly.buckets[2].net_sales).toBe(0);

    const dash = computeDashboard(snapshot, '2026-10-31');
    expect(dash).toEqual({
      today: {
        date: '2026-10-31',
        bills: 1,
        net_sales: 2500,
        gross_profit: 1500,
        net_cash_in: 2500,
      },
      low_stock_count: 1,
      stock_value: { total_units: 3, total_stock_value: 3000 },
      debts: { suppliers_total_owed: 3000, customers_total_owed: 0 },
    });
  });
});

describe('Stage 13: /api/v1/reports HTTP integration', () => {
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

  it('matches hand-calculated figures across delivery, sales, price/cost change, payments, return, stock value, debts, and dashboard', async () => {
    // Hand-calculated scenario (all amounts in integer pesewas):
    // 1. Delivery on 2026-11-01: 10 units @ 2000 -> stock=10, latest_cost=2000, supplier debt=20000.
    // 2. Sale 1 on 2026-11-01 (cash): 3 units @ 3500 -> gross=10500, paid=10500, COGS=6000, stock=7.
    // 3. Supplier payment on 2026-11-02: 5000 -> supplier debt=15000.
    // 4. Sale 2 on 2026-11-03 (credit): 4 units @ 3500 -> gross=14000, paid=9000 (owes 5000), COGS=8000, stock=3.
    // 5. Customer payment on 2026-11-03: 1000 -> customer owes 4000.
    // 6. Product price changed to 5000 and latest_cost changed to 3000 AFTER the sales.
    // 7. Return of 2 units from Sale 2 on 2026-11-04:
    //    refund_total = 2 * 3500 = 7000 (original price), credit_applied = 4000 (debt -> 0), cash_refunded = 3000.
    //    returned COGS = 2 * 2000 = 4000 (original unit_cost, NOT new 3000). stock = 3 + 2 = 5.
    //
    // Expected totals for 2026-11-01 .. 2026-11-04:
    // - bills = 2
    // - gross_sales = 10500 + 14000 = 24500
    // - returns_total = 7000
    // - net_sales = 24500 - 7000 = 17500
    // - cost_of_goods = 6000 + 8000 - 4000 = 10000
    // - gross_profit = 17500 - 10000 = 7500
    // - cash_from_sales = 10500 + 9000 = 19500
    // - customer_payments_received = 1000
    // - cash_refunded = 3000
    // - net_cash_in = 19500 + 1000 - 3000 = 17500
    // - supplier_payments_made = 5000
    // - stock_value (at NEW latest_cost 3000): 5 units * 3000 = 15000
    // - debts: suppliers { total_owed: 15000, count: 1 }, customers { total_owed: 0, count: 0 }

    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      name: 'Core Maths JHS 1',
      selling_price: 3500,
      low_stock_level: 5,
    });
    const customer = await seedCustomer(store, { credit_limit: 50000 });

    const delRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        delivered_at: '2026-11-01T08:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 10, unit_cost: 2000 }],
      });
    expect(delRes.status).toBe(201);

    const sale1 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        sold_at: '2026-11-01T10:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 3 }],
      });
    expect(sale1.status).toBe(201);

    const supPay = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        amount: 5000,
        paid_at: '2026-11-02T12:00:00Z',
      });
    expect(supPay.status).toBe(201);

    const sale2 = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: customer.customer_id,
        amount_paid: 9000,
        sold_at: '2026-11-03T11:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 4 }],
      });
    expect(sale2.status).toBe(201);

    const custPay = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        customer_id: customer.customer_id,
        amount: 1000,
        paid_at: '2026-11-03T15:00:00Z',
      });
    expect(custPay.status).toBe(201);

    // Change product selling_price and latest_cost AFTER the sales.
    await store.transaction((draft) => {
      const index = draft.product.findIndex((p) => p.product_id === product.product_id);
      draft.product[index] = { ...draft.product[index], selling_price: 5000, latest_cost: 3000 };
    });

    const retRes = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: sale2.body.data.sale_id,
        product_id: product.product_id,
        quantity: 2,
        reason: 'Damaged spine',
        returned_at: '2026-11-04T09:00:00Z',
      });
    expect(retRes.status).toBe(201);

    const beforeReports = snapshotStore(store);

    const summaryRes = await request(app)
      .get('/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-04&group_by=day')
      .set(authHeader);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totals).toEqual({
      bills: 2,
      gross_sales: 24500,
      returns_total: 7000,
      voids_total: 0,
      net_sales: 17500,
      cost_of_goods: 10000,
      gross_profit: 7500,
      cash_from_sales: 19500,
      customer_payments_received: 1000,
      cash_refunded: 3000,
      net_cash_in: 17500,
      supplier_payments_made: 5000,
    });
    expect(summaryRes.body.data.buckets.map((b) => b.period)).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
    ]);
    // Day 2 had no sales, only supplier payment of 5000.
    expect(summaryRes.body.data.buckets[1]).toMatchObject({
      period: '2026-11-02',
      bills: 0,
      net_sales: 0,
      supplier_payments_made: 5000,
    });

    const topRes = await request(app)
      .get('/api/v1/reports/top-products?from=2026-11-01&to=2026-11-04')
      .set(authHeader);
    expect(topRes.status).toBe(200);
    expect(topRes.body.data).toEqual([
      {
        product_id: product.product_id,
        name: 'Core Maths JHS 1',
        quantity_sold: 5,
        revenue: 17500,
        cost: 10000,
        profit: 7500,
      },
    ]);

    const stockValRes = await request(app).get('/api/v1/reports/stock-value').set(authHeader);
    expect(stockValRes.status).toBe(200);
    expect(stockValRes.body.data).toEqual({
      total_units: 5,
      total_stock_value: 15000,
      product_count: 1,
    });

    const lowStockRes = await request(app).get('/api/v1/reports/low-stock').set(authHeader);
    expect(lowStockRes.status).toBe(200);
    expect(lowStockRes.body.data).toHaveLength(1);

    const debtsRes = await request(app).get('/api/v1/reports/debts').set(authHeader);
    expect(debtsRes.status).toBe(200);
    expect(debtsRes.body.data).toEqual({
      suppliers: { total_owed: 15000, count: 1 },
      customers: { total_owed: 0, count: 0 },
    });

    const dashRes = await request(app).get('/api/v1/reports/dashboard').set(authHeader);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data).toMatchObject({
      low_stock_count: 1,
      stock_value: { total_units: 5, total_stock_value: 15000 },
      debts: { suppliers_total_owed: 15000, customers_total_owed: 0 },
    });

    // Reports must NEVER mutate the store.
    expect(snapshotStore(store)).toEqual(beforeReports);
  });

  it('returns zeros and empty arrays with 200 on an empty database or empty period', async () => {
    const summaryRes = await request(app)
      .get('/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-02')
      .set(authHeader);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totals.bills).toBe(0);
    expect(summaryRes.body.data.buckets).toHaveLength(2);

    const topRes = await request(app)
      .get('/api/v1/reports/top-products?from=2026-11-01&to=2026-11-02')
      .set(authHeader);
    expect(topRes.status).toBe(200);
    expect(topRes.body.data).toEqual([]);

    const stockRes = await request(app).get('/api/v1/reports/stock-value').set(authHeader);
    expect(stockRes.status).toBe(200);
    expect(stockRes.body.data).toEqual({ total_units: 0, total_stock_value: 0, product_count: 0 });

    const lowRes = await request(app).get('/api/v1/reports/low-stock').set(authHeader);
    expect(lowRes.status).toBe(200);
    expect(lowRes.body).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, total_pages: 0 },
    });

    const debtsRes = await request(app).get('/api/v1/reports/debts').set(authHeader);
    expect(debtsRes.status).toBe(200);
    expect(debtsRes.body.data).toEqual({
      suppliers: { total_owed: 0, count: 0 },
      customers: { total_owed: 0, count: 0 },
    });
  });

  it('includes 23:59:59.999Z on the to date and excludes 00:00:00.000Z the next day', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      selling_price: 1000,
      latest_cost: 500,
      quantity: 10,
    });

    const inside = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        sold_at: '2026-11-10T23:59:59.999Z',
        lines: [{ product_id: product.product_id, quantity: 1 }],
      });
    expect(inside.status).toBe(201);

    const outside = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        sold_at: '2026-11-11T00:00:00.000Z',
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(outside.status).toBe(201);

    const res = await request(app)
      .get('/api/v1/reports/sales-summary?from=2026-11-10&to=2026-11-10')
      .set(authHeader);
    expect(res.status).toBe(200);
    expect(res.body.data.totals.bills).toBe(1);
    expect(res.body.data.totals.gross_sales).toBe(1000);
  });

  it('rejects invalid query parameters with 400 VALIDATION_ERROR', async () => {
    const badUrls = [
      '/api/v1/reports/sales-summary?to=2026-11-10',
      '/api/v1/reports/sales-summary?from=2026-11-10',
      '/api/v1/reports/sales-summary?from=2026-11-15&to=2026-11-10',
      '/api/v1/reports/sales-summary?from=2025-01-01&to=2026-01-05',
      '/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-02&group_by=week',
      '/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-02&extra=1',
      '/api/v1/reports/top-products?from=2026-11-01&to=2026-11-02&limit=101',
      '/api/v1/reports/top-products?from=2026-11-01&to=2026-11-02&sort_by=margin',
      '/api/v1/reports/low-stock?limit=101',
      '/api/v1/reports/stock-value?unexpected=true',
      '/api/v1/reports/debts?unexpected=true',
      '/api/v1/reports/dashboard?unexpected=true',
    ];

    for (const url of badUrls) {
      const res = await request(app).get(url).set(authHeader);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('handles low-stock boundary, excludes inactive products, paginates, and sums only positive debts', async () => {
    const supDebt = await seedSupplier(store, { name: 'Owed Supplier' });
    const supCredit = await seedSupplier(store, { name: 'Credit Supplier' });

    const pOut = await seedProduct(store, {
      supplier_id: supDebt.supplier_id,
      name: 'Alpha Out',
      quantity: 0,
      low_stock_level: 5,
    });
    const pEdge = await seedProduct(store, {
      supplier_id: supDebt.supplier_id,
      name: 'Beta Edge',
      quantity: 5,
      low_stock_level: 5,
    });
    const pHealthy = await seedProduct(store, {
      supplier_id: supCredit.supplier_id,
      name: 'Gamma Healthy',
      quantity: 10,
      low_stock_level: 5,
    });
    await seedProduct(store, {
      supplier_id: supDebt.supplier_id,
      name: 'Inactive Low',
      quantity: 0,
      low_stock_level: 5,
      active: false,
    });

    // Low-stock page 1 limit 1 -> Alpha Out (qty 0), total 2 (Alpha Out + Beta Edge).
    const lowPage1 = await request(app)
      .get('/api/v1/reports/low-stock?page=1&limit=1')
      .set(authHeader);
    expect(lowPage1.status).toBe(200);
    expect(lowPage1.body).toEqual({
      data: [
        {
          product_id: pOut.product_id,
          name: 'Alpha Out',
          quantity: 0,
          low_stock_level: 5,
          supplier_id: supDebt.supplier_id,
        },
      ],
      meta: { page: 1, limit: 1, total: 2, total_pages: 2 },
    });

    const lowPage2 = await request(app)
      .get('/api/v1/reports/low-stock?page=2&limit=1')
      .set(authHeader);
    expect(lowPage2.status).toBe(200);
    expect(lowPage2.body.data[0].product_id).toBe(pEdge.product_id);

    // Debts: supDebt has +4000 owed; supCredit gets a return of 2000 (negative balance -2000 -> NOT counted).
    const d1 = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supDebt.supplier_id,
        lines: [{ product_id: pOut.product_id, quantity: 4, unit_cost: 1000 }],
      });
    expect(d1.status).toBe(201);

    const sr = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: pHealthy.product_id, quantity: 2, unit_cost: 1000 });
    expect(sr.status).toBe(201);

    // Inactive customer with +3500 credit debt MUST be counted.
    const cust = await seedCustomer(store, { name: 'Inactive Debtor', active: true });
    const creditSale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        customer_id: cust.customer_id,
        amount_paid: 0,
        lines: [{ product_id: pHealthy.product_id, quantity: 1 }],
      });
    expect(creditSale.status).toBe(201);

    await store.transaction((draft) => {
      const index = draft.customer.findIndex((c) => c.customer_id === cust.customer_id);
      draft.customer[index] = { ...draft.customer[index], active: false };
    });

    const debtsRes = await request(app).get('/api/v1/reports/debts').set(authHeader);
    expect(debtsRes.status).toBe(200);
    expect(debtsRes.body.data).toEqual({
      suppliers: { total_owed: 4000, count: 1 },
      customers: { total_owed: 3500, count: 1 },
    });
  });

  it('returns 401 UNAUTHORIZED on every report endpoint without a token', async () => {
    const urls = [
      '/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-02',
      '/api/v1/reports/top-products?from=2026-11-01&to=2026-11-02',
      '/api/v1/reports/stock-value',
      '/api/v1/reports/low-stock',
      '/api/v1/reports/debts',
      '/api/v1/reports/dashboard',
    ];

    const responses = await Promise.all(urls.map((url) => request(app).get(url)));
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
