// Purpose: Build and configure the Express 5 application with middleware, routes, and error handling.
// Configures trust proxy, CORS allowlist, redacted Pino logging, and general + login rate limits.

import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { loadConfig } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { createApiRateLimiter } from './middleware/rateLimit.js';
import { createApiRouter } from './routes/index.js';
import { store as defaultStore } from './store/index.js';
import { logger as defaultLogger } from './utils/logger.js';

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
 *   apiRateLimit?: { windowMs?: number, limit?: number },
 *   loginRateLimit?: { windowMs?: number, limit?: number },
 *   logger?: import('pino').Logger,
 * }} [options={}] - Optional dependencies used by server.js and tests.
 * @returns {import('express').Express} Configured Express application.
 */
export function createApp({
  store = defaultStore,
  config: configOverrides = {},
  apiRateLimit,
  loginRateLimit,
  logger = defaultLogger,
} = {}) {
  const app = express();
  const config = loadConfig(configOverrides);

  // Why: When deployed behind a reverse proxy (like Render, Railway, or Nginx), Express sees
  // the proxy's IP for every request unless trust proxy is enabled. Without this, express-rate-limit
  // would count all users under one shared IP bucket and accidentally block everyone together.
  app.set('trust proxy', config.trustProxy);

  // Why: helmet runs first so every response (including errors) gets safe HTTP security headers.
  app.use(helmet());

  // Why: Only allow browser front ends listed in CORS_ORIGIN (default http://localhost:5173).
  app.use(cors(createCorsOptions(config.corsOrigins)));

  // Why: pino-http logs each request/response with compact serializers (no headers, query/params
  // dumps, or ports) while keeping responseTime, req.id, and Authorization redaction as a safety net.
  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url,
            ip: req.remoteAddress ?? req.socket?.remoteAddress ?? req.ip,
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
      // Why: Hosting platforms ping GET /api/v1/health constantly; logging healthy checks at debug
      // keeps info logs clean while failed health checks (status >= 400) still log normally.
      customLogLevel(req, res, err) {
        if (err || res.statusCode >= 500) {
          return 'error';
        }
        if (res.statusCode >= 400) {
          return 'warn';
        }
        if (req.method === 'GET' && req.url === '/api/v1/health') {
          return 'debug';
        }
        return 'info';
      },
    }),
  );

  // Why: Cap JSON request bodies at 100kb so accidentally huge payloads do not exhaust memory.
  app.use(express.json({ limit: '100kb' }));

  const generalApiLimiter = createApiRateLimiter({
    limit: config.rateLimitMax,
    ...apiRateLimit,
  });

  // Why: Applying the general rate limiter to /api/v1 protects every endpoint from floods,
  // while POST /api/v1/auth/login also applies its stricter login rate limiter.
  // Why: API responses hold tokens, customer debts and sales. no-store stops browsers, phones
  // and any proxy in between from keeping a copy (OWASP REST Security). Set first, so 401, 404
  // and 429 replies carry it too.
  app.use('/api/v1', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/v1', generalApiLimiter, createApiRouter({ store, config, loginRateLimit }));

  // Why: notFound must be mounted after all real routes so it only catches unmatched paths,
  // and errorHandler must be last so Express routes all errors (including 404s) to it.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
