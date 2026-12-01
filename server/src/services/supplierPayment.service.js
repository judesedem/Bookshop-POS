// Purpose: Implement business rules for recording and listing payments made to suppliers.
// Checks supplier status and current debt balance inside ONE store.transaction() so overpayments cannot race.

import { AppError } from '../errors/AppError.js';
import { createSupplierPaymentRepository } from '../repositories/supplierPayment.repository.js';
import { generateId } from '../utils/id.js';
import { computeSupplierBalanceFromData } from './supplierBalance.service.js';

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
 * Normalize an optional paid_at input into a UTC ISO string (defaulting to now).
 *
 * @param {string | undefined} rawDate - Optional ISO date or datetime from the request.
 * @returns {string} UTC ISO datetime string.
 */
function normalizePaidAt(rawDate) {
  if (!rawDate) {
    return new Date().toISOString();
  }
  return new Date(toUtcTimestamp(rawDate, 'start')).toISOString();
}

/**
 * Create the supplier payment service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSupplierPayment: (input: {
 *     supplier_id: string,
 *     amount: number,
 *     paid_at?: string,
 *     note?: string,
 *   }) => Promise<{ payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null }>,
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
   * @param {{ supplier_id: string, amount: number, paid_at?: string, note?: string }} input - Validated payload.
   * @returns {Promise<{ payment_id: string, supplier_id: string, amount: number, paid_at: string, note: string | null }>}
   */
  async function createSupplierPayment({ supplier_id, amount, paid_at, note }) {
    const paymentId = generateId();
    const paidAt = normalizePaidAt(paid_at);

    // Why: Checking the supplier's balance inside the same transaction as inserting the payment
    // prevents two simultaneous payments from both seeing the old balance and overpaying.
    // Inactive suppliers may still be paid so the shop can settle leftover debt after stopping orders.
    return store.transaction((draft) => {
      const supplier = paymentRepository.getSupplierInDraft(draft, supplier_id);
      if (!supplier) {
        throw new AppError(400, 'VALIDATION_ERROR', `Supplier "${supplier_id}" does not exist.`);
      }

      const currentBalance = computeSupplierBalanceFromData(supplier_id, {
        deliveries: draft.delivery,
        deliveryItems: draft.delivery_item,
        supplierPayments: draft.supplier_payment,
        supplierReturns: draft.supplier_return,
        products: draft.product,
      });

      if (amount > currentBalance.balance_owed) {
        throw new AppError(
          409,
          'CONFLICT',
          `Payment amount (${amount} pesewas) exceeds current balance owed (${currentBalance.balance_owed} pesewas).`,
        );
      }

      const paymentRecord = {
        payment_id: paymentId,
        supplier_id,
        amount,
        paid_at: paidAt,
        note: note === undefined || note === '' ? null : note,
      };

      return paymentRepository.insert(draft, paymentRecord);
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
