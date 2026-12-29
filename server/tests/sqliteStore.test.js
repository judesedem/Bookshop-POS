// Purpose: Unit tests for the SQLite store: persistence, rollback, row-level writes and safety checks.
// The rest of the suite also runs on this store through createTestApp(), so these cover what only
// the database layer can get wrong.

import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStore } from '../src/store/index.js';
import {
  SCHEMA_VERSION,
  createSqliteStore,
  isSupportedNodeVersion,
} from '../src/store/sqliteStore.js';

const SUPPLIER = { supplier_id: 'supplier-1', name: 'Accra Books', phone: null, active: true };

describe('SQLite store', () => {
  let tempDir;
  let filePath;
  const open = [];

  /**
   * Create and initialize a store on the test database, closing it after the test.
   *
   * @param {object} [options] - Extra createSqliteStore options.
   * @returns {Promise<ReturnType<typeof createSqliteStore>>} Ready store.
   */
  async function openStore(options = {}) {
    const store = createSqliteStore({ filePath, ...options });
    open.push(store);
    await store.init();
    return store;
  }

  /**
   * Read rows straight from the database file, bypassing the store.
   *
   * @param {string} sql - Query.
   * @returns {object[]} Rows.
   */
  function query(sql) {
    const db = new Database(filePath, { readonly: true });
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  }

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-sqlite-'));
    filePath = path.join(tempDir, 'nested', 'bookshop.db');
  });

  afterEach(async () => {
    await Promise.all(open.splice(0).map((store) => store.close()));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates the database with every table, the schema version and an empty state', async () => {
    const store = await openStore();
    expect(store.read('supplier')).toEqual([]);
    expect(store.read('counters')).toEqual({ bill_no: 0 });

    const tables = query("SELECT name FROM sqlite_schema WHERE type = 'table'").map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(['supplier', 'sale', 'sale_item', 'counters']));
    const db = new Database(filePath, { readonly: true });
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    db.close();
  });

  it('keeps committed records and counters after reopening, in insertion order', async () => {
    const store = await openStore();
    await store.transaction((draft) => {
      draft.supplier.push(SUPPLIER, { ...SUPPLIER, supplier_id: 'supplier-2', name: 'Kumasi' });
      draft.counters.bill_no = 7;
    });
    await store.close();

    const reopened = await openStore();
    expect(reopened.read('supplier').map((s) => s.supplier_id)).toEqual([
      'supplier-1',
      'supplier-2',
    ]);
    expect(reopened.read('counters')).toEqual({ bill_no: 7 });
  });

  it('writes only the rows a transaction changed', async () => {
    const store = await openStore();
    await store.transaction((draft) => {
      draft.supplier.push(SUPPLIER, { ...SUPPLIER, supplier_id: 'supplier-2' });
    });
    const before = query('SELECT rowid, key, data FROM supplier ORDER BY rowid');

    await store.transaction((draft) => {
      const index = draft.supplier.findIndex((s) => s.supplier_id === 'supplier-2');
      draft.supplier[index] = { ...draft.supplier[index], active: false };
    });

    const after = query('SELECT rowid, key, data FROM supplier ORDER BY rowid');
    expect(after[0]).toEqual(before[0]);
    // Why: An update keeps the row (same rowid), so the order on reload does not change.
    expect(after[1].rowid).toBe(before[1].rowid);
    expect(JSON.parse(after[1].data).active).toBe(false);
  });

  it('stores composite keys for line items and deletes rows a transaction removed', async () => {
    const store = await openStore();
    await store.transaction((draft) => {
      draft.product_attribute.push(
        { product_id: 'p1', value_id: 'v1' },
        { product_id: 'p1', value_id: 'v2' },
      );
    });
    await store.transaction((draft) => {
      draft.product_attribute = draft.product_attribute.filter((link) => link.value_id !== 'v1');
    });

    expect(query('SELECT key FROM product_attribute')).toEqual([{ key: '["p1","v2"]' }]);
    await store.close();
    expect((await openStore()).read('product_attribute')).toEqual([
      { product_id: 'p1', value_id: 'v2' },
    ]);
  });

  it('writes nothing and keeps memory unchanged when the transaction callback throws', async () => {
    const store = await openStore();
    await expect(
      store.transaction((draft) => {
        draft.supplier.push(SUPPLIER);
        draft.counters.bill_no = 1;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(store.read('supplier')).toEqual([]);
    expect(store.read('counters')).toEqual({ bill_no: 0 });
    expect(query('SELECT key FROM supplier')).toEqual([]);
  });

  it('rolls back every row and keeps memory unchanged when the database refuses a write', async () => {
    const store = await openStore();
    const sale = { sale_id: 's1', bill_no: 'B-000001', idempotency_key: 'k1' };
    await store.transaction((draft) => {
      draft.sale.push(sale);
    });

    // Why: The unique index on bill_no refuses the second sale, and the supplier written in the
    // same transaction must not be kept either.
    await expect(
      store.transaction((draft) => {
        draft.supplier.push(SUPPLIER);
        draft.sale.push({ sale_id: 's2', bill_no: 'B-000001', idempotency_key: 'k2' });
      }),
    ).rejects.toThrow(/UNIQUE/);

    expect(store.read('sale').map((s) => s.sale_id)).toEqual(['s1']);
    expect(store.read('supplier')).toEqual([]);
    expect(query('SELECT key FROM supplier')).toEqual([]);
    expect(query('SELECT key FROM sale')).toEqual([{ key: 's1' }]);
  });

  it('refuses two records with the same key, or a record with no key', async () => {
    const store = await openStore();
    await expect(
      store.transaction((draft) => {
        draft.supplier.push(SUPPLIER, { ...SUPPLIER, name: 'Copy' });
      }),
    ).rejects.toThrow(/share the key supplier-1/);
    await expect(
      store.transaction((draft) => {
        draft.supplier.push({ name: 'No id' });
      }),
    ).rejects.toThrow(/missing its key/);
    expect(store.read('supplier')).toEqual([]);
  });

  it('returns frozen records from read() and editable copies from transaction()', async () => {
    const store = await openStore();
    const returned = await store.transaction((draft) => {
      draft.supplier.push(SUPPLIER);
      return draft.supplier[0];
    });
    returned.name = 'Changed by caller';

    const [stored] = store.read('supplier');
    expect(stored.name).toBe('Accra Books');
    expect(() => {
      stored.name = 'x';
    }).toThrow(TypeError);
  });

  it('runs transactions one at a time', async () => {
    const store = await openStore();
    await Promise.all(
      Array.from({ length: 20 }, () =>
        store.transaction(async (draft) => {
          const next = draft.counters.bill_no + 1;
          await new Promise((resolve) => setTimeout(resolve, 1));
          draft.counters.bill_no = next;
        }),
      ),
    );
    expect(store.read('counters').bill_no).toBe(20);
    expect(query("SELECT value FROM counters WHERE name = 'bill_no'")).toEqual([{ value: 20 }]);
  });

  it('refuses to start empty next to a JSON data file that has not been migrated', async () => {
    const legacyJsonFile = path.join(tempDir, 'db.json');
    await fs.writeFile(legacyJsonFile, '{"supplier":[]}\n');
    const store = createSqliteStore({ filePath, legacyJsonFile });
    await expect(store.init()).rejects.toThrow(/npm run migrate-to-sqlite/);
    await expect(fs.access(filePath)).rejects.toThrow();
  });

  it('refuses a database created by a newer version of the server', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const db = new Database(filePath);
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    await expect(openStore()).rejects.toThrow(/newer version of the server/);
  });
});

