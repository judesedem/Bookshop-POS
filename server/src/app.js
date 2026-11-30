// Purpose: Build and configure the Express 5 application with middleware, routes, and error handling.
// Accepts an optional { store } so tests can run against a temporary data file instead of data/db.json.

import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { createApiRouter } from './routes/index.js';
import { store as defaultStore } from './store/index.js';
import { logger } from './utils/logger.js';

/**
 * Create and configure the Express 5 application instance.
 *
 * @param {{ store?: import('./store/index.js').store }} [options={}] - Optional dependencies.
 * @returns {import('express').Express} Configured Express application.
 */
export function createApp({ store = defaultStore } = {}) {
  const app = express();

  // Why: helmet runs first so every response (including errors) gets safe HTTP security headers.
  app.use(helmet());

  // Why: cors allows the React front end (served on a different origin/port in dev) to call this API.
  app.use(cors());

  // Why: pino-http logs each request/response and attaches req.log for downstream handlers.
  app.use(pinoHttp({ logger }));

  // Why: Cap JSON request bodies at 100kb so accidentally huge payloads do not exhaust memory.
  app.use(express.json({ limit: '100kb' }));

  // Why: Passing { store } lets Supertest suites inject a temp-file store while server.js
  // automatically uses the shared default store.
  app.use('/api/v1', createApiRouter({ store }));

  // Why: notFound must be mounted after all real routes so it only catches unmatched paths,
  // and errorHandler must be last so Express routes all errors (including 404s) to it.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
