// Purpose: Define Express routes for /api/v1/attributes and /api/v1/attributes/:id/values.
// No DELETE routes: records are never deleted, so PATCH { "active": false } hides one instead.

import { Router } from 'express';
import { createAttributeController } from '../controllers/attribute.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  attributeIdParamSchema,
  attributeValueParamSchema,
  createAttributeSchema,
  createAttributeValueSchema,
  listAttributesQuerySchema,
  updateAttributeSchema,
  updateAttributeValueSchema,
} from '../schemas/attribute.schema.js';
import { createAttributeService } from '../services/attribute.service.js';

/**
 * Create the /attributes router.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {import('express').Router} Express router.
 */
export function createAttributeRouter(store) {
  const router = Router();
  const controller = createAttributeController(createAttributeService(store));

  router.post('/', validate(createAttributeSchema, 'body'), controller.create);
  router.get('/', validate(listAttributesQuerySchema, 'query'), controller.list);
  router.get('/:id', validate(attributeIdParamSchema, 'params'), controller.getById);
  router.patch(
    '/:id',
    validateRequest({ params: attributeIdParamSchema, body: updateAttributeSchema }),
    controller.update,
  );
  router.post(
    '/:id/values',
    validateRequest({ params: attributeIdParamSchema, body: createAttributeValueSchema }),
    controller.createValue,
  );
  router.patch(
    '/:id/values/:value_id',
    validateRequest({ params: attributeValueParamSchema, body: updateAttributeValueSchema }),
    controller.updateValue,
  );

  return router;
}
