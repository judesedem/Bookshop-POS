// Purpose: Shape the API's records into what the screens show. The server returns plain records
// (docs/openapi.json); names, balances, stock status, returns and the ledger are joined here.

import { shiftDay, todayKey } from '../lib/format.js';
import { api } from './client.js';

const PAGE_LIMIT = 100;
const PARALLEL_PAGES = 4;

/**
 * Read every page of a list.
 *
 * @param {string} path - List path.
 * @param {Record<string, unknown>} [params] - Filters.
 * @returns {Promise<any[]>} All records.
 */
export async function listAll(path, params = {}) {
  const read = (page) => api.getWithMeta(path, { ...params, page, limit: PAGE_LIMIT });
  const first = await read(1);
  const pageCount = first.meta?.total_pages ?? 1;
  const records = [...first.data];
  for (let page = 2; page <= pageCount; page += PARALLEL_PAGES) {
    const batch = Array.from({ length: Math.min(PARALLEL_PAGES, pageCount - page + 1) }, (_, i) =>
      read(page + i),
    );
    for (const result of await Promise.all(batch)) records.push(...result.data);
  }
  return records;
}

const countOf = async (path, params) =>
  (await api.getWithMeta(path, { ...params, limit: 1 })).meta.total;
const sumBy = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0);
const byName = (a, b) => a.name.localeCompare(b.name);

// ---------------------------------------------------------------- products

// Why: Sale lines carry only the product name, so remember level/brand/variant to tell
// "Mathematics JHS 1" from "Mathematics JHS 2" on receipts without refetching every time.
const productInfo = new Map();

export function stockStatus(product) {
  if (product.quantity <= 0) return 'out_of_stock';
  return product.quantity <= product.low_stock_level ? 'low_stock' : 'in_stock';
}

/**
 * Add display fields to a product.
 *
 * @param {Record<string, any>} product - Product from the API.
 * @param {Map<string, string>} [supplierNames] - Supplier names by ID.
 * @returns {Record<string, any>} Product with variant, supplier_name, stock_status and stock_value.
 */
export function describeProduct(product, supplierNames) {
  const described = {
    ...product,
    variant: product.attributes.map((a) => a.value).join(' · '),
    supplier_name: supplierNames?.get(product.supplier_id) ?? '',
    stock_status: stockStatus(product),
    stock_value: product.quantity * product.latest_cost,
  };
  productInfo.set(product.product_id, {
    detail: product.level_name ?? product.brand_name ?? '',
    variant: described.variant,
  });
  return described;
}

export async function loadProducts(params) {
  const [products, suppliers] = await Promise.all([
    listAll('/products', params),
    listAll('/suppliers'),
  ]);
  const names = new Map(suppliers.map((s) => [s.supplier_id, s.name]));
  return products.map((p) => describeProduct(p, names));
}

async function rememberProducts(ids) {
  const missing = [...new Set(ids)].filter((id) => !productInfo.has(id));
  if (missing.length === 0) return;
  try {
    if (missing.length > 10) (await listAll('/products')).forEach((p) => describeProduct(p));
    else
      (await Promise.all(missing.map((id) => api.get(`/products/${id}`)))).forEach((p) =>
        describeProduct(p),
      );
  } catch {
    // Why: The level or brand is a nicety; a receipt must still open without it.
  }
}

// ---------------------------------------------------------------- publishers

const balanceStatus = (balance) => (balance > 0 ? 'open' : balance < 0 ? 'credit' : 'settled');

/**
 * Suppliers with what the shop owes them and the stock on the shelf.
 *
 * @param {{ active?: boolean }} [params] - Filters.
 * @returns {Promise<any[]>} Suppliers sorted by name.
 */
