// Purpose: Load the lists that forms pick from (levels, brands, publishers, attributes)
// in one call, so dialogs show consistent options.

import { listAll } from '../api/shop.js';

/**
 * Fetch every picker list in parallel (active records only).
 *
 * @returns {Promise<{ levels: any[], brands: any[], suppliers: any[], attributes: any[] }>} Lists.
 */
export async function loadCatalog() {
  const active = { active: true };
  const [levels, brands, suppliers, attributes] = await Promise.all([
    listAll('/levels', active),
    listAll('/brands', active),
    listAll('/suppliers', active),
    listAll('/attributes', active),
  ]);
  return {
    levels,
    brands,
    suppliers: suppliers.sort((a, b) => a.name.localeCompare(b.name)),
    attributes,
  };
}
