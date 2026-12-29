// Purpose: Integration tests for /api/v1/levels mirroring tests/brands.test.js.
// Written by Victoria (PR #21); passes unchanged against the dev implementation.
// Covers CRUD, validation errors, soft deactivation, persistence, and concurrency.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store/index.js';
import { createTestApp } from './helpers/testApp.js';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

describe('/api/v1/levels', () => {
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

  it('creates a level with 201, trimmed name, server UUID, and active: true', async () => {
    const res = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: '  Primary 1  ' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      data: {
        level_id: expect.stringMatching(UUID_V4_REGEX),
        name: 'Primary 1',
        active: true,
      },
    });
  });

  it('rejects empty name, missing name, and unknown fields on POST with 400', async () => {
    const empty = await request(app).post('/api/v1/levels').set(authHeader).send({ name: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app).post('/api/v1/levels').set(authHeader).send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const extra = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'Primary 2', extra: true });
    expect(extra.status).toBe(400);
    expect(extra.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects duplicate level names case-insensitively with 409', async () => {
    const first = await request(app).post('/api/v1/levels').set(authHeader).send({ name: 'JHS 1' });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: '  jhs 1  ' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
  });

  it('lists levels with optional active filter and rejects bad query values', async () => {
    const a = await request(app).post('/api/v1/levels').set(authHeader).send({ name: 'Primary 1' });
    const b = await request(app).post('/api/v1/levels').set(authHeader).send({ name: 'Primary 2' });

    await request(app)
      .patch(`/api/v1/levels/${b.body.data.level_id}`)
      .set(authHeader)
      .send({ active: false });

    const all = await request(app).get('/api/v1/levels').set(authHeader);
    expect(all.status).toBe(200);
    expect(all.body.data).toHaveLength(2);

    const activeOnly = await request(app).get('/api/v1/levels?active=true').set(authHeader);
    expect(activeOnly.status).toBe(200);
    expect(activeOnly.body.data.map((l) => l.level_id)).toEqual([a.body.data.level_id]);

    const inactiveOnly = await request(app).get('/api/v1/levels?active=false').set(authHeader);
    expect(inactiveOnly.status).toBe(200);
    expect(inactiveOnly.body.data.map((l) => l.level_id)).toEqual([b.body.data.level_id]);

    const badQuery = await request(app).get('/api/v1/levels?active=yes').set(authHeader);
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('gets a level by ID (200), returns 404 for unknown UUID, and 400 for invalid UUID', async () => {
    const created = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'SHS 1' });
    const id = created.body.data.level_id;

    const found = await request(app).get(`/api/v1/levels/${id}`).set(authHeader);
    expect(found.status).toBe(200);
    expect(found.body.data).toEqual(created.body.data);

    const missing = await request(app).get(`/api/v1/levels/${MISSING_UUID}`).set(authHeader);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const invalid = await request(app).get('/api/v1/levels/not-a-uuid').set(authHeader);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('updates name, allows recasing own name, rejects clashing name with 409, and toggles active', async () => {
    const first = await request(app).post('/api/v1/levels').set(authHeader).send({ name: 'jhs 1' });
    const second = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'JHS 2' });
    const firstId = first.body.data.level_id;

    // Recasing the same level must succeed
    const recased = await request(app)
      .patch(`/api/v1/levels/${firstId}`)
      .set(authHeader)
      .send({ name: 'JHS 1' });
    expect(recased.status).toBe(200);
    expect(recased.body.data.name).toBe('JHS 1');

    // Renaming to another level's name (case-insensitive) must fail with 409
    const clash = await request(app)
      .patch(`/api/v1/levels/${firstId}`)
      .set(authHeader)
      .send({ name: second.body.data.name.toLowerCase() });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('CONFLICT');

    // Soft deactivation and reactivation
    const deactivated = await request(app)
      .patch(`/api/v1/levels/${firstId}`)
      .set(authHeader)
      .send({ active: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.active).toBe(false);

    const reactivated = await request(app)
      .patch(`/api/v1/levels/${firstId}`)
      .set(authHeader)
      .send({ active: true });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.active).toBe(true);
  });

  it('rejects empty PATCH body, unknown fields, and unknown level ID', async () => {
    const created = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'SHS 2' });
    const id = created.body.data.level_id;

    const empty = await request(app).patch(`/api/v1/levels/${id}`).set(authHeader).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const extra = await request(app)
      .patch(`/api/v1/levels/${id}`)
      .set(authHeader)
      .send({ active: false, extra: 'nope' });
    expect(extra.status).toBe(400);
    expect(extra.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app)
      .patch(`/api/v1/levels/${MISSING_UUID}`)
      .set(authHeader)
      .send({ name: 'SHS 3' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('does not expose a DELETE route', async () => {
    const created = await request(app)
      .post('/api/v1/levels')
      .set(authHeader)
      .send({ name: 'KG 1' });

    const del = await request(app)
      .delete(`/api/v1/levels/${created.body.data.level_id}`)
      .set(authHeader);
    expect(del.status).toBe(404);
  });

  it('persists levels across store reload and handles concurrent duplicate POSTs', async () => {
    const [a, b] = await Promise.all([
      request(app).post('/api/v1/levels').set(authHeader).send({ name: 'SHS 1' }),
      request(app).post('/api/v1/levels').set(authHeader).send({ name: 'SHS 1' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);

    const reloadedStore = createStore({ filePath: dataFile });
    await reloadedStore.init();
    const reloadedApp = createApp({ store: reloadedStore, config });

    const list = await request(reloadedApp).get('/api/v1/levels').set(authHeader);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    await reloadedStore.close();
  });
});