export async function loadSuppliers(params) {
  const [suppliers, balances, products] = await Promise.all([
    listAll('/suppliers', params),
    listAll('/suppliers/balances'),
    listAll('/products'),
  ]);
  const owed = new Map(balances.map((b) => [b.supplier_id, b.balance_owed]));
  return suppliers
    .map((s) => {
      const own = products.filter((p) => p.supplier_id === s.supplier_id);
      // Why: /suppliers/balances lists only non-zero balances, so a missing one is settled.
      const balance = owed.get(s.supplier_id) ?? 0;
      return {
        ...s,
        balance,
        status: balanceStatus(balance),
        titles: own.filter((p) => p.active).length,
        units_in_stock: sumBy(own, (p) => p.quantity),
        stock_value: sumBy(own, (p) => p.quantity * p.latest_cost),
      };
    })
    .sort(byName);
}

/**
 * Merge deliveries, returns and payments into one ledger with a running balance.
 *
 * @param {{ deliveries: any[], returns: any[], payments: any[] }} records - Supplier records.
 * @param {(productId: string) => string} productName - Product name lookup.
 * @returns {any[]} Entries, oldest first.
 */
export function buildLedger({ deliveries, returns, payments }, productName) {
  const entries = [
    ...deliveries.map((d) => ({
      type: 'delivery',
      id: d.delivery_id,
      date: d.delivered_at,
      description:
        d.lines.length === 1
          ? `${d.lines[0].quantity} × ${productName(d.lines[0].product_id)}`
          : `${d.lines.length} products, ${sumBy(d.lines, (l) => l.quantity)} units`,
      note: null,
      amount: d.total,
    })),
    ...returns.map((r) => ({
      type: 'return',
      id: r.return_id,
      date: r.returned_at,
      description: `${r.quantity} × ${productName(r.product_id)}`,
      note: r.reason,
      amount: -r.total,
    })),
    ...payments.map((p) => ({
      type: 'payment',
      id: p.payment_id,
      date: p.paid_at,
      description: 'Payment to publisher',
      note: p.note,
      amount: -p.amount,
    })),
  ];
  // Why: sort() is stable, so records with the same time stay delivery → return → payment.
  entries.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  let balance = 0;
  return entries.map((entry) => ({ ...entry, balance: (balance += entry.amount) }));
}

export async function loadLedger(supplierId) {
  const own = { supplier_id: supplierId };
  const [supplier, totals, rawProducts, deliveries, returns, payments] = await Promise.all([
    api.get(`/suppliers/${supplierId}`),
    api.get(`/suppliers/${supplierId}/balance`),
    listAll('/products', own),
    listAll('/deliveries', own),
    listAll('/supplier-returns', own),
    listAll('/supplier-payments', own),
  ]);
  const products = rawProducts.map((p) => describeProduct(p));
  const names = new Map(
    products.map((p) => [
      p.product_id,
      [p.name, p.level_name ?? p.brand_name].filter(Boolean).join(', '),
    ]),
  );
  const entries = buildLedger(
    { deliveries, returns, payments },
    (id) => names.get(id) ?? 'Product',
  );
  return {
    supplier: {
      ...supplier,
      balance: totals.balance_owed,
      status: balanceStatus(totals.balance_owed),
      delivered_value: totals.total_delivered,
      returned_value: totals.total_returned,
      paid_value: totals.total_paid,
      units_in_stock: sumBy(products, (p) => p.quantity),
      stock_value: sumBy(products, (p) => p.stock_value),
      last_activity_at: entries.at(-1)?.date ?? null,
    },
    products,
    entries,
  };
}

export async function loadSupplierActivity(from) {
  const [returns, payments, deliveries] = await Promise.all([
    countOf('/supplier-returns', { from }),
    countOf('/supplier-payments', { from }),
    countOf('/deliveries', { from }),
  ]);
  return { returns, changes: returns + payments + deliveries };
}

// ---------------------------------------------------------------- customers

export async function loadCustomers(params) {
  const [customers, balances] = await Promise.all([
    listAll('/customers', params),
    listAll('/customers/balances'),
  ]);
  const owed = new Map(balances.map((b) => [b.customer_id, b.balance_owed]));
  return customers.map((c) => ({ ...c, balance: owed.get(c.customer_id) ?? 0 })).sort(byName);
}

// ---------------------------------------------------------------- sales

