// Purpose: Define Express routes for /api/v1/sales and attach Zod 4 validation middleware.
// Sales are append-only (no PUT, PATCH, or DELETE); customer returns are handled in a later stage.

import { Router } from 'express';
import { createSaleController } from '../controllers/sale.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createSaleSchema,
  listSalesQuerySchema,
  saleIdParamSchema,
  saleIdempotencyHeaderSchema,
} from '../schemas/sale.schema.js';
import { createSaleService } from '../services/sale.service.js';

/**
 * Create the Express router for sales endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /sales.
 */
export function createSaleRouter(store) {
  const router = Router();
  const saleService = createSaleService(store);
  const saleController = createSaleController(saleService);

  router.post(
    '/',
    validateRequest({ headers: saleIdempotencyHeaderSchema, body: createSaleSchema }),
    saleController.create,
  );
  router.get('/', validate(listSalesQuerySchema, 'query'), saleController.list);
  router.get('/:sale_id', validate(saleIdParamSchema, 'params'), saleController.getById);

  return router;
}
