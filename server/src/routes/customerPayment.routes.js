// Purpose: Define Express routes for /api/v1/customer-payments with Zod 4 validation.
// Payments are append-only (no PUT, PATCH, or DELETE); corrections use new records.

import { Router } from 'express';
import { createCustomerPaymentController } from '../controllers/customerPayment.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import {
  createCustomerPaymentSchema,
  customerPaymentIdParamSchema,
  listCustomerPaymentsQuerySchema,
} from '../schemas/customerPayment.schema.js';
import { createCustomerPaymentService } from '../services/customerPayment.service.js';

/**
 * Create the Express router for customer payment endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /customer-payments.
 */
export function createCustomerPaymentRouter(store) {
  const router = Router();
  const paymentService = createCustomerPaymentService(store);
  const paymentController = createCustomerPaymentController(paymentService);

  // Why: Idempotency-Key is required so a double tap or a retry on a flaky connection can never
  // record the same money or stock movement twice.
  router.post(
    '/',
    validateRequest({ headers: idempotencyHeaderSchema, body: createCustomerPaymentSchema }),
    paymentController.create,
  );
  router.get('/', validate(listCustomerPaymentsQuerySchema, 'query'), paymentController.list);
  router.get(
    '/:payment_id',
    validate(customerPaymentIdParamSchema, 'params'),
    paymentController.getById,
  );

  return router;
}
