// Purpose: Handle HTTP requests and responses for /api/v1/customers/balances and /:customer_id/balance.
// Thin controller delegating all balance calculations to customerBalance.service.js.

/**
 * Create the customer balance controller bound to a service instance.
 *
 * @param {ReturnType<import('../services/customerBalance.service.js').createCustomerBalanceService>} balanceService - Service.
 * @returns {{
 *   listBalances: import('express').RequestHandler,
 *   getBalance: import('express').RequestHandler,
 * }} Express route handlers.
 */
export function createCustomerBalanceController(balanceService) {
  /**
   * Handle GET /api/v1/customers/balances.
   *
   * @param {import('express').Request} _req - Incoming HTTP request (unused).
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with non-zero customer balances.
   */
  function listBalances(_req, res) {
    const balances = balanceService.listCustomerBalances();
    return res.status(200).json({ data: balances });
  }

  /**
   * Handle GET /api/v1/customers/:customer_id/balance.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with one customer's balance breakdown.
   */
  function getBalance(req, res) {
    const balance = balanceService.getCustomerBalance(req.validated.params.customer_id);
    return res.status(200).json({ data: balance });
  }

  return {
    listBalances,
    getBalance,
  };
}
