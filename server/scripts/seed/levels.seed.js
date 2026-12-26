// Purpose: Seed default Ghana school levels idempotently.

import { generateId } from '../../src/utils/id.js';

const DEFAULT_LEVELS = ['Primary 1', 'Primary 6', 'JHS 1', 'SHS 1'];

/**
 * Seed default levels into the data store idempotently.
 *
 * @param {import('../../src/store/index.js').store} store - Initialized data store instance.
 * @returns {Promise<{ resource: string, added: string[], skipped: string[] }>} Summary of seeded levels.
 */
export async function seedLevels(store) {
  const added = [];
  const skipped = [];

  await store.transaction((draft) => {
    draft.level = Array.isArray(draft.level) ? draft.level : [];

    for (const name of DEFAULT_LEVELS) {
      const exists = draft.level.some((l) => l.name.toLowerCase() === name.toLowerCase());
      if (exists) {
        skipped.push(name);
      } else {
        draft.level.push({ level_id: generateId(), name, active: true });
        added.push(name);
      }
    }
  });

  return { resource: 'levels', added, skipped };
}