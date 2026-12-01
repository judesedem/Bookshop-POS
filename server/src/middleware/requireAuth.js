// Purpose: Verify Bearer JWT tokens on protected API routes and attach req.user.
// Accepts HS256 tokens only and forwards a 401 AppError for missing, malformed, expired, or tampered tokens.

import jwt from 'jsonwebtoken';
import { AppError } from '../errors/AppError.js';

/**
 * Extract the raw JWT token from an "Authorization: Bearer <token>" header.
 *
 * @param {string | undefined} headerValue - Raw Authorization header value.
 * @returns {string | null} Extracted token string, or null if missing/malformed.
 */
function extractBearerToken(headerValue) {
  if (typeof headerValue !== 'string') {
    return null;
  }

  const parts = headerValue.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || parts[1].length === 0) {
    return null;
  }

  return parts[1];
}

/**
 * Create Express middleware that requires a valid HS256 Bearer JWT.
 *
 * @param {{ jwtSecret: string }} options - Auth configuration containing the signing secret.
 * @returns {import('express').RequestHandler} Express middleware function.
 */
export function createRequireAuth({ jwtSecret }) {
  return (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);

    if (!token) {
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
        return next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token.'));
      }

      req.user = { username: payload.sub };
      return next();
    } catch {
      return next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token.'));
    }
  };
}
