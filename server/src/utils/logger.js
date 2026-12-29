// Purpose: Create the shared Pino logger used for server startup, request logs, and errors.
// Redacts Authorization headers so JWT Bearer tokens are never written to log files or stdout.

import pino from 'pino';

/**
 * Build a configured Pino logger instance.
 *
 * @returns {import('pino').Logger} Configured Pino logger.
 */
export function createLogger() {
  // Why: Vitest sets NODE_ENV=test and VITEST=true; silencing logs by default keeps
  // test output clean while still allowing LOG_LEVEL to override it when debugging.
  const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
  const level = process.env.LOG_LEVEL || (isTest ? 'silent' : 'info');

  return pino({
    level,
    // Why: pino-http logs request headers on every request; redacting authorization
    // guarantees Bearer tokens never leak into logs.
    redact: {
      paths: ['req.headers.authorization'],
      censor: '[REDACTED]',
    },
  });
}

export const logger = createLogger();
