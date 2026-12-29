// Purpose: Define Express routes for /api/v1/stock-adjustments with Zod 4 validation.
// Stock adjustments are append-only (no PUT, PATCH, or DELETE); mistakes are fixed with a new adjustment.

import { Router } from 'express';
import { createStockAdjustmentController } from '../controllers/stockAdjustment.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import {
  createStockAdjustmentSchema,
  listStockAdjustmentsQuerySchema,
  stockAdjustmentIdParamSchema,
} from '../schemas/stockAdjustment.schema.js';
import { createStockAdjustmentService } from '../services/stockAdjustment.service.js';

/**
 * Create the Express router for stock adjustment endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /stock-adjustments.
 */
export function createStockAdjustmentRouter(store) {
  const router = Router();
  const adjustmentService = createStockAdjustmentService(store);
  const adjustmentController = createStockAdjustmentController(adjustmentService);

  // Why: Idempotency-Key is required so a double tap or a retry on a flaky connection can never
  // record the same money or stock movement twice.
  router.post(
    '/',
    validateRequest({ headers: idempotencyHeaderSchema, body: createStockAdjustmentSchema }),
    adjustmentController.create,
  );
  router.get('/', validate(listStockAdjustmentsQuerySchema, 'query'), adjustmentController.list);
  router.get(
    '/:adjustment_id',
    validate(stockAdjustmentIdParamSchema, 'params'),
    adjustmentController.getById,
  );

  return router;
}
