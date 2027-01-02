// Purpose: Hold the login token for this browser tab and tell the app when it changes.
// sessionStorage keeps the shopkeeper logged in across refreshes, but not after the tab is closed.

const KEY = 'bspos.token';
const listeners = new Set();
let memoryToken = null;
let expired = false;

function read() {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    // Why: Storage can be blocked (private mode); the token then lives in memory only.
    return memoryToken;
  }
}

function write(token) {
  memoryToken = token;
  try {
    if (token) sessionStorage.setItem(KEY, token);
    else sessionStorage.removeItem(KEY);
  } catch {
    // The in-memory copy above still works.
  }
  listeners.forEach((listener) => listener());
}

export const session = {
  getToken: read,
  /** True when the last session was ended by the server rather than by logging out. */
  wasExpired: () => expired,
  start(token) {
    expired = false;
    write(token);
  },
  end() {
    expired = false;
    write(null);
  },
  /**
   * End the session after a 401.
   *
   * @param {string | null} usedToken - Token the refused request was sent with.
   */
  expire(usedToken) {
    // Why: A slow 401 for an old token must not log out someone who has just logged in again.
    if (!usedToken || usedToken !== read()) return;
    expired = true;
    write(null);
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
