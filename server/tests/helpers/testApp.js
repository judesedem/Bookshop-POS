// Purpose: Provide a shared test helper that spins up an isolated Express app with a temp JSON store.
// Also creates a valid JWT authHeader so every resource test suite can call protected routes easily.

import express from 'express';
import jwt from 'jsonwebtoken';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createStore } from '../../src/store/index.js';
import { hashPassword } from '../../src/utils/password.js';
import { checkResponses } from './contract.js';

const TEST_USERNAME = 'shopkeeper';
const TEST_PASSWORD = 'test-shop-password-123';
const TEST_JWT_SECRET = 'test-only-jwt-secret-must-be-at-least-32-chars';

// Why: Production scrypt costs about 0.3 s per login by design, and some suites log in a dozen
// times, which times out on slow CI runners. Tests hash the shopkeeper password at a lower cost
// (the dummy hash follows it), the way Django and Rails use fast hashers in tests. Production
// cost is covered by tests/password.test.js. The hash is also cached once per test file.
const TEST_SCRYPT_PARAMS = Object.freeze({ N: 2 ** 14, r: 8, p: 1 });
let cachedPasswordHashPromise = null;

/**
 * Return the cached scrypt hash for the default test shopkeeper password.
 *
 * @returns {Promise<string>} Scrypt password hash string.
 */
function getTestPasswordHash() {
  if (!cachedPasswordHashPromise) {
    cachedPasswordHashPromise = hashPassword(TEST_PASSWORD, { params: TEST_SCRYPT_PARAMS });
  }
  return cachedPasswordHashPromise;
}

/**
 * Create an isolated Express app backed by a temporary JSON data file and a valid auth header.
 *
 * @param {{
 *   config?: Parameters<typeof loadConfig>[0],
 *   apiRateLimit?: { windowMs?: number, limit?: number },
 *   loginRateLimit?: { windowMs?: number, limit?: number },
 *   logger?: import('pino').Logger,
 * }} [options={}] - Optional config, rate-limit, or logger overrides for specific tests.
 * @returns {Promise<{
 *   app: import('express').Express,
 *   store: ReturnType<typeof createStore>,
 *   dataFile: string,
 *   cleanup: () => Promise<void>,
 *   authHeader: { Authorization: string },
 *   token: string,
 *   config: ReturnType<typeof loadConfig>,
 *   credentials: { username: string, password: string },
 * }>} Ready-to-test app, initialized store, temp file path, authHeader, and cleanup function.
 */
export async function createTestApp(options = {}) {
  // Why: Each test gets its own OS temp folder so tests never interfere with each other
  // and never touch the real data file in server/data/.
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-test-'));
  // Why: The suite runs on SQLite, the default store. TEST_STORE=json runs it on the JSON store
  // instead (CI runs both), so the two drivers can never behave differently unnoticed.
  const dataFile = path.join(
    tempDir,
    process.env.TEST_STORE === 'json' ? 'db.json' : 'bookshop.db',
  );
  const store = createStore({ filePath: dataFile });
  await store.init();

  const shopPasswordHash = await getTestPasswordHash();
  const config = loadConfig({
    isTest: true,
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '8h',
    shopUsername: TEST_USERNAME,
    shopPasswordHash,
    corsOrigins: ['http://localhost:5173'],
    ...options.config,
  });

  // Why: Every response goes through the OpenAPI contract check (tests/helpers/contract.js), so
  // the whole suite also proves docs/openapi.json describes what the server really sends.
  const app = express();
  app.use(checkResponses());
  app.use(
    createApp({
      store,
      config,
      apiRateLimit: options.apiRateLimit,
      loginRateLimit: options.loginRateLimit,
      logger: options.logger,
    }),
  );

  const token = jwt.sign({ sub: config.shopUsername }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtExpiresIn,
  });

  const authHeader = { Authorization: `Bearer ${token}` };

  /**
   * Remove the temporary folder and data file created for this test.
   *
   * @returns {Promise<void>}
   */
  async function cleanup() {
    await store.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  return {
    app,
    store,
    dataFile,
    cleanup,
    authHeader,
    token,
    config,
    credentials: {
      username: config.shopUsername,
      password: TEST_PASSWORD,
    },
  };
}
