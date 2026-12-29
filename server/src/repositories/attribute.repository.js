// Purpose: Provide data access functions for the "attribute" and "attribute_value" collections.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

import { createCollectionRepository } from './collection.repository.js';

/**
 * Create the attribute repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   attributes: ReturnType<typeof createCollectionRepository>,
 *   values: ReturnType<typeof createCollectionRepository>,
 * }} Helpers for attributes and their values.
 */
export function createAttributeRepository(store) {
  return {
    attributes: createCollectionRepository(store, 'attribute', 'attribute_id'),
    values: createCollectionRepository(store, 'attribute_value', 'value_id'),
  };
}
