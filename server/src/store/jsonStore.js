// Purpose: Implement a single-file JSON data store with in-memory reads and atomic transactions.
// Uses async-mutex so only one write runs at a time, and write-file-atomic so disk writes never corrupt data.
// Stored records are frozen and shared (structural sharing): a transaction copies only the arrays it
// touches, and only changed collections are serialized again, so a write costs little as data grows.

import { Mutex } from 'async-mutex';
import fs from 'node:fs/promises';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import {
  COLLECTION_NAMES,
  TOP_LEVEL_KEYS,
  VALID_TOP_LEVEL_KEYS,
  commitCollection,
  createDraft,
  createEmptyState,
  deepFreeze,
  isPlainObject,
  normalizeLoadedState,
} from './state.js';

export { COLLECTION_NAMES, createEmptyState };

export const DEFAULT_DATA_FILE = 'data/db.json';

/**
 * Build the JSON text of one collection, reusing the previous text when nothing changed and
 * appending only the new records when the change was a pure append (sales, payments, returns).
 *
 * @param {{ records: ReadonlyArray<unknown>, json: string } | undefined} previous - Last saved text.
 * @param {ReadonlyArray<unknown>} records - Committed records.
 * @returns {string} JSON text of the array.
 */
function serializeCollection(previous, records) {
  if (previous && previous.records === records) {
    return previous.json;
  }
  const isAppend =
    previous &&
    records.length > previous.records.length &&
    previous.records.every((record, index) => records[index] === record);
  if (!isAppend) {
    return JSON.stringify(records);
  }
  const added = records
    .slice(previous.records.length)
    .map((record) => JSON.stringify(record))
    .join(',');
  return previous.records.length === 0 ? `[${added}]` : `${previous.json.slice(0, -1)},${added}]`;
}

/**
 * Join per-collection JSON text into the file contents, in a fixed key order.
 *
 * @param {Map<string, string>} jsonByKey - JSON text per top-level key.
 * @returns {string} Complete file contents (compact JSON plus a trailing newline).
 */
function joinFileContents(jsonByKey) {
  return `{${TOP_LEVEL_KEYS.map((key) => `${JSON.stringify(key)}:${jsonByKey.get(key)}`).join(',')}}\n`;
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
 *   close: () => Promise<void>,
 *   getFilePath: () => string,
 * }} Store API.
 */
export function createJsonStore(options = {}) {
  const writeFile = options.writeFile ?? writeFileAtomic;
  const mutex = new Mutex();

  /** @type {Record<string, unknown> | null} */
  let state = null;
  let resolvedFilePath = null;
  /** @type {Map<string, { records: unknown, json: string }>} Last saved JSON text per key. */
  let savedJson = new Map();

  /**
   * Freeze a freshly loaded state and remember the JSON text of each collection.
   *
   * @param {Record<string, unknown>} loaded - Normalized state.
   * @returns {void}
   */
  function adoptState(loaded) {
    state = deepFreeze(loaded);
    savedJson = new Map(
      TOP_LEVEL_KEYS.map((key) => [key, { records: state[key], json: JSON.stringify(state[key]) }]),
    );
  }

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
        await writeFile(resolvedFilePath, `${JSON.stringify(emptyState)}\n`, { encoding: 'utf8' });
        adoptState(emptyState);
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

    adoptState(normalizeLoadedState(parsed, resolvedFilePath));
  }

  /**
   * Return one collection (or the counters) from in-memory state.
   *
   * @param {string} collectionName - Name of the collection to read.
   * @returns {unknown} A new array of frozen records (or a copy of the counters).
   */
  function read(collectionName) {
    assertInitialized();

    if (!VALID_TOP_LEVEL_KEYS.has(collectionName)) {
      throw new Error(`Unknown collection "${collectionName}".`);
    }

    // Why: Records are frozen, so callers can sort or filter the returned array freely while any
    // attempt to edit a stored record throws, with no deep copy of the whole collection per read.
    const value = state[collectionName];
    return Array.isArray(value) ? value.slice() : { ...value };
  }

  /**
   * Run an all-or-nothing state change inside a mutex lock and save it atomically to disk.
   *
   * Draft rule: stored records are frozen. Add records with push, change one by replacing it
   * (records[i] = { ...records[i], quantity: 5 }); editing a stored record in place throws.
   *
   * @template T
   * @param {(draft: Record<string, unknown>) => Promise<T> | T} fn - Function that changes the draft.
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
      // Why: fn only ever changes copies, so if it throws or the disk write fails, the real
      // in-memory state is untouched (automatic rollback).
      const { draft, touched } = createDraft(state);
      const result = await fn(draft);

      const nextState = { ...state };
      const nextJson = new Map(savedJson);
      for (const [key, value] of touched) {
        if (value === state[key]) {
          continue;
        }
        if (key === 'counters') {
          if (!isPlainObject(value)) {
            throw new TypeError('Transaction set "counters" to a non-object value.');
          }
          nextState.counters = deepFreeze(structuredClone(value));
          nextJson.set(key, { records: nextState.counters, json: JSON.stringify(value) });
          continue;
        }
        nextState[key] = commitCollection(key, value);
        nextJson.set(key, {
          records: nextState[key],
          json: serializeCollection(savedJson.get(key), nextState[key]),
        });
      }

      const jsonByKey = new Map([...nextJson].map(([key, entry]) => [key, entry.json]));

      // Why: write-file-atomic writes to a temp file and renames it into place, preventing
      // half-written files if the process crashes. We ONLY swap in-memory state AFTER the
      // disk write succeeds so memory and disk never drift out of sync.
      await writeFile(resolvedFilePath, joinFileContents(jsonByKey), { encoding: 'utf8' });
      state = nextState;
      savedJson = nextJson;

      // Why: Returning a clone gives callers plain, editable objects that are not stored data.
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

  /**
   * Finish in-flight writes. The JSON store holds no open file, so nothing else is needed.
   *
   * @returns {Promise<void>}
   */
  async function close() {
    await waitForIdle();
  }

  return {
    init,
    read,
    transaction,
    waitForIdle,
    close,
    getFilePath,
  };
}
