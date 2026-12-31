// Purpose: The till's cart. Lines are kept in localStorage so a page refresh or a quick trip to
// another screen never loses a half-finished sale. The checkout key is kept with it, so retrying
// after a refresh can never record the same cart twice.

import { createContext, useCallback, useContext, useMemo } from 'react';
import { uuid } from '../lib/format.js';
import { useStoredState } from '../lib/hooks.js';

const CartContext = createContext(null);

/**
 * Provide the cart to the app.
 *
 * @param {{ children: import('react').ReactNode }} props - Children.
 * @returns {import('react').JSX.Element} Provider.
 */
export function CartProvider({ children }) {
  // Each line: { product_id, quantity }
  const [lines, setLines] = useStoredState('bspos.cart', []);
  // The Idempotency-Key of this cart's checkout: one per sale, renewed when the cart is cleared.
  const [checkoutKey, setCheckoutKey] = useStoredState('bspos.checkoutKey', uuid);

  // True from sending a sale until the server's answer is known: the sale may already be saved.
  const [unconfirmed, setUnconfirmed] = useStoredState('bspos.checkoutUnconfirmed', false);

  const add = useCallback(
    (productId, quantity = 1) =>
      setLines((current) => {
        const found = current.find((l) => l.product_id === productId);
        if (found) {
          return current.map((l) =>
            l.product_id === productId ? { ...l, quantity: l.quantity + quantity } : l,
          );
        }
        return [...current, { product_id: productId, quantity }];
      }),
    [setLines],
  );

  const setQuantity = useCallback(
    (productId, quantity) =>
      setLines((current) =>
        quantity <= 0
          ? current.filter((l) => l.product_id !== productId)
          : current.map((l) => (l.product_id === productId ? { ...l, quantity } : l)),
      ),
    [setLines],
  );

  const remove = useCallback(
    (productId) => setLines((current) => current.filter((l) => l.product_id !== productId)),
    [setLines],
  );

  const clear = useCallback(() => {
    setLines([]);
    setCheckoutKey(uuid());
    setUnconfirmed(false);
  }, [setLines, setCheckoutKey, setUnconfirmed]);

  const value = useMemo(
    () => ({
      lines,
      checkoutKey,
      unconfirmed,
      setUnconfirmed,
      add,
      setQuantity,
      remove,
      clear,
      setLines,
      count: lines.reduce((sum, l) => sum + l.quantity, 0),
    }),
    [lines, checkoutKey, unconfirmed, setUnconfirmed, add, setQuantity, remove, clear, setLines],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

/**
 * Read the cart.
 *
 * @returns {Record<string, any>} Cart API.
 */
export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
