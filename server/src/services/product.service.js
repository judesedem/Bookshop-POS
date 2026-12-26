// Purpose: Catalog CRUD, foreign-key checks, and low-stock filtering for products.

import { AppError } from '../errors/AppError.js';
import { createProductRepository } from '../repositories/product.repository.js';
import { generateId } from '../utils/id.js';

/**
 * Create a product service bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Product service methods.
 */
export function createProductService(store) {
  const repo = createProductRepository(store);

  function listProducts(query = {}) {
    let items = repo.list();
    if (query.active !== undefined) items = items.filter((p) => p.active === query.active);
    if (query.level_id) items = items.filter((p) => p.level_id === query.level_id);
    if (query.brand_id) items = items.filter((p) => p.brand_id === query.brand_id);
    if (query.supplier_id) items = items.filter((p) => p.supplier_id === query.supplier_id);
    if (query.low_stock) {
      items = items.filter((p) => p.active && p.quantity <= (p.low_stock_level ?? 0));
    }
    return items;
  }

  function listLowStock() {
    return repo
      .list()
      .filter((p) => p.active && p.quantity <= (p.low_stock_level ?? 0))
      .sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name));
  }

  function getProductById(productId) {
    const product = repo.getById(productId);
    if (!product) throw new AppError(404, 'NOT_FOUND', `Product "${productId}" not found.`);
    return product;
  }

  async function createProduct(input) {
    return store.transaction((draft) => {
      const suppliers = Array.isArray(draft.supplier) ? draft.supplier : [];
      if (!suppliers.some((s) => s.supplier_id === input.supplier_id)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Referenced supplier_id does not exist.');
      }

      if (input.brand_id) {
        const brands = Array.isArray(draft.brand) ? draft.brand : [];
        if (!brands.some((b) => b.brand_id === input.brand_id)) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Referenced brand_id does not exist.');
        }
      }

      if (input.level_id) {
        const levels = Array.isArray(draft.level) ? draft.level : [];
        if (!levels.some((l) => l.level_id === input.level_id)) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Referenced level_id does not exist.');
        }
      }

      const productId = generateId();
      const record = {
        product_id: productId,
        name: input.name.trim(),
        kind: input.kind,
        supplier_id: input.supplier_id,
        brand_id: input.brand_id ?? null,
        level_id: input.level_id ?? null,
        selling_price: input.selling_price,
        latest_cost: input.latest_cost ?? 0,
        quantity: input.quantity ?? 0,
        low_stock_level: input.low_stock_level ?? 5,
        active: true,
      };

      repo.insert(draft, record);
      if (input.attribute_value_ids?.length) {
        repo.setProductAttributeValues(draft, productId, input.attribute_value_ids);
      }
      return record;
    });
  }

  async function updateProduct(productId, changes) {
    return store.transaction((draft) => {
      const current = repo.getByIdInDraft(draft, productId);
      if (!current) throw new AppError(404, 'NOT_FOUND', `Product "${productId}" not found.`);

      const patch = {};
      if (changes.name !== undefined) patch.name = changes.name.trim();
      if (changes.brand_id !== undefined) patch.brand_id = changes.brand_id;
      if (changes.level_id !== undefined) patch.level_id = changes.level_id;
      if (changes.selling_price !== undefined) patch.selling_price = changes.selling_price;
      if (changes.low_stock_level !== undefined) patch.low_stock_level = changes.low_stock_level;
      if (changes.active !== undefined) patch.active = changes.active;

      return repo.update(draft, productId, patch);
    });
  }

  return { listProducts, listLowStock, getProductById, createProduct, updateProduct };
}
