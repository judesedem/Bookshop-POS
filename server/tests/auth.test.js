// Purpose: Integration tests for authentication, JWT protection, login rate limiting, and CORS allowlist.
// Uses isolated temp-file test apps via createTestApp() so no real .env or data file is touched.

import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import pino from 'pino';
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

  it('allows 12 successful logins in a row without triggering 429', async () => {
    const limited = await createTestApp({
      loginRateLimit: { windowMs: 60_000, limit: 10 },
    });

    try {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const okRes = await request(limited.app)
          .post('/api/v1/auth/login')
          .send(limited.credentials);
        expect(okRes.status).toBe(200);
        expect(typeof okRes.body.data.token).toBe('string');
      }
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

  it('logs failed login and rejected token at warn level without ever logging password or token', async () => {
    const rawLogLines = [];
    const memoryStream = new Writable({
      write(chunk, _encoding, callback) {
        rawLogLines.push(chunk.toString('utf8'));
        callback();
      },
    });

    const captureLogger = pino(
      {
        level: 'warn',
        redact: { paths: ['req.headers.authorization'], censor: '[REDACTED]' },
      },
      memoryStream,
    );

    const loggedApp = await createTestApp({ logger: captureLogger });

    try {
      const secretAttemptedPassword = 'SuperSecretWrongPassword!987';
      const failedLogin = await request(loggedApp.app).post('/api/v1/auth/login').send({
        username: loggedApp.credentials.username,
        password: secretAttemptedPassword,
      });
      expect(failedLogin.status).toBe(401);

      const fakeSecretToken = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.bad-signature-token-value';
      const rejectedToken = await request(loggedApp.app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${fakeSecretToken}`);
      expect(rejectedToken.status).toBe(401);

      const allLogsText = rawLogLines.join('');
      expect(allLogsText).not.toContain(secretAttemptedPassword);
      expect(allLogsText).not.toContain(fakeSecretToken);

      const parsedLogs = rawLogLines.map((line) => JSON.parse(line));
      const failedLoginLog = parsedLogs.find((entry) => entry.msg === 'Failed login attempt');
      expect(failedLoginLog).toBeDefined();
      expect(failedLoginLog.level).toBe(40);
      expect(failedLoginLog.request_id).toBeDefined();
      expect(failedLoginLog.ip).toBeDefined();
      expect(failedLoginLog.reason).toBe('invalid_credentials');

      const rejectedTokenLog = parsedLogs.find(
        (entry) => entry.msg === 'Rejected authentication token',
      );
      expect(rejectedTokenLog).toBeDefined();
      expect(rejectedTokenLog.level).toBe(40);
      expect(rejectedTokenLog.request_id).toBeDefined();
      expect(rejectedTokenLog.ip).toBeDefined();
      expect(rejectedTokenLog.reason).toBe('invalid_token');
    } finally {
      await loggedApp.cleanup();
    }
  });

  it('exempts GET /api/v1/health from the general rate limit while still returning 429 on other routes', async () => {
    const limited = await createTestApp({
      apiRateLimit: { windowMs: 60_000, limit: 3 },
    });

    try {
      // Call /api/v1/health more times than the limit (5 > 3) and expect 200 every time.
      for (let i = 0; i < 5; i += 1) {
        const healthRes = await request(limited.app).get('/api/v1/health');
        expect(healthRes.status).toBe(200);
      }

      // Another /api/v1 route must still be rate-limited after 3 requests.
      for (let i = 0; i < 3; i += 1) {
        const okRes = await request(limited.app).get('/api/v1/auth/me').set(limited.authHeader);
        expect(okRes.status).toBe(200);
      }

      const blockedRes = await request(limited.app).get('/api/v1/auth/me').set(limited.authHeader);
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body).toEqual({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please try again later.',
        },
      });
    } finally {
      await limited.cleanup();
    }
  });

  it('enforces strict startup checks when NODE_ENV=production', () => {
    const validSecret = 'a-very-long-production-jwt-secret-at-least-32-chars';
    const validHash = 'scrypt$N=16384,r=8,p=1$00112233445566778899aabbccddeeff$' + 'a'.repeat(128);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: 'short',
        corsOrigin: 'https://pos.example.com',
        shopPasswordHash: validHash,
      }),
    ).toThrow(/JWT_SECRET must be set/);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: validSecret,
        corsOrigin: '',
        shopPasswordHash: validHash,
      }),
    ).toThrow(/CORS_ORIGIN must be set explicitly/);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: validSecret,
        corsOrigin: 'https://pos.example.com',
        shopPasswordHash: '',
      }),
    ).toThrow(/SHOP_PASSWORD_HASH must be set/);

    const validProdConfig = loadConfig({
      nodeEnv: 'production',
      jwtSecret: validSecret,
      corsOrigin: 'https://pos.example.com',
      shopPasswordHash: validHash,
      trustProxy: '1',
    });
    expect(validProdConfig.corsOrigins).toEqual(['https://pos.example.com']);
    expect(validProdConfig.trustProxy).toBe(1);
  });

  it('refuses placeholder or publicly known JWT secrets when NODE_ENV=production', () => {
    const validHash = 'scrypt$N=16384,r=8,p=1$00112233445566778899aabbccddeeff$' + 'a'.repeat(128);
    const publicSecrets = [
      // The value that used to ship in .env.example.
      'replace-with-a-long-random-secret-at-least-32-chars',
      // The test-only fallback secret, which is public in this repository.
      'test-only-jwt-secret-must-be-at-least-32-chars',
      'please-change-me-to-something-long-and-random',
      'your-secret-goes-here-make-it-long-enough-ok',
    ];

    for (const jwtSecret of publicSecrets) {
      expect(() =>
        loadConfig({
          nodeEnv: 'production',
          jwtSecret,
          corsOrigin: 'https://pos.example.com',
          shopPasswordHash: validHash,
        }),
      ).toThrow(/placeholder or publicly known/);
    }

    // Development keeps working with an old .env copied from the previous example.
    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        isTest: false,
        jwtSecret: 'replace-with-a-long-random-secret-at-least-32-chars',
      }),
    ).not.toThrow();
  });

  it('ships .env.example without a usable JWT_SECRET value', () => {
    const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    expect(example).toMatch(/^JWT_SECRET=$/m);
  });

  it('rejects a correctly signed token without exp once it is older than JWT_EXPIRES_IN', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    // Why: Set iat by hand to simulate a token minted 9 hours ago with no exp claim
    // (what an attacker holding a leaked secret might create).
    const oldNoExpToken = jwt.sign(
      { sub: credentials.username, iat: nowSeconds - 9 * 60 * 60 },
      config.jwtSecret,
      { algorithm: 'HS256' },
    );
    const freshNoExpToken = jwt.sign({ sub: credentials.username }, config.jwtSecret, {
      algorithm: 'HS256',
    });

    const oldRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldNoExpToken}`);
    expect(oldRes.status).toBe(401);
    expect(oldRes.body.error.code).toBe('UNAUTHORIZED');

    const freshRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshNoExpToken}`);
    expect(freshRes.status).toBe(200);
  });
});
