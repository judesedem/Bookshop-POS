// Purpose: Handle HTTP requests and responses for /api/v1/sales endpoints.
// Thin controller reading only req.validated.* (including the validated Idempotency-Key header).

/**
 * Create the sale controller.
 *
 * @param {{
 *   saleService: ReturnType<typeof import('../services/sale.service.js').createSaleService>,
 *   voidService: ReturnType<typeof import('../services/saleVoid.service.js').createSaleVoidService>,
 *   shop: { name: string, address: string | null, phone: string | null },
 * }} deps - Services and shop details.
 * @returns {Record<string, Function>} Route handlers.
 */
export function createSaleController({ saleService, voidService, shop }) {
  async function create(req, res) {
    const idempotencyKey = req.validated.headers['idempotency-key'];
    const { sale, replayed, warnings } = await saleService.createSale(
      idempotencyKey,
      req.validated.body,
    );

    // Why: On an idempotent replay (200), return the original sale without recomputing warnings.
    if (replayed) {
      return res.status(200).json({ data: sale });
    }

    if (warnings && warnings.length > 0) {
      return res.status(201).json({ data: sale, warnings });
    }

    return res.status(201).json({ data: sale });
  }

  // Why: 200 even when the cart has problems: the preview's job is to list them, not to fail.
  function preview(req, res) {
    return res.status(200).json({ data: saleService.previewSale(req.validated.body) });
  }

  function list(req, res) {
    return res.status(200).json(saleService.listSales(req.validated.query));
  }

  function getById(req, res) {
    return res.status(200).json({ data: saleService.getSaleById(req.validated.params.sale_id) });
  }

  function receipt(req, res) {
    return res
      .status(200)
      .json({ data: saleService.getReceipt(req.validated.params.sale_id, shop) });
  }

  async function voidSale(req, res) {
    const { record, replayed } = await voidService.voidSale(
      req.validated.headers['idempotency-key'],
      req.validated.params.sale_id,
      req.validated.body,
    );
    return res.status(replayed ? 200 : 201).json({ data: record });
  }

  return { create, preview, list, getById, receipt, voidSale };
}
