// Purpose: HTTP handlers for /api/v1/products endpoints.

/**
 * Create Express controllers for products.
 * @param {ReturnType<import('../services/product.service.js').createProductService>} service - Service.
 * @returns {object} Express route handlers.
 */
export function createProductController(service) {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json({ data: service.listProducts(req.validated.query) });
      } catch (err) {
        next(err);
      }
    },
    async lowStock(req, res, next) {
      try {
        res.status(200).json({ data: service.listLowStock() });
      } catch (err) {
        next(err);
      }
    },
    async getById(req, res, next) {
      try {
        res.status(200).json({ data: service.getProductById(req.validated.params.product_id) });
      } catch (err) {
        next(err);
      }
    },
    async create(req, res, next) {
      try {
        res.status(201).json({ data: await service.createProduct(req.validated.body) });
      } catch (err) {
        next(err);
      }
    },
    async update(req, res, next) {
      try {
        res.status(200).json({
          data: await service.updateProduct(req.validated.params.product_id, req.validated.body),
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
