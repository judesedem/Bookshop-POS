// Purpose: Hash and verify shopkeeper passwords using Node's built-in crypto.scrypt.
// Uses a random salt per hash and timingSafeEqual so timing attacks cannot guess passwords.

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

// Why: When a login fails because the username does not exist, we still run scrypt
// against this dummy hash so an attacker cannot tell valid usernames apart by response time.
export const DUMMY_PASSWORD_HASH =
  'scrypt$N=16384,r=8,p=1$00000000000000000000000000000000$' + '0'.repeat(KEY_LENGTH * 2);

/**
 * Derive a scrypt key asynchronously so hashing does not block the Node.js event loop.
 *
 * @param {string} password - Plaintext password to derive a key from.
 * @param {string} saltHex - Hex-encoded salt string.
 * @param {{ N: number, r: number, p: number }} params - Scrypt cost parameters.
 * @returns {Promise<Buffer>} Derived key bytes.
 */
function deriveKey(password, saltHex, params) {
  return new Promise((resolve, reject) => {
    scrypt(password, saltHex, KEY_LENGTH, params, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Hash a plaintext password with a fresh random salt using scrypt.
 *
 * @param {string} password - Plaintext password to hash.
 * @returns {Promise<string>} Formatted hash string: scrypt$N=...,r=...,p=...$<salt>$<hash>.
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }

  const saltHex = randomBytes(SALT_BYTES).toString('hex');
  const params = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P };
  const derivedKey = await deriveKey(password, saltHex, params);

  return `scrypt$N=${params.N},r=${params.r},p=${params.p}$${saltHex}$${derivedKey.toString('hex')}`;
}

/**
 * Parse a stored scrypt hash string into its parameters, salt, and expected key bytes.
 *
 * @param {string} storedHash - Stored hash in scrypt$<params>$<salt>$<hash> format.
 * @returns {{ params: { N: number, r: number, p: number }, saltHex: string, keyBuffer: Buffer } | null}
 */
function parseStoredHash(storedHash) {
  if (typeof storedHash !== 'string') {
    return null;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') {
    return null;
  }

  const [, paramString, saltHex, hashHex] = parts;
  const paramEntries = Object.fromEntries(
    paramString.split(',').map((pair) => {
      const [key, value] = pair.split('=');
      return [key, Number(value)];
    }),
  );

  if (
    !Number.isInteger(paramEntries.N) ||
    !Number.isInteger(paramEntries.r) ||
    !Number.isInteger(paramEntries.p) ||
    !saltHex ||
    !hashHex ||
    hashHex.length % 2 !== 0
  ) {
    return null;
  }

  return {
    params: { N: paramEntries.N, r: paramEntries.r, p: paramEntries.p },
    saltHex,
    keyBuffer: Buffer.from(hashHex, 'hex'),
  };
}

/**
 * Verify a plaintext password against a stored scrypt hash using constant-time comparison.
 *
 * @param {string} password - Plaintext password supplied by the user.
 * @param {string} storedHash - Stored hash in scrypt$<params>$<salt>$<hash> format.
 * @returns {Promise<boolean>} True if the password matches the stored hash.
 */
export async function verifyPassword(password, storedHash) {
  const parsed = parseStoredHash(storedHash);
  if (!parsed || typeof password !== 'string') {
    return false;
  }

  const derivedKey = await deriveKey(password, parsed.saltHex, parsed.params);

  // Why: timingSafeEqual throws if two buffers have different lengths, so check length first.
  if (derivedKey.length !== parsed.keyBuffer.length) {
    return false;
  }

  return timingSafeEqual(derivedKey, parsed.keyBuffer);
}
