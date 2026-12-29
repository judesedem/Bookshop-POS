// Purpose: Provide data access functions for the "customer" collection in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

import { createCollectionRepository } from './collection.repository.js';

/**
 * Create the customer repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {ReturnType<typeof createCollectionRepository>} Customer data-access helpers.
 */
export function createCustomerRepository(store) {
  return createCollectionRepository(store, 'customer', 'customer_id');
}
