// Purpose: Implement business rules for POS sales (pricing snapshots, stock checks, bill_no, idempotency).
// Runs every check, stock deduction, counter increment, and idempotency lookup inside ONE store.transaction().

import { AppError } from '../errors/AppError.js';
import { createSaleRepository } from '../repositories/sale.repository.js';
import { generateId } from '../utils/id.js';
import { computeCustomerBalanceFromData } from './customerBalance.service.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convert an ISO date or UTC datetime string to a comparable UTC timestamp in milliseconds.
 *
 * @param {string} isoString - ISO date (YYYY-MM-DD) or full ISO datetime string.
 * @param {'start' | 'end'} [boundary='start'] - For date-only strings, use start or end of UTC day.
 * @returns {number} Milliseconds since Unix epoch.
 */
function toUtcTimestamp(isoString, boundary = 'start') {
  if (DATE_ONLY_PATTERN.test(isoString)) {
    const suffix = boundary === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return Date.parse(`${isoString}${suffix}`);
  }
  return Date.parse(isoString);
}

/**
 * Normalize an optional sold_at input into a UTC ISO string (defaulting to now).
 *
 * @param {string | undefined} rawDate - Optional ISO date or datetime from the request.
 * @returns {string} UTC ISO datetime string.
 */
function normalizeSoldAt(rawDate) {
  if (!rawDate) {
    return new Date().toISOString();
  }
  return new Date(toUtcTimestamp(rawDate, 'start')).toISOString();
}

/**
 * Attach line_total to each sale item and compute the bill total in integer pesewas.
 *
 * @param {Record<string, unknown>} sale - Stored sale header.
 * @param {Array<{ sale_id: string, product_id: string, quantity: number, unit_price: number, unit_cost: number }>} items - Stored lines.
 * @returns {Record<string, unknown>} Full sale response object.
 */
