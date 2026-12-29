// Purpose: Handle HTTP requests and responses for /api/v1/sale-returns endpoints.
// Thin controller reading only req.validated.* and returning standard { data } / { data, meta } envelopes.

/**
 * Create the sale return controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/saleReturn.service.js').createSaleReturnService>} returnService - Service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createSaleReturnController(returnService) {
  /**
   * Handle POST /api/v1/sale-returns.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created sale return.
   */
  async function create(req, res) {
    const { record, replayed } = await returnService.createSaleReturn(
      req.validated.headers['idempotency-key'],
      req.validated.body,
    );

    // Why: 200 tells the client this was a replay of an already-saved request (same
    // Idempotency-Key), while 201 means a new record was created just now.
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  /**
   * Handle GET /api/v1/sale-returns.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated sale returns and meta.
   */
  function list(req, res) {
    const result = returnService.listSaleReturns(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/sale-returns/:return_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested sale return.
   */
  function getById(req, res) {
    const record = returnService.getSaleReturnById(req.validated.params.return_id);
    return res.status(200).json({ data: record });
  }

  return {
    create,
    list,
    getById,
  };
}
