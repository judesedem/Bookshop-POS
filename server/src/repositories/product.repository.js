// Purpose: Provide data access functions for products, their attribute links, and the lists they point to.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

import { createCollectionRepository } from './collection.repository.js';

const PRODUCT_ATTRIBUTE_COLLECTION = 'product_attribute';

/**
 * Create the product repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {ReturnType<typeof createCollectionRepository> & {
 *   readLookups: () => {
 *     levels: Array<Record<string, unknown>>,
 *     brands: Array<Record<string, unknown>>,
 *     attributes: Array<Record<string, unknown>>,
 *     values: Array<Record<string, unknown>>,
 *     links: Array<{ product_id: string, value_id: string }>,
 *   },
 *   readLookupsInDraft: (draft: Record<string, unknown>) => ReturnType<
 *     ReturnType<typeof createProductRepository>['readLookups']
 *   > & { suppliers: Array<Record<string, unknown>> },
 *   replaceValueLinks: (draft: Record<string, unknown>, productId: string, valueIds: string[]) => void,
 * }} Product data-access helpers.
 */
export function createProductRepository(store) {
  const products = createCollectionRepository(store, 'product', 'product_id');

  // Why: One read per collection per request. Responses join level, brand and attribute names
  // so the Point of Sale screen can show "Core Maths, JHS 1, thick cover" without extra calls.
  function readLookups() {
    return {
      levels: store.read('level'),
      brands: store.read('brand'),
      attributes: store.read('attribute'),
      values: store.read('attribute_value'),
      links: store.read(PRODUCT_ATTRIBUTE_COLLECTION),
    };
  }

  function readLookupsInDraft(draft) {
    return {
      suppliers: draft.supplier,
      levels: draft.level,
      brands: draft.brand,
      attributes: draft.attribute,
      values: draft.attribute_value,
      links: draft[PRODUCT_ATTRIBUTE_COLLECTION],
    };
  }

  function replaceValueLinks(draft, productId, valueIds) {
    draft[PRODUCT_ATTRIBUTE_COLLECTION] = draft[PRODUCT_ATTRIBUTE_COLLECTION].filter(
      (link) => link.product_id !== productId,
    );
    for (const valueId of valueIds) {
      draft[PRODUCT_ATTRIBUTE_COLLECTION].push({ product_id: productId, value_id: valueId });
    }
  }

  return { ...products, readLookups, readLookupsInDraft, replaceValueLinks };
}
