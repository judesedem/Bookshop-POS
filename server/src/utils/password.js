// Purpose: Hash and verify shopkeeper passwords using Node's built-in crypto.scrypt.
// Uses a random salt per hash and timingSafeEqual so timing attacks cannot guess passwords.

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Why: OWASP's Password Storage Cheat Sheet sets scrypt N=2^17, r=8, p=1 as the minimum. One hash
// takes about 0.3 s and 128 MB of memory, which is fine for one login at a time.
export const SCRYPT_PARAMS = Object.freeze({ N: 2 ** 17, r: 8, p: 1 });
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

// Why: Stored hashes come from configuration, but a typo such as N=2^30 must not make every
// login allocate gigabytes, so parameters outside these bounds are treated as invalid.
const MAX_N = 2 ** 20;
const MAX_R = 32;
const MAX_P = 16;
const HEX_PATTERN = /^[0-9a-f]+$/i;

/**
 * Build a dummy hash with the same cost as a real one, for logins with an unknown username.
 *
 * @param {string} [storedHash] - The configured hash whose cost to copy (current default if invalid).
 * @returns {string} A well-formed hash that no password matches in practice.
 */
export function createDummyHash(storedHash) {
  // Why: The dummy must cost exactly what the real check costs; otherwise a fast reply would
  // tell an attacker that the username does not exist.
  const { N, r, p } = parseStoredHash(storedHash)?.params ?? SCRYPT_PARAMS;
  return `scrypt$N=${N},r=${r},p=${p}$${'0'.repeat(SALT_BYTES * 2)}$${'0'.repeat(KEY_LENGTH * 2)}`;
}

export const DUMMY_PASSWORD_HASH = createDummyHash();

/**
 * Check whether a stored hash is a well-formed scrypt hash within the accepted cost bounds.
 *
 * @param {string} storedHash - Stored hash string.
 * @returns {boolean} True when it can be used for login.
 */
export function isValidPasswordHash(storedHash) {
  return parseStoredHash(storedHash) !== null;
}

/**
 * Check whether a stored hash uses a lower cost than the current default and should be regenerated.
 *
 * @param {string} storedHash - Stored hash string.
 * @returns {boolean} True when any of N, r or p is below the current default.
 */
export function needsRehash(storedHash) {
  const parsed = parseStoredHash(storedHash);
  if (!parsed) {
    return false;
  }
  const { N, r, p } = parsed.params;
  return N < SCRYPT_PARAMS.N || r < SCRYPT_PARAMS.r || p < SCRYPT_PARAMS.p;
}

/**
 * Check that a number is a power of two greater than 1 (scrypt's rule for N).
 *
 * @param {number} value - Candidate N.
 * @returns {boolean} True for 2, 4, 8, ...
 */
function isPowerOfTwo(value) {
  return Number.isSafeInteger(value) && value > 1 && Number.isInteger(Math.log2(value));
}

/**
 * Check scrypt cost parameters against the bounds this module accepts.
 *
 * @param {{ N: number, r: number, p: number }} params - Candidate cost parameters.
 * @returns {boolean} True when N, r and p are all within bounds.
 */
function areValidScryptParams({ N, r, p }) {
  return (
    isPowerOfTwo(N) &&
    N <= MAX_N &&
    Number.isInteger(r) &&
    r >= 1 &&
    r <= MAX_R &&
    Number.isInteger(p) &&
    p >= 1 &&
    p <= MAX_P
  );
}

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
    // Why: Node's default scrypt memory limit is 32 MB, below the 128 * N * r bytes that
    // N=2^17, r=8 needs, so the limit is raised to fit the parameters (with headroom).
    const options = { ...params, maxmem: 256 * params.N * params.r };
    scrypt(password, saltHex, KEY_LENGTH, options, (err, derivedKey) => {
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
 * @param {{ params?: { N: number, r: number, p: number } }} [options] - Cost override. Only the
 *   test suite passes one, to keep repeated logins fast; production always uses SCRYPT_PARAMS.
 * @returns {Promise<string>} Formatted hash string: scrypt$N=...,r=...,p=...$<salt>$<hash>.
 */
export async function hashPassword(password, { params: costOverride } = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }

  const params = { ...(costOverride ?? SCRYPT_PARAMS) };
  // Why: Same bounds as stored hashes, so an override never makes a hash that login refuses.
  if (!areValidScryptParams(params)) {
    throw new Error('Invalid scrypt cost parameters.');
  }

  const saltHex = randomBytes(SALT_BYTES).toString('hex');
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
    !areValidScryptParams(paramEntries) ||
    !HEX_PATTERN.test(saltHex ?? '') ||
    !HEX_PATTERN.test(hashHex ?? '') ||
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
