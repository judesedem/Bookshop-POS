// Purpose: Handle shopkeeper login verification and HS256 JWT token issuance.
// Runs scrypt verification even on unknown usernames so response timing stays similar.

import jwt from 'jsonwebtoken';
import { AppError } from '../errors/AppError.js';
import { createDummyHash, verifyPassword } from '../utils/password.js';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid username or password';

/**
 * Create the authentication service for the single shopkeeper account.
 *
 * @param {{
 *   jwtSecret: string,
 *   jwtExpiresIn: string,
 *   shopUsername: string,
 *   shopPasswordHash: string,
 * }} config - Validated auth configuration.
 * @returns {{
 *   login: (credentials: { username: string, password: string }) => Promise<{ token: string, expires_in: string }>,
 * }} Auth service methods.
 */
export function createAuthService({ jwtSecret, jwtExpiresIn, shopUsername, shopPasswordHash }) {
  // Why: Built once, with the configured hash's own cost, so an unknown username takes as long.
  const dummyHash = createDummyHash(shopPasswordHash);

  /**
   * Verify shopkeeper credentials and issue a signed HS256 JWT.
   *
   * @param {{ username: string, password: string }} credentials - Validated login input.
   * @returns {Promise<{ token: string, expires_in: string }>} Signed token and expiry string.
   */
  async function login({ username, password }) {
    const usernameMatches = Boolean(shopUsername) && username === shopUsername;

    // Why: Always run scrypt even when the username is wrong so an attacker cannot
    // tell whether a username exists by measuring how fast the server replies.
    const hashToCheck = usernameMatches && shopPasswordHash ? shopPasswordHash : dummyHash;
    const passwordMatches = await verifyPassword(password, hashToCheck);

    if (!usernameMatches || !passwordMatches) {
      // Why: Return the exact same 401 message for both wrong username and wrong password
      // so we never reveal which one failed.
      throw new AppError(401, 'UNAUTHORIZED', INVALID_CREDENTIALS_MESSAGE);
    }

    const token = jwt.sign({ sub: shopUsername }, jwtSecret, {
      algorithm: 'HS256',
      expiresIn: jwtExpiresIn,
    });

    return {
      token,
      expires_in: jwtExpiresIn,
    };
  }

  return {
    login,
  };
}
