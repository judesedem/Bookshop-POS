import { Router } from 'express';
import { createLevelController } from '../controllers/level.controller.js';
import { validate } from '../middleware/validate.js';
import {
  createLevelSchema,
  levelIdParamSchema,
  listLevelsQuerySchema,
  updateLevelSchema,
} from '../schemas/level.schema.js';
import { createLevelService } from '../services/level.service.js';

export function createLevelRouter(store) {
  const router = Router();
  const service = createLevelService(store);
  const controller = createLevelController(service);

  router.get('/', validate(listLevelsQuerySchema, 'query'), controller.list);
  router.get('/:level_id', validate(levelIdParamSchema, 'params'), controller.getById);
  router.post('/', validate(createLevelSchema, 'body'), controller.create);
  router.patch(
    '/:level_id',
    validate(levelIdParamSchema, 'params'),
    validate(updateLevelSchema, 'body'),
    controller.update,
  );

  return router;
}
