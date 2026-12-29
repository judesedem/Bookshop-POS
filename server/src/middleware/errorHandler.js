// Purpose: Provide the single central Express error-handling middleware for the API.
// Converts AppError, invalid JSON bodies, framework 4xx errors (413, 415, bad URLs), and unexpected
// failures into { error: { code, message, details? } }.

import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Read the HTTP status that body-parser, http-errors, or the Express router attached to an error.
 *
 * @param {{ status?: unknown, statusCode?: unknown }} err - Error passed to the error handler.
 * @returns {number | null} Status code, or null when the error carries none.
 */
function getErrorStatus(err) {
  const status = err?.status ?? err?.statusCode;
  return Number.isInteger(status) ? status : null;
}

/**
 * Translate a framework client error (4xx) into our safe, stable API error shape.
 *
 * @param {Error & { status?: number, statusCode?: number, type?: string }} err - Error to inspect.
 * @returns {{ status: number, code: string, message: string } | null} Client error, or null for server errors.
 */
function toClientError(err) {
  const status = getErrorStatus(err);
  if (status === null || status < 400 || status >= 500) {
    return null;
  }

  // Why: Use our own fixed messages rather than err.message so library wording or internal
  // details never reach the client, and front ends can rely on stable codes.
  if (status === 413 || err.type === 'entity.too.large') {
    return {
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large. Send fewer items in one request.',
    };
  }

  if (status === 415) {
    return {
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Request body encoding is not supported. Send UTF-8 encoded JSON.',
    };
  }

  if (err instanceof URIError) {
    return {
      status: 400,
      code: 'BAD_REQUEST',
      message: 'The request URL is not valid. Check the link and try again.',
    };
  }

  return {
    status,
    code: 'BAD_REQUEST',
    message: 'The request could not be processed. Check it and try again.',
  };
}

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
    // Why: details is only sent when there is something field-specific to show, so simple
    // errors such as 401 and 404 keep the short { code, message } shape.
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details?.length ? { details: err.details } : {}),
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

  // Why: body-parser and the Express router report client mistakes (body too large, bad
  // charset, broken URL encoding) as errors with a 4xx status. They are not server bugs, so
  // return the real status with a clear code instead of a misleading 500 and an error-level log.
  const clientError = toClientError(err);
  if (clientError) {
    return res.status(clientError.status).json({
      error: {
        code: clientError.code,
        message: clientError.message,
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
