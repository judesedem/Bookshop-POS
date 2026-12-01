// Purpose: Compute supplier debt balances on demand from deliveries, payments, and returns.
// Keeps balance calculation in one reusable place so payments and future reports share the exact formula.

import { AppError } from '../errors/AppError.js';
import { createSupplierBalanceRepository } from '../repositories/supplierBalance.repository.js';

/**
 * Calculate one supplier's balance from raw collection arrays (works on both store snapshots and drafts).
 *
 * @param {string} supplierId - Supplier UUID.
 * @param {{
 *   deliveries: Array<{ delivery_id: string, supplier_id: string }>,
 *   deliveryItems: Array<{ delivery_id: string, quantity: number, unit_cost: number }>,
 *   supplierPayments: Array<{ supplier_id: string, amount: number }>,
 *   supplierReturns: Array<{ product_id: string, quantity: number, unit_cost: number }>,
 *   products: Array<{ product_id: string, supplier_id: string }>,
 * }} data - Collection arrays from either store.read() or a transaction draft.
 * @returns {{
 *   supplier_id: string,
 *   total_delivered: number,
 *   total_paid: number,
 *   total_returned: number,
 *   balance_owed: number,
 * }} Calculated balance breakdown in integer pesewas.
 */
export function computeSupplierBalanceFromData(supplierId, data) {
  const supplierDeliveryIds = new Set(
    data.deliveries
      .filter((delivery) => delivery.supplier_id === supplierId)
      .map((delivery) => delivery.delivery_id),
  );

  const totalDelivered = data.deliveryItems
    .filter((item) => supplierDeliveryIds.has(item.delivery_id))
    .reduce((sum, item) => sum + item.quantity * item.unit_cost, 0);

  const totalPaid = data.supplierPayments
    .filter((payment) => payment.supplier_id === supplierId)
    .reduce((sum, payment) => sum + payment.amount, 0);

  // Why: Per docs/data-model.md, supplier_return links to product_id and gets its supplier
  // from product.supplier_id, so we match returns through the supplier's products.
  const supplierProductIds = new Set(
    data.products
      .filter((product) => product.supplier_id === supplierId)
      .map((product) => product.product_id),
  );

  const totalReturned = data.supplierReturns
    .filter((record) => supplierProductIds.has(record.product_id))
    .reduce((sum, record) => sum + record.quantity * record.unit_cost, 0);

  return {
    supplier_id: supplierId,
    total_delivered: totalDelivered,
    total_paid: totalPaid,
    total_returned: totalReturned,
    balance_owed: totalDelivered - totalPaid - totalReturned,
  };
}

/**
 * Create the supplier balance service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   getSupplierBalance: (supplierId: string) => {
 *     supplier_id: string,
 *     total_delivered: number,
 *     total_paid: number,
 *     total_returned: number,
 *     balance_owed: number,
 *   },
 *   listSupplierBalances: () => Array<{
 *     supplier_id: string,
 *     total_delivered: number,
 *     total_paid: number,
 *     total_returned: number,
 *     balance_owed: number,
 *   }>,
 * }} Supplier balance service methods.
 */
export function createSupplierBalanceService(store) {
  const balanceRepository = createSupplierBalanceRepository(store);

  /**
   * Compute the current balance breakdown for a single supplier, or throw 404 if unknown.
   *
   * @param {string} supplierId - Supplier UUID.
   * @returns {{
   *   supplier_id: string,
   *   total_delivered: number,
   *   total_paid: number,
   *   total_returned: number,
   *   balance_owed: number,
   * }} Balance breakdown in integer pesewas.
   */
  function getSupplierBalance(supplierId) {
    const snapshot = balanceRepository.readBalanceSnapshot();
    const supplier = snapshot.suppliers.find((s) => s.supplier_id === supplierId);

    if (!supplier) {
      throw new AppError(404, 'NOT_FOUND', `Supplier "${supplierId}" not found.`);
    }

    return computeSupplierBalanceFromData(supplierId, snapshot);
  }

  /**
   * List balances for every supplier (active or inactive) with a non-zero balance, sorted highest owed first.
   *
   * @returns {Array<{
   *   supplier_id: string,
   *   active: boolean,
   *   total_delivered: number,
   *   total_paid: number,
   *   total_returned: number,
   *   balance_owed: number,
   * }>} Non-zero supplier balances sorted descending by balance_owed.
   */
  function listSupplierBalances() {
    const snapshot = balanceRepository.readBalanceSnapshot();

    // Why: Include inactive suppliers too so any unpaid debt stays visible on the debts screen
    // until settled; expose active so the UI can mark deactivated suppliers clearly.
    return snapshot.suppliers
      .map((supplier) => ({
        ...computeSupplierBalanceFromData(supplier.supplier_id, snapshot),
        active: supplier.active,
      }))
      .filter((balance) => balance.balance_owed !== 0)
      .sort((a, b) => b.balance_owed - a.balance_owed);
  }

  return {
    getSupplierBalance,
    listSupplierBalances,
  };
}
