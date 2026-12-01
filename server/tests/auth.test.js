// Purpose: Integration tests for authentication, JWT protection, login rate limiting, and CORS allowlist.
// Uses isolated temp-file test apps via createTestApp() so no real .env or data file is touched.

import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createTestApp } from './helpers/testApp.js';

describe('Stage 7: Authentication, rate limiting, and CORS', () => {
  let app;
  let config;
  let credentials;
  let cleanup;

  beforeEach(async () => {
    ({ app, config, credentials, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('logs in with valid credentials and returns current username from GET /api/v1/auth/me', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send(credentials);

    expect(loginRes.status).toBe(200);
    expect(typeof loginRes.body.data.token).toBe('string');
    expect(loginRes.body.data.token.length).toBeGreaterThan(20);
    expect(loginRes.body.data.expires_in).toBe('8h');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({
      data: {
        username: credentials.username,
      },
    });
  });

  it('returns 401 UNAUTHORIZED with the exact same message for wrong password and unknown username', async () => {
    const wrongPasswordRes = await request(app).post('/api/v1/auth/login').send({
      username: credentials.username,
      password: 'definitely-wrong-password',
    });

    const unknownUsernameRes = await request(app).post('/api/v1/auth/login').send({
      username: 'someone-else',
      password: credentials.password,
    });

    expect(wrongPasswordRes.status).toBe(401);
    expect(unknownUsernameRes.status).toBe(401);
    expect(wrongPasswordRes.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Invalid username or password',
      },
    });
    expect(unknownUsernameRes.body).toEqual(wrongPasswordRes.body);
  });

  it('rejects missing, malformed, expired, and tampered tokens with 401 UNAUTHORIZED', async () => {
    const missingRes = await request(app).get('/api/v1/auth/me');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error.code).toBe('UNAUTHORIZED');

    const malformedRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Token not-a-bearer-header');
    expect(malformedRes.status).toBe(401);
    expect(malformedRes.body.error.code).toBe('UNAUTHORIZED');

    const expiredToken = jwt.sign({ sub: credentials.username }, config.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: -10,
    });
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('UNAUTHORIZED');

    const validToken = jwt.sign({ sub: credentials.username }, config.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    // Flip the last character of the JWT signature to simulate tampering.
    const tamperedToken = `${validToken.slice(0, -1)}${validToken.endsWith('a') ? 'b' : 'a'}`;
    const tamperedRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tamperedToken}`);
    expect(tamperedRes.status).toBe(401);
    expect(tamperedRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('allows GET /api/v1/health without a token while protecting other routes', async () => {
    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.status).toBe('ok');

    const brandsRes = await request(app).get('/api/v1/brands');
    expect(brandsRes.status).toBe(401);
    expect(brandsRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 429 RATE_LIMITED after 10 failed login attempts', async () => {
    const limited = await createTestApp({
      loginRateLimit: { windowMs: 60_000, limit: 10 },
    });

    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const failedRes = await request(limited.app).post('/api/v1/auth/login').send({
          username: limited.credentials.username,
          password: 'wrong-password',
        });
        expect(failedRes.status).toBe(401);
      }

      const blockedRes = await request(limited.app).post('/api/v1/auth/login').send({
        username: limited.credentials.username,
        password: 'wrong-password',
      });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body).toEqual({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many login attempts. Please try again later.',
        },
      });
    } finally {
      await limited.cleanup();
    }
  });

  it('allows listed CORS origins and blocks unlisted origins', async () => {
    const allowedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blockedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://untrusted-site.example');
    expect(blockedRes.status).toBe(200);
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses to start outside test mode when JWT_SECRET is missing or shorter than 32 chars', () => {
    expect(() => loadConfig({ isTest: false, jwtSecret: '' })).toThrow(/JWT_SECRET must be set/);
    expect(() => loadConfig({ isTest: false, jwtSecret: 'too-short-secret' })).toThrow(
      /at least 32 characters/,
    );
  });
});
