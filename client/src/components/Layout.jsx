// Purpose: The app shell from the wireframes: floating navy sidebar (collapsible to an icon rail)
// on desktop/tablet, and a top bar + slide-in menu + floating bottom tab bar on phones. On phones the
// menu button sits on the left, the same side the menu slides in from.

import {
  BookOpenText,
  ChevronsLeft,
  ChevronsRight,
  Landmark,
  LayoutGrid,
  LogOut as LogOutIcon,
  Menu,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  TrendingUp,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { useMediaQuery } from '../lib/hooks.js';
import { useSlidingPill } from '../lib/useSlidingPill.jsx';
import { LogOut } from './LogOut.jsx';
import { Toasts } from './Toasts.jsx';
import { cx } from './ui.jsx';

export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: LayoutGrid, end: true },
  { to: '/pos', label: 'Point of Sale', short: 'Sale', icon: ShoppingCart },
  { to: '/inventory', label: 'Inventory', short: 'Stock', icon: Package },
  { to: '/publishers', label: 'Publishers & Debts', short: 'Publishers', icon: Landmark },
  { to: '/sales', label: 'Sales & Receipts', short: 'Sales', icon: ReceiptText },
  { to: '/reports', label: 'Reports & Analytics', short: 'Reports', icon: TrendingUp },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: Settings },
];

const BOTTOM_NAV = ['/', '/pos', '/inventory', '/reports'];

function Account() {
  const { settings } = useApp();
  return (
    <div className="account">
      <span className="avatar" aria-hidden>
        {settings.cashier_name.slice(0, 1).toUpperCase()}
      </span>
      <span className="account-text">
        <span className="account-name">{settings.cashier_name}</span>
        <span className="account-role">Logged in</span>
      </span>
      <LogOut>
        {(requestLogOut) => (
          <button
            type="button"
            className="icon-btn account-logout"
            onClick={requestLogOut}
            aria-label="Log out"
            title="Log out"
          >
            <LogOutIcon size={18} aria-hidden />
          </button>
        )}
      </LogOut>
    </div>
  );
}

function Brand({ compact }) {
  const { settings } = useApp();
  return (
    <div className={cx('brand', compact && 'brand-compact')}>
      <span className="brand-mark" aria-hidden>
        <BookOpenText size={20} />
      </span>
      {!compact && (
        <span className="brand-text">
          <span className="brand-name">{settings.shop_name}</span>
          <span className="brand-sub">Store management</span>
        </span>
      )}
    </div>
  );
}

