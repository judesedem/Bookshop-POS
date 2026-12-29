// Purpose: Compute supplier debt balances on demand from deliveries, payments, and returns.
// Keeps balance calculation in one reusable place so payments and future reports share the exact formula.

import { AppError } from '../errors/AppError.js';
import { createSupplierBalanceRepository } from '../repositories/supplierBalance.repository.js';
import { paginate } from '../utils/pagination.js';
import { matchesNameOrPhone } from './masterData.js';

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
  // Why: For one supplier, narrow to their own records first, so the calculator indexes only those.
  const deliveries = data.deliveries.filter((delivery) => delivery.supplier_id === supplierId);
  const deliveryIds = new Set(deliveries.map((delivery) => delivery.delivery_id));
  const products = data.products.filter((product) => product.supplier_id === supplierId);
  const productIds = new Set(products.map((product) => product.product_id));
  return createSupplierBalanceCalculator({
    deliveries,
    deliveryItems: data.deliveryItems.filter((item) => deliveryIds.has(item.delivery_id)),
    supplierPayments: data.supplierPayments.filter((payment) => payment.supplier_id === supplierId),
    supplierReturns: data.supplierReturns.filter((record) => productIds.has(record.product_id)),
    products,
  })(supplierId);
}

/**
 * Index the data once and return a function that computes any supplier's balance from it.
 * Use this when computing many balances from the same data (lists, reports).
 *
 * @param {Parameters<typeof computeSupplierBalanceFromData>[1]} data - Collection arrays.
 * @returns {(supplierId: string) => ReturnType<typeof computeSupplierBalanceFromData>} Balance calculator.
 */
export function createSupplierBalanceCalculator(data) {
  const add = (map, key, amount) => map.set(key, (map.get(key) ?? 0) + amount);

  const supplierByDeliveryId = new Map(
    data.deliveries.map((delivery) => [delivery.delivery_id, delivery.supplier_id]),
  );
  const deliveredBySupplier = new Map();
  for (const item of data.deliveryItems) {
    const supplierId = supplierByDeliveryId.get(item.delivery_id);
    if (supplierId !== undefined) {
      add(deliveredBySupplier, supplierId, item.quantity * item.unit_cost);
    }
  }

  const paidBySupplier = new Map();
  for (const payment of data.supplierPayments) {
    add(paidBySupplier, payment.supplier_id, payment.amount);
  }

  // Why: Per docs/data-model.md, supplier_return links to product_id and gets its supplier
  // from product.supplier_id, so we match returns through the supplier's products.
  const supplierByProductId = new Map(
    data.products.map((product) => [product.product_id, product.supplier_id]),
  );
  const returnedBySupplier = new Map();
  for (const record of data.supplierReturns) {
    const supplierId = supplierByProductId.get(record.product_id);
    if (supplierId !== undefined) {
      add(returnedBySupplier, supplierId, record.quantity * record.unit_cost);
    }
  }

  return (supplierId) => {
    const totalDelivered = deliveredBySupplier.get(supplierId) ?? 0;
    const totalPaid = paidBySupplier.get(supplierId) ?? 0;
    const totalReturned = returnedBySupplier.get(supplierId) ?? 0;
    return {
      supplier_id: supplierId,
      total_delivered: totalDelivered,
      total_paid: totalPaid,
      total_returned: totalReturned,
      balance_owed: totalDelivered - totalPaid - totalReturned,
    };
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
  function listSupplierBalances({ q, active, page, limit } = {}) {
    const snapshot = balanceRepository.readBalanceSnapshot();
    const balanceOf = createSupplierBalanceCalculator(snapshot);

    // Why: Include inactive suppliers too so any unpaid debt stays visible on the debts screen
    // until settled; expose active so the UI can mark deactivated suppliers clearly.
    const balances = snapshot.suppliers
      .filter((record) => active === undefined || record.active === active)
      .filter((record) => q === undefined || matchesNameOrPhone(record, q))
      .map((supplier) => ({
        ...balanceOf(supplier.supplier_id),
        name: supplier.name,
        phone: supplier.phone ?? null,
        active: supplier.active,
      }))
      .filter((balance) => balance.balance_owed !== 0)
      .sort((a, b) => b.balance_owed - a.balance_owed);
    return paginate(balances, { page, limit });
  }

  return {
    getSupplierBalance,
    listSupplierBalances,
  };
}
