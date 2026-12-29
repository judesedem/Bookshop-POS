// Purpose: Implement business rules for POS sales (pricing snapshots, stock checks, bill_no, idempotency).
// Runs every check, stock deduction, counter increment, and idempotency lookup inside ONE store.transaction().

import { AppError } from '../errors/AppError.js';
import { detail, errorWithDetails, referenceProblem } from '../errors/fieldErrors.js';
import { createSaleRepository } from '../repositories/sale.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { isSafeTotal } from '../utils/money.js';
import { paginate } from '../utils/pagination.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';

/**
 * Build the sale response: lines with names and totals, the customer name, what is still owed, and
 * whether the sale was voided. unit_cost is left out: it is the shop's buying price and must never
 * reach a customer receipt. Reports read it from the stored sale_item instead.
 *
 * @param {Record<string, unknown>} sale - Stored sale header.
 * @param {Array<Record<string, unknown>>} items - Stored sale items.
 * @param {{
 *   productName: (productId: string) => string | null,
 *   customerName: (customerId: string | null) => string | null,
 *   voidOf: (saleId: string) => Record<string, unknown> | null,
 * }} context - Lookups for names and voids.
 * @returns {Record<string, unknown>} Full sale response object.
 */
function formatSaleResponse(sale, items, context) {
  const lines = items.map((item) => ({
    sale_id: item.sale_id,
    product_id: item.product_id,
    // Why: Old sale items have no stored name, so fall back to the product's current name.
    product_name: item.product_name ?? context.productName(item.product_id),
    quantity: item.quantity,
    unit_price: item.unit_price,
    line_total: item.quantity * item.unit_price,
  }));
  const total = lines.reduce((sum, line) => sum + line.line_total, 0);
  const saleVoid = context.voidOf(sale.sale_id);

  return {
    ...sale,
    customer_name: context.customerName(sale.customer_id),
    lines,
    total,
    // Why: The unpaid part at the time of sale, so the receipt does not make the client subtract.
    balance_due: total - sale.amount_paid,
    voided: saleVoid !== null,
    voided_at: saleVoid?.voided_at ?? null,
  };
}

/**
 * Build name and void lookups from a store or a transaction draft.
 *
 * @param {Record<string, Array<Record<string, unknown>>>} data - Collections (draft or snapshot).
 * @returns {Parameters<typeof formatSaleResponse>[2]} Lookups for formatSaleResponse.
 */
function createFormatContext(data) {
  let productsById = null;
  let customersById = null;
  let voidsBySaleId = null;
  // Why: Built lazily, so a page of new sales (whose items store their own names) never indexes
  // the whole product list.
  return {
    productName(productId) {
      productsById ??= new Map(data.product().map((item) => [item.product_id, item.name]));
      return productsById.get(productId) ?? null;
    },
    customerName(customerId) {
      if (!customerId) {
        return null;
      }
      customersById ??= new Map(data.customer().map((item) => [item.customer_id, item.name]));
      return customersById.get(customerId) ?? null;
    },
    voidOf(saleId) {
      voidsBySaleId ??= new Map(data.sale_void().map((item) => [item.sale_id, item]));
      return voidsBySaleId.get(saleId) ?? null;
    },
  };
}

// Why: The collections a sale reads, so the same code can read a transaction draft or the store.
const SALE_COLLECTIONS = Object.freeze([
  'product',
  'customer',
  'sale',
  'sale_item',
  'customer_payment',
  'sale_return',
  'sale_void',
]);

/**
 * Give a transaction draft one reader function per collection.
 *
 * @param {Record<string, Array<Record<string, unknown>>>} draft - Transaction draft.
 * @returns {Record<string, () => Array<Record<string, unknown>>>} Collection readers.
 */
function draftReaders(draft) {
  return Object.fromEntries(SALE_COLLECTIONS.map((name) => [name, () => draft[name]]));
}

/**
 * Give the store one reader function per collection, reading (cloning) each at most once and only
 * when first needed, so a preview for a cash sale never copies the whole sales history.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {Record<string, () => Array<Record<string, unknown>>>} Collection readers.
 */
function storeReaders(store) {
  const cache = new Map();
  const readOnce = (name) => {
    if (!cache.has(name)) {
      cache.set(name, store.read(name));
    }
    return cache.get(name);
  };
  return Object.fromEntries(SALE_COLLECTIONS.map((name) => [name, () => readOnce(name)]));
}

