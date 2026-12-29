// Purpose: Implement business rules for brands (unique names, default active status, 404/409 errors).
// Every write runs inside store.transaction() so uniqueness checks and saves happen together safely.
//
// How to copy this template for a new resource:
// 1. Check docs/data-model.md for the exact table name and snake_case column names.
// 2. Create src/schemas/<resource>.schema.js with Zod 4 schemas (z.strictObject, z.uuid, error).
// 3. Create src/repositories/<resource>.repository.js with data access only (no business rules).
// 4. Create src/services/<resource>.service.js for business rules, uniqueness checks inside
//    store.transaction(), generateId() for new IDs, and AppError for 404/409 errors.
// 5. Create src/controllers/<resource>.controller.js: read req.validated.*, call service, send { data }.
// 6. Create src/routes/<resource>.routes.js with validate() middleware and NO DELETE routes.
// 7. Mount the new router in src/routes/index.js under /<resources>.
// 8. Copy tests/brands.test.js to tests/<resources>.test.js and test every endpoint and rule.

import { AppError } from '../errors/AppError.js';
import { fieldConflict } from '../errors/fieldErrors.js';
import { createBrandRepository } from '../repositories/brand.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { containsText } from '../utils/text.js';
import { compareNames } from './masterData.js';

/**
 * Normalize a brand name for case-insensitive uniqueness comparisons.
 *
 * @param {string} name - Brand name to normalize.
 * @returns {string} Trimmed lowercase name.
 */
function normalizeName(name) {
  return name.trim().toLowerCase();
}

/**
 * Check whether another brand already uses the same name (ignoring letter case and outer spaces).
 *
 * @param {Array<{ brand_id: string, name: string }>} brands - Existing brand records.
 * @param {string} name - Candidate brand name.
 * @param {string | null} [excludeBrandId=null] - Brand ID to ignore (used when updating a brand).
 * @returns {boolean} True if a different brand already has the same normalized name.
 */
function hasDuplicateName(brands, name, excludeBrandId = null) {
  const target = normalizeName(name);
  return brands.some(
    (brand) => brand.brand_id !== excludeBrandId && normalizeName(brand.name) === target,
  );
}

/**
 * Create the brand service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listBrands: (filters?: { active?: boolean }) => Array<{ brand_id: string, name: string, active: boolean }>,
 *   getBrandById: (id: string) => { brand_id: string, name: string, active: boolean },
 *   createBrand: (input: { name: string }) => Promise<{ brand_id: string, name: string, active: boolean }>,
 *   updateBrand: (id: string, changes: { name?: string, active?: boolean }) => Promise<{ brand_id: string, name: string, active: boolean }>,
 * }} Brand service methods.
 */
export function createBrandService(store) {
  const brandRepository = createBrandRepository(store);

  /**
   * List all brands, optionally filtered by active status.
   *
   * @param {{ active?: boolean }} [filters={}] - Optional query filters.
   * @returns {Array<{ brand_id: string, name: string, active: boolean }>} Matching brand records.
   */
  function listBrands({ q, active, page, limit } = {}) {
    const brands = brandRepository
      .list()
      .filter((brand) => active === undefined || brand.active === active)
      .filter((brand) => q === undefined || containsText(brand.name, q))
      .sort((a, b) => compareNames(a.name, b.name));

    return paginate(brands, { page, limit });
  }

  /**
   * Fetch one brand by ID or throw a 404 AppError if it does not exist.
   *
   * @param {string} id - Brand UUID.
   * @returns {{ brand_id: string, name: string, active: boolean }} Matching brand record.
   */
  function getBrandById(id) {
    const brand = brandRepository.getById(id);

    if (!brand) {
      throw new AppError(404, 'NOT_FOUND', `Brand "${id}" not found.`);
    }

    return brand;
  }

  /**
   * Create a new active brand after checking for duplicate names inside a transaction.
   *
   * @param {{ name: string }} input - Validated brand input.
   * @returns {Promise<{ brand_id: string, name: string, active: boolean }>} Newly created brand.
   */
  async function createBrand({ name }) {
    const cleanName = name.trim();

    return store.transaction((draft) => {
      const existingBrands = brandRepository.listInDraft(draft);

      // Why: Check uniqueness inside the transaction lock so two concurrent POSTs with
      // the same brand name cannot both succeed.
      if (hasDuplicateName(existingBrands, cleanName)) {
        throw fieldConflict('name', 'DUPLICATE', `A brand named "${cleanName}" already exists.`);
      }

      const newBrand = {
        brand_id: generateId(),
        name: cleanName,
        // Why: Records are never deleted in this system; new brands start active and can
        // later be hidden by setting active to false via PATCH.
        active: true,
      };

      return brandRepository.insert(draft, newBrand);
    });
  }

  /**
   * Update an existing brand's name and/or active status inside a transaction.
   *
   * @param {string} id - Brand UUID to update.
   * @param {{ name?: string, active?: boolean }} changes - Validated partial updates.
   * @returns {Promise<{ brand_id: string, name: string, active: boolean }>} Updated brand.
   */
  async function updateBrand(id, changes) {
    return store.transaction((draft) => {
      const existing = brandRepository.getByIdInDraft(draft, id);

      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `Brand "${id}" not found.`);
      }

      const nextChanges = {};

      if (changes.name !== undefined) {
        const cleanName = changes.name.trim();
        const existingBrands = brandRepository.listInDraft(draft);

        // Why: Pass the current brand's id as excludeBrandId so renaming a brand to its
        // own current name (or fixing its letter case) is allowed, while clashing with
        // another brand returns 409 CONFLICT.
        if (hasDuplicateName(existingBrands, cleanName, id)) {
          throw fieldConflict('name', 'DUPLICATE', `A brand named "${cleanName}" already exists.`);
        }

        nextChanges.name = cleanName;
      }

      if (changes.active !== undefined) {
        nextChanges.active = changes.active;
      }

      return brandRepository.update(draft, id, nextChanges);
    });
  }

  return {
    listBrands,
    getBrandById,
    createBrand,
    updateBrand,
  };
}
