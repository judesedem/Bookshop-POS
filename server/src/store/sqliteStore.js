// Purpose: Implement the data store on SQLite, with the same API and behaviour as the JSON store.
// Reads come from frozen in-memory records, as before. A transaction writes only the records it
// added, changed or removed, inside one SQLite transaction, instead of rewriting a whole file.

import { Mutex } from 'async-mutex';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLLECTION_NAMES,
  VALID_TOP_LEVEL_KEYS,
  commitCollection,
  createDraft,
  createEmptyState,
  deepFreeze,
  isPlainObject,
} from './state.js';

/** Bump when the table layout changes, and add the upgrade step to migrate(). */
export const SCHEMA_VERSION = 1;

/** Oldest Node.js version the SQLite driver works on (keep in step with package.json "engines"). */
export const MIN_NODE_VERSION = '22.14.0';

/**
 * Check a Node.js version against MIN_NODE_VERSION.
 *
 * @param {string} version - Version such as "22.13.0" (process.versions.node).
 * @returns {boolean} True when the version is new enough.
 */
export function isSupportedNodeVersion(version) {
  const parts = (value) => value.split('.').map((part) => Number.parseInt(part, 10));
  const actual = parts(version);
  const minimum = parts(MIN_NODE_VERSION);
  for (let index = 0; index < minimum.length; index += 1) {
    if (actual[index] !== minimum[index]) {
      return actual[index] > minimum[index];
    }
  }
  return true;
}

/**
 * The fields that identify a record in each collection (its primary key in docs/data-model.md).
 * Line items use two fields: a sale or delivery never lists the same product twice.
 */
export const RECORD_KEYS = Object.freeze({
  supplier: ['supplier_id'],
  customer: ['customer_id'],
  level: ['level_id'],
  brand: ['brand_id'],
  attribute: ['attribute_id'],
  attribute_value: ['value_id'],
  product: ['product_id'],
  product_attribute: ['product_id', 'value_id'],
  delivery: ['delivery_id'],
  delivery_item: ['delivery_id', 'product_id'],
  sale: ['sale_id'],
  sale_item: ['sale_id', 'product_id'],
  customer_payment: ['payment_id'],
  sale_return: ['return_id'],
  sale_void: ['void_id'],
  supplier_return: ['return_id'],
  supplier_payment: ['payment_id'],
  stock_adjustment: ['adjustment_id'],
});

// Why: The services already enforce these rules; unique indexes make the database refuse a
// duplicate too, so a future bug cannot store two sales for one Idempotency-Key or bill number.
const UNIQUE_INDEXES = [
  ['sale', 'bill_no'],
  ['product', 'barcode'],
  ['delivery', 'idempotency_key'],
  ['sale', 'idempotency_key'],
  ['customer_payment', 'idempotency_key'],
  ['sale_return', 'idempotency_key'],
  ['sale_void', 'idempotency_key'],
  ['sale_void', 'sale_id'],
  ['supplier_return', 'idempotency_key'],
  ['supplier_payment', 'idempotency_key'],
  ['stock_adjustment', 'idempotency_key'],
];

/**
 * Build the key string that identifies a record.
 *
 * @param {string} collection - Collection name.
 * @param {Record<string, unknown>} record - Record.
 * @returns {string} Key; composite keys are a JSON array so they can never collide.
 */
function recordKey(collection, record) {
  const fields = RECORD_KEYS[collection];
  const values = fields.map((field) => record?.[field]);
  if (values.some((value) => typeof value !== 'string' || value.length === 0)) {
    throw new TypeError(
      `A "${collection}" record is missing its key (${fields.join(', ')}); it cannot be saved.`,
    );
  }
  return values.length === 1 ? values[0] : JSON.stringify(values);
}

/**
 * Work out which rows a transaction must write for one collection.
 *
 * @param {string} collection - Collection name.
 * @param {readonly object[]} previous - Records before the transaction (frozen).
 * @param {Set<string>} previousKeys - Keys of those records.
 * @param {readonly object[]} next - Records after the transaction (frozen).
 * @returns {{ inserts: object[], upserts: object[], deletes: string[], keys: Set<string> }} Changes.
 */
