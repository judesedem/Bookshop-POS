// Purpose: Handle requests that do not match any registered route in the Express app.
// Forwards a 404 AppError to the central error handler so error responses stay consistent.

import { AppError } from '../errors/AppError.js';

/**
 * Express middleware that creates a 404 AppError for unmatched routes.
 *
 * @param {import('express').Request} req - Incoming HTTP request.
 * @param {import('express').Response} _res - Outgoing HTTP response (unused).
 * @param {import('express').NextFunction} next - Passes the 404 error to the error handler.
 * @returns {void}
 */
export function notFound(req, _res, next) {
  // Why: Forwarding to next(err) instead of calling res.status(404).json(...) here keeps
  // all error formatting in one place (errorHandler.js).
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}
