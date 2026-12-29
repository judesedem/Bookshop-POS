// Purpose: Provide data access functions for the "customer_payment" collection in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const PAYMENT_COLLECTION = 'customer_payment';
const CUSTOMER_COLLECTION = 'customer';

/**
 * Create a customer payment repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   findByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   list: () => Array<{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }>,
 *   getById: (paymentId: string) => { payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null } | null,
 *   getCustomerInDraft: (draft: Record<string, unknown>, customerId: string) => Record<string, unknown> | null,
 *   insert: (draft: Record<string, unknown>, payment: { payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }) => { payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null },
 * }} Customer payment repository methods.
 */
export function createCustomerPaymentRepository(store) {
  /**
   * Read all customer payments from the in-memory store.
   *
   * @returns {Array<{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }>}
   */
  function list() {
    return store.read(PAYMENT_COLLECTION);
  }

  /**
   * Find one customer payment by payment_id from the in-memory store.
   *
   * @param {string} paymentId - Payment UUID.
   * @returns {{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null } | null}
   */
  function getById(paymentId) {
    const payments = store.read(PAYMENT_COLLECTION);
    return payments.find((payment) => payment.payment_id === paymentId) ?? null;
  }

  /**
   * Look up a customer inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} customerId - Customer UUID.
   * @returns {Record<string, unknown> | null} Customer record or null.
   */
  function getCustomerInDraft(draft, customerId) {
    return (
      draft[CUSTOMER_COLLECTION].find((customer) => customer.customer_id === customerId) ?? null
    );
  }

  /**
   * Append a new customer payment record to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }} payment - Payment record.
   * @returns {{ payment_id: string, customer_id: string, amount: number, paid_at: string, note: string | null }} Inserted payment.
   */
  function insert(draft, payment) {
    draft[PAYMENT_COLLECTION].push(payment);
    return payment;
  }

  /**
   * Find a record by its idempotency_key inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} key - Client-supplied Idempotency-Key UUID.
   * @returns {Record<string, unknown> | null} Existing record or null.
   */
  function findByIdempotencyKeyInDraft(draft, key) {
    return draft[PAYMENT_COLLECTION].find((record) => record.idempotency_key === key) ?? null;
  }

  return {
    findByIdempotencyKeyInDraft,
    list,
    getById,
    getCustomerInDraft,
    insert,
  };
}
