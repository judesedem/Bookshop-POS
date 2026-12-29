// Purpose: Define Express routes for /api/v1/suppliers and attach Zod validation middleware.
// No DELETE route: records are never deleted, so PATCH { "active": false } hides one instead.

import { Router } from 'express';
import { createSupplierController } from '../controllers/supplier.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createSupplierSchema,
  listSuppliersQuerySchema,
  updateSupplierSchema,
  supplierIdParamSchema,
} from '../schemas/supplier.schema.js';
import { createSupplierService } from '../services/supplier.service.js';

/**
 * Create the /suppliers router.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {import('express').Router} Express router.
 */
export function createSupplierRouter(store) {
  const router = Router();
  const controller = createSupplierController(createSupplierService(store));

  router.post('/', validate(createSupplierSchema, 'body'), controller.create);
  router.get('/', validate(listSuppliersQuerySchema, 'query'), controller.list);
  router.get('/:id', validate(supplierIdParamSchema, 'params'), controller.getById);
  router.patch(
    '/:id',
    validateRequest({ params: supplierIdParamSchema, body: updateSupplierSchema }),
    controller.update,
  );

  return router;
}
