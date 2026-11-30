// Purpose: Build and configure the Express 5 application with middleware, routes, and error handling.
// Keeping app creation separate from server.js lets tests call the app without opening a network port.

import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { createApiRouter } from './routes/index.js';
import { logger } from './utils/logger.js';

/**
 * Create and configure the Express 5 application instance.
 *
 * @returns {import('express').Express} Configured Express application.
 */
export function createApp() {
  const app = express();

  // Why: helmet runs first so every response (including errors) gets safe HTTP security headers.
  app.use(helmet());

  // Why: cors allows the React front end (served on a different origin/port in dev) to call this API.
  app.use(cors());

  // Why: pino-http logs each request/response and attaches req.log for downstream handlers.
  app.use(pinoHttp({ logger }));

  // Why: Cap JSON request bodies at 100kb so accidentally huge payloads do not exhaust memory.
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/v1', createApiRouter());

  // Why: notFound must be mounted after all real routes so it only catches unmatched paths,
  // and errorHandler must be last so Express routes all errors (including 404s) to it.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
