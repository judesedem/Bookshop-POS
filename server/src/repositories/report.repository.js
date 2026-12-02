// Purpose: Provide read-only data access for all reporting endpoints via a single snapshot pass.
// Never calls store.transaction() — every report reads one consistent in-memory snapshot.

/**
 * Create a read-only report repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   readSnapshot: () => {
 *     products: Array<Record<string, unknown>>,
 *     suppliers: Array<Record<string, unknown>>,
 *     customers: Array<Record<string, unknown>>,
 *     deliveries: Array<Record<string, unknown>>,
 *     deliveryItems: Array<Record<string, unknown>>,
 *     supplierPayments: Array<Record<string, unknown>>,
 *     supplierReturns: Array<Record<string, unknown>>,
 *     sales: Array<Record<string, unknown>>,
 *     saleItems: Array<Record<string, unknown>>,
 *     customerPayments: Array<Record<string, unknown>>,
 *     saleReturns: Array<Record<string, unknown>>,
 *   },
 * }} Read-only report repository methods.
 */
export function createReportRepository(store) {
  /**
   * Take one synchronous in-memory snapshot of all collections needed by reports.
   *
   * @returns {{
   *   products: Array<Record<string, unknown>>,
   *   suppliers: Array<Record<string, unknown>>,
   *   customers: Array<Record<string, unknown>>,
   *   deliveries: Array<Record<string, unknown>>,
   *   deliveryItems: Array<Record<string, unknown>>,
   *   supplierPayments: Array<Record<string, unknown>>,
   *   supplierReturns: Array<Record<string, unknown>>,
   *   sales: Array<Record<string, unknown>>,
   *   saleItems: Array<Record<string, unknown>>,
   *   customerPayments: Array<Record<string, unknown>>,
   *   saleReturns: Array<Record<string, unknown>>,
   * }} Deep copies of all collections captured in one consistent pass.
   */
  function readSnapshot() {
    // Why: Reading all collections synchronously in one pass before computing ensures every
    // number in a report (sales, returns, stock, debts) comes from the exact same point in time.
    return {
      products: store.read('product'),
      suppliers: store.read('supplier'),
      customers: store.read('customer'),
      deliveries: store.read('delivery'),
      deliveryItems: store.read('delivery_item'),
      supplierPayments: store.read('supplier_payment'),
      supplierReturns: store.read('supplier_return'),
      sales: store.read('sale'),
      saleItems: store.read('sale_item'),
      customerPayments: store.read('customer_payment'),
      saleReturns: store.read('sale_return'),
    };
  }

  return {
    readSnapshot,
  };
}
