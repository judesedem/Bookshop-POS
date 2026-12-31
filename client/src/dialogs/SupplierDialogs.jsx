// Purpose: Publisher dialogs: add/edit publisher, record a return of unsold copies (with a review
// step, wireframes 03/06) and record a settlement payment.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { loadProducts, loadSuppliers } from '../api/shop.js';
import { Dialog } from '../components/Dialog.jsx';
import {
  Alert,
  Button,
  KeyValue,
  SelectField,
  Spinner,
  TextField,
  Toggle,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  isPhone,
  money,
  moneyInputValue,
  parseIntSafe,
  parseMoney,
  productLabel,
  todayKey,
} from '../lib/format.js';
import { useApi, useSubmitKey } from '../lib/hooks.js';

const RETURN_REASONS = [
  'Slow-moving stock',
  'Damaged copies',
  'Wrong edition',
  'Excess stock',
  'End of term',
];

export function SupplierFormDialog({ open, onClose, supplier, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState({ name: '', phone: '', active: true });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({
        name: supplier?.name ?? '',
        phone: supplier?.phone ?? '',
        active: supplier?.active ?? true,
      });
      setError(null);
    }
  }, [open, supplier]);

  const nameError = form.name.trim() === '' ? 'Enter the publisher name.' : null;
  const phoneError =
    form.phone.trim() && !isPhone(form.phone)
      ? 'Enter 7 to 20 digits. Spaces, dashes and a leading + are fine.'
      : null;

  async function save(e) {
    e.preventDefault();
    if (nameError || phoneError) {
      setError(nameError ?? phoneError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const name = form.name.trim();
      const phone = form.phone.trim();
      const saved = supplier
        ? await api.patch(`/suppliers/${supplier.supplier_id}`, {
            name,
            phone: phone || null,
            active: form.active,
          })
        : await api.post('/suppliers', { name, phone: phone || undefined });
      notify({
        type: 'success',
        title: supplier ? 'Publisher updated' : 'Publisher added',
        message: saved.name,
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
      size="sm"
      title={supplier ? 'Edit publisher' : 'Add publisher'}
      subtitle="Publishers and stationery suppliers you take stock from."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="supplier-form" loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="supplier-form" className="form-stack" onSubmit={save} noValidate>
        <TextField
          label="Name"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          required
          maxLength={100}
        />
        <TextField
          label="Phone (optional)"
          inputMode="tel"
          value={form.phone}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
          error={phoneError}
          maxLength={30}
        />
        {supplier && (
          <Toggle
            checked={form.active}
            onChange={(active) => setForm((f) => ({ ...f, active }))}
            label="Active"
            description="Inactive publishers are hidden from pick lists; their history is kept."
          />
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Dialog>
  );
}

export function SupplierReturnDialog({ open, onClose, supplierId: initialSupplier, onSaved }) {
  const { notify } = useApp();
  const lists = useApi(
    () =>
      open
        ? Promise.all([loadSuppliers(), loadProducts()]).then(([suppliers, products]) => ({
            suppliers,
            products,
          }))
        : Promise.resolve(null),
    [open],
  );
  const submitKey = useSubmitKey(open);
  const [step, setStep] = useState('form');
  const [form, setForm] = useState({
    supplier_id: '',
    product_id: '',
    quantity: '',
    unit_cost: '',
    reason: RETURN_REASONS[0],
    note: '',
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStep('form');
      setError(null);
      setForm({
        supplier_id: initialSupplier ?? '',
        product_id: '',
        quantity: '',
        unit_cost: '',
        reason: RETURN_REASONS[0],
        note: '',
      });
    }
  }, [open, initialSupplier]);

  const suppliers = lists.data?.suppliers ?? [];
  const products = useMemo(
    () =>
      (lists.data?.products ?? []).filter(
        (p) => p.supplier_id === form.supplier_id && p.quantity > 0,
      ),
    [lists.data, form.supplier_id],
  );
  const supplier = suppliers.find((s) => s.supplier_id === form.supplier_id);
  const product = products.find((p) => p.product_id === form.product_id);
  const qty = parseIntSafe(form.quantity);
  const cost = parseMoney(form.unit_cost);
  const qtyError =
    form.quantity === ''
      ? null
      : qty === null || qty <= 0
        ? 'Enter a whole number above 0.'
        : product && qty > product.quantity
          ? `Only ${product.quantity} copies in stock.`
          : null;
  const costError = form.unit_cost !== '' && cost === null ? 'Enter a valid amount.' : null;
  // The API keeps one text field for a return, so the slip number is saved after the reason.
  const reason = form.note.trim()
    ? `${form.reason.trim()} (${form.note.trim()})`
    : form.reason.trim();
  const canReview =
    supplier &&
    product &&
    qty > 0 &&
    !qtyError &&
    cost !== null &&
    !costError &&
    form.reason.trim();
  const credit = canReview ? qty * cost : 0;

  async function confirm() {
    setSaving(true);
    setError(null);
    try {
      const { data: saved } = await api.postOnce(
        '/supplier-returns',
        { product_id: product.product_id, quantity: qty, unit_cost: cost, reason },
        submitKey.current,
      );
      notify({
        type: 'success',
        title: 'Return recorded',
        message: `${saved.quantity} × ${product.name} · ${money(saved.total)} credit`,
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
      title={step === 'form' ? 'Record publisher return' : 'Return review'}
      subtitle={
        step === 'form'
          ? 'Send unsold or damaged copies back to the publisher.'
          : 'Selected books and quantities'
      }
      footer={
        step === 'form' ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => setStep('review')} disabled={!canReview}>
              Review return
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => setStep('form')} disabled={saving}>
              Back
            </Button>
            <Button onClick={confirm} loading={saving}>
              Confirm return
            </Button>
          </>
        )
      }
    >
      {!lists.data ? (
        lists.error ? (
          <Alert tone="danger">{lists.error.message}</Alert>
        ) : (
          <Spinner />
        )
      ) : step === 'form' ? (
        <div className="form-stack">
          <SelectField
            label="Publisher"
            value={form.supplier_id}
            onChange={(e) =>
              setForm((f) => ({ ...f, supplier_id: e.target.value, product_id: '', unit_cost: '' }))
            }
            placeholder="Choose publisher"
            options={suppliers.map((s) => ({
              value: s.supplier_id,
              label: `${s.name} (owed ${money(s.balance)})`,
            }))}
          />
          <SelectField
            label="Return product"
            value={form.product_id}
            onChange={(e) => {
              const p = products.find((x) => x.product_id === e.target.value);
              setForm((f) => ({
                ...f,
                product_id: e.target.value,
                unit_cost: p ? moneyInputValue(p.latest_cost) : '',
              }));
            }}
            placeholder={
              form.supplier_id
                ? products.length
                  ? 'Choose product'
                  : 'No stock from this publisher'
                : 'Choose a publisher first'
            }
            options={products.map((p) => ({
              value: p.product_id,
              label: `${productLabel(p)} — ${p.quantity} in stock`,
            }))}
            disabled={!form.supplier_id || products.length === 0}
          />
          <div className="form-grid">
            <TextField
              label="Return quantity"
              suffix="copies"
              inputMode="numeric"
              value={form.quantity}
              onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
              error={qtyError}
            />
            <TextField
              label="Credit per copy"
              prefix="GH₵"
              inputMode="decimal"
              value={form.unit_cost}
              onChange={(e) => setForm((f) => ({ ...f, unit_cost: e.target.value }))}
              error={costError}
              hint="Defaults to the latest delivery cost."
            />
          </div>
          <TextField
            label="Return reason"
            list="return-reasons"
            value={form.reason}
            onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            maxLength={150}
          />
          <datalist id="return-reasons">
            {RETURN_REASONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <TextField
            label="Return reference / note (optional)"
            placeholder="e.g. Publisher return slip 15"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            maxLength={80}
          />
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      ) : (
        <div className="form-stack">
          <div className="review-highlight">
            {qty} × {productLabel(product)}
          </div>
          <p className="muted">
            {qty} {qty === 1 ? 'copy' : 'copies'} selected for return. Remaining stock:{' '}
            {product.quantity - qty}.
          </p>
          <div className="review-list">
            <KeyValue label="Publisher" value={supplier.name} />
            <KeyValue label="Reason" value={form.reason} />
            {form.note.trim() && <KeyValue label="Note" value={form.note.trim()} />}
            <KeyValue label="Credit" value={money(credit)} />
            <KeyValue
              label="Balance after return"
              value={money(supplier.balance - credit)}
              strong
            />
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function SupplierPaymentDialog({ open, onClose, supplier, onSaved }) {
  const { notify } = useApp();
  const submitKey = useSubmitKey(open);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmount('');
      setDate(todayKey());
      setNote('');
      setError(null);
    }
  }, [open]);

  if (!supplier) return null;
  const value = parseMoney(amount);
  const amountError =
    amount === ''
      ? null
      : value === null || value <= 0
        ? 'Enter an amount greater than GH₵ 0.00.'
        : value > supplier.balance
          ? `The balance is only ${money(supplier.balance)}.`
          : null;

  async function save(e) {
    e.preventDefault();
    if (!value || amountError) return;
    setSaving(true);
    setError(null);
    try {
      const { data: saved } = await api.postOnce(
        '/supplier-payments',
        {
          supplier_id: supplier.supplier_id,
          amount: value,
          paid_at: date === todayKey() ? undefined : date,
          note: note.trim() || undefined,
        },
        submitKey.current,
      );
      notify({
        type: 'success',
        title: 'Payment recorded',
        message: `${money(saved.amount)} to ${supplier.name}`,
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
      size="sm"
      title="Record settlement"
      subtitle={`Pay ${supplier.name}. Outstanding balance: ${money(supplier.balance)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="payment-form"
            loading={saving}
            disabled={
              !value || Boolean(amountError) || !date || date > todayKey() || supplier.balance <= 0
            }
          >
            Record payment
          </Button>
        </>
      }
    >
      <form id="payment-form" className="form-stack" onSubmit={save} noValidate>
        {supplier.balance <= 0 ? (
          <Alert tone="success">Nothing is owed to this publisher.</Alert>
        ) : (
          <>
            <TextField
              label="Amount"
              prefix="GH₵"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={amountError}
              hint={
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setAmount(moneyInputValue(supplier.balance))}
                >
                  Pay full balance
                </button>
              }
            />
            <TextField
              label="Payment date"
              type="date"
              value={date}
              max={todayKey()}
              onChange={(e) => setDate(e.target.value)}
            />
            <TextField
              label="Note (optional)"
              placeholder="e.g. MoMo ref 88213"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
            />
          </>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Dialog>
  );
}
