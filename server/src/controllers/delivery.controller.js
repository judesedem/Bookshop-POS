// Purpose: Handle HTTP requests and responses for /api/v1/deliveries endpoints.
// Controllers stay thin: read req.validated.*, call deliveryService, and return { data } responses.

/**
 * Create the delivery controller bound to a delivery service instance.
 *
 * @param {ReturnType<import('../services/delivery.service.js').createDeliveryService>} deliveryService - Service.
 * @returns {{
 *   create: import('express').RequestHandler,
 *   list: import('express').RequestHandler,
 *   getById: import('express').RequestHandler,
 * }} Express route handlers for deliveries.
 */
export function createDeliveryController(deliveryService) {
  /**
   * Handle POST /api/v1/deliveries.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 201 response with the created delivery.
   */
  async function create(req, res) {
    const { record, replayed } = await deliveryService.createDelivery(
      req.validated.headers['idempotency-key'],
      req.validated.body,
    );

    // Why: 200 tells the client this was a replay of an already-saved request (same
    // Idempotency-Key), while 201 means a new record was created just now.
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  /**
   * Handle GET /api/v1/deliveries.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated deliveries and meta.
   */
  function list(req, res) {
    const result = deliveryService.listDeliveries(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/deliveries/:delivery_id.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the requested delivery.
   */
  function getById(req, res) {
    const delivery = deliveryService.getDeliveryById(req.validated.params.delivery_id);
    return res.status(200).json({ data: delivery });
  }

  return {
    create,
    list,
    getById,
  };
}