/**
 * Price and check a sale request against current data without changing anything.
 * Used by both POST /sales (inside the transaction) and POST /sales/preview (on a read snapshot),
 * so a preview can never disagree with the real sale.
 *
 * @param {Record<string, () => Array<Record<string, unknown>>>} data - Collection readers.
 * @param {{
 *   customer_id?: string,
 *   amount_paid?: number,
 *   lines: Array<{ product_id: string, quantity: number }>,
 * }} input - Validated sale request body.
 * @returns {{
 *   lines: Array<Record<string, unknown>>,
 *   lineProblems: import('../errors/AppError.js').ErrorDetail[],
 *   stockProblems: import('../errors/AppError.js').ErrorDetail[],
 *   saleProblems: import('../errors/AppError.js').ErrorDetail[],
 *   total: number,
 *   amountPaid: number,
 *   customer: Record<string, unknown> | null,
 *   credit: { balance_before: number, balance_after: number, credit_limit: number | null, over_limit: boolean } | null,
 * }} Evaluation result.
 */
function evaluateSale(data, { customer_id, amount_paid, lines }) {
  const productsById = new Map(data.product().map((item) => [item.product_id, item]));
  const seenProductIds = new Set();
  const resolved = [];
  const lineProblems = [];
  const stockProblems = [];

  // Why: Check every line and report every bad line at once, so the shopkeeper fixes the whole
  // cart in one go instead of meeting one error per tap on Pay.
  lines.forEach((line, index) => {
    const field = `lines.${index}`;
    if (seenProductIds.has(line.product_id)) {
      lineProblems.push(
        detail(
          `${field}.product_id`,
          'DUPLICATE_LINE',
          `Duplicate product_id "${line.product_id}" in sale lines.`,
          { product_id: line.product_id },
        ),
      );
      return;
    }
    seenProductIds.add(line.product_id);

    const product = productsById.get(line.product_id) ?? null;
    const problem = referenceProblem(product, `${field}.product_id`, 'Product', line.product_id);
    if (problem) {
      lineProblems.push(problem);
      return;
    }
    if (line.quantity > product.quantity) {
      stockProblems.push(
        detail(
          `${field}.quantity`,
          'INSUFFICIENT_STOCK',
          `Insufficient stock for "${product.name}": requested ${line.quantity}, available ${product.quantity}.`,
          { product_id: product.product_id, requested: line.quantity, available: product.quantity },
        ),
      );
    }

    // Why: Copy selling_price, latest_cost and the name onto the sale_item now so later price,
    // cost or name changes never rewrite past receipts or profit history.
    resolved.push({
      product_id: product.product_id,
      product_name: product.name,
      quantity: line.quantity,
      unit_price: product.selling_price,
      unit_cost: product.latest_cost,
      available: product.quantity,
    });
  });

  const total = resolved.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const amountPaid = amount_paid ?? total;
  const saleProblems = [];

  // Why: A total past Number.MAX_SAFE_INTEGER is no longer exact pesewas, which would corrupt
  // the receipt, the customer's balance, and every report that includes this sale.
  if (!isSafeTotal(total)) {
    saleProblems.push(
      detail(
        'lines',
        'TOTAL_TOO_LARGE',
        'Sale total is too large to record exactly. Check the quantities.',
      ),
    );
  }
  if (amountPaid > total) {
    saleProblems.push(
      detail(
        'amount_paid',
        'EXCEEDS_TOTAL',
        `amount_paid (${amountPaid} pesewas) cannot exceed sale total (${total} pesewas).`,
        { total },
      ),
    );
  }
  if (amountPaid < total && !customer_id) {
    saleProblems.push(
      detail(
        'customer_id',
        'REQUIRED_FOR_CREDIT',
        'customer_id is required for a credit sale (when amount_paid is less than total).',
        { total, amount_paid: amountPaid },
      ),
    );
  }

  let customer = null;
  let credit = null;
  if (customer_id !== undefined) {
    customer = data.customer().find((item) => item.customer_id === customer_id) ?? null;
    const problem = referenceProblem(customer, 'customer_id', 'Customer', customer_id);
    if (problem) {
      // Why: An inactive customer is closed to new business, even for cash, so tell the cashier
      // the two ways forward instead of only "inactive".
      saleProblems.push(
        problem.code === 'INACTIVE'
          ? {
              ...problem,
              name: customer.name,
              message: `Customer "${customer.name}" is inactive. Reactivate them, or leave the customer empty to record a walk-in sale.`,
            }
          : problem,
      );
      customer = null;
    }
  }

  // Why: Rule 6 asks the shopkeeper to confirm a credit sale that takes a customer over their
  // limit, so the check runs BEFORE saving, on the balance the sale would leave.
  if (customer && amountPaid < total) {
    const before = computeCustomerBalanceFromData(customer, {
      sales: data.sale(),
      saleItems: data.sale_item(),
      customerPayments: data.customer_payment(),
      saleReturns: data.sale_return(),
    });
    const balanceAfter = before.balance_owed + (total - amountPaid);
    credit = {
      balance_before: before.balance_owed,
      balance_after: balanceAfter,
      credit_limit: before.credit_limit,
      over_limit: before.credit_limit !== null && balanceAfter > before.credit_limit,
    };
  }

  return {
    lines: resolved,
    lineProblems,
    stockProblems,
    saleProblems,
    total,
    amountPaid,
    customer,
    credit,
  };
}

