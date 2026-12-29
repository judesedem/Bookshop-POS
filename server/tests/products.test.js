// Purpose: Integration tests for /api/v1/products including filters and low-stock lookup.
// Written by Victoria (PR #21); adapted to docs/data-model.md: `type` is "book" or "stationery",
// stationery needs a brand (Rule 4), and stock arrives only through deliveries.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

describe('/api/v1/products', () => {
  let app;
  let store;
  let authHeader;
  let cleanup;
  let supplierId;
  let levelId;
  let brandId;

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp());

    supplierId = '11111111-1111-4111-8111-111111111111';
    await store.transaction((draft) => {
      draft.supplier.push({
        supplier_id: supplierId,
        name: 'Accra Books Ltd',
        phone: null,
        active: true,
      });
    });

    const levelRes = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'JHS 1' });
    levelId = levelRes.body.data.level_id;

    const brandRes = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: 'Classic' });
    brandId = brandRes.body.data.brand_id;
  });

  afterEach(async () => {
    await cleanup();
  });

  /**
   * Receive stock for one product through a real delivery, the only way stock enters the shop.
   *
   * @param {string} productId - Product UUID.
   * @param {number} quantity - Units received.
   * @param {number} unitCost - Cost per unit in pesewas.
   * @returns {Promise<import('supertest').Response>} Delivery response.
   */
  function deliver(productId, quantity, unitCost) {
    return request(app)
      .post('/api/v1/deliveries')
      .set(authHeader)
      .set('Idempotency-Key', generateId())
      .send({
        supplier_id: supplierId,
        lines: [{ product_id: productId, quantity, unit_cost: unitCost }],
      });
  }

  it('creates products, filters by level, and lists low-stock products', async () => {
    const lowItem = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'JHS 1 Integrated Science',
      type: 'book',
      supplier_id: supplierId,
      level_id: levelId,
      selling_price: 5500,
      low_stock_level: 5,
    });
    expect(lowItem.status).toBe(201);
    expect(lowItem.body.data.product_id).toMatch(UUID_V4_REGEX);
    expect(lowItem.body.data).toMatchObject({ quantity: 0, latest_cost: 0 });
    expect((await deliver(lowItem.body.data.product_id, 2, 4000)).status).toBe(201);

    const healthyItem = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'Exercise Book 80 Leaves',
      type: 'stationery',
      brand_id: brandId,
      supplier_id: supplierId,
      selling_price: 1200,
      low_stock_level: 10,
    });
    expect(healthyItem.status).toBe(201);
    expect((await deliver(healthyItem.body.data.product_id, 30, 800)).status).toBe(201);

    // Stock and cost come from the deliveries, never from the product form.
    const fetched = await request(app)
      .get(`/api/v1/products/${lowItem.body.data.product_id}`)
      .set(authHeader);
    expect(fetched.body.data).toMatchObject({ quantity: 2, latest_cost: 4000 });

    const lowStockRes = await request(app).get('/api/v1/products?low_stock=true').set(authHeader);
    expect(lowStockRes.status).toBe(200);
    expect(lowStockRes.body.data.map((p) => p.product_id)).toEqual([lowItem.body.data.product_id]);

    const levelFiltered = await request(app)
      .get(`/api/v1/products?level_id=${levelId}`)
      .set(authHeader);
    expect(levelFiltered.status).toBe(200);
    expect(levelFiltered.body.data).toHaveLength(1);
  });

  it('refuses stock or cost on the product form', async () => {
    const res = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'Shortcut Stock',
      type: 'book',
      supplier_id: supplierId,
      level_id: levelId,
      selling_price: 5500,
      quantity: 50,
      latest_cost: 4000,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => [d.field, d.code])).toEqual([
      ['quantity', 'UNKNOWN_FIELD'],
      ['latest_cost', 'UNKNOWN_FIELD'],
    ]);
  });

  it('rejects unknown supplier_id, supports PATCH updates, and returns 404 for missing ID', async () => {
    const badSupplier = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'Orphan Item',
      type: 'stationery',
      brand_id: brandId,
      supplier_id: MISSING_UUID,
      selling_price: 1000,
    });
    expect(badSupplier.status).toBe(400);
    expect(badSupplier.body.error.details[0]).toMatchObject({
      field: 'supplier_id',
      code: 'NOT_FOUND',
    });

    const created = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'HB Pencil',
      type: 'stationery',
      brand_id: brandId,
      supplier_id: supplierId,
      selling_price: 300,
    });
    expect(created.status).toBe(201);
    const productId = created.body.data.product_id;

    const patched = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set(authHeader)
      .send({ selling_price: 350, active: false });
    expect(patched.status).toBe(200);
    expect(patched.body.data).toMatchObject({ selling_price: 350, active: false });

    const missing = await request(app).get(`/api/v1/products/${MISSING_UUID}`).set(authHeader);
    expect(missing.status).toBe(404);
  });
});
