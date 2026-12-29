// Purpose: Handle HTTP requests and responses for /api/v1/supplier-payments endpoints.
// Thin controller reading only req.validated.* and returning standard { data } / { data, meta } envelopes.

/**
 * Create the supplier payment controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/supplierPayment.service.js').createSupplierPaymentService>} paymentService - Service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createSupplierPaymentController(paymentService) {
  /**
   * Handle POST /api/v1/supplier-payments.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created payment.
   */
  async function create(req, res) {
    const { record, replayed } = await paymentService.createSupplierPayment(
      req.validated.headers['idempotency-key'],
      req.validated.body,
    );

    // Why: 200 tells the client this was a replay of an already-saved request (same
    // Idempotency-Key), while 201 means a new record was created just now.
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  /**
   * Handle GET /api/v1/supplier-payments.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated payments and meta.
   */
  function list(req, res) {
    const result = paymentService.listSupplierPayments(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/supplier-payments/:payment_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested payment.
   */
  function getById(req, res) {
    const payment = paymentService.getSupplierPaymentById(req.validated.params.payment_id);
    return res.status(200).json({ data: payment });
  }

  return {
    create,
    list,
    getById,
  };
}
