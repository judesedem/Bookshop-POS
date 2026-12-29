// Purpose: Define Express routes for /api/v1/sale-returns with Zod 4 validation.
// Sale returns are append-only (no PUT, PATCH, or DELETE).

import { Router } from 'express';
import { createSaleReturnController } from '../controllers/saleReturn.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import {
  createSaleReturnSchema,
  listSaleReturnsQuerySchema,
  saleReturnIdParamSchema,
} from '../schemas/saleReturn.schema.js';
import { createSaleReturnService } from '../services/saleReturn.service.js';

/**
 * Create the Express router for customer sale-return endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /sale-returns.
 */
export function createSaleReturnRouter(store) {
  const router = Router();
  const returnService = createSaleReturnService(store);
  const returnController = createSaleReturnController(returnService);

  // Why: Idempotency-Key is required so a double tap or a retry on a flaky connection can never
  // record the same money or stock movement twice.
  router.post(
    '/',
    validateRequest({ headers: idempotencyHeaderSchema, body: createSaleReturnSchema }),
    returnController.create,
  );
  router.get('/', validate(listSaleReturnsQuerySchema, 'query'), returnController.list);
  router.get('/:return_id', validate(saleReturnIdParamSchema, 'params'), returnController.getById);

  return router;
}
