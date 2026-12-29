// Purpose: Export the shared default data store instance and the store factory.
// DATA_FILE picks the driver by extension: ".json" uses the JSON file store, anything else
// (default data/bookshop.db) uses SQLite. Both have the same API, so nothing above the store changes.

import path from 'node:path';
import { createJsonStore } from './jsonStore.js';
import { createSqliteStore } from './sqliteStore.js';
import { COLLECTION_NAMES, createEmptyState } from './state.js';

export const DEFAULT_DATA_FILE = 'data/bookshop.db';
/** Where the JSON store kept data before SQLite; checked so an upgrade never starts empty. */
export const LEGACY_JSON_DATA_FILE = 'data/db.json';

/**
 * Tell whether a data file path uses the JSON store.
 *
 * @param {string} filePath - Data file path.
 * @returns {boolean} True for a ".json" file.
 */
export function isJsonDataFile(filePath) {
  return path.extname(filePath).toLowerCase() === '.json';
}

/**
 * Create a data store for a file, choosing the driver from its extension.
 *
 * The driver is chosen when init() runs, so DATA_FILE set after import (by --env-file or a test)
 * is respected.
 *
 * @param {{ filePath?: string }} [options] - Data file; defaults to DATA_FILE, then data/bookshop.db.
 * @returns {ReturnType<typeof createSqliteStore>} Store API.
 */
export function createStore(options = {}) {
  let inner = null;

  function getFilePath() {
    return path.resolve(options.filePath || process.env.DATA_FILE || DEFAULT_DATA_FILE);
  }

  function current() {
    if (!inner) {
      throw new Error('Data store is not initialized. Call init() before reading or writing.');
    }
    return inner;
  }

  async function init() {
    const filePath = getFilePath();
    const usesDefault = !options.filePath && !process.env.DATA_FILE;
    inner = isJsonDataFile(filePath)
      ? createJsonStore({ filePath })
      : createSqliteStore({
          filePath,
          legacyJsonFile: usesDefault ? path.resolve(LEGACY_JSON_DATA_FILE) : null,
        });
    await inner.init();
  }

  return {
    init,
    read: (collectionName) => current().read(collectionName),
    transaction: (fn) => current().transaction(fn),
    waitForIdle: () => (inner ? inner.waitForIdle() : Promise.resolve()),
    close: () => (inner ? inner.close() : Promise.resolve()),
    getFilePath,
  };
}

export const store = createStore();

export const { init, read, transaction, waitForIdle, close, getFilePath } = store;

export { COLLECTION_NAMES, createEmptyState, createJsonStore, createSqliteStore };
