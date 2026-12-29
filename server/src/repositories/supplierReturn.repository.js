// Purpose: Provide data access functions for the "supplier_return" collection and stock updates.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const RETURN_COLLECTION = 'supplier_return';
const PRODUCT_COLLECTION = 'product';
const SUPPLIER_COLLECTION = 'supplier';

/**
 * Create a supplier return repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   findByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   list: () => Array<{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }>,
 *   listProducts: () => Array<Record<string, unknown>>,
 *   getById: (returnId: string) => { return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string } | null,
 *   getProductInDraft: (draft: Record<string, unknown>, productId: string) => Record<string, unknown> | null,
 *   getSupplierInDraft: (draft: Record<string, unknown>, supplierId: string) => Record<string, unknown> | null,
 *   decreaseProductStock: (draft: Record<string, unknown>, productId: string, quantity: number) => Record<string, unknown> | null,
 *   insert: (draft: Record<string, unknown>, record: { return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }) => { return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string },
 * }} Supplier return repository methods.
 */
export function createSupplierReturnRepository(store) {
  /**
   * Read all supplier return records from the in-memory store.
   *
   * @returns {Array<{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }>}
   */
  function list() {
    return store.read(RETURN_COLLECTION);
  }

  /**
   * Read all products from the in-memory store (used to map product_id to supplier_id).
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all products.
   */
  function listProducts() {
    return store.read(PRODUCT_COLLECTION);
  }

  /**
   * Find one supplier return by return_id from the in-memory store.
   *
   * @param {string} returnId - Return UUID.
   * @returns {{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string } | null}
   */
  function getById(returnId) {
    const returns = store.read(RETURN_COLLECTION);
    return returns.find((record) => record.return_id === returnId) ?? null;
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
   * Look up a supplier inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} supplierId - Supplier UUID.
   * @returns {Record<string, unknown> | null} Supplier record or null.
   */
  function getSupplierInDraft(draft, supplierId) {
    return (
      draft[SUPPLIER_COLLECTION].find((supplier) => supplier.supplier_id === supplierId) ?? null
    );
  }

  /**
   * Decrease a product's stock quantity inside the transaction draft without touching latest_cost.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @param {number} quantity - Positive quantity being returned to the supplier.
   * @returns {Record<string, unknown> | null} Updated product or null if not found.
   */
  function decreaseProductStock(draft, productId, quantity) {
    const products = draft[PRODUCT_COLLECTION];
    const index = products.findIndex((product) => product.product_id === productId);

    if (index === -1) {
      return null;
    }

    // Why: Per docs/data-model.md, supplier returns reduce stock but NEVER alter latest_cost.
    const existing = products[index];
    const updated = {
      ...existing,
      quantity: existing.quantity - quantity,
    };
    products[index] = updated;
    return updated;
  }

  /**
   * Append a new supplier return record to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }} record - Return record.
   * @returns {{ return_id: string, product_id: string, quantity: number, unit_cost: number, reason: string | null, returned_at: string }} Inserted record.
   */
  function insert(draft, record) {
    draft[RETURN_COLLECTION].push(record);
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
    return draft[RETURN_COLLECTION].find((record) => record.idempotency_key === key) ?? null;
  }

  return {
    findByIdempotencyKeyInDraft,
    list,
    listProducts,
    getById,
    getProductInDraft,
    getSupplierInDraft,
    decreaseProductStock,
    insert,
  };
}
