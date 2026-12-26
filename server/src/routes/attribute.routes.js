// Purpose: Express router for /api/v1/attributes and its values sub-routes (no DELETE).

import { Router } from 'express';
import { createAttributeController } from '../controllers/attribute.controller.js';
import { validate } from '../middleware/validate.js';
import {
  attributeIdParamSchema,
  attributeValueParamsSchema,
  createAttributeSchema,
  createAttributeValueSchema,
  listAttributesQuerySchema,
  updateAttributeSchema,
  updateAttributeValueSchema,
} from '../schemas/attribute.schema.js';
import { createAttributeService } from '../services/attribute.service.js';

/**
 * Create the attributes router bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {import('express').Router} Configured router.
 */
export function createAttributeRouter(store) {
  const router = Router();
  const service = createAttributeService(store);
  const controller = createAttributeController(service);

  router.get('/', validate({ query: listAttributesQuerySchema }), controller.list);
  router.get('/:attribute_id', validate({ params: attributeIdParamSchema }), controller.getById);
  router.post('/', validate({ body: createAttributeSchema }), controller.create);
  router.patch(
    '/:attribute_id',
    validate({ params: attributeIdParamSchema, body: updateAttributeSchema }),
    controller.update,
  );

  router.get(
    '/:attribute_id/values',
    validate({ params: attributeIdParamSchema, query: listAttributesQuerySchema }),
    controller.listValues,
  );
  router.post(
    '/:attribute_id/values',
    validate({ params: attributeIdParamSchema, body: createAttributeValueSchema }),
    controller.createValue,
  );
  router.patch(
    '/:attribute_id/values/:attribute_value_id',
    validate({ params: attributeValueParamsSchema, body: updateAttributeValueSchema }),
    controller.updateValue,
  );

  return router;
}
