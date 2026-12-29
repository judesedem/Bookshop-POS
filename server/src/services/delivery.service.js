// Purpose: Implement business rules for supplier deliveries (stock in and latest_cost updates).
// Every delivery runs inside one store.transaction() so all checks, stock updates, and inserts are atomic.

import { AppError } from '../errors/AppError.js';
import { createDeliveryRepository } from '../repositories/delivery.repository.js';
import { normalizeToUtcIso, toUtcTimestamp } from '../utils/dates.js';
import { generateId } from '../utils/id.js';
import { isSafeTotal } from '../utils/money.js';
import { paginate } from '../utils/pagination.js';
import { assertSameIdempotentRequest, isSameOptionalDate } from './idempotency.js';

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
 * Check whether incoming delivery lines match stored delivery items, ignoring line order.
 *
 * @param {Array<{ product_id: string, quantity: number, unit_cost: number }>} incoming - Request lines.
 * @param {Array<{ product_id: string, quantity: number, unit_cost: number }>} stored - Stored items.
 * @returns {boolean} True when both contain the same product, quantity, and unit_cost on every line.
 */
function isSameDeliveryLines(incoming, stored) {
  const toKey = (line) => `${line.product_id}:${line.quantity}:${line.unit_cost}`;
  const incomingKeys = incoming.map(toKey).sort();
  const storedKeys = stored.map(toKey).sort();
  return (
    incomingKeys.length === storedKeys.length &&
    incomingKeys.every((key, index) => key === storedKeys[index])
  );
}

/**
 * Create the delivery service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   createDelivery: (
 *     idempotencyKey: string,
 *     input: {
 *     supplier_id: string,
 *     delivered_at?: string,
 *     lines: Array<{ product_id: string, quantity: number, unit_cost: number }>,
 *   }) => Promise<{ record: Record<string, unknown>, replayed: boolean }>,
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
   * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
   * @param {{
   *   supplier_id: string,
   *   delivered_at?: string,
   *   lines: Array<{ product_id: string, quantity: number, unit_cost: number }>,
   * }} input - Validated delivery payload.
   * @returns {Promise<{ record: Record<string, unknown>, replayed: boolean }>} Saved record, or the
   *   original record when a matching Idempotency-Key is replayed.
   */
  async function createDelivery(idempotencyKey, { supplier_id, delivered_at, lines }) {
    const deliveryId = generateId();
    const deliveredAt = normalizeToUtcIso(delivered_at);

    // Why: Every check, stock increase, latest_cost update, and insert runs inside ONE
    // transaction so if any product is missing or inactive, nothing is written to memory or disk.
    return store.transaction((draft) => {
      // Why: Check the Idempotency-Key first so a retried delivery replays the original instead of
      // adding the same stock and supplier debt a second time.
      const existing = deliveryRepository.findByIdempotencyKeyInDraft(draft, idempotencyKey);
      if (existing) {
        const existingItems = deliveryRepository.getItemsByDeliveryIdInDraft(
          draft,
          existing.delivery_id,
        );
        assertSameIdempotentRequest(
          idempotencyKey,
          existing.supplier_id === supplier_id &&
            isSameOptionalDate(delivered_at, existing.delivered_at) &&
            isSameDeliveryLines(lines, existingItems),
        );
        return { record: formatDeliveryResponse(existing, existingItems), replayed: true };
      }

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

        // Why: Stock value (quantity × latest_cost) must stay an exact integer, so refuse a line
        // that would push this product's stock value past Number.MAX_SAFE_INTEGER.
        if (!isSafeTotal((product.quantity + line.quantity) * line.unit_cost)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `Line for product "${line.product_id}" would make its stock value too large to record exactly.`,
          );
        }
      }

      // Why: Many maximum-size lines could add up past Number.MAX_SAFE_INTEGER, after which the
      // delivery total and the supplier's debt would no longer be exact pesewas.
      if (!isSafeTotal(computeDeliveryTotal(lines))) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Delivery total is too large to record exactly. Check the quantities and unit costs.',
        );
      }

      const deliveryRecord = {
        delivery_id: deliveryId,
        supplier_id,
        delivered_at: deliveredAt,
        idempotency_key: idempotencyKey,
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

      return { record: formatDeliveryResponse(deliveryRecord, itemRecords), replayed: false };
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

    // Why: Filter, sort, and paginate raw delivery headers first so we only load items and
    // compute totals for the deliveries actually returned on this page.
    const sorted = allDeliveries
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
      .map(({ delivery }) => delivery);

    const paged = paginate(sorted, { page, limit });
    const pageDeliveryIds = new Set(paged.data.map((delivery) => delivery.delivery_id));

    const itemsByDelivery = new Map();
    if (pageDeliveryIds.size > 0) {
      for (const item of deliveryRepository.listDeliveryItems()) {
        if (!pageDeliveryIds.has(item.delivery_id)) {
          continue;
        }
        const bucket = itemsByDelivery.get(item.delivery_id) ?? [];
        bucket.push(item);
        itemsByDelivery.set(item.delivery_id, bucket);
      }
    }

    return {
      data: paged.data.map((delivery) =>
        formatDeliveryResponse(delivery, itemsByDelivery.get(delivery.delivery_id) ?? []),
      ),
      meta: paged.meta,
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
