// Purpose: App-wide state: login session, shop details, preferences saved on this device, theme
// (light/dark/system), sidebar collapse, and toast notifications.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { api } from '../api/client.js';
import { session } from '../api/session.js';
import { loadShop } from '../api/shop.js';
import { useStoredState } from '../lib/hooks.js';

const AppContext = createContext(null);

// Why: The API has no settings endpoint, so these two are kept on this device.
const DEFAULT_PREFERENCES = {
  receipt_footer: 'Thank you for shopping with us.',
  default_low_stock_level: 5,
};

/**
 * Provide settings, theme, navigation and toast state to the whole app.
 *
 * @param {{ children: import('react').ReactNode }} props - Children.
 * @returns {import('react').JSX.Element} Provider.
 */
export function AppProvider({ children }) {
  const token = useSyncExternalStore(session.subscribe, session.getToken);
  const [username, setUsername] = useState('');
  const [shop, setShop] = useStoredState('bspos.shop', null);
  const [preferences, setPreferences] = useStoredState('bspos.preferences', DEFAULT_PREFERENCES);
  const [themePref, setThemePref] = useStoredState('bspos.theme', 'light');
  const [navCollapsed, setNavCollapsed] = useStoredState('bspos.navCollapsed', false);
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const reloadShop = useCallback(async () => {
    try {
      const latest = await loadShop();
      if (latest) setShop(latest);
    } catch {
      // Why: The shop name is only a heading; pages show their own errors when the server is down.
    }
  }, [setShop]);

  useEffect(() => {
    if (!token) return;
    api
      .get('/auth/me')
      .then((user) => setUsername(user.username))
      .catch(() => {}); // A 401 already returns to the login screen.
    reloadShop();
  }, [token, reloadShop]);

  const settings = useMemo(
    () => ({
      ...DEFAULT_PREFERENCES,
      ...preferences,
      shop_name: shop?.name || 'Book Shop POS',
      address: shop?.address ?? '',
      phone: shop?.phone ?? '',
      cashier_name: username || 'Shopkeeper',
    }),
    [preferences, shop, username],
  );

  // Apply the theme to <html data-theme> and follow the OS when "system" is chosen.
  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themePref === 'dark' || (themePref === 'system' && mql.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#0b1220' : '#132a5c');
    };
    apply();
    mql.addEventListener('change', apply);
    return () => mql.removeEventListener('change', apply);
  }, [themePref]);

  useEffect(() => {
    document.title = settings.shop_name;
  }, [settings.shop_name]);

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  /**
   * Show a toast.
   *
   * @param {{ type?: 'success' | 'error' | 'info' | 'warning', title: string, message?: string }} toast - Toast.
   */
  const notify = useCallback(
    (toast) => {
      const id = ++toastId.current;
      setToasts((list) => [...list.slice(-3), { type: 'info', ...toast, id }]);
      setTimeout(() => dismissToast(id), toast.type === 'error' ? 7000 : 4000);
    },
    [dismissToast],
  );

  const value = useMemo(
    () => ({
      loggedIn: Boolean(token),
      logOut: session.end,
      settings,
      shopKnown: Boolean(shop),
      reloadShop,
      setPreferences,
      themePref,
      setThemePref,
      navCollapsed,
      setNavCollapsed,
      toasts,
      notify,
      dismissToast,
    }),
    [
      token,
      settings,
      shop,
      reloadShop,
      setPreferences,
      themePref,
      setThemePref,
      navCollapsed,
      setNavCollapsed,
      toasts,
      notify,
      dismissToast,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/**
 * Read the app context.
 *
 * @returns {Record<string, any>} App context value.
 */
export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
