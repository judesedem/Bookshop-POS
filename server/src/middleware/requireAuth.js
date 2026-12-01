// Purpose: Verify Bearer JWT tokens on protected API routes and attach req.user.
// Logs every rejected token at warn level (request_id, ip, reason) without ever logging the token itself.

import jwt from 'jsonwebtoken';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Extract the raw JWT token from an "Authorization: Bearer <token>" header.
 *
 * @param {string | undefined} headerValue - Raw Authorization header value.
 * @returns {{ token: string | null, reason: string | null }} Token or rejection reason.
 */
function extractBearerToken(headerValue) {
  if (typeof headerValue !== 'string' || headerValue.trim().length === 0) {
    return { token: null, reason: 'missing_token' };
  }

  const parts = headerValue.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || parts[1].length === 0) {
    return { token: null, reason: 'malformed_token' };
  }

  return { token: parts[1], reason: null };
}

/**
 * Log a rejected token event at warn level without including any secret token material.
 *
 * @param {import('express').Request} req - Incoming HTTP request.
 * @param {string} reason - Short machine-readable rejection reason.
 * @returns {void}
 */
function logRejectedToken(req, reason) {
  const requestLogger = req.log || logger;
  // Why: Recording request_id, ip, and a short reason lets us investigate auth failures
  // without ever writing raw Authorization headers or JWTs to logs.
  requestLogger.warn(
    {
      request_id: req.id,
      ip: req.ip,
      reason,
    },
    'Rejected authentication token',
  );
}

/**
 * Create Express middleware that requires a valid HS256 Bearer JWT.
 *
 * @param {{ jwtSecret: string }} options - Auth configuration containing the signing secret.
 * @returns {import('express').RequestHandler} Express middleware function.
 */
export function createRequireAuth({ jwtSecret }) {
  return (req, _res, next) => {
    const { token, reason } = extractBearerToken(req.headers.authorization);

    if (!token) {
      logRejectedToken(req, reason);
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }

    try {
      // Why: Explicitly pinning algorithms to ['HS256'] prevents algorithm-confusion attacks
      // (such as accepting unsigned "none" tokens).
      const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });

      if (
        !payload ||
        typeof payload !== 'object' ||
        typeof payload.sub !== 'string' ||
        !payload.sub
      ) {
        logRejectedToken(req, 'invalid_token_payload');
        return next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token.'));
      }

      req.user = { username: payload.sub };
      return next();
    } catch (err) {
      const rejectReason =
        err && err.name === 'TokenExpiredError' ? 'expired_token' : 'invalid_token';
      logRejectedToken(req, rejectReason);
      return next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token.'));
    }
  };
}
