// Purpose: HTTP handlers for /api/v1/attributes and nested /values endpoints.

/**
 * Create Express controllers for attributes and values.
 * @param {ReturnType<import('../services/attribute.service.js').createAttributeService>} service - Service.
 * @returns {object} Express route handlers.
 */
export function createAttributeController(service) {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json({ data: service.listAttributes(req.validated.query) });
      } catch (err) {
        next(err);
      }
    },
    async getById(req, res, next) {
      try {
        res.status(200).json({ data: service.getAttributeById(req.validated.params.attribute_id) });
      } catch (err) {
        next(err);
      }
    },
    async create(req, res, next) {
      try {
        res.status(201).json({ data: await service.createAttribute(req.validated.body) });
      } catch (err) {
        next(err);
      }
    },
    async update(req, res, next) {
      try {
        res.status(200).json({
          data: await service.updateAttribute(
            req.validated.params.attribute_id,
            req.validated.body,
          ),
        });
      } catch (err) {
        next(err);
      }
    },
    async listValues(req, res, next) {
      try {
        res.status(200).json({
          data: service.listValues(req.validated.params.attribute_id, req.validated.query),
        });
      } catch (err) {
        next(err);
      }
    },
    async createValue(req, res, next) {
      try {
        res.status(201).json({
          data: await service.createValue(req.validated.params.attribute_id, req.validated.body),
        });
      } catch (err) {
        next(err);
      }
    },
    async updateValue(req, res, next) {
      try {
        res.status(200).json({
          data: await service.updateValue(
            req.validated.params.attribute_id,
            req.validated.params.attribute_value_id,
            req.validated.body,
          ),
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
