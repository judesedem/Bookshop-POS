// Purpose: Implement business rules for products: book/stationery rules, unique barcodes, Rule 4 uniqueness,
// attribute values, and the search, filters and barcode lookup the Point of Sale screen needs.

import { AppError } from '../errors/AppError.js';
import {
  assertReference,
  detail,
  errorWithDetails,
  fieldConflict,
  fieldError,
} from '../errors/fieldErrors.js';
import { createProductRepository } from '../repositories/product.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { containsText, toComparableText } from '../utils/text.js';
import { compareNames } from './masterData.js';

/**
 * Compare barcodes the way scanners read them: case does not matter.
 *
 * @param {string | null} barcode - Stored or incoming barcode.
 * @returns {string | null} Comparable barcode.
 */
function toBarcodeKey(barcode) {
  return barcode === null || barcode === undefined ? null : barcode.toUpperCase();
}

/**
 * Build the Rule 4 identity of a product: same name, level, brand, supplier and attribute values.
 *
 * @param {{ name: string, level_id: string | null, brand_id: string | null, supplier_id: string }} product
 * @param {string[]} valueIds - Attribute value IDs of the product.
 * @returns {string} Key that is equal for two products the shopkeeper could not tell apart.
 */
function toIdentityKey(product, valueIds) {
  return JSON.stringify([
    toComparableText(product.name),
    product.level_id,
    product.brand_id,
    product.supplier_id,
    [...valueIds].sort(),
  ]);
}

/**
 * Index lookup lists by ID once per request, so formatting or checking N products stays linear.
 *
 * @param {ReturnType<ReturnType<typeof createProductRepository>['readLookups']>} lookups - Lists to index.
 * @returns {{
 *   levels: Map<string, Record<string, unknown>>,
 *   brands: Map<string, Record<string, unknown>>,
 *   attributes: Map<string, Record<string, unknown>>,
 *   values: Map<string, Record<string, unknown>>,
 *   valueIdsOf: (productId: string) => string[],
 * }} Indexed lookups.
 */
function indexLookups(lookups) {
  const byId = (list, idField) => new Map(list.map((item) => [item[idField], item]));
  const valueIdsByProduct = new Map();
  for (const link of lookups.links) {
    const ids = valueIdsByProduct.get(link.product_id) ?? [];
    ids.push(link.value_id);
    valueIdsByProduct.set(link.product_id, ids);
  }
  return {
    levels: byId(lookups.levels, 'level_id'),
    brands: byId(lookups.brands, 'brand_id'),
    attributes: byId(lookups.attributes, 'attribute_id'),
    values: byId(lookups.values, 'value_id'),
    valueIdsOf: (productId) => valueIdsByProduct.get(productId) ?? [],
  };
}

/**
 * Add level, brand and attribute names to a product for display.
 *
 * @param {Record<string, unknown>} product - Stored product.
 * @param {ReturnType<typeof indexLookups>} index - Indexed lookups from indexLookups().
 * @returns {Record<string, unknown>} Product with level_name, brand_name and attributes.
 */
function formatProduct(product, index) {
  const level = index.levels.get(product.level_id);
  const brand = index.brands.get(product.brand_id);
  const attributes = index
    .valueIdsOf(product.product_id)
    .map((valueId) => {
      const value = index.values.get(valueId);
      const attribute = index.attributes.get(value?.attribute_id);
      return {
        attribute_id: attribute?.attribute_id ?? null,
        name: attribute?.name ?? null,
        value_id: valueId,
        value: value?.value ?? null,
      };
    })
    .sort((a, b) => compareNames(a.name ?? '', b.name ?? ''));

  return {
    ...product,
    level_name: level?.name ?? null,
    brand_name: brand?.name ?? null,
    attributes,
  };
}

/**
 * Create the product service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listProducts: (filters?: Record<string, unknown>) => {
 *     data: Array<Record<string, unknown>>,
 *     meta: { page: number, limit: number, total: number, total_pages: number },
 *   },
 *   getProductById: (id: string) => Record<string, unknown>,
 *   getProductByBarcode: (barcode: string) => Record<string, unknown>,
 *   createProduct: (input: Record<string, unknown>) => Promise<Record<string, unknown>>,
 *   updateProduct: (id: string, changes: Record<string, unknown>) => Promise<Record<string, unknown>>,
 * }} Product service.
 */
