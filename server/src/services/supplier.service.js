// Purpose: Implement business rules for suppliers (unique names, search, paging, 404/409 errors).
// Every write runs inside store.transaction() so uniqueness checks and saves happen together safely.

import { AppError } from '../errors/AppError.js';
import { fieldConflict } from '../errors/fieldErrors.js';
import { createSupplierRepository } from '../repositories/supplier.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { compareNames, matchesNameOrPhone } from './masterData.js';

/**
 * Create the supplier service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listSuppliers: (filters?: { q?: string, active?: boolean, page?: number, limit?: number }) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getSupplierById: (id: string) => Record<string, unknown>,
 *   createSupplier: (input: { name: string, phone?: string }) => Promise<Record<string, unknown>>,
 *   updateSupplier: (id: string, changes: Record<string, unknown>) => Promise<Record<string, unknown>>,
 * }} Supplier service.
 */
export function createSupplierService(store) {
  const supplierRepository = createSupplierRepository(store);

  function assertUniqueName(draft, name, excludeId = null) {
    const clash = supplierRepository
      .listInDraft(draft)
      .some(
        (supplier) => supplier.supplier_id !== excludeId && compareNames(supplier.name, name) === 0,
      );
    if (clash) {
      throw fieldConflict('name', 'DUPLICATE', `A supplier named "${name}" already exists.`);
    }
  }

  function listSuppliers({ q, active, page, limit } = {}) {
    const suppliers = supplierRepository
      .list()
      .filter((supplier) => active === undefined || supplier.active === active)
      .filter((supplier) => q === undefined || matchesNameOrPhone(supplier, q))
      .sort((a, b) => compareNames(a.name, b.name));

    return paginate(suppliers, { page, limit });
  }

  function getSupplierById(id) {
    const supplier = supplierRepository.getById(id);
    if (!supplier) {
      throw new AppError(404, 'NOT_FOUND', `Supplier "${id}" not found.`);
    }
    return supplier;
  }

  async function createSupplier({ name, phone }) {
    return store.transaction((draft) => {
      // Why: Check inside the transaction lock so two POSTs with the same name cannot both pass.
      assertUniqueName(draft, name);

      return supplierRepository.insert(draft, {
        supplier_id: generateId(),
        name,
        phone: phone ?? null,
        active: true,
      });
    });
  }

  async function updateSupplier(id, changes) {
    return store.transaction((draft) => {
      if (!supplierRepository.getByIdInDraft(draft, id)) {
        throw new AppError(404, 'NOT_FOUND', `Supplier "${id}" not found.`);
      }
      if (changes.name !== undefined) {
        assertUniqueName(draft, changes.name, id);
      }
      return supplierRepository.update(draft, id, changes);
    });
  }

  return { listSuppliers, getSupplierById, createSupplier, updateSupplier };
}
