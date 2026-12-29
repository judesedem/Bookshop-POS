// Purpose: Load and validate authentication, CORS, rate-limit, and proxy settings from env vars.
// Fails fast at startup if required security settings are missing or invalid.

import { isValidPasswordHash, needsRehash } from '../utils/password.js';

const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_JWT_EXPIRES_IN = '8h';
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';
const DEFAULT_RATE_LIMIT_MAX = 300;
const DEFAULT_LOGIN_RATE_LIMIT_MAX = 10;

// Why: Tests need a deterministic secret without requiring a .env file on every developer
// machine or CI runner. Non-test runs NEVER fall back to this value.
const TEST_FALLBACK_JWT_SECRET = 'test-only-jwt-secret-must-be-at-least-32-chars';

// Why: Secrets that were ever published (the old .env.example value, the test fallback above)
// or that still read like a placeholder are public knowledge. Anyone could use them to sign a
// valid token, so production must refuse them even though they pass the length check.
const KNOWN_PUBLIC_JWT_SECRETS = new Set([
  'replace-with-a-long-random-secret-at-least-32-chars',
  TEST_FALLBACK_JWT_SECRET,
]);
const PLACEHOLDER_SECRET_PATTERN = /replace[-_ ]?with|change[-_ ]?me|your[-_ ]?secret|placeholder/i;

export const GENERATE_SECRET_HINT =
  "Generate one with: node -e \"console.log(require('node:crypto').randomBytes(32).toString('base64url'))\"";

/**
 * Check whether a JWT secret is a published or placeholder value that must never be used in production.
 *
 * @param {string} secret - Candidate JWT_SECRET value.
 * @returns {boolean} True when the secret is publicly known or looks like a placeholder.
 */
export function isPublicOrPlaceholderSecret(secret) {
  return KNOWN_PUBLIC_JWT_SECRETS.has(secret) || PLACEHOLDER_SECRET_PATTERN.test(secret);
}

/**
 * Parse a comma-separated CORS_ORIGIN string into a clean list of allowed origins.
 *
 * @param {string | undefined} rawOrigins - Raw CORS_ORIGIN environment value.
 * @returns {string[]} Non-empty array of trimmed origin strings.
 */
