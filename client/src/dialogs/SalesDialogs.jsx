// Purpose: Dialogs for receipts and customers: share a digital receipt, record a customer return,
// void a sale, add/edit a customer, record a customer payment, and choose a reporting period.

import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { Dialog } from '../components/Dialog.jsx';
import {
  Alert,
  Button,
  KeyValue,
  SelectField,
  Segmented,
  Stepper,
  TextField,
  Toggle,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  fmtDateTime,
  isPhone,
  money,
  moneyInputValue,
  parseMoney,
  plural,
  shiftDay,
  todayKey,
  uuid,
} from '../lib/format.js';
import { useSubmitKey } from '../lib/hooks.js';

/**
 * Plain-text receipt used for sharing and copying.
 *
 * @param {Record<string, any>} sale - Sale detail.
 * @param {Record<string, any>} settings - Receipt preferences.
 * @returns {string} Receipt text.
 */
export function receiptText(sale, settings) {
  const { shop } = sale;
  const lines = [
    shop.name,
    shop.address ?? '',
    shop.phone ? `Tel: ${shop.phone}` : '',
    '',
    `Receipt ${sale.bill_no}`,
    fmtDateTime(sale.sold_at),
    '',
    ...sale.items.map(
      (i) =>
        `${i.quantity} × ${i.product_name}${i.detail ? ` (${i.detail})` : ''}: ${money(i.line_total)}`,
    ),
    '',
    `TOTAL: ${money(sale.total)}`,
  ];
  if (sale.voided) lines.push('VOIDED: this sale was cancelled.');
  else if (sale.refunded > 0)
    lines.push(`Refunded: ${money(sale.refunded)}`, `Net: ${money(sale.net_total)}`);
  if (sale.balance_due > 0 && !sale.voided)
    lines.push(`Paid: ${money(sale.amount_paid)}`, `On credit: ${money(sale.balance_due)}`);
  lines.push('', settings.receipt_footer || 'Thank you for shopping with us.');
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n');
}

export function ShareReceiptDialog({ open, onClose, sale }) {
  const { settings, notify } = useApp();
  const [method, setMethod] = useState('whatsapp');
  const [recipient, setRecipient] = useState('');

  useEffect(() => {
    if (open) {
      setMethod('whatsapp');
      setRecipient('');
    }
  }, [open]);

  if (!sale) return null;
  const text = receiptText(sale, settings);
  const digits = recipient.replace(/[^\d+]/g, '');
  // Ghana numbers like 0244… become 233244… for WhatsApp links.
  const intl = digits.startsWith('+')
    ? digits.slice(1)
    : digits.startsWith('0')
      ? `233${digits.slice(1)}`
      : digits;
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.trim());
  const phoneOk = intl.length >= 9;

  const needsRecipient = method !== 'copy' && method !== 'device';
  const recipientError =
    recipient === '' || !needsRecipient
      ? null
      : method === 'email'
        ? emailOk
          ? null
          : 'Enter a valid email address.'
        : phoneOk
          ? null
          : 'Enter a valid phone number.';
  const canShare = !needsRecipient || (recipient !== '' && !recipientError);

  async function share() {
    const subject = `${sale.shop.name} receipt ${sale.bill_no}`;
    try {
      if (method === 'copy') {
        await navigator.clipboard.writeText(text);
        notify({ type: 'success', title: 'Receipt copied', message: 'Paste it into any message.' });
      } else if (method === 'device') {
        await navigator.share({ title: subject, text });
      } else if (method === 'whatsapp') {
        window.open(`https://wa.me/${intl}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      } else if (method === 'sms') {
        window.location.href = `sms:${digits}?body=${encodeURIComponent(text)}`;
      } else if (method === 'email') {
        window.location.href = `mailto:${recipient.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
      }
      onClose();
    } catch (err) {
      if (err?.name !== 'AbortError') {
        notify({ type: 'error', title: 'Could not share the receipt', message: err?.message });
      }
    }
  }

  const methods = [
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'sms', label: 'SMS' },
    { value: 'email', label: 'Email' },
    { value: 'copy', label: 'Copy text' },
  ];
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    methods.push({ value: 'device', label: 'Device share' });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Share receipt"
      subtitle="Select a delivery method."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button onClick={share} disabled={!canShare}>
            Share receipt
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <TextField
          label="Receipt"
          value={`Receipt ${sale.bill_no}: ${money(sale.net_total)}`}
          readOnly
          disabled
        />
        <div className="field">
          <span className="field-label">Delivery method</span>
          <Segmented
            ariaLabel="Delivery method"
            value={method}
            onChange={setMethod}
            options={methods}
            size="sm"
          />
        </div>
        {needsRecipient && (
          <TextField
            label="Recipient"
            placeholder={method === 'email' ? 'name@example.com' : 'e.g. 024 412 3456'}
            inputMode={method === 'email' ? 'email' : 'tel'}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            error={recipientError}
          />
        )}
        <pre className="receipt-text-preview">{text}</pre>
        <p className="muted small">
          No customer personal information is stored. The receipt opens in your chosen app for you
          to send.
        </p>
      </div>
    </Dialog>
  );
}

