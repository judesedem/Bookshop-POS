// Purpose: Unit tests for the shared paginate() helper in src/utils/pagination.js.
// Covers empty lists, exact multiples, last partial pages, and pages beyond the end of the dataset.

import { describe, expect, it } from 'vitest';
import { paginate } from '../src/utils/pagination.js';

describe('utils/pagination', () => {
  it('handles an empty list with total_pages = 0', () => {
    expect(paginate([], { page: 1, limit: 20 })).toEqual({
      data: [],
      meta: {
        page: 1,
        limit: 20,
        total: 0,
        total_pages: 0,
      },
    });
  });

  it('paginates an exact multiple of limit cleanly', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];

    expect(paginate(items, { page: 1, limit: 3 })).toEqual({
      data: ['a', 'b', 'c'],
      meta: { page: 1, limit: 3, total: 6, total_pages: 2 },
    });

    expect(paginate(items, { page: 2, limit: 3 })).toEqual({
      data: ['d', 'e', 'f'],
      meta: { page: 2, limit: 3, total: 6, total_pages: 2 },
    });
  });

  it('returns the remaining items on a partial last page', () => {
    const items = [1, 2, 3, 4, 5];

    expect(paginate(items, { page: 3, limit: 2 })).toEqual({
      data: [5],
      meta: { page: 3, limit: 2, total: 5, total_pages: 3 },
    });
  });

  it('returns empty data with accurate meta when page is beyond the last page', () => {
    const items = [1, 2, 3, 4, 5];

    expect(paginate(items, { page: 5, limit: 2 })).toEqual({
      data: [],
      meta: { page: 5, limit: 2, total: 5, total_pages: 3 },
    });
  });
});
