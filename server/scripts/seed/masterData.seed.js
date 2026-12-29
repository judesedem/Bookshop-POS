// Purpose: Seed sample levels, attributes, suppliers, customers, products and opening stock via the real services.
// Going through the services guarantees every rule (cleaning, uniqueness, book/stationery rules) applies.

import { AppError } from '../../src/errors/AppError.js';
import { createAttributeService } from '../../src/services/attribute.service.js';
import { createCustomerService } from '../../src/services/customer.service.js';
import { createDeliveryService } from '../../src/services/delivery.service.js';
import { createLevelService } from '../../src/services/level.service.js';
import { createProductService } from '../../src/services/product.service.js';
import { createSupplierService } from '../../src/services/supplier.service.js';
import { generateId } from '../../src/utils/id.js';

const SAMPLE_LEVELS = [
  'KG 1',
  'KG 2',
  ...[1, 2, 3, 4, 5, 6].map((n) => `Basic ${n}`),
  'JHS 1',
  'JHS 2',
  'JHS 3',
];
const SAMPLE_ATTRIBUTES = { cover: ['hard', 'soft'], length: ['15 cm', '30 cm'] };
const SAMPLE_SUPPLIERS = [
  { name: 'Aki-Ola Publications', phone: '030 222 0001' },
  { name: 'Stationery Wholesale Ltd', phone: '030 222 0002' },
];
const SAMPLE_CUSTOMERS = [
  { name: 'Ama Mensah', phone: '024 111 2222', type: 'customer', credit_limit: 50000 },
  { name: 'Kumasi Book Centre', phone: '032 200 0111', type: 'bookseller', credit_limit: 1000000 },
];
const SAMPLE_BOOKS = [
  { name: 'Core Mathematics', level: 'JHS 1', price: 5000, cost: 3500, barcode: '9789988000011' },
  { name: 'English Language', level: 'JHS 1', price: 4500, cost: 3000, barcode: '9789988000028' },
  { name: 'Integrated Science', level: 'JHS 2', price: 5500, cost: 4000, barcode: '9789988000035' },
];
const SAMPLE_STATIONERY = [
  { name: 'Blue Ballpoint Pen', brand: 'Bic', price: 200, cost: 120 },
  { name: 'Ruler', brand: 'Staedtler', price: 500, cost: 300, attribute: ['length', '30 cm'] },
];

/**
 * Run one create call per item, skipping items that already exist (409) when seeding with --force.
 *
 * @param {string} resource - Plural name for the log.
 * @param {Array<unknown>} items - Items to create.
 * @param {(item: unknown) => Promise<unknown>} create - Calls the real service.
 * @param {(item: unknown) => string} label - Short name for the log.
 * @returns {Promise<{ resource: string, added: string[], skipped: string[] }>} Seed summary.
 */
async function seedEach(resource, items, create, label) {
  const added = [];
  const skipped = [];
  for (const item of items) {
    try {
      await create(item);
      added.push(label(item));
    } catch (err) {
      if (err instanceof AppError && err.code === 'CONFLICT') {
        skipped.push(label(item));
        continue;
      }
      throw err;
    }
  }
  return { resource, added, skipped };
}

/**
 * Find a record by its name field, failing loudly if an earlier seeder did not create it.
 *
 * @param {import('../../src/store/index.js').store} store - Data store.
 * @param {string} collection - Collection name.
 * @param {string} field - Field to match.
 * @param {string} value - Value to find.
 * @returns {Record<string, unknown>} Matching record.
 */
function findBy(store, collection, field, value) {
  const record = store.read(collection).find((item) => item[field] === value);
  if (!record) {
    throw new Error(`Seed data is missing ${collection} "${value}". Run the seeders in order.`);
  }
  return record;
}

export async function seedLevels(store) {
  const service = createLevelService(store);
  return seedEach(
    'levels',
    SAMPLE_LEVELS,
    (name) => service.createLevel({ name }),
    (name) => name,
  );
}