function NavItems({ collapsed, onNavigate }) {
  const { count } = useCart();
  const pill = useSlidingPill();
  return (
    <nav ref={pill.ref} className={cx('nav', pill.hasPill && 'has-pill')} aria-label="Main">
      {pill.indicator}
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) => cx('nav-item', isActive && 'is-active')}
          title={collapsed ? item.label : undefined}
          onClick={onNavigate}
        >
          <item.icon size={19} aria-hidden />
          <span className="nav-label">{item.label}</span>
          {item.to === '/pos' && count > 0 && (
            <span className="nav-badge" aria-label={`${count} items in cart`}>
              {count}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function Sidebar() {
  const { navCollapsed, setNavCollapsed } = useApp();
  const isTablet = useMediaQuery('(max-width: 1100px)');
  // Why: Tablets default to the icon rail (wireframe 04) so the till has room for the cart.
  const collapsed = isTablet ? true : navCollapsed;

  return (
    <aside className={cx('sidebar', collapsed && 'is-collapsed')}>
      <Brand compact={collapsed} />
      <NavItems collapsed={collapsed} />
      <div className="sidebar-footer">
        {!collapsed && <Account />}
        {!isTablet && (
          <button
            type="button"
            className="nav-item collapse-btn"
            onClick={() => setNavCollapsed(!navCollapsed)}
            aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={navCollapsed ? 'Expand navigation' : undefined}
          >
            {navCollapsed ? (
              <ChevronsRight size={19} aria-hidden />
            ) : (
              <ChevronsLeft size={19} aria-hidden />
            )}
            <span className="nav-label">Collapse navigation</span>
          </button>
        )}
      </div>
    </aside>
  );
}

// How far (px) the menu must be swiped left before it closes.
const SWIPE_CLOSE_DISTANCE = 70;

function MobileBar() {
  const [open, setOpen] = useState(false);
  const [dragX, setDragX] = useState(0);
  const location = useLocation();
  const { settings } = useApp();
  const drawerRef = useRef(null);
  const menuButtonRef = useRef(null);
  const closeButtonRef = useRef(null);
  const touch = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    document.body.classList.toggle('drawer-open', open);
    return () => document.body.classList.remove('drawer-open');
  }, [open]);

  // Move focus into the menu when it opens and back to the menu button when it closes.
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      closeButtonRef.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      wasOpen.current = false;
      setDragX(0);
      if (
        drawerRef.current?.contains(document.activeElement) ||
        document.activeElement === document.body
      ) {
        menuButtonRef.current?.focus({ preventScroll: true });
      }
    }
  }, [open]);

  // Escape closes the menu; Tab stays inside it while it is open.
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll('a[href], button:not([disabled])');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Swipe the menu back towards the left edge (the side it came from) to close it.
  function onTouchStart(e) {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, horizontal: null, dx: 0 };
  }
  function onTouchMove(e) {
    const start = touch.current;
    if (!start) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (start.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      start.horizontal = Math.abs(dx) > Math.abs(dy);
    }
    if (start.horizontal) {
      start.dx = Math.min(0, dx);
      setDragX(start.dx);
    }
  }
  function onTouchEnd() {
    // Why: Read the distance from the ref, not state, so a fast swipe is never measured stale.
    const shouldClose = Boolean(
      touch.current?.horizontal && touch.current.dx < -SWIPE_CLOSE_DISTANCE,
    );
    touch.current = null;
    setDragX(0);
    if (shouldClose) setOpen(false);
  }

  const initial = settings.cashier_name.slice(0, 1).toUpperCase();

  return (
    <>
      <header className="mobile-bar">
        <button
          ref={menuButtonRef}
          type="button"
          className="icon-btn menu-btn"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          <Menu size={24} />
        </button>
        <Brand />
        <Link
          to="/settings"
          className="mobile-account"
          aria-label={`${settings.cashier_name}: account and settings`}
        >
          <span className="avatar" aria-hidden>
            {initial}
          </span>
        </Link>
      </header>
      <div
        className={cx('drawer-backdrop', open && 'is-open')}
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        id="mobile-menu"
        ref={drawerRef}
        className={cx('drawer', open && 'is-open', dragX !== 0 && 'is-dragging')}
        style={dragX !== 0 ? { transform: `translateX(${dragX}px)` } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label="Main menu"
        aria-hidden={!open}
        inert={!open}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div className="drawer-head">
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          >
            <X size={24} />
          </button>
          <Brand />
        </div>
        <NavItems onNavigate={() => setOpen(false)} />
        <div className="sidebar-footer">
          <Account />
          <p className="drawer-hint">Swipe left or tap outside to close</p>
        </div>
      </aside>
    </>
  );
}

function BottomNav() {
  const { count } = useCart();
  const pill = useSlidingPill();
  return (
    <nav ref={pill.ref} className={cx('bottom-nav', pill.hasPill && 'has-pill')} aria-label="Quick">
      {pill.indicator}
      {NAV_ITEMS.filter((item) => BOTTOM_NAV.includes(item.to)).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) => cx('bottom-item', isActive && 'is-active')}
        >
          <span className="bottom-icon">
            <item.icon size={21} aria-hidden />
            {item.to === '/pos' && count > 0 && <span className="nav-dot">{count}</span>}
          </span>
          <span>{item.short}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function Layout() {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const location = useLocation();

  // Scroll to top when moving between pages.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className={cx('app', isPhone && 'is-phone')}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {isPhone ? <MobileBar /> : <Sidebar />}
      <main id="main" className="main" tabIndex={-1}>
        <div key={location.pathname} className="page">
          <Outlet />
        </div>
      </main>
      {isPhone && <BottomNav />}
      <Toasts />
    </div>
  );
}
