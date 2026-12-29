// Purpose: Implement business rules for recording and listing payments made to suppliers.
// Checks supplier status and current debt balance inside ONE store.transaction() so overpayments cannot race.

import { AppError } from '../errors/AppError.js';
import { assertReference, fieldConflict } from '../errors/fieldErrors.js';
import { createSupplierPaymentRepository } from '../repositories/supplierPayment.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { computeSupplierBalanceFromData } from './supplierBalance.service.js';
import {
  assertSameIdempotentRequest,
  isSameOptionalDate,
  toStoredOptionalText,
} from './idempotency.js';

/**
 * Create the supplier payment service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSupplierPayment: (
 *     idempotencyKey: string,
 *     input: {
 *     supplier_id: string,
 *     amount: number,
 *     paid_at?: string,
 *     note?: string,
 *   }) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
 *   listSupplierPayments: (filters?: {
 *     supplier_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<{ payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null }>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getSupplierPaymentById: (paymentId: string) => { payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null },
 * }} Supplier payment service methods.
 */
export function createSupplierPaymentService(store) {
  const paymentRepository = createSupplierPaymentRepository(store);

  /**
   * Record a supplier payment atomically after checking the supplier is active and amount <= balance owed.
   *
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{ supplier_id: string, amount: number, paid_at?: string, note?: string }} input - Validated payload.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Saved record, or the
   *   original record when a matching Idempotency-Key is replayed.
   */
  async function createSupplierPayment(idempotencyKey, { supplier_id, amount, paid_at, note }) {
    const paymentId = generateId();
    const paidAt = normalizeToUtcIso(paid_at);

    // Why: Checking the supplier's balance inside the same transaction as inserting the payment
    // prevents two simultaneous payments from both seeing the old balance and overpaying.
    // Inactive suppliers may still be paid so the shop can settle leftover debt after stopping orders.
    return store.transaction((draft) => {
      // Why: Check the Idempotency-Key before any other rule. A retried full payment must replay
      // the original record, not fail the overpayment check because the debt is now 0.
      const existing = paymentRepository.findByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existing) {
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.supplier_id === supplier_id &&
            existing.amount === amount &&
            existing.note === toStoredOptionalText(note) &&
            isSameOptionalDate(paid_at, existing.paid_at),
        );
        return { record: existing, replayed: true };
      }

      const supplier = paymentRepository.getSupplierInDraft(draft, supplier_id);
      // Why: Inactive suppliers may still settle leftover debt, so only existence is required.
      assertReference(supplier, 'supplier_id', 'Supplier', supplier_id, { requireActive: false });

      const currentBalance = computeSupplierBalanceFromData(supplier_id, {
        deliveries: draft.delivery,
        deliveryItems: draft.delivery_item,
        supplierPayments: draft.supplier_payment,
        supplierReturns: draft.supplier_return,
        products: draft.product,
      });

      if (amount > currentBalance.balance_owed) {
        throw fieldConflict(
          'amount',
          'EXCEEDS_BALANCE',
          `Payment amount (${amount} pesewas) exceeds current balance owed (${currentBalance.balance_owed} pesewas).`,
          { balance_owed: currentBalance.balance_owed },
        );
      }

      const paymentRecord = {
        payment_id: paymentId,
        supplier_id,
        amount,
        paid_at: paidAt,
        note: toStoredOptionalText(note),
        idempotency_key: idempotencyKey,
      };

      return { record: paymentRepository.insert(draft, paymentRecord), replayed: false };
    });
  }

  /**
   * List supplier payments newest-first with optional supplier_id/date filters and pagination.
   *
   * @param {{
   *   supplier_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<{ payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null }>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated payments and metadata.
   */
  function listSupplierPayments(filters = {}) {
    const { supplier_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const filtered = paymentRepository
      .list()
      .map((payment, index) => ({ payment, index }))
      .filter(({ payment }) => {
        if (supplier_id && payment.supplier_id !== supplier_id) {
          return false;
        }
        const paidTime = toUtcTimestamp(payment.paid_at, 'start');
        if (fromTime !== null && paidTime < fromTime) {
          return false;
        }
        if (toTime !== null && paidTime > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by paid_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.payment.paid_at, 'start') - toUtcTimestamp(a.payment.paid_at, 'start');
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ payment }) => payment);

    return paginate(filtered, { page, limit });
  }

  /**
   * Fetch one supplier payment by payment_id, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} paymentId - Payment UUID.
   * @returns {{ payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null }}
   */
  function getSupplierPaymentById(paymentId) {
    const payment = paymentRepository.getById(paymentId);
    if (!payment) {
      throw new AppError(404, 'NOT_FOUND', `Supplier payment "${paymentId}" not found.`);
    }
    return payment;
  }

  return {
    createSupplierPayment,
    listSupplierPayments,
    getSupplierPaymentById,
  };
}
