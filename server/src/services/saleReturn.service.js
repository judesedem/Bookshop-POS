// Purpose: Implement business rules for customer returns (sale_return), restocking, and refund splits.
// Runs cumulative return checks, restocking, and credit/cash refund split inside ONE store.transaction().

import { AppError } from '../errors/AppError.js';
import { assertReference, fieldConflict, fieldError } from '../errors/fieldErrors.js';
import { createSaleReturnRepository } from '../repositories/saleReturn.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';
import { assertSameIdempotentRequest, isSameOptionalDate } from './idempotency.js';

/**
 * Create the sale return service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSaleReturn: (
 *     idempotencyKey: string,
 *     input: {
 *     sale_id: string,
 *     product_id: string,
 *     quantity: number,
 *     reason: string,
 *     returned_at?: string,
 *   }) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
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
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{
   *   sale_id: string,
   *   product_id: string,
   *   quantity: number,
   *   reason: string,
   *   returned_at?: string,
   * }} input - Validated customer return payload.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Saved record, or the
   *   original record when a matching Idempotency-Key is replayed.
   */
  async function createSaleReturn(
    idempotencyKey,
    { sale_id, product_id, quantity, reason, returned_at },
  ) {
    const returnId = generateId();
    const returnedAt = normalizeToUtcIso(returned_at);

    // Why: Checking already-returned quantities, computing the credit/cash split, restocking,
    // and saving the return inside ONE transaction prevents concurrent over-returns.
    return store.transaction((draft) => {
      // Why: Check the Idempotency-Key first so a retried return replays the original instead of
      // restocking twice and paying the cash refund twice.
      const existing = returnRepository.findByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existing) {
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.sale_id === sale_id &&
            existing.product_id === product_id &&
            existing.quantity === quantity &&
            existing.reason === reason &&
            isSameOptionalDate(returned_at, existing.returned_at),
        );
        return { record: existing, replayed: true };
      }

      const sale = returnRepository.getSaleInDraft(draft, sale_id);
      assertReference(sale, 'sale_id', 'Sale', sale_id, { requireActive: false });

      const saleItem = returnRepository.getSaleItemInDraft(draft, sale_id, product_id);
      if (!saleItem) {
        throw fieldError(
          'product_id',
          'NOT_ON_SALE',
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
        throw fieldConflict(
          'quantity',
          'EXCEEDS_RETURNABLE',
          `Return quantity (${quantity}) exceeds returnable quantity (${returnable}) for this sale line.`,
          { returnable, sold: saleItem.quantity, already_returned: alreadyReturned },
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
        // Why: kind tells a customer return apart from a line written by POST /sales/:id/void.
        kind: 'return',
        idempotency_key: idempotencyKey,
      };

      return { record: returnRepository.insert(draft, record), replayed: false };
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

    return paginate(filtered, { page, limit });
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
