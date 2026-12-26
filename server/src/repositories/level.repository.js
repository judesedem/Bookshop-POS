// Purpose: Data access helpers for the singular `level` collection in jsonStore.
// Contains no business rules or AppError throws so services stay clean.

/**
 * Create a level repository bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Level data access methods.
 */
export function createLevelRepository(store) {
  /**
   * Read levels from a store snapshot or transaction draft.
   * @param {object} db - Store snapshot or draft.
   * @returns {Array<object>} Array of level records.
   */
  function listFrom(db) {
    return Array.isArray(db.level) ? db.level : [];
  }

  /**
   * Read all levels from the store.
   * @returns {Array<object>} Array of level records.
   */
  function list() {
    const items = store.read('level');
    return Array.isArray(items) ? items : [];
  }

  /**
   * Find a level by ID in a snapshot or draft.
   * @param {object} db - Store snapshot or draft.
   * @param {string} levelId - Level UUID.
   * @returns {object | undefined} Matching level or undefined.
   */
  function getByIdInDraft(db, levelId) {
    return listFrom(db).find((item) => item.level_id === levelId);
  }

  /**
   * Find a level by ID from the store.
   * @param {string} levelId - Level UUID.
   * @returns {object | undefined} Matching level or undefined.
   */
  function getById(levelId) {
    return list().find((item) => item.level_id === levelId);
  }

  /**
   * Find a level by case-insensitive name inside a draft.
   * @param {object} draft - Mutable transaction draft.
   * @param {string} name - Candidate level name.
   * @returns {object | undefined} Matching level or undefined.
   */
  function findByNameInDraft(draft, name) {
    const target = name.trim().toLowerCase();
    return listFrom(draft).find((item) => item.name.trim().toLowerCase() === target);
  }

  /**
   * Insert a new level record into a draft.
   * @param {object} draft - Mutable transaction draft.
   * @param {object} level - Plain JSON level record.
   * @returns {object} Inserted level record.
   */
  function insert(draft, level) {
    if (!Array.isArray(draft.level)) {
      draft.level = [];
    }
    draft.level.push(level);
    return level;
  }

  /**
   * Update a level record inside a draft.
   * @param {object} draft - Mutable transaction draft.
   * @param {string} levelId - Level UUID.
   * @param {object} patch - Fields to merge.
   * @returns {object | undefined} Updated record or undefined.
   */
  function update(draft, levelId, patch) {
    const items = listFrom(draft);
    const index = items.findIndex((item) => item.level_id === levelId);
    if (index === -1) return undefined;
    items[index] = { ...items[index], ...patch };
    return items[index];
  }

  return { list, listFrom, getById, getByIdInDraft, findByNameInDraft, insert, update };
}
