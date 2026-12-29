// Purpose: Void a whole sale that was rung up by mistake: return every unreturned unit, refund it,
// and record the void so reports show it apart from real customer returns.

import { AppError } from '../errors/AppError.js';
import { detail, errorWithDetails } from '../errors/fieldErrors.js';
import { createSaleReturnRepository } from '../repositories/saleReturn.repository.js';
import { generateId } from '../utils/id.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';
import { assertSameIdempotentRequest } from './idempotency.js';

export const DEFAULT_VOID_REASON = 'Sale voided';

/**
 * Build the void response from the void record and its return lines.
 *
 * @param {Record<string, unknown>} saleVoid - Stored sale_void record.
 * @param {Record<string, unknown>} sale - The voided sale.
 * @param {Array<Record<string, unknown>>} returns - The sale_return lines the void wrote.
 * @returns {Record<string, unknown>} Void with its lines and refund totals.
 */
function formatVoidResponse(saleVoid, sale, returns) {
  const sum = (field) => returns.reduce((total, record) => total + record[field], 0);
  return {
    ...saleVoid,
    bill_no: sale.bill_no,
    lines: returns.map((record) => ({
      return_id: record.return_id,
      product_id: record.product_id,
      quantity: record.quantity,
      refund_total: record.refund_total,
      credit_applied: record.credit_applied,
      cash_refunded: record.cash_refunded,
    })),
    refund_total: sum('refund_total'),
    credit_applied: sum('credit_applied'),
    cash_refunded: sum('cash_refunded'),
  };
}

/**
 * Create the sale void service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   voidSale: (
 *     idempotencyKey: string,
 *     saleId: string,
 *     input: { reason?: string },
 *   ) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
 * }} Sale void service.
 */
export function createSaleVoidService(store) {
  const returnRepository = createSaleReturnRepository(store);

  /**
   * Void a sale in one transaction: restock and refund every unit not already returned.
   *
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {string} saleId - Sale to void.
   * @param {{ reason?: string }} input - Validated body.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Void and replay flag.
   */
  async function voidSale(idempotencyKey, saleId, { reason }) {
    const voidReason = reason ?? DEFAULT_VOID_REASON;

    return store.transaction((draft) => {
      const returnsOfVoid = (voidId) =>
        draft.sale_return.filter((record) => record.void_id === voidId);

      const existing = draft.sale_void.find((item) => item.idempotency_key === idempotencyKey);
      if (existing) {
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.sale_id === saleId && existing.reason === voidReason,
        );
        const sale = returnRepository.getSaleInDraft(draft, existing.sale_id);
        return {
          record: formatVoidResponse(existing, sale, returnsOfVoid(existing.void_id)),
          replayed: true,
        };
      }

      const sale = returnRepository.getSaleInDraft(draft, saleId);
      if (!sale) {
        throw new AppError(404, 'NOT_FOUND', `Sale "${saleId}" not found.`);
      }
      if (draft.sale_void.some((item) => item.sale_id === saleId)) {
        throw errorWithDetails(409, 'CONFLICT', [
          detail(null, 'ALREADY_VOIDED', `Sale "${sale.bill_no}" is already voided.`),
        ]);
      }

      const voidId = generateId();
      const voidedAt = new Date().toISOString();
      const customer = sale.customer_id
        ? returnRepository.getCustomerInDraft(draft, sale.customer_id)
        : null;
      const items = draft.sale_item.filter((item) => item.sale_id === saleId);
      const written = [];

      for (const item of items) {
        const alreadyReturned = returnRepository
          .listReturnsForLineInDraft(draft, saleId, item.product_id)
          .reduce((sum, record) => sum + record.quantity, 0);
        const quantity = item.quantity - alreadyReturned;
        if (quantity <= 0) {
          continue;
        }

        // Why: Same refund rules as a customer return: the original unit_price, applied to the
        // customer's debt first (never below 0), the rest paid back in cash.
        const refundTotal = quantity * item.unit_price;
        let creditApplied = 0;
        if (customer) {
          const balance = computeCustomerBalanceFromData(customer, {
            sales: draft.sale,
            saleItems: draft.sale_item,
            customerPayments: draft.customer_payment,
            saleReturns: draft.sale_return,
          });
          creditApplied = Math.min(refundTotal, Math.max(0, balance.balance_owed));
        }

        returnRepository.increaseProductStockInDraft(draft, item.product_id, quantity);
        written.push(
          returnRepository.insert(draft, {
            return_id: generateId(),
            sale_id: saleId,
            product_id: item.product_id,
            quantity,
            refund_total: refundTotal,
            credit_applied: creditApplied,
            cash_refunded: refundTotal - creditApplied,
            reason: voidReason,
            returned_at: voidedAt,
            kind: 'void',
            void_id: voidId,
            // Why: The Idempotency-Key belongs to the void record, not to each line.
            idempotency_key: null,
          }),
        );
      }

      if (written.length === 0) {
        throw errorWithDetails(409, 'CONFLICT', [
          detail(
            null,
            'NOTHING_TO_VOID',
            `Every item on sale "${sale.bill_no}" has already been returned.`,
          ),
        ]);
      }

      const saleVoid = {
        void_id: voidId,
        sale_id: saleId,
        reason: voidReason,
        voided_at: voidedAt,
        idempotency_key: idempotencyKey,
      };
      draft.sale_void.push(saleVoid);

      return { record: formatVoidResponse(saleVoid, sale, written), replayed: false };
    });
  }

  return { voidSale };
}
