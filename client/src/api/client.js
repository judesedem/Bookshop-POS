// Purpose: One small fetch wrapper for the /api/v1 backend. It adds the login token, unwraps
// { data }, turns error envelopes into an ApiError, ends the session on 401 and times out slow requests.

import { ApiError, errorText } from './errors.js';
import { session } from './session.js';

export { ApiError };

const BASE = '/api/v1';
const TIMEOUT_MS = 15000;

/**
 * Build a query string, skipping empty values.
 *
 * @param {Record<string, unknown>} [params] - Query parameters.
 * @returns {string} "?a=1&b=2" or "".
 */
export function toQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/**
 * Send a request and return the parsed body ({ data, meta }).
 *
 * @param {string} method - HTTP method.
 * @param {string} path - Path under /api/v1.
 * @param {{ body?: unknown, key?: string, anonymous?: boolean }} [options] - Body, Idempotency-Key, and
 *   whether to send the request without a token (login only).
 * @returns {Promise<{ data: any, meta?: any, replayed: boolean }>} Parsed response.
 */
async function send(method, path, { body, key, anonymous = false } = {}) {
  const token = anonymous ? null : session.getToken();
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['Idempotency-Key'] = key;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  let text;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    // Why: Read the body inside the try, so a connection lost halfway also counts as "no answer".
    text = await response.text();
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ApiError(0, 'TIMEOUT', 'The shop system took too long to answer. Try again.');
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach the shop system. Check the connection and try again.',
    );
  } finally {
    clearTimeout(timer);
  }

  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const error = payload?.error;
    if (response.status === 401 && !anonymous) session.expire(token);
    throw new ApiError(
      response.status,
      error?.code ?? 'HTTP_ERROR',
      errorText(response.status, error),
      error?.details,
    );
  }
  // Why: A new record answers 201; 200 to a keyed write means the first attempt had already been saved.
  return { ...(payload ?? { data: null }), replayed: Boolean(key) && response.status === 200 };
}

export const api = {
  get: async (path, params) => (await send('GET', `${path}${toQuery(params)}`)).data,
  getWithMeta: (path, params) => send('GET', `${path}${toQuery(params)}`),
  post: async (path, body) => (await send('POST', path, { body })).data,
  patch: async (path, body) => (await send('PATCH', path, { body })).data,

  /**
   * POST a money or stock write that must never be recorded twice.
   *
   * @param {string} path - Path under /api/v1.
   * @param {unknown} body - JSON body.
   * @param {string} key - UUID for this form submission; reuse it on every retry.
   * @returns {Promise<{ data: any, replayed: boolean }>} Record, and whether it had already been saved.
   */
  postOnce(path, body, key) {
    if (!key) throw new Error(`POST ${path} needs an Idempotency-Key.`);
    return send('POST', path, { body, key });
  },

  /**
   * Log in and start the session.
   *
   * @param {string} username - Username.
   * @param {string} password - Password.
   * @returns {Promise<void>}
   */
  async login(username, password) {
    try {
      const { data } = await send('POST', '/auth/login', {
        body: { username, password },
        anonymous: true,
      });
      session.start(data.token);
    } catch (err) {
      if (err.status === 401) throw new ApiError(401, err.code, 'Wrong username or password.');
      if (err.status === 429)
        throw new ApiError(
          429,
          err.code,
          'Too many failed attempts. Wait 15 minutes and try again.',
        );
      throw err;
    }
  },
};
