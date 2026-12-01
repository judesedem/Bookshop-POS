// Purpose: Provide per-IP rate limiting middleware for all /api/v1 routes and for POST /auth/login.
// Both limiters forward 429 RATE_LIMITED through AppError so every error uses the same JSON format.

import rateLimit from 'express-rate-limit';
import { AppError } from '../errors/AppError.js';

const API_WINDOW_MS = 60 * 1000;
const DEFAULT_API_MAX = 300;

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LOGIN_MAX = 10;

/**
 * Create the general per-IP rate limiter applied to all /api/v1 routes (default 300/min).
 *
 * @param {{ windowMs?: number, limit?: number }} [options={}] - Optional overrides from env or tests.
 * @returns {import('express').RequestHandler} Rate limiting middleware.
 */
export function createApiRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? API_WINDOW_MS,
    limit: options.limit ?? DEFAULT_API_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Why: Hosting platforms ping GET /api/v1/health constantly to check uptime; exempting
    // only GET /health prevents health probes from burning the per-IP rate limit.
    skip: (req) => req.method === 'GET' && req.path === '/health',
    // Why: Forward a 429 AppError so rate-limit responses use the exact same
    // { error: { code, message } } JSON format as every other API error.
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    },
  });
}

/**
 * Create the stricter per-IP rate limiter for POST /api/v1/auth/login (default 10/15min).
 *
 * @param {{ windowMs?: number, limit?: number }} [options={}] - Optional overrides from env or tests.
 * @returns {import('express').RequestHandler} Rate limiting middleware.
 */
export function createLoginRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? LOGIN_WINDOW_MS,
    limit: options.limit ?? DEFAULT_LOGIN_MAX,
    // Why: Only failed login attempts should count toward the lockout limit so a legitimate
    // shopkeeper logging in normally never gets locked out.
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Why: Forward a 429 AppError so login throttling matches our standard error envelope.
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Please try again later.'));
    },
  });
}
