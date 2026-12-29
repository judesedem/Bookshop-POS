// Purpose: Implement pure read-only report calculations and the report service wrapper.
// Reuses existing supplier/customer balance helpers and single-pass Map lookups with integer pesewas only.

import { createReportRepository } from '../repositories/report.repository.js';
import {
  listUtcPeriods,
  toUtcDayString,
  toUtcMonthString,
  toUtcTimestamp,
} from '../utils/dates.js';
import { paginate } from '../utils/pagination.js';
import { createCustomerBalanceCalculator } from './customerBalance.service.js';
import { createSupplierBalanceCalculator } from './supplierBalance.service.js';

/**
 * Create a zeroed metrics object for a sales summary bucket or totals.
 *
 * @returns {{
 *   bills: number,
 *   gross_sales: number,
 *   returns_total: number,
 *   voids_total: number,
 *   net_sales: number,
 *   cost_of_goods: number,
 *   gross_profit: number,
 *   cash_from_sales: number,
 *   customer_payments_received: number,
 *   cash_refunded: number,
 *   net_cash_in: number,
 *   supplier_payments_made: number,
 * }} Zero-initialized summary metrics in integer pesewas.
 */
function createEmptySummaryMetrics() {
  return {
    bills: 0,
    gross_sales: 0,
    returns_total: 0,
    voids_total: 0,
    net_sales: 0,
    cost_of_goods: 0,
    gross_profit: 0,
    cash_from_sales: 0,
    customer_payments_received: 0,
    cash_refunded: 0,
    net_cash_in: 0,
    supplier_payments_made: 0,
  };
}

/**
 * Build lookup Maps for sale_item rows in a single linear pass.
 *
 * @param {Array<{ sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>} saleItems - All sale items.
 * @returns {{
 *   itemsBySaleId: Map<string, Array<{ sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>>,
 *   itemByLineKey: Map<string, { sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>,
 * }} Lookup maps keyed by sale_id and by "sale_id:product_id".
 */
function indexSaleItems(saleItems) {
  const itemsBySaleId = new Map();
  const itemByLineKey = new Map();

  for (const item of saleItems) {
    const list = itemsBySaleId.get(item.sale_id);
    if (list) {
      list.push(item);
    } else {
      itemsBySaleId.set(item.sale_id, [item]);
    }
    itemByLineKey.set(`${item.sale_id}:${item.product_id}`, item);
  }

  return { itemsBySaleId, itemByLineKey };
}

/**
 * Compute sales summary totals and gap-free day/month buckets over a UTC period.
 *
 * @param {{
 *   sales: Array<{ sale_id: string, sold_at: string, amount_paid: number }>,
 *   saleItems: Array<{ sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>,
 *   saleReturns: Array<{ sale_id: string, product_id: string, quantity: number, refund_total: number, cash_refunded: number, returned_at: string }>,
 *   customerPayments: Array<{ amount: number, paid_at: string }>,
 *   supplierPayments: Array<{ amount: number, paid_at: string }>,
 * }} snapshot - Consistent read-only data snapshot.
 * @param {{ from: string, to: string, group_by?: 'day' | 'month' }} options - Period options.
 * @returns {{
 *   from: string,
 *   to: string,
 *   group_by: 'day' | 'month',
 *   totals: ReturnType<typeof createEmptySummaryMetrics>,
 *   buckets: Array<{ period: string } & ReturnType<typeof createEmptySummaryMetrics>>,
 * }} Sales summary report.
 */
