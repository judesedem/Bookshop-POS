// Purpose: Handle read-only HTTP GET requests for /api/v1/reports endpoints.
// Thin controller reading only req.validated.query and wrapping results in { data } / { data, meta }.

/**
 * Create the report controller bound to a report service instance.
 *
 * @param {ReturnType<import('../services/report.service.js').createReportService>} reportService - Service.
 * @returns {{
 *   salesSummary: import('express').RequestHandler,
 *   topProducts: import('express').RequestHandler,
 *   stockValue: import('express').RequestHandler,
 *   lowStock: import('express').RequestHandler,
 *   debts: import('express').RequestHandler,
 *   dashboard: import('express').RequestHandler,
 * }} Express route handlers for reports.
 */
export function createReportController(reportService) {
  /**
   * Handle GET /api/v1/reports/sales-summary.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with sales summary totals and buckets.
   */
  function salesSummary(req, res) {
    const data = reportService.getSalesSummary(req.validated.query);
    return res.status(200).json({ data });
  }

  /**
   * Handle GET /api/v1/reports/top-products.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with top products list.
   */
  function topProducts(req, res) {
    const data = reportService.getTopProducts(req.validated.query);
    return res.status(200).json({ data });
  }

  /**
   * Handle GET /api/v1/reports/stock-value.
   *
   * @param {import('express').Request} _req - Incoming HTTP request (unused).
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with stock valuation summary.
   */
  function stockValue(_req, res) {
    const data = reportService.getStockValue();
    return res.status(200).json({ data });
  }

  /**
   * Handle GET /api/v1/reports/low-stock.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with paginated low-stock products and meta.
   */
  function lowStock(req, res) {
    const result = reportService.getLowStock(req.validated.query);
    return res.status(200).json(result);
  }

  /**
   * Handle GET /api/v1/reports/debts.
   *
   * @param {import('express').Request} _req - Incoming HTTP request (unused).
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with aggregate supplier and customer debts.
   */
  function debts(_req, res) {
    const data = reportService.getDebts();
    return res.status(200).json({ data });
  }

  /**
   * Handle GET /api/v1/reports/dashboard.
   *
   * @param {import('express').Request} _req - Incoming HTTP request (unused).
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with dashboard summary figures.
   */
  function dashboard(_req, res) {
    const data = reportService.getDashboard();
    return res.status(200).json({ data });
  }

  return {
    salesSummary,
    topProducts,
    stockValue,
    lowStock,
    debts,
    dashboard,
  };
}
