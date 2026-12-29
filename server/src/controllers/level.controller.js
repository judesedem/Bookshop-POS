// Purpose: Handle HTTP requests and responses for /api/v1/levels endpoints.
// Controllers stay thin: read req.validated.*, call the service, and wrap results in { data }.

/**
 * Create the level controller.
 *
 * @param {ReturnType<typeof import('../services/level.service.js').createLevelService>} service - Level service.
 * @returns {{ list: Function, getById: Function, create: Function, update: Function }} Route handlers.
 */
export function createLevelController(service) {
  function list(req, res) {
    return res.status(200).json({ data: service.listLevels(req.validated.query) });
  }

  function getById(req, res) {
    return res.status(200).json({ data: service.getLevelById(req.validated.params.id) });
  }

  // Why: Express 5 sends rejected promises from async handlers to errorHandler automatically.
  async function create(req, res) {
    const record = await service.createLevel(req.validated.body);
    return res.status(201).json({ data: record });
  }

  async function update(req, res) {
    const record = await service.updateLevel(req.validated.params.id, req.validated.body);
    return res.status(200).json({ data: record });
  }

  return { list, getById, create, update };
}
