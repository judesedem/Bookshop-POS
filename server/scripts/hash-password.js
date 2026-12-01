// Purpose: CLI helper ("npm run hash-password -- <password>") that prints a scrypt password hash.
// Paste the printed hash into SHOP_PASSWORD_HASH inside your local server/.env file.

import { hashPassword } from '../src/utils/password.js';

/**
 * Read the password from the CLI argument and print its scrypt hash to stdout.
 *
 * @returns {Promise<void>}
 */
async function main() {
  const password = process.argv[2];

  if (!password) {
    console.error('Usage: npm run hash-password -- "<your-password>"');
    process.exitCode = 1;
    return;
  }

  // Why: Only print the final hash (never echo the plaintext password back to the terminal).
  const hash = await hashPassword(password);
  console.log(hash);
}

main().catch((err) => {
  console.error('Failed to hash password:', err.message);
  process.exit(1);
});