/**
 * Add units, refunds and a status to a sale.
 *
 * @param {Record<string, any>} sale - Sale from the API.
 * @param {any[]} returns - Its return lines. Voiding a sale adds one per remaining item (kind "void"),
 *   next to the void record that sets sale.voided.
 * @returns {Record<string, any>} Sale with units, refunded, net_total and status.
 */
export function summariseSale(sale, returns) {
  const units = sumBy(sale.lines, (l) => l.quantity);
  const returnedUnits = sumBy(returns, (r) => r.quantity);
  const refunded = sumBy(returns, (r) => r.refund_total);
  const status = sale.voided
    ? 'voided'
    : returnedUnits === 0
      ? 'completed'
      : returnedUnits >= units
        ? 'returned'
        : 'partially_returned';
  return { ...sale, units, refunded, net_total: sale.total - refunded, status };
}

export async function loadSales(params) {
  const { data, meta } = await api.getWithMeta('/sales', params);
  if (data.length === 0) return { items: [], meta };
  // Why: A return always happens on or after its sale, so start from the oldest sale on this page.
  const oldest = data.reduce((min, s) => (s.sold_at < min ? s.sold_at : min), data[0].sold_at);
  const returns = await listAll('/sale-returns', {
    from: oldest.slice(0, 10),
    customer_id: params?.customer_id,
  });
  const bySale = groupBySale(returns);
  return { items: data.map((s) => summariseSale(s, bySale.get(s.sale_id) ?? [])), meta };
}

function groupBySale(returns) {
  const groups = new Map();
  for (const r of returns) groups.set(r.sale_id, [...(groups.get(r.sale_id) ?? []), r]);
  return groups;
}

export async function loadSale(saleId) {
  const [sale, returns, receipt] = await Promise.all([
    api.get(`/sales/${saleId}`),
    listAll('/sale-returns', { sale_id: saleId }),
    api.get(`/sales/${saleId}/receipt`),
  ]);
  await rememberProducts(sale.lines.map((l) => l.product_id));
  const names = new Map(sale.lines.map((l) => [l.product_id, l.product_name]));
  return {
    ...summariseSale(sale, returns),
    items: sale.lines.map((line) => {
      const returned = sumBy(
        returns.filter((r) => r.product_id === line.product_id),
        (r) => r.quantity,
      );
      return {
        ...line,
        ...(productInfo.get(line.product_id) ?? { detail: '', variant: '' }),
        returned_quantity: returned,
        returnable_quantity: line.quantity - returned,
      };
    }),
    returns: returns.map((r) => ({ ...r, product_name: names.get(r.product_id) ?? 'Product' })),
    shop: receipt.shop,
    customer_balance: receipt.customer?.balance_owed ?? null,
  };
}

/**
 * Shop name, address and phone. They are set in the server's environment and only sent with
 * receipts, so read them from the newest one.
 *
 * @returns {Promise<{ name: string, address: string | null, phone: string | null } | null>} Shop, or null before the first sale.
 */
export async function loadShop() {
  const [latest] = await api.get('/sales', { limit: 1 });
  return latest ? (await api.get(`/sales/${latest.sale_id}/receipt`)).shop : null;
}

// ---------------------------------------------------------------- dashboard and reports

const toDaily = (buckets) =>
  buckets.map((b) => ({
    day: b.period,
    revenue: b.net_sales,
    profit: b.gross_profit,
    transactions: b.bills,
  }));

export async function loadDashboard() {
  const to = todayKey();
  const [summary, week, stock, debts, low, sales] = await Promise.all([
    api.get('/reports/dashboard'),
    api.get('/reports/sales-summary', { from: shiftDay(to, -6), to, group_by: 'day' }),
    api.get('/reports/stock-value'),
    api.get('/reports/debts'),
    api.get('/reports/low-stock', { limit: 6 }),
    loadSales({ limit: 6 }),
  ]);
  await rememberProducts(low.map((p) => p.product_id));
  return {
    today: { revenue: summary.today.net_sales, transactions: summary.today.bills },
    stock: {
      units: stock.total_units,
      titles: stock.product_count,
      attention: summary.low_stock_count,
    },
    publisher_balances: debts.suppliers.total_owed,
    publishers_owed: debts.suppliers.count,
    week_revenue: week.totals.net_sales,
    sales_trend: toDaily(week.buckets),
    low_stock_items: low.map((p) => {
      const info = productInfo.get(p.product_id);
      return {
        ...p,
        level_name: info?.detail,
        variant: info?.variant,
        stock_status: stockStatus(p),
      };
    }),
    recent_sales: sales.items,
  };
}