export async function seedAttributes(store) {
  const service = createAttributeService(store);
  const entries = Object.entries(SAMPLE_ATTRIBUTES);
  return seedEach(
    'attributes',
    entries,
    async ([name, values]) => {
      const attribute = await service.createAttribute({ name });
      for (const value of values) {
        await service.createAttributeValue(attribute.attribute_id, { value });
      }
    },
    ([name, values]) => `${name} (${values.join(', ')})`,
  );
}

export async function seedSuppliers(store) {
  const service = createSupplierService(store);
  return seedEach(
    'suppliers',
    SAMPLE_SUPPLIERS,
    (item) => service.createSupplier(item),
    (item) => item.name,
  );
}

// Why: Customer names are not unique, so skip by name here to keep --force runs from adding twins.
export async function seedCustomers(store) {
  const service = createCustomerService(store);
  const existing = new Set(store.read('customer').map((customer) => customer.name));
  const result = await seedEach(
    'customers',
    SAMPLE_CUSTOMERS.filter((item) => !existing.has(item.name)),
    (item) => service.createCustomer(item),
    (item) => item.name,
  );
  result.skipped.push(
    ...SAMPLE_CUSTOMERS.filter((item) => existing.has(item.name)).map((item) => item.name),
  );
  return result;
}

export async function seedProducts(store) {
  const productService = createProductService(store);
  const publisher = findBy(store, 'supplier', 'name', SAMPLE_SUPPLIERS[0].name);
  const wholesaler = findBy(store, 'supplier', 'name', SAMPLE_SUPPLIERS[1].name);

  const toValueIds = (attribute) => {
    if (!attribute) {
      return [];
    }
    const { attribute_id: attributeId } = findBy(store, 'attribute', 'name', attribute[0]);
    const value = store
      .read('attribute_value')
      .find((item) => item.attribute_id === attributeId && item.value === attribute[1]);
    return value ? [value.value_id] : [];
  };

  const inputs = [
    ...SAMPLE_BOOKS.map((book) => ({
      sample: book,
      body: {
        type: 'book',
        name: book.name,
        barcode: book.barcode,
        level_id: findBy(store, 'level', 'name', book.level).level_id,
        supplier_id: publisher.supplier_id,
        selling_price: book.price,
        low_stock_level: 5,
        value_ids: toValueIds(['cover', 'soft']),
      },
    })),
    ...SAMPLE_STATIONERY.map((item) => ({
      sample: item,
      body: {
        type: 'stationery',
        name: item.name,
        brand_id: findBy(store, 'brand', 'name', item.brand).brand_id,
        supplier_id: wholesaler.supplier_id,
        selling_price: item.price,
        low_stock_level: 10,
        value_ids: toValueIds(item.attribute),
      },
    })),
  ];

  return seedEach(
    'products',
    inputs,
    ({ body }) => productService.createProduct(body),
    ({ body }) => body.name,
  );
}

// Why: Stock only enters through deliveries, so opening stock is one delivery per supplier,
// which also gives each product a real latest_cost and each supplier a real balance. Products
// that already have stock or a delivery are left alone, so --force never doubles the stock.
export async function seedOpeningStock(store) {
  const deliveryService = createDeliveryService(store);
  const delivered = new Set(store.read('delivery_item').map((item) => item.product_id));
  const added = [];
  const skipped = [];

  for (const supplierName of SAMPLE_SUPPLIERS.map((item) => item.name)) {
    const supplier = findBy(store, 'supplier', 'name', supplierName);
    const lines = [...SAMPLE_BOOKS, ...SAMPLE_STATIONERY]
      .map((sample) => ({
        sample,
        product: store
          .read('product')
          .find((item) => item.name === sample.name && item.supplier_id === supplier.supplier_id),
      }))
      .filter(
        ({ product }) => product && product.quantity === 0 && !delivered.has(product.product_id),
      )
      .map(({ sample, product }) => ({
        product_id: product.product_id,
        quantity: 40,
        unit_cost: sample.cost,
      }));

    if (lines.length === 0) {
      skipped.push(supplierName);
      continue;
    }
    await deliveryService.createDelivery(generateId(), {
      supplier_id: supplier.supplier_id,
      lines,
    });
    added.push(`${supplierName} (${lines.length} products x 40)`);
  }

  return { resource: 'opening stock deliveries', added, skipped };
}
