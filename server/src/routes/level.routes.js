// Purpose: Define Express routes for /api/v1/levels and attach Zod validation middleware.
// No DELETE route: records are never deleted, so PATCH { "active": false } hides one instead.

import { Router } from 'express';
import { createLevelController } from '../controllers/level.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  createLevelSchema,
  listLevelsQuerySchema,
  updateLevelSchema,
  levelIdParamSchema,
} from '../schemas/level.schema.js';
import { createLevelService } from '../services/level.service.js';

/**
 * Create the /levels router.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {import('express').Router} Express router.
 */
export function createLevelRouter(store) {
  const router = Router();
  const controller = createLevelController(createLevelService(store));

  router.post('/', validate(createLevelSchema, 'body'), controller.create);
  router.get('/', validate(listLevelsQuerySchema, 'query'), controller.list);
  router.get('/:id', validate(levelIdParamSchema, 'params'), controller.getById);
  router.patch(
    '/:id',
    validateRequest({ params: levelIdParamSchema, body: updateLevelSchema }),
    controller.update,
  );

  return router;
}
