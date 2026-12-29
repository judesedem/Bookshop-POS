// Purpose: Provide data access functions for deliveries, delivery items, and related lookups in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const DELIVERY_COLLECTION = 'delivery';
const DELIVERY_ITEM_COLLECTION = 'delivery_item';
const SUPPLIER_COLLECTION = 'supplier';
const PRODUCT_COLLECTION = 'product';

/**
 * Create a delivery repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   getItemsByDeliveryIdInDraft: (draft: Record<string, unknown>, deliveryId: string) => Array<Record<string, unknown>>,
 *   findByIdempotencyKeyInDraft: (draft: Record<string, unknown>, key: string) => Record<string, unknown> | null,
 *   listDeliveries: () => Array<{ delivery_id: string, supplier_id: string, delivered_at: string }>,
 *   listDeliveryItems: () => Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
 *   getDeliveryById: (deliveryId: string) => { delivery_id: string, supplier_id: string, delivered_at: string } | null,
 *   getItemsByDeliveryId: (deliveryId: string) => Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
 *   getSupplierInDraft: (draft: Record<string, unknown>, supplierId: string) => Record<string, unknown> | null,
 *   getProductInDraft: (draft: Record<string, unknown>, productId: string) => Record<string, unknown> | null,
 *   insertDelivery: (draft: Record<string, unknown>, delivery: { delivery_id: string, supplier_id: string, delivered_at: string }) => { delivery_id: string, supplier_id: string, delivered_at: string },
 *   insertDeliveryItems: (draft: Record<string, unknown>, items: Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>) => Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
 *   updateProductStockAndCost: (draft: Record<string, unknown>, productId: string, quantityDelta: number, latestCost: number) => Record<string, unknown> | null,
 * }} Delivery repository methods.
 */
export function createDeliveryRepository(store) {
  /**
   * Read all delivery headers from the in-memory store.
   *
   * @returns {Array<{ delivery_id: string, supplier_id: string, delivered_at: string }>} Deep copy of deliveries.
   */
  function listDeliveries() {
    return store.read(DELIVERY_COLLECTION);
  }

  /**
   * Read all delivery line items from the in-memory store.
   *
   * @returns {Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>} Deep copy of items.
   */
  function listDeliveryItems() {
    return store.read(DELIVERY_ITEM_COLLECTION);
  }

  /**
   * Find one delivery header by delivery_id from the in-memory store.
   *
   * @param {string} deliveryId - Delivery UUID.
   * @returns {{ delivery_id: string, supplier_id: string, delivered_at: string } | null} Matching delivery or null.
   */
  function getDeliveryById(deliveryId) {
    const deliveries = store.read(DELIVERY_COLLECTION);
    return deliveries.find((delivery) => delivery.delivery_id === deliveryId) ?? null;
  }

  /**
   * Find all delivery items belonging to one delivery_id.
   *
   * @param {string} deliveryId - Delivery UUID.
   * @returns {Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>} Delivery lines.
   */
  function getItemsByDeliveryId(deliveryId) {
    const items = store.read(DELIVERY_ITEM_COLLECTION);
    return items.filter((item) => item.delivery_id === deliveryId);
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
   * Append a new delivery header to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {{ delivery_id: string, supplier_id: string, delivered_at: string }} delivery - Delivery record.
   * @returns {{ delivery_id: string, supplier_id: string, delivered_at: string }} Inserted delivery.
   */
  function insertDelivery(draft, delivery) {
    draft[DELIVERY_COLLECTION].push(delivery);
    return delivery;
  }

  /**
   * Append delivery line items to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>} items - Line items.
   * @returns {Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>} Inserted lines.
   */
  function insertDeliveryItems(draft, items) {
    draft[DELIVERY_ITEM_COLLECTION].push(...items);
    return items;
  }

  /**
   * Increase a product's stock quantity and replace its latest_cost inside the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} productId - Product UUID.
   * @param {number} quantityDelta - Positive quantity received.
   * @param {number} latestCost - New latest_cost in integer pesewas.
   * @returns {Record<string, unknown> | null} Updated product or null if not found.
   */
  function updateProductStockAndCost(draft, productId, quantityDelta, latestCost) {
    const products = draft[PRODUCT_COLLECTION];
    const index = products.findIndex((product) => product.product_id === productId);

    if (index === -1) {
      return null;
    }

    const existing = products[index];
    const updated = {
      ...existing,
      quantity: existing.quantity + quantityDelta,
      latest_cost: latestCost,
    };
    products[index] = updated;
    return updated;
  }

  /**
   * Find a record by its idempotency_key inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} key - Client-supplied Idempotency-Key UUID.
   * @returns {Record<string, unknown> | null} Existing record or null.
   */
  function findByIdempotencyKeyInDraft(draft, key) {
    return draft[DELIVERY_COLLECTION].find((record) => record.idempotency_key === key) ?? null;
  }

  /**
   * Find all delivery items for a delivery_id inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} deliveryId - Delivery UUID.
   * @returns {Array<Record<string, unknown>>} Delivery line items.
   */
  function getItemsByDeliveryIdInDraft(draft, deliveryId) {
    return draft[DELIVERY_ITEM_COLLECTION].filter((item) => item.delivery_id === deliveryId);
  }

  return {
    getItemsByDeliveryIdInDraft,
    findByIdempotencyKeyInDraft,
    listDeliveries,
    listDeliveryItems,
    getDeliveryById,
    getItemsByDeliveryId,
    getSupplierInDraft,
    getProductInDraft,
    insertDelivery,
    insertDeliveryItems,
    updateProductStockAndCost,
  };
}
