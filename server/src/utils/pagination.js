// Purpose: Provide one shared pagination helper so every paginated list uses identical meta math.
// Returns { data, meta: { page, limit, total, total_pages } } without duplicating offset/slice logic.

/**
 * Slice a pre-filtered, pre-sorted array into one page and compute pagination metadata.
 *
 * @template T
 * @param {T[]} items - Full ordered list of matching items.
 * @param {{ page?: number, limit?: number }} [options={}] - 1-based page number and page size.
 * @returns {{
 *   data: T[],
 *   meta: { page: number, limit: number, total: number, total_pages: number },
 * }} Sliced page and pagination metadata.
 */
export function paginate(items, { page = 1, limit = 20 } = {}) {
  const total = items.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const offset = (page - 1) * limit;

  return {
    data: items.slice(offset, offset + limit),
    meta: {
      page,
      limit,
      total,
      total_pages: totalPages,
    },
  };
}
