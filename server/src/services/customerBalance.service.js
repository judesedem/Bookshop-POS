// Purpose: Compute customer debt balances on demand from sales and customer payments.
// Keeps the balance formula in one reusable pure function shared by payments, sales warnings, and reports.

import { AppError } from '../errors/AppError.js';
import { createCustomerBalanceRepository } from '../repositories/customerBalance.repository.js';
import { paginate } from '../utils/pagination.js';
import { matchesNameOrPhone } from './masterData.js';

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
  // Why: For one customer, narrow to their own records first, so the calculator indexes only those.
  const sales = data.sales.filter((sale) => sale.customer_id === customer.customer_id);
  const saleIds = new Set(sales.map((sale) => sale.sale_id));
  return createCustomerBalanceCalculator({
    sales,
    saleItems: data.saleItems.filter((item) => saleIds.has(item.sale_id)),
    customerPayments: data.customerPayments.filter(
      (payment) => payment.customer_id === customer.customer_id,
    ),
    saleReturns: (data.saleReturns ?? []).filter((record) => saleIds.has(record.sale_id)),
  })(customer);
}

/**
 * Index the data once and return a function that computes any customer's balance from it.
 * Use this when computing many balances from the same data (lists, reports): each balance then
 * costs only that customer's own records instead of a pass over every sale line.
 *
 * @param {Parameters<typeof computeCustomerBalanceFromData>[1]} data - Collection arrays.
 * @returns {(customer: { customer_id: string, credit_limit?: number | null }) => ReturnType<typeof computeCustomerBalanceFromData>} Balance calculator.
 */
export function createCustomerBalanceCalculator(data) {
  const saleTotalsById = new Map();
  for (const item of data.saleItems) {
    saleTotalsById.set(
      item.sale_id,
      (saleTotalsById.get(item.sale_id) ?? 0) + item.quantity * item.unit_price,
    );
  }

  // Why: Fully paid sales have (saleTotal - amount_paid) === 0, so summing (saleTotal - amount_paid)
  // across the customer's sales naturally counts only the unpaid credit portion.
  const creditSalesByCustomer = new Map();
  const customerBySaleId = new Map();
  for (const sale of data.sales) {
    if (sale.customer_id === null || sale.customer_id === undefined) {
      continue;
    }
    customerBySaleId.set(sale.sale_id, sale.customer_id);
    const unpaid = (saleTotalsById.get(sale.sale_id) ?? 0) - sale.amount_paid;
    creditSalesByCustomer.set(
      sale.customer_id,
      (creditSalesByCustomer.get(sale.customer_id) ?? 0) + unpaid,
    );
  }

  const paidByCustomer = new Map();
  for (const payment of data.customerPayments) {
    paidByCustomer.set(
      payment.customer_id,
      (paidByCustomer.get(payment.customer_id) ?? 0) + payment.amount,
    );
  }

  // Why: Each sale_return stores credit_applied (the portion of the refund that reduced this
  // customer's debt at return time, capped so balance_owed never goes below 0).
  const creditReturnsByCustomer = new Map();
  for (const record of data.saleReturns ?? []) {
    const customerId = customerBySaleId.get(record.sale_id);
    if (customerId !== undefined) {
      creditReturnsByCustomer.set(
        customerId,
        (creditReturnsByCustomer.get(customerId) ?? 0) + (record.credit_applied ?? 0),
      );
    }
  }

  return (customer) => {
    const customerId = customer.customer_id;
    const totalCreditSales = creditSalesByCustomer.get(customerId) ?? 0;
    const totalPaid = paidByCustomer.get(customerId) ?? 0;
    const balanceOwed =
      totalCreditSales - totalPaid - (creditReturnsByCustomer.get(customerId) ?? 0);
    // Why: Explicit null/undefined check so credit_limit === 0 means "no credit allowed"
    // (any balance > 0 is over_limit), while null/undefined means "no limit".
    const creditLimit =
      customer.credit_limit === null || customer.credit_limit === undefined
        ? null
        : customer.credit_limit;

    return {
      customer_id: customerId,
      total_credit_sales: totalCreditSales,
      total_paid: totalPaid,
      balance_owed: balanceOwed,
      credit_limit: creditLimit,
      over_limit: creditLimit !== null && balanceOwed > creditLimit,
    };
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
  function listCustomerBalances({ q, active, page, limit } = {}) {
    const snapshot = balanceRepository.readBalanceSnapshot();
    const balanceOf = createCustomerBalanceCalculator(snapshot);

    // Why: Include inactive customers too so any unpaid debt stays visible until collected;
    // expose active so the UI can mark deactivated customers clearly.
    const balances = snapshot.customers
      .filter((record) => active === undefined || record.active === active)
      .filter((record) => q === undefined || matchesNameOrPhone(record, q))
      .map((customer) => ({
        ...balanceOf(customer),
        name: customer.name,
        phone: customer.phone ?? null,
        active: customer.active,
      }))
      .filter((balance) => balance.balance_owed !== 0)
      .sort((a, b) => b.balance_owed - a.balance_owed);
    return paginate(balances, { page, limit });
  }

  return {
    getCustomerBalance,
    listCustomerBalances,
  };
}
