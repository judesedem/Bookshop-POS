// Purpose: Combine all v1 API feature routers under a single /api/v1 Express router.
// Future stages will mount domain routers (suppliers, products, sales, etc.) here.

import { Router } from 'express';
import { createHealthRouter } from './health.routes.js';

/**
 * Create the root v1 API router mounted at /api/v1.
 *
 * @returns {import('express').Router} Express router with all v1 endpoints registered.
 */
export function createApiRouter() {
  const router = Router();

  router.use('/health', createHealthRouter());

  return router;
}
