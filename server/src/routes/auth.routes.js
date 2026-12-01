// Purpose: Define Express routers for /api/v1/auth/login (public, rate-limited) and /api/v1/auth/me (protected).
// Splitting public and protected routers lets src/routes/index.js apply requireAuth in one central place.

import { Router } from 'express';
import { createLoginRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { loginSchema } from '../schemas/auth.schema.js';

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
