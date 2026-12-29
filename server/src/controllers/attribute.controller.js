// Purpose: Handle HTTP requests and responses for /api/v1/attributes and their values.
// Controllers stay thin: read req.validated.*, call the service, and wrap results in { data }.

/**
 * Create the attribute controller.
 *
 * @param {ReturnType<typeof import('../services/attribute.service.js').createAttributeService>} service
 * @returns {Record<string, Function>} Route handlers.
 */
export function createAttributeController(service) {
  function list(req, res) {
    return res.status(200).json({ data: service.listAttributes(req.validated.query) });
  }

  function getById(req, res) {
    return res.status(200).json({ data: service.getAttributeById(req.validated.params.id) });
  }

  async function create(req, res) {
    const record = await service.createAttribute(req.validated.body);
    return res.status(201).json({ data: record });
  }

  async function update(req, res) {
    const record = await service.updateAttribute(req.validated.params.id, req.validated.body);
    return res.status(200).json({ data: record });
  }

  async function createValue(req, res) {
    const record = await service.createAttributeValue(req.validated.params.id, req.validated.body);
    return res.status(201).json({ data: record });
  }

  async function updateValue(req, res) {
    const { id, value_id: valueId } = req.validated.params;
    const record = await service.updateAttributeValue(id, valueId, req.validated.body);
    return res.status(200).json({ data: record });
  }

  return { list, getById, create, update, createValue, updateValue };
}
