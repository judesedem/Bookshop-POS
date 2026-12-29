// Purpose: Run all resource seed files in order to populate local sample data via "npm run seed".
// Refuses to run when the data file already has records unless --force is passed.
//
// How to add a seed file for your resource:
// 1. Copy scripts/seed/brands.seed.js to scripts/seed/<resource>.seed.js.
// 2. Call your resource's real service inside it (so all validation and business rules apply).
// 3. Import your seed function below and add it to the SEEDERS array in dependency order.

import { COLLECTION_NAMES, store } from '../../src/store/index.js';
import { seedBrands } from './brands.seed.js';
import {
  seedAttributes,
  seedCustomers,
  seedLevels,
  seedOpeningStock,
  seedProducts,
  seedSuppliers,
} from './masterData.seed.js';

// Why: Keep seeders in an ordered list so parent records (like brands, levels, suppliers)
// are always created before child records (like products or deliveries) that reference them.
const SEEDERS = [
  seedBrands,
  seedLevels,
  seedAttributes,
  seedSuppliers,
  seedCustomers,
  seedProducts,
  seedOpeningStock,
];

/**
 * Check whether any collection in the initialized store already contains at least one record.
 *
 * @returns {boolean} True if the store already has data.
 */
function hasExistingData() {
  return COLLECTION_NAMES.some((name) => store.read(name).length > 0);
}

/**
 * Initialize the data store, guard against overwriting existing data, and run all seeders.
 *
 * @returns {Promise<void>}
 */
async function runSeed() {
  const force = process.argv.includes('--force');

  await store.init();

  // Why: Refuse by default when data already exists so a teammate does not accidentally
  // pollute their local test database by running "npm run seed" twice.
  if (hasExistingData() && !force) {
    console.error(
      `Refusing to seed: "${store.getFilePath()}" already has data. Run "npm run seed -- --force" to seed anyway.`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(`Seeding data file: ${store.getFilePath()}`);

  for (const seed of SEEDERS) {
    const result = await seed(store);

    if (result.added.length > 0) {
      console.log(`Added ${result.added.length} ${result.resource}: ${result.added.join(', ')}`);
    } else {
      console.log(`Added 0 ${result.resource}`);
    }

    if (result.skipped.length > 0) {
      console.log(
        `Skipped ${result.skipped.length} existing ${result.resource}: ${result.skipped.join(', ')}`,
      );
    }
  }
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