/**
 * Build the credit-limit warning for a customer and an evaluated credit position.
 *
 * @param {Record<string, unknown>} customer - Customer record.
 * @param {{ balance_before: number, balance_after: number, credit_limit: number | null }} credit - Credit check.
 * @returns {Record<string, unknown>} CREDIT_LIMIT_EXCEEDED detail.
 */
function creditLimitDetail(customer, credit) {
  return detail(
    'customer_id',
    'CREDIT_LIMIT_EXCEEDED',
    `Customer "${customer.name}" balance (${credit.balance_after} pesewas) would exceed credit limit (${credit.credit_limit} pesewas).`,
    {
      credit_limit: credit.credit_limit,
      balance_before: credit.balance_before,
      balance_owed: credit.balance_after,
    },
  );
}

/**
 * Sort line items by product_id so two requests with the same items in a different order match.
 *
 * @param {Array<{ product_id: string, quantity: number }>} lines - Line items to normalize.
 * @returns {Array<{ product_id: string, quantity: number }>} Sorted copy of product_id + quantity pairs.
 */
function normalizeLinesForComparison(lines) {
  return lines
    .map((line) => ({ product_id: line.product_id, quantity: line.quantity }))
    .sort((a, b) => a.product_id.localeCompare(b.product_id));
}

/**
 * Check whether an incoming sale payload matches an already-stored sale with the same idempotency key.
 *
 * @param {{
 *   customer_id?: string,
 *   amount_paid?: number,
 *   sold_at?: string,
 *   lines: Array<{ product_id: string, quantity: number }>,
 * }} incoming - Validated incoming request body.
 * @param {Record<string, unknown>} existingSale - Stored sale header.
 * @param {Array<{ product_id: string, quantity: number, unit_price: number }>} existingItems - Stored sale items.
 * @returns {boolean} True when both payloads represent the exact same sale request.
 */
function isMatchingIdempotentPayload(incoming, existingSale, existingItems) {
  const incomingCustomerId = incoming.customer_id ?? null;
  if (incomingCustomerId !== (existingSale.customer_id ?? null)) {
    return false;
  }

  const existingTotal = existingItems.reduce(
    (sum, item) => sum + item.quantity * item.unit_price,
    0,
  );
  const incomingAmountPaid = incoming.amount_paid ?? existingTotal;
  if (incomingAmountPaid !== existingSale.amount_paid) {
    return false;
  }

  if (
    incoming.sold_at !== undefined &&
    normalizeToUtcIso(incoming.sold_at) !== existingSale.sold_at
  ) {
    return false;
  }

  const incomingLines = normalizeLinesForComparison(incoming.lines);
  const storedLines = normalizeLinesForComparison(existingItems);

  if (incomingLines.length !== storedLines.length) {
    return false;
  }

  return incomingLines.every(
    (line, index) =>
      line.product_id === storedLines[index].product_id &&
      line.quantity === storedLines[index].quantity,
  );
}

/**
 * Create the sale service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createSale: (
 *     idempotencyKey: string,
 *     input: {
 *       customer_id?: string,
 *       amount_paid?: number,
 *       sold_at?: string,
 *       lines: Array<{ product_id: string, quantity: number }>,
 *     },
 *   ) => Promise<{ sale: Record<string, unknown>, replayed: boolean }>,
 *   listSales: (filters?: {
 *     customer_id?: string,
 *     bill_no?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getSaleById: (saleId: string) => Record<string, unknown>,
 * }} Sale service methods.
 */
