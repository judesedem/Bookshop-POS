// Purpose: Implement business rules for recording and listing payments received from customers.
// Checks customer existence and current balance inside ONE store.transaction() so overpayments cannot race.

import { AppError } from '../errors/AppError.js';
import { assertReference, fieldConflict } from '../errors/fieldErrors.js';
import { createCustomerPaymentRepository } from '../repositories/customerPayment.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';
import {
  assertSameIdempotentRequest,
  isSameOptionalDate,
  toStoredOptionalText,
} from './idempotency.js';

/**
 * Create the customer payment service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createCustomerPayment: (
 *     idempotencyKey: string,
 *     input: {
 *     customer_id: string,
 *     amount: number,
 *     paid_at?: string,
 *     note?: string,
 *   }) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
 *   listCustomerPayments: (filters?: {
 *     customer_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getCustomerPaymentById: (paymentId: string) => { payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null },
 * }} Customer payment service methods.
 */
export function createCustomerPaymentService(store) {
  const paymentRepository = createCustomerPaymentRepository(store);

  /**
   * Record a customer payment atomically after checking the customer exists and amount <= balance owed.
   *
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{ customer_id: string, amount: number, paid_at?: string, note?: string }} input - Validated payload.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Saved record, or the
   *   original record when a matching Idempotency-Key is replayed.
   */
  async function createCustomerPayment(idempotencyKey, { customer_id, amount, paid_at, note }) {
    const paymentId = generateId();
    const paidAt = normalizeToUtcIso(paid_at);

    // Why: Checking balance inside the same transaction as inserting the payment prevents two
    // simultaneous payments from both seeing the old balance and overpaying. Inactive customers
    // may still pay off leftover debt.
    return store.transaction((draft) => {
      // Why: Check the Idempotency-Key before any other rule. A retried full payment must replay
      // the original record, not fail the overpayment check because the balance is now 0.
      const existing = paymentRepository.findByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existing) {
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.customer_id === customer_id &&
            existing.amount === amount &&
            existing.note === toStoredOptionalText(note) &&
            isSameOptionalDate(paid_at, existing.paid_at),
        );
        return { record: existing, replayed: true };
      }

      const customer = paymentRepository.getCustomerInDraft(draft, customer_id);
      // Why: Inactive customers may still settle leftover debt, so only existence is required.
      assertReference(customer, 'customer_id', 'Customer', customer_id, { requireActive: false });

      const currentBalance = computeCustomerBalanceFromData(customer, {
        sales: draft.sale,
        saleItems: draft.sale_item,
        customerPayments: draft.customer_payment,
        saleReturns: draft.sale_return,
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
        customer_id,
        amount,
        paid_at: paidAt,
        note: toStoredOptionalText(note),
        idempotency_key: idempotencyKey,
      };

      return { record: paymentRepository.insert(draft, paymentRecord), replayed: false };
    });
  }

  /**
   * List customer payments newest-first with optional customer_id/date filters and pagination.
   *
   * @param {{
   *   customer_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated payments and metadata.
   */
  function listCustomerPayments(filters = {}) {
    const { customer_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const filtered = paymentRepository
      .list()
      .map((payment, index) => ({ payment, index }))
      .filter(({ payment }) => {
        if (customer_id && payment.customer_id !== customer_id) {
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
   * Fetch one customer payment by payment_id, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} paymentId - Payment UUID.
   * @returns {{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }}
   */
  function getCustomerPaymentById(paymentId) {
    const payment = paymentRepository.getById(paymentId);
    if (!payment) {
      throw new AppError(404, 'NOT_FOUND', `Customer payment "${paymentId}" not found.`);
    }
    return payment;
  }

  return {
    createCustomerPayment,
    listCustomerPayments,
    getCustomerPaymentById,
  };
}