export async function loadSalesStats() {
  const today = todayKey();
  const from = `${today.slice(0, 7)}-01`;
  const [summary, returns, adjustments] = await Promise.all([
    api.get('/reports/dashboard'),
    // Why: The list also holds the lines of voided sales, which are not customer returns.
    listAll('/sale-returns', { from }).then((list) => list.filter((r) => r.kind !== 'void').length),
    countOf('/stock-adjustments', { from }),
  ]);
  const { bills, net_sales: revenue } = summary.today;
  return {
    receipts: bills,
    revenue,
    average: bills > 0 ? Math.round(revenue / bills) : 0,
    corrections: returns + adjustments,
  };
}

/**
 * Total product results by a key such as category or publisher.
 *
 * @param {any[]} rows - Product results.
 * @param {(row: any) => { key: string, label: string }} group - Group of a row.
 * @returns {any[]} Groups, highest revenue first.
 */
export function breakdown(rows, group) {
  const groups = new Map();
  for (const row of rows) {
    const { key, label } = group(row);
    const total = groups.get(key) ?? { key, label, units: 0, revenue: 0, profit: 0 };
    total.units += row.units;
    total.revenue += row.revenue;
    total.profit += row.profit;
    groups.set(key, total);
  }
  return [...groups.values()].sort((a, b) => b.revenue - a.revenue);
}

export async function loadReport({ from, to }) {
  const [summary, sold, products, adjustments] = await Promise.all([
    api.get('/reports/sales-summary', { from, to, group_by: 'day' }),
    listAll('/reports/top-products', { from, to, sort_by: 'quantity' }),
    loadProducts(),
    listAll('/stock-adjustments', { from, to }),
  ]);
  const byId = new Map(products.map((p) => [p.product_id, p]));
  const rows = sold
    .filter((r) => r.quantity_sold !== 0 || r.revenue !== 0)
    .map((r) => {
      const p = byId.get(r.product_id);
      return {
        ...r,
        units: r.quantity_sold,
        type: p?.type,
        supplier_id: p?.supplier_id,
        supplier_name: p?.supplier_name,
        detail: p?.level_name ?? p?.brand_name,
        variant: p?.variant,
      };
    });
  const { totals } = summary;
  const active = products.filter((p) => p.active);
  return {
    from,
    to,
    totals: {
      ...totals,
      revenue: totals.net_sales,
      transactions: totals.bills,
      average_sale: totals.bills > 0 ? Math.round(totals.net_sales / totals.bills) : 0,
      margin:
        totals.net_sales > 0 ? Math.round((totals.gross_profit / totals.net_sales) * 1000) / 10 : 0,
      units_sold: sumBy(rows, (r) => r.units),
      written_off: sumBy(adjustments, (a) => Math.max(0, -a.quantity) * a.unit_cost),
    },
    daily: toDaily(summary.buckets),
    top_products: rows.slice(0, 10),
    by_category: breakdown(rows, (r) =>
      r.type === 'book'
        ? { key: 'book', label: 'Textbooks' }
        : { key: 'stationery', label: 'Stationery' },
    ),
    by_supplier: breakdown(rows, (r) => ({
      key: r.supplier_id ?? 'unknown',
      label: r.supplier_name || 'Unknown',
    })),
    stock: {
      value_at_cost: sumBy(active, (p) => p.stock_value),
      value_at_price: sumBy(active, (p) => p.quantity * p.selling_price),
      units: sumBy(active, (p) => p.quantity),
      low_stock: active.filter((p) => p.stock_status === 'low_stock').length,
      out_of_stock: active.filter((p) => p.stock_status === 'out_of_stock').length,
    },
  };
}
