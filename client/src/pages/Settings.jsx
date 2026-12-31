// Purpose: Settings (wireframe 07): shop information, account, appearance, receipt preferences
// (kept on this device), and the pick-lists products use (class levels, brands, attributes and values).

import {
  Check,
  Eye,
  EyeOff,
  LogOut as LogOutIcon,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Store,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client.js';
import { listAll } from '../api/shop.js';
import { LogOut } from '../components/LogOut.jsx';
import { ReceiptView } from '../components/ReceiptView.jsx';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  KeyValue,
  PageHeader,
  SkeletonRows,
  TextAreaField,
  TextField,
  cx,
} from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { useApi } from '../lib/hooks.js';
import { useSlidingPill } from '../lib/useSlidingPill.jsx';

const SAMPLE_SALE = {
  bill_no: 'B-000000',
  sold_at: new Date().toISOString(),
  items: [
    {
      product_id: 'a',
      product_name: 'English Textbook',
      detail: 'JHS 1',
      variant: '',
      quantity: 1,
      unit_price: 4500,
      line_total: 4500,
      returned_quantity: 0,
    },
    {
      product_id: 'b',
      product_name: 'Exercise Book',
      detail: 'Vistaline',
      variant: 'A4 · 80 leaves',
      quantity: 2,
      unit_price: 1200,
      line_total: 2400,
      returned_quantity: 0,
    },
  ],
  total: 6900,
  refunded: 0,
  net_total: 6900,
  amount_paid: 6900,
  customer_name: null,
  balance_due: 0,
};

export default function Settings() {
  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Shop details, appearance, receipts and product lists"
      />
      <div className="grid-2-1 settings-grid">
        <div className="stack">
          <ShopSection />
          <ReceiptSection />
          <CatalogSection />
        </div>
        <div className="stack">
          <AccountSection />
          <AppearanceSection />
        </div>
      </div>
    </>
  );
}

function ShopSection() {
  const { settings, shopKnown } = useApp();
  return (
    <Card
      title="Shop information"
      subtitle="Shown on every receipt"
      actions={<Store size={18} className="muted" aria-hidden />}
    >
      <div className="form-stack">
        {shopKnown ? (
          <div className="review-list">
            <KeyValue label="Shop name" value={settings.shop_name} />
            <KeyValue label="Address" value={settings.address || 'Not set'} />
            <KeyValue label="Phone" value={settings.phone || 'Not set'} />
          </div>
        ) : (
          <p className="muted">The shop details will show here after the first sale.</p>
        )}
        <p className="muted small">
          To change these, ask whoever runs the server to edit SHOP_NAME, SHOP_ADDRESS and
          SHOP_PHONE in its .env file and restart it.
        </p>
      </div>
    </Card>
  );
}

function AccountSection() {
  const { settings } = useApp();
  return (
    <Card title="Account" actions={<User size={18} className="muted" aria-hidden />}>
      <div className="form-stack">
        <KeyValue label="Logged in as" value={settings.cashier_name} />
        <LogOut>
          {(requestLogOut) => (
            <Button variant="secondary" icon={LogOutIcon} onClick={requestLogOut}>
              Log out
            </Button>
          )}
        </LogOut>
      </div>
    </Card>
  );
}

function AppearanceSection() {
  const { themePref, setThemePref } = useApp();
  const themePill = useSlidingPill();
  const options = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];
  return (
    <Card title="Appearance" subtitle="Saved on this device">
      <div
        ref={themePill.ref}
        className={cx('theme-options', themePill.hasPill && 'has-pill')}
        role="radiogroup"
        aria-label="Theme"
      >
        {themePill.indicator}
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={themePref === o.value}
            className={cx('theme-option', themePref === o.value && 'is-active')}
            onClick={() => setThemePref(o.value)}
          >
            <o.icon size={20} aria-hidden />
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}

