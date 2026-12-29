// Purpose: Build AppErrors that carry per-field details, so a form can show each problem next to its input.
// Top-level code and message stay as before; details add a field path, a stable detail code and data.

import { AppError } from './AppError.js';

/**
 * Build one error detail.
 *
 * @param {string | null} field - Dotted field path, such as "lines.1.quantity", or null for the whole request.
 * @param {string} code - Stable UPPER_SNAKE detail code, such as "INSUFFICIENT_STOCK".
 * @param {string} message - Developer-facing description.
 * @param {Record<string, unknown>} [extra] - Machine-readable data, such as { available: 3 }.
 * @param {'body' | 'query' | 'params' | 'headers'} [location='body'] - Part of the request.
 * @returns {import('./AppError.js').ErrorDetail} Error detail.
 */
export function detail(field, code, message, extra = {}, location = 'body') {
  return { field, location, code, message, ...extra };
}

/**
 * Build an AppError from one or more details, using their messages as the top-level message.
 *
 * @param {number} status - HTTP status code.
 * @param {string} code - Top-level error code.
 * @param {import('./AppError.js').ErrorDetail[]} details - At least one detail.
 * @returns {AppError} Error ready to throw.
 */
export function errorWithDetails(status, code, details) {
  return new AppError(status, code, details.map((item) => item.message).join('; '), details);
}

/**
 * Build a 400 VALIDATION_ERROR for one field.
 *
 * @param {string | null} field - Dotted field path.
 * @param {string} code - Detail code.
 * @param {string} message - Developer-facing description.
 * @param {Record<string, unknown>} [extra] - Machine-readable data.
 * @returns {AppError} Error ready to throw.
 */
export function fieldError(field, code, message, extra = {}) {
  return errorWithDetails(400, 'VALIDATION_ERROR', [detail(field, code, message, extra)]);
}

/**
 * Build a 409 CONFLICT for one field, such as a duplicate name or a payment above the balance.
 *
 * @param {string | null} field - Dotted field path.
 * @param {string} code - Detail code.
 * @param {string} message - Developer-facing description.
 * @param {Record<string, unknown>} [extra] - Machine-readable data.
 * @returns {AppError} Error ready to throw.
 */
export function fieldConflict(field, code, message, extra = {}) {
  return errorWithDetails(409, 'CONFLICT', [detail(field, code, message, extra)]);
}

/**
 * Check that a referenced record exists and is active, returning a detail when it is not.
 *
 * @param {Record<string, unknown> | null | undefined} record - Looked-up record.
 * @param {string} field - Field holding the reference, such as "supplier_id".
 * @param {string} label - Record label for the message, such as "Supplier".
 * @param {string} id - Referenced ID.
 * @param {{ requireActive?: boolean }} [options] - Set requireActive false to allow inactive records.
 * @returns {import('./AppError.js').ErrorDetail | null} Detail, or null when the reference is fine.
 */
export function referenceProblem(record, field, label, id, { requireActive = true } = {}) {
  if (!record) {
    return detail(field, 'NOT_FOUND', `${label} "${id}" does not exist.`, { id });
  }
  if (requireActive && !record.active) {
    return detail(field, 'INACTIVE', `${label} "${id}" is inactive.`, { id });
  }
  return null;
}

/**
 * Throw a 400 VALIDATION_ERROR when a referenced record is missing or inactive.
 *
 * @param {Record<string, unknown> | null | undefined} record - Looked-up record.
 * @param {string} field - Field holding the reference.
 * @param {string} label - Record label for the message.
 * @param {string} id - Referenced ID.
 * @param {{ requireActive?: boolean }} [options] - Set requireActive false to allow inactive records.
 * @returns {void}
 */
export function assertReference(record, field, label, id, options) {
  const problem = referenceProblem(record, field, label, id, options);
  if (problem) {
    throw errorWithDetails(400, 'VALIDATION_ERROR', [problem]);
  }
}
