// Purpose: Define Express routes for /api/v1/products, including the exact barcode lookup for scanners.
// No DELETE route: records are never deleted, so PATCH { "active": false } hides one instead.

import { Router } from 'express';
import { createProductController } from '../controllers/product.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  productBarcodeParamSchema,
  productIdParamSchema,
  updateProductSchema,
} from '../schemas/product.schema.js';
import { createProductService } from '../services/product.service.js';

/**
 * Create the /products router.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {import('express').Router} Express router.
 */
export function createProductRouter(store) {
  const router = Router();
  const controller = createProductController(createProductService(store));

  router.post('/', validate(createProductSchema, 'body'), controller.create);
  router.get('/', validate(listProductsQuerySchema, 'query'), controller.list);
  // Why: Registered before /:id so "by-barcode" is never read as a product ID.
  router.get(
    '/by-barcode/:barcode',
    validate(productBarcodeParamSchema, 'params'),
    controller.getByBarcode,
  );
  router.get('/:id', validate(productIdParamSchema, 'params'), controller.getById);
  router.patch(
    '/:id',
    validateRequest({ params: productIdParamSchema, body: updateProductSchema }),
    controller.update,
  );

  return router;
}
