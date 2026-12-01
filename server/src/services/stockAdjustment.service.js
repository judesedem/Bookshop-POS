// Purpose: Implement business rules for manual stock adjustments (damaged, lost, stocktake).
// Runs product checks, non-negative stock guard, stock update, and insert inside ONE store.transaction().

import { AppError } from '../errors/AppError.js';
import { createStockAdjustmentRepository } from '../repositories/stockAdjustment.repository.js';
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
 * Normalize an optional adjusted_at input into a UTC ISO string (defaulting to now).
 *
 * @param {string | undefined} rawDate - Optional ISO date or datetime from the request.
 * @returns {string} UTC ISO datetime string.
 */
function normalizeAdjustedAt(rawDate) {
  if (!rawDate) {
    return new Date().toISOString();
  }
  return new Date(toUtcTimestamp(rawDate, 'start')).toISOString();
}

/**
 * Create the stock adjustment service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createStockAdjustment: (input: {
 *     product_id: string,
 *     quantity: number,
 *     reason: 'damaged' | 'lost' | 'stocktake',
 *     adjusted_at?: string,
 *   }) => Promise<Record<string, unknown>>,
 *   listStockAdjustments: (filters?: {
 *     product_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getStockAdjustmentById: (adjustmentId: string) => Record<string, unknown>,
 * }} Stock adjustment service methods.
 */
export function createStockAdjustmentService(store) {
  const adjustmentRepository = createStockAdjustmentRepository(store);

  /**
   * Record a stock adjustment atomically, ensuring stock never drops below 0 and latest_cost stays unchanged.
   *
   * @param {{
   *   product_id: string,
   *   quantity: number,
   *   reason: 'damaged' | 'lost' | 'stocktake',
   *   adjusted_at?: string,
   * }} input - Validated adjustment payload.
   * @returns {Promise<Record<string, unknown>>} Saved stock adjustment record.
   */
  async function createStockAdjustment({ product_id, quantity, reason, adjusted_at }) {
    const adjustmentId = generateId();
    const adjustedAt = normalizeAdjustedAt(adjusted_at);

    // Why: Checking stock and applying the signed delta inside ONE transaction guarantees
    // concurrent negative adjustments can never push product.quantity below 0.
    return store.transaction((draft) => {
      const product = adjustmentRepository.getProductInDraft(draft, product_id);
      if (!product) {
        throw new AppError(400, 'VALIDATION_ERROR', `Product "${product_id}" does not exist.`);
      }
      if (!product.active) {
        throw new AppError(400, 'VALIDATION_ERROR', `Product "${product_id}" is inactive.`);
      }

      if (product.quantity + quantity < 0) {
        throw new AppError(
          409,
          'CONFLICT',
          `Adjustment (${quantity}) would make stock negative for "${product.name}" (current stock: ${product.quantity}).`,
        );
      }

      adjustmentRepository.applyStockDeltaInDraft(draft, product_id, quantity);

      const record = {
        adjustment_id: adjustmentId,
        product_id,
        quantity,
        // Why: Snapshot product.latest_cost onto the adjustment record per docs/data-model.md
        // so loss/damage value can be reported accurately later.
        unit_cost: product.latest_cost,
        reason,
        adjusted_at: adjustedAt,
      };

      return adjustmentRepository.insert(draft, record);
    });
  }

  /**
   * List stock adjustments newest-first with optional product_id/date filters and pagination.
   *
   * @param {{
   *   product_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<Record<string, unknown>>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated stock adjustments and metadata.
   */
  function listStockAdjustments(filters = {}) {
    const { product_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const filtered = adjustmentRepository
      .list()
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => {
        if (product_id && record.product_id !== product_id) {
          return false;
        }
        const adjustedTime = toUtcTimestamp(record.adjusted_at, 'start');
        if (fromTime !== null && adjustedTime < fromTime) {
          return false;
        }
        if (toTime !== null && adjustedTime > toTime) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.record.adjusted_at, 'start') -
          toUtcTimestamp(a.record.adjusted_at, 'start');
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ record }) => record);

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
   * Fetch one stock adjustment by adjustment_id, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} adjustmentId - Adjustment UUID.
   * @returns {Record<string, unknown>} Matching adjustment record.
   */
  function getStockAdjustmentById(adjustmentId) {
    const record = adjustmentRepository.getById(adjustmentId);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Stock adjustment "${adjustmentId}" not found.`);
    }
    return record;
  }

  return {
    createStockAdjustment,
    listStockAdjustments,
    getStockAdjustmentById,
  };
}
