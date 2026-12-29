// Purpose: Define Express routes for /api/v1/supplier-returns with Zod 4 validation.
// Returns are append-only (no PUT, PATCH, or DELETE); corrections use new records.

import { Router } from 'express';
import { createSupplierReturnController } from '../controllers/supplierReturn.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import {
  createSupplierReturnSchema,
  listSupplierReturnsQuerySchema,
  supplierReturnIdParamSchema,
} from '../schemas/supplierReturn.schema.js';
import { createSupplierReturnService } from '../services/supplierReturn.service.js';

/**
 * Create the Express router for supplier return endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /supplier-returns.
 */
export function createSupplierReturnRouter(store) {
  const router = Router();
  const returnService = createSupplierReturnService(store);
  const returnController = createSupplierReturnController(returnService);

  // Why: Idempotency-Key is required so a double tap or a retry on a flaky connection can never
  // record the same money or stock movement twice.
  router.post(
    '/',
    validateRequest({ headers: idempotencyHeaderSchema, body: createSupplierReturnSchema }),
    returnController.create,
  );
  router.get('/', validate(listSupplierReturnsQuerySchema, 'query'), returnController.list);
  router.get(
    '/:return_id',
    validate(supplierReturnIdParamSchema, 'params'),
    returnController.getById,
  );

  return router;
}
