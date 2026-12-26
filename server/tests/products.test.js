// Purpose: Integration tests for /api/v1/products including filters and low-stock lookup.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp());

    supplierId = '11111111-1111-4111-8111-111111111111';
    await store.transaction((draft) => {
      draft.supplier = draft.supplier ?? [];
      draft.supplier.push({
        supplier_id: supplierId,
        name: 'Accra Books Ltd',
        active: true,
      });
    });

    const levelRes = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'JHS 1' });
    levelId = levelRes.body.data.level_id;
  });

  afterEach(async () => {
    await cleanup();
  });

  it('creates products, filters by level/low_stock, and exposes /low-stock', async () => {
    const lowItem = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'JHS 1 Integrated Science',
      kind: 'textbook',
      supplier_id: supplierId,
      level_id: levelId,
      selling_price: 5500,
      latest_cost: 4000,
      quantity: 2,
      low_stock_level: 5,
    });
    expect(lowItem.status).toBe(201);
    expect(lowItem.body.data.product_id).toMatch(UUID_V4_REGEX);

    const healthyItem = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'Exercise Book 80 Leaves',
      kind: 'stationery',
      supplier_id: supplierId,
      selling_price: 1200,
      quantity: 30,
      low_stock_level: 10,
    });
    expect(healthyItem.status).toBe(201);

    const lowStockRes = await request(app).get('/api/v1/products/low-stock').set(authHeader);
    expect(lowStockRes.status).toBe(200);
    expect(lowStockRes.body.data.map((p) => p.product_id)).toEqual([lowItem.body.data.product_id]);

    const levelFiltered = await request(app)
      .get(`/api/v1/products?level_id=${levelId}`)
      .set(authHeader);
    expect(levelFiltered.status).toBe(200);
    expect(levelFiltered.body.data).toHaveLength(1);
  });

  it('rejects unknown supplier_id, supports PATCH updates, and returns 404 for missing ID', async () => {
    const badSupplier = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'Orphan Item',
      kind: 'stationery',
      supplier_id: MISSING_UUID,
      selling_price: 1000,
    });
    expect(badSupplier.status).toBe(400);

    const created = await request(app).post('/api/v1/products').set(authHeader).send({
      name: 'HB Pencil',
      kind: 'stationery',
      supplier_id: supplierId,
      selling_price: 300,
    });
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
