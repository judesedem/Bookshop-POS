// Purpose: Implement business rules for supplier deliveries (stock in and latest_cost updates).
// Every delivery runs inside one store.transaction() so all checks, stock updates, and inserts are atomic.

import { AppError } from '../errors/AppError.js';
import { createDeliveryRepository } from '../repositories/delivery.repository.js';
import { generateId } from '../utils/id.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Compute the total cost of a delivery's lines in integer pesewas.
 *
 * @param {Array<{ quantity: number, unit_cost: number }>} lines - Delivery line items.
 * @returns {number} Total cost in whole pesewas.
 */
function computeDeliveryTotal(lines) {
  return lines.reduce((sum, line) => sum + line.quantity * line.unit_cost, 0);
}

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
 * Normalize an optional delivered_at input into a UTC ISO string.
 *
 * @param {string | undefined} rawDate - Optional ISO date or datetime from the request.
 * @returns {string} UTC ISO datetime string.
 */
function normalizeDeliveredAt(rawDate) {
  if (!rawDate) {
    return new Date().toISOString();
  }
  return new Date(toUtcTimestamp(rawDate, 'start')).toISOString();
}

/**
 * Attach lines and server-computed total to a delivery header record.
 *
 * @param {{ delivery_id: string, supplier_id: string, delivered_at: string }} delivery - Delivery header.
 * @param {Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>} lines - Items.
 * @returns {{
 *   delivery_id: string,
 *   supplier_id: string,
 *   delivered_at: string,
 *   lines: Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
 *   total: number,
 * }} Full delivery view.
 */
function formatDeliveryResponse(delivery, lines) {
  return {
    ...delivery,
    lines,
    total: computeDeliveryTotal(lines),
  };
}

/**
 * Create the delivery service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createDelivery: (input: {
 *     supplier_id: string,
 *     delivered_at?: string,
 *     lines: Array<{ product_id: string, quantity: number, unit_cost: number }>,
 *   }) => Promise<{
 *     delivery_id: string,
 *     supplier_id: string,
 *     delivered_at: string,
 *     lines: Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
 *     total: number,
 *   }>,
 *   listDeliveries: (filters?: {
 *     supplier_id?: string,
 *     from?: string,
 *     to?: string,
 *     page?: number,
 *     limit?: number,
 *   }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getDeliveryById: (deliveryId: string) => Record<string, unknown>,
 * }} Delivery service methods.
 */
