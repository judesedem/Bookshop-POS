// Purpose: Provide data access functions for the "level" collection in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

import { createCollectionRepository } from './collection.repository.js';

/**
 * Create the level repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {ReturnType<typeof createCollectionRepository>} Level data-access helpers.
 */
export function createLevelRepository(store) {
  return createCollectionRepository(store, 'level', 'level_id');
}