function formatSaleResponse(sale, items) {
  const lines = items.map((item) => ({
    ...item,
    line_total: item.quantity * item.unit_price,
  }));
  const total = lines.reduce((sum, line) => sum + line.line_total, 0);

  return {
    ...sale,
    lines,
    total,
  };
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
    normalizeSoldAt(incoming.sold_at) !== existingSale.sold_at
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
    const { customer_id, amount_paid, sold_at, lines } = input;
    const saleId = generateId();
    const soldAt = normalizeSoldAt(sold_at);

    // Why: Running the idempotency check, stock check, counter increment, stock deduction,
    // and sale insert in ONE transaction guarantees: (1) retries never double-sell,
    // (2) failed sales never waste a bill_no, and (3) stock can never drop below 0.
    return store.transaction((draft) => {
      const existingSale = saleRepository.findSaleByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existingSale) {
        const existingItems = saleRepository.getItemsBySaleIdInDraft(draft, existingSale.sale_id);
        if (!isMatchingIdempotentPayload(input, existingSale, existingItems)) {
          throw new AppError(
            422,
            'UNPROCESSABLE_ENTITY',
            `Idempotency-Key "${idempotencyKey}" was already used with a different sale payload.`,
          );
        }

        return {
          sale: formatSaleResponse(existingSale, existingItems),
          replayed: true,
        };
      }

      const seenProductIds = new Set();
      const resolvedLines = [];

      // Why: Validate every line before mutating anything so duplicate lines, inactive
      // products, or over-stock lines fail cleanly without touching stock or counters.
      for (const line of lines) {
        if (seenProductIds.has(line.product_id)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `Duplicate product_id "${line.product_id}" in sale lines.`,
          );
        }
        seenProductIds.add(line.product_id);

        const product = saleRepository.getProductInDraft(draft, line.product_id);
        if (!product) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `Product "${line.product_id}" does not exist.`,
          );
        }
        if (!product.active) {
          throw new AppError(400, 'VALIDATION_ERROR', `Product "${line.product_id}" is inactive.`);
        }
        if (line.quantity > product.quantity) {
          throw new AppError(
            409,
            'CONFLICT',
            `Insufficient stock for "${product.name}": requested ${line.quantity}, available ${product.quantity}.`,
          );
        }

        // Why: Copy selling_price and latest_cost onto the sale_item now so future price
        // or delivery cost changes never rewrite past receipts or profit history.
        resolvedLines.push({
          sale_id: saleId,
          product_id: line.product_id,
          quantity: line.quantity,
          unit_price: product.selling_price,
          unit_cost: product.latest_cost,
        });
      }

      const total = resolvedLines.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      const effectiveAmountPaid = amount_paid ?? total;

      if (effectiveAmountPaid > total) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `amount_paid (${effectiveAmountPaid} pesewas) cannot exceed sale total (${total} pesewas).`,
        );
      }

      if (effectiveAmountPaid < total && !customer_id) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'customer_id is required for a credit sale (when amount_paid is less than total).',
        );
      }

      let customer = null;
      if (customer_id !== undefined) {
        customer = saleRepository.getCustomerInDraft(draft, customer_id);
        if (!customer) {
          throw new AppError(400, 'VALIDATION_ERROR', `Customer "${customer_id}" does not exist.`);
        }
        if (!customer.active) {
          throw new AppError(400, 'VALIDATION_ERROR', `Customer "${customer_id}" is inactive.`);
        }
      }

      const billNo = saleRepository.nextBillNumberInDraft(draft);

      for (const item of resolvedLines) {
        saleRepository.decreaseProductStockInDraft(draft, item.product_id, item.quantity);
      }

      const saleRecord = {
        sale_id: saleId,
        bill_no: billNo,
        sold_at: soldAt,
        customer_id: customer_id ?? null,
        amount_paid: effectiveAmountPaid,
        idempotency_key: idempotencyKey,
      };

      saleRepository.insertSale(draft, saleRecord);
      saleRepository.insertSaleItems(draft, resolvedLines);

      // Why: Credit limit is a non-blocking warning (Rule 6). Use explicit null/undefined checks
      // so credit_limit === 0 warns on any credit balance > 0, while null/undefined never warns.
      const warnings = [];
      if (
        effectiveAmountPaid < total &&
        customer &&
        customer.credit_limit !== null &&
        customer.credit_limit !== undefined
      ) {
        const postSaleBalance = computeCustomerBalanceFromData(customer, {
          sales: draft.sale,
          saleItems: draft.sale_item,
          customerPayments: draft.customer_payment,
          saleReturns: draft.sale_return,
        });

        if (postSaleBalance.over_limit) {
          warnings.push({
            code: 'CREDIT_LIMIT_EXCEEDED',
            message: `Customer "${customer.name}" balance (${postSaleBalance.balance_owed} pesewas) exceeds credit limit (${postSaleBalance.credit_limit} pesewas).`,
            credit_limit: postSaleBalance.credit_limit,
            balance_owed: postSaleBalance.balance_owed,
          });
        }
      }

      return {
        sale: formatSaleResponse(saleRecord, resolvedLines),
        replayed: false,
        warnings,
      };
    });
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
    const allItems = saleRepository.listSaleItems();

    const itemsBySale = new Map();
    for (const item of allItems) {
      const bucket = itemsBySale.get(item.sale_id) ?? [];
      bucket.push(item);
      itemsBySale.set(item.sale_id, bucket);
    }

    const filtered = allSales
      .map((sale, index) => ({ sale, index }))
      .filter(({ sale }) => {
        if (customer_id && sale.customer_id !== customer_id) {
          return false;
        }
        if (normalizedBillNo && String(sale.bill_no).toLowerCase() !== normalizedBillNo) {
          return false;
        }
        const soldTime = toUtcTimestamp(sale.sold_at, 'start');
        if (fromTime !== null && soldTime < fromTime) {
          return false;
        }
        if (toTime !== null && soldTime > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by sold_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.sale.sold_at, 'start') - toUtcTimestamp(a.sale.sold_at, 'start');
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ sale }) => formatSaleResponse(sale, itemsBySale.get(sale.sale_id) ?? []));

    const total = filtered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    const offset = (page - 1) * limit;

    return {
      data: filtered.slice(offset, offset + limit),
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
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
    return formatSaleResponse(sale, items);
  }

  return {
    createSale,
    listSales,
    getSaleById,
  };
}
