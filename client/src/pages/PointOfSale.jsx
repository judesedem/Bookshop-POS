// Purpose: The till (wireframes 01, 02 and 04). Instant product search with barcode support, a
// persistent cart, then review → processing → completed, with clear screens for stock conflicts,
// credit-limit warnings and interrupted connections (safe retry via the cart's Idempotency-Key).

import {
  BookOpen,
  CircleAlert,
  PenLine,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api/client.js';
import { errorText } from '../api/errors.js';
import { loadCustomers, loadProducts } from '../api/shop.js';
import { ConfirmDialog } from '../components/Dialog.jsx';
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  KeyValue,
  PageHeader,
  SearchInput,
  Segmented,
  SelectField,
  SkeletonRows,
  Stepper,
  TextField,
  cx,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import {
  matchesProduct,
  money,
  moneyInputValue,
  parseMoney,
  plural,
  productDetail,
} from '../lib/format.js';
import { useApi, useMediaQuery } from '../lib/hooks.js';

const LIST_LIMIT = 120;
const NEW_PAYMENT = { customer_id: '', amount_paid: '', cash_received: '' };

const SUBTITLES = {
  cart: 'Search products and complete customer sales',
  review: 'Order summary',
  processing: 'Your transaction is being processed',
  done: 'Sale recorded successfully; receipt is now available',
  conflict: 'Adjust the selected quantity',
  uncertain: 'Transaction status is unclear; avoid duplicate charges',
};

export default function PointOfSale() {
  const navigate = useNavigate();
  const { notify, shopKnown, reloadShop } = useApp();
  const cart = useCart();
  const isPhone = useMediaQuery('(max-width: 767px)');
  const searchRef = useRef(null);

  const products = useApi(() => loadProducts({ active: true }), []);
  const customers = useApi(() => loadCustomers({ active: true }), []);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [phase, setPhase] = useState('cart');
  const [payment, setPayment] = useState(NEW_PAYMENT);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [conflict, setConflict] = useState([]);
  const [failure, setFailure] = useState(null);
  const [creditWarning, setCreditWarning] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const productMap = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.product_id, p])),
    [products.data],
  );

  const filtered = useMemo(() => {
    const list = (products.data ?? []).filter(
      (p) => (category === 'all' || p.type === category) && matchesProduct(p, query),
    );
    return list;
  }, [products.data, category, query]);

  const counts = useMemo(() => {
    const all = products.data ?? [];
    return {
      all: all.length,
      book: all.filter((p) => p.type === 'book').length,
      stationery: all.filter((p) => p.type === 'stationery').length,
    };
  }, [products.data]);

  const items = cart.lines.map((line) => ({ ...line, product: productMap.get(line.product_id) }));
  const total = items.reduce(
    (sum, i) => sum + (i.product ? i.product.selling_price * i.quantity : 0),
    0,
  );
  const unavailable = items.filter((i) => !i.product || i.quantity > i.product.quantity);
  const customer =
    (customers.data ?? []).find((c) => c.customer_id === payment.customer_id) ?? null;

  // "/" focuses the search box, like many web apps, so the cashier can type without the mouse.
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (
        e.key === '/' &&
        tag !== 'INPUT' &&
        tag !== 'TEXTAREA' &&
        tag !== 'SELECT' &&
        !document.body.classList.contains('modal-open')
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Busy and result screens open the cart sheet automatically on phones.
  useEffect(() => {
    if (['processing', 'done', 'conflict', 'uncertain'].includes(phase)) setSheetOpen(true);
  }, [phase]);

  function addProduct(product) {
    if (phase === 'processing') return;
    if (phase !== 'cart') {
      // Why: Adding an item after a finished sale starts the next sale; during review it reopens the cart.
      if (phase === 'done') resetSale();
      setPhase('cart');
    }
    const inCart = cart.lines.find((l) => l.product_id === product.product_id)?.quantity ?? 0;
    if (inCart + 1 > product.quantity) {
      notify({
        type: 'warning',
        title:
          product.quantity === 0
            ? `${product.name} is out of stock`
            : `Only ${product.quantity} in stock`,
        message:
          product.quantity === 0
            ? 'Record a delivery in Inventory to sell it.'
            : `${product.name} — ${productDetail(product)}`,
      });
      return;
    }
    cart.add(product.product_id, 1);
  }

  function resetSale() {
    setResult(null);
    setConflict([]);
    setFailure(null);
    setPreview(null);
    setPayment(NEW_PAYMENT);
  }

  function onSearchKey(e) {
    if (e.key !== 'Enter') return;
    const text = query.trim();
    if (!text) return;
    // Why: Barcode scanners type the code and press Enter — add the exact match straight away.
    const exact = (products.data ?? []).find((p) => p.barcode && p.barcode === text);
    const pick = exact ?? (filtered.length === 1 ? filtered[0] : null);
    if (pick) {
      e.preventDefault();
      addProduct(pick);
      setQuery('');
    }
  }

  async function startReview() {
    await products.reload();
    setPayment((p) => ({ ...p, amount_paid: moneyInputValue(total) }));
    setFailure(null);
    setPhase('review');
  }

  const amountPaidValue = customer ? parseMoney(payment.amount_paid) : total;
  const cashReceived = parseMoney(payment.cash_received);
  const paymentError = customer
    ? amountPaidValue === null
      ? 'Enter the amount paid now (0 for full credit).'
      : amountPaidValue > total
        ? 'Amount paid cannot be more than the total.'
        : null
    : null;
  const cashError =
    !customer && payment.cash_received !== '' && (cashReceived === null || cashReceived < total)
      ? 'Cash received is less than the total due.'
      : null;

  const saleBody = {
    lines: cart.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity })),
  };
  if (customer) {
    saleBody.customer_id = customer.customer_id;
    saleBody.amount_paid = amountPaidValue ?? 0;
  }

  // Ask the server to check the cart during review, so stock and credit problems show before Confirm.
  const previewBody =
    phase === 'review' && saleBody.lines.length > 0 && !paymentError
      ? JSON.stringify(saleBody)
      : null;
  useEffect(() => {
    setPreview(null);
    if (!previewBody) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      api
        .post('/sales/preview', JSON.parse(previewBody))
        .then((data) => current && setPreview(data))
        .catch(() => {}); // Why: Only an early warning; POST /sales runs the same checks again.
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [previewBody]);

  async function confirmSale(confirmOverLimit = false) {
    if (paymentError || cashError || items.length === 0) return;
    if (preview?.needs_confirmation && !confirmOverLimit) {
      setCreditWarning(preview.warnings[0]);
      return;
    }
    setPhase('processing');
    setFailure(null);
    const earlierUnconfirmed = cart.unconfirmed;
    cart.setUnconfirmed(true);
    const body = confirmOverLimit ? { ...saleBody, confirm_credit_limit: true } : saleBody;

    try {
      const { data: sale, replayed } = await api.postOnce('/sales', body, cart.checkoutKey);
      setResult({
        sale,
        change: !customer && cashReceived !== null ? cashReceived - sale.total : null,
        replayed,
      });
      cart.clear();
      setPhase('done');
      if (!shopKnown) reloadShop();
      notify({
        type: 'success',
        title: `Sale ${sale.bill_no} recorded`,
        message: money(sale.total),
      });
      products.reload();
      customers.reload();
    } catch (err) {
      if (err instanceof ApiError) cart.setUnconfirmed(err.mayBeSaved(earlierUnconfirmed));
      const problems = err instanceof ApiError ? lineProblems(err, items) : [];
      const overLimit = err instanceof ApiError ? err.withCode('CREDIT_LIMIT_EXCEEDED')[0] : null;
      if (problems.length > 0) {
        setConflict(problems);
        setPhase('conflict');
        products.reload();
      } else if (overLimit) {
        setCreditWarning(overLimit);
        setPhase('review');
      } else if (err instanceof ApiError && err.isUncertain) {
        setFailure(err);
        setPhase('uncertain');
      } else {
        setFailure(err);
        setPhase('review');
      }
    }
  }

  function applyConflictFix() {
    for (const line of conflict) {
      cart.setQuantity(line.product_id, line.available);
    }
    setConflict([]);
    setPhase('cart');
    notify({
      type: 'info',
      title: 'Quantities updated',
      message: 'Review the cart and checkout again.',
    });
  }

  const cartPanel = (
    <CartPanel
      phase={phase}
      items={items}
      total={total}
      cart={cart}
      unavailable={unavailable}
      customers={customers.data ?? []}
      customer={customer}
      payment={payment}
      setPayment={setPayment}
      paymentError={paymentError}
      cashError={cashError}
      cashReceived={cashReceived}
      result={result}
      conflict={conflict}
      failure={failure}
      preview={preview}
      onReview={startReview}
      onBack={() => {
        setFailure(null);
        setPhase('cart');
      }}
      onConfirm={() => confirmSale(false)}
      onClear={() => setConfirmClear(true)}
      onNewSale={() => {
        resetSale();
        setPhase('cart');
        setSheetOpen(false);
        searchRef.current?.focus();
      }}
      onViewReceipt={() => navigate(`/sales/${result.sale.sale_id}`)}
      onFixConflict={applyConflictFix}
      onCancelCheckout={() => {
        setConflict([]);
        setPhase('cart');
      }}
      onRetry={() => confirmSale(false)}
      onCheckHistory={() => navigate('/sales')}
      onClose={isPhone ? () => setSheetOpen(false) : undefined}
    />
  );

  return (
    <>
      <PageHeader
        title="Point of Sale"
        subtitle={SUBTITLES[phase]}
        actions={
          cart.lines.length > 0 &&
          phase === 'cart' && (
            <Button variant="secondary" icon={Trash2} onClick={() => setConfirmClear(true)}>
              Clear cart
            </Button>
          )
        }
      />

      <div className="pos-layout">
        <section className="card pos-products" aria-label="Products">
          <div className="card-body">
            <SearchInput
              inputRef={searchRef}
              value={query}
              onChange={setQuery}
              onKeyDown={onSearchKey}
              placeholder="Search title, publisher, class level or scan barcode…"
              label="Search products"
            />
            <Segmented
              className="pos-categories"
              value={category}
              onChange={setCategory}
              ariaLabel="Category"
              options={[
                { value: 'all', label: 'All products', count: counts.all },
                { value: 'book', label: 'Textbooks', count: counts.book },
                { value: 'stationery', label: 'Stationery', count: counts.stationery },
              ]}
            />
            <div className="section-title">
              <h2>Available products</h2>
              <span>{plural(filtered.length, 'title')}</span>
            </div>

            {products.error && !products.data ? (
              <ErrorState error={products.error} onRetry={products.reload} />
            ) : !products.data ? (
              <SkeletonRows rows={6} />
            ) : filtered.length === 0 ? (
              <EmptyState
                title="No matching products"
                message={
                  counts.all === 0
                    ? 'Add products in Inventory to start selling.'
                    : 'Try a different title, class level or publisher.'
                }
                action={
                  counts.all === 0 ? (
                    <Button onClick={() => navigate('/inventory')}>Go to Inventory</Button>
                  ) : (
                    <Button
                      onClick={() => {
                        setQuery('');
                        setCategory('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  )
                }
              />
            ) : (
              <ul className="product-list">
                {filtered.slice(0, LIST_LIMIT).map((p) => {
                  const inCart =
                    cart.lines.find((l) => l.product_id === p.product_id)?.quantity ?? 0;
                  const out = p.quantity === 0;
                  return (
                    <li
                      key={p.product_id}
                      className={cx('product-row', out && 'is-out', inCart > 0 && 'in-cart')}
                    >
                      <span className="product-thumb" aria-hidden>
                        {p.type === 'book' ? <BookOpen size={20} /> : <PenLine size={20} />}
                      </span>
                      <span className="product-info">
                        <span className="product-name">{p.name}</span>
                        <span className="product-meta">
                          {[p.type === 'book' ? p.supplier_name : null, productDetail(p)]
                            .filter(Boolean)
                            .join(', ')}
                          .{' '}
                          <span
                            className={cx(
                              p.stock_status !== 'in_stock' && `text-${p.stock_status}`,
                            )}
                          >
                            {out ? 'Out of stock' : `Stock: ${p.quantity}`}
                          </span>
                        </span>
                        <span className="product-price">{money(p.selling_price)}</span>
                      </span>
                      <span className="product-actions">
                        {inCart > 0 && <span className="in-cart-badge">{inCart} in cart</span>}
                        <Button
                          size="sm"
                          icon={Plus}
                          onClick={() => addProduct(p)}
                          disabled={out || phase === 'processing'}
                          aria-label={`Add ${p.name} ${productDetail(p)}`}
                        >
                          Add
                        </Button>
                      </span>
                    </li>
                  );
                })}
                {filtered.length > LIST_LIMIT && (
                  <li className="list-more">
                    Showing {LIST_LIMIT} of {filtered.length}. Type more of the name to narrow the
                    list.
                  </li>
                )}
              </ul>
            )}
          </div>
        </section>

        {!isPhone && <aside className="pos-cart">{cartPanel}</aside>}
      </div>

      {isPhone && (cart.lines.length > 0 || phase !== 'cart') && !sheetOpen && (
        <div className="cart-bar">
          <div className="cart-bar-summary">
            <span>Cart ({plural(cart.count, 'item')})</span>
            <strong>{money(total)}</strong>
          </div>
          <Button block onClick={() => setSheetOpen(true)}>
            {phase === 'cart' ? 'Review cart and checkout' : 'Open checkout'}
          </Button>
        </div>
      )}

      {isPhone &&
        sheetOpen &&
        createPortal(<div className="sheet">{cartPanel}</div>, document.body)}

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          cart.clear();
          resetSale();
          setPhase('cart');
          setConfirmClear(false);
          setSheetOpen(false);
        }}
        title="Clear current cart?"
        message={
          <>
            <p className="muted">Remove {plural(cart.count, 'item')} from this cart?</p>
            <Alert tone="info">
              {plural(cart.count, 'item')} will be removed. No completed sale will be affected.
            </Alert>
          </>
        }
        cancelLabel="Keep items"
        confirmLabel="Clear cart"
      />

      <ConfirmDialog
        open={Boolean(creditWarning)}
        onClose={() => setCreditWarning(null)}
        onConfirm={() => {
          setCreditWarning(null);
          confirmSale(true);
        }}
        title="Credit limit exceeded"
        tone="danger"
        confirmLabel="Sell anyway"
        cancelLabel="Go back"
        message={
          creditWarning && (
            <>
              <p>
                {customer?.name} would owe <strong>{money(creditWarning.balance_owed)}</strong>,
                which is more than their limit of{' '}
                <strong>{money(creditWarning.credit_limit)}</strong>.
              </p>
              <p className="muted">
                Current balance: {money(creditWarning.balance_before)}. Confirm only if the
                shopkeeper approves.
              </p>
            </>
          )
        }
      />
    </>
  );
}

/**
 * Cart lines the server refused: too little stock, or a product that was hidden or removed.
 *
 * @param {ApiError} err - Error from POST /sales.
 * @param {any[]} items - Cart items as they were submitted.
 * @returns {Array<{ product_id: string, name: string, requested: number, available: number, hidden: boolean }>} Problems.
 */
function lineProblems(err, items) {
  return err.details
    .filter(
      (d) =>
        /^lines\.\d+\./.test(d.field ?? '') &&
        ['INSUFFICIENT_STOCK', 'INACTIVE', 'NOT_FOUND'].includes(d.code),
    )
    .map((d) => {
      const item = items[Number(d.field.split('.')[1])];
      return {
        product_id: item.product_id,
        name: item.product?.name ?? 'Unavailable product',
        requested: item.quantity,
        available: d.available ?? 0,
        hidden: d.code !== 'INSUFFICIENT_STOCK',
      };
    });
}

function CartPanel(props) {
  const {
    phase,
    items,
    total,
    cart,
    unavailable,
    customers,
    customer,
    payment,
    setPayment,
    paymentError,
    cashError,
    cashReceived,
    result,
    conflict,
    failure,
    preview,
    onReview,
    onBack,
    onConfirm,
    onClear,
    onNewSale,
    onViewReceipt,
    onFixConflict,
    onCancelCheckout,
    onRetry,
    onCheckHistory,
    onClose,
  } = props;

  const closeButton = onClose && (
    <button
      type="button"
      className="icon-btn"
      onClick={onClose}
      aria-label="Close checkout"
      disabled={phase === 'processing'}
    >
      <X size={22} />
    </button>
  );

  if (phase === 'done' && result) {
    const { sale, change } = result;
    return (
      <div className="card cart-card">
        <div className="cart-head">
          <h2>Sale completed</h2>
          {closeButton}
        </div>
        <Alert tone="success" title="Transaction confirmed">
          Receipt {sale.bill_no} is ready.
          {result.replayed ? ' (It had already been saved — no duplicate was created.)' : ''}
        </Alert>
        <div className="cart-spacer" />
        <div className="cart-totals">
          <KeyValue label="Receipt" value={sale.bill_no} />
          <KeyValue label="Items sold" value={sale.lines.reduce((n, l) => n + l.quantity, 0)} />
          {sale.customer_name && <KeyValue label="Customer" value={sale.customer_name} />}
          {sale.balance_due > 0 && (
            <KeyValue label="On credit" value={money(sale.balance_due)} tone="warning" />
          )}
          {change !== null && change !== undefined && (
            <KeyValue label="Change to give" value={money(change)} tone="success" />
          )}
          <KeyValue label="Total" value={money(sale.total)} strong />
        </div>
        <div className="cart-buttons">
          <Button block onClick={onViewReceipt}>
            View receipt
          </Button>
          <Button block variant="secondary" onClick={onNewSale}>
            Start a new sale
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'processing') {
    return (
      <div className="card cart-card" aria-busy="true">
        <div className="cart-head">
          <h2>Processing sale</h2>
        </div>
        <Alert tone="info" title="Saving transaction">
          Checking stock and recording the sale. Do not refresh or close this page.
        </Alert>
        <div className="progress" aria-hidden>
          <span />
        </div>
        <div className="cart-spacer" />
        <div className="cart-totals">
          <KeyValue label="Items" value={items.reduce((s, i) => s + i.quantity, 0)} />
          <KeyValue label="Amount submitted" value={money(total)} strong />
        </div>
        <Button block loading disabled>
          Processing…
        </Button>
      </div>
    );
  }

  if (phase === 'conflict') {
    return (
      <div className="card cart-card">
        <div className="cart-head">
          <h2>Stock conflict</h2>
          {closeButton}
        </div>
        <Alert tone="warning" title="Quantity unavailable">
          {conflict.length === 1
            ? 'One selected item has'
            : `${conflict.length} selected items have`}{' '}
          fewer units available than the requested quantity.
        </Alert>
        <ul className="conflict-list">
          {conflict.map((line) => {
            const item = items.find((i) => i.product_id === line.product_id);
            return (
              <li key={line.product_id}>
                <strong>
                  {line.name}
                  {item?.product ? `, ${productDetail(item.product)}` : ''}
                </strong>
                <span>
                  Requested: {line.requested}. Available: {line.available}.
                  {line.hidden ? ' This product is no longer for sale.' : ''}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="cart-spacer" />
        <div className="cart-totals">
          <KeyValue
            label="Available order total"
            value={money(
              items.reduce((sum, i) => {
                if (!i.product) return sum;
                const fix = conflict.find((c) => c.product_id === i.product_id);
                return sum + i.product.selling_price * (fix ? fix.available : i.quantity);
              }, 0),
            )}
          />
        </div>
        <div className="cart-buttons">
          <Button block onClick={onFixConflict}>
            Update quantity
          </Button>
          <Button block variant="secondary" onClick={onCancelCheckout}>
            Cancel checkout
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'uncertain') {
    return (
      <div className="card cart-card">
        <div className="cart-head">
          <h2>Transaction status</h2>
          {closeButton}
        </div>
        <Alert tone="danger" title="Checking transaction" className="alert-icon-wifi">
          Your connection was interrupted. The transaction may have been recorded.{' '}
          {failure?.message}
        </Alert>
        <p className="muted small">
          Retrying is safe: this checkout has a unique ID, so if the sale was already saved you will
          get the same receipt instead of a duplicate.
        </p>
        <div className="cart-spacer" />
        <div className="cart-totals">
          <KeyValue label="Submitted total" value={money(total)} />
          <KeyValue label="Status" value={<span className="text-warning">Unconfirmed</span>} />
        </div>
        <div className="cart-buttons">
          <Button block icon={RefreshCw} onClick={onRetry}>
            Retry safely
          </Button>
          <Button block variant="secondary" onClick={onCheckHistory}>
            Check sales history
          </Button>
          <Button block variant="ghost" onClick={onBack}>
            Return to cart
          </Button>
        </div>
      </div>
    );
  }

  const isReview = phase === 'review';

  return (
    <div className="card cart-card">
      <div className="cart-head">
        <h2>
          {isReview ? 'Review sale' : `Current cart (${items.reduce((n, i) => n + i.quantity, 0)})`}
        </h2>
        <div className="cart-head-actions">
          {!isReview && items.length > 0 && (
            <button type="button" className="link-btn" onClick={onClear}>
              Clear
            </button>
          )}
          {closeButton}
        </div>
      </div>

      {isReview &&
        items.length > 0 &&
        (unavailable.length === 0 ? (
          <Alert tone="success" title="Stock available">
            {plural(items.length, 'product')} available
          </Alert>
        ) : (
          <Alert tone="warning" title="Check stock">
            {plural(unavailable.length, 'item')} cannot be sold in the requested quantity.
          </Alert>
        ))}

      {items.length === 0 ? (
        <div className="cart-empty">
          <ShoppingCart size={34} aria-hidden />
          <strong>Your cart is empty</strong>
          <span>Add a book or stationery item to continue.</span>
        </div>
      ) : (
        <ul className="cart-lines">
          {items.map((item) => {
            const p = item.product;
            const short = !p || item.quantity > p.quantity;
            return (
              <li key={item.product_id} className={cx('cart-line', short && 'is-short')}>
                <div className="cart-line-main">
                  <span className="cart-line-name">{p ? p.name : 'Unavailable product'}</span>
                  <span className="cart-line-detail">
                    {p ? productDetail(p) : 'This product was hidden or removed.'}
                    {p && short && <span className="text-danger"> · only {p.quantity} left</span>}
                  </span>
                  <span className="cart-line-price">
                    {item.quantity} × {p ? money(p.selling_price) : '—'}
                  </span>
                </div>
                <div className="cart-line-side">
                  <span className="cart-line-total">
                    {p ? money(p.selling_price * item.quantity) : '—'}
                  </span>
                  {isReview ? (
                    <span className="muted small">Qty {item.quantity}</span>
                  ) : (
                    <div className="cart-line-controls">
                      <Stepper
                        label={p?.name ?? 'Item'}
                        value={item.quantity}
                        min={1}
                        max={p ? Math.max(p.quantity, item.quantity) : item.quantity}
                        onChange={(q) =>
                          cart.setQuantity(
                            item.product_id,
                            Math.min(q, p ? Math.max(p.quantity, 1) : q),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        onClick={() => cart.remove(item.product_id)}
                        aria-label={`Remove ${p?.name ?? 'item'}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isReview && items.length > 0 && (
        <div className="payment-box">
          <SelectField
            label="Customer"
            value={payment.customer_id}
            onChange={(e) =>
              setPayment((p) => ({
                ...p,
                customer_id: e.target.value,
                amount_paid: moneyInputValue(total),
              }))
            }
            placeholder="Walk-in customer"
            options={customers.map((c) => ({
              value: c.customer_id,
              label: `${c.name}${c.balance > 0 ? ` (owes ${money(c.balance)})` : ''}`,
            }))}
          />
          {customer ? (
            <TextField
              label="Amount paid now"
              prefix="GH₵"
              inputMode="decimal"
              value={payment.amount_paid}
              onChange={(e) => setPayment((p) => ({ ...p, amount_paid: e.target.value }))}
              error={paymentError}
              hint={
                customer.credit_limit !== null
                  ? `Credit limit ${money(customer.credit_limit)} · current balance ${money(customer.balance)}`
                  : `Current balance ${money(customer.balance)}`
              }
            />
          ) : (
            <TextField
              label="Cash received (optional)"
              prefix="GH₵"
              inputMode="decimal"
              value={payment.cash_received}
              onChange={(e) => setPayment((p) => ({ ...p, cash_received: e.target.value }))}
              error={cashError}
              hint={
                cashReceived !== null && cashReceived >= total
                  ? `Change: ${money(cashReceived - total)}`
                  : 'Used to work out the change.'
              }
            />
          )}
        </div>
      )}

      {isReview && preview?.problems.length > 0 && (
        <Alert tone="warning" title="Fix this before confirming">
          {errorText(400, { details: preview.problems })}
        </Alert>
      )}
      {isReview && preview?.needs_confirmation && (
        <Alert tone="warning" title="Over the credit limit">
          {customer?.name} would owe {money(preview.warnings[0].balance_owed)}; their limit is{' '}
          {money(preview.warnings[0].credit_limit)}.
        </Alert>
      )}
      {failure && isReview && (
        <Alert tone="danger" title="Sale not saved">
          {failure.message}
        </Alert>
      )}

      <div className="cart-spacer" />

      <div className="cart-totals">
        <KeyValue label="Subtotal" value={money(total)} />
        {isReview &&
          customer &&
          parseMoney(payment.amount_paid) !== null &&
          parseMoney(payment.amount_paid) < total && (
            <KeyValue
              label="On credit"
              value={money(total - parseMoney(payment.amount_paid))}
              tone="warning"
            />
          )}
        <KeyValue label={isReview ? 'Total due' : 'Total'} value={money(total)} strong />
      </div>

      {isReview ? (
        <div className="cart-buttons">
          <p className="muted small">Check your items and total.</p>
          <Button
            block
            onClick={onConfirm}
            disabled={
              items.length === 0 ||
              unavailable.length > 0 ||
              preview?.problems.length > 0 ||
              Boolean(paymentError) ||
              Boolean(cashError)
            }
          >
            Confirm sale
          </Button>
          <Button block variant="secondary" onClick={onBack}>
            Back to cart
          </Button>
        </div>
      ) : (
        <div className="cart-buttons">
          <Button block onClick={onReview} disabled={items.length === 0}>
            {items.length === 0 ? 'Complete sale' : 'Review sale'}
          </Button>
          {unavailable.length > 0 && (
            <p className="text-danger small">
              <CircleAlert size={14} aria-hidden /> Some items exceed the stock available. Adjust
              them before checkout.
            </p>
          )}
          {items.length > 0 && unavailable.length === 0 && (
            <p className="muted small">Total includes the selected products.</p>
          )}
        </div>
      )}
    </div>
  );
}
