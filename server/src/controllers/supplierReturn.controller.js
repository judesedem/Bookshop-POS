// Purpose: Handle HTTP requests and responses for /api/v1/supplier-returns endpoints.
// Thin controller reading only req.validated.* and returning standard { data } / { data, meta } envelopes.

/**
 * Create the supplier return controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/supplierReturn.service.js').createSupplierReturnService>} returnService - Service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createSupplierReturnController(returnService) {
  /**
   * Handle POST /api/v1/supplier-returns.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created return.
   */
  async function create(req, res) {
    const { record, replayed } = await returnService.createSupplierReturn(
      req.validated.headers['idempotency-key'],
      req.validated.body,
    );

    // Why: 200 tells the client this was a replay of an already-saved request (same
    // Idempotency-Key), while 201 means a new record was created just now.
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  /**
   * Handle GET /api/v1/supplier-returns.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated returns and meta.
   */
  function list(req, res) {
    const result = returnService.listSupplierReturns(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/supplier-returns/:return_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested return.
   */
  function getById(req, res) {
    const record = returnService.getSupplierReturnById(req.validated.params.return_id);
    return res.status(200).json({ data: record });
  }

  return {
    create,
    list,
    getById,
  };
}
