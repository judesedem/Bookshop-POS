// Purpose: Define the custom AppError class used across all layers for expected HTTP errors.
// Throwing or passing an AppError lets the central error handler return a consistent JSON shape.

/**
 * One machine-readable problem with one field of a request.
 *
 * @typedef {{
 *   field: string | null,
 *   location: 'body' | 'query' | 'params' | 'headers',
 *   code: string,
 *   message: string,
 *   [extra: string]: unknown,
 * }} ErrorDetail
 */

export class AppError extends Error {
  /**
   * @param {number} status - HTTP status code.
   * @param {string} code - Stable top-level error code, such as "VALIDATION_ERROR".
   * @param {string} message - Developer-facing summary.
   * @param {ErrorDetail[]} [details] - Optional per-field problems a form can show next to each input.
   */
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
