// Purpose: Integration tests for the Point of Sale fixes (review finding F7): cart preview, credit-limit
// confirmation before saving, receipt data without buying prices, and voiding a mistaken sale.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

const SHOP = { name: 'Kofi Books', address: 'Adum, Kumasi', phone: '032 200 0000' };

describe('Point of Sale', () => {
  let app;
  let store;
  let authHeader;
  let cleanup;
  let maths;
  let english;
  let customer;

  const get = (path) => request(app).get(path).set(authHeader);
  const post = (path, body) => request(app).post(path).set(authHeader).send(body);
  const write = (path, body, key = generateId()) =>
    request(app).post(path).set(authHeader).set('Idempotency-Key', key).send(body);

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp({ config: { shop: SHOP } }));

    const supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola' })).body.data;
    const level = (await post('/api/v1/levels', { name: 'JHS 1' })).body.data;
    const book = (name, price) =>
      post('/api/v1/products', {
        type: 'book',
        name,
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: price,
      });
    maths = (await book('Core Maths', 5000)).body.data;
    english = (await book('English', 4000)).body.data;
    await write('/api/v1/deliveries', {
      supplier_id: supplier.supplier_id,
      lines: [
        { product_id: maths.product_id, quantity: 3, unit_cost: 3000 },
        { product_id: english.product_id, quantity: 10, unit_cost: 2500 },
      ],
    });
    customer = (
      await post('/api/v1/customers', {
        name: 'Ama Mensah',
        phone: '024 111 2222',
        credit_limit: 6000,
      })
    ).body.data;
  });

  afterEach(async () => {
    await cleanup();
  });

  describe('POST /sales/preview', () => {
    it('prices a valid cart with names and stock, and writes nothing', async () => {
      const before = JSON.stringify(store.read('product')) + JSON.stringify(store.read('sale'));

      const res = await post('/api/v1/sales/preview', {
        lines: [
          { product_id: maths.product_id, quantity: 2 },
          { product_id: english.product_id, quantity: 1 },
        ],
        amount_paid: 14000,
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        lines: [
          {
            product_id: maths.product_id,
            product_name: 'Core Maths',
            quantity: 2,
            unit_price: 5000,
            line_total: 10000,
            available: 3,
          },
          {
            product_id: english.product_id,
            product_name: 'English',
            quantity: 1,
            unit_price: 4000,
            line_total: 4000,
            available: 10,
          },
        ],
        total: 14000,
        amount_paid: 14000,
        balance_due: 0,
        customer: null,
        problems: [],
        warnings: [],
        needs_confirmation: false,
        can_submit: true,
      });
      expect(JSON.stringify(store.read('product')) + JSON.stringify(store.read('sale'))).toBe(
        before,
      );
      expect(store.read('counters').bill_no ?? 0).toBe(0);
    });

    it('lists every problem in the cart with 200, and sets can_submit false', async () => {
      const res = await post('/api/v1/sales/preview', {
        lines: [
          { product_id: maths.product_id, quantity: 4 },
          { product_id: generateId(), quantity: 1 },
        ],
        amount_paid: 0,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.can_submit).toBe(false);
      expect(res.body.data.problems.map((item) => [item.field, item.code])).toEqual([
        ['lines.1.product_id', 'NOT_FOUND'],
        ['lines.0.quantity', 'INSUFFICIENT_STOCK'],
        ['customer_id', 'REQUIRED_FOR_CREDIT'],
      ]);
      expect(res.body.data.lines[0]).toMatchObject({ available: 3, quantity: 4 });
    });

    it('shows the credit-limit warning before saving, and can_submit once confirmed', async () => {
      const cart = {
        customer_id: customer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: english.product_id, quantity: 2 }],
      };

      const preview = await post('/api/v1/sales/preview', cart);
      expect(preview.body.data).toMatchObject({
        total: 8000,
        balance_due: 8000,
        customer: {
          customer_id: customer.customer_id,
          name: 'Ama Mensah',
          credit_limit: 6000,
          balance_owed: 0,
          balance_after_sale: 8000,
        },
        problems: [],
        needs_confirmation: true,
        can_submit: false,
      });
      expect(preview.body.data.warnings).toEqual([
        expect.objectContaining({ code: 'CREDIT_LIMIT_EXCEEDED', balance_owed: 8000 }),
      ]);

      const confirmed = await post('/api/v1/sales/preview', {
        ...cart,
        confirm_credit_limit: true,
      });
      expect(confirmed.body.data).toMatchObject({ needs_confirmation: false, can_submit: true });

      // The real sale follows the preview: refused unconfirmed, saved once confirmed.
      expect((await write('/api/v1/sales', cart)).status).toBe(409);
      expect(store.read('sale')).toHaveLength(0);
      const sale = await write('/api/v1/sales', { ...cart, confirm_credit_limit: true });
      expect(sale.status).toBe(201);
    });

    it('needs no Idempotency-Key but still validates the body', async () => {
      const bad = await post('/api/v1/sales/preview', { lines: [] });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details[0]).toMatchObject({ field: 'lines', code: 'TOO_SMALL' });
    });
  });

  describe('sale response and receipt', () => {
    it('returns names and balance_due, and never the buying price', async () => {
      const sale = await write('/api/v1/sales', {
        customer_id: customer.customer_id,
        amount_paid: 3000,
        lines: [{ product_id: maths.product_id, quantity: 1 }],
      });

      expect(sale.status).toBe(201);
      expect(sale.body.data).toMatchObject({
        customer_name: 'Ama Mensah',
        total: 5000,
        amount_paid: 3000,
        balance_due: 2000,
        voided: false,
      });
      expect(sale.body.data.lines[0]).toMatchObject({ product_name: 'Core Maths' });
      expect(JSON.stringify(sale.body)).not.toContain('unit_cost');

      const listed = await get('/api/v1/sales');
      expect(JSON.stringify(listed.body)).not.toContain('unit_cost');
    });

    it('keeps the name sold on the receipt after the product is renamed', async () => {
      const sale = await write('/api/v1/sales', {
        lines: [{ product_id: maths.product_id, quantity: 1 }],
      });
      await request(app)
        .patch(`/api/v1/products/${maths.product_id}`)
        .set(authHeader)
        .send({ name: 'Core Mathematics (new edition)' });

      const fetched = await get(`/api/v1/sales/${sale.body.data.sale_id}`);
      expect(fetched.body.data.lines[0].product_name).toBe('Core Maths');
    });

    it('builds printable receipt data with the shop header and the customer balance', async () => {
      await write('/api/v1/sales', {
        customer_id: customer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: english.product_id, quantity: 1 }],
      });
      const sale = await write('/api/v1/sales', {
        customer_id: customer.customer_id,
        amount_paid: 6000,
        // Why: Owing 4000 plus 3000 unpaid here goes over the 6000 limit, so the shopkeeper confirms.
        confirm_credit_limit: true,
        lines: [
          { product_id: maths.product_id, quantity: 1 },
          { product_id: english.product_id, quantity: 1 },
        ],
      });

      const receipt = await get(`/api/v1/sales/${sale.body.data.sale_id}/receipt`);

      expect(receipt.status).toBe(200);
      expect(receipt.body.data).toEqual({
        shop: SHOP,
        sale_id: sale.body.data.sale_id,
        bill_no: 'B-000002',
        sold_at: sale.body.data.sold_at,
        customer: { name: 'Ama Mensah', phone: '024 111 2222', balance_owed: 7000 },
        lines: [
          { product_name: 'Core Maths', quantity: 1, unit_price: 5000, line_total: 5000 },
          { product_name: 'English', quantity: 1, unit_price: 4000, line_total: 4000 },
        ],
        total: 9000,
        amount_paid: 6000,
        balance_due: 3000,
        voided: false,
        voided_at: null,
      });
      expect((await get(`/api/v1/sales/${generateId()}/receipt`)).status).toBe(404);
    });
  });

  describe('POST /sales/:sale_id/void', () => {
    it('voids a cash sale: restocks, refunds cash, marks the sale, and reports it as a void', async () => {
      const sale = await write('/api/v1/sales', {
        sold_at: '2026-12-01T09:00:00Z',
        lines: [
          { product_id: maths.product_id, quantity: 2 },
          { product_id: english.product_id, quantity: 1 },
        ],
      });
      const saleId = sale.body.data.sale_id;

      const key = generateId();
      const voided = await write(`/api/v1/sales/${saleId}/void`, { reason: 'Rung up twice' }, key);

      expect(voided.status).toBe(201);
      expect(voided.body.data).toMatchObject({
        sale_id: saleId,
        bill_no: 'B-000001',
        reason: 'Rung up twice',
        refund_total: 14000,
        credit_applied: 0,
        cash_refunded: 14000,
      });
      expect(voided.body.data.lines).toHaveLength(2);
      expect(store.read('product').map((p) => p.quantity)).toEqual([3, 10]);

      const fetched = await get(`/api/v1/sales/${saleId}`);
      expect(fetched.body.data).toMatchObject({
        voided: true,
        voided_at: voided.body.data.voided_at,
      });

      const returns = store.read('sale_return');
      expect(returns.every((record) => record.kind === 'void')).toBe(true);

      const today = voided.body.data.voided_at.slice(0, 10);
      const summary = await get(`/api/v1/reports/sales-summary?from=2026-12-01&to=${today}`);
      expect(summary.body.data.totals).toMatchObject({
        gross_sales: 14000,
        returns_total: 0,
        voids_total: 14000,
        net_sales: 0,
        cost_of_goods: 0,
        cash_refunded: 14000,
      });

      // A retry with the same key replays; a second void is refused.
      const replay = await write(`/api/v1/sales/${saleId}/void`, { reason: 'Rung up twice' }, key);
      expect(replay.status).toBe(200);
      expect(replay.body.data.void_id).toBe(voided.body.data.void_id);
      const again = await write(`/api/v1/sales/${saleId}/void`, {});
      expect(again.status).toBe(409);
      expect(again.body.error.details[0].code).toBe('ALREADY_VOIDED');
      expect(store.read('product').map((p) => p.quantity)).toEqual([3, 10]);
    });

    it('voids a credit sale against the debt, and only the units not already returned', async () => {
      const sale = await write('/api/v1/sales', {
        customer_id: customer.customer_id,
        amount_paid: 0,
        lines: [{ product_id: english.product_id, quantity: 1 }],
      });
      const saleId = sale.body.data.sale_id;

      // An empty body is fine: the reason defaults to "Sale voided".
      const voided = await request(app)
        .post(`/api/v1/sales/${saleId}/void`)
        .set(authHeader)
        .set('Idempotency-Key', generateId());
      expect(voided.status).toBe(201);
      expect(voided.body.data).toMatchObject({
        reason: 'Sale voided',
        refund_total: 4000,
        credit_applied: 4000,
        cash_refunded: 0,
      });

      const balance = await get(`/api/v1/customers/${customer.customer_id}/balance`);
      expect(balance.body.data.balance_owed).toBe(0);

      const partly = await write('/api/v1/sales', {
        lines: [{ product_id: english.product_id, quantity: 3 }],
      });
      await write('/api/v1/sale-returns', {
        sale_id: partly.body.data.sale_id,
        product_id: english.product_id,
        quantity: 1,
        reason: 'torn',
      });
      const rest = await write(`/api/v1/sales/${partly.body.data.sale_id}/void`, {});
      expect(rest.body.data.lines).toEqual([expect.objectContaining({ quantity: 2 })]);

      // Nothing is left to return on a voided sale.
      const lateReturn = await write('/api/v1/sale-returns', {
        sale_id: partly.body.data.sale_id,
        product_id: english.product_id,
        quantity: 1,
        reason: 'late',
      });
      expect(lateReturn.status).toBe(409);
      expect(lateReturn.body.error.details[0].code).toBe('EXCEEDS_RETURNABLE');
    });

    it('refuses a sale that was fully returned, an unknown sale, and a missing key', async () => {
      const sale = await write('/api/v1/sales', {
        lines: [{ product_id: maths.product_id, quantity: 1 }],
      });
      await write('/api/v1/sale-returns', {
        sale_id: sale.body.data.sale_id,
        product_id: maths.product_id,
        quantity: 1,
        reason: 'wrong book',
      });

      const nothing = await write(`/api/v1/sales/${sale.body.data.sale_id}/void`, {});
      expect(nothing.status).toBe(409);
      expect(nothing.body.error.details[0].code).toBe('NOTHING_TO_VOID');
      expect(store.read('sale_void')).toHaveLength(0);

      expect((await write(`/api/v1/sales/${generateId()}/void`, {})).status).toBe(404);
      const noKey = await post(`/api/v1/sales/${sale.body.data.sale_id}/void`, {});
      expect(noKey.status).toBe(400);
      expect(store.read('sale_return')).toHaveLength(1);
      expect(store.read('sale_return')[0].kind).toBe('return');
    });
  });
});
