// Purpose: Small React hooks shared by pages: loading API data, debouncing input,
// media queries and keeping state in localStorage.

import { useCallback, useEffect, useRef, useState } from 'react';
import { uuid } from './format.js';

/**
 * Load data from an async function and expose loading/error/reload.
 * Stale responses (from an older call) are ignored so fast filter changes never flicker.
 *
 * @template T
 * @param {() => Promise<T>} loader - Function that fetches the data.
 * @param {unknown[]} deps - Values that trigger a reload when they change.
 * @returns {{ data: T | undefined, error: Error | null, loading: boolean, reload: () => Promise<void>, setData: Function }}
 */
export function useApi(loader, deps) {
  const [data, setData] = useState(undefined);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const callId = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    const id = ++callId.current;
    setLoading(true);
    try {
      const result = await loaderRef.current();
      if (id === callId.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (id === callId.current) setError(err);
    } finally {
      if (id === callId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    // Why: The caller lists exactly which values should trigger a reload, so ESLint cannot check them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

/**
 * Debounce a fast-changing value.
 *
 * @template T
 * @param {T} value - Value.
 * @param {number} [delay=250] - Delay in ms.
 * @returns {T} Debounced value.
 */
export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Track a CSS media query.
 *
 * @param {string} query - Media query.
 * @returns {boolean} Whether it matches.
 */
export function useMediaQuery(query) {
  const get = () => typeof window !== 'undefined' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/**
 * Idempotency-Key for a dialog's form: a new one each time it opens, the same one for every retry
 * while it stays open, so a double tap or a lost connection never records the entry twice.
 *
 * @param {boolean} open - Whether the dialog is open.
 * @returns {import('react').RefObject<string | null>} Ref holding the key.
 */
export function useSubmitKey(open) {
  const key = useRef(null);
  useEffect(() => {
    if (open) key.current = uuid();
  }, [open]);
  return key;
}

/**
 * useState that is saved to localStorage.
 *
 * @template T
 * @param {string} key - Storage key.
 * @param {T | (() => T)} initial - Initial value, or a function that makes it.
 * @returns {[T, (value: T | ((prev: T) => T)) => void]} State pair.
 */
export function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    const fallback = () => (typeof initial === 'function' ? initial() : initial);
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback() : JSON.parse(raw);
    } catch {
      return fallback();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage may be full or disabled; the app still works without persistence.
    }
  }, [key, value]);
  return [value, setValue];
}
