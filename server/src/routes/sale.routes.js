// Purpose: Define Express routes for /api/v1/sales and attach Zod 4 validation middleware.
// Sales are append-only (no PUT, PATCH, or DELETE); a mistaken sale is voided, which writes returns.

import { Router } from 'express';
import { createSaleController } from '../controllers/sale.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createSaleSchema,
  listSalesQuerySchema,
  previewSaleSchema,
  saleIdParamSchema,
  saleIdempotencyHeaderSchema,
  voidSaleSchema,
} from '../schemas/sale.schema.js';
import { createSaleService } from '../services/sale.service.js';
import { createSaleVoidService } from '../services/saleVoid.service.js';

/**
 * Create the Express router for sales endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @param {{ shop?: { name: string, address: string | null, phone: string | null } }} [options]
 *   Shop details printed on receipts.
 * @returns {import('express').Router} Configured Express router for /sales.
 */
export function createSaleRouter(
  store,
  { shop = { name: 'Book Shop', address: null, phone: null } } = {},
) {
  const router = Router();
  const saleController = createSaleController({
    saleService: createSaleService(store),
    voidService: createSaleVoidService(store),
    shop,
  });

  router.post(
    '/',
    validateRequest({ headers: saleIdempotencyHeaderSchema, body: createSaleSchema }),
    saleController.create,
  );
  // Why: A preview writes nothing, so it needs no Idempotency-Key and is safe to call on every
  // cart change.
  router.post('/preview', validate(previewSaleSchema, 'body'), saleController.preview);
  router.get('/', validate(listSalesQuerySchema, 'query'), saleController.list);
  router.get('/:sale_id', validate(saleIdParamSchema, 'params'), saleController.getById);
  router.get('/:sale_id/receipt', validate(saleIdParamSchema, 'params'), saleController.receipt);
  router.post(
    '/:sale_id/void',
    validateRequest({
      params: saleIdParamSchema,
      headers: saleIdempotencyHeaderSchema,
      body: voidSaleSchema,
    }),
    saleController.voidSale,
  );

  return router;
}
