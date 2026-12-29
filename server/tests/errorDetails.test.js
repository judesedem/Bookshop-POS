// Purpose: Integration tests for field-mappable error details (review finding F5).
// Every field problem carries { field, location, code, message, ...data } so a form can show it by its input.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

describe('Error details', () => {
  let app;
  let authHeader;
  let cleanup;

  const get = (path) => request(app).get(path).set(authHeader);
  const post = (path, body) => request(app).post(path).set(authHeader).send(body);
  const write = (path, body, key = generateId()) =>
    request(app).post(path).set(authHeader).set('Idempotency-Key', key).send(body);

  /**
   * Create a supplier, a level and two books with 3 and 5 units of stock, all through the API.
   *
   * @returns {Promise<{ supplier: object, books: object[] }>} Created records.
   */
  async function createStockedBooks() {
    const supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola' })).body.data;
    const level = (await post('/api/v1/levels', { name: 'JHS 1' })).body.data;
    const books = [];
    for (const name of ['Core Maths', 'English']) {
      const created = await post('/api/v1/products', {
        type: 'book',
        name,
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
      });
      books.push(created.body.data);
    }
    await write('/api/v1/deliveries', {
      supplier_id: supplier.supplier_id,
      lines: [
        { product_id: books[0].product_id, quantity: 3, unit_cost: 3000 },
        { product_id: books[1].product_id, quantity: 5, unit_cost: 3000 },
      ],
    });
    return { supplier, books };
  }

  beforeEach(async () => {
    ({ app, authHeader, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('gives one detail per field problem, plus one per unknown field, keeping code and message', async () => {
    const res = await write('/api/v1/customer-payments', {
      customer_id: 'abc',
      amount: 12.5,
      extra: 1,
      other: 2,
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toContain('customer_id: customer_id must be a valid UUID');
    expect(res.body.error.details).toEqual([
      {
        field: 'customer_id',
        location: 'body',
        code: 'INVALID_FORMAT',
        message: 'customer_id must be a valid UUID',
      },
      {
        field: 'amount',
        location: 'body',
        code: 'INVALID_TYPE',
        message: expect.stringContaining('whole number'),
      },
      {
        field: 'extra',
        location: 'body',
        code: 'UNKNOWN_FIELD',
        message: 'Unknown field "extra".',
      },
      {
        field: 'other',
        location: 'body',
        code: 'UNKNOWN_FIELD',
        message: 'Unknown field "other".',
      },
    ]);
  });

  it('reports a missing Idempotency-Key and the body problems in the same response', async () => {
    const res = await post('/api/v1/customer-payments', { customer_id: 'abc', amount: 0 });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((item) => [item.location, item.field])).toEqual([
      ['headers', 'idempotency-key'],
      ['body', 'customer_id'],
      ['body', 'amount'],
    ]);
  });

  it('uses nested paths for lines and query fields, and null for a wrong body type', async () => {
    const lines = await write('/api/v1/sales', {
      lines: [
        { product_id: generateId(), quantity: 1 },
        { product_id: generateId(), quantity: 0 },
      ],
    });
    expect(lines.body.error.details).toEqual([
      expect.objectContaining({ field: 'lines.1.quantity', code: 'TOO_SMALL' }),
    ]);

    const query = await get('/api/v1/products?limit=500&active=yes');
    expect(query.body.error.details).toEqual([
      expect.objectContaining({ field: 'active', location: 'query', code: 'INVALID_VALUE' }),
      expect.objectContaining({ field: 'limit', location: 'query', code: 'TOO_BIG' }),
    ]);

    const textBody = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .set('Content-Type', 'text/plain')
      .send('Vistaline');
    expect(textBody.status).toBe(400);
    expect(textBody.body.error.message).toContain('Content-Type: application/json');
    expect(textBody.body.error.details).toEqual([
      expect.objectContaining({ field: null, location: 'body', code: 'INVALID_TYPE' }),
    ]);
  });

  it('reports every out-of-stock sale line at once, with what is available', async () => {
    const { books } = await createStockedBooks();

    const res = await write('/api/v1/sales', {
      lines: [
        { product_id: books[0].product_id, quantity: 4 },
        { product_id: books[1].product_id, quantity: 9 },
      ],
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details).toEqual([
      {
        field: 'lines.0.quantity',
        location: 'body',
        code: 'INSUFFICIENT_STOCK',
        message: expect.stringContaining('Core Maths'),
        product_id: books[0].product_id,
        requested: 4,
        available: 3,
      },
      {
        field: 'lines.1.quantity',
        location: 'body',
        code: 'INSUFFICIENT_STOCK',
        message: expect.stringContaining('English'),
        product_id: books[1].product_id,
        requested: 9,
        available: 5,
      },
    ]);
  });

  it('reports unknown, inactive and duplicate sale lines together, before stock', async () => {
    const { books } = await createStockedBooks();
    await request(app)
      .patch(`/api/v1/products/${books[1].product_id}`)
      .set(authHeader)
      .send({ active: false });
    const missing = generateId();

    const res = await write('/api/v1/sales', {
      lines: [
        { product_id: books[0].product_id, quantity: 99 },
        { product_id: missing, quantity: 1 },
        { product_id: books[1].product_id, quantity: 1 },
        { product_id: books[0].product_id, quantity: 1 },
      ],
    });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((item) => [item.field, item.code])).toEqual([
      ['lines.1.product_id', 'NOT_FOUND'],
      ['lines.2.product_id', 'INACTIVE'],
      ['lines.3.product_id', 'DUPLICATE_LINE'],
    ]);
    expect(res.body.error.details[0].id).toBe(missing);
  });

  it('points credit and overpayment problems at the right field, with the numbers', async () => {
    const { books } = await createStockedBooks();

    const credit = await write('/api/v1/sales', {
      lines: [{ product_id: books[0].product_id, quantity: 1 }],
      amount_paid: 1000,
    });
    expect(credit.body.error.details).toEqual([
      expect.objectContaining({
        field: 'customer_id',
        code: 'REQUIRED_FOR_CREDIT',
        total: 5000,
        amount_paid: 1000,
      }),
    ]);

    const tooMuch = await write('/api/v1/sales', {
      lines: [{ product_id: books[0].product_id, quantity: 1 }],
      amount_paid: 6000,
    });
    expect(tooMuch.body.error.details).toEqual([
      expect.objectContaining({ field: 'amount_paid', code: 'EXCEEDS_TOTAL', total: 5000 }),
    ]);

    const customer = (await post('/api/v1/customers', { name: 'Ama' })).body.data;
    const overpay = await write('/api/v1/customer-payments', {
      customer_id: customer.customer_id,
      amount: 100,
    });
    expect(overpay.status).toBe(409);
    expect(overpay.body.error.details).toEqual([
      expect.objectContaining({ field: 'amount', code: 'EXCEEDS_BALANCE', balance_owed: 0 }),
    ]);
  });

  it('points delivery, return and adjustment problems at their fields', async () => {
    const { supplier, books } = await createStockedBooks();
    const other = (await post('/api/v1/suppliers', { name: 'Other' })).body.data;

    const wrongSupplier = await write('/api/v1/deliveries', {
      supplier_id: other.supplier_id,
      lines: [{ product_id: books[0].product_id, quantity: 1, unit_cost: 100 }],
    });
    expect(wrongSupplier.body.error.details).toEqual([
      expect.objectContaining({
        field: 'lines.0.product_id',
        code: 'WRONG_SUPPLIER',
        product_supplier_id: supplier.supplier_id,
      }),
    ]);

    const adjust = await write('/api/v1/stock-adjustments', {
      product_id: books[0].product_id,
      quantity: -4,
      reason: 'lost',
    });
    expect(adjust.body.error.details).toEqual([
      expect.objectContaining({ field: 'quantity', code: 'INSUFFICIENT_STOCK', available: 3 }),
    ]);

    const sale = await write('/api/v1/sales', {
      lines: [{ product_id: books[0].product_id, quantity: 1 }],
    });
    const overReturn = await write('/api/v1/sale-returns', {
      sale_id: sale.body.data.sale_id,
      product_id: books[0].product_id,
      quantity: 2,
      reason: 'torn',
    });
    expect(overReturn.body.error.details).toEqual([
      expect.objectContaining({ field: 'quantity', code: 'EXCEEDS_RETURNABLE', returnable: 1 }),
    ]);
  });

  it('points product rule and duplicate problems at their fields', async () => {
    const supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola' })).body.data;
    const brand = (await post('/api/v1/brands', { name: 'Bic' })).body.data;

    const wrongType = await post('/api/v1/products', {
      type: 'book',
      name: 'Pen',
      brand_id: brand.brand_id,
      supplier_id: supplier.supplier_id,
      selling_price: 100,
    });
    expect(wrongType.body.error.details.map((item) => [item.field, item.code])).toEqual([
      ['level_id', 'REQUIRED_FOR_TYPE'],
      ['brand_id', 'NOT_ALLOWED_FOR_TYPE'],
    ]);

    const dup = await post('/api/v1/suppliers', { name: 'aki-ola' });
    expect(dup.body.error.details).toEqual([
      expect.objectContaining({ field: 'name', code: 'DUPLICATE' }),
    ]);
  });

  it('points a reused Idempotency-Key at the header', async () => {
    const { supplier } = await createStockedBooks();
    const key = generateId();
    const body = { supplier_id: supplier.supplier_id, amount: 1000 };

    expect((await write('/api/v1/supplier-payments', body, key)).status).toBe(201);
    const reused = await write('/api/v1/supplier-payments', { ...body, amount: 2000 }, key);

    expect(reused.status).toBe(422);
    expect(reused.body.error.details).toEqual([
      expect.objectContaining({
        field: 'idempotency-key',
        location: 'headers',
        code: 'IDEMPOTENCY_KEY_REUSED',
      }),
    ]);
  });

  it('keeps simple errors short: no details on 401 and 404', async () => {
    const notFound = await get(`/api/v1/suppliers/${generateId()}`);
    expect(notFound.status).toBe(404);
    expect(notFound.body.error).not.toHaveProperty('details');

    const unauthorized = await request(app).get('/api/v1/suppliers');
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body.error).not.toHaveProperty('details');
  });
});
