// Purpose: Integration tests for suppliers, customers, levels, attributes and products (review finding F2).
// Ends with a full shop day run only through the API, which was impossible before these endpoints existed.

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateId } from '../src/utils/id.js';
import { createTestApp } from './helpers/testApp.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('Master data endpoints', () => {
  let app;
  let store;
  let authHeader;
  let cleanup;

  const post = (path, body) => request(app).post(path).set(authHeader).send(body);
  const patch = (path, body) => request(app).patch(path).set(authHeader).send(body);
  const get = (path) => request(app).get(path).set(authHeader);

  /**
   * Create a supplier, a level, a brand and a "cover" attribute with two values through the API.
   *
   * @returns {Promise<Record<string, any>>} Created records.
   */
  async function createLists() {
    const supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola Publications' })).body.data;
    const level = (await post('/api/v1/levels', { name: 'JHS 1' })).body.data;
    const brand = (await post('/api/v1/brands', { name: 'Vistaline' })).body.data;
    const cover = (await post('/api/v1/attributes', { name: 'cover' })).body.data;
    const thick = (
      await post(`/api/v1/attributes/${cover.attribute_id}/values`, { value: 'thick' })
    ).body.data;
    const thin = (await post(`/api/v1/attributes/${cover.attribute_id}/values`, { value: 'thin' }))
      .body.data;
    return { supplier, level, brand, cover, thick, thin };
  }

  beforeEach(async () => {
    ({ app, store, authHeader, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  describe('/api/v1/suppliers', () => {
    it('creates, reads, renames and hides a supplier', async () => {
      const created = await post('/api/v1/suppliers', {
        name: '  Aki-Ola\u200b   Publications ',
        phone: '024 123 4567',
      });
      expect(created.status).toBe(201);
      expect(created.body.data).toEqual({
        supplier_id: expect.stringMatching(UUID_PATTERN),
        name: 'Aki-Ola Publications',
        phone: '024 123 4567',
        active: true,
      });
      const id = created.body.data.supplier_id;

      expect((await get(`/api/v1/suppliers/${id}`)).body.data.name).toBe('Aki-Ola Publications');

      const updated = await patch(`/api/v1/suppliers/${id}`, { phone: null, active: false });
      expect(updated.status).toBe(200);
      expect(updated.body.data).toMatchObject({ phone: null, active: false });
    });

    it('rejects a duplicate name in any case or spacing with 409', async () => {
      await post('/api/v1/suppliers', { name: 'Kofi Books' });
      const dup = await post('/api/v1/suppliers', { name: 'KOFI   books' });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('CONFLICT');

      const other = (await post('/api/v1/suppliers', { name: 'Ama Stores' })).body.data;
      const rename = await patch(`/api/v1/suppliers/${other.supplier_id}`, { name: 'kofi books' });
      expect(rename.status).toBe(409);

      // Renaming to its own name in a different case is allowed.
      const self = await patch(`/api/v1/suppliers/${other.supplier_id}`, { name: 'AMA STORES' });
      expect(self.status).toBe(200);
    });

    it('lists suppliers sorted, paged, filtered by active and searched by name or phone', async () => {
      await post('/api/v1/suppliers', { name: 'Zed Press', phone: '+233 20 555 0101' });
      await post('/api/v1/suppliers', { name: 'Aki-Ola' });
      const hidden = (await post('/api/v1/suppliers', { name: 'Old Supplier' })).body.data;
      await patch(`/api/v1/suppliers/${hidden.supplier_id}`, { active: false });

      const all = await get('/api/v1/suppliers?limit=2');
      expect(all.status).toBe(200);
      expect(all.body.data.map((s) => s.name)).toEqual(['Aki-Ola', 'Old Supplier']);
      expect(all.body.meta).toEqual({ page: 1, limit: 2, total: 3, total_pages: 2 });

      const active = await get('/api/v1/suppliers?active=true');
      expect(active.body.data.map((s) => s.name)).toEqual(['Aki-Ola', 'Zed Press']);

      expect((await get('/api/v1/suppliers?q=zed')).body.data).toHaveLength(1);
      expect((await get('/api/v1/suppliers?q=0555%2001')).body.data[0].name).toBe('Zed Press');
    });

    it('validates input and returns 404 for an unknown supplier', async () => {
      expect((await post('/api/v1/suppliers', { name: '   ' })).status).toBe(400);
      expect((await post('/api/v1/suppliers', { name: 'A', phone: 'call me' })).status).toBe(400);
      expect((await post('/api/v1/suppliers', { name: 'A', extra: 1 })).status).toBe(400);
      expect((await patch(`/api/v1/suppliers/${generateId()}`, { name: 'X' })).status).toBe(404);
      expect((await get(`/api/v1/suppliers/${generateId()}`)).status).toBe(404);
      expect((await get('/api/v1/suppliers/not-a-uuid')).status).toBe(400);
    });

    it('still serves /suppliers/balances and /suppliers/:id/balance', async () => {
      const supplier = (await post('/api/v1/suppliers', { name: 'Aki-Ola' })).body.data;
      expect((await get('/api/v1/suppliers/balances')).status).toBe(200);
      const balance = await get(`/api/v1/suppliers/${supplier.supplier_id}/balance`);
      expect(balance.status).toBe(200);
    });
  });

  describe('/api/v1/customers', () => {
    it('creates a customer with defaults and a book seller with a credit limit', async () => {
      const walkIn = await post('/api/v1/customers', { name: 'Ama Mensah' });
      expect(walkIn.status).toBe(201);
      expect(walkIn.body.data).toEqual({
        customer_id: expect.stringMatching(UUID_PATTERN),
        name: 'Ama Mensah',
        phone: null,
        type: 'customer',
        credit_limit: null,
        active: true,
      });

      const seller = await post('/api/v1/customers', {
        name: 'Kumasi Book Centre',
        phone: '0322 000 111',
        type: 'bookseller',
        credit_limit: 500000,
      });
      expect(seller.body.data).toMatchObject({ type: 'bookseller', credit_limit: 500000 });
    });

    it('allows two customers with the same name, told apart by phone', async () => {
      await post('/api/v1/customers', { name: 'Kofi', phone: '024 000 0001' });
      const second = await post('/api/v1/customers', { name: 'Kofi', phone: '024 000 0002' });
      expect(second.status).toBe(201);
      expect((await get('/api/v1/customers?q=0002')).body.data).toHaveLength(1);
    });

    it('filters by type, updates the credit limit and rejects bad values', async () => {
      const seller = (await post('/api/v1/customers', { name: 'B', type: 'bookseller' })).body.data;
      await post('/api/v1/customers', { name: 'C' });

      const sellers = await get('/api/v1/customers?type=bookseller');
      expect(sellers.body.data.map((c) => c.name)).toEqual(['B']);

      const limited = await patch(`/api/v1/customers/${seller.customer_id}`, {
        credit_limit: 0,
      });
      expect(limited.body.data.credit_limit).toBe(0);
      const cleared = await patch(`/api/v1/customers/${seller.customer_id}`, {
        credit_limit: null,
      });
      expect(cleared.body.data.credit_limit).toBeNull();

      const fetched = await get(`/api/v1/customers/${seller.customer_id}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.data).toMatchObject({
        name: 'B',
        type: 'bookseller',
        credit_limit: null,
      });

      expect((await post('/api/v1/customers', { name: 'D', type: 'vip' })).status).toBe(400);
      expect((await post('/api/v1/customers', { name: 'D', credit_limit: -1 })).status).toBe(400);
      expect((await post('/api/v1/customers', { name: 'D', credit_limit: 1.5 })).status).toBe(400);
      expect((await patch(`/api/v1/customers/${seller.customer_id}`, {})).status).toBe(400);
    });

    it('still serves /customers/balances and /customers/:id/balance', async () => {
      const customer = (await post('/api/v1/customers', { name: 'Ama' })).body.data;
      expect((await get('/api/v1/customers/balances')).status).toBe(200);
      const balance = await get(`/api/v1/customers/${customer.customer_id}/balance`);
      expect(balance.status).toBe(200);
      expect(balance.body.data.balance_owed).toBe(0);
    });
  });

  describe('/api/v1/levels', () => {
    it('creates unique levels and lists them in natural order', async () => {
      for (const name of ['JHS 10', 'JHS 2', 'JHS 1']) {
        expect((await post('/api/v1/levels', { name })).status).toBe(201);
      }
      expect((await post('/api/v1/levels', { name: 'jhs 1' })).status).toBe(409);

      const list = await get('/api/v1/levels');
      expect(list.body.data.map((level) => level.name)).toEqual(['JHS 1', 'JHS 2', 'JHS 10']);

      const hidden = list.body.data[2];
      await patch(`/api/v1/levels/${hidden.level_id}`, { active: false });
      expect((await get('/api/v1/levels?active=true')).body.data).toHaveLength(2);
    });
  });

  describe('/api/v1/attributes', () => {
    it('creates attributes with unique values per attribute and returns them nested', async () => {
      const { cover, thick } = await createLists();
      const length = (await post('/api/v1/attributes', { name: 'length' })).body.data;

      // Same value text under a different attribute is fine; under the same one it is a 409.
      expect(
        (await post(`/api/v1/attributes/${length.attribute_id}/values`, { value: 'thick' })).status,
      ).toBe(201);
      expect(
        (await post(`/api/v1/attributes/${cover.attribute_id}/values`, { value: 'THICK' })).status,
      ).toBe(409);
      expect((await post('/api/v1/attributes', { name: 'Cover' })).status).toBe(409);

      const one = await get(`/api/v1/attributes/${cover.attribute_id}`);
      expect(one.body.data.values.map((value) => value.value)).toEqual(['thick', 'thin']);

      await patch(`/api/v1/attributes/${cover.attribute_id}/values/${thick.value_id}`, {
        active: false,
      });
      const active = await get('/api/v1/attributes?active=true');
      const activeCover = active.body.data.find((a) => a.attribute_id === cover.attribute_id);
      expect(activeCover.values.map((value) => value.value)).toEqual(['thin']);
    });

    it('returns 404 for a value under the wrong attribute', async () => {
      const { thick } = await createLists();
      const other = (await post('/api/v1/attributes', { name: 'length' })).body.data;
      const res = await patch(`/api/v1/attributes/${other.attribute_id}/values/${thick.value_id}`, {
        value: 'renamed',
      });
      expect(res.status).toBe(404);
    });
  });

  describe('/api/v1/products', () => {
    it('creates a book with zero stock and cost, and joins level and attribute names', async () => {
      const { supplier, level, thick } = await createLists();

      const res = await post('/api/v1/products', {
        type: 'book',
        name: 'Core Maths',
        barcode: '978 9988 0000 1',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
        low_stock_level: 3,
        value_ids: [thick.value_id],
      });

      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({
        product_id: expect.stringMatching(UUID_PATTERN),
        barcode: '978998800001',
        type: 'book',
        name: 'Core Maths',
        level_id: level.level_id,
        brand_id: null,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
        latest_cost: 0,
        quantity: 0,
        low_stock_level: 3,
        active: true,
        level_name: 'JHS 1',
        brand_name: null,
        attributes: [
          {
            attribute_id: thick.attribute_id,
            name: 'cover',
            value_id: thick.value_id,
            value: 'thick',
          },
        ],
      });
      expect(store.read('product_attribute')).toEqual([
        { product_id: res.body.data.product_id, value_id: thick.value_id },
      ]);
    });

    it('enforces the book and stationery rules', async () => {
      const { supplier, level, brand } = await createLists();
      const base = { name: 'X', supplier_id: supplier.supplier_id, selling_price: 100 };

      const cases = [
        { ...base, type: 'book' },
        { ...base, type: 'book', level_id: level.level_id, brand_id: brand.brand_id },
        { ...base, type: 'stationery' },
        { ...base, type: 'stationery', brand_id: brand.brand_id, level_id: level.level_id },
      ];
      for (const body of cases) {
        const res = await post('/api/v1/products', body);
        expect(res.status, JSON.stringify(body)).toBe(400);
      }

      const pen = await post('/api/v1/products', {
        ...base,
        type: 'stationery',
        brand_id: brand.brand_id,
      });
      expect(pen.status).toBe(201);
      expect(pen.body.data.brand_name).toBe('Vistaline');
    });

    it('rejects unknown or inactive suppliers, levels and values, and two values of one attribute', async () => {
      const { supplier, level, thick, thin } = await createLists();
      const book = {
        type: 'book',
        name: 'English',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 4000,
      };

      expect((await post('/api/v1/products', { ...book, supplier_id: generateId() })).status).toBe(
        400,
      );
      expect((await post('/api/v1/products', { ...book, value_ids: [generateId()] })).status).toBe(
        400,
      );
      const both = await post('/api/v1/products', {
        ...book,
        value_ids: [thick.value_id, thin.value_id],
      });
      expect(both.status).toBe(400);
      expect(both.body.error.message).toContain('more than one value for the attribute "cover"');

      await patch(`/api/v1/levels/${level.level_id}`, { active: false });
      const inactive = await post('/api/v1/products', book);
      expect(inactive.status).toBe(400);
      expect(inactive.body.error.message).toContain('is inactive');
    });

    it('does not accept quantity, latest_cost, or changes to type and supplier', async () => {
      const { supplier, level } = await createLists();
      const book = {
        type: 'book',
        name: 'English',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 4000,
      };
      expect((await post('/api/v1/products', { ...book, quantity: 50 })).status).toBe(400);
      expect((await post('/api/v1/products', { ...book, latest_cost: 1 })).status).toBe(400);

      const created = (await post('/api/v1/products', book)).body.data;
      for (const body of [{ quantity: 5 }, { type: 'stationery' }, { supplier_id: generateId() }]) {
        expect((await patch(`/api/v1/products/${created.product_id}`, body)).status).toBe(400);
      }
    });

    it('enforces unique barcodes and Rule 4 uniqueness, counting inactive products', async () => {
      const { supplier, level, thick, thin } = await createLists();
      const book = {
        type: 'book',
        name: 'Core Maths',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
      };

      const first = (await post('/api/v1/products', { ...book, barcode: 'ABC-1' })).body.data;
      expect(
        (await post('/api/v1/products', { ...book, name: 'Other', barcode: 'abc-1' })).status,
      ).toBe(409);

      await patch(`/api/v1/products/${first.product_id}`, { active: false });
      const twin = await post('/api/v1/products', { ...book, name: '  core   MATHS ' });
      expect(twin.status).toBe(409);
      expect(twin.body.error.message).toContain(first.product_id);

      // A different attribute value makes it a different product.
      const thickCover = await post('/api/v1/products', { ...book, value_ids: [thick.value_id] });
      expect(thickCover.status).toBe(201);
      const thinCover = await post('/api/v1/products', { ...book, value_ids: [thin.value_id] });
      expect(thinCover.status).toBe(201);

      // Updating one into the other's identity is refused too.
      const clash = await patch(`/api/v1/products/${thinCover.body.data.product_id}`, {
        value_ids: [thick.value_id],
      });
      expect(clash.status).toBe(409);
    });

    it('updates price, barcode and attributes, keeping a value that was hidden later', async () => {
      const { supplier, level, thick, thin, cover } = await createLists();
      const created = (
        await post('/api/v1/products', {
          type: 'book',
          name: 'Science',
          level_id: level.level_id,
          supplier_id: supplier.supplier_id,
          selling_price: 4500,
          value_ids: [thick.value_id],
          barcode: '111',
        })
      ).body.data;
      const path = `/api/v1/products/${created.product_id}`;

      await patch(`/api/v1/attributes/${cover.attribute_id}/values/${thick.value_id}`, {
        active: false,
      });

      const priced = await patch(path, { selling_price: 4800, barcode: null });
      expect(priced.status).toBe(200);
      expect(priced.body.data).toMatchObject({ selling_price: 4800, barcode: null });
      expect(priced.body.data.attributes.map((a) => a.value)).toEqual(['thick']);

      const switched = await patch(path, { value_ids: [thin.value_id] });
      expect(switched.body.data.attributes.map((a) => a.value)).toEqual(['thin']);
      expect(store.read('product_attribute')).toHaveLength(1);

      // Switching back to the now-hidden value is refused.
      expect((await patch(path, { value_ids: [thick.value_id] })).status).toBe(400);
    });

    it('searches and filters the product list for the Point of Sale picker', async () => {
      const { supplier, level, brand, thick } = await createLists();
      const maths = (
        await post('/api/v1/products', {
          type: 'book',
          name: 'Core Maths',
          level_id: level.level_id,
          supplier_id: supplier.supplier_id,
          selling_price: 5000,
          low_stock_level: 2,
          barcode: '9789988000011',
          value_ids: [thick.value_id],
        })
      ).body.data;
      await post('/api/v1/products', {
        type: 'stationery',
        name: 'Blue Pen',
        brand_id: brand.brand_id,
        supplier_id: supplier.supplier_id,
        selling_price: 200,
      });

      // Give the pen stock above its low-stock level through a real delivery.
      const pen = (await get('/api/v1/products?type=stationery')).body.data[0];
      await request(app)
        .post('/api/v1/deliveries')
        .set(authHeader)
        .set('Idempotency-Key', generateId())
        .send({
          supplier_id: supplier.supplier_id,
          lines: [{ product_id: pen.product_id, quantity: 10, unit_cost: 100 }],
        });

      const names = async (query) =>
        (await get(`/api/v1/products?${query}`)).body.data.map((product) => product.name);

      expect(await names('')).toEqual(['Blue Pen', 'Core Maths']);
      expect(await names('q=maths')).toEqual(['Core Maths']);
      expect(await names('q=jhs')).toEqual(['Core Maths']);
      expect(await names('q=vistaline')).toEqual(['Blue Pen']);
      expect(await names('q=thick')).toEqual(['Core Maths']);
      expect(await names('barcode=9789988000011')).toEqual(['Core Maths']);
      expect(await names(`level_id=${level.level_id}`)).toEqual(['Core Maths']);
      expect(await names('low_stock=true')).toEqual(['Core Maths']);
      expect(await names('low_stock=false')).toEqual(['Blue Pen']);

      const paged = await get('/api/v1/products?limit=1&page=2');
      expect(paged.body.meta).toEqual({ page: 2, limit: 1, total: 2, total_pages: 2 });

      expect((await get('/api/v1/products?type=food')).status).toBe(400);
      expect((await get('/api/v1/products?limit=101')).status).toBe(400);

      const scanned = await get('/api/v1/products/by-barcode/9789988000011');
      expect(scanned.status).toBe(200);
      expect(scanned.body.data.product_id).toBe(maths.product_id);
      expect((await get('/api/v1/products/by-barcode/000')).status).toBe(404);
    });
  });

  it('runs a full shop day through the API only: lists, products, delivery, sales, payment', async () => {
    const { supplier, level } = await createLists();
    const customer = (
      await post('/api/v1/customers', { name: 'Ama Mensah', phone: '024 111 2222' })
    ).body.data;
    const product = (
      await post('/api/v1/products', {
        type: 'book',
        name: 'Core Maths',
        level_id: level.level_id,
        supplier_id: supplier.supplier_id,
        selling_price: 5000,
        barcode: '9789988000011',
      })
    ).body.data;

    const write = (path, body) =>
      request(app).post(path).set(authHeader).set('Idempotency-Key', generateId()).send(body);

    const delivery = await write('/api/v1/deliveries', {
      supplier_id: supplier.supplier_id,
      lines: [{ product_id: product.product_id, quantity: 10, unit_cost: 3000 }],
    });
    expect(delivery.status).toBe(201);

    const scanned = (await get('/api/v1/products/by-barcode/9789988000011')).body.data;
    expect(scanned).toMatchObject({ quantity: 10, latest_cost: 3000 });

    const cashSale = await write('/api/v1/sales', {
      lines: [{ product_id: scanned.product_id, quantity: 2 }],
      amount_paid: 10000,
    });
    expect(cashSale.status).toBe(201);

    const creditSale = await write('/api/v1/sales', {
      customer_id: customer.customer_id,
      lines: [{ product_id: scanned.product_id, quantity: 1 }],
      amount_paid: 0,
    });
    expect(creditSale.status).toBe(201);

    const payment = await write('/api/v1/customer-payments', {
      customer_id: customer.customer_id,
      amount: 2000,
    });
    expect(payment.status).toBe(201);

    const balance = await get(`/api/v1/customers/${customer.customer_id}/balance`);
    expect(balance.body.data.balance_owed).toBe(3000);
    expect((await get(`/api/v1/products/${product.product_id}`)).body.data.quantity).toBe(7);
  });
});
