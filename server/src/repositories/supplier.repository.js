// Purpose: Provide data access functions for the "supplier" collection in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

import { createCollectionRepository } from './collection.repository.js';

/**
 * Create the supplier repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {ReturnType<typeof createCollectionRepository>} Supplier data-access helpers.
 */
export function createSupplierRepository(store) {
  return createCollectionRepository(store, 'supplier', 'supplier_id');
}