function ReceiptSection() {
  const { settings, setPreferences, notify } = useApp();
  const saved = {
    receipt_footer: settings.receipt_footer,
    default_low_stock_level: String(settings.default_low_stock_level),
  };
  const [values, setValues] = useState(saved);
  const set = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  const dirty = Object.keys(saved).some((key) => values[key] !== saved[key]);
  const level = Number(values.default_low_stock_level);
  const levelError =
    values.default_low_stock_level === '' || level > 100000
      ? 'Enter a whole number from 0 to 100,000.'
      : null;
  return (
    <Card title="Receipt & product preferences" subtitle="Saved on this device">
      <div className="receipt-settings">
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (levelError) return;
            setPreferences({
              receipt_footer: values.receipt_footer.trim(),
              default_low_stock_level: level,
            });
            set('receipt_footer', values.receipt_footer.trim());
            notify({ type: 'success', title: 'Preferences saved on this device' });
          }}
        >
          <TextAreaField
            label="Receipt footer"
            value={values.receipt_footer}
            onChange={(e) => set('receipt_footer', e.target.value)}
            maxLength={160}
            hint="A short thank-you, return policy or contact line."
          />
          <TextField
            label="Default low-stock level"
            inputMode="numeric"
            value={values.default_low_stock_level}
            onChange={(e) => set('default_low_stock_level', e.target.value.replace(/\D/g, ''))}
            suffix="units"
            hint="Suggested for new products. Each product can have its own level."
            error={levelError}
          />
          <Button type="submit" disabled={!dirty || Boolean(levelError)}>
            Save preferences
          </Button>
        </form>
        <div className="receipt-sample" aria-label="Receipt preview">
          <div className="field-label">Preview</div>
          <ReceiptView
            sale={{
              ...SAMPLE_SALE,
              shop: { name: settings.shop_name, address: settings.address, phone: settings.phone },
            }}
            compact
            footerOverride={values.receipt_footer}
          />
        </div>
      </div>
    </Card>
  );
}

const LISTS = [
  {
    key: 'levels',
    label: 'Class levels',
    path: '/levels',
    idKey: 'level_id',
    hint: 'Used for textbooks, e.g. "Primary 6", "JHS 1".',
  },
  {
    key: 'brands',
    label: 'Brands',
    path: '/brands',
    idKey: 'brand_id',
    hint: 'Used for stationery, e.g. "Vistaline".',
  },
  {
    key: 'attributes',
    label: 'Attributes',
    path: '/attributes',
    idKey: 'attribute_id',
    hint: 'Describe stationery, e.g. Size → A4, Leaves → 80 leaves.',
  },
];

function CatalogSection() {
  const [tab, setTab] = useState('levels');
  const tabsPill = useSlidingPill();
  const list = LISTS.find((l) => l.key === tab);
  const data = useApi(
    () => listAll(list.path).then((items) => ({ path: list.path, items })),
    [list.path],
  );

  return (
    <Card title="Product lists" subtitle={list.hint}>
      <div
        ref={tabsPill.ref}
        className={cx('segmented segmented-sm', tabsPill.hasPill && 'has-pill')}
        role="tablist"
        aria-label="List"
      >
        {tabsPill.indicator}
        {LISTS.map((l) => (
          <button
            key={l.key}
            type="button"
            role="tab"
            aria-selected={tab === l.key}
            className={cx('segment', tab === l.key && 'is-active')}
            onClick={() => setTab(l.key)}
          >
            {l.label}
          </button>
        ))}
      </div>
      {data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data || data.data.path !== list.path ? (
        <SkeletonRows rows={4} />
      ) : list.key === 'attributes' ? (
        <AttributeList attributes={data.data.items} reload={data.reload} />
      ) : (
        <NameList
          items={data.data.items}
          path={list.path}
          idKey={list.idKey}
          noun={list.key === 'levels' ? 'level' : 'brand'}
          reload={data.reload}
        />
      )}
    </Card>
  );
}

