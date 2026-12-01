// Purpose: Load and validate authentication and CORS settings from environment variables.
// Fails fast at startup if JWT_SECRET is missing or too short (except in test mode).

const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_JWT_EXPIRES_IN = '8h';
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

// Why: Tests need a deterministic secret without requiring a .env file on every developer
// machine or CI runner. Non-test runs NEVER fall back to this value.
const TEST_FALLBACK_JWT_SECRET = 'test-only-jwt-secret-must-be-at-least-32-chars';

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
 * Read and validate auth and CORS configuration from environment variables (with optional overrides).
 *
 * @param {{
 *   jwtSecret?: string,
 *   jwtExpiresIn?: string,
 *   shopUsername?: string,
 *   shopPasswordHash?: string,
 *   corsOrigins?: string[],
 *   isTest?: boolean,
 * }} [overrides={}] - Optional overrides used by tests.
 * @returns {{
 *   jwtSecret: string,
 *   jwtExpiresIn: string,
 *   shopUsername: string,
 *   shopPasswordHash: string,
 *   corsOrigins: string[],
 * }} Validated configuration object.
 */
export function loadConfig(overrides = {}) {
  const isTest =
    overrides.isTest ?? (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true');

  const rawSecret = overrides.jwtSecret ?? process.env.JWT_SECRET;
  const jwtSecret = rawSecret || (isTest ? TEST_FALLBACK_JWT_SECRET : '');

  // Why: A short or missing JWT_SECRET makes tokens easy to forge. Refusing to start
  // prevents accidentally deploying an insecure server.
  if (!isTest && jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set and at least ${MIN_JWT_SECRET_LENGTH} characters long.`,
    );
  }

  const jwtExpiresIn =
    overrides.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? DEFAULT_JWT_EXPIRES_IN;
  const shopUsername = overrides.shopUsername ?? process.env.SHOP_USERNAME ?? '';
  const shopPasswordHash = overrides.shopPasswordHash ?? process.env.SHOP_PASSWORD_HASH ?? '';
  const corsOrigins = overrides.corsOrigins ?? parseCorsOrigins(process.env.CORS_ORIGIN);

  return {
    jwtSecret,
    jwtExpiresIn,
    shopUsername,
    shopPasswordHash,
    corsOrigins,
  };
}