export function parseCorsOrigins(rawOrigins) {
  const source = rawOrigins && rawOrigins.trim() !== '' ? rawOrigins : DEFAULT_CORS_ORIGIN;
  return source
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Parse a positive integer environment variable with a default fallback.
 *
 * @param {string | number | undefined} rawValue - Raw env value or override.
 * @param {number} defaultValue - Fallback when unset or empty.
 * @param {string} envName - Env variable name for clear error messages.
 * @returns {number} Positive integer value.
 */
function parsePositiveInt(rawValue, defaultValue, envName) {
  if (rawValue === undefined || rawValue === '') {
    return defaultValue;
  }

  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid ${envName} value "${rawValue}". Expected a positive integer.`);
  }

  return parsed;
}

/**
 * Parse the TRUST_PROXY environment variable into a value accepted by Express app.set('trust proxy').
 *
 * @param {string | boolean | number | undefined} rawValue - Raw TRUST_PROXY env value.
 * @returns {boolean | number | string} Express trust proxy setting (defaults to false).
 */
export function parseTrustProxy(rawValue) {
  if (rawValue === undefined || rawValue === '' || rawValue === false) {
    return false;
  }

  if (rawValue === true) {
    return true;
  }

  if (typeof rawValue === 'number') {
    return rawValue;
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  if (normalized === 'true') {
    return true;
  }

  const asNumber = Number(normalized);
  if (Number.isInteger(asNumber) && asNumber >= 1) {
    return asNumber;
  }

  return String(rawValue).trim();
}

/**
 * Read and validate auth, CORS, rate-limit, and proxy configuration from env (with optional overrides).
 *
 * @param {{
 *   nodeEnv?: string,
 *   jwtSecret?: string,
 *   jwtExpiresIn?: string,
 *   shopUsername?: string,
 *   shopPasswordHash?: string,
 *   corsOrigin?: string,
 *   corsOrigins?: string[],
 *   rateLimitMax?: number | string,
 *   loginRateLimitMax?: number | string,
 *   trustProxy?: boolean | number | string,
 *   shop?: { name?: string, address?: string, phone?: string },
 *   isTest?: boolean,
 * }} [overrides={}] - Optional overrides used by tests.
 * @returns {{
 *   nodeEnv: string,
 *   jwtSecret: string,
 *   jwtExpiresIn: string,
 *   shopUsername: string,
 *   shopPasswordHash: string,
 *   corsOrigins: string[],
 *   rateLimitMax: number,
 *   loginRateLimitMax: number,
 *   trustProxy: boolean | number | string,
 *   shop: { name: string, address: string | null, phone: string | null },
 * }} Validated configuration object.
 */
export function loadConfig(overrides = {}) {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';
  const isTest =
    overrides.isTest ??
    (nodeEnv === 'test' || (process.env.VITEST === 'true' && overrides.nodeEnv === undefined));

  const rawSecret = overrides.jwtSecret ?? process.env.JWT_SECRET;
  const jwtSecret = rawSecret || (isTest ? TEST_FALLBACK_JWT_SECRET : '');

  // Why: A short or missing JWT_SECRET makes tokens easy to forge. Refusing to start
  // prevents accidentally deploying an insecure server.
  if (!isTest && jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set and at least ${MIN_JWT_SECRET_LENGTH} characters long. ${GENERATE_SECRET_HINT}`,
    );
  }

  // Why: A long but publicly known secret is as unsafe as no secret at all, so production
  // refuses placeholder or published values before the port opens.
  if (isProduction && isPublicOrPlaceholderSecret(jwtSecret)) {
    throw new Error(
      `JWT_SECRET is a placeholder or publicly known value and must not be used when NODE_ENV=production. ${GENERATE_SECRET_HINT}`,
    );
  }

  const jwtExpiresIn =
    overrides.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? DEFAULT_JWT_EXPIRES_IN;
  const shopUsername = overrides.shopUsername ?? process.env.SHOP_USERNAME ?? '';
  const shopPasswordHash = overrides.shopPasswordHash ?? process.env.SHOP_PASSWORD_HASH ?? '';

  const rawCorsOrigin = overrides.corsOrigin ?? process.env.CORS_ORIGIN;
  const hasExplicitCors =
    (Array.isArray(overrides.corsOrigins) && overrides.corsOrigins.length > 0) ||
    (typeof rawCorsOrigin === 'string' && rawCorsOrigin.trim().length > 0);

  // Why: In production, falling back to localhost CORS or allowing an empty password hash
  // would break deployment or leave login misconfigured. Fail fast before opening the port.
  if (isProduction) {
    if (!hasExplicitCors) {
      throw new Error('CORS_ORIGIN must be set explicitly when NODE_ENV=production.');
    }
    if (!shopPasswordHash.trim()) {
      throw new Error('SHOP_PASSWORD_HASH must be set when NODE_ENV=production.');
    }
  }

  // Why: A hash that cannot be parsed would make every login fail with "Invalid username or
  // password", which looks like a wrong password. Say what is wrong at startup instead.
  if (shopPasswordHash.trim() && !isValidPasswordHash(shopPasswordHash.trim())) {
    throw new Error(
      'SHOP_PASSWORD_HASH is not a valid scrypt hash. Generate a new one with "npm run hash-password".',
    );
  }

  const corsOrigins = overrides.corsOrigins ?? parseCorsOrigins(rawCorsOrigin);
  const rateLimitMax = parsePositiveInt(
    overrides.rateLimitMax ?? process.env.RATE_LIMIT_MAX,
    DEFAULT_RATE_LIMIT_MAX,
    'RATE_LIMIT_MAX',
  );
  const loginRateLimitMax = parsePositiveInt(
    overrides.loginRateLimitMax ?? process.env.LOGIN_RATE_LIMIT_MAX,
    DEFAULT_LOGIN_RATE_LIMIT_MAX,
    'LOGIN_RATE_LIMIT_MAX',
  );
  const trustProxy = parseTrustProxy(overrides.trustProxy ?? process.env.TRUST_PROXY);
  // Why: Printed at the top of every receipt. Optional, so a fresh clone still starts.
  const shop = {
    name: (overrides.shop?.name ?? process.env.SHOP_NAME ?? '').trim() || 'Book Shop',
    address: (overrides.shop?.address ?? process.env.SHOP_ADDRESS ?? '').trim() || null,
    phone: (overrides.shop?.phone ?? process.env.SHOP_PHONE ?? '').trim() || null,
  };

  return {
    nodeEnv,
    jwtSecret,
    jwtExpiresIn,
    shopUsername,
    shopPasswordHash,
    // Why: An older, cheaper hash still logs in; the server only warns so the owner can upgrade.
    passwordHashNeedsRehash: needsRehash(shopPasswordHash.trim()),
    corsOrigins,
    rateLimitMax,
    loginRateLimitMax,
    trustProxy,
    shop,
  };
}
