// Purpose: "Add textbook / stationery" and "Check product details" dialogs (wireframe 06).
// Validates on the client first (clear messages like "Enter a price greater than GH₵ 0.00"),
// then shows any server rule errors (duplicates, barcode clashes) inline.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { Dialog } from '../components/Dialog.jsx';
import {
  Alert,
  Button,
  SelectField,
  Segmented,
  Spinner,
  TextField,
  Toggle,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { loadCatalog } from '../lib/catalog.js';
import { money, moneyInputValue, parseIntSafe, parseMoney, uuid } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';

/**
 * Build the empty form state.
 *
 * @param {Record<string, any> | null} product - Product being edited, or null for a new one.
 * @param {number} defaultLow - Default low-stock level from settings.
 * @returns {Record<string, any>} Form state.
 */
function initialForm(product, defaultLow) {
  if (!product) {
    return {
      type: 'book',
      name: '',
      level_id: '',
      brand_id: '',
      supplier_id: '',
      selling_price: '',
      latest_cost: '',
      opening_quantity: '0',
      low_stock_level: String(defaultLow ?? 5),
      barcode: '',
      values: {},
      active: true,
    };
  }
  return {
    type: product.type,
    name: product.name,
    level_id: product.level_id ?? '',
    brand_id: product.brand_id ?? '',
    supplier_id: product.supplier_id,
    selling_price: moneyInputValue(product.selling_price),
    latest_cost: moneyInputValue(product.latest_cost),
    opening_quantity: '0',
    low_stock_level: String(product.low_stock_level),
    barcode: product.barcode ?? '',
    values: Object.fromEntries(product.attributes.map((a) => [a.attribute_id, a.value_id])),
    active: product.active,
  };
}

/**
 * Pick-list options, keeping the product's current choice even if it has since been hidden.
 *
 * @param {Array<{ value: string, label: string }>} options - Active options.
 * @param {string | null | undefined} value - Current value.
 * @param {string | null | undefined} label - Current label.
 * @returns {Array<{ value: string, label: string }>} Options.
 */
function withCurrent(options, value, label) {
  if (!value || options.some((o) => o.value === value)) return options;
  return [...options, { value, label: `${label ?? 'Current choice'} (hidden)` }];
}

export function ProductDialog({ open, onClose, product, onSaved, defaultType }) {
  const { settings, notify } = useApp();
  const isEdit = Boolean(product);
  const catalog = useApi(() => (open ? loadCatalog() : Promise.resolve(null)), [open]);
  const [form, setForm] = useState(() => initialForm(product, settings.default_low_stock_level));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      const next = initialForm(product, settings.default_low_stock_level);
      if (!product && defaultType) next.type = defaultType;
      setForm(next);
      setErrors({});
      setServerError(null);
    }
  }, [open, product, settings.default_low_stock_level, defaultType]);

  const currentValue = (attributeId) => {
    const current = product?.attributes.find((a) => a.attribute_id === attributeId);
    return [current?.value_id, current?.value];
  };
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const isBook = form.type === 'book';
  const cat = catalog.data;

  const margin = useMemo(() => {
    const price = parseMoney(form.selling_price);
    const cost = parseMoney(form.latest_cost);
    if (!price || cost === null) return null;
    return { profit: price - cost, pct: Math.round(((price - cost) / price) * 1000) / 10 };
  }, [form.selling_price, form.latest_cost]);

  function validate() {
    const e = {};
    if (!form.name.trim()) e.name = isBook ? 'Enter the book title.' : 'Enter the item name.';
    if (isBook && !form.level_id) e.level_id = 'Choose a class level.';
    if (!isBook && !form.brand_id) e.brand_id = 'Choose a brand.';
    if (!form.supplier_id) e.supplier_id = isBook ? 'Choose a publisher.' : 'Choose a supplier.';
    const price = parseMoney(form.selling_price);
    if (price === null || price <= 0) e.selling_price = 'Enter a price greater than GH₵ 0.00.';
    const cost = form.latest_cost === '' ? 0 : parseMoney(form.latest_cost);
    if (cost === null) e.latest_cost = 'Enter a valid cost, e.g. 32.00.';
    const low = parseIntSafe(form.low_stock_level);
    if (low === null || low < 0 || low > 100000)
      e.low_stock_level = 'Enter a whole number from 0 to 100,000.';
    if (!isEdit) {
      const qty = parseIntSafe(form.opening_quantity || '0');
      if (qty === null || qty < 0) e.opening_quantity = 'Enter a whole number of units.';
      if (qty > 100000) e.opening_quantity = 'Enter 100,000 or less.';
      if (qty > 0 && (cost === null || cost === 0))
        e.latest_cost = 'Enter the unit cost so the publisher balance is correct.';
    }
    if (form.barcode && !/^[A-Za-z0-9-]+$/.test(form.barcode.trim()))
      e.barcode = 'Use only letters, digits and dashes.';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function save(e) {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setServerError(null);
    const barcode = form.barcode.trim();
    const common = {
      name: form.name.trim(),
      ...(isBook ? { level_id: form.level_id } : { brand_id: form.brand_id }),
      selling_price: parseMoney(form.selling_price),
      low_stock_level: parseIntSafe(form.low_stock_level),
      value_ids: Object.values(form.values).filter(Boolean),
    };
    try {
      let saved;
      if (isEdit) {
        saved = await api.patch(`/products/${product.product_id}`, {
          ...common,
          barcode: barcode || null,
          active: form.active,
        });
        notify({ type: 'success', title: 'Product updated', message: saved.name });
      } else {
        saved = await api.post('/products', {
          ...common,
          type: form.type,
          supplier_id: form.supplier_id,
          barcode: barcode || undefined,
        });
        await addOpeningStock(saved);
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setServerError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Stock only enters through deliveries, so opening stock is the product's first delivery.
  async function addOpeningStock(saved) {
    const quantity = parseIntSafe(form.opening_quantity || '0');
    if (quantity === 0) {
      notify({
        type: 'success',
        title: 'Product added',
        message: `${saved.name}. Use Receive stock when copies arrive.`,
      });
      return;
    }
    try {
      await api.postOnce(
        '/deliveries',
        {
          supplier_id: saved.supplier_id,
          lines: [
            { product_id: saved.product_id, quantity, unit_cost: parseMoney(form.latest_cost) },
          ],
        },
        uuid(),
      );
      notify({
        type: 'success',
        title: 'Product added',
        message: `${saved.name}, ${quantity} in stock`,
      });
    } catch (err) {
      // Why: The product itself is saved, so close the form; submitting it again would be a duplicate.
      notify({
        type: 'warning',
        title: 'Product added without opening stock',
        message: `${err.message} Check its quantity in Inventory, then use Receive stock if it is still 0.`,
      });
    }
  }

  const title = isEdit ? 'Check product details' : isBook ? 'Add textbook' : 'Add stationery';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        isEdit
          ? 'Update the product details.'
          : `Enter the ${isBook ? 'textbook' : 'stationery'} details.`
      }
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="product-form" loading={saving}>
            {isEdit ? 'Save changes' : isBook ? 'Save textbook' : 'Save item'}
          </Button>
        </>
      }
    >
      {!cat ? (
        catalog.error ? (
          <Alert tone="danger">{catalog.error.message}</Alert>
        ) : (
          <Spinner />
        )
      ) : (
        <form id="product-form" className="form-grid" onSubmit={save} noValidate>
          {!isEdit && (
            <div className="span-2">
              <Segmented
                ariaLabel="Product type"
                value={form.type}
                onChange={(type) => setForm((f) => ({ ...f, type }))}
                options={[
                  { value: 'book', label: 'Textbook' },
                  { value: 'stationery', label: 'Stationery' },
                ]}
              />
            </div>
          )}
          <TextField
            className="span-2"
            label={isBook ? 'Book title' : 'Item name'}
            placeholder={isBook ? 'e.g. Mathematics' : 'e.g. Exercise Book'}
            value={form.name}
            onChange={set('name')}
            error={errors.name}
            required
            maxLength={150}
          />
          {isBook ? (
            <SelectField
              label="Class level"
              value={form.level_id}
              onChange={set('level_id')}
              placeholder="Choose class level"
              options={withCurrent(
                cat.levels.map((l) => ({ value: l.level_id, label: l.name })),
                product?.level_id,
                product?.level_name,
              )}
              error={errors.level_id}
              required
              hint={
                cat.levels.length === 0
                  ? 'Add class levels in Settings → Catalog lists.'
                  : undefined
              }
            />
          ) : (
            <SelectField
              label="Brand"
              value={form.brand_id}
              onChange={set('brand_id')}
              placeholder="Choose brand"
              options={withCurrent(
                cat.brands.map((b) => ({ value: b.brand_id, label: b.name })),
                product?.brand_id,
                product?.brand_name,
              )}
              error={errors.brand_id}
              required
              hint={cat.brands.length === 0 ? 'Add brands in Settings → Catalog lists.' : undefined}
            />
          )}
          <SelectField
            label={isBook ? 'Publisher' : 'Supplier'}
            value={form.supplier_id}
            onChange={set('supplier_id')}
            placeholder={isBook ? 'Choose publisher' : 'Choose supplier'}
            options={withCurrent(
              cat.suppliers.map((s) => ({ value: s.supplier_id, label: s.name })),
              product?.supplier_id,
              product?.supplier_name,
            )}
            disabled={isEdit}
            error={errors.supplier_id}
            required
            hint={
              isEdit ? 'Cannot be changed. Hide this product and add a new one instead.' : undefined
            }
          />
          {/* Why: Attributes (size, leaves, colour) describe stationery; books show them only if already set. */}
          {(!isBook || Object.values(form.values).some(Boolean)) &&
            cat.attributes.map((attr) => (
              <SelectField
                key={attr.attribute_id}
                label={`${attr.name} (optional)`}
                value={form.values[attr.attribute_id] ?? ''}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    values: { ...f.values, [attr.attribute_id]: e.target.value },
                  }))
                }
                placeholder="—"
                options={withCurrent(
                  attr.values.map((v) => ({ value: v.value_id, label: v.value })),
                  ...currentValue(attr.attribute_id),
                )}
              />
            ))}
          <TextField
            label="Selling price"
            prefix="GH₵"
            inputMode="decimal"
            placeholder="0.00"
            value={form.selling_price}
            onChange={set('selling_price')}
            error={errors.selling_price}
            required
          />
          <TextField
            label="Unit cost"
            prefix="GH₵"
            inputMode="decimal"
            placeholder="0.00"
            value={form.latest_cost}
            onChange={set('latest_cost')}
            error={errors.latest_cost}
            disabled={isEdit}
            hint={
              isEdit
                ? 'Cost updates automatically when a delivery is recorded.'
                : margin
                  ? `Profit ${money(margin.profit)} per unit (${margin.pct}% margin)`
                  : 'What the publisher charges per copy.'
            }
          />
          {!isEdit && (
            <TextField
              label="Opening quantity"
              suffix="units"
              inputMode="numeric"
              value={form.opening_quantity}
              onChange={set('opening_quantity')}
              error={errors.opening_quantity}
              hint="Saved as a delivery from the publisher."
            />
          )}
          <TextField
            label="Low-stock alert at"
            suffix="units"
            inputMode="numeric"
            value={form.low_stock_level}
            onChange={set('low_stock_level')}
            error={errors.low_stock_level}
          />
          <TextField
            label="Barcode / SKU (optional)"
            value={form.barcode}
            onChange={set('barcode')}
            error={errors.barcode}
            maxLength={64}
            hint="Scan it at the till to add the item instantly."
          />
          {isEdit && (
            <div className="span-2">
              <Toggle
                checked={form.active}
                onChange={(active) => setForm((f) => ({ ...f, active }))}
                label="Available for sale"
                description="Hidden products stay in reports but do not appear at the till."
              />
            </div>
          )}
          {serverError && (
            <Alert tone="danger" className="span-2">
              {serverError}
            </Alert>
          )}
        </form>
      )}
    </Dialog>
  );
}
