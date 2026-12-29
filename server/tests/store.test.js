// Purpose: Verify Stage 3 JSON data store behavior and server-side UUID generation.
// Uses isolated temporary directories so tests never touch the real data/db.json file.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECTION_NAMES, createJsonStore } from '../src/store/index.js';
import { generateId } from '../src/utils/id.js';

describe('Stage 3: JSON data store', () => {
  let tempDir;
  let dataFile;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-store-'));
    dataFile = path.join(tempDir, 'nested', 'db.json');
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates the data folder and empty file when missing, and reloads saved data after init()', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    // Verify all collections exist and start empty, plus counters.bill_no = 0.
    for (const name of COLLECTION_NAMES) {
      expect(store.read(name)).toEqual([]);
    }
    expect(store.read('counters')).toEqual({ bill_no: 0 });

    const supplierId = generateId();
    await store.transaction((draft) => {
      draft.supplier.push({
        supplier_id: supplierId,
        name: 'Aki-Ola Publications',
        phone: '0240000000',
        active: true,
      });
      draft.counters.bill_no = 1;
    });

    // Reload from the same file using a brand-new store instance.
    const reloadedStore = createJsonStore({ filePath: dataFile });
    await reloadedStore.init();

    expect(reloadedStore.read('supplier')).toEqual([
      {
        supplier_id: supplierId,
        name: 'Aki-Ola Publications',
        phone: '0240000000',
        active: true,
      },
    ]);
    expect(reloadedStore.read('counters')).toEqual({ bill_no: 1 });
  });

  it('adds missing collections as empty arrays when loading an older file', async () => {
    await fs.mkdir(path.dirname(dataFile), { recursive: true });
    await fs.writeFile(
      dataFile,
      JSON.stringify({
        supplier: [{ supplier_id: generateId(), name: 'EPP Books', active: true }],
      }),
      'utf8',
    );

    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    expect(store.read('supplier')).toHaveLength(1);
    expect(store.read('product')).toEqual([]);
    expect(store.read('sale')).toEqual([]);
    expect(store.read('counters')).toEqual({ bill_no: 0 });
  });

  it('rejects a corrupted JSON file loudly without overwriting it', async () => {
    const corruptedText = '{ "supplier": [ broken json ';
    await fs.mkdir(path.dirname(dataFile), { recursive: true });
    await fs.writeFile(dataFile, corruptedText, 'utf8');

    const store = createJsonStore({ filePath: dataFile });
    await expect(store.init()).rejects.toThrow(/Failed to parse JSON data file/);

    // Confirm the corrupted file on disk was NOT overwritten.
    const fileAfter = await fs.readFile(dataFile, 'utf8');
    expect(fileAfter).toBe(corruptedText);
  });

  it('returns frozen records from read(), so caller changes cannot affect the store', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    await store.transaction((draft) => {
      draft.supplier.push({
        supplier_id: generateId(),
        name: 'Sedco Publishing',
        active: true,
      });
    });

    const copy = store.read('supplier');
    expect(() => {
      copy[0].name = 'Hacked Name';
    }).toThrow(TypeError);
    copy.push({ supplier_id: 'fake', name: 'Injected', active: true });
    copy.sort(() => -1);
    const counters = store.read('counters');
    counters.bill_no = 99;

    const freshRead = store.read('supplier');
    expect(freshRead).toHaveLength(1);
    expect(freshRead[0].name).toBe('Sedco Publishing');
    expect(store.read('counters')).toEqual({ bill_no: 0 });
  });

  it('refuses in-place edits of stored records inside a transaction and rolls back', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();
    const supplierId = generateId();
    await store.transaction((draft) => {
      draft.supplier.push({ supplier_id: supplierId, name: 'Aki-Ola', active: true });
    });
    const beforeDisk = await fs.readFile(dataFile, 'utf8');

    await expect(
      store.transaction((draft) => {
        draft.supplier.push({ supplier_id: generateId(), name: 'Other', active: true });
        draft.supplier[0].active = false;
      }),
    ).rejects.toThrow(TypeError);

    expect(store.read('supplier')).toEqual([
      { supplier_id: supplierId, name: 'Aki-Ola', active: true },
    ]);
    expect(await fs.readFile(dataFile, 'utf8')).toBe(beforeDisk);

    // Replacing the record is the supported way to change it.
    await store.transaction((draft) => {
      draft.supplier[0] = { ...draft.supplier[0], active: false };
    });
    expect(store.read('supplier')[0].active).toBe(false);
  });

  it('copies records a transaction adds, so a kept reference cannot change stored data', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();
    const record = { supplier_id: generateId(), name: 'Aki-Ola', active: true, tags: ['books'] };

    await store.transaction((draft) => {
      draft.supplier.push(record);
    });
    record.name = 'Changed later';
    record.tags.push('pens');

    expect(store.read('supplier')[0]).toMatchObject({ name: 'Aki-Ola', tags: ['books'] });
    const returned = await store.transaction((draft) => draft.supplier[0]);
    returned.name = 'Edited result';
    expect(Object.isFrozen(returned)).toBe(false);
    expect(store.read('supplier')[0].name).toBe('Aki-Ola');
  });

  it('writes compact JSON that always matches memory, across appends, replacements and removals', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();
    const onDisk = async () => JSON.parse(await fs.readFile(dataFile, 'utf8'));
    const memory = () =>
      Object.fromEntries([...COLLECTION_NAMES, 'counters'].map((name) => [name, store.read(name)]));

    // Append to an empty collection, then append again (the fast path).
    await store.transaction((draft) => {
      draft.sale.push({ sale_id: 'a', note: 'quote " and , and ] inside' });
    });
    await store.transaction((draft) => {
      draft.sale.push({ sale_id: 'b' }, { sale_id: 'c' });
      draft.counters.bill_no = 3;
    });
    expect(await onDisk()).toEqual(memory());

    // Replace one record, remove one, and reassign a whole collection.
    await store.transaction((draft) => {
      draft.sale[1] = { sale_id: 'b', note: 'edited' };
      draft.sale.splice(0, 1);
      draft.supplier = [{ supplier_id: 's1', name: 'New', active: true }];
    });
    expect(await onDisk()).toEqual(memory());
    expect(store.read('sale').map((sale) => sale.sale_id)).toEqual(['b', 'c']);

    // A read-only transaction still writes the same valid file.
    await store.transaction((draft) => draft.sale.length);
    const text = await fs.readFile(dataFile, 'utf8');
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).not.toContain('\n  ');
    expect(await onDisk()).toEqual(memory());

    // A fresh store loads exactly what was saved.
    const reloaded = createJsonStore({ filePath: dataFile });
    await reloaded.init();
    expect(reloaded.read('sale')).toEqual(store.read('sale'));
    expect(reloaded.read('counters')).toEqual({ bill_no: 3 });
  });

  it('rejects a transaction that sets a collection to a non-array', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();
    await expect(
      store.transaction((draft) => {
        draft.sale = { not: 'an array' };
      }),
    ).rejects.toThrow('non-array');
    expect(store.read('sale')).toEqual([]);
  });

  it('commits changes to memory and disk when transaction succeeds', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    const productId = generateId();
    const returned = await store.transaction((draft) => {
      const product = {
        product_id: productId,
        name: 'Integrated Science JHS 1',
        selling_price: 4500,
        average_cost: 3200,
        quantity: 10,
        active: true,
      };
      draft.product.push(product);
      draft.counters.bill_no += 1;
      return product;
    });

    expect(returned.product_id).toBe(productId);
    expect(store.read('product')).toHaveLength(1);
    expect(store.read('counters')).toEqual({ bill_no: 1 });

    const onDisk = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    expect(onDisk.product).toHaveLength(1);
    expect(onDisk.product[0].product_id).toBe(productId);
    expect(onDisk.counters).toEqual({ bill_no: 1 });
  });

  it('rolls back memory and disk when the transaction callback throws', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    await store.transaction((draft) => {
      draft.level.push({ level_id: generateId(), name: 'JHS 1' });
    });

    const beforeDisk = await fs.readFile(dataFile, 'utf8');

    await expect(
      store.transaction((draft) => {
        draft.level.push({ level_id: generateId(), name: 'JHS 2' });
        draft.counters.bill_no = 99;
        throw new Error('Simulated business rule failure');
      }),
    ).rejects.toThrow('Simulated business rule failure');

    expect(store.read('level')).toHaveLength(1);
    expect(store.read('level')[0].name).toBe('JHS 1');
    expect(store.read('counters')).toEqual({ bill_no: 0 });
    expect(await fs.readFile(dataFile, 'utf8')).toBe(beforeDisk);
  });

  it('keeps in-memory state unchanged when the atomic disk write fails', async () => {
    let shouldFailWrite = false;
    const mockWriteFile = vi.fn(async (targetPath, content, options) => {
      if (shouldFailWrite) {
        throw new Error('ENOSPC: simulated disk full');
      }
      await fs.writeFile(targetPath, content, options);
    });

    const store = createJsonStore({ filePath: dataFile, writeFile: mockWriteFile });
    await store.init();

    shouldFailWrite = true;

    await expect(
      store.transaction((draft) => {
        draft.brand.push({ brand_id: generateId(), name: 'Vistaline' });
        draft.counters.bill_no = 5;
      }),
    ).rejects.toThrow('ENOSPC: simulated disk full');

    // Memory must stay unchanged because disk write failed.
    expect(store.read('brand')).toEqual([]);
    expect(store.read('counters')).toEqual({ bill_no: 0 });
  });

  it('runs concurrent transactions one after the other and preserves both changes', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    const executionOrder = [];

    const tx1 = store.transaction(async (draft) => {
      executionOrder.push('tx1:start');
      // Why: Delay inside tx1 proves tx2 waits for the mutex instead of racing ahead.
      await new Promise((resolve) => setTimeout(resolve, 40));
      draft.counters.bill_no += 1;
      draft.supplier.push({
        supplier_id: generateId(),
        name: 'First Supplier',
        active: true,
      });
      executionOrder.push('tx1:end');
    });

    const tx2 = store.transaction(async (draft) => {
      executionOrder.push('tx2:start');
      draft.counters.bill_no += 1;
      draft.supplier.push({
        supplier_id: generateId(),
        name: 'Second Supplier',
        active: true,
      });
      executionOrder.push('tx2:end');
    });

    await Promise.all([tx1, tx2]);

    expect(executionOrder).toEqual(['tx1:start', 'tx1:end', 'tx2:start', 'tx2:end']);
    expect(store.read('counters')).toEqual({ bill_no: 2 });
    expect(store.read('supplier').map((item) => item.name)).toEqual([
      'First Supplier',
      'Second Supplier',
    ]);
  });

  it('throws on an unknown collection name', async () => {
    const store = createJsonStore({ filePath: dataFile });
    await store.init();

    expect(() => store.read('nonexistent_table')).toThrow(
      'Unknown collection "nonexistent_table".',
    );
  });

  it('generates unique UUID v4 strings with generateId()', () => {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const first = generateId();
    const second = generateId();

    expect(first).toMatch(uuidPattern);
    expect(second).toMatch(uuidPattern);
    expect(first).not.toBe(second);
  });
});
