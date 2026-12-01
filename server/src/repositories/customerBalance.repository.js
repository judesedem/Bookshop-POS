// Purpose: Provide read-only data access for computing customer debt balances from the JSON store.
// Reads customers, sales, sale items, and customer payments without business logic.

/**
 * Create a customer balance repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   readBalanceSnapshot: () => {
 *     customers: Array<Record<string, unknown>>,
 *     sales: Array<Record<string, unknown>>,
 *     saleItems: Array<Record<string, unknown>>,
 *     customerPayments: Array<Record<string, unknown>>,
 *   },
 * }} Customer balance repository methods.
 */
export function createCustomerBalanceRepository(store) {
  /**
   * Read all collections needed to compute customer balances from memory.
   *
   * @returns {{
   *   customers: Array<Record<string, unknown>>,
   *   sales: Array<Record<string, unknown>>,
   *   saleItems: Array<Record<string, unknown>>,
   *   customerPayments: Array<Record<string, unknown>>,
   * }} Deep copies of the collections required for customer balance calculations.
   */
  function readBalanceSnapshot() {
    return {
      customers: store.read('customer'),
      sales: store.read('sale'),
      saleItems: store.read('sale_item'),
      customerPayments: store.read('customer_payment'),
      saleReturns: store.read('sale_return'),
    };
  }

  return {
    readBalanceSnapshot,
  };
}
