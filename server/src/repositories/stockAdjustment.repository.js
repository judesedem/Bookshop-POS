// Purpose: Provide data access functions for the "stock_adjustment" collection and stock updates.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const ADJUSTMENT_COLLECTION = 'stock_adjustment';
const PRODUCT_COLLECTION = 'product';

/**
 * Create a stock adjustment repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   findByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   list: () => Array<Record<string, unknown>>,
 *   getById: (adjustmentId: string) => Record<string, unknown> | null,
 *   getProductInDraft: (draft: Record<string, unknown>, productId: string) => Record<string, unknown> | null,
 *   applyStockDeltaInDraft: (draft: Record<string, unknown>, productId: string, delta: number) => Record<string, unknown> | null,
 *   insert: (draft: Record<string, unknown>, record: Record<string, unknown>) => Record<string, unknown>,
 * }} Stock adjustment repository methods.
 */
export function createStockAdjustmentRepository(store) {
  /**
   * Read all stock adjustments from the in-memory store.
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all stock adjustments.
   */
  function list() {
    return store.read(ADJUSTMENT_COLLECTION);
  }

  /**
   * Find one stock adjustment by adjustment_id from the in-memory store.
   *
   * @param {string} adjustmentId - Adjustment UUID.
   * @returns {Record<string, unknown> | null} Matching adjustment or null.
   */
  function getById(adjustmentId) {
    const adjustments = store.read(ADJUSTMENT_COLLECTION);
    return adjustments.find((record) => record.adjustment_id === adjustmentId) ?? null;
  }

  /**
   * Look up a product inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @returns {Record<string, unknown> | null} Product record or null.
   */
  function getProductInDraft(draft, productId) {
    return draft[PRODUCT_COLLECTION].find((product) => product.product_id === productId) ?? null;
  }

  /**
   * Apply a signed quantity change to a product inside the draft without changing latest_cost.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @param {number} delta - Signed non-zero quantity change.
   * @returns {Record<string, unknown> | null} Updated product or null.
   */
  function applyStockDeltaInDraft(draft, productId, delta) {
    const products = draft[PRODUCT_COLLECTION];
    const index = products.findIndex((product) => product.product_id === productId);

    if (index === -1) {
      return null;
    }

    // Why: Per docs/data-model.md, stock adjustments never modify product.latest_cost.
    const existing = products[index];
    const updated = {
      ...existing,
      quantity: existing.quantity + delta,
    };
    products[index] = updated;
    return updated;
  }

  /**
   * Append a new stock adjustment record to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {Record<string, unknown>} record - Stock adjustment record.
   * @returns {Record<string, unknown>} Inserted adjustment record.
   */
  function insert(draft, record) {
    draft[ADJUSTMENT_COLLECTION].push(record);
    return record;
  }

  /**
   * Find a record by its idempotency_key inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} key - Client-supplied Idempotency-Key UUID.
   * @returns {Record<string, unknown> | null} Existing record or null.
   */
  function findByIdempotencyKeyInDraft(draft, key) {
    return draft[ADJUSTMENT_COLLECTION].find((record) => record.idempotency_key === key) ?? null;
  }

  return {
    findByIdempotencyKeyInDraft,
    list,
    getById,
    getProductInDraft,
    applyStockDeltaInDraft,
    insert,
  };
}
