// Purpose: Provide data access functions for sales, sale items, counters, products, and customers.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const SALE_COLLECTION = 'sale';
const SALE_ITEM_COLLECTION = 'sale_item';
const PRODUCT_COLLECTION = 'product';
const CUSTOMER_COLLECTION = 'customer';

/**
 * Create a sale repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listSales: () => Array<Record<string, unknown>>,
 *   listSaleItems: () => Array<Record<string, unknown>>,
 *   getSaleById: (saleId: string) => Record<string, unknown> | null,
 *   getItemsBySaleId: (saleId: string) => Array<Record<string, unknown>>,
 *   findSaleByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   getItemsBySaleIdInDraft: (draft: Record<string, unknown>, saleId: string) => Array<Record<string, unknown>>,
 *   getProductInDraft: (draft: Record<string, unknown>, productId: string) => Record<string, unknown> | null,
 *   getCustomerInDraft: (draft: Record<string, unknown>, customerId: string) => Record<string, unknown> | null,
 *   nextBillNumberInDraft: (draft: Record<string, unknown>) => string,
 *   decreaseProductStockInDraft: (draft: Record<string, unknown>, productId: string, quantity: number) => Record<string, unknown> | null,
 *   insertSale: (draft: Record<string, unknown>, sale: Record<string, unknown>) => Record<string, unknown>,
 *   insertSaleItems: (draft: Record<string, unknown>, items: Array<Record<string, unknown>>) => Array<Record<string, unknown>>,
 * }} Sale repository methods.
 */
export function createSaleRepository(store) {
  /**
   * Read all sale headers from the in-memory store.
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all sales.
   */
  function listSales() {
    return store.read(SALE_COLLECTION);
  }

  /**
   * Read all sale line items from the in-memory store.
   *
   * @returns {Array<Record<string, unknown>>} Deep copy of all sale items.
   */
  function listSaleItems() {
    return store.read(SALE_ITEM_COLLECTION);
  }

  /**
   * Find one sale header by sale_id from the in-memory store.
   *
   * @param {string} saleId - Sale UUID.
   * @returns {Record<string, unknown> | null} Matching sale or null.
   */
  function getSaleById(saleId) {
    const sales = store.read(SALE_COLLECTION);
    return sales.find((sale) => sale.sale_id === saleId) ?? null;
  }

  /**
   * Find all sale items belonging to one sale_id from the in-memory store.
   *
   * @param {string} saleId - Sale UUID.
   * @returns {Array<Record<string, unknown>>} Sale line items.
   */
  function getItemsBySaleId(saleId) {
    const items = store.read(SALE_ITEM_COLLECTION);
    return items.filter((item) => item.sale_id === saleId);
  }

  /**
   * Find an existing sale by its idempotency_key inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} key - Client-supplied Idempotency-Key UUID.
   * @returns {Record<string, unknown> | null} Existing sale or null.
   */
  function findSaleByIdempotencyKeyInDraft(draft, key) {
    return draft[SALE_COLLECTION].find((sale) => sale.idempotency_key === key) ?? null;
  }

  /**
   * Find all sale items for a sale_id inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} saleId - Sale UUID.
   * @returns {Array<Record<string, unknown>>} Sale line items.
   */
  function getItemsBySaleIdInDraft(draft, saleId) {
    return draft[SALE_ITEM_COLLECTION].filter((item) => item.sale_id === saleId);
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
   * Increment counters.bill_no inside the draft and format it as "B-000001".
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @returns {string} Newly issued unique bill number.
   */
  function nextBillNumberInDraft(draft) {
    // Why: Incrementing inside the transaction draft guarantees a failed sale rolls back
    // the counter (no gaps) and two concurrent sales never receive the same bill_no.
    const nextValue = (draft.counters.bill_no ?? 0) + 1;
    draft.counters.bill_no = nextValue;
    return `B-${String(nextValue).padStart(6, '0')}`;
  }

  /**
   * Decrease a product's stock quantity inside the transaction draft without changing latest_cost.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @param {number} quantity - Positive quantity sold.
   * @returns {Record<string, unknown> | null} Updated product or null.
   */
  function decreaseProductStockInDraft(draft, productId, quantity) {
    const products = draft[PRODUCT_COLLECTION];
    const index = products.findIndex((product) => product.product_id === productId);

    if (index === -1) {
      return null;
    }

    const existing = products[index];
    const updated = {
      ...existing,
      quantity: existing.quantity - quantity,
    };
    products[index] = updated;
    return updated;
  }

  /**
   * Append a new sale header to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {Record<string, unknown>} sale - Sale record.
   * @returns {Record<string, unknown>} Inserted sale record.
   */
  function insertSale(draft, sale) {
    draft[SALE_COLLECTION].push(sale);
    return sale;
  }

  /**
   * Append sale line items to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {Array<Record<string, unknown>>} items - Sale line items.
   * @returns {Array<Record<string, unknown>>} Inserted sale line items.
   */
  function insertSaleItems(draft, items) {
    draft[SALE_ITEM_COLLECTION].push(...items);
    return items;
  }

  return {
    listSales,
    listSaleItems,
    getSaleById,
    getItemsBySaleId,
    findSaleByIdempotencyKeyInDraft,
    getItemsBySaleIdInDraft,
    getProductInDraft,
    getCustomerInDraft,
    nextBillNumberInDraft,
    decreaseProductStockInDraft,
    insertSale,
    insertSaleItems,
  };
}