export function createDeliveryService(store) {
  const deliveryRepository = createDeliveryRepository(store);

  /**
   * Record a new supplier delivery atomically, updating product stock and latest_cost.
   *
   * @param {{
   *   supplier_id: string,
   *   delivered_at?: string,
   *   lines: Array<{ product_id: string, quantity: number, unit_cost: number }>,
   * }} input - Validated delivery payload.
   * @returns {Promise<{
   *   delivery_id: string,
   *   supplier_id: string,
   *   delivered_at: string,
   *   lines: Array<{ delivery_id: string, product_id: string, quantity: number, unit_cost: number }>,
   *   total: number,
   * }>} Saved delivery with lines and server-computed total in pesewas.
   */
  async function createDelivery({ supplier_id, delivered_at, lines }) {
    const deliveryId = generateId();
    const deliveredAt = normalizeDeliveredAt(delivered_at);

    // Why: Every check, stock increase, latest_cost update, and insert runs inside ONE
    // transaction so if any product is missing or inactive, nothing is written to memory or disk.
    return store.transaction((draft) => {
      const supplier = deliveryRepository.getSupplierInDraft(draft, supplier_id);
      if (!supplier) {
        throw new AppError(400, 'VALIDATION_ERROR', `Supplier "${supplier_id}" does not exist.`);
      }
      if (!supplier.active) {
        throw new AppError(400, 'VALIDATION_ERROR', `Supplier "${supplier_id}" is inactive.`);
      }

      const seenProductIds = new Set();

      // Why: Validate all lines BEFORE mutating any product in the draft so duplicate lines,
      // missing/inactive products, or supplier mismatches fail cleanly.
      for (const line of lines) {
        if (seenProductIds.has(line.product_id)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `Duplicate product_id "${line.product_id}" in delivery lines.`,
          );
        }
        seenProductIds.add(line.product_id);

        const product = deliveryRepository.getProductInDraft(draft, line.product_id);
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
        // Why: Data model Rule 3 requires every product in a delivery to belong to that supplier.
        if (product.supplier_id !== supplier_id) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `Product "${line.product_id}" does not belong to supplier "${supplier_id}".`,
          );
        }
      }

      const deliveryRecord = {
        delivery_id: deliveryId,
        supplier_id,
        delivered_at: deliveredAt,
      };

      const itemRecords = lines.map((line) => ({
        delivery_id: deliveryId,
        product_id: line.product_id,
        quantity: line.quantity,
        unit_cost: line.unit_cost,
      }));

      // Why: Under the Latest cost rule (docs/data-model.md), each delivery increases stock
      // by line.quantity and replaces product.latest_cost with line.unit_cost.
      for (const item of itemRecords) {
        deliveryRepository.updateProductStockAndCost(
          draft,
          item.product_id,
          item.quantity,
          item.unit_cost,
        );
      }

      deliveryRepository.insertDelivery(draft, deliveryRecord);
      deliveryRepository.insertDeliveryItems(draft, itemRecords);

      return formatDeliveryResponse(deliveryRecord, itemRecords);
    });
  }

  /**
   * List deliveries newest-first with optional supplier/date filters and pagination.
   *
   * @param {{
   *   supplier_id?: string,
   *   from?: string,
   *   to?: string,
   *   page?: number,
   *   limit?: number,
   * }} [filters={}] - Validated query parameters.
   * @returns {{
   *   data: Array<Record<string, unknown>>,
   *   meta: { page: number, limit: number, total: number, total_pages: number },
   * }} Paginated deliveries and metadata.
   */
  function listDeliveries(filters = {}) {
    const { supplier_id, from, to, page = 1, limit = 20 } = filters;
    const fromTime = from ? toUtcTimestamp(from, 'start') : null;
    const toTime = to ? toUtcTimestamp(to, 'end') : null;

    const allDeliveries = deliveryRepository.listDeliveries();
    const allItems = deliveryRepository.listDeliveryItems();

    // Group items by delivery_id once so building the list stays O(N) instead of nested scans.
    const itemsByDelivery = new Map();
    for (const item of allItems) {
      const bucket = itemsByDelivery.get(item.delivery_id) ?? [];
      bucket.push(item);
      itemsByDelivery.set(item.delivery_id, bucket);
    }

    const filtered = allDeliveries
      .map((delivery, index) => ({ delivery, index }))
      .filter(({ delivery }) => {
        if (supplier_id && delivery.supplier_id !== supplier_id) {
          return false;
        }
        const deliveredTime = toUtcTimestamp(delivery.delivered_at, 'start');
        if (fromTime !== null && deliveredTime < fromTime) {
          return false;
        }
        if (toTime !== null && deliveredTime > toTime) {
          return false;
        }
        return true;
      })
      // Why: Sort newest first by delivered_at, breaking exact timestamp ties by insertion order.
      .sort((a, b) => {
        const diff =
          toUtcTimestamp(b.delivery.delivered_at, 'start') -
          toUtcTimestamp(a.delivery.delivered_at, 'start');
        return diff !== 0 ? diff : b.index - a.index;
      })
      .map(({ delivery }) =>
        formatDeliveryResponse(delivery, itemsByDelivery.get(delivery.delivery_id) ?? []),
      );

    const total = filtered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const pagedData = filtered.slice(offset, offset + limit);

    return {
      data: pagedData,
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    };
  }

  /**
   * Fetch one delivery with its lines and total, or throw 404 NOT_FOUND if missing.
   *
   * @param {string} deliveryId - Delivery UUID.
   * @returns {Record<string, unknown>} Delivery with lines and total.
   */
  function getDeliveryById(deliveryId) {
    const delivery = deliveryRepository.getDeliveryById(deliveryId);
    if (!delivery) {
      throw new AppError(404, 'NOT_FOUND', `Delivery "${deliveryId}" not found.`);
    }

    const lines = deliveryRepository.getItemsByDeliveryId(deliveryId);
    return formatDeliveryResponse(delivery, lines);
  }

  return {
    createDelivery,
    listDeliveries,
    getDeliveryById,
  };
}
