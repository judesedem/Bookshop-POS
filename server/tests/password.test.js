// Purpose: Unit and integration tests for password hashing cost (OWASP scrypt minimum), backwards
// compatibility with older hashes, equal-cost dummy checks for unknown usernames, and no-store caching.

import { scrypt } from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import {
  createDummyHash,
  hashPassword,
  isValidPasswordHash,
  needsRehash,
  SCRYPT_PARAMS,
  verifyPassword,
} from '../src/utils/password.js';
import { createTestApp } from './helpers/testApp.js';

/**
 * Build a hash the way the previous version of hashPassword did (N=2^14), to prove it still works.
 *
 * @param {string} password - Plaintext password.
 * @returns {Promise<string>} Hash with the old cost.
 */
function legacyHash(password) {
  const saltHex = '00112233445566778899aabbccddeeff';
  return new Promise((resolve, reject) => {
    scrypt(password, saltHex, 64, { N: 16384, r: 8, p: 1 }, (err, key) =>
      err ? reject(err) : resolve(`scrypt$N=16384,r=8,p=1$${saltHex}$${key.toString('hex')}`),
    );
  });
}

describe('password hashing', () => {
  it('hashes with the OWASP minimum cost (N=2^17, r=8, p=1) and verifies', async () => {
    expect(SCRYPT_PARAMS).toEqual({ N: 131072, r: 8, p: 1 });
    const hash = await hashPassword('correct horse battery');

    expect(hash.startsWith('scrypt$N=131072,r=8,p=1$')).toBe(true);
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
  });

  it('still verifies an older N=2^14 hash, and flags it for regeneration', async () => {
    const old = await legacyHash('old password');

    expect(await verifyPassword('old password', old)).toBe(true);
    expect(needsRehash(old)).toBe(true);
  });

  it('refuses hashes with impossible or dangerous cost values', () => {
    const tail = `$00112233445566778899aabbccddeeff$${'a'.repeat(128)}`;
    expect(isValidPasswordHash(`scrypt$N=131072,r=8,p=1${tail}`)).toBe(true);
    for (const params of [
      'N=1000,r=8,p=1', // not a power of two
      `N=${2 ** 21},r=8,p=1`, // would allocate 2 GB per login
      'N=131072,r=0,p=1',
      'N=131072,r=8,p=99',
      'N=abc,r=8,p=1',
    ]) {
      expect(isValidPasswordHash(`scrypt$${params}${tail}`)).toBe(false);
    }
    expect(isValidPasswordHash(`scrypt$N=131072,r=8,p=1$not-hex$${'a'.repeat(128)}`)).toBe(false);
    expect(isValidPasswordHash('bcrypt$whatever')).toBe(false);
  });

  it('gives unknown-username checks the same cost as the configured hash', async () => {
    const old = await legacyHash('x');
    expect(createDummyHash(old)).toMatch(/^scrypt\$N=16384,r=8,p=1\$/);
    expect(createDummyHash(await hashPassword('y'))).toMatch(/^scrypt\$N=131072,r=8,p=1\$/);
    expect(createDummyHash('garbage')).toMatch(/^scrypt\$N=131072,r=8,p=1\$/);
    expect(isValidPasswordHash(createDummyHash())).toBe(true);
  });
});

describe('password hash configuration', () => {
  it('refuses a malformed SHOP_PASSWORD_HASH at startup, in every environment', () => {
    for (const nodeEnv of ['development', 'production']) {
      expect(() =>
        loadConfig({
          nodeEnv,
          jwtSecret: 'a-very-long-production-jwt-secret-at-least-32-chars',
          corsOrigin: 'https://pos.example.com',
          shopPasswordHash: 'pasted-the-password-by-mistake',
        }),
      ).toThrow(/SHOP_PASSWORD_HASH is not a valid scrypt hash/);
    }
  });

  it('flags an older hash for a startup warning, but still accepts it', async () => {
    const config = loadConfig({ nodeEnv: 'test', shopPasswordHash: await legacyHash('pw') });
    expect(config.passwordHashNeedsRehash).toBe(true);
    const fresh = loadConfig({ nodeEnv: 'test', shopPasswordHash: await hashPassword('pw') });
    expect(fresh.passwordHashNeedsRehash).toBe(false);
  });
});

describe('Cache-Control on the API', () => {
  let cleanup;

  afterEach(async () => {
    await cleanup?.();
  });

  it('sends no-store on data, errors and the health check', async () => {
    const testApp = await createTestApp();
    cleanup = testApp.cleanup;
    const { app, authHeader } = testApp;

    const responses = [
      await request(app).get('/api/v1/health'),
      await request(app).get('/api/v1/sales').set(authHeader),
      await request(app).get('/api/v1/sales'), // 401
      await request(app).get('/api/v1/no-such-route').set(authHeader), // 404
    ];
    expect(responses.map((res) => res.status)).toEqual([200, 200, 401, 404]);
    for (const res of responses) {
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('accepts a lower cost override for tests and rejects an invalid one', async () => {
    const fast = await hashPassword('pw', { params: { N: 2 ** 14, r: 8, p: 1 } });
    expect(fast).toMatch(/^scrypt\$N=16384,r=8,p=1\$/);
    expect(await verifyPassword('pw', fast)).toBe(true);
    expect(needsRehash(fast)).toBe(true);
    await expect(hashPassword('pw', { params: { N: 1000, r: 8, p: 1 } })).rejects.toThrow(
      'Invalid scrypt cost parameters.',
    );
  });
});
