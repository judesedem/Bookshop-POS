// Purpose: Integration tests for /api/v1/attributes and nested /values endpoints.
// Written by Victoria (PR #21); adapted to docs/data-model.md (attribute values are keyed by value_id).

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/testApp.js';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

describe('/api/v1/attributes', () => {
  let app;
  let authHeader;
  let cleanup;

  beforeEach(async () => {
    ({ app, authHeader, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('creates an attribute, rejects duplicates/invalid input, and filters by active', async () => {
    const created = await request(app)
      .post('/api/v1/attributes')
      .set(authHeader)
      .send({ name: '  Size  ' });

    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      attribute_id: expect.stringMatching(UUID_V4_REGEX),
      name: 'Size',
      active: true,
    });

    const dup = await request(app)
      .post('/api/v1/attributes')
      .set(authHeader)
      .send({ name: 'size' });
    expect(dup.status).toBe(409);

    const bad = await request(app).post('/api/v1/attributes').set(authHeader).send({ name: '   ' });
    expect(bad.status).toBe(400);

    const attrId = created.body.data.attribute_id;
    const deactivated = await request(app)
      .patch(`/api/v1/attributes/${attrId}`)
      .set(authHeader)
      .send({ active: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.active).toBe(false);

    const activeList = await request(app).get('/api/v1/attributes?active=true').set(authHeader);
    expect(activeList.body.data).toEqual([]);
  });

  it('creates, lists, updates, and prevents duplicate attribute values', async () => {
    const attrRes = await request(app)
      .post('/api/v1/attributes')
      .set(authHeader)
      .send({ name: 'Binding' });
    const attrId = attrRes.body.data.attribute_id;

    const valRes = await request(app)
      .post(`/api/v1/attributes/${attrId}/values`)
      .set(authHeader)
      .send({ value: 'Hardcover' });
    expect(valRes.status).toBe(201);
    expect(valRes.body.data).toMatchObject({
      value_id: expect.stringMatching(UUID_V4_REGEX),
      attribute_id: attrId,
      value: 'Hardcover',
      active: true,
    });

    const dupVal = await request(app)
      .post(`/api/v1/attributes/${attrId}/values`)
      .set(authHeader)
      .send({ value: 'hardcover' });
    expect(dupVal.status).toBe(409);

    const valId = valRes.body.data.value_id;
    const updatedVal = await request(app)
      .patch(`/api/v1/attributes/${attrId}/values/${valId}`)
      .set(authHeader)
      .send({ active: false });
    expect(updatedVal.status).toBe(200);
    expect(updatedVal.body.data.active).toBe(false);

    // Values come with their attribute, so the attribute shows the deactivated value.
    const withValues = await request(app).get(`/api/v1/attributes/${attrId}`).set(authHeader);
    expect(withValues.body.data.values).toEqual([
      expect.objectContaining({ value_id: valId, value: 'Hardcover', active: false }),
    ]);
    const missingAttr = await request(app)
      .get(`/api/v1/attributes/${MISSING_UUID}`)
      .set(authHeader);
    expect(missingAttr.status).toBe(404);
  });

  it('returns 404 for unknown attribute IDs and 404 on DELETE', async () => {
    const getMissing = await request(app).get(`/api/v1/attributes/${MISSING_UUID}`).set(authHeader);
    expect(getMissing.status).toBe(404);

    const del = await request(app).delete(`/api/v1/attributes/${MISSING_UUID}`).set(authHeader);
    expect(del.status).toBe(404);
  });
});
