// Purpose: Define Express routers for /api/v1/auth/login (public, rate-limited) and /api/v1/auth/me (protected).
// Splitting public and protected routers lets src/routes/index.js apply requireAuth in one central place.

import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AppError } from '../errors/AppError.js';
import { validate } from '../middleware/validate.js';
import { loginSchema } from '../schemas/auth.schema.js';

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 10;

/**
 * Create the per-IP rate limiter for POST /api/v1/auth/login.
 *
 * @param {{ windowMs?: number, limit?: number }} [options={}] - Optional overrides for tests.
 * @returns {import('express').RequestHandler} Rate limiting middleware.
 */
export function createLoginRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? DEFAULT_WINDOW_MS,
    limit: options.limit ?? DEFAULT_MAX_ATTEMPTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Why: Forward a 429 AppError so rate-limit responses use the exact same
    // { error: { code, message } } JSON format as every other API error.
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Please try again later.'));
    },
  });
}

/**
 * Create the public auth router containing POST /login.
 *
 * @param {{
 *   authController: ReturnType<import('../controllers/auth.controller.js').createAuthController>,
 *   loginRateLimit?: { windowMs?: number, limit?: number },
 * }} options - Controller and optional rate-limit config.
 * @returns {import('express').Router} Express router for public auth routes.
 */
export function createPublicAuthRouter({ authController, loginRateLimit }) {
  const router = Router();
  const loginLimiter = createLoginRateLimiter(loginRateLimit);

  router.post('/login', loginLimiter, validate(loginSchema, 'body'), authController.login);

  return router;
}

/**
 * Create the protected auth router containing GET /me.
 *
 * @param {{
 *   authController: ReturnType<import('../controllers/auth.controller.js').createAuthController>,
 * }} options - Auth controller.
 * @returns {import('express').Router} Express router for protected auth routes.
 */
export function createProtectedAuthRouter({ authController }) {
  const router = Router();

  router.get('/me', authController.me);

  return router;
}
