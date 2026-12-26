// Purpose: Data access helpers for `product` and `product_attribute` collections.

/**
 * Create a product repository bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Repository methods.
 */
export function createProductRepository(store) {
  const listFrom = (db) => (Array.isArray(db.product) ? db.product : []);
  const listLinksFrom = (db) => (Array.isArray(db.product_attribute) ? db.product_attribute : []);

  return {
    list: () => store.read('product') ?? [],
    listFrom,
    getById: (id) => (store.read('product') ?? []).find((p) => p.product_id === id),
    getByIdInDraft: (draft, id) => listFrom(draft).find((p) => p.product_id === id),
    insert(draft, record) {
      if (!Array.isArray(draft.product)) draft.product = [];
      draft.product.push(record);
      return record;
    },
    update(draft, id, patch) {
      const list = listFrom(draft);
      const idx = list.findIndex((p) => p.product_id === id);
      if (idx === -1) return undefined;
      list[idx] = { ...list[idx], ...patch };
      return list[idx];
    },
    listLinksFrom,
    setProductAttributeValues(draft, productId, valueIds) {
      const current = listLinksFrom(draft).filter((l) => l.product_id !== productId);
      const next = valueIds.map((attribute_value_id) => ({
        product_id: productId,
        attribute_value_id,
      }));
      draft.product_attribute = [...current, ...next];
    },
  };
}
