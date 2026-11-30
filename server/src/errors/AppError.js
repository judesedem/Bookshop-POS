// Purpose: Define the custom AppError class used across all layers for expected HTTP errors.
// Throwing or passing an AppError lets the central error handler return a consistent JSON shape.

export class AppError extends Error {
  /**
   * Create an operational HTTP error that can be safely returned to API clients.
   *
   * @param {number} status - HTTP status code (for example 400, 404, 409, or 500).
   * @param {string} code - Short machine-readable error code (for example "NOT_FOUND").
   * @param {string} message - Clear human-readable explanation of what went wrong.
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}
