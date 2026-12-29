// Purpose: Handle HTTP requests and responses for /api/v1/suppliers endpoints.
// Controllers stay thin: read req.validated.*, call the service, and wrap results in { data }.

/**
 * Create the supplier controller.
 *
 * @param {ReturnType<typeof import('../services/supplier.service.js').createSupplierService>} service - Supplier service.
 * @returns {{ list: Function, getById: Function, create: Function, update: Function }} Route handlers.
 */
export function createSupplierController(service) {
  function list(req, res) {
    return res.status(200).json(service.listSuppliers(req.validated.query));
  }

  function getById(req, res) {
    return res.status(200).json({ data: service.getSupplierById(req.validated.params.id) });
  }

  // Why: Express 5 sends rejected promises from async handlers to errorHandler automatically.
  async function create(req, res) {
    const record = await service.createSupplier(req.validated.body);
    return res.status(201).json({ data: record });
  }

  async function update(req, res) {
    const record = await service.updateSupplier(req.validated.params.id, req.validated.body);
    return res.status(200).json({ data: record });
  }

  return { list, getById, create, update };
}
