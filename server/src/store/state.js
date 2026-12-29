// Purpose: State helpers shared by the JSON and SQLite stores: collection names, loading checks,
// freezing, and drafts that copy a collection only when a transaction touches it.

export const COLLECTION_NAMES = Object.freeze([
  'supplier',
  'customer',
  'level',
  'brand',
  'attribute',
  'attribute_value',
  'product',
  'product_attribute',
  'delivery',
  'delivery_item',
  'sale',
  'sale_item',
  'customer_payment',
  'sale_return',
  'sale_void',
  'supplier_return',
  'supplier_payment',
  'stock_adjustment',
]);

export const VALID_TOP_LEVEL_KEYS = new Set([...COLLECTION_NAMES, 'counters']);

/**
 * Create a brand-new empty store state with every collection and counter initialized.
 *
 * @returns {Record<string, unknown>} Empty database object.
 */
export function createEmptyState() {
  const state = {};

  for (const name of COLLECTION_NAMES) {
    state[name] = [];
  }

  state.counters = {
    bill_no: 0,
  };

  return state;
}

/**
 * Check whether a value is a plain JavaScript object (not null and not an array).
 *
 * @param {unknown} value - Value to inspect.
 * @returns {boolean} True when value is a plain object.
 */
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate loaded JSON data and fill in any collections missing from an older file.
 *
 * @param {unknown} rawData - Parsed JSON value read from disk.
 * @param {string} filePath - Path of the file, included in error messages for debugging.
 * @returns {Record<string, unknown>} Normalized state containing all collections and counters.
 */
export function normalizeLoadedState(rawData, filePath) {
  if (!isPlainObject(rawData)) {
    throw new Error(`Data file "${filePath}" must contain a JSON object at the top level.`);
  }

  const normalized = createEmptyState();

  for (const name of COLLECTION_NAMES) {
    const existing = rawData[name];

    // Why: Older data files may not have newly added collections yet. Treating a missing
    // collection as empty makes upgrades painless, while rejecting non-arrays catches corruption.
    if (existing === undefined) {
      normalized[name] = [];
      continue;
    }

    if (!Array.isArray(existing)) {
      throw new Error(
        `Data file "${filePath}" has invalid collection "${name}": expected an array.`,
      );
    }

    normalized[name] = existing;
  }

  if (rawData.counters !== undefined) {
    if (!isPlainObject(rawData.counters)) {
      throw new Error(`Data file "${filePath}" has invalid "counters": expected an object.`);
    }

    normalized.counters = {
      bill_no: 0,
      ...rawData.counters,
    };
  }

  return normalized;
}

export const TOP_LEVEL_KEYS = Object.freeze([...COLLECTION_NAMES, 'counters']);

/**
 * Deep-freeze a plain JSON value in place.
 *
 * @template T
 * @param {T} value - JSON value.
 * @returns {T} The same value, frozen.
 */
export function deepFreeze(value) {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

/**
 * Turn a collection array from a transaction into a committed one: records that were already
 * stored (frozen) are shared as they are; new or replaced records are copied and frozen.
 *
 * @param {string} name - Collection name, for error messages.
 * @param {unknown} records - Array produced by the transaction.
 * @returns {ReadonlyArray<Readonly<Record<string, unknown>>>} Frozen committed array.
 */
export function commitCollection(name, records) {
  if (!Array.isArray(records)) {
    throw new TypeError(`Transaction set collection "${name}" to a non-array value.`);
  }
  // Why: Copying new records means a caller that keeps a reference to an object it pushed can
  // never change stored data later by editing that object.
  return Object.freeze(
    records.map((record) =>
      Object.isFrozen(record) ? record : deepFreeze(structuredClone(record)),
    ),
  );
}

/**
 * Build a draft whose collections are copied the first time a transaction touches them.
 *
 * @param {Record<string, unknown>} state - Current frozen state.
 * @returns {{ draft: Record<string, unknown>, touched: Map<string, unknown> }} Draft and its changes.
 */
export function createDraft(state) {
  const touched = new Map();
  const draft = {};
  for (const key of TOP_LEVEL_KEYS) {
    Object.defineProperty(draft, key, {
      enumerable: true,
      get() {
        if (!touched.has(key)) {
          // Why: A shallow copy is enough: records inside are frozen and shared, so changing
          // one means replacing it in this copy, never editing the stored object.
          touched.set(key, Array.isArray(state[key]) ? state[key].slice() : { ...state[key] });
        }
        return touched.get(key);
      },
      set(value) {
        touched.set(key, value);
      },
    });
  }
  return { draft, touched };
}