function diffCollection(collection, previous, previousKeys, next) {
  // Why: Almost every write only appends (a sale, a payment). Checking the shared prefix by
  // identity is cheap, so the common case never builds a lookup of the whole collection.
  const isAppend =
    next.length >= previous.length && previous.every((record, index) => next[index] === record);
  if (isAppend) {
    const keys = new Set(previousKeys);
    const inserts = next.slice(previous.length);
    for (const record of inserts) {
      const key = recordKey(collection, record);
      if (keys.has(key)) {
        throw new Error(`Two "${collection}" records share the key ${key}.`);
      }
      keys.add(key);
    }
    return { inserts, upserts: [], deletes: [], keys };
  }

  const unchanged = new Set(previous);
  const keys = new Set();
  const upserts = [];
  for (const record of next) {
    const key = recordKey(collection, record);
    if (keys.has(key)) {
      throw new Error(`Two "${collection}" records share the key ${key}.`);
    }
    keys.add(key);
    if (!unchanged.has(record)) {
      upserts.push(record);
    }
  }
  const deletes = [...previousKeys].filter((key) => !keys.has(key));
  return { inserts: [], upserts, deletes, keys };
}

/**
 * Create the tables and indexes, or upgrade an older database to SCHEMA_VERSION.
 *
 * @param {import('better-sqlite3').Database} db - Open database.
 * @param {string} filePath - For error messages.
 * @returns {void}
 */
function migrate(db, filePath) {
  const version = db.pragma('user_version', { simple: true });
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `Database "${filePath}" was created by a newer version of the server (schema ${version}, this version supports ${SCHEMA_VERSION}). Update the server before starting it.`,
    );
  }
  if (version === SCHEMA_VERSION) {
    return;
  }

  db.transaction(() => {
    for (const collection of COLLECTION_NAMES) {
      db.exec(
        `CREATE TABLE "${collection}" (key TEXT PRIMARY KEY, data TEXT NOT NULL CHECK (json_valid(data))) STRICT`,
      );
    }
    db.exec('CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT');
    for (const [collection, field] of UNIQUE_INDEXES) {
      const expression = `json_extract(data, '$.${field}')`;
      db.exec(
        `CREATE UNIQUE INDEX "${collection}_${field}_unique" ON "${collection}" (${expression}) WHERE ${expression} IS NOT NULL`,
      );
    }
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }).immediate();
}

/**
 * Create a SQLite-backed data store instance.
 *
 * @param {{ filePath: string, legacyJsonFile?: string | null }} options - Absolute database path;
 *   legacyJsonFile is a JSON data file that must be migrated first if the database does not exist.
 * @returns {{
 *   init: () => Promise<void>,
 *   read: (collectionName: string) => unknown,
 *   transaction: <T>(fn: (draft: Record<string, unknown>) => Promise<T> | T) => Promise<T>,
 *   waitForIdle: () => Promise<void>,
 *   close: () => Promise<void>,
 *   getFilePath: () => string,
 * }} Store API.
 */
