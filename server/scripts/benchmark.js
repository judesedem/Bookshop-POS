// Purpose: Measure how both stores (SQLite and JSON) and the busiest endpoints scale with years of shop data.
// Builds a synthetic database in a fresh temporary folder (never DATA_FILE or anything in data/),
// then times a server start, one sale, the sales list and the dashboard. Usage: npm run bench [-- <sales>].

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createReportService } from '../src/services/report.service.js';
import { createSaleService } from '../src/services/sale.service.js';
import { createStore } from '../src/store/index.js';
import { generateId } from '../src/utils/id.js';

const DEFAULT_SALES = 100_000;
const PRODUCT_COUNT = 300;
const RUNS = 5;

/**
 * Run fn several times and return the median duration in milliseconds.
 *
 * @param {() => unknown} fn - Work to time.
 * @returns {Promise<number>} Median milliseconds.
 */
async function medianMs(fn) {
  const times = [];
  for (let run = 0; run < RUNS; run += 1) {
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return Math.round(times[Math.floor(RUNS / 2)]);
}

/**
 * Total size of a data file and the WAL files SQLite keeps next to it.
 *
 * @param {string} filePath - Data file.
 * @returns {Promise<number>} Bytes.
 */
async function sizeOnDisk(filePath) {
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    total += await fs.stat(`${filePath}${suffix}`).then(
      (stat) => stat.size,
      () => 0,
    );
  }
  return total;
}

/**
 * Build the synthetic database on one store and print the timings.
 *
 * @param {number} saleCount - Number of two-line sales to generate.
 * @param {'sqlite' | 'json'} driver - Which store to measure.
 * @returns {Promise<void>}
 */
async function main(saleCount, driver) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-bench-'));
  const filePath = path.join(tempDir, driver === 'json' ? 'db.json' : 'bookshop.db');
  try {
    let store = createStore({ filePath });
    await store.init();

    const products = Array.from({ length: PRODUCT_COUNT }, (_, index) => ({
      product_id: generateId(),
      barcode: null,
      type: 'book',
      name: `Book ${index + 1}`,
      level_id: null,
      brand_id: null,
      supplier_id: generateId(),
      selling_price: 5000,
      latest_cost: 3000,
      quantity: 1_000_000_000,
      low_stock_level: 0,
      active: true,
    }));
    await store.transaction((draft) => {
      draft.product.push(...products);
      for (let index = 0; index < saleCount; index += 1) {
        const saleId = generateId();
        draft.sale.push({
          sale_id: saleId,
          bill_no: `B-${String(index + 1).padStart(6, '0')}`,
          sold_at: '2026-06-01T10:00:00.000Z',
          customer_id: null,
          amount_paid: 10000,
          idempotency_key: generateId(),
        });
        for (const offset of [0, 1]) {
          draft.sale_item.push({
            sale_id: saleId,
            product_id: products[(index + offset) % PRODUCT_COUNT].product_id,
            product_name: 'Book',
            quantity: 1,
            unit_price: 5000,
            unit_cost: 3000,
          });
        }
      }
      draft.counters.bill_no = saleCount;
    });

    // Why: Reopen to time a server start, which loads every record into memory.
    await store.close();
    store = createStore({ filePath });
    const startedAt = performance.now();
    await store.init();
    const startupMs = Math.round(performance.now() - startedAt);

    const sales = createSaleService(store);
    const reports = createReportService(store);
    const rows = {
      'POST /sales': await medianMs(() =>
        sales.createSale(generateId(), {
          lines: [{ product_id: products[0].product_id, quantity: 1 }],
        }),
      ),
      'GET /sales?limit=20': await medianMs(() => sales.listSales({ page: 1, limit: 20 })),
      'GET /reports/dashboard': await medianMs(() => reports.getDashboard()),
    };

    const size = await sizeOnDisk(filePath);
    await store.close();

    console.log(
      `${driver}: ${saleCount} sales, ${(size / 1e6).toFixed(1)} MB on disk, median of ${RUNS} runs:`,
    );
    console.log(`  ${'server start (load)'.padEnd(24)} ${String(startupMs).padStart(5)} ms`);
    for (const [label, ms] of Object.entries(rows)) {
      console.log(`  ${label.padEnd(24)} ${String(ms).padStart(5)} ms`);
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

const requested = Number.parseInt(process.argv[2] ?? '', 10);
const saleCount = Number.isSafeInteger(requested) && requested > 0 ? requested : DEFAULT_SALES;
// Why: Measure both stores on the same data, so the numbers can be compared directly.
for (const driver of ['sqlite', 'json']) {
  await main(saleCount, driver);
}
