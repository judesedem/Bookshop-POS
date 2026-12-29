// Purpose: Define Express routes for /api/v1/supplier-payments with Zod 4 validation.
// Payments are append-only (no PUT, PATCH, or DELETE); corrections use new records.

import { Router } from 'express';
import { createSupplierPaymentController } from '../controllers/supplierPayment.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import {
  createSupplierPaymentSchema,
  listSupplierPaymentsQuerySchema,
  supplierPaymentIdParamSchema,
} from '../schemas/supplierPayment.schema.js';
import { createSupplierPaymentService } from '../services/supplierPayment.service.js';

/**
 * Create the Express router for supplier payment endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /supplier-payments.
 */
export function createSupplierPaymentRouter(store) {
  const router = Router();
  const paymentService = createSupplierPaymentService(store);
  const paymentController = createSupplierPaymentController(paymentService);

  // Why: Idempotency-Key is required so a double tap or a retry on a flaky connection can never
  // record the same money or stock movement twice.
  router.post(
    '/',
    validateRequest({ headers: idempotencyHeaderSchema, body: createSupplierPaymentSchema }),
    paymentController.create,
  );
  router.get('/', validate(listSupplierPaymentsQuerySchema, 'query'), paymentController.list);
  router.get(
    '/:payment_id',
    validate(supplierPaymentIdParamSchema, 'params'),
    paymentController.getById,
  );

  return router;
}
