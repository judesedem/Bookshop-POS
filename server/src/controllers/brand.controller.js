// Purpose: Handle HTTP requests and responses for /api/v1/brands endpoints.
// Controllers stay thin: read req.validated.*, call the service, and wrap results in { data }.

/**
 * Create the brand controller bound to a brand service instance.
 *
 * @param {ReturnType<import('../services/brand.service.js').createBrandService>} brandService - Brand service.
 * @returns {{
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 *   create: import('express').RequestHandler,
 *   update: import('express').RequestHandler,
 * }} Express route handlers for brands.
 */
export function createBrandController(brandService) {
  /**
   * Handle GET /api/v1/brands with optional ?active=true|false filter.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with matching brands.
   */
  function list(req, res) {
    const brands = brandService.listBrands(req.validated.query);
    return res.status(200).json({ data: brands });
  }

  /**
   * Handle GET /api/v1/brands/:id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested brand.
   */
  function getById(req, res) {
    const brand = brandService.getBrandById(req.validated.params.id);
    return res.status(200).json({ data: brand });
  }

  /**
   * Handle POST /api/v1/brands.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created brand.
   */
  // Why: Express 5 automatically catches rejected promises from async handlers and sends
  // them to errorHandler, so we do not need try/catch boilerplate around every controller.
  async function create(req, res) {
    const brand = await brandService.createBrand(req.validated.body);
    return res.status(201).json({ data: brand });
  }

  /**
   * Handle PATCH /api/v1/brands/:id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 200 response with the updated brand.
   */
  async function update(req, res) {
    const brand = await brandService.updateBrand(req.validated.params.id, req.validated.body);
    return res.status(200).json({ data: brand });
  }

  return {
    list,
    getById,
    create,
    update,
  };
}
