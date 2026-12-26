// Purpose: Express router for /api/v1/products endpoints (no DELETE).

import { Router } from 'express';
import { createProductController } from '../controllers/product.controller.js';
import { validate } from '../middleware/validate.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from '../schemas/product.schema.js';
import { createProductService } from '../services/product.service.js';

/**
 * Create the products router bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {import('express').Router} Configured router.
 */
export function createProductRouter(store) {
  const router = Router();
  const service = createProductService(store);
  const controller = createProductController(service);

  router.get('/', validate({ query: listProductsQuerySchema }), controller.list);
  router.get('/low-stock', controller.lowStock);
  router.get('/:product_id', validate({ params: productIdParamSchema }), controller.getById);
  router.post('/', validate({ body: createProductSchema }), controller.create);
  router.patch(
    '/:product_id',
    validate({ params: productIdParamSchema, body: updateProductSchema }),
    controller.update,
  );

  return router;
}
