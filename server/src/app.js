// Purpose: Build and configure the Express 5 application with middleware, routes, and error handling.
// Restricts CORS to an explicit origin allowlist and redacts Authorization headers in request logs.

import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { loadConfig } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { createApiRouter } from './routes/index.js';
import { store as defaultStore } from './store/index.js';
import { logger } from './utils/logger.js';

/**
 * Build a CORS options object that only allows origins listed in CORS_ORIGIN.
 *
 * @param {string[]} allowedOrigins - List of allowed browser origin URLs.
 * @returns {import('cors').CorsOptions} Configured CORS middleware options.
 */
function createCorsOptions(allowedOrigins) {
  const allowlist = new Set(allowedOrigins);

  return {
    origin(origin, callback) {
      // Why: Requests with no Origin header (such as curl, Postman, or Supertest) are not
      // browser cross-origin requests and should be allowed through.
      if (!origin || allowlist.has(origin)) {
        callback(null, true);
        return;
      }

      // Why: Returning false omits Access-Control-Allow-Origin so browsers block unlisted sites.
      callback(null, false);
    },
  };
}

/**
 * Create and configure the Express 5 application instance.
 *
 * @param {{
 *   store?: import('./store/index.js').store,
 *   config?: Parameters<typeof loadConfig>[0],
 *   loginRateLimit?: { windowMs?: number, limit?: number },
 * }} [options={}] - Optional dependencies used by server.js and tests.
 * @returns {import('express').Express} Configured Express application.
 */
export function createApp({
  store = defaultStore,
  config: configOverrides = {},
  loginRateLimit,
} = {}) {
  const app = express();
  const config = loadConfig(configOverrides);

  // Why: helmet runs first so every response (including errors) gets safe HTTP security headers.
  app.use(helmet());

  // Why: Only allow browser front ends listed in CORS_ORIGIN (default http://localhost:5173).
  app.use(cors(createCorsOptions(config.corsOrigins)));

  // Why: pino-http logs each request/response using our logger, which redacts Authorization headers.
  app.use(pinoHttp({ logger }));

  // Why: Cap JSON request bodies at 100kb so accidentally huge payloads do not exhaust memory.
  app.use(express.json({ limit: '100kb' }));

  // Why: Passing { store, config, loginRateLimit } lets Supertest suites inject a temp-file store
  // and test auth config while server.js automatically uses the shared defaults.
  app.use('/api/v1', createApiRouter({ store, config, loginRateLimit }));

  // Why: notFound must be mounted after all real routes so it only catches unmatched paths,
  // and errorHandler must be last so Express routes all errors (including 404s) to it.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
