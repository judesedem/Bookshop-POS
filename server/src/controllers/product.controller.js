// Purpose: Handle HTTP requests and responses for /api/v1/products endpoints.
// Controllers stay thin: read req.validated.*, call the service, and wrap results in { data }.

/**
 * Create the product controller.
 *
 * @param {ReturnType<typeof import('../services/product.service.js').createProductService>} service
 * @returns {Record<string, Function>} Route handlers.
 */
export function createProductController(service) {
  function list(req, res) {
    return res.status(200).json(service.listProducts(req.validated.query));
  }

  function getById(req, res) {
    return res.status(200).json({ data: service.getProductById(req.validated.params.id) });
  }

  function getByBarcode(req, res) {
    return res
      .status(200)
      .json({ data: service.getProductByBarcode(req.validated.params.barcode) });
  }

  async function create(req, res) {
    const record = await service.createProduct(req.validated.body);
    return res.status(201).json({ data: record });
  }

  async function update(req, res) {
    const record = await service.updateProduct(req.validated.params.id, req.validated.body);
    return res.status(200).json({ data: record });
  }

  return { list, getById, getByBarcode, create, update };
}
