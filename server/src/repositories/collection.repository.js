// Purpose: Shared data-access functions for one JSON store collection keyed by a single ID field.
// Master-data repositories (suppliers, customers, levels, attributes, products) build on this.

/**
 * Create basic read and draft-mutation helpers for one collection.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @param {string} collection - Collection name, such as "supplier".
 * @param {string} idField - Primary-key field, such as "supplier_id".
 * @returns {{
 *   list: () => Array<Record<string, unknown>>,
 *   getById: (id: string) => Record<string, unknown> | null,
 *   listInDraft: (draft: Record<string, unknown>) => Array<Record<string, unknown>>,
 *   getByIdInDraft: (draft: Record<string, unknown>, id: string) => Record<string, unknown> | null,
 *   insert: (draft: Record<string, unknown>, record: Record<string, unknown>) => Record<string, unknown>,
 *   update: (
 *     draft: Record<string, unknown>,
 *     id: string,
 *     changes: Record<string, unknown>,
 *   ) => Record<string, unknown> | null,
 * }} Collection helpers.
 */
export function createCollectionRepository(store, collection, idField) {
  function list() {
    return store.read(collection);
  }

  function getById(id) {
    return store.read(collection).find((record) => record[idField] === id) ?? null;
  }

  // Why: Services check uniqueness inside store.transaction() using the draft, so two requests
  // at the same moment cannot both pass the check and save duplicates.
  function listInDraft(draft) {
    return draft[collection];
  }

  function getByIdInDraft(draft, id) {
    return draft[collection].find((record) => record[idField] === id) ?? null;
  }

  function insert(draft, record) {
    draft[collection].push(record);
    return record;
  }

  function update(draft, id, changes) {
    const records = draft[collection];
    const index = records.findIndex((record) => record[idField] === id);

    if (index === -1) {
      return null;
    }

    records[index] = { ...records[index], ...changes };
    return records[index];
  }

  return { list, getById, listInDraft, getByIdInDraft, insert, update };
}
