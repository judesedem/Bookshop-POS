// Purpose: HTTP handlers for /api/v1/levels endpoints.
// Reads only req.validated.* and delegates all logic to level.service.js.

/**
 * Create Express controllers for levels.
 * @param {ReturnType<import('../services/level.service.js').createLevelService>} service - Level service.
 * @returns {object} Express route handlers.
 */
export function createLevelController(service) {
  /** @type {import('express').RequestHandler} */
  async function list(req, res, next) {
    try {
      const data = await service.listLevels(req.validated.query);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  }

  /** @type {import('express').RequestHandler} */
  async function getById(req, res, next) {
    try {
      const data = await service.getLevel(req.validated.params.level_id);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  }

  /** @type {import('express').RequestHandler} */
  async function create(req, res, next) {
    try {
      const data = await service.createLevel(req.validated.body);
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  }

  /** @type {import('express').RequestHandler} */
  async function update(req, res, next) {
    try {
      const data = await service.updateLevel(req.validated.params.level_id, req.validated.body);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  }

  return { list, getById, create, update };
}
