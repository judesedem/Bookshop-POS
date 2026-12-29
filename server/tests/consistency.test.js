// Purpose: Integration tests for review finding F10: one list envelope everywhere, and one rule for
// inactive records (no new business, but settling or reversing existing business is always allowed).

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

describe('API consistency', () => {
  let app;
  let authHeader;
  let cleanup;
  let supplier;
  let book;
  let customer;

  const get = (path) => request(app).get(path).set(authHeader);
  const post = (path, body) => request(app).post(path).set(authHeader).send(body);
  const patch = (path, body) => request(app).patch(path).set(authHeader).send(body);
  const write = (path, body) =>
    request(app).post(path).set(authHeader).set('Idempotency-Key', generateId()).send(body);

  beforeEach(async () => {
    ({ app, authHeader, cleanup } = await createTestApp());
    supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola', phone: '030 222 0001' })).body
      .data;
    const level = (await post('/api/v1/levels', { name: 'JHS 1' })).body.data;
    await post('/api/v1/levels', { name: 'JHS 2' });
    await post('/api/v1/brands', { name: 'Staedtler' });
    await post('/api/v1/brands', { name: 'Bic' });
    await post('/api/v1/attributes', { name: 'Colour' });
    book = (
      await post('/api/v1/products', {
        type: 'book',
        name: 'Core Maths',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
      })
    ).body.data;
    await write('/api/v1/deliveries', {
      supplier_id: supplier.supplier_id,
      lines: [{ product_id: book.product_id, quantity: 10, unit_cost: 3000 }],
    });
    customer = (
      await post('/api/v1/customers', {
        name: 'Ama Mensah',
        phone: '024 111 2222',
        credit_limit: null,
      })
    ).body.data;
    await write('/api/v1/sales', {
      customer_id: customer.customer_id,
      amount_paid: 0,
      sold_at: '2026-11-02T10:00:00Z',
      lines: [{ product_id: book.product_id, quantity: 1 }],
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  describe('list envelope', () => {
    const LISTS = [
      '/api/v1/brands',
      '/api/v1/levels',
      '/api/v1/attributes',
      '/api/v1/suppliers',
      '/api/v1/customers',
      '/api/v1/products',
      '/api/v1/customers/balances',
      '/api/v1/suppliers/balances',
      '/api/v1/sales',
      '/api/v1/deliveries',
      '/api/v1/customer-payments',
      '/api/v1/supplier-payments',
      '/api/v1/sale-returns',
      '/api/v1/supplier-returns',
      '/api/v1/stock-adjustments',
      '/api/v1/reports/low-stock',
      '/api/v1/reports/top-products?from=2026-11-01&to=2026-11-30',
    ];

    it.each(LISTS)('%s returns { data, meta } and honours page and limit', async (path) => {
      const joiner = path.includes('?') ? '&' : '?';
      const res = await get(`${path}${joiner}page=1&limit=1`);

      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(['data', 'meta']);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeLessThanOrEqual(1);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 1,
        total: expect.any(Number),
        total_pages: res.body.meta.total,
      });

      const unknown = await get(`${path}${joiner}colour=red`);
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.details[0]).toMatchObject({
        field: 'colour',
        code: 'UNKNOWN_FIELD',
      });
    });

    it('sorts and searches the brand, level and attribute pick lists like the others', async () => {
      const brands = await get('/api/v1/brands');
      expect(brands.body.data.map((brand) => brand.name)).toEqual(['Bic', 'Staedtler']);
      const found = await get('/api/v1/brands?q=staed');
      expect(found.body.data.map((brand) => brand.name)).toEqual(['Staedtler']);
      expect((await get('/api/v1/levels?q=jhs 2')).body.meta.total).toBe(1);
      const attributes = await get('/api/v1/attributes?q=colo');
      expect(attributes.body.data[0]).toMatchObject({ name: 'Colour', values: [] });
    });

    it('names who owes in the balances lists, and searches them by name or phone', async () => {
      const customers = await get('/api/v1/customers/balances');
      expect(customers.body.data).toEqual([
        expect.objectContaining({
          customer_id: customer.customer_id,
          name: 'Ama Mensah',
          phone: '024 111 2222',
          balance_owed: 5000,
        }),
      ]);
      expect((await get('/api/v1/customers/balances?q=0241 11')).body.meta.total).toBe(1);
      expect((await get('/api/v1/customers/balances?q=kofi')).body.meta.total).toBe(0);
      expect((await get('/api/v1/customers/balances?active=false')).body.meta.total).toBe(0);

      const suppliers = await get('/api/v1/suppliers/balances?q=aki');
      expect(suppliers.body.data).toEqual([
        expect.objectContaining({ name: 'Aki-Ola', phone: '030 222 0001', balance_owed: 30000 }),
      ]);
    });

    it('pages through the top-products ranking', async () => {
      const second = (
        await post('/api/v1/products', {
          type: 'book',
          name: 'English',
          level_id: book.level_id,
          supplier_id: supplier.supplier_id,
          selling_price: 4000,
        })
      ).body.data;
      await write('/api/v1/deliveries', {
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: second.product_id, quantity: 5, unit_cost: 2000 }],
      });
      await write('/api/v1/sales', {
        sold_at: '2026-11-03T10:00:00Z',
        lines: [{ product_id: second.product_id, quantity: 3 }],
      });

      const path = '/api/v1/reports/top-products?from=2026-11-01&to=2026-11-30&limit=1';
      const first = await get(`${path}&page=1`);
      const next = await get(`${path}&page=2`);
      expect(first.body.data.map((row) => row.name)).toEqual(['English']);
      expect(next.body.data.map((row) => row.name)).toEqual(['Core Maths']);
      expect(next.body.meta).toEqual({ page: 2, limit: 1, total: 2, total_pages: 2 });
    });
  });

  describe('inactive records', () => {
    it('lets the shop send stock back to an inactive supplier, but not take new deliveries', async () => {
      await patch(`/api/v1/suppliers/${supplier.supplier_id}`, { active: false });

      const returned = await write('/api/v1/supplier-returns', {
        product_id: book.product_id,
        quantity: 2,
        unit_cost: 3000,
        reason: 'unsold at end of term',
      });
      expect(returned.status).toBe(201);
      const balance = await get(`/api/v1/suppliers/${supplier.supplier_id}/balance`);
      expect(balance.body.data.balance_owed).toBe(30000 - 2 * 3000);

      const delivery = await write('/api/v1/deliveries', {
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: book.product_id, quantity: 1, unit_cost: 3000 }],
      });
      expect(delivery.status).toBe(400);
      expect(delivery.body.error.details[0]).toMatchObject({
        field: 'supplier_id',
        code: 'INACTIVE',
      });
    });

    it('lets the shop correct stock of an inactive product, but not sell it', async () => {
      await patch(`/api/v1/products/${book.product_id}`, { active: false });

      const adjusted = await write('/api/v1/stock-adjustments', {
        product_id: book.product_id,
        quantity: -1,
        reason: 'damaged',
      });
      expect(adjusted.status).toBe(201);

      const sale = await write('/api/v1/sales', {
        lines: [{ product_id: book.product_id, quantity: 1 }],
      });
      expect(sale.status).toBe(400);
      expect(sale.body.error.details[0]).toMatchObject({
        field: 'lines.0.product_id',
        code: 'INACTIVE',
      });
    });

    it('refuses a sale to an inactive customer with a message that says what to do', async () => {
      await patch(`/api/v1/customers/${customer.customer_id}`, { active: false });
      const lines = [{ product_id: book.product_id, quantity: 1 }];

      const refused = await write('/api/v1/sales', { customer_id: customer.customer_id, lines });
      expect(refused.status).toBe(400);
      expect(refused.body.error.details[0]).toEqual({
        field: 'customer_id',
        location: 'body',
        code: 'INACTIVE',
        id: customer.customer_id,
        name: 'Ama Mensah',
        message:
          'Customer "Ama Mensah" is inactive. Reactivate them, or leave the customer empty to record a walk-in sale.',
      });

      // The two ways forward both work, and the inactive customer can still pay off the debt.
      expect((await write('/api/v1/sales', { lines })).status).toBe(201);
      const payment = await write('/api/v1/customer-payments', {
        customer_id: customer.customer_id,
        amount: 5000,
      });
      expect(payment.status).toBe(201);
      await patch(`/api/v1/customers/${customer.customer_id}`, { active: true });
      expect(
        (await write('/api/v1/sales', { customer_id: customer.customer_id, lines })).status,
      ).toBe(201);
    });
  });
});