export function createSqliteStore({ filePath, legacyJsonFile = null }) {
  const resolvedFilePath = path.resolve(filePath);
  const mutex = new Mutex();

  /** @type {import('better-sqlite3').Database | null} */
  let db = null;
  /** @type {Record<string, unknown> | null} */
  let state = null;
  /** @type {Map<string, Set<string>>} Keys of the stored records, per collection. */
  let keysByCollection = new Map();
  /** @type {Map<string, Record<string, import('better-sqlite3').Statement>>} */
  let statements = new Map();

  function getFilePath() {
    return resolvedFilePath;
  }

  function assertInitialized() {
    if (state === null) {
      throw new Error('Data store is not initialized. Call init() before reading or writing.');
    }
  }

  async function init() {
    // Why: better-sqlite3 13 installs on Node 22.13 and older but crashes the whole process
    // (segmentation fault) at the first database call. Stop with a clear message instead.
    if (!isSupportedNodeVersion(process.versions.node)) {
      throw new Error(
        `The SQLite store needs Node.js ${MIN_NODE_VERSION} or newer; this is ${process.versions.node}. Update Node.js (the current LTS works).`,
      );
    }
    const isNew = !fs.existsSync(resolvedFilePath);
    // Why: Starting an empty database next to a JSON data file would look like all the shop's
    // records had vanished. Stop and say how to move them across instead.
    if (isNew && legacyJsonFile && fs.existsSync(legacyJsonFile)) {
      throw new Error(
        `Found the JSON data file "${legacyJsonFile}" but no database at "${resolvedFilePath}". Run "npm run migrate-to-sqlite" to copy the records into SQLite, or set DATA_FILE to the .json file to keep using it.`,
      );
    }

    fs.mkdirSync(path.dirname(resolvedFilePath), { recursive: true });
    db = new Database(resolvedFilePath);
    // Why: WAL lets the backup script read while the server writes; synchronous=FULL makes every
    // committed sale survive a power cut, which matters more here than write speed.
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('busy_timeout = 5000');
    migrate(db, resolvedFilePath);

    statements = new Map(
      COLLECTION_NAMES.map((collection) => [
        collection,
        {
          insert: db.prepare(`INSERT INTO "${collection}" (key, data) VALUES (?, ?)`),
          upsert: db.prepare(
            `INSERT INTO "${collection}" (key, data) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data`,
          ),
          remove: db.prepare(`DELETE FROM "${collection}" WHERE key = ?`),
        },
      ]),
    );
    statements.set('counters', {
      upsert: db.prepare(
        'INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value',
      ),
      remove: db.prepare('DELETE FROM counters WHERE name = ?'),
    });

    const loaded = createEmptyState();
    keysByCollection = new Map();
    for (const collection of COLLECTION_NAMES) {
      // Why: rowid order is insertion order, so lists load in the order they were written.
      const rows = db.prepare(`SELECT key, data FROM "${collection}" ORDER BY rowid`).all();
      loaded[collection] = rows.map((row) => JSON.parse(row.data));
      keysByCollection.set(collection, new Set(rows.map((row) => row.key)));
    }
    for (const { name, value } of db.prepare('SELECT name, value FROM counters').all()) {
      loaded.counters[name] = value;
    }
    if (isNew) {
      statements.get('counters').upsert.run('bill_no', loaded.counters.bill_no);
    }
    state = deepFreeze(loaded);
  }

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
   * Validate the counters a transaction set and list the rows to write.
   *
   * @param {unknown} value - New counters object.
   * @returns {{ next: Record<string, number>, upserts: [string, number][], deletes: string[] }} Changes.
   */
  function diffCounters(value) {
    if (!isPlainObject(value)) {
      throw new TypeError('Transaction set "counters" to a non-object value.');
    }
    for (const [name, count] of Object.entries(value)) {
      if (!Number.isSafeInteger(count)) {
        throw new TypeError(`Counter "${name}" must be an integer.`);
      }
    }
    const previous = state.counters;
    return {
      next: deepFreeze({ ...value }),
      upserts: Object.entries(value).filter(([name, count]) => previous[name] !== count),
      deletes: Object.keys(previous).filter((name) => !(name in value)),
    };
  }

  async function transaction(fn) {
    assertInitialized();

    if (typeof fn !== 'function') {
      throw new TypeError('transaction(fn) requires a callback function.');
    }

    // Why: async-mutex ensures only one transaction runs at a time, so two simultaneous
    // sales cannot read the same stock count or issue the same bill number.
    return mutex.runExclusive(async () => {
      // Why: fn only ever changes copies, so if it throws or the database write fails, the
      // in-memory state is untouched (automatic rollback).
      const { draft, touched } = createDraft(state);
      const result = await fn(draft);

      const nextState = { ...state };
      const nextKeys = new Map(keysByCollection);
      const changes = [];
      for (const [key, value] of touched) {
        if (value === state[key]) {
          continue;
        }
        if (key === 'counters') {
          const counters = diffCounters(value);
          nextState.counters = counters.next;
          changes.push(['counters', { inserts: [], ...counters }]);
          continue;
        }
        nextState[key] = commitCollection(key, value);
        const diff = diffCollection(key, state[key], keysByCollection.get(key), nextState[key]);
        nextKeys.set(key, diff.keys);
        changes.push([key, diff]);
      }

      if (changes.length > 0) {
        // Why: One SQLite transaction per store transaction: either every row of a sale is
        // written or none is. Memory is swapped only after COMMIT succeeds.
        db.transaction(() => {
          for (const [key, { inserts, upserts, deletes }] of changes) {
            const statement = statements.get(key);
            if (key === 'counters') {
              upserts.forEach(([name, count]) => statement.upsert.run(name, count));
            } else {
              inserts.forEach((record) =>
                statement.insert.run(recordKey(key, record), JSON.stringify(record)),
              );
              upserts.forEach((record) =>
                statement.upsert.run(recordKey(key, record), JSON.stringify(record)),
              );
            }
            deletes.forEach((name) => statement.remove.run(name));
          }
        }).immediate();
      }

      state = nextState;
      keysByCollection = nextKeys;

      // Why: Returning a clone gives callers plain, editable objects that are not stored data.
      return result === undefined ? undefined : structuredClone(result);
    });
  }

  async function waitForIdle() {
    // Why: Acquiring and immediately releasing the mutex queues behind any active
    // transaction, guaranteeing all in-flight writes finish cleanly during shutdown.
    await mutex.runExclusive(() => {});
  }

  async function close() {
    await waitForIdle();
    if (db?.open) {
      db.close();
    }
    state = null;
  }

  return { init, read, transaction, waitForIdle, close, getFilePath };
}
