// Purpose: Publishers & Debts (wireframes 01, 03): outstanding balances per publisher, the selected
// publisher's recent balance-affecting records, and actions for returns, settlements and deliveries.

import {
  ArrowLeftRight,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { loadLedger, loadSupplierActivity, loadSuppliers } from '../api/shop.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  KeyValue,
  PageHeader,
  SearchInput,
  SkeletonRows,
  StatCard,
  StatusPill,
  cx,
} from '../components/ui.jsx';
import { DeliveryDialog } from '../dialogs/StockDialogs.jsx';
import {
  SupplierFormDialog,
  SupplierPaymentDialog,
  SupplierReturnDialog,
} from '../dialogs/SupplierDialogs.jsx';
import { fmtDate, fmtShortDay, money, monthStart, num, plural, todayKey } from '../lib/format.js';
import { useApi, useMediaQuery } from '../lib/hooks.js';

const LEDGER_LABELS = { delivery: 'Delivery', return: 'Return', payment: 'Settlement' };

export default function Publishers() {
  const navigate = useNavigate();
  const isPhone = useMediaQuery('(max-width: 767px)');
  const suppliers = useApi(() => loadSuppliers(), []);
  const activity = useApi(() => loadSupplierActivity(monthStart(todayKey())), []);
  const [query, setQuery] = useState('');
  const [balance, setBalance] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [dialog, setDialog] = useState(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (suppliers.data ?? []).filter(
      (s) =>
        (!q || s.name.toLowerCase().includes(q) || (s.phone ?? '').includes(q)) &&
        (balance === '' ||
          (balance === 'open' && s.balance > 0) ||
          (balance === 'settled' && s.balance <= 0) ||
          (balance === 'inactive' && !s.active)),
    );
  }, [suppliers.data, query, balance]);

  useEffect(() => {
    if (!selectedId && list.length > 0 && !isPhone) setSelectedId(list[0].supplier_id);
  }, [list, selectedId, isPhone]);

  const selected = (suppliers.data ?? []).find((s) => s.supplier_id === selectedId) ?? null;
  const ledger = useApi(
    () => (selectedId && !isPhone ? loadLedger(selectedId) : Promise.resolve(null)),
    [selectedId, isPhone],
  );
  // Why: While the next publisher loads, never show the previous one's figures under its name.
  const account = ledger.data?.supplier.supplier_id === selectedId ? ledger.data : null;
  const monthly = activity.data;
  const outstanding = (suppliers.data ?? []).reduce((sum, s) => sum + Math.max(0, s.balance), 0);

  function refresh() {
    suppliers.reload();
    activity.reload();
    ledger.reload();
  }

  return (
    <>
      <PageHeader
        title="Publishers & Debts"
        subtitle="Publisher balances and transaction records"
        actions={
          <>
            <Button variant="secondary" icon={Plus} onClick={() => setDialog({ type: 'add' })}>
              Add publisher
            </Button>
            <Button
              icon={RotateCcw}
              onClick={() => setDialog({ type: 'return', supplierId: selectedId })}
            >
              Record return
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          icon={Wallet}
          label="Outstanding balance"
          loading={!suppliers.data}
          value={money(outstanding, { compact: true })}
          hint="Across all publishers"
        />
        <StatCard
          icon={Users}
          label="Active publishers"
          loading={!suppliers.data}
          value={num((suppliers.data ?? []).filter((s) => s.active).length)}
          hint="Consignment partners"
        />
        <StatCard
          icon={RotateCcw}
          label="Returns recorded"
          loading={!monthly}
          value={monthly && num(monthly.returns)}
          hint="Current month"
        />
        <StatCard
          icon={ArrowLeftRight}
          label="Balance changes"
          loading={!monthly}
          value={monthly && num(monthly.changes)}
          hint="Transactions this month"
        />
      </div>

      <div className="filter-bar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search publishers…"
          className="filter-search"
        />
        <select
          className="input select"
          value={balance}
          onChange={(e) => setBalance(e.target.value)}
          aria-label="Balance status"
        >
          <option value="">All publishers</option>
          <option value="open">Open balance</option>
          <option value="settled">Settled</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div className="grid-3-2">
        <Card title="Publisher balances">
          {suppliers.error && !suppliers.data ? (
            <ErrorState error={suppliers.error} onRetry={suppliers.reload} />
          ) : !suppliers.data ? (
            <SkeletonRows rows={6} />
          ) : list.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title={suppliers.data.length === 0 ? 'No publishers yet' : 'No matching publishers'}
              message={
                suppliers.data.length === 0
                  ? 'Add the publishers and suppliers you take stock from.'
                  : undefined
              }
              action={
                suppliers.data.length === 0 && (
                  <Button icon={Plus} onClick={() => setDialog({ type: 'add' })}>
                    Add publisher
                  </Button>
                )
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table table-click">
                <thead>
                  <tr>
                    <th>Publisher</th>
                    <th className="hide-sm">Books supplied</th>
                    <th className="num">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr
                      key={s.supplier_id}
                      className={cx(
                        s.supplier_id === selectedId && 'is-selected',
                        !s.active && 'is-hidden',
                      )}
                      onClick={() =>
                        isPhone
                          ? navigate(`/publishers/${s.supplier_id}`)
                          : setSelectedId(s.supplier_id)
                      }
                      tabIndex={0}
                      onKeyDown={(e) =>
                        e.key === 'Enter' &&
                        (isPhone
                          ? navigate(`/publishers/${s.supplier_id}`)
                          : setSelectedId(s.supplier_id))
                      }
                      aria-selected={s.supplier_id === selectedId}
                    >
                      <td>
                        <span className="strong">{s.name}</span>
                        {s.phone && <span className="muted small block">{s.phone}</span>}
                      </td>
                      <td className="hide-sm">{plural(s.titles, 'title')}</td>
                      <td className="num strong">{money(s.balance)}</td>
                      <td>
                        {s.active ? <StatusPill status={s.status} /> : <Badge>Inactive</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {!isPhone && (
          <Card
            className="sticky-card"
            title={selected ? `Selected publisher / ${selected.name}` : 'Selected publisher'}
            actions={
              selected && (
                <IconButton
                  icon={Pencil}
                  label="Edit publisher"
                  onClick={() => setDialog({ type: 'edit', supplier: selected })}
                />
              )
            }
          >
            {!selected ? (
              <EmptyState
                compact
                icon={Landmark}
                title="Choose a publisher"
                message="Select a row to see its balance and records."
              />
            ) : (
              <div className="publisher-panel">
                <div>
                  <div className="muted small">Current balance</div>
                  <div className="big-figure">{money(selected.balance)}</div>
                  <div className="muted small">
                    Updated{' '}
                    {account?.supplier.last_activity_at
                      ? fmtDate(account.supplier.last_activity_at)
                      : '—'}
                  </div>
                </div>
                <div className="mini-stats">
                  <KeyValue
                    label="Delivered (at cost)"
                    value={account ? money(account.supplier.delivered_value) : '…'}
                  />
                  <KeyValue
                    label="Returned"
                    value={account ? money(account.supplier.returned_value) : '…'}
                  />
                  <KeyValue
                    label="Paid"
                    value={account ? money(account.supplier.paid_value) : '…'}
                  />
                  <KeyValue label="Stock on hand (at cost)" value={money(selected.stock_value)} />
                </div>
                <div>
                  <h3 className="panel-subtitle">Recent balance-affecting records</h3>
                  {!account ? (
                    ledger.error ? (
                      <ErrorState error={ledger.error} onRetry={ledger.reload} />
                    ) : (
                      <SkeletonRows rows={3} />
                    )
                  ) : account.entries.length === 0 ? (
                    <p className="muted small">No deliveries, returns or payments yet.</p>
                  ) : (
                    <ul className="record-list">
                      {[...account.entries]
                        .reverse()
                        .slice(0, 5)
                        .map((e) => (
                          <li key={`${e.type}-${e.id}`}>
                            <span>
                              {fmtShortDay(e.date.slice(0, 10))}, {LEDGER_LABELS[e.type]}
                              <span className="muted small block">
                                {e.type === 'payment' ? e.note : e.description}
                              </span>
                            </span>
                            <span className={cx('strong', e.amount < 0 ? 'text-success' : '')}>
                              {money(e.amount, { signed: true })}
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
                <div className="panel-buttons">
                  <Button block onClick={() => navigate(`/publishers/${selected.supplier_id}`)}>
                    View detailed ledger
                  </Button>
                  <div className="button-row">
                    <Button
                      variant="secondary"
                      icon={Wallet}
                      onClick={() => setDialog({ type: 'payment', supplier: selected })}
                      disabled={selected.balance <= 0}
                    >
                      Settle
                    </Button>
                    <Button
                      variant="secondary"
                      icon={RotateCcw}
                      onClick={() =>
                        setDialog({ type: 'return', supplierId: selected.supplier_id })
                      }
                    >
                      Return
                    </Button>
                    <Button
                      variant="secondary"
                      icon={Truck}
                      onClick={() =>
                        setDialog({ type: 'delivery', supplierId: selected.supplier_id })
                      }
                    >
                      Delivery
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>

      <SupplierFormDialog
        open={dialog?.type === 'add' || dialog?.type === 'edit'}
        supplier={dialog?.type === 'edit' ? dialog.supplier : null}
        onClose={() => setDialog(null)}
        onSaved={(s) => {
          refresh();
          setSelectedId(s.supplier_id);
        }}
      />
      <SupplierReturnDialog
        open={dialog?.type === 'return'}
        supplierId={dialog?.supplierId}
        onClose={() => setDialog(null)}
        onSaved={refresh}
      />
      <SupplierPaymentDialog
        open={dialog?.type === 'payment'}
        supplier={dialog?.supplier}
        onClose={() => setDialog(null)}
        onSaved={refresh}
      />
      <DeliveryDialog
        open={dialog?.type === 'delivery'}
        supplierId={dialog?.supplierId}
        onClose={() => setDialog(null)}
        onSaved={refresh}
      />
      {isPhone && (
        <p className="muted small center">
          Tap a publisher to open its ledger. <Link to="/inventory">Go to inventory</Link>
        </p>
      )}
    </>
  );
}
