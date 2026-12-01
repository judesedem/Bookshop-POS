// Purpose: Implement business rules for customer returns (sale_return), restocking, and refund splits.
// Runs cumulative return checks, restocking, and credit/cash refund split inside ONE store.transaction().

import { AppError } from '../errors/AppError.js';
import { createSaleReturnRepository } from '../repositories/saleReturn.repository.js';
import { generateId } from '../utils/id.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';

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
 * Create the sale return service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSaleReturn: (input: {
 *     sale_id: string,
 *     product_id: string,
 *     quantity: number,
 *     reason: string,
 *     returned_at?: string,
 *   }) => Promise<Record<string, unknown>>,
 *   listSaleReturns: (filters?: {
 *     sale_id?: string,
 *     customer_id?: string,
 *     product_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getSaleReturnById: (returnId: string) => Record<string, unknown>,
 * }} Sale return service methods.
 */
export function createSaleReturnService(store) {
  const returnRepository = createSaleReturnRepository(store);

  /**
   * Record a customer return atomically, restocking the product and splitting refund into credit vs cash.
   *
   * @param {{
   *   sale_id: string,
   *   product_id: string,
   *   quantity: number,
   *   reason: string,
   *   returned_at?: string,
   * }} input - Validated customer return payload.
   * @returns {Promise<Record<string, unknown>>} Saved sale return record.
   */
  async function createSaleReturn({ sale_id, product_id, quantity, reason, returned_at }) {
    const returnId = generateId();
    const returnedAt = normalizeReturnedAt(returned_at);

    // Why: Checking already-returned quantities, computing the credit/cash split, restocking,
    // and saving the return inside ONE transaction prevents concurrent over-returns.
    return store.transaction((draft) => {
      const sale = returnRepository.getSaleInDraft(draft, sale_id);
      if (!sale) {
        throw new AppError(400, 'VALIDATION_ERROR', `Sale "${sale_id}" does not exist.`);
      }

      const saleItem = returnRepository.getSaleItemInDraft(draft, sale_id, product_id);
      if (!saleItem) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Product "${product_id}" was not sold on sale "${sale_id}".`,
        );
      }

      const existingReturns = returnRepository.listReturnsForLineInDraft(
        draft,
        sale_id,
        product_id,
      );
      const alreadyReturned = existingReturns.reduce((sum, item) => sum + item.quantity, 0);
      const returnable = saleItem.quantity - alreadyReturned;

      if (quantity > returnable) {
        throw new AppError(
          409,
          'CONFLICT',
          `Return quantity (${quantity}) exceeds returnable quantity (${returnable}) for this sale line.`,
        );
      }

      // Why: Always calculate refund value from the ORIGINAL sale_item.unit_price snapshot,
      // never from the product's current selling_price.
      const refundTotal = quantity * saleItem.unit_price;

      let creditApplied = 0;
      if (sale.customer_id) {
        const customer = returnRepository.getCustomerInDraft(draft, sale.customer_id);
        if (customer) {
          const currentBalance = computeCustomerBalanceFromData(customer, {
            sales: draft.sale,
            saleItems: draft.sale_item,
            customerPayments: draft.customer_payment,
            saleReturns: draft.sale_return,
          });

          // Why: Apply refund to the customer's debt first, capped at current balance_owed so
          // a return can never push a customer's balance below 0; any remainder is cash.
          creditApplied = Math.min(refundTotal, Math.max(0, currentBalance.balance_owed));
        }
      }
      const cashRefunded = refundTotal - creditApplied;

      returnRepository.increaseProductStockInDraft(draft, product_id, quantity);

      const record = {
        return_id: returnId,
        sale_id,
        product_id,
        quantity,
        refund_total: refundTotal,
        credit_applied: creditApplied,
        cash_refunded: cashRefunded,
        reason,
        returned_at: returnedAt,
      };

      return returnRepository.insert(draft, record);
    });
  }

  /**
   * List customer returns newest-first with optional sale_id, customer_id, product_id, date filters, and pagination.
   *
   * @param {{
   *   sale_id?: string,
   *   customer_id?: string,
   *   product_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<Record<string, unknown>>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated customer returns and metadata.
   */
  function listSaleReturns(filters = {}) {
    const { sale_id, customer_id, product_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const saleCustomerMap = new Map(
      returnRepository.listSales().map((sale) => [sale.sale_id, sale.customer_id]),
    );

    const filtered = returnRepository
      .list()
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => {
        if (sale_id && record.sale_id !== sale_id) {
          return false;
        }
        if (product_id && record.product_id !== product_id) {
          return false;
        }
        if (customer_id && saleCustomerMap.get(record.sale_id) !== customer_id) {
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
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.record.returned_at, 'start') -
          toUtcTimestamp(a.record.returned_at, 'start');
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
   * Fetch one customer return by return_id, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} returnId - Return UUID.
   * @returns {Record<string, unknown>} Matching sale return record.
   */
  function getSaleReturnById(returnId) {
    const record = returnRepository.getById(returnId);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Sale return "${returnId}" not found.`);
    }
    return record;
  }

  return {
    createSaleReturn,
    listSaleReturns,
    getSaleReturnById,
  };
}