describe('isSupportedNodeVersion()', () => {
  it('accepts 22.14.0 and newer and refuses the versions the driver crashes on', () => {
    for (const version of ['22.14.0', '22.14.1', '22.23.5', '23.0.0', '26.1.0']) {
      expect(isSupportedNodeVersion(version)).toBe(true);
    }
    for (const version of ['22.13.0', '22.13.9', '22.2.0', '21.99.0', '20.18.0']) {
      expect(isSupportedNodeVersion(version)).toBe(false);
    }
  });
});

describe('createStore()', () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-factory-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('uses the JSON store for a .json file and SQLite for anything else', async () => {
    const json = createStore({ filePath: path.join(tempDir, 'shop.json') });
    const sqlite = createStore({ filePath: path.join(tempDir, 'shop.db') });
    await json.init();
    await sqlite.init();
    await json.transaction((draft) => draft.supplier.push(SUPPLIER));
    await sqlite.transaction((draft) => draft.supplier.push(SUPPLIER));

    expect(JSON.parse(await fs.readFile(path.join(tempDir, 'shop.json'), 'utf8')).supplier).toEqual(
      [SUPPLIER],
    );
    const header = (await fs.readFile(path.join(tempDir, 'shop.db'))).subarray(0, 15).toString();
    expect(header).toBe('SQLite format 3');
    await json.close();
    await sqlite.close();
  });
});
