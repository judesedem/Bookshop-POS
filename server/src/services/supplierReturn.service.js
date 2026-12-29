// Purpose: Implement business rules for returning goods to suppliers and listing supplier returns.
// Runs stock checks, stock reduction, and record insertion inside ONE store.transaction() without changing latest_cost.

import { AppError } from '../errors/AppError.js';
import { assertReference, fieldConflict, fieldError } from '../errors/fieldErrors.js';
import { createSupplierReturnRepository } from '../repositories/supplierReturn.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import {
  assertSameIdempotentRequest,
  isSameOptionalDate,
  toStoredOptionalText,
} from './idempotency.js';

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
 *   createSupplierReturn: (
 *     idempotencyKey: string,
 *     input: {
 *     product_id: string,
 *     quantity: number,
 *     unit_cost: number,
 *     reason?: string,
 *     returned_at?: string,
 *   }) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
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
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{
   *   product_id: string,
   *   quantity: number,
   *   unit_cost: number,
   *   reason?: string,
   *   returned_at?: string,
   * }} input - Validated supplier return payload.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Saved record, or the
   *   original record when a matching Idempotency-Key is replayed.
   */
  async function createSupplierReturn(
    idempotencyKey,
    { product_id, quantity, unit_cost, reason, returned_at },
  ) {
    const returnId = generateId();
    const returnedAt = normalizeToUtcIso(returned_at);

    // Why: Checking product stock, verifying the supplier is active, decreasing stock, and
    // saving the return inside ONE transaction guarantees stock can never drop below 0.
    return store.transaction((draft) => {
      // Why: Check the Idempotency-Key first so a retried return replays the original instead of
      // removing the stock and reducing the supplier's debt twice.
      const existing = returnRepository.findByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existing) {
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.product_id === product_id &&
            existing.quantity === quantity &&
            existing.unit_cost === unit_cost &&
            existing.reason === toStoredOptionalText(reason) &&
            isSameOptionalDate(returned_at, existing.returned_at),
        );
        const existingProduct = returnRepository.getProductInDraft(draft, existing.product_id);
        return {
          record: formatReturnResponse(
            existing,
            existingProduct ? existingProduct.supplier_id : null,
          ),
          replayed: true,
        };
      }

      const product = returnRepository.getProductInDraft(draft, product_id);
      assertReference(product, 'product_id', 'Product', product_id, { requireActive: false });

      const supplier = returnRepository.getSupplierInDraft(draft, product.supplier_id);
      // Why: The supplier comes from the product, so its problems are reported on product_id.
      // An inactive supplier is allowed on purpose: sending unsold stock back reverses existing
      // business and lowers the debt, which is exactly what a shop does when it stops dealing with
      // a publisher (same rule as supplier payments).
      if (!supplier) {
        throw fieldError(
          'product_id',
          'SUPPLIER_NOT_FOUND',
          `Supplier "${product.supplier_id}" does not exist.`,
          { supplier_id: product.supplier_id },
        );
      }

      if (quantity > product.quantity) {
        throw fieldConflict(
          'quantity',
          'INSUFFICIENT_STOCK',
          `Return quantity (${quantity}) exceeds available stock (${product.quantity}).`,
          { product_id, requested: quantity, available: product.quantity },
        );
      }

      returnRepository.decreaseProductStock(draft, product_id, quantity);

      const record = {
        return_id: returnId,
        product_id,
        quantity,
        unit_cost,
        reason: toStoredOptionalText(reason),
        returned_at: returnedAt,
        idempotency_key: idempotencyKey,
      };

      returnRepository.insert(draft, record);
      return { record: formatReturnResponse(record, product.supplier_id), replayed: false };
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
      // Why: Parse each date once here, not twice per comparison inside the sort.
      .map((record, index) => ({
        record,
        supplierId: productSupplierMap.get(record.product_id) ?? null,
        index,
        time: toUtcTimestamp(record.returned_at, 'start'),
      }))
      .filter(({ supplierId, time }) => {
        if (supplier_id && supplierId !== supplier_id) {
          return false;
        }
        if (fromTime !== null && time < fromTime) {
          return false;
        }
        if (toTime !== null && time > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by returned_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff = b.time - a.time;
        return diff !== 0 ? diff : b.index - a.index;
      });

    // Why: Slice to the requested page before formatting response objects so we never
    // compute derived fields for rows outside the current page.
    const paged = paginate(filtered, { page, limit });

    return {
      data: paged.data.map(({ record, supplierId }) => formatReturnResponse(record, supplierId)),
      meta: paged.meta,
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
