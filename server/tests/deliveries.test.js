// Purpose: Integration tests for /api/v1/deliveries covering stock in, latest_cost, validation, rollback, and listing.
// Seeds suppliers and products inside each isolated temp-file store via createTestApp() so tests never share state.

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
 * Insert a product directly into the isolated test store (starting at quantity 0 and latest_cost 0).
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
    name: options.name ?? 'Core Mathematics JHS 1',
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

describe('Stage 8: /api/v1/deliveries', () => {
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

  it('creates a delivery (201), increases stock, updates latest_cost, and computes total in pesewas', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 4,
      latest_cost: 2000,
    });

    const res = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        delivered_at: '2026-11-15T10:00:00Z',
        lines: [{ product_id: product.product_id, quantity: 10, unit_cost: 3250 }],
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      delivery_id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      ),
      supplier_id: supplier.supplier_id,
      delivered_at: '2026-11-15T10:00:00.000Z',
      idempotency_key: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      ),
      lines: [
        {
          delivery_id: res.body.data.delivery_id,
          product_id: product.product_id,
          quantity: 10,
          unit_cost: 3250,
        },
      ],
      total: 32500,
    });

    const updatedProduct = store.read('product').find((p) => p.product_id === product.product_id);
    expect(updatedProduct.quantity).toBe(14);
    expect(updatedProduct.latest_cost).toBe(3250);
  });

  it('updates both products when a delivery has two lines for different products', async () => {
    const supplier = await seedSupplier(store);
    const bookA = await seedProduct(store, { supplier_id: supplier.supplier_id, name: 'Science' });
    const bookB = await seedProduct(store, { supplier_id: supplier.supplier_id, name: 'English' });

    const res = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [
          { product_id: bookA.product_id, quantity: 5, unit_cost: 1200 },
          { product_id: bookB.product_id, quantity: 3, unit_cost: 1500 },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.data.total).toBe(5 * 1200 + 3 * 1500);
    expect(res.body.data.lines).toHaveLength(2);

    const products = store.read('product');
    expect(products.find((p) => p.product_id === bookA.product_id)).toMatchObject({
      quantity: 5,
      latest_cost: 1200,
    });
    expect(products.find((p) => p.product_id === bookB.product_id)).toMatchObject({
      quantity: 3,
      latest_cost: 1500,
    });
  });

  it('replaces latest_cost and adds to stock on a second delivery for the same product', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, { supplier_id: supplier.supplier_id });

    const first = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 6, unit_cost: 2000 }],
      });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 4, unit_cost: 2600 }],
      });
    expect(second.status).toBe(201);

    const updated = store.read('product').find((p) => p.product_id === product.product_id);
    expect(updated.quantity).toBe(10);
    expect(updated.latest_cost).toBe(2600);
  });

  it('rejects unknown/inactive suppliers, unknown/inactive/mismatched products, duplicates, and invalid fields', async () => {
    const activeSupplier = await seedSupplier(store, { name: 'Active Supplier' });
    const otherSupplier = await seedSupplier(store, { name: 'Other Supplier' });
    const inactiveSupplier = await seedSupplier(store, { name: 'Old Supplier', active: false });

    const activeProduct = await seedProduct(store, { supplier_id: activeSupplier.supplier_id });
    const inactiveProduct = await seedProduct(store, {
      supplier_id: activeSupplier.supplier_id,
      active: false,
    });
    const otherSupplierProduct = await seedProduct(store, {
      supplier_id: otherSupplier.supplier_id,
    });
    const missingUuid = '550e8400-e29b-41d4-a716-446655440000';

    const invalidPayloads = [
      // Unknown supplier
      {
        supplier_id: missingUuid,
        lines: [{ product_id: activeProduct.product_id, quantity: 2, unit_cost: 1000 }],
      },
      // Inactive supplier
      {
        supplier_id: inactiveSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: 2, unit_cost: 1000 }],
      },
      // Unknown product
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: missingUuid, quantity: 2, unit_cost: 1000 }],
      },
      // Inactive product
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: inactiveProduct.product_id, quantity: 2, unit_cost: 1000 }],
      },
      // Product belongs to another supplier (Rule 3)
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: otherSupplierProduct.product_id, quantity: 2, unit_cost: 1000 }],
      },
      // Duplicate product lines in same delivery
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [
          { product_id: activeProduct.product_id, quantity: 2, unit_cost: 1000 },
          { product_id: activeProduct.product_id, quantity: 3, unit_cost: 1100 },
        ],
      },
      // Quantity 0, negative, fractional
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: 0, unit_cost: 1000 }],
      },
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: -2, unit_cost: 1000 }],
      },
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: 1.5, unit_cost: 1000 }],
      },
      // Negative or non-integer unit_cost
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: 2, unit_cost: -100 }],
      },
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [{ product_id: activeProduct.product_id, quantity: 2, unit_cost: 12.5 }],
      },
      // Empty lines array
      {
        supplier_id: activeSupplier.supplier_id,
        lines: [],
      },
      // Unknown extra field (such as client-supplied total)
      {
        supplier_id: activeSupplier.supplier_id,
        total: 9999,
        lines: [{ product_id: activeProduct.product_id, quantity: 2, unit_cost: 1000 }],
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app)
        .post('/api/v1/deliveries')
        .set('Idempotency-Key', generateId())
        .set(authHeader)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect(store.read('delivery')).toEqual([]);
    expect(store.read('delivery_item')).toEqual([]);
  });

  it('rolls back atomically when one line is valid and another product does not exist', async () => {
    const supplier = await seedSupplier(store);
    const validProduct = await seedProduct(store, {
      supplier_id: supplier.supplier_id,
      quantity: 7,
      latest_cost: 1800,
    });
    const unknownProductId = '550e8400-e29b-41d4-a716-446655440000';

    const res = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [
          { product_id: validProduct.product_id, quantity: 10, unit_cost: 2500 },
          { product_id: unknownProductId, quantity: 5, unit_cost: 1000 },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');

    // Confirm nothing changed in memory or on disk.
    const unchanged = store.read('product').find((p) => p.product_id === validProduct.product_id);
    expect(unchanged.quantity).toBe(7);
    expect(unchanged.latest_cost).toBe(1800);
    expect(store.read('delivery')).toEqual([]);
    expect(store.read('delivery_item')).toEqual([]);
  });

  it('lists deliveries newest first with supplier_id/date filters and pagination capped at 100', async () => {
    const supplierA = await seedSupplier(store, { name: 'Supplier A' });
    const supplierB = await seedSupplier(store, { name: 'Supplier B' });
    const prodA = await seedProduct(store, { supplier_id: supplierA.supplier_id });
    const prodB = await seedProduct(store, { supplier_id: supplierB.supplier_id });

    const d1 = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplierA.supplier_id,
        delivered_at: '2026-11-01T09:00:00Z',
        lines: [{ product_id: prodA.product_id, quantity: 2, unit_cost: 1000 }],
      });
    const d2 = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplierB.supplier_id,
        delivered_at: '2026-11-10T09:00:00Z',
        lines: [{ product_id: prodB.product_id, quantity: 3, unit_cost: 2000 }],
      });
    const d3 = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplierA.supplier_id,
        delivered_at: '2026-11-20T09:00:00Z',
        lines: [{ product_id: prodA.product_id, quantity: 4, unit_cost: 1500 }],
      });

    // Default list: newest first (d3, d2, d1).
    const allRes = await request(app).get('/api/v1/deliveries').set(authHeader);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.map((d) => d.delivery_id)).toEqual([
      d3.body.data.delivery_id,
      d2.body.data.delivery_id,
      d1.body.data.delivery_id,
    ]);
    expect(allRes.body.meta).toEqual({ page: 1, limit: 20, total: 3, total_pages: 1 });

    // Filter by supplier_id.
    const bySupplier = await request(app)
      .get(`/api/v1/deliveries?supplier_id=${supplierA.supplier_id}`)
      .set(authHeader);
    expect(bySupplier.status).toBe(200);
    expect(bySupplier.body.data.map((d) => d.delivery_id)).toEqual([
      d3.body.data.delivery_id,
      d1.body.data.delivery_id,
    ]);

    // Filter by date range.
    const byRange = await request(app)
      .get('/api/v1/deliveries?from=2026-11-05&to=2026-11-15')
      .set(authHeader);
    expect(byRange.status).toBe(200);
    expect(byRange.body.data.map((d) => d.delivery_id)).toEqual([d2.body.data.delivery_id]);

    // Pagination page=2&limit=2.
    const page2 = await request(app).get('/api/v1/deliveries?page=2&limit=2').set(authHeader);
    expect(page2.status).toBe(200);
    expect(page2.body.data.map((d) => d.delivery_id)).toEqual([d1.body.data.delivery_id]);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3, total_pages: 2 });

    // Hard cap: limit > 100 is rejected with 400.
    const overLimit = await request(app).get('/api/v1/deliveries?limit=101').set(authHeader);
    expect(overLimit.status).toBe(400);
    expect(overLimit.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('gets a delivery by ID, returns 404 for an unknown ID, and 400 for a bad UUID', async () => {
    const supplier = await seedSupplier(store);
    const product = await seedProduct(store, { supplier_id: supplier.supplier_id });

    const created = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .set(authHeader)
      .send({
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 3, unit_cost: 900 }],
      });

    const okRes = await request(app)
      .get(`/api/v1/deliveries/${created.body.data.delivery_id}`)
      .set(authHeader);
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ data: created.body.data });

    const missingRes = await request(app)
      .get('/api/v1/deliveries/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const badIdRes = await request(app).get('/api/v1/deliveries/not-a-uuid').set(authHeader);
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 401 UNAUTHORIZED when called without a token', async () => {
    const postRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Idempotency-Key', generateId())
      .send({});
    expect(postRes.status).toBe(401);
    expect(postRes.body.error.code).toBe('UNAUTHORIZED');

    const listRes = await request(app).get('/api/v1/deliveries');
    expect(listRes.status).toBe(401);
    expect(listRes.body.error.code).toBe('UNAUTHORIZED');

    const getRes = await request(app).get(
      '/api/v1/deliveries/550e8400-e29b-41d4-a716-446655440000',
    );
    expect(getRes.status).toBe(401);
    expect(getRes.body.error.code).toBe('UNAUTHORIZED');
  });
});
