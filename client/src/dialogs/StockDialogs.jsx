// Purpose: Stock dialogs: "Adjust stock" with a review step (wireframes 03/06) and "Receive delivery"
// for recording books and stationery arriving from a publisher.

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { listAll } from '../api/shop.js';
import { Dialog } from '../components/Dialog.jsx';
import {
  Alert,
  Button,
  KeyValue,
  SelectField,
  Segmented,
  Spinner,
  TextField,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  ADJUSTMENT_REASONS,
  money,
  moneyInputValue,
  parseIntSafe,
  parseMoney,
  productLabel,
  todayKey,
} from '../lib/format.js';
import { useApi, useSubmitKey } from '../lib/hooks.js';

export function AdjustStockDialog({ open, onClose, product, onSaved }) {
  const { notify } = useApp();
  const [step, setStep] = useState('form');
  const submitKey = useSubmitKey(open);
  const [form, setForm] = useState({ direction: 'decrease', quantity: '', reason: 'damaged' });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStep('form');
      setForm({ direction: 'decrease', quantity: '', reason: 'damaged' });
      setError(null);
    }
  }, [open, product?.product_id]);

  if (!product) return null;
  const qty = parseIntSafe(form.quantity);
  const signed = qty === null ? null : form.direction === 'decrease' ? -qty : qty;
  const newQuantity = signed === null ? null : product.quantity + signed;
  const qtyError =
    form.quantity === ''
      ? null
      : qty === null || qty <= 0
        ? 'Enter a whole number greater than 0.'
        : newQuantity < 0
          ? `Only ${product.quantity} in stock — you cannot remove more than that.`
          : null;
  const canReview = qty !== null && qty > 0 && !qtyError;
  const reasonLabel = ADJUSTMENT_REASONS.find((r) => r.value === form.reason)?.label;

  async function confirm() {
    setSaving(true);
    setError(null);
    try {
      const { data: saved } = await api.postOnce(
        '/stock-adjustments',
        { product_id: product.product_id, quantity: signed, reason: form.reason },
        submitKey.current,
      );
      notify({
        type: 'success',
        title: 'Stock adjusted',
        message: `${product.name}: ${signed > 0 ? '+' : '−'}${Math.abs(signed)} units`,
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err.message);
      setStep('form');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={saving}
      title={step === 'form' ? `Adjust stock — ${product.name}` : 'Review stock adjustment'}
      subtitle={
        step === 'form'
          ? 'Update available stock for damage, loss or a stocktake.'
          : 'Stock adjustment details'
      }
      footer={
        step === 'form' ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => setStep('review')} disabled={!canReview}>
              Review adjustment
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => setStep('form')} disabled={saving}>
              Edit
            </Button>
            <Button onClick={confirm} loading={saving}>
              Confirm adjustment
            </Button>
          </>
        )
      }
    >
      {step === 'form' ? (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (canReview) setStep('review');
          }}
        >
          <TextField
            label="Current quantity"
            value={`${product.quantity} units`}
            readOnly
            disabled
          />
          <Field2 label="Adjustment type">
            <Segmented
              ariaLabel="Adjustment type"
              value={form.direction}
              onChange={(direction) =>
                setForm((f) => ({
                  ...f,
                  direction,
                  reason: direction === 'increase' ? 'stocktake' : 'damaged',
                }))
              }
              options={[
                { value: 'decrease', label: 'Decrease stock' },
                { value: 'increase', label: 'Increase stock' },
              ]}
            />
          </Field2>
          <TextField
            label="Change in quantity"
            suffix="units"
            inputMode="numeric"
            value={form.quantity}
            onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
            error={qtyError}
            required
          />
          <SelectField
            label="Reason"
            value={form.reason}
            onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            // Why: Damaged or lost copies can only lower the count.
            options={
              form.direction === 'increase'
                ? ADJUSTMENT_REASONS.filter((r) => r.value === 'stocktake')
                : ADJUSTMENT_REASONS
            }
          />
          {canReview && (
            <Alert tone="warning">
              New quantity will be <strong>{newQuantity}</strong> units ({signed > 0 ? '+' : ''}
              {signed}).
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
      ) : (
        <div className="review-list">
          <KeyValue label="Product" value={productLabel(product)} />
          <KeyValue
            label="Adjustment"
            value={`${signed > 0 ? '+' : '−'}${Math.abs(signed)} copies`}
          />
          <KeyValue label="New quantity" value={`${newQuantity} units`} strong />
          <KeyValue label="Reason" value={reasonLabel} />
          <KeyValue label="Value at cost" value={money(Math.abs(signed) * product.latest_cost)} />
        </div>
      )}
    </Dialog>
  );
}

