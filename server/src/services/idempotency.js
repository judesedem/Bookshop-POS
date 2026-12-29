// Purpose: Shared helpers for Idempotency-Key replays on money and stock writes.
// A retried request with the same key returns the original record instead of recording it twice.

import { detail, errorWithDetails } from '../errors/fieldErrors.js';
import { normalizeToUtcIso } from '../utils/dates.js';

/**
 * Throw 422 when an Idempotency-Key is reused with a different request.
 *
 * @param {string} idempotencyKey - Validated UUID from the Idempotency-Key header.
 * @param {boolean} isSameRequest - Whether the incoming request matches the stored record.
 * @returns {void}
 */
export function assertSameIdempotentRequest(idempotencyKey, isSameRequest) {
  // Why: Reusing a key for a different payment or delivery is a client bug. Silently returning
  // the old record would hide that the new one was never saved, so refuse it loudly instead.
  if (!isSameRequest) {
    throw errorWithDetails(422, 'UNPROCESSABLE_ENTITY', [
      detail(
        'idempotency-key',
        'IDEMPOTENCY_KEY_REUSED',
        `Idempotency-Key "${idempotencyKey}" was already used with a different request.`,
        {},
        'headers',
      ),
    ]);
  }
}

/**
 * Compare an optional client-supplied timestamp with the stored one.
 *
 * @param {string | undefined} incomingDate - Optional ISO date from the retried request.
 * @param {string} storedDate - UTC ISO datetime stored on the original record.
 * @returns {boolean} True when the date was omitted or normalizes to the stored value.
 */
export function isSameOptionalDate(incomingDate, storedDate) {
  // Why: When the client omits the date, the server used "now" on the first attempt, so a retry
  // a few seconds later must still count as the same request.
  return incomingDate === undefined || normalizeToUtcIso(incomingDate) === storedDate;
}

/**
 * Normalize an optional free-text field the same way the services store it.
 *
 * @param {string | undefined} value - Optional trimmed text from the request.
 * @returns {string | null} Stored form of the text.
 */
export function toStoredOptionalText(value) {
  return value === undefined || value === '' ? null : value;
}
