// Purpose: Provide data access functions for the "sale_return" collection and restocking.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const SALE_RETURN_COLLECTION = 'sale_return';
const SALE_COLLECTION = 'sale';
const SALE_ITEM_COLLECTION = 'sale_item';
const PRODUCT_COLLECTION = 'product';
const CUSTOMER_COLLECTION = 'customer';

/**
 * Create a sale return repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   findByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   list: () => Array<Record<string, unknown>>,
 *   listSales: () => Array<Record<string, unknown>>,
 *   getById: (returnId: string) => Record<string, unknown> | null,
 *   getSaleInDraft: (draft: Record<string, unknown>, saleId: string) => Record<string, unknown> | null,
 *   getSaleItemInDraft: (draft: Record<string, unknown>, saleId: string, productId: string) => Record<string, unknown> | null,
 *   listReturnsForLineInDraft: (draft: Record<string, unknown>, saleId: string, productId: string) => Array<Record<string, unknown>>,
 *   getCustomerInDraft: (draft: Record<string, unknown>, customerId: string) => Record<string, unknown> | null,
 *   increaseProductStockInDraft: (draft: Record<string, unknown>, productId: string, quantity: number) => Record<string, unknown> | null,
 *   insert: (draft: Record<string, unknown>, record: Record<string, unknown>) => Record<string, unknown>,
 * }} Sale return repository methods.
 */
export function createSaleReturnRepository(store) {
  /**
   * Read all customer returns from the in-memory store.
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all sale returns.
   */
  function list() {
    return store.read(SALE_RETURN_COLLECTION);
  }

  /**
   * Read all sales from the in-memory store (used to filter returns by customer_id).
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all sales.
   */
  function listSales() {
    return store.read(SALE_COLLECTION);
  }

  /**
   * Find one customer return by return_id from the in-memory store.
   *
   * @param {string} returnId - Return UUID.
   * @returns {Record<string, unknown> | null} Matching return or null.
   */
  function getById(returnId) {
    const returns = store.read(SALE_RETURN_COLLECTION);
    return returns.find((record) => record.return_id === returnId) ?? null;
  }

  /**
   * Look up a sale header inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} saleId - Sale UUID.
   * @returns {Record<string, unknown> | null} Sale record or null.
   */
  function getSaleInDraft(draft, saleId) {
    return draft[SALE_COLLECTION].find((sale) => sale.sale_id === saleId) ?? null;
  }

  /**
   * Look up a specific sale line (sale_id + product_id) inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} saleId - Sale UUID.
   * @param {string} productId - Product UUID.
   * @returns {Record<string, unknown> | null} Sale item record or null.
   */
  function getSaleItemInDraft(draft, saleId, productId) {
    return (
      draft[SALE_ITEM_COLLECTION].find(
        (item) => item.sale_id === saleId && item.product_id === productId,
      ) ?? null
    );
  }

  /**
   * Find all existing returns for one sale line inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} saleId - Sale UUID.
   * @param {string} productId - Product UUID.
   * @returns {Array<Record<string, unknown>>} Existing return records for that line.
   */
  function listReturnsForLineInDraft(draft, saleId, productId) {
    return draft[SALE_RETURN_COLLECTION].filter(
      (record) => record.sale_id === saleId && record.product_id === productId,
    );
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
   * Increase a product's stock quantity inside the transaction draft without changing latest_cost.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @param {number} quantity - Positive quantity returned by the customer.
   * @returns {Record<string, unknown> | null} Updated product or null.
   */
  function increaseProductStockInDraft(draft, productId, quantity) {
    const products = draft[PRODUCT_COLLECTION];
    const index = products.findIndex((product) => product.product_id === productId);

    if (index === -1) {
      return null;
    }

    // Why: Per docs/data-model.md, customer returns put stock back and leave latest_cost unchanged.
    const existing = products[index];
    const updated = {
      ...existing,
      quantity: existing.quantity + quantity,
    };
    products[index] = updated;
    return updated;
  }

  /**
   * Append a new sale return record to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {Record<string, unknown>} record - Sale return record.
   * @returns {Record<string, unknown>} Inserted sale return record.
   */
  function insert(draft, record) {
    draft[SALE_RETURN_COLLECTION].push(record);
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
    return draft[SALE_RETURN_COLLECTION].find((record) => record.idempotency_key === key) ?? null;
  }

  return {
    findByIdempotencyKeyInDraft,
    list,
    listSales,
    getById,
    getSaleInDraft,
    getSaleItemInDraft,
    listReturnsForLineInDraft,
    getCustomerInDraft,
    increaseProductStockInDraft,
    insert,
  };
}
