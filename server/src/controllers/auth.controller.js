// Purpose: Handle HTTP requests and responses for /api/v1/auth endpoints.
// Logs failed login attempts at warn level (request_id, ip, reason) without ever logging passwords or tokens.

import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Create the authentication controller bound to an auth service instance.
 *
 * @param {ReturnType<import('../services/auth.service.js').createAuthService>} authService - Auth service.
 * @returns {{
 *   login: import('express').RequestHandler,
 *   me: import('express').RequestHandler,
 * }} Express route handlers for auth.
 */
export function createAuthController(authService) {
  /**
   * Handle POST /api/v1/auth/login.
   *
   * @param {import('express').Request} req - Incoming HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {Promise<import('express').Response>} 200 response with { token, expires_in }.
   */
  async function login(req, res) {
    try {
      const result = await authService.login(req.validated.body);
      return res.status(200).json({ data: result });
    } catch (err) {
      if (err instanceof AppError && err.status === 401) {
        const requestLogger = req.log || logger;
        // Why: Logging failed logins at warn level helps spot brute-force attempts while
        // keeping passwords and raw request bodies completely out of logs.
        requestLogger.warn(
          {
            request_id: req.id,
            ip: req.ip,
            reason: 'invalid_credentials',
          },
          'Failed login attempt',
        );
      }
      throw err;
    }
  }

  /**
   * Handle GET /api/v1/auth/me (requires requireAuth middleware).
   *
   * @param {import('express').Request} req - Incoming authenticated HTTP request.
   * @param {import('express').Response} res - Outgoing HTTP response.
   * @returns {import('express').Response} 200 response with the current username.
   */
  function me(req, res) {
    return res.status(200).json({
      data: {
        username: req.user.username,
      },
    });
  }

  return {
    login,
    me,
  };
}
