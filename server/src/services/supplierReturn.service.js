// Purpose: Implement business rules for returning goods to suppliers and listing supplier returns.
// Runs stock checks, stock reduction, and record insertion inside ONE store.transaction() without changing latest_cost.

import { AppError } from '../errors/AppError.js';
import { createSupplierReturnRepository } from '../repositories/supplierReturn.repository.js';
import { generateId } from '../utils/id.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convert an ISO date or UTC datetime string to a comparable UTC timestamp in milliseconds.
 *
 * @param {string} isoString - ISO date (YYYY-MM-DD) or full ISO datetime string.
 * @param {'start' | 'end'} [boundary='start'] - For date-only strings, use start or end of UTC day.
 * @returns {number} Milliseconds since Unix epoch.
 */
function toUtcTimestamp(isoString, boundary = 'start') {
  if (DATE_ONLY_PATTERN.test(isoString)) {
    const suffix = boundary === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return Date.parse(`${isoString}${suffix}`);
  }
  return Date.parse(isoString);
}

/**
 * Normalize an optional returned_at input into a UTC ISO string (defaulting to now).
 *
 * @param {string | undefined} rawDate - Optional ISO date or datetime from the request.
 * @returns {string} UTC ISO datetime string.
 */
function normalizeReturnedAt(rawDate) {
  if (!rawDate) {
    return new Date().toISOString();
  }
  return new Date(toUtcTimestamp(rawDate, 'start')).toISOString();
}

/**
 * Attach derived supplier_id and server-computed total (pesewas) to a stored supplier_return record.
 *
 * @param {{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }} record - Stored return.
 * @param {string | null} supplierId - Supplier UUID derived from the product.
 * @returns {{
 *   return_id: string,
 *   product_id: string,
 *   supplier_id: string | null,
 *   quantity: number,
 *   unit_cost: number,
 *   total: number,
 *   reason: string | null,
 *   returned_at: string,
 * }} API response view of a supplier return.
 */
function formatReturnResponse(record, supplierId) {
  return {
    ...record,
    supplier_id: supplierId,
    total: record.quantity * record.unit_cost,
  };
}

/**
 * Create the supplier return service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSupplierReturn: (input: {
 *     product_id: string,
 *     quantity: number,
 *     unit_cost: number,
 *     reason?: string,
 *     returned_at?: string,
 *   }) => Promise<Record<string, unknown>>,
 *   listSupplierReturns: (filters?: {
 *     supplier_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getSupplierReturnById: (returnId: string) => Record<string, unknown>,
 * }} Supplier return service methods.
 */
export function createSupplierReturnService(store) {
  const returnRepository = createSupplierReturnRepository(store);

  /**
   * Record a supplier return atomically, decreasing product stock without changing latest_cost.
   *
   * @param {{
   *   product_id: string,
   *   quantity: number,
   *   unit_cost: number,
   *   reason?: string,
   *   returned_at?: string,
   * }} input - Validated supplier return payload.
   * @returns {Promise<Record<string, unknown>>} Saved return with derived supplier_id and total.
   */
  async function createSupplierReturn({ product_id, quantity, unit_cost, reason, returned_at }) {
    const returnId = generateId();
    const returnedAt = normalizeReturnedAt(returned_at);

    // Why: Checking product stock, verifying the supplier is active, decreasing stock, and
    // saving the return inside ONE transaction guarantees stock can never drop below 0.
    return store.transaction((draft) => {
      const product = returnRepository.getProductInDraft(draft, product_id);
      if (!product) {
        throw new AppError(400, 'VALIDATION_ERROR', `Product "${product_id}" does not exist.`);
      }

      const supplier = returnRepository.getSupplierInDraft(draft, product.supplier_id);
      if (!supplier) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Supplier "${product.supplier_id}" does not exist.`,
        );
      }
      if (!supplier.active) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Supplier "${product.supplier_id}" is inactive.`,
        );
      }

      if (quantity > product.quantity) {
        throw new AppError(
          409,
          'CONFLICT',
          `Return quantity (${quantity}) exceeds available stock (${product.quantity}).`,
        );
      }

      returnRepository.decreaseProductStock(draft, product_id, quantity);

      const record = {
        return_id: returnId,
        product_id,
        quantity,
        unit_cost,
        reason: reason === undefined || reason === '' ? null : reason,
        returned_at: returnedAt,
      };

      returnRepository.insert(draft, record);
      return formatReturnResponse(record, product.supplier_id);
    });
  }

  /**
   * List supplier returns newest-first with optional supplier_id/date filters and pagination.
   *
   * @param {{
   *   supplier_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<Record<string, unknown>>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated supplier returns and metadata.
   */
  function listSupplierReturns(filters = {}) {
    const { supplier_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const productSupplierMap = new Map(
      returnRepository.listProducts().map((product) => [product.product_id, product.supplier_id]),
    );

    const filtered = returnRepository
      .list()
      .map((record, index) => ({
        record,
        supplierId: productSupplierMap.get(record.product_id) ?? null,
        index,
      }))
      .filter(({ record, supplierId }) => {
        if (supplier_id && supplierId !== supplier_id) {
          return false;
        }
        const returnedTime = toUtcTimestamp(record.returned_at, 'start');
        if (fromTime !== null && returnedTime < fromTime) {
          return false;
        }
        if (toTime !== null && returnedTime > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by returned_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.record.returned_at, 'start') -
          toUtcTimestamp(a.record.returned_at, 'start');
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ record, supplierId }) => formatReturnResponse(record, supplierId));

    const total = filtered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    const offset = (page - 1) * limit;

    return {
      data: filtered.slice(offset, offset + limit),
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    };
  }

  /**
   * Fetch one supplier return by return_id, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} returnId - Return UUID.
   * @returns {Record<string, unknown>} Supplier return with derived supplier_id and total.
   */
  function getSupplierReturnById(returnId) {
    const record = returnRepository.getById(returnId);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Supplier return "${returnId}" not found.`);
    }

    const product = returnRepository.listProducts().find((p) => p.product_id === record.product_id);
    return formatReturnResponse(record, product ? product.supplier_id : null);
  }

  return {
    createSupplierReturn,
    listSupplierReturns,
    getSupplierReturnById,
  };
}
