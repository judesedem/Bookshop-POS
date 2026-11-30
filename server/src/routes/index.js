// Purpose: Combine all v1 API feature routers under a single /api/v1 Express router.
// Accepts a store instance so tests can inject an isolated temporary store cleanly.

import { Router } from 'express';
import { store as defaultStore } from '../store/index.js';
import { createBrandRouter } from './brand.routes.js';
import { createHealthRouter } from './health.routes.js';

/**
 * Create the root v1 API router mounted at /api/v1.
 *
 * @param {{ store?: import('../store/index.js').store }} [options={}] - Optional dependencies.
 * @returns {import('express').Router} Express router with all v1 endpoints registered.
 */
export function createApiRouter({ store = defaultStore } = {}) {
  const router = Router();

  router.use('/health', createHealthRouter());
  router.use('/brands', createBrandRouter(store));

  return router;
}
