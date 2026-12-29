// Purpose: Implement business rules for class levels such as "JHS 1" (unique names, natural order, 404/409).
// Every write runs inside store.transaction() so uniqueness checks and saves happen together safely.

import { AppError } from '../errors/AppError.js';
import { fieldConflict } from '../errors/fieldErrors.js';
import { createLevelRepository } from '../repositories/level.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { containsText } from '../utils/text.js';
import { compareNames } from './masterData.js';

/**
 * Create the level service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listLevels: (filters?: { active?: boolean }) => Array<Record<string, unknown>>,
 *   getLevelById: (id: string) => Record<string, unknown>,
 *   createLevel: (input: { name: string }) => Promise<Record<string, unknown>>,
 *   updateLevel: (id: string, changes: Record<string, unknown>) => Promise<Record<string, unknown>>,
 * }} Level service.
 */
export function createLevelService(store) {
  const levelRepository = createLevelRepository(store);

  function assertUniqueName(draft, name, excludeId = null) {
    const clash = levelRepository
      .listInDraft(draft)
      .some((level) => level.level_id !== excludeId && compareNames(level.name, name) === 0);
    if (clash) {
      throw fieldConflict('name', 'DUPLICATE', `A level named "${name}" already exists.`);
    }
  }

  // Why: Levels are a short pick list (about 15), so they are returned whole, in natural order.
  function listLevels({ q, active, page, limit } = {}) {
    const levels = levelRepository
      .list()
      .filter((level) => active === undefined || level.active === active)
      .filter((level) => q === undefined || containsText(level.name, q))
      .sort((a, b) => compareNames(a.name, b.name));
    return paginate(levels, { page, limit });
  }

  function getLevelById(id) {
    const level = levelRepository.getById(id);
    if (!level) {
      throw new AppError(404, 'NOT_FOUND', `Level "${id}" not found.`);
    }
    return level;
  }

  async function createLevel({ name }) {
    return store.transaction((draft) => {
      assertUniqueName(draft, name);
      return levelRepository.insert(draft, { level_id: generateId(), name, active: true });
    });
  }

  async function updateLevel(id, changes) {
    return store.transaction((draft) => {
      if (!levelRepository.getByIdInDraft(draft, id)) {
        throw new AppError(404, 'NOT_FOUND', `Level "${id}" not found.`);
      }
      if (changes.name !== undefined) {
        assertUniqueName(draft, changes.name, id);
      }
      return levelRepository.update(draft, id, changes);
    });
  }

  return { listLevels, getLevelById, createLevel, updateLevel };
}
