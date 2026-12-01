// Purpose: Compute customer debt balances on demand from sales and customer payments.
// Keeps the balance formula in one reusable pure function shared by payments, sales warnings, and reports.

import { AppError } from '../errors/AppError.js';
import { createCustomerBalanceRepository } from '../repositories/customerBalance.repository.js';

/**
 * Calculate one customer's balance from raw collection arrays (works on both store snapshots and drafts).
 *
 * @param {{ customer_id: string, credit_limit?: number | null }} customer - Customer record.
 * @param {{
 *   sales: Array<{ sale_id: string, customer_id: string | null, amount_paid: number }>,
 *   saleItems: Array<{ sale_id: string, quantity: number, unit_price: number }>,
 *   customerPayments: Array<{ customer_id: string, amount: number }>,
 * }} data - Collection arrays from either store.read() or a transaction draft.
 * @returns {{
 *   customer_id: string,
 *   total_credit_sales: number,
 *   total_paid: number,
 *   balance_owed: number,
 *   credit_limit: number | null,
 *   over_limit: boolean,
 * }} Calculated customer balance breakdown in integer pesewas.
 */
export function computeCustomerBalanceFromData(customer, data) {
  const customerId = customer.customer_id;

  const saleTotalsById = new Map();
  for (const item of data.saleItems) {
    const prev = saleTotalsById.get(item.sale_id) ?? 0;
    saleTotalsById.set(item.sale_id, prev + item.quantity * item.unit_price);
  }

  // Why: Fully paid sales have (saleTotal - amount_paid) === 0, so summing (saleTotal - amount_paid)
  // across the customer's sales naturally counts only the unpaid credit portion.
  const customerSales = data.sales.filter((sale) => sale.customer_id === customerId);
  const customerSaleIds = new Set(customerSales.map((sale) => sale.sale_id));

  const totalCreditSales = customerSales.reduce((sum, sale) => {
    const saleTotal = saleTotalsById.get(sale.sale_id) ?? 0;
    return sum + (saleTotal - sale.amount_paid);
  }, 0);

  const totalPaid = data.customerPayments
    .filter((payment) => payment.customer_id === customerId)
    .reduce((sum, payment) => sum + payment.amount, 0);

  // Why: Each sale_return stores credit_applied (the portion of the refund that reduced this
  // customer's debt at return time, capped so balance_owed never goes below 0).
  const totalCreditReturns = (data.saleReturns ?? [])
    .filter((record) => customerSaleIds.has(record.sale_id))
    .reduce((sum, record) => sum + (record.credit_applied ?? 0), 0);

  const balanceOwed = totalCreditSales - totalPaid - totalCreditReturns;
  // Why: Explicit null/undefined check so credit_limit === 0 means "no credit allowed"
  // (any balance > 0 is over_limit), while null/undefined means "no limit".
  const creditLimit =
    customer.credit_limit === null || customer.credit_limit === undefined
      ? null
      : customer.credit_limit;
  const overLimit = creditLimit !== null && balanceOwed > creditLimit;

  return {
    customer_id: customerId,
    total_credit_sales: totalCreditSales,
    total_paid: totalPaid,
    balance_owed: balanceOwed,
    credit_limit: creditLimit,
    over_limit: overLimit,
  };
}

/**
 * Create the customer balance service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   getCustomerBalance: (customerId: string) => {
 *     customer_id: string,
 *     total_credit_sales: number,
 *     total_paid: number,
 *     balance_owed: number,
 *     credit_limit: number | null,
 *     over_limit: boolean,
 *   },
 *   listCustomerBalances: () => Array<{
 *     customer_id: string,
 *     active: boolean,
 *     total_credit_sales: number,
 *     total_paid: number,
 *     balance_owed: number,
 *     credit_limit: number | null,
 *     over_limit: boolean,
 *   }>,
 * }} Customer balance service methods.
 */
export function createCustomerBalanceService(store) {
  const balanceRepository = createCustomerBalanceRepository(store);

  /**
   * Compute the current balance breakdown for one customer, or throw 404 if unknown.
   *
   * @param {string} customerId - Customer UUID.
   * @returns {{
   *   customer_id: string,
   *   total_credit_sales: number,
   *   total_paid: number,
   *   balance_owed: number,
   *   credit_limit: number | null,
   *   over_limit: boolean,
   * }} Balance breakdown in integer pesewas.
   */
  function getCustomerBalance(customerId) {
    const snapshot = balanceRepository.readBalanceSnapshot();
    const customer = snapshot.customers.find((c) => c.customer_id === customerId);

    if (!customer) {
      throw new AppError(404, 'NOT_FOUND', `Customer "${customerId}" not found.`);
    }

    return computeCustomerBalanceFromData(customer, snapshot);
  }

  /**
   * List balances for every customer (active or inactive) with a non-zero balance, sorted highest owed first.
   *
   * @returns {Array<{
   *   customer_id: string,
   *   active: boolean,
   *   total_credit_sales: number,
   *   total_paid: number,
   *   balance_owed: number,
   *   credit_limit: number | null,
   *   over_limit: boolean,
   * }>} Non-zero customer balances sorted descending by balance_owed.
   */
  function listCustomerBalances() {
    const snapshot = balanceRepository.readBalanceSnapshot();

    // Why: Include inactive customers too so any unpaid debt stays visible until collected;
    // expose active so the UI can mark deactivated customers clearly.
    return snapshot.customers
      .map((customer) => ({
        ...computeCustomerBalanceFromData(customer, snapshot),
        active: customer.active,
      }))
      .filter((balance) => balance.balance_owed !== 0)
      .sort((a, b) => b.balance_owed - a.balance_owed);
  }

  return {
    getCustomerBalance,
    listCustomerBalances,
  };
}
