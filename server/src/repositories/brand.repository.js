// Purpose: Provide data access functions for the "brand" collection in the JSON store.
// Contains ONLY storage reads and draft mutations — no business rules or HTTP errors belong here.

const COLLECTION = 'brand';

/**
 * Create a brand repository bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   list: () => Array<{ brand_id: string, name: string, active: boolean }>,
 *   getById: (id: string) => { brand_id: string, name: string, active: boolean } | null,
 *   listInDraft: (draft: Record<string, unknown>) => Array<{ brand_id: string, name: string, active: boolean }>,
 *   getByIdInDraft: (draft: Record<string, unknown>, id: string) => { brand_id: string, name: string, active: boolean } | null,
 *   insert: (draft: Record<string, unknown>, brand: { brand_id: string, name: string, active: boolean }) => { brand_id: string, name: string, active: boolean },
 *   update: (draft: Record<string, unknown>, id: string, changes: { name?: string, active?: boolean }) => { brand_id: string, name: string, active: boolean } | null,
 * }} Brand repository methods.
 */
export function createBrandRepository(store) {
  /**
   * Read all brands from the in-memory store.
   *
   * @returns {Array<{ brand_id: string, name: string, active: boolean }>} Deep copy of all brands.
   */
  function list() {
    return store.read(COLLECTION);
  }

  /**
   * Find one brand by its brand_id from the in-memory store.
   *
   * @param {string} id - Brand UUID.
   * @returns {{ brand_id: string, name: string, active: boolean } | null} Matching brand or null.
   */
  function getById(id) {
    const brands = store.read(COLLECTION);
    return brands.find((brand) => brand.brand_id === id) ?? null;
  }

  /**
   * Read all brands inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @returns {Array<{ brand_id: string, name: string, active: boolean }>} Brands array inside the draft.
   */
  function listInDraft(draft) {
    // Why: Services check uniqueness inside store.transaction() using the draft so two
    // simultaneous requests cannot both pass the check and save duplicate names.
    return draft[COLLECTION];
  }

  /**
   * Find one brand by its brand_id inside an active transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} id - Brand UUID.
   * @returns {{ brand_id: string, name: string, active: boolean } | null} Matching brand or null.
   */
  function getByIdInDraft(draft, id) {
    return draft[COLLECTION].find((brand) => brand.brand_id === id) ?? null;
  }

  /**
   * Append a new brand record to the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {{ brand_id: string, name: string, active: boolean }} brand - Complete brand object to save.
   * @returns {{ brand_id: string, name: string, active: boolean }} Inserted brand object.
   */
  function insert(draft, brand) {
    draft[COLLECTION].push(brand);
    return brand;
  }

  /**
   * Apply partial field changes to an existing brand inside the transaction draft.
   *
   * @param {Record<string, unknown>} draft - Mutable draft state from store.transaction().
   * @param {string} id - Brand UUID to update.
   * @param {{ name?: string, active?: boolean }} changes - Fields to overwrite on the record.
   * @returns {{ brand_id: string, name: string, active: boolean } | null} Updated brand, or null if not found.
   */
  function update(draft, id, changes) {
    const brands = draft[COLLECTION];
    const index = brands.findIndex((brand) => brand.brand_id === id);

    if (index === -1) {
      return null;
    }

    const updated = {
      ...brands[index],
      ...changes,
    };
    brands[index] = updated;
    return updated;
  }

  return {
    list,
    getById,
    listInDraft,
    getByIdInDraft,
    insert,
    update,
  };
}
