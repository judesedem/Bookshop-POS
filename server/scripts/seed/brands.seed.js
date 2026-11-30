// Purpose: Seed sample stationery brands using the real brand service.
// Going through createBrandService() guarantees all business rules (UUIDs, trimming, uniqueness) apply.

import { AppError } from '../../src/errors/AppError.js';
import { createBrandService } from '../../src/services/brand.service.js';

const SAMPLE_BRANDS = ['Vistaline', 'Bic', 'Nataraj', 'Schneider', 'Staedtler'];

/**
 * Seed sample brands into the data store using the real brand service.
 *
 * @param {import('../../src/store/index.js').store} store - Initialized data store instance.
 * @returns {Promise<{ resource: string, added: string[], skipped: string[] }>} Summary of seeded brands.
 */
export async function seedBrands(store) {
  const brandService = createBrandService(store);
  const added = [];
  const skipped = [];

  for (const name of SAMPLE_BRANDS) {
    try {
      const created = await brandService.createBrand({ name });
      added.push(created.name);
    } catch (err) {
      // Why: When running with --force against a non-empty file, skip sample brands
      // that already exist instead of crashing the rest of the seed run.
      if (err instanceof AppError && err.code === 'CONFLICT') {
        skipped.push(name);
        continue;
      }
      throw err;
    }
  }

  return { resource: 'brands', added, skipped };
}
