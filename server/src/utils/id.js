// Purpose: Generate unique server-side IDs for records across all collections.
// Centralizing ID creation here keeps every repository using the same UUID v4 format.

import { randomUUID } from 'node:crypto';

/**
 * Generate a new random UUID v4 string.
 *
 * @returns {string} Newly generated UUID string.
 */
export function generateId() {
  // Why: Node's built-in crypto.randomUUID() uses cryptographically strong randomness
  // and needs no extra npm package. Generating IDs on the server ensures clients cannot
  // forge or collide primary keys.
  return randomUUID();
}