export function createSaleService(store) {
  const saleRepository = createSaleRepository(store);

  /**
   * Record a new sale atomically (or replay the original sale on a matching Idempotency-Key).
   *
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{
   *   customer_id?: string,
   *   amount_paid?: number,
   *   sold_at?: string,
   *   lines: Array<{ product_id: string, quantity: number }>,
   * }} input - Validated sale request body.
   * @returns {Promise<{ sale: Record<string, unknown>, replayed: boolean }>} Sale data and replay flag.
   */
  async function createSale(idempotencyKey, input) {
    const { customer_id, sold_at, confirm_credit_limit } = input;
    const saleId = generateId();
    const soldAt = normalizeToUtcIso(sold_at);

    // Why: Running the idempotency check, stock check, counter increment, stock deduction,
    // and sale insert in ONE transaction guarantees: (1) retries never double-sell,
    // (2) failed sales never waste a bill_no, and (3) stock can never drop below 0.
    return store.transaction((draft) => {
      const readers = draftReaders(draft);
      const existingSale = saleRepository.findSaleByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existingSale) {
        const existingItems = saleRepository.getItemsBySaleIdInDraft(draft, existingSale.sale_id);
        if (!isMatchingIdempotentPayload(input, existingSale, existingItems)) {
          throw errorWithDetails(422, 'UNPROCESSABLE_ENTITY', [
            detail(
              'idempotency-key',
              'IDEMPOTENCY_KEY_REUSED',
              `Idempotency-Key "${idempotencyKey}" was already used with a different sale payload.`,
              {},
              'headers',
            ),
          ]);
        }

        return {
          sale: formatSaleResponse(existingSale, existingItems, createFormatContext(readers)),
          replayed: true,
        };
      }

      const result = evaluateSale(readers, input);

      if (result.lineProblems.length > 0) {
        throw errorWithDetails(400, 'VALIDATION_ERROR', result.lineProblems);
      }
      if (result.stockProblems.length > 0) {
        throw errorWithDetails(409, 'CONFLICT', result.stockProblems);
      }
      if (result.saleProblems.length > 0) {
        throw errorWithDetails(400, 'VALIDATION_ERROR', result.saleProblems);
      }

      // Why: Over the limit needs the shopkeeper's explicit yes (confirm_credit_limit: true),
      // which the front end sends after showing the warning from POST /sales/preview or this 409.
      const warnings = [];
      if (result.credit?.over_limit) {
        const warning = creditLimitDetail(result.customer, result.credit);
        if (!confirm_credit_limit) {
          throw errorWithDetails(409, 'CONFLICT', [warning]);
        }
        warnings.push(warning);
      }

      const billNo = saleRepository.nextBillNumberInDraft(draft);
      const saleItems = result.lines.map((line) => ({
        sale_id: saleId,
        product_id: line.product_id,
        product_name: line.product_name,
        quantity: line.quantity,
        unit_price: line.unit_price,
        unit_cost: line.unit_cost,
      }));

      for (const item of saleItems) {
        saleRepository.decreaseProductStockInDraft(draft, item.product_id, item.quantity);
      }

      const saleRecord = {
        sale_id: saleId,
        bill_no: billNo,
        sold_at: soldAt,
        customer_id: customer_id ?? null,
        amount_paid: result.amountPaid,
        idempotency_key: idempotencyKey,
      };

      saleRepository.insertSale(draft, saleRecord);
      saleRepository.insertSaleItems(draft, saleItems);

      return {
        sale: formatSaleResponse(saleRecord, saleItems, createFormatContext(readers)),
        replayed: false,
        warnings,
      };
    });
  }

  /**
   * Price and check a cart without saving anything, for the Point of Sale screen.
   *
   * @param {{
   *   customer_id?: string,
   *   amount_paid?: number,
   *   confirm_credit_limit?: boolean,
   *   lines: Array<{ product_id: string, quantity: number }>,
   * }} input - Validated sale request body (the same body POST /sales takes).
   * @returns {Record<string, unknown>} Lines, totals, problems, warnings and can_submit.
   */
  function previewSale(input) {
    const readers = storeReaders(store);
    const result = evaluateSale(readers, input);
    const problems = [...result.lineProblems, ...result.stockProblems, ...result.saleProblems];
    const warnings = result.credit?.over_limit
      ? [creditLimitDetail(result.customer, result.credit)]
      : [];
    const needsConfirmation = warnings.length > 0 && !input.confirm_credit_limit;

    return {
      lines: result.lines.map((line) => ({
        product_id: line.product_id,
        product_name: line.product_name,
        quantity: line.quantity,
        unit_price: line.unit_price,
        line_total: line.quantity * line.unit_price,
        available: line.available,
      })),
      total: result.total,
      amount_paid: result.amountPaid,
      balance_due: result.total - result.amountPaid,
      customer: result.customer
        ? {
            customer_id: result.customer.customer_id,
            name: result.customer.name,
            credit_limit: result.customer.credit_limit,
            balance_owed: result.credit?.balance_before ?? null,
            balance_after_sale: result.credit?.balance_after ?? null,
          }
        : null,
      problems,
      warnings,
      needs_confirmation: needsConfirmation,
      // Why: One flag the Pay button can follow: true means POST /sales with this body will succeed
      // (unless stock or prices change in between, which POST /sales checks again).
      can_submit: problems.length === 0 && !needsConfirmation,
    };
  }

  /**
   * List sales newest-first with optional customer_id, bill_no, date filters, and pagination.
   *
   * @param {{
   *   customer_id?: string,
   *   bill_no?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<Record<string, unknown>>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated sales and metadata.
   */
  function listSales(filters = {}) {
    const { customer_id, bill_no, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;
    const normalizedBillNo = bill_no ? bill_no.toLowerCase() : null;

    const allSales = saleRepository.listSales();

    // Why: Filter, sort, and paginate raw sale headers first so we only format lines and
    // compute totals for the sales on the requested page.
    const sorted = allSales
      // Why: Parse each date once here, not twice per comparison inside the sort.
      .map((sale, index) => ({ sale, index, time: toUtcTimestamp(sale.sold_at, 'start') }))
      .filter(({ sale, time }) => {
        if (customer_id && sale.customer_id !== customer_id) {
          return false;
        }
        if (normalizedBillNo && String(sale.bill_no).toLowerCase() !== normalizedBillNo) {
          return false;
        }
        if (fromTime !== null && time < fromTime) {
          return false;
        }
        if (toTime !== null && time > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by sold_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff = b.time - a.time;
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ sale }) => sale);

    const paged = paginate(sorted, { page, limit });
    const pageSaleIds = new Set(paged.data.map((sale) => sale.sale_id));

    const itemsBySale = new Map();
    if (pageSaleIds.size > 0) {
      for (const item of saleRepository.listSaleItems()) {
        if (!pageSaleIds.has(item.sale_id)) {
          continue;
        }
        const bucket = itemsBySale.get(item.sale_id) ?? [];
        bucket.push(item);
        itemsBySale.set(item.sale_id, bucket);
      }
    }

    const context = createFormatContext(storeReaders(store));
    return {
      data: paged.data.map((sale) =>
        formatSaleResponse(sale, itemsBySale.get(sale.sale_id) ?? [], context),
      ),
      meta: paged.meta,
    };
  }

  /**
   * Fetch one sale with its lines and total, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} saleId - Sale UUID.
   * @returns {Record<string, unknown>} Full sale object.
   */
  function getSaleById(saleId) {
    const sale = saleRepository.getSaleById(saleId);
    if (!sale) {
      throw new AppError(404, 'NOT_FOUND', `Sale "${saleId}" not found.`);
    }

    const items = saleRepository.getItemsBySaleId(saleId);
    return formatSaleResponse(sale, items, createFormatContext(storeReaders(store)));
  }

  /**
   * Build printable receipt data for one sale: shop header, customer, lines and totals.
   *
   * @param {string} saleId - Sale UUID.
   * @param {{ name: string, address: string | null, phone: string | null }} shop - Shop details.
   * @returns {Record<string, unknown>} Receipt data, with no buying prices.
   */
  function getReceipt(saleId, shop) {
    const readers = storeReaders(store);
    const sale = getSaleById(saleId);
    const customer = sale.customer_id
      ? (readers.customer().find((item) => item.customer_id === sale.customer_id) ?? null)
      : null;

    // Why: A credit customer's receipt shows what they owe across all sales after this one, which
    // is the number they ask about at the counter.
    const balanceNow = customer
      ? computeCustomerBalanceFromData(customer, {
          sales: readers.sale(),
          saleItems: readers.sale_item(),
          customerPayments: readers.customer_payment(),
          saleReturns: readers.sale_return(),
        }).balance_owed
      : null;

    return {
      shop,
      sale_id: sale.sale_id,
      bill_no: sale.bill_no,
      sold_at: sale.sold_at,
      customer: customer
        ? { name: customer.name, phone: customer.phone, balance_owed: balanceNow }
        : null,
      lines: sale.lines.map(({ product_name, quantity, unit_price, line_total }) => ({
        product_name,
        quantity,
        unit_price,
        line_total,
      })),
      total: sale.total,
      amount_paid: sale.amount_paid,
      balance_due: sale.balance_due,
      voided: sale.voided,
      voided_at: sale.voided_at,
    };
  }

  return {
    createSale,
    previewSale,
    getReceipt,
    listSales,
    getSaleById,
  };
}