function Field2({ label, children }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

export function DeliveryDialog({ open, onClose, supplierId: initialSupplier, productId, onSaved }) {
  const { notify } = useApp();
  const lists = useApi(
    () =>
      open
        ? Promise.all([
            listAll('/suppliers', { active: true }),
            listAll('/products', { active: true }),
          ]).then(([suppliers, products]) => ({
            suppliers: suppliers.sort((a, b) => a.name.localeCompare(b.name)),
            products,
          }))
        : Promise.resolve(null),
    [open],
  );
  const submitKey = useSubmitKey(open);
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(todayKey());
  const [lines, setLines] = useState([]);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !lists.data) return;
    let supplier = initialSupplier ?? '';
    const initialLines = [];
    if (productId) {
      const p = lists.data.products.find((x) => x.product_id === productId);
      if (p) {
        supplier = p.supplier_id;
        initialLines.push({
          key: 1,
          product_id: p.product_id,
          quantity: '',
          unit_cost: moneyInputValue(p.latest_cost),
        });
      }
    }
    setSupplierId(supplier);
    setLines(
      initialLines.length
        ? initialLines
        : [{ key: 1, product_id: '', quantity: '', unit_cost: '' }],
    );
    setDate(todayKey());
    setError(null);
  }, [open, lists.data, initialSupplier, productId]);

  const supplierProducts = useMemo(
    () => (lists.data?.products ?? []).filter((p) => p.supplier_id === supplierId),
    [lists.data, supplierId],
  );

  const parsed = lines.map((l) => ({
    ...l,
    qty: parseIntSafe(l.quantity),
    cost: parseMoney(l.unit_cost),
  }));
  const valid = parsed.filter((l) => l.product_id && l.qty > 0 && l.cost !== null);
  const total = valid.reduce((sum, l) => sum + l.qty * l.cost, 0);
  const duplicates =
    new Set(parsed.map((l) => l.product_id).filter(Boolean)).size !==
    parsed.filter((l) => l.product_id).length;
  const incomplete = parsed.some((l) => l.product_id && (!(l.qty > 0) || l.cost === null));
  const canSave =
    supplierId && valid.length > 0 && !duplicates && !incomplete && date <= todayKey();

  function updateLine(key, field, value) {
    setLines((current) =>
      current.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, [field]: value };
        if (field === 'product_id') {
          const p = supplierProducts.find((x) => x.product_id === value);
          next.unit_cost = p ? moneyInputValue(p.latest_cost) : '';
        }
        return next;
      }),
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { data: saved } = await api.postOnce(
        '/deliveries',
        {
          supplier_id: supplierId,
          // Why: Leave today's date out so the server records the exact time.
          delivered_at: date === todayKey() ? undefined : date,
          lines: valid.map((l) => ({
            product_id: l.product_id,
            quantity: l.qty,
            unit_cost: l.cost,
          })),
        },
        submitKey.current,
      );
      const units = saved.lines.reduce((sum, l) => sum + l.quantity, 0);
      notify({
        type: 'success',
        title: 'Delivery recorded',
        message: `${units} units · ${money(saved.total)}`,
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title="Receive delivery"
      subtitle="Stock goes up and the publisher's balance increases by the delivery cost."
      footer={
        <>
          <span className="footer-total">Total cost: {money(total)}</span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!canSave}>
            Record delivery
          </Button>
        </>
      }
    >
      {!lists.data ? (
        lists.error ? (
          <Alert tone="danger">{lists.error.message}</Alert>
        ) : (
          <Spinner />
        )
      ) : (
        <div className="form-stack">
          <div className="form-grid">
            <SelectField
              label="Publisher / supplier"
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                setLines([{ key: Date.now(), product_id: '', quantity: '', unit_cost: '' }]);
              }}
              placeholder="Choose publisher"
              options={lists.data.suppliers.map((s) => ({ value: s.supplier_id, label: s.name }))}
            />
            <TextField
              label="Delivery date"
              type="date"
              value={date}
              max={todayKey()}
              onChange={(e) => setDate(e.target.value)}
              error={date > todayKey() ? 'Date cannot be in the future.' : null}
            />
          </div>
          {supplierId && supplierProducts.length === 0 && (
            <Alert tone="info">
              This publisher has no products yet. Add a product in Inventory first.
            </Alert>
          )}
          {supplierId && supplierProducts.length > 0 && (
            <div className="line-editor">
              <div className="line-editor-head">
                <span>Product</span>
                <span>Quantity</span>
                <span>Unit cost (GH₵)</span>
                <span />
              </div>
              {lines.map((line) => (
                <div className="line-editor-row" key={line.key}>
                  <select
                    className="input select"
                    aria-label="Product"
                    value={line.product_id}
                    onChange={(e) => updateLine(line.key, 'product_id', e.target.value)}
                  >
                    <option value="">Choose product</option>
                    {supplierProducts.map((p) => (
                      <option key={p.product_id} value={p.product_id}>
                        {productLabel(p)} (in stock {p.quantity})
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    inputMode="numeric"
                    aria-label="Quantity"
                    placeholder="0"
                    value={line.quantity}
                    onChange={(e) => updateLine(line.key, 'quantity', e.target.value)}
                  />
                  <input
                    className="input"
                    inputMode="decimal"
                    aria-label="Unit cost"
                    placeholder="0.00"
                    value={line.unit_cost}
                    onChange={(e) => updateLine(line.key, 'unit_cost', e.target.value)}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove line"
                    onClick={() =>
                      setLines((c) => (c.length > 1 ? c.filter((l) => l.key !== line.key) : c))
                    }
                    disabled={lines.length === 1}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                onClick={() =>
                  setLines((c) => [
                    ...c,
                    { key: Date.now(), product_id: '', quantity: '', unit_cost: '' },
                  ])
                }
              >
                Add line
              </Button>
            </div>
          )}
          {duplicates && (
            <Alert tone="warning">
              Each product can appear only once — combine the quantities.
            </Alert>
          )}
          {incomplete && !duplicates && (
            <Alert tone="warning">
              Enter a quantity above 0 and a unit cost for every chosen product.
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}
