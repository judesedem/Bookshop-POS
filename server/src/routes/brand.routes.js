// Purpose: Define Express routes for /api/v1/brands and attach Zod validation middleware.
// Mounted at /brands inside src/routes/index.js (no DELETE route: use PATCH active=false instead).

import { Router } from 'express';
import { createBrandController } from '../controllers/brand.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  brandIdParamSchema,
  createBrandSchema,
  listBrandsQuerySchema,
  updateBrandSchema,
} from '../schemas/brand.schema.js';
import { createBrandService } from '../services/brand.service.js';

/**
 * Create the Express router for brand endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /brands.
 */
export function createBrandRouter(store) {
  const router = Router();
  const brandService = createBrandService(store);
  const brandController = createBrandController(brandService);

  router.post('/', validate(createBrandSchema, 'body'), brandController.create);
  router.get('/', validate(listBrandsQuerySchema, 'query'), brandController.list);
  router.get('/:id', validate(brandIdParamSchema, 'params'), brandController.getById);
  router.patch(
    '/:id',
    validateRequest({ params: brandIdParamSchema, body: updateBrandSchema }),
    brandController.update,
  );

  return router;
}
