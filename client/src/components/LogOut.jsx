// Purpose: Logging out from the sidebar, the phone menu and Settings. It clears the cart, because the
// next person at a shared computer must not find it, and asks first when something would be lost.

import { useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { plural } from '../lib/format.js';
import { ConfirmDialog } from './Dialog.jsx';
import { Alert } from './ui.jsx';

/**
 * Give a button the log out action, with its confirmation.
 *
 * @param {{ children: (requestLogOut: () => void) => import('react').ReactNode }} props - Renders the button.
 * @returns {import('react').JSX.Element} Button and dialog.
 */
export function LogOut({ children }) {
  const { logOut } = useApp();
  const cart = useCart();
  const [asking, setAsking] = useState(false);

  function leave() {
    cart.clear();
    logOut();
  }

  return (
    <>
      {children(() => (cart.count > 0 || cart.unconfirmed ? setAsking(true) : leave()))}
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={leave}
        title={cart.unconfirmed ? 'A sale is not confirmed' : 'Log out and clear the cart?'}
        tone={cart.unconfirmed ? 'danger' : 'primary'}
        cancelLabel="Stay logged in"
        confirmLabel={cart.unconfirmed ? 'Log out anyway' : 'Log out'}
        message={
          cart.unconfirmed ? (
            <Alert tone="warning" title="The last sale may already be saved">
              Logging out clears the cart, so you can no longer retry that sale safely. Go to Point
              of Sale and confirm it again, or look for it in Sales & Receipts first.
            </Alert>
          ) : (
            <p>
              {plural(cart.count, 'item')} in the cart will be removed. Saved sales are not
              affected.
            </p>
          )
        }
      />
    </>
  );
}
