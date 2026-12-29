// Purpose: Handle HTTP requests and responses for /api/v1/stock-adjustments endpoints.
// Thin controller reading only req.validated.* and returning standard { data } / { data, meta } envelopes.

/**
 * Create the stock adjustment controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/stockAdjustment.service.js').createStockAdjustmentService>} adjustmentService - Service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createStockAdjustmentController(adjustmentService) {
  /**
   * Handle POST /api/v1/stock-adjustments.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created adjustment.
   */
  async function create(req, res) {
    const { record, replayed } = await adjustmentService.createStockAdjustment(
      req.validated.headers['idempotency-key'],
      req.validated.body,
    );

    // Why: 200 tells the client this was a replay of an already-saved request (same
    // Idempotency-Key), while 201 means a new record was created just now.
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  /**
   * Handle GET /api/v1/stock-adjustments.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated adjustments and meta.
   */
  function list(req, res) {
    const result = adjustmentService.listStockAdjustments(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/stock-adjustments/:adjustment_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested adjustment.
   */
  function getById(req, res) {
    const record = adjustmentService.getStockAdjustmentById(req.validated.params.adjustment_id);
    return res.status(200).json({ data: record });
  }

  return {
    create,
    list,
    getById,
  };
}