export function createProductService(store) {
  const productRepository = createProductRepository(store);

  /**
   * Check every rule a saved product must meet. Only references that change are checked for
   * active, so an existing product keeps a level or value that was hidden later.
   */
  function assertValidProduct(draft, next, nextValueIds, previous = null) {
    const lookups = productRepository.readLookupsInDraft(draft);
    const index = indexLookups(lookups);
    const isNew = previous === null;

    // Rule 4: a book needs a level and no brand; stationery needs a brand and no level.
    const required = next.type === 'book' ? 'level_id' : 'brand_id';
    const forbidden = next.type === 'book' ? 'brand_id' : 'level_id';
    const typeProblems = [];
    if (next[required] === null) {
      typeProblems.push(
        detail(required, 'REQUIRED_FOR_TYPE', `A ${next.type} product needs a ${required}.`, {
          type: next.type,
        }),
      );
    }
    if (next[forbidden] !== null) {
      typeProblems.push(
        detail(
          forbidden,
          'NOT_ALLOWED_FOR_TYPE',
          `A ${next.type} product must not have a ${forbidden}.`,
          {
            type: next.type,
          },
        ),
      );
    }
    if (typeProblems.length > 0) {
      throw errorWithDetails(400, 'VALIDATION_ERROR', typeProblems);
    }

    const checkReference = (field, list, idField, label) => {
      const id = next[field];
      if (id === null || (!isNew && previous[field] === id)) {
        return;
      }
      assertReference(
        list.find((item) => item[idField] === id),
        field,
        label,
        id,
      );
    };
    checkReference('supplier_id', lookups.suppliers, 'supplier_id', 'Supplier');
    checkReference('level_id', lookups.levels, 'level_id', 'Level');
    checkReference('brand_id', lookups.brands, 'brand_id', 'Brand');

    const previousValueIds = isNew ? [] : index.valueIdsOf(previous.product_id);
    const seenAttributes = new Set();
    for (const [position, valueId] of nextValueIds.entries()) {
      const field = `value_ids.${position}`;
      const value = index.values.get(valueId);
      if (!value) {
        throw fieldError(field, 'NOT_FOUND', `Attribute value "${valueId}" does not exist.`, {
          id: valueId,
        });
      }
      const attribute = index.attributes.get(value.attribute_id);
      const isNewLink = !previousValueIds.includes(valueId);
      if (isNewLink && (!value.active || !attribute?.active)) {
        throw fieldError(field, 'INACTIVE', `Attribute value "${valueId}" is inactive.`, {
          id: valueId,
        });
      }
      // Rule 4: a product has at most one value per attribute (one cover, one length).
      if (seenAttributes.has(value.attribute_id)) {
        throw fieldError(
          field,
          'ONE_VALUE_PER_ATTRIBUTE',
          `value_ids has more than one value for the attribute "${attribute?.name ?? value.attribute_id}".`,
          {
            attribute_id: value.attribute_id,
          },
        );
      }
      seenAttributes.add(value.attribute_id);
    }

    const others = productRepository
      .listInDraft(draft)
      .filter((product) => product.product_id !== next.product_id);

    if (
      next.barcode !== null &&
      others.some((product) => toBarcodeKey(product.barcode) === toBarcodeKey(next.barcode))
    ) {
      throw fieldConflict(
        'barcode',
        'DUPLICATE',
        `Another product already has the barcode "${next.barcode}".`,
      );
    }

    // Rule 4: no two products may share the same name, level, brand, supplier and values.
    // Inactive products count too, so hiding a product and re-adding it cannot create a twin.
    const identity = toIdentityKey(next, nextValueIds);
    const twin = others.find(
      (product) => toIdentityKey(product, index.valueIdsOf(product.product_id)) === identity,
    );
    if (twin) {
      throw fieldConflict(
        'name',
        'DUPLICATE_PRODUCT',
        `A product with the same name, level, brand, supplier and attributes already exists (product_id "${twin.product_id}").`,
        { product_id: twin.product_id },
      );
    }
  }

  function matchesSearch(product, term) {
    return (
      containsText(product.name, term) ||
      containsText(product.barcode, term) ||
      containsText(product.level_name, term) ||
      containsText(product.brand_name, term) ||
      product.attributes.some((attribute) => containsText(attribute.value, term))
    );
  }

  function listProducts({
    q,
    barcode,
    type,
    level_id,
    brand_id,
    supplier_id,
    active,
    low_stock,
    page,
    limit,
  } = {}) {
    const index = indexLookups(productRepository.readLookups());
    const barcodeKey = toBarcodeKey(barcode ?? null);

    const products = productRepository
      .list()
      .filter((product) => active === undefined || product.active === active)
      .filter((product) => type === undefined || product.type === type)
      .filter((product) => level_id === undefined || product.level_id === level_id)
      .filter((product) => brand_id === undefined || product.brand_id === brand_id)
      .filter((product) => supplier_id === undefined || product.supplier_id === supplier_id)
      .filter((product) => barcodeKey === null || toBarcodeKey(product.barcode) === barcodeKey)
      .filter(
        (product) =>
          low_stock === undefined || product.quantity <= product.low_stock_level === low_stock,
      )
      .map((product) => formatProduct(product, index))
      .filter((product) => q === undefined || matchesSearch(product, q))
      .sort(
        (a, b) =>
          compareNames(a.name, b.name) ||
          compareNames(a.level_name ?? a.brand_name ?? '', b.level_name ?? b.brand_name ?? ''),
      );

    return paginate(products, { page, limit });
  }

  function getProductById(id) {
    const product = productRepository.getById(id);
    if (!product) {
      throw new AppError(404, 'NOT_FOUND', `Product "${id}" not found.`);
    }
    return formatProduct(product, indexLookups(productRepository.readLookups()));
  }

  // Why: The scanner sends one barcode and the till needs one product back, or a clear 404 so
  // the screen can offer "add this product". Inactive products are returned with active: false
  // so the screen can say why it cannot be sold, instead of "not found".
  function getProductByBarcode(barcode) {
    const key = toBarcodeKey(barcode);
    const product = productRepository.list().find((item) => toBarcodeKey(item.barcode) === key);
    if (!product) {
      throw new AppError(404, 'NOT_FOUND', `No product has the barcode "${barcode}".`);
    }
    return formatProduct(product, indexLookups(productRepository.readLookups()));
  }

  async function createProduct(input) {
    return store.transaction((draft) => {
      const product = {
        product_id: generateId(),
        barcode: input.barcode ?? null,
        type: input.type,
        name: input.name,
        level_id: input.level_id ?? null,
        brand_id: input.brand_id ?? null,
        supplier_id: input.supplier_id,
        selling_price: input.selling_price,
        // Why: A new product has no stock and no cost until its first delivery is recorded.
        latest_cost: 0,
        quantity: 0,
        low_stock_level: input.low_stock_level,
        active: true,
      };

      assertValidProduct(draft, product, input.value_ids);

      productRepository.insert(draft, product);
      productRepository.replaceValueLinks(draft, product.product_id, input.value_ids);
      return formatProduct(product, indexLookups(productRepository.readLookupsInDraft(draft)));
    });
  }

  async function updateProduct(id, changes) {
    return store.transaction((draft) => {
      const existing = productRepository.getByIdInDraft(draft, id);
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `Product "${id}" not found.`);
      }

      const { value_ids: valueIdChanges, ...fieldChanges } = changes;
      const next = { ...existing, ...fieldChanges };
      const nextValueIds =
        valueIdChanges ?? indexLookups(productRepository.readLookupsInDraft(draft)).valueIdsOf(id);

      assertValidProduct(draft, next, nextValueIds, existing);

      const updated = productRepository.update(draft, id, fieldChanges);
      if (valueIdChanges !== undefined) {
        productRepository.replaceValueLinks(draft, id, valueIdChanges);
      }
      return formatProduct(updated, indexLookups(productRepository.readLookupsInDraft(draft)));
    });
  }

  return { listProducts, getProductById, getProductByBarcode, createProduct, updateProduct };
}