export function SaleReturnDialog({ open, onClose, sale, onSaved }) {
  const { notify } = useApp();
  const [quantities, setQuantities] = useState({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  // The API takes one product per return, so each line has its own Idempotency-Key.
  const keys = useRef({});

  useEffect(() => {
    if (open) {
      keys.current = {};
      setQuantities({});
      setReason('');
      setError(null);
    }
  }, [open]);

  if (!sale) return null;
  const returnable = sale.items.filter((i) => i.returnable_quantity > 0);
  const chosen = returnable.filter((i) => (quantities[i.product_id] ?? 0) > 0);
  const refund = chosen.reduce((sum, i) => sum + quantities[i.product_id] * i.unit_price, 0);

  async function save() {
    setSaving(true);
    setError(null);
    let cash = 0;
    let credit = 0;
    let done = 0;
    try {
      for (const item of chosen) {
        keys.current[item.product_id] ??= uuid();
        const { data } = await api.postOnce(
          '/sale-returns',
          {
            sale_id: sale.sale_id,
            product_id: item.product_id,
            quantity: quantities[item.product_id],
            reason: reason.trim(),
          },
          keys.current[item.product_id],
        );
        // This line is saved: drop it from the form, so a retry only sends what is left.
        delete keys.current[item.product_id];
        setQuantities((current) => ({ ...current, [item.product_id]: 0 }));
        cash += data.cash_refunded;
        credit += data.credit_applied;
        done += 1;
      }
      const parts = [
        cash > 0 && `Give back ${money(cash)} in cash`,
        credit > 0 && `${money(credit)} taken off their debt`,
      ].filter(Boolean);
      notify({
        type: 'success',
        title: 'Return recorded',
        message: parts.join(' · ') || 'Stock restored',
      });
      onSaved?.();
      onClose();
    } catch (err) {
      const saved =
        done > 0
          ? `${plural(done, 'item')} saved${cash > 0 ? ` (give back ${money(cash)} in cash)` : ''}, but the next one was not. `
          : '';
      setError(`${saved}${err.message}`);
      // Why: Show what the server really recorded before anything is sent again.
      onSaved?.();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={saving}
      title={`Customer return — ${sale.bill_no}`}
      subtitle="Choose the items the customer is bringing back. They go back into stock."
      footer={
        <>
          <span className="footer-total">Refund: {money(refund)}</span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={chosen.length === 0 || !reason.trim()}>
            Record return
          </Button>
        </>
      }
    >
      {returnable.length === 0 ? (
        <Alert tone="info">Every item on this receipt has already been returned.</Alert>
      ) : (
        <div className="form-stack">
          <ul className="return-lines">
            {returnable.map((i) => (
              <li key={i.product_id}>
                <span>
                  <strong>{i.product_name}</strong>
                  <span className="muted small">
                    {i.detail} · {money(i.unit_price)} each · {i.returnable_quantity} can be
                    returned
                  </span>
                </span>
                <Stepper
                  label={i.product_name}
                  value={quantities[i.product_id] ?? 0}
                  min={0}
                  max={i.returnable_quantity}
                  onChange={(q) => setQuantities((current) => ({ ...current, [i.product_id]: q }))}
                />
              </li>
            ))}
          </ul>
          <TextField
            label="Reason"
            placeholder="e.g. Wrong class level bought"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            required
          />
          {sale.customer_name && sale.customer_balance > 0 && (
            <Alert tone="info">
              {sale.customer_name} owes {money(sale.customer_balance)}. The refund reduces that
              first; only the rest is paid back in cash.
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}

/** Cancel a whole sale that was rung up by mistake. Reports keep it apart from customer returns. */
export function VoidSaleDialog({ open, onClose, sale, onSaved }) {
  const { notify } = useApp();
  const submitKey = useSubmitKey(open);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  if (!sale) return null;
  const units = sale.items.reduce((sum, i) => sum + i.returnable_quantity, 0);
  const refund = sale.items.reduce((sum, i) => sum + i.returnable_quantity * i.unit_price, 0);
  // Why: The same split the server makes: the customer's debt first, then cash.
  const credit = Math.min(refund, Math.max(0, sale.customer_balance ?? 0));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.postOnce(
        `/sales/${sale.sale_id}/void`,
        { reason: reason.trim() || undefined },
        submitKey.current,
      );
      const parts = [
        data.cash_refunded > 0 && `Give back ${money(data.cash_refunded)} in cash`,
        data.credit_applied > 0 && `${money(data.credit_applied)} taken off their debt`,
      ].filter(Boolean);
      notify({
        type: 'success',
        title: `Sale ${sale.bill_no} voided`,
        message: parts.join(' · ') || 'Stock restored',
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
      // Why: A conflict means the sale has changed since this page loaded, so show its latest state.
      if (err.status === 409) onSaved?.();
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
      title={`Void sale ${sale.bill_no}?`}
      subtitle="For a sale rung up by mistake. This cannot be undone."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Keep sale
          </Button>
          <Button variant="danger" onClick={save} loading={saving} disabled={units === 0}>
            Void sale
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Alert tone="info">
          If the customer is bringing items back, record a customer return instead.
        </Alert>
        <div className="review-list">
          <KeyValue label="Put back into stock" value={plural(units, 'item')} />
          {credit > 0 && <KeyValue label="Taken off their debt" value={money(credit)} />}
          <KeyValue label="Cash to give back" value={money(refund - credit)} strong />
        </div>
        <TextField
          label="Reason (optional)"
          placeholder="e.g. Wrong items entered"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
        />
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}

export function CustomerDialog({ open, onClose, customer, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState({
    name: '',
    phone: '',
    type: 'customer',
    credit_limit: '',
    active: true,
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({
        name: customer?.name ?? '',
        phone: customer?.phone ?? '',
        type: customer?.type ?? 'customer',
        credit_limit: customer?.credit_limit != null ? moneyInputValue(customer.credit_limit) : '',
        active: customer?.active ?? true,
      });
      setError(null);
    }
  }, [open, customer]);

  const limit = form.credit_limit === '' ? null : parseMoney(form.credit_limit);
  const limitError =
    form.credit_limit !== '' && limit === null ? 'Enter a valid amount or leave it empty.' : null;
  const phoneError =
    form.phone.trim() && !isPhone(form.phone)
      ? 'Enter 7 to 20 digits. Spaces, dashes and a leading + are fine.'
      : null;

  async function save(e) {
    e.preventDefault();
    if (!form.name.trim() || limitError || phoneError) {
      setError(limitError ?? phoneError ?? 'Enter the customer name.');
      return;
    }
    setSaving(true);
    setError(null);
    const body = { name: form.name.trim(), type: form.type, credit_limit: limit };
    const phone = form.phone.trim();
    try {
      const saved = customer
        ? await api.patch(`/customers/${customer.customer_id}`, {
            ...body,
            phone: phone || null,
            active: form.active,
          })
        : await api.post('/customers', { ...body, phone: phone || undefined });
      notify({
        type: 'success',
        title: customer ? 'Customer updated' : 'Customer added',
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
      title={customer ? 'Edit customer' : 'Add customer'}
      subtitle="Named customers can buy on credit (for example other book sellers)."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="customer-form" className="form-stack" onSubmit={save} noValidate>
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
        <SelectField
          label="Type"
          value={form.type}
          onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
          options={[
            { value: 'customer', label: 'Customer / school' },
            { value: 'bookseller', label: 'Book seller' },
          ]}
        />
        <TextField
          label="Credit limit (optional)"
          prefix="GH₵"
          inputMode="decimal"
          value={form.credit_limit}
          onChange={(e) => setForm((f) => ({ ...f, credit_limit: e.target.value }))}
          error={limitError}
          hint="Leave empty for no limit. The till warns before a sale goes over it."
        />
        {customer && (
          <Toggle
            checked={form.active}
            onChange={(active) => setForm((f) => ({ ...f, active }))}
            label="Active"
          />
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Dialog>
  );
}

export function CustomerPaymentDialog({ open, onClose, customer, onSaved }) {
  const { notify } = useApp();
  const submitKey = useSubmitKey(open);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmount('');
      setNote('');
      setError(null);
    }
  }, [open]);

  if (!customer) return null;
  const value = parseMoney(amount);
  const amountError =
    amount === ''
      ? null
      : value === null || value <= 0
        ? 'Enter an amount greater than GH₵ 0.00.'
        : value > customer.balance
          ? `They only owe ${money(customer.balance)}.`
          : null;

  async function save(e) {
    e.preventDefault();
    if (!value || amountError) return;
    setSaving(true);
    setError(null);
    try {
      const { data: saved } = await api.postOnce(
        '/customer-payments',
        { customer_id: customer.customer_id, amount: value, note: note.trim() || undefined },
        submitKey.current,
      );
      notify({
        type: 'success',
        title: 'Payment recorded',
        message: `${money(saved.amount)} from ${customer.name}`,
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
      title="Record customer payment"
      subtitle={`${customer.name} owes ${money(customer.balance)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="customer-payment-form"
            loading={saving}
            disabled={!value || Boolean(amountError)}
          >
            Record payment
          </Button>
        </>
      }
    >
      <form id="customer-payment-form" className="form-stack" onSubmit={save} noValidate>
        {customer.balance <= 0 ? (
          <Alert tone="success">This customer owes nothing.</Alert>
        ) : (
          <>
            <TextField
              label="Amount received"
              prefix="GH₵"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={amountError}
              hint={
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setAmount(moneyInputValue(customer.balance))}
                >
                  Full balance
                </button>
              }
            />
            <TextField
              label="Note (optional)"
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

export function PeriodDialog({ open, onClose, from, to, onApply, maxDays }) {
  const [range, setRange] = useState({ from, to });

  useEffect(() => {
    if (open) setRange({ from, to });
  }, [open, from, to]);

  const error =
    !range.from || !range.to
      ? 'Choose both dates.'
      : range.from > range.to
        ? '"From" must be on or before "To".'
        : maxDays && shiftDay(range.from, maxDays - 1) < range.to
          ? `Choose a period of ${maxDays} days or less.`
          : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Select reporting period"
      subtitle="Choose the first and last day to include."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onApply(range);
              onClose();
            }}
            disabled={Boolean(error)}
          >
            Apply filters
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <TextField
          label="From"
          type="date"
          value={range.from}
          max={todayKey()}
          onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
        />
        <TextField
          label="To"
          type="date"
          value={range.to}
          max={todayKey()}
          onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
          error={error}
        />
      </div>
    </Dialog>
  );
}
