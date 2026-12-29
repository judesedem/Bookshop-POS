// Purpose: Verify Stage 2 app core behavior (health route, 404s, JSON parsing, validation, errors).
// Uses Vitest and Supertest against createApp() without binding a real network port.

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { AppError } from '../src/errors/AppError.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { validate } from '../src/middleware/validate.js';
import { createTestApp } from './helpers/testApp.js';

/**
 * Build a minimal Express app for testing middleware (validate and errorHandler) in isolation.
 *
 * @returns {import('express').Express} Test-only Express application.
 */
function createMiddlewareTestApp() {
  const app = express();
  app.use(express.json());

  const sampleBodySchema = z.strictObject({
    supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
    email: z.email({ error: 'email must be valid' }),
    name: z.string({ error: 'name is required' }).trim().min(1, { error: 'name cannot be empty' }),
  });

  const sampleQuerySchema = z.strictObject({
    active: z.enum(['true', 'false'], { error: 'active must be true or false' }),
  });

  const sampleParamsSchema = z.strictObject({
    supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
  });

  app.post('/test-body', validate(sampleBodySchema, 'body'), (req, res) => {
    res.status(200).json({
      data: {
        validated_body: req.validated.body,
        raw_body: req.body,
      },
    });
  });

  app.get('/test-query', validate(sampleQuerySchema, 'query'), (req, res) => {
    res.status(200).json({ data: req.validated.query });
  });

  app.get('/test-params/:supplier_id', validate(sampleParamsSchema, 'params'), (req, res) => {
    res.status(200).json({ data: req.validated.params });
  });

  app.get('/test-app-error', (_req, _res, next) => {
    next(new AppError(409, 'DUPLICATE_NAME', 'A supplier with that name already exists.'));
  });

  app.get('/test-unexpected-error', () => {
    throw new Error('Sensitive database details that must not leak');
  });

  app.use(errorHandler);
  return app;
}

describe('Stage 2: App core', () => {
  it('returns 200 with ok status and UTC timestamp on GET /api/v1/health', async () => {
    const app = createApp();
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
    expect(Number.isNaN(Date.parse(response.body.data.timestamp))).toBe(false);
    // Why: Checking one Helmet header confirms Helmet middleware is active on responses.
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns 404 in standard error format for unknown routes', async () => {
    const app = createApp();
    // Why: Routes outside /api/v1 bypass requireAuth and reach the 404 handler directly.
    const response = await request(app).get('/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /does-not-exist',
      },
    });
  });

  it('returns 400 INVALID_JSON when request body is malformed JSON', async () => {
    const app = createApp();
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{ bad json');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON.',
      },
    });
  });

  it('stores validated body, query, and params only on req.validated', async () => {
    const app = createMiddlewareTestApp();
    const rawPayload = {
      supplier_id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'shop@example.com',
      name: '  Aki-Ola Publications  ',
    };

    const bodyRes = await request(app).post('/test-body').send(rawPayload);
    expect(bodyRes.status).toBe(200);
    expect(bodyRes.body).toEqual({
      data: {
        validated_body: {
          ...rawPayload,
          name: 'Aki-Ola Publications',
        },
        raw_body: rawPayload,
      },
    });

    const queryRes = await request(app).get('/test-query?active=true');
    expect(queryRes.status).toBe(200);
    expect(queryRes.body).toEqual({ data: { active: 'true' } });

    const paramsRes = await request(app).get(`/test-params/${rawPayload.supplier_id}`);
    expect(paramsRes.status).toBe(200);
    expect(paramsRes.body).toEqual({ data: { supplier_id: rawPayload.supplier_id } });
  });

  it('returns 400 VALIDATION_ERROR when Zod 4 validation fails', async () => {
    const app = createMiddlewareTestApp();
    const response = await request(app).post('/test-body').send({
      supplier_id: 'not-a-uuid',
      email: 'not-an-email',
      name: '',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toContain('supplier_id: supplier_id must be a valid UUID');
    expect(response.body.error.message).toContain('email: email must be valid');
    expect(response.body.error.message).toContain('name: name cannot be empty');
  });

  it('formats AppError and hides details on unexpected 500 errors', async () => {
    const app = createMiddlewareTestApp();

    const conflictRes = await request(app).get('/test-app-error');
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body).toEqual({
      error: {
        code: 'DUPLICATE_NAME',
        message: 'A supplier with that name already exists.',
      },
    });

    const serverErrRes = await request(app).get('/test-unexpected-error');
    expect(serverErrRes.status).toBe(500);
    expect(serverErrRes.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
  });

  it('returns 413 PAYLOAD_TOO_LARGE instead of 500 when the JSON body is over 100kb', async () => {
    const app = createApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'shopkeeper', password: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body is too large. Send fewer items in one request.',
      },
    });
  });

  it('returns 415 UNSUPPORTED_MEDIA_TYPE instead of 500 for an unsupported body charset', async () => {
    const app = createApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json; charset=klingon')
      .send('{"username":"shopkeeper","password":"x"}');

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('returns 400 BAD_REQUEST instead of 500 for a broken URL encoding in a route param', async () => {
    const { app, authHeader, cleanup } = await createTestApp();
    try {
      const response = await request(app).get('/api/v1/sales/%E0%A4%A').set(authHeader);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: {
          code: 'BAD_REQUEST',
          message: 'The request URL is not valid. Check the link and try again.',
        },
      });
    } finally {
      await cleanup();
    }
  });

  it('never exposes library error messages for framework 4xx errors', async () => {
    const app = express();
    app.get('/test-http-error', (_req, _res, next) => {
      const err = new Error('internal library detail');
      err.status = 403;
      next(err);
    });
    app.use(errorHandler);

    const response = await request(app).get('/test-http-error');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(response.body.error.message).not.toContain('internal library detail');
  });
});
