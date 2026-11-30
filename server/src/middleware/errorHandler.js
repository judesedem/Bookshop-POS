// Purpose: Provide the single central Express error-handling middleware for the API.
// Converts AppError, invalid JSON bodies, and unexpected failures into { error: { code, message } }.

import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Central Express error handler that formats all errors into the standard API error envelope.
 *
 * @param {Error & { status?: number, body?: unknown }} err - Error thrown or passed to next(err).
 * @param {import('express').Request} req - Incoming HTTP request.
 * @param {import('express').Response} res - Outgoing HTTP response.
 * @param {import('express').NextFunction} _next - Required 4th argument for Express error middleware.
 * @returns {import('express').Response} JSON error response.
 */
// Why: Express only recognizes a function as error-handling middleware when it declares all
// four parameters (err, req, res, _next), even when _next is not called.
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }

  // Why: express.json() passes a SyntaxError with status 400 and a body property when a
  // client sends malformed JSON; return a clear 400 instead of treating it as a 500 bug.
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON.',
      },
    });
  }

  const requestLogger = req.log || logger;
  requestLogger.error({ err }, 'Unhandled error');

  // Why: Never send raw internal error messages or stack traces on 500 responses so we do
  // not leak implementation details to clients.
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    },
  });
}
