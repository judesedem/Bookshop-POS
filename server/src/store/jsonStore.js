// Purpose: Implement a single-file JSON data store with in-memory reads and atomic transactions.
// Uses async-mutex so only one write runs at a time, and write-file-atomic so disk writes never corrupt data.

import { Mutex } from 'async-mutex';
import fs from 'node:fs/promises';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';

export const DEFAULT_DATA_FILE = 'data/db.json';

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

const VALID_TOP_LEVEL_KEYS = new Set([...COLLECTION_NAMES, 'counters']);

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
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate loaded JSON data and fill in any collections missing from an older file.
 *
 * @param {unknown} rawData - Parsed JSON value read from disk.
 * @param {string} filePath - Path of the file, included in error messages for debugging.
 * @returns {Record<string, unknown>} Normalized state containing all collections and counters.
 */
function normalizeLoadedState(rawData, filePath) {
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

/**
 * Create a JSON file-backed data store instance.
 *
 * @param {{
 *   filePath?: string,
 *   writeFile?: (filename: string, data: string, options?: object) => Promise<void>,
 * }} [options] - Optional configuration (useful for tests to pass a temp file or mocked writer).
 * @returns {{
 *   init: () => Promise<void>,
 *   read: (collectionName: string) => unknown,
 *   transaction: <T>(fn: (draft: Record<string, unknown>) => Promise<T> | T) => Promise<T>,
 *   waitForIdle: () => Promise<void>,
 *   getFilePath: () => string,
 * }} Store API.
 */
export function createJsonStore(options = {}) {
  const writeFile = options.writeFile ?? writeFileAtomic;
  const mutex = new Mutex();

  /** @type {Record<string, unknown> | null} */
  let state = null;
  let resolvedFilePath = null;

  /**
   * Resolve the data file path from options or the DATA_FILE environment variable.
   *
   * @returns {string} Absolute path to the JSON data file.
   */
  function getFilePath() {
    // Why: Reading process.env.DATA_FILE here (instead of at import time) ensures any
    // env setup or test override is respected when init() runs.
    const configuredPath = options.filePath || process.env.DATA_FILE || DEFAULT_DATA_FILE;
    return path.resolve(configuredPath);
  }

  /**
   * Ensure init() has been called before reading or writing data.
   *
   * @returns {void}
   */
  function assertInitialized() {
    if (state === null) {
      throw new Error('Data store is not initialized. Call init() before reading or writing.');
    }
  }

  /**
   * Load the JSON file into memory, or create a fresh empty file if it does not exist yet.
   *
   * @returns {Promise<void>}
   */
  async function init() {
    resolvedFilePath = getFilePath();

    // Why: Ensure the parent folder (such as data/) exists automatically so the app works
    // on a fresh clone without manual folder creation.
    await fs.mkdir(path.dirname(resolvedFilePath), { recursive: true });

    let rawText;
    try {
      rawText = await fs.readFile(resolvedFilePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const emptyState = createEmptyState();
        const serialized = `${JSON.stringify(emptyState, null, 2)}\n`;
        await writeFile(resolvedFilePath, serialized, { encoding: 'utf8' });
        state = emptyState;
        return;
      }

      throw err;
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      // Why: Never silently overwrite a corrupted JSON file, because it may contain real
      // shop records that need manual recovery. Fail loudly at startup instead.
      throw new Error(
        `Failed to parse JSON data file "${resolvedFilePath}": ${err.message}. Fix or restore the file before starting the server.`,
        { cause: err },
      );
    }

    state = normalizeLoadedState(parsed, resolvedFilePath);
  }

  /**
   * Return a deep copy of one collection (or counters) from in-memory state.
   *
   * @param {string} collectionName - Name of the collection to read.
   * @returns {unknown} Deep copy of the requested collection.
   */
  function read(collectionName) {
    assertInitialized();

    if (!VALID_TOP_LEVEL_KEYS.has(collectionName)) {
      throw new Error(`Unknown collection "${collectionName}".`);
    }

    // Why: structuredClone returns a deep copy so callers cannot accidentally mutate the
    // store's live in-memory data outside of a transaction.
    return structuredClone(state[collectionName]);
  }

  /**
   * Run an all-or-nothing state change inside a mutex lock and save it atomically to disk.
   *
   * @template T
   * @param {(draft: Record<string, unknown>) => Promise<T> | T} fn - Function that mutates the draft state.
   * @returns {Promise<T>} Deep copy of the value returned by fn (if any).
   */
  async function transaction(fn) {
    assertInitialized();

    if (typeof fn !== 'function') {
      throw new TypeError('transaction(fn) requires a callback function.');
    }

    // Why: async-mutex ensures only one transaction runs at a time, so two simultaneous
    // sales cannot read the same stock count or issue the same bill number.
    return mutex.runExclusive(async () => {
      // Why: Work on a deep copy (draft) so that if fn throws or the disk write fails,
      // the real in-memory state is completely untouched (automatic rollback).
      const draft = structuredClone(state);
      const result = await fn(draft);

      const serialized = `${JSON.stringify(draft, null, 2)}\n`;

      // Why: write-file-atomic writes to a temp file and renames it into place, preventing
      // half-written files if the process crashes. We ONLY swap in-memory state AFTER the
      // disk write succeeds so memory and disk never drift out of sync.
      await writeFile(resolvedFilePath, serialized, { encoding: 'utf8' });
      state = draft;

      // Why: Returning a clone prevents callers from mutating objects now stored in state.
      return result === undefined ? undefined : structuredClone(result);
    });
  }

  /**
   * Wait until any currently running or queued transactions have finished.
   *
   * @returns {Promise<void>}
   */
  async function waitForIdle() {
    // Why: Acquiring and immediately releasing the mutex queues behind any active
    // transaction, guaranteeing all in-flight writes finish cleanly during shutdown.
    await mutex.runExclusive(() => {});
  }

  return {
    init,
    read,
    transaction,
    waitForIdle,
    getFilePath,
  };
}
