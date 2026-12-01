// Purpose: Handle HTTP requests and responses for /api/v1/sales endpoints.
// Thin controller reading only req.validated.* (including validated Idempotency-Key header).

/**
 * Create the sale controller bound to a sale service instance.
 *
 * @param {ReturnType<import('../services/sale.service.js').createSaleService>} saleService - Sale service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers for sales.
 */
export function createSaleController(saleService) {
  /**
   * Handle POST /api/v1/sales (201 on new sale, 200 on idempotent replay).
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 or 200 JSON response with sale data.
   */
  async function create(req, res) {
    const idempotencyKey = req.validated.headers['idempotency-key'];
    const { sale, replayed } = await saleService.createSale(idempotencyKey, req.validated.body);
    return res.status(replayed ? 200 : 201).json({ data: sale });
  }

  /**
   * Handle GET /api/v1/sales.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated sales and meta.
   */
  function list(req, res) {
    const result = saleService.listSales(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/sales/:sale_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested sale.
   */
  function getById(req, res) {
    const sale = saleService.getSaleById(req.validated.params.sale_id);
    return res.status(200).json({ data: sale });
  }

  return {
    create,
    list,
    getById,
  };
}
