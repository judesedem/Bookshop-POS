// Purpose: Handle HTTP requests and responses for /api/v1/auth endpoints.
// Thin handlers that delegate credential verification to auth.service.js and never log secrets.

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
    const result = await authService.login(req.validated.body);
    return res.status(200).json({ data: result });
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
