// Purpose: Provide read-only data access for computing supplier debt balances from the JSON store.
// Reads deliveries, delivery items, payments, returns, suppliers, and products without business logic.

/**
 * Create a supplier balance repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   readBalanceSnapshot: () => {
 *     suppliers: Array<Record<string, unknown>>,
 *     deliveries: Array<Record<string, unknown>>,
 *     deliveryItems: Array<Record<string, unknown>>,
 *     supplierPayments: Array<Record<string, unknown>>,
 *     supplierReturns: Array<Record<string, unknown>>,
 *     products: Array<Record<string, unknown>>,
 *   },
 * }} Supplier balance repository methods.
 */
export function createSupplierBalanceRepository(store) {
  /**
   * Read all collections needed to compute supplier balances from memory.
   *
   * @returns {{
   *   suppliers: Array<Record<string, unknown>>,
   *   deliveries: Array<Record<string, unknown>>,
   *   deliveryItems: Array<Record<string, unknown>>,
   *   supplierPayments: Array<Record<string, unknown>>,
   *   supplierReturns: Array<Record<string, unknown>>,
   *   products: Array<Record<string, unknown>>,
   * }} Deep copies of the collections required for supplier balance calculations.
   */
  function readBalanceSnapshot() {
    return {
      suppliers: store.read('supplier'),
      deliveries: store.read('delivery'),
      deliveryItems: store.read('delivery_item'),
      supplierPayments: store.read('supplier_payment'),
      supplierReturns: store.read('supplier_return'),
      products: store.read('product'),
    };
  }

  return {
    readBalanceSnapshot,
  };
}
