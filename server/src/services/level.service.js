// Purpose: Business rules for class/education levels (e.g., Primary 1, JHS 1).
// All check-and-write operations run inside store.transaction() to prevent races.

import { AppError } from '../errors/AppError.js';
import { createLevelRepository } from '../repositories/level.repository.js';
import { generateId } from '../utils/id.js';

/**
 * Create a level service bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Level service methods.
 */
export function createLevelService(store) {
  const repo = createLevelRepository(store);

  /**
   * List levels with optional active status filter.
   * @param {{ active?: boolean }} [query={}] - Validated query params.
   * @returns {Promise<Array<object>>} Matching level records.
   */
  async function listLevels(query = {}) {
    const all = repo.list();
    if (typeof query.active === 'boolean') {
      return all.filter((item) => item.active === query.active);
    }
    return all;
  }

  /**
   * Fetch a single level by ID.
   * @param {string} levelId - Level UUID.
   * @returns {Promise<object>} Level record.
   */
  async function getLevel(levelId) {
    const level = repo.getById(levelId);
    if (!level) {
      throw new AppError(404, 'NOT_FOUND', 'Level not found');
    }
    return level;
  }

  /**
   * Create a new level if its name is unique (case-insensitive).
   * @param {{ name: string }} input - Validated request body.
   * @returns {Promise<object>} Created level record.
   */
  async function createLevel(input) {
    return store.transaction((draft) => {
      const existing = repo.findByNameInDraft(draft, input.name);
      if (existing) {
        throw new AppError(409, 'CONFLICT', 'A level with this name already exists');
      }

      const record = {
        level_id: generateId(),
        name: input.name.trim(),
        active: true,
      };

      return repo.insert(draft, record);
    });
  }

  /**
   * Partially update a level's name or active status.
   * @param {string} levelId - Level UUID.
   * @param {{ name?: string, active?: boolean }} patch - Validated update fields.
   * @returns {Promise<object>} Updated level record.
   */
  async function updateLevel(levelId, patch) {
    return store.transaction((draft) => {
      const current = repo.getByIdInDraft(draft, levelId);
      if (!current) {
        throw new AppError(404, 'NOT_FOUND', 'Level not found');
      }

      if (patch.name !== undefined) {
        const duplicate = repo.findByNameInDraft(draft, patch.name);
        if (duplicate && duplicate.level_id !== levelId) {
          throw new AppError(409, 'CONFLICT', 'A level with this name already exists');
        }
      }

      return repo.update(draft, levelId, {
        ...patch,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      });
    });
  }

  return { listLevels, getLevel, createLevel, updateLevel };
}
