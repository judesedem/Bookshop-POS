// Purpose: Integration tests for the /api/v1/brands template endpoints using Vitest and Supertest.
// Each test runs against a fresh temporary JSON file and sends the test authHeader.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store/index.js';
import { createTestApp } from './helpers/testApp.js';

describe('Stage 4: /api/v1/brands', () => {
  let app;
  let dataFile;
  let authHeader;
  let config;
  let cleanup;

  beforeEach(async () => {
    ({ app, dataFile, authHeader, config, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('creates a brand with 201, trimmed name, server UUID, and active: true', async () => {
    const res = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: '  Vistaline  ' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      data: {
        brand_id: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        ),
        name: 'Vistaline',
        active: true,
      },
    });
  });

  it('returns 400 when creating a brand with an empty or whitespace-only name', async () => {
    const res = await request(app).post('/api/v1/brands').set(authHeader).send({ name: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 409 CONFLICT when creating a duplicate brand name in different letter case', async () => {
    await request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Vistaline' });

    const duplicateRes = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: '  vIsTaLiNe  ' });

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.error.code).toBe('CONFLICT');
  });

  it('lists all brands and filters by ?active=true and ?active=false', async () => {
    const first = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: 'Vistaline' });
    const second = await request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Bic' });

    await request(app)
      .patch(`/api/v1/brands/${second.body.data.brand_id}`)
      .set(authHeader)
      .send({ active: false });

    const allRes = await request(app).get('/api/v1/brands').set(authHeader);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data).toHaveLength(2);

    const activeRes = await request(app).get('/api/v1/brands?active=true').set(authHeader);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data).toEqual([first.body.data]);

    const inactiveRes = await request(app).get('/api/v1/brands?active=false').set(authHeader);
    expect(inactiveRes.status).toBe(200);
    expect(inactiveRes.body.data).toEqual([{ ...second.body.data, active: false }]);

    const badFilterRes = await request(app).get('/api/v1/brands?active=yes').set(authHeader);
    expect(badFilterRes.status).toBe(400);
    expect(badFilterRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('gets a brand by ID, returns 404 for an unknown UUID, and 400 for a bad UUID', async () => {
    const created = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: 'Nataraj' });
    const brandId = created.body.data.brand_id;

    const okRes = await request(app).get(`/api/v1/brands/${brandId}`).set(authHeader);
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ data: created.body.data });

    const missingRes = await request(app)
      .get('/api/v1/brands/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const badIdRes = await request(app).get('/api/v1/brands/not-a-uuid').set(authHeader);
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('patches brand name (including same-brand recasing) and active status', async () => {
    const created = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: 'vistaline' });
    const brandId = created.body.data.brand_id;

    // Renaming a brand to its own name with updated casing must succeed.
    const recaseRes = await request(app)
      .patch(`/api/v1/brands/${brandId}`)
      .set(authHeader)
      .send({ name: 'Vistaline' });
    expect(recaseRes.status).toBe(200);
    expect(recaseRes.body.data.name).toBe('Vistaline');
    expect(recaseRes.body.data.active).toBe(true);

    const renameRes = await request(app)
      .patch(`/api/v1/brands/${brandId}`)
      .set(authHeader)
      .send({ name: 'Vistaline Ghana' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.name).toBe('Vistaline Ghana');

    const deactivateRes = await request(app)
      .patch(`/api/v1/brands/${brandId}`)
      .set(authHeader)
      .send({ active: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data).toEqual({
      brand_id: brandId,
      name: 'Vistaline Ghana',
      active: false,
    });
  });

  it('returns 409 when patching to a name owned by another brand, and 400 for empty or unknown fields', async () => {
    await request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Vistaline' });
    const second = await request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Bic' });
    const secondId = second.body.data.brand_id;

    const clashRes = await request(app)
      .patch(`/api/v1/brands/${secondId}`)
      .set(authHeader)
      .send({ name: 'VISTALINE' });
    expect(clashRes.status).toBe(409);
    expect(clashRes.body.error.code).toBe('CONFLICT');

    const emptyBodyRes = await request(app)
      .patch(`/api/v1/brands/${secondId}`)
      .set(authHeader)
      .send({});
    expect(emptyBodyRes.status).toBe(400);
    expect(emptyBodyRes.body.error.code).toBe('VALIDATION_ERROR');

    const unknownFieldRes = await request(app)
      .patch(`/api/v1/brands/${secondId}`)
      .set(authHeader)
      .send({ name: 'Bic Pen', extra: 'not allowed' });
    expect(unknownFieldRes.status).toBe(400);
    expect(unknownFieldRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('persists created brands to the JSON file so a newly initialized store still has them', async () => {
    const created = await request(app)
      .post('/api/v1/brands')
      .set(authHeader)
      .send({ name: 'Schneider' });
    expect(created.status).toBe(201);

    // Re-init a brand-new store instance pointing at the same file on disk.
    const reloadedStore = createStore({ filePath: dataFile });
    await reloadedStore.init();
    const reloadedApp = createApp({ store: reloadedStore, config });

    const fetched = await request(reloadedApp)
      .get(`/api/v1/brands/${created.body.data.brand_id}`)
      .set(authHeader);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({ data: created.body.data });
    await reloadedStore.close();
  });

  it('only one of two simultaneous POSTs with the same name succeeds', async () => {
    const [firstRes, secondRes] = await Promise.all([
      request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Vistaline' }),
      request(app).post('/api/v1/brands').set(authHeader).send({ name: 'Vistaline' }),
    ]);

    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const listRes = await request(app).get('/api/v1/brands').set(authHeader);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
  });

  it('returns 404 when patching an unknown brand id', async () => {
    const res = await request(app)
      .patch('/api/v1/brands/550e8400-e29b-41d4-a716-446655440000')
      .set(authHeader)
      .send({ active: false });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
