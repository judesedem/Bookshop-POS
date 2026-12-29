// Purpose: Tests for scripts/migrate-to-sqlite.js: a shop's JSON data moves to SQLite intact,
// the JSON file is never changed, and the script never overwrites or half-writes a database.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateJsonToSqlite } from '../scripts/migrate-to-sqlite.js';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store/index.js';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

describe('npm run migrate-to-sqlite', () => {
  let tempDir;
  let jsonFile;
  let dbFile;
  let testApp;
  const stores = [];

  /**
   * Start the API on a data file, as the server would.
   *
   * @param {string} filePath - Data file.
   * @returns {Promise<import('express').Express>} App.
   */
  async function appOn(filePath) {
    const store = createStore({ filePath });
    stores.push(store);
    await store.init();
    return createApp({ store, config: testApp.config });
  }

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-migrate-'));
    jsonFile = path.join(tempDir, 'db.json');
    dbFile = path.join(tempDir, 'bookshop.db');
    testApp = await createTestApp();
  });

  afterEach(async () => {
    await Promise.all(stores.splice(0).map((store) => store.close()));
    await testApp.cleanup();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('copies a working shop and the API answers the same afterwards', async () => {
    const jsonApp = await appOn(jsonFile);
    const auth = testApp.authHeader;
    const post = (url, body, key) => {
      const req = request(jsonApp).post(url).set(auth);
      return (key ? req.set('Idempotency-Key', key) : req).send(body);
    };

    const supplier = (await post('/api/v1/suppliers', { name: 'Accra Books' })).body.data;
    const level = (await post('/api/v1/levels', { name: 'JHS 1' })).body.data;
    const customer = (await post('/api/v1/customers', { name: 'Ama', credit_limit: 100000 })).body
      .data;
    const product = (
      await post('/api/v1/products', {
        name: 'Core Mathematics',
        type: 'book',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5500,
      })
    ).body.data;
    await post(
      '/api/v1/deliveries',
      {
        supplier_id: supplier.supplier_id,
        lines: [{ product_id: product.product_id, quantity: 10, unit_cost: 4000 }],
      },
      generateId(),
    );
    const saleKey = generateId();
    const sale = await post(
      '/api/v1/sales',
      {
        customer_id: customer.customer_id,
        amount_paid: 2000,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      },
      saleKey,
    );
    expect(sale.status).toBe(201);
    await post(
      '/api/v1/customer-payments',
      { customer_id: customer.customer_id, amount: 3000 },
      generateId(),
    );

    const urls = [
      '/api/v1/products',
      '/api/v1/sales',
      `/api/v1/sales/${sale.body.data.sale_id}/receipt`,
      '/api/v1/customers/balances',
      '/api/v1/suppliers/balances',
      '/api/v1/reports/stock-value',
      '/api/v1/reports/debts',
    ];
    const answers = async (app) =>
      Promise.all(urls.map(async (url) => (await request(app).get(url).set(auth)).body));
    const before = await answers(jsonApp);
    const jsonText = await fs.readFile(jsonFile, 'utf8');

    const { counts } = await migrateJsonToSqlite({ from: jsonFile, to: dbFile });
    expect(counts).toMatchObject({ sale: 1, sale_item: 1, delivery: 1, customer_payment: 1 });

    const sqliteApp = await appOn(dbFile);
    expect(await answers(sqliteApp)).toEqual(before);
    expect(await fs.readFile(jsonFile, 'utf8')).toBe(jsonText);

    // Why: Bill numbers and idempotency carry over: the next sale continues the sequence, and
    // retrying the migrated sale's key returns it instead of selling twice.
    const retry = await request(sqliteApp)
      .post('/api/v1/sales')
      .set(auth)
      .set('Idempotency-Key', saleKey)
      .send({
        customer_id: customer.customer_id,
        amount_paid: 2000,
        lines: [{ product_id: product.product_id, quantity: 2 }],
      });
    expect(retry.status).toBe(200);
    expect(retry.body.data.bill_no).toBe(sale.body.data.bill_no);
    const next = await request(sqliteApp)
      .post('/api/v1/sales')
      .set(auth)
      .set('Idempotency-Key', generateId())
      .send({ amount_paid: 5500, lines: [{ product_id: product.product_id, quantity: 1 }] });
    expect(next.body.data.bill_no).toBe('B-000002');
  });

  it('never overwrites an existing database', async () => {
    await fs.writeFile(jsonFile, '{}\n');
    await fs.writeFile(dbFile, 'keep me');
    await expect(migrateJsonToSqlite({ from: jsonFile, to: dbFile })).rejects.toThrow(
      /already exists/,
    );
    expect(await fs.readFile(dbFile, 'utf8')).toBe('keep me');
  });

  it('stops on a damaged JSON file and leaves no database behind', async () => {
    await fs.writeFile(jsonFile, '{"sale": "not a list"}\n');
    await expect(migrateJsonToSqlite({ from: jsonFile, to: dbFile })).rejects.toThrow(
      /invalid collection "sale"/,
    );
    expect(await fs.readdir(tempDir)).toEqual(['db.json']);
  });

  it('stops on records the database cannot key, and leaves no database behind', async () => {
    await fs.writeFile(jsonFile, '{"supplier":[{"name":"No id"}]}\n');
    await expect(migrateJsonToSqlite({ from: jsonFile, to: dbFile })).rejects.toThrow(
      /missing its key/,
    );
    expect(await fs.readdir(tempDir)).toEqual(['db.json']);
  });

  it('says so when there is no JSON file', async () => {
    await expect(migrateJsonToSqlite({ from: jsonFile, to: dbFile })).rejects.toThrow(
      /Nothing to migrate/,
    );
  });
});
