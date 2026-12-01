// Purpose: Define Express routes for /api/v1/deliveries and attach Zod 4 validation middleware.
// Deliveries are append-only (no PUT, PATCH, or DELETE); corrections use returns or adjustments later.

import { Router } from 'express';
import { createDeliveryController } from '../controllers/delivery.controller.js';
import { validate } from '../middleware/validate.js';
import {
  createDeliverySchema,
  deliveryIdParamSchema,
  listDeliveriesQuerySchema,
} from '../schemas/delivery.schema.js';
import { createDeliveryService } from '../services/delivery.service.js';

/**
 * Create the Express router for delivery endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /deliveries.
 */
export function createDeliveryRouter(store) {
  const router = Router();
  const deliveryService = createDeliveryService(store);
  const deliveryController = createDeliveryController(deliveryService);

  router.post('/', validate(createDeliverySchema, 'body'), deliveryController.create);
  router.get('/', validate(listDeliveriesQuerySchema, 'query'), deliveryController.list);
  router.get(
    '/:delivery_id',
    validate(deliveryIdParamSchema, 'params'),
    deliveryController.getById,
  );

  return router;
}