export function computeSalesSummary(snapshot, { from, to, group_by = 'day' }) {
  const fromMs = toUtcTimestamp(from, 'start');
  const toMs = toUtcTimestamp(to, 'end');
  const toPeriodKey = group_by === 'month' ? toUtcMonthString : toUtcDayString;

  // Why: Pre-populate every day or month in the range with zeros so front-end charts never have gaps.
  const periods = listUtcPeriods(fromMs, toMs, group_by);
  const bucketsByPeriod = new Map(
    periods.map((period) => [period, { period, ...createEmptySummaryMetrics() }]),
  );

  const { itemsBySaleId, itemByLineKey } = indexSaleItems(snapshot.saleItems);

  for (const sale of snapshot.sales) {
    const soldMs = toUtcTimestamp(sale.sold_at, 'start');
    if (soldMs < fromMs || soldMs > toMs) {
      continue;
    }

    const bucket = bucketsByPeriod.get(toPeriodKey(soldMs));
    if (!bucket) {
      continue;
    }

    bucket.bills += 1;
    bucket.cash_from_sales += sale.amount_paid;

    const items = itemsBySaleId.get(sale.sale_id) ?? [];
    for (const item of items) {
      bucket.gross_sales += item.quantity * item.unit_price;
      bucket.cost_of_goods += item.quantity * item.unit_cost;
    }
  }

  for (const record of snapshot.saleReturns) {
    const returnedMs = toUtcTimestamp(record.returned_at, 'start');
    if (returnedMs < fromMs || returnedMs > toMs) {
      continue;
    }

    const bucket = bucketsByPeriod.get(toPeriodKey(returnedMs));
    if (!bucket) {
      continue;
    }

    // Why: A void undoes a sale rung up by mistake, so it is reported apart from real customer
    // returns. Both still reduce net sales and cost of goods, and both pay cash back.
    if (record.kind === 'void') {
      bucket.voids_total += record.refund_total;
    } else {
      bucket.returns_total += record.refund_total;
    }
    bucket.cash_refunded += record.cash_refunded;

    // Why: Subtract returned cost using the ORIGINAL sale_item.unit_cost snapshot, never
    // the product's current latest_cost, so profit matches the cost at the time of sale.
    const originalItem = itemByLineKey.get(`${record.sale_id}:${record.product_id}`);
    if (originalItem) {
      bucket.cost_of_goods -= record.quantity * originalItem.unit_cost;
    }
  }

  for (const payment of snapshot.customerPayments) {
    const paidMs = toUtcTimestamp(payment.paid_at, 'start');
    if (paidMs < fromMs || paidMs > toMs) {
      continue;
    }
    const bucket = bucketsByPeriod.get(toPeriodKey(paidMs));
    if (bucket) {
      bucket.customer_payments_received += payment.amount;
    }
  }

  for (const payment of snapshot.supplierPayments) {
    const paidMs = toUtcTimestamp(payment.paid_at, 'start');
    if (paidMs < fromMs || paidMs > toMs) {
      continue;
    }
    const bucket = bucketsByPeriod.get(toPeriodKey(paidMs));
    if (bucket) {
      bucket.supplier_payments_made += payment.amount;
    }
  }

  const totals = createEmptySummaryMetrics();
  const buckets = [];

  for (const bucket of bucketsByPeriod.values()) {
    bucket.net_sales = bucket.gross_sales - bucket.returns_total - bucket.voids_total;
    bucket.gross_profit = bucket.net_sales - bucket.cost_of_goods;
    bucket.net_cash_in =
      bucket.cash_from_sales + bucket.customer_payments_received - bucket.cash_refunded;

    totals.bills += bucket.bills;
    totals.gross_sales += bucket.gross_sales;
    totals.returns_total += bucket.returns_total;
    totals.voids_total += bucket.voids_total;
    totals.net_sales += bucket.net_sales;
    totals.cost_of_goods += bucket.cost_of_goods;
    totals.gross_profit += bucket.gross_profit;
    totals.cash_from_sales += bucket.cash_from_sales;
    totals.customer_payments_received += bucket.customer_payments_received;
    totals.cash_refunded += bucket.cash_refunded;
    totals.net_cash_in += bucket.net_cash_in;
    totals.supplier_payments_made += bucket.supplier_payments_made;

    buckets.push(bucket);
  }

  return {
    from,
    to,
    group_by,
    totals,
    buckets,
  };
}

/**
 * Compute top-performing products net of returns over a UTC period.
 *
 * @param {{
 *   products: Array<{ product_id: string, name: string }>,
 *   sales: Array<{ sale_id: string, sold_at: string }>,
 *   saleItems: Array<{ sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>,
 *   saleReturns: Array<{ sale_id: string, product_id: string, quantity: number, refund_total: number, returned_at: string }>,
 * }} snapshot - Consistent read-only data snapshot.
 * @param {{ from: string, to: string, limit?: number, sort_by?: 'quantity' | 'revenue' | 'profit' }} options - Query options.
 * @returns {Array<{ product_id: string, name: string, quantity_sold: number, revenue: number, cost: number, profit: number }>}
 */
