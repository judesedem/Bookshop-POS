// Purpose: Define the Express router for the /health endpoint.
// Mounted under /api/v1/health by src/routes/index.js.

import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';

/**
 * Create the health check router.
 *
 * @returns {import('express').Router} Express router handling GET /.
 */
export function createHealthRouter() {
  const router = Router();
  router.get('/', getHealth);
  return router;
}
