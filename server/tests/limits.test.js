// Purpose: Integration tests for the shared quantity, money, and line-count limits on write endpoints.
// Proves that absurd values (such as a barcode scanned into a quantity field) are rejected before any data changes.

import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_LINES, MAX_MONEY_PESEWAS, MAX_QUANTITY } from '../src/schemas/limits.schema.js';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

// Why: A 13-digit EAN barcode is the most likely way a huge number ends up in a quantity field.
const SCANNED_BARCODE = 9780000000001;

/**
 * Seed one active supplier, one product with stock, and one customer directly in the store.
 *
 * @param {import('../src/store/index.js').store} store - Isolated test store.
 * @param {{ quantity?: number, selling_price?: number }} [options={}] - Product overrides.
 * @returns {Promise<{ supplier: object, product: object, customer: object }>} Seeded records.
 */
async function seedShop(store, options = {}) {
  const supplier = {
    supplier_id: generateId(),
    name: 'Aki-Ola Publications',
    phone: null,
    active: true,
  };
  const product = {
    product_id: generateId(),
    barcode: String(SCANNED_BARCODE),
    type: 'book',
    name: 'Core Maths JHS 1',
    level_id: generateId(),
    brand_id: null,
    supplier_id: supplier.supplier_id,
    selling_price: options.selling_price ?? 5000,
    latest_cost: 3000,
    quantity: options.quantity ?? 10,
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

  await store.transaction((draft) => {
    draft.supplier.push(supplier);
    draft.product.push(product);
    draft.customer.push(customer);
  });

  return { supplier, product, customer };
}

describe('Write limits for quantities, money, and lines', () => {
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

  it('rejects a delivery whose quantity is a scanned barcode and leaves stock unchanged', async () => {
    const { supplier, product } = await seedShop(store);

    const response = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: SCANNED_BARCODE, unit_cost: 3500 }],
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toContain(
      `lines.0.quantity: quantity must be at most ${MAX_QUANTITY}`,
    );
    expect(store.read('product')[0].quantity).toBe(10);
    expect(store.read('delivery')).toHaveLength(0);
  });

  it('accepts a delivery at exactly the maximum quantity and unit cost', async () => {
    const { supplier, product } = await seedShop(store, { quantity: 0 });

    const response = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [
          { product_id: product.product_id, quantity: MAX_QUANTITY, unit_cost: MAX_MONEY_PESEWAS },
        ],
      });

    expect(response.status).toBe(201);
    expect(response.body.data.total).toBe(MAX_QUANTITY * MAX_MONEY_PESEWAS);
    expect(Number.isSafeInteger(response.body.data.total)).toBe(true);
  });

  it('rejects money amounts above the maximum on every money field', async () => {
    const { supplier, product, customer } = await seedShop(store);
    const tooMuch = MAX_MONEY_PESEWAS + 1;

    const delivery = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 1, unit_cost: tooMuch }],
      });
    expect(delivery.status).toBe(400);
    expect(delivery.body.error.message).toContain('unit_cost must be at most');

    const supplierPayment = await request(app)
      .post('/api/v1/supplier-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ supplier_id: supplier.supplier_id, amount: tooMuch });
    expect(supplierPayment.status).toBe(400);
    expect(supplierPayment.body.error.message).toContain('amount must be at most');

    const customerPayment = await request(app)
      .post('/api/v1/customer-payments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ customer_id: customer.customer_id, amount: tooMuch });
    expect(customerPayment.status).toBe(400);
    expect(customerPayment.body.error.message).toContain('amount must be at most');

    const supplierReturn = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: product.product_id, quantity: 1, unit_cost: tooMuch });
    expect(supplierReturn.status).toBe(400);
    expect(supplierReturn.body.error.message).toContain('unit_cost must be at most');

    const sale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', randomUUID())
      .send({ amount_paid: tooMuch, lines: [{ product_id: product.product_id, quantity: 1 }] });
    expect(sale.status).toBe(400);
    expect(sale.body.error.message).toContain('amount_paid must be at most');

    expect(store.read('supplier_payment')).toHaveLength(0);
    expect(store.read('customer_payment')).toHaveLength(0);
    expect(store.read('supplier_return')).toHaveLength(0);
    expect(store.read('sale')).toHaveLength(0);
  });

  it('rejects quantities above the maximum on sales, returns, and both adjustment directions', async () => {
    const { product } = await seedShop(store);
    const tooMany = MAX_QUANTITY + 1;

    const sale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ product_id: product.product_id, quantity: tooMany }] });
    expect(sale.status).toBe(400);
    expect(sale.body.error.message).toContain('quantity must be at most');

    const saleReturn = await request(app)
      .post('/api/v1/sale-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        sale_id: generateId(),
        product_id: product.product_id,
        quantity: tooMany,
        reason: 'torn cover',
      });
    expect(saleReturn.status).toBe(400);
    expect(saleReturn.body.error.message).toContain('quantity must be at most');

    const supplierReturn = await request(app)
      .post('/api/v1/supplier-returns')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: product.product_id, quantity: tooMany, unit_cost: 3000 });
    expect(supplierReturn.status).toBe(400);
    expect(supplierReturn.body.error.message).toContain('quantity must be at most');

    const addAdjustment = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: product.product_id, quantity: tooMany, reason: 'stocktake' });
    expect(addAdjustment.status).toBe(400);
    expect(addAdjustment.body.error.message).toContain('quantity must be at most');

    const removeAdjustment = await request(app)
      .post('/api/v1/stock-adjustments')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({ product_id: product.product_id, quantity: -tooMany, reason: 'lost' });
    expect(removeAdjustment.status).toBe(400);
    expect(removeAdjustment.body.error.message).toContain('quantity must be at least');

    expect(store.read('product')[0].quantity).toBe(10);
  });

  it('rejects sales and deliveries with more than the maximum number of lines', async () => {
    const { supplier } = await seedShop(store);
    const lines = Array.from({ length: MAX_LINES + 1 }, () => ({
      product_id: generateId(),
      quantity: 1,
    }));

    const sale = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', randomUUID())
      .send({ lines });
    expect(sale.status).toBe(400);
    expect(sale.body.error.message).toContain(`lines must contain at most ${MAX_LINES} items`);

    const delivery = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: lines.map((line) => ({ ...line, unit_cost: 100 })),
      });
    expect(delivery.status).toBe(400);
    expect(delivery.body.error.message).toContain(`lines must contain at most ${MAX_LINES} items`);
  });

  it('rejects a delivery whose total would exceed Number.MAX_SAFE_INTEGER', async () => {
    const { supplier } = await seedShop(store);
    const products = [];

    await store.transaction((draft) => {
      for (let i = 0; i < 100; i += 1) {
        const product = {
          product_id: generateId(),
          barcode: null,
          type: 'book',
          name: `Bulk Title ${i}`,
          level_id: generateId(),
          brand_id: null,
          supplier_id: supplier.supplier_id,
          selling_price: 5000,
          latest_cost: 0,
          quantity: 0,
          low_stock_level: 1,
          active: true,
        };
        products.push(product);
        draft.product.push(product);
      }
    });

    // 100 lines × 10^5 units × 10^9 pesewas = 10^16, above MAX_SAFE_INTEGER (about 9 × 10^15).
    const response = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: products.map((product) => ({
          product_id: product.product_id,
          quantity: MAX_QUANTITY,
          unit_cost: MAX_MONEY_PESEWAS,
        })),
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toContain('Delivery total is too large');
    expect(store.read('delivery')).toHaveLength(0);
    const bulkIds = new Set(products.map((product) => product.product_id));
    const bulkStock = store
      .read('product')
      .filter((product) => bulkIds.has(product.product_id))
      .map((product) => product.quantity);
    expect(bulkStock.every((quantity) => quantity === 0)).toBe(true);
  });

  it('rejects a sale whose total would exceed Number.MAX_SAFE_INTEGER', async () => {
    const products = [];
    await store.transaction((draft) => {
      const supplierId = generateId();
      draft.supplier.push({ supplier_id: supplierId, name: 'Big Pub', phone: null, active: true });
      for (let i = 0; i < 100; i += 1) {
        const product = {
          product_id: generateId(),
          barcode: null,
          type: 'book',
          name: `Rare Title ${i}`,
          level_id: generateId(),
          brand_id: null,
          supplier_id: supplierId,
          // Why: Product CRUD does not exist yet, so simulate a mistyped selling price directly.
          selling_price: MAX_MONEY_PESEWAS,
          latest_cost: 0,
          quantity: MAX_QUANTITY,
          low_stock_level: 1,
          active: true,
        };
        products.push(product);
        draft.product.push(product);
      }
    });

    const response = await request(app)
      .post('/api/v1/sales')
      .set(authHeader)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: products.map((product) => ({
          product_id: product.product_id,
          quantity: MAX_QUANTITY,
        })),
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('Sale total is too large');
    expect(store.read('sale')).toHaveLength(0);
    expect(store.read('counters').bill_no).toBe(0);
  });
});