export function computeTopProducts(
  snapshot,
  { from, to, page = 1, limit = 10, sort_by = 'quantity' },
) {
  const fromMs = toUtcTimestamp(from, 'start');
  const toMs = toUtcTimestamp(to, 'end');

  const productNameById = new Map(snapshot.products.map((p) => [p.product_id, p.name]));
  const { itemsBySaleId, itemByLineKey } = indexSaleItems(snapshot.saleItems);
  const statsByProduct = new Map();

  /**
   * Retrieve or initialize the accumulator for one product_id.
   *
   * @param {string} productId - Product UUID.
   * @returns {{ product_id: string, name: string, quantity_sold: number, revenue: number, cost: number, profit: number }}
   */
  function getOrCreateStats(productId) {
    let entry = statsByProduct.get(productId);
    if (!entry) {
      entry = {
        product_id: productId,
        name: productNameById.get(productId) ?? '',
        quantity_sold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      statsByProduct.set(productId, entry);
    }
    return entry;
  }

  for (const sale of snapshot.sales) {
    const soldMs = toUtcTimestamp(sale.sold_at, 'start');
    if (soldMs < fromMs || soldMs > toMs) {
      continue;
    }

    const items = itemsBySaleId.get(sale.sale_id) ?? [];
    for (const item of items) {
      const entry = getOrCreateStats(item.product_id);
      entry.quantity_sold += item.quantity;
      entry.revenue += item.quantity * item.unit_price;
      entry.cost += item.quantity * item.unit_cost;
    }
  }

  for (const record of snapshot.saleReturns) {
    const returnedMs = toUtcTimestamp(record.returned_at, 'start');
    if (returnedMs < fromMs || returnedMs > toMs) {
      continue;
    }

    const entry = getOrCreateStats(record.product_id);
    entry.quantity_sold -= record.quantity;
    entry.revenue -= record.refund_total;

    const originalItem = itemByLineKey.get(`${record.sale_id}:${record.product_id}`);
    if (originalItem) {
      entry.cost -= record.quantity * originalItem.unit_cost;
    }
  }

  const sortField =
    sort_by === 'quantity' ? 'quantity_sold' : sort_by === 'revenue' ? 'revenue' : 'profit';

  const ranked = Array.from(statsByProduct.values()).map((entry) => ({
    ...entry,
    profit: entry.revenue - entry.cost,
  }));

  // Why: Break ties by name then product_id so report ordering is always deterministic.
  ranked.sort((a, b) => {
    const metricDiff = b[sortField] - a[sortField];
    if (metricDiff !== 0) {
      return metricDiff;
    }
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return a.product_id.localeCompare(b.product_id);
  });

  // Why: Page 1 with the default limit is the classic "top 10"; later pages continue the ranking.
  return paginate(ranked, { page, limit });
}

/**
 * Compute total units, total stock value (quantity * latest_cost), and active product count.
 *
 * @param {{ products: Array<{ active: boolean, quantity: number, latest_cost: number }> }} snapshot - Data snapshot.
 * @returns {{ total_units: number, total_stock_value: number, product_count: number }} Stock valuation summary.
 */
export function computeStockValue(snapshot) {
  let totalUnits = 0;
  let totalStockValue = 0;
  let productCount = 0;

  for (const product of snapshot.products) {
    if (!product.active) {
      continue;
    }
    productCount += 1;
    totalUnits += product.quantity;
    totalStockValue += product.quantity * product.latest_cost;
  }

  return {
    total_units: totalUnits,
    total_stock_value: totalStockValue,
    product_count: productCount,
  };
}

/**
 * Compute paginated list of active low-stock products (quantity <= low_stock_level).
 *
 * @param {{
 *   products: Array<{ product_id: string, name: string, quantity: number, low_stock_level: number, supplier_id: string, active: boolean }>,
 * }} snapshot - Data snapshot.
 * @param {{ page?: number, limit?: number }} [options={}] - Pagination options.
 * @returns {{
 *   data: Array<{ product_id: string, name: string, quantity: number, low_stock_level: number, supplier_id: string }>,
 *   meta: { page: number, limit: number, total: number, total_pages: number },
 * }} Paginated low-stock products.
 */
export function computeLowStock(snapshot, { page = 1, limit = 20 } = {}) {
  const lowStock = snapshot.products
    .filter((product) => product.active && product.quantity <= product.low_stock_level)
    .sort((a, b) => {
      const qtyDiff = a.quantity - b.quantity;
      if (qtyDiff !== 0) {
        return qtyDiff;
      }
      const nameDiff = a.name.localeCompare(b.name);
      if (nameDiff !== 0) {
        return nameDiff;
      }
      return a.product_id.localeCompare(b.product_id);
    });

  // Why: Paginate raw product records before shaping response objects so we only format the current page.
  const paged = paginate(lowStock, { page, limit });

  return {
    data: paged.data.map((product) => ({
      product_id: product.product_id,
      name: product.name,
      quantity: product.quantity,
      low_stock_level: product.low_stock_level,
      supplier_id: product.supplier_id,
    })),
    meta: paged.meta,
  };
}

/**
 * Compute aggregate supplier and customer debts by reusing the shared balance functions.
 *
 * @param {{
 *   suppliers: Array<{ supplier_id: string }>,
 *   customers: Array<{ customer_id: string, credit_limit?: number | null }>,
 *   deliveries: Array<Record<string, unknown>>,
 *   deliveryItems: Array<Record<string, unknown>>,
 *   supplierPayments: Array<Record<string, unknown>>,
 *   supplierReturns: Array<Record<string, unknown>>,
 *   products: Array<Record<string, unknown>>,
 *   sales: Array<Record<string, unknown>>,
 *   saleItems: Array<Record<string, unknown>>,
 *   customerPayments: Array<Record<string, unknown>>,
 *   saleReturns: Array<Record<string, unknown>>,
 * }} snapshot - Consistent read-only data snapshot.
 * @returns {{
 *   suppliers: { total_owed: number, count: number },
 *   customers: { total_owed: number, count: number },
 * }} Aggregate positive debt totals and debtor counts (active and inactive).
 */
export function computeDebts(snapshot) {
  let suppliersTotalOwed = 0;
  let suppliersCount = 0;

  // Why: Reuse the supplier balance calculator so supplier debt is defined in exactly one place.
  // Only positive balances are summed (a negative balance means the supplier owes us credit).
  const supplierBalanceOf = createSupplierBalanceCalculator(snapshot);
  for (const supplier of snapshot.suppliers) {
    const balance = supplierBalanceOf(supplier.supplier_id);
    if (balance.balance_owed > 0) {
      suppliersTotalOwed += balance.balance_owed;
      suppliersCount += 1;
    }
  }

  let customersTotalOwed = 0;
  let customersCount = 0;

  // Why: Reuse the customer balance calculator so customer debt is defined in exactly one place,
  // including inactive customers who still owe money.
  const customerBalanceOf = createCustomerBalanceCalculator(snapshot);
  for (const customer of snapshot.customers) {
    const balance = customerBalanceOf(customer);
    if (balance.balance_owed > 0) {
      customersTotalOwed += balance.balance_owed;
      customersCount += 1;
    }
  }

  return {
    suppliers: {
      total_owed: suppliersTotalOwed,
      count: suppliersCount,
    },
    customers: {
      total_owed: customersTotalOwed,
      count: customersCount,
    },
  };
}

/**
 * Compute the home-screen dashboard summary by composing the other report functions.
 *
 * @param {ReturnType<ReturnType<typeof createReportRepository>['readSnapshot']>} snapshot - Data snapshot.
 * @param {string} [todayDate] - Current UTC date ("YYYY-MM-DD"), injectable for deterministic unit tests.
 * @returns {{
 *   today: { date: string, bills: number, net_sales: number, gross_profit: number, net_cash_in: number },
 *   low_stock_count: number,
 *   stock_value: { total_units: number, total_stock_value: number },
 *   debts: { suppliers_total_owed: number, customers_total_owed: number },
 * }} Dashboard overview numbers.
 */
export function computeDashboard(snapshot, todayDate = toUtcDayString(Date.now())) {
  const todaySummary = computeSalesSummary(snapshot, {
    from: todayDate,
    to: todayDate,
    group_by: 'day',
  });
  const lowStock = computeLowStock(snapshot, { page: 1, limit: 1 });
  const stockValue = computeStockValue(snapshot);
  const debts = computeDebts(snapshot);

  return {
    today: {
      date: todayDate,
      bills: todaySummary.totals.bills,
      net_sales: todaySummary.totals.net_sales,
      gross_profit: todaySummary.totals.gross_profit,
      net_cash_in: todaySummary.totals.net_cash_in,
    },
    low_stock_count: lowStock.meta.total,
    stock_value: {
      total_units: stockValue.total_units,
      total_stock_value: stockValue.total_stock_value,
    },
    debts: {
      suppliers_total_owed: debts.suppliers.total_owed,
      customers_total_owed: debts.customers.total_owed,
    },
  };
}

/**
 * Create the read-only report service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   getSalesSummary: (query: { from: string, to: string, group_by: 'day' | 'month' }) => ReturnType<typeof computeSalesSummary>,
 *   getTopProducts: (query: { from: string, to: string, page: number, limit: number, sort_by: 'quantity' | 'revenue' | 'profit' }) => ReturnType<typeof computeTopProducts>,
 *   getStockValue: () => ReturnType<typeof computeStockValue>,
 *   getLowStock: (query: { page: number, limit: number }) => ReturnType<typeof computeLowStock>,
 *   getDebts: () => ReturnType<typeof computeDebts>,
 *   getDashboard: () => ReturnType<typeof computeDashboard>,
 * }} Report service methods.
 */
export function createReportService(store) {
  const reportRepository = createReportRepository(store);

  return {
    getSalesSummary(query) {
      const snapshot = reportRepository.readSnapshot();
      return computeSalesSummary(snapshot, query);
    },
    getTopProducts(query) {
      const snapshot = reportRepository.readSnapshot();
      return computeTopProducts(snapshot, query);
    },
    getStockValue() {
      const snapshot = reportRepository.readSnapshot();
      return computeStockValue(snapshot);
    },
    getLowStock(query) {
      const snapshot = reportRepository.readSnapshot();
      return computeLowStock(snapshot, query);
    },
    getDebts() {
      const snapshot = reportRepository.readSnapshot();
      return computeDebts(snapshot);
    },
    getDashboard() {
      const snapshot = reportRepository.readSnapshot();
      return computeDashboard(snapshot);
    },
  };
}
