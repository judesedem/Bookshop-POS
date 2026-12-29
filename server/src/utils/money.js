// Purpose: Shared integer-pesewas safety check for totals computed on the server.
// Totals above Number.MAX_SAFE_INTEGER stop being exact, so balances and reports would silently drift.

/**
 * Check that a computed money total is an exact, non-negative integer number of pesewas.
 *
 * @param {number} value - Total in pesewas computed by a service.
 * @returns {boolean} True when the value is a safe non-negative integer.
 */
export function isSafeTotal(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
