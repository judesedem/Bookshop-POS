// Purpose: Handle HTTP requests and responses for /api/v1/suppliers/balances and /:supplier_id/balance.
// Thin controller delegating all balance calculations to supplierBalance.service.js.

/**
 * Create the supplier balance controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/supplierBalance.service.js').createSupplierBalanceService>} balanceService - Service.
 * @returns {{
 *   listBalances: import('express').RequestHandler,
 *   getBalance: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createSupplierBalanceController(balanceService) {
  /**
   * Handle GET /api/v1/suppliers/balances.
   *
   * @param {import('express').Request} _req - Incoming HTTP request (unused).
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with active non-zero supplier balances.
   */
  function listBalances(_req, res) {
    const balances = balanceService.listSupplierBalances();
    return res.status(200).json({ data: balances });
  }

  /**
   * Handle GET /api/v1/suppliers/:supplier_id/balance.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with one supplier's balance breakdown.
   */
  function getBalance(req, res) {
    const balance = balanceService.getSupplierBalance(req.validated.params.supplier_id);
    return res.status(200).json({ data: balance });
  }

  return {
    listBalances,
    getBalance,
  };
}