/** Add, rename and hide/show records that only have a name (levels, brands). */
function NameList({ items, path, idKey, noun, reload }) {
  const { notify } = useApp();
  const [adding, setAdding] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(action, success) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (success) notify({ type: 'success', title: success });
      await reload();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-stack">
      <form
        className="inline-add"
        onSubmit={async (e) => {
          e.preventDefault();
          const name = adding.trim();
          if (name && (await run(() => api.post(path, { name }), `Added ${name}`))) setAdding('');
        }}
      >
        <input
          className="input"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          placeholder={`New ${noun} name`}
          aria-label={`New ${noun} name`}
          maxLength={60}
        />
        <Button type="submit" icon={Plus} disabled={!adding.trim()} loading={busy}>
          Add
        </Button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {items.length === 0 ? (
        <EmptyState compact title={`No ${noun}s yet`} />
      ) : (
        <ul className="name-list">
          {items.map((item) => (
            <NameRow
              key={item[idKey]}
              name={item.name}
              active={item.active}
              onRename={(name) =>
                run(() => api.patch(`${path}/${item[idKey]}`, { name }), 'Renamed')
              }
              onToggle={() =>
                run(
                  () => api.patch(`${path}/${item[idKey]}`, { active: !item.active }),
                  item.active ? `${item.name} hidden` : `${item.name} shown`,
                )
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function NameRow({ name, active, onRename, onToggle, children }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  return (
    <li className={cx('name-row', !active && 'is-hidden')}>
      <div className="name-row-main">
        {editing ? (
          <form
            className="inline-add"
            onSubmit={async (e) => {
              e.preventDefault();
              if (draft.trim() && draft.trim() !== name) {
                if (await onRename(draft.trim())) setEditing(false);
              } else setEditing(false);
            }}
          >
            <input
              className="input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={`Rename ${name}`}
              maxLength={60}
              autoFocus
            />
            <IconButton icon={Check} label="Save name" type="submit" />
            <IconButton
              icon={X}
              label="Cancel"
              onClick={() => {
                setDraft(name);
                setEditing(false);
              }}
            />
          </form>
        ) : (
          <>
            <span className="strong">{name}</span>
            {!active && <span className="pill pill-neutral">Hidden</span>}
            <div className="row-actions">
              <IconButton icon={Pencil} label={`Rename ${name}`} onClick={() => setEditing(true)} />
              <IconButton
                icon={active ? EyeOff : Eye}
                label={active ? `Hide ${name}` : `Show ${name}`}
                onClick={onToggle}
              />
            </div>
          </>
        )}
      </div>
      {children}
    </li>
  );
}

function AttributeList({ attributes, reload }) {
  const { notify } = useApp();
  const [adding, setAdding] = useState('');
  const [valueDrafts, setValueDrafts] = useState({});
  const [error, setError] = useState(null);

  async function run(action, success) {
    setError(null);
    try {
      await action();
      if (success) notify({ type: 'success', title: success });
      await reload();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  return (
    <div className="form-stack">
      <form
        className="inline-add"
        onSubmit={async (e) => {
          e.preventDefault();
          const name = adding.trim();
          if (name && (await run(() => api.post('/attributes', { name }), `Added ${name}`)))
            setAdding('');
        }}
      >
        <input
          className="input"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          placeholder="New attribute, e.g. Colour"
          aria-label="New attribute name"
          maxLength={60}
        />
        <Button type="submit" icon={Plus} disabled={!adding.trim()}>
          Add
        </Button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {attributes.length === 0 ? (
        <EmptyState compact title="No attributes yet" />
      ) : (
        <ul className="name-list">
          {attributes.map((attr) => {
            const id = attr.attribute_id;
            const draft = valueDrafts[id] ?? '';
            return (
              <NameRow
                key={id}
                name={attr.name}
                active={attr.active}
                onRename={(name) => run(() => api.patch(`/attributes/${id}`, { name }), 'Renamed')}
                onToggle={() =>
                  run(
                    () => api.patch(`/attributes/${id}`, { active: !attr.active }),
                    attr.active ? `${attr.name} hidden` : `${attr.name} shown`,
                  )
                }
              >
                <div className="value-chips">
                  {attr.values.map((v) => (
                    <button
                      key={v.value_id}
                      type="button"
                      className={cx('value-chip', !v.active && 'is-hidden')}
                      title={v.active ? `Hide "${v.value}"` : `Show "${v.value}"`}
                      onClick={() =>
                        run(() =>
                          api.patch(`/attributes/${id}/values/${v.value_id}`, {
                            active: !v.active,
                          }),
                        )
                      }
                    >
                      {v.value}
                      {v.active ? <X size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
                    </button>
                  ))}
                  <form
                    className="value-add"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const value = draft.trim();
                      if (
                        value &&
                        (await run(() => api.post(`/attributes/${id}/values`, { value })))
                      )
                        setValueDrafts((c) => ({ ...c, [id]: '' }));
                    }}
                  >
                    <input
                      className="input"
                      value={draft}
                      onChange={(e) => setValueDrafts((c) => ({ ...c, [id]: e.target.value }))}
                      placeholder="Add value"
                      aria-label={`Add value to ${attr.name}`}
                      maxLength={60}
                    />
                  </form>
                </div>
              </NameRow>
            );
          })}
        </ul>
      )}
      <p className="muted small">
        Hidden items stay on existing products and receipts; they just stop appearing in pick-lists.
      </p>
    </div>
  );
}
