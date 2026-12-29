// Purpose: Define Express routes for /api/v1/customers and attach Zod validation middleware.
// No DELETE route: records are never deleted, so PATCH { "active": false } hides one instead.

import { Router } from 'express';
import { createCustomerController } from '../controllers/customer.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createCustomerSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
  customerIdParamSchema,
} from '../schemas/customer.schema.js';
import { createCustomerService } from '../services/customer.service.js';

/**
 * Create the /customers router.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {import('express').Router} Express router.
 */
export function createCustomerRouter(store) {
  const router = Router();
  const controller = createCustomerController(createCustomerService(store));

  router.post('/', validate(createCustomerSchema, 'body'), controller.create);
  router.get('/', validate(listCustomersQuerySchema, 'query'), controller.list);
  router.get('/:id', validate(customerIdParamSchema, 'params'), controller.getById);
  router.patch(
    '/:id',
    validateRequest({ params: customerIdParamSchema, body: updateCustomerSchema }),
    controller.update,
  );

  return router;
}
