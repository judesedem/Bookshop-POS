// Purpose: Publishers & Debts / Ledger (wireframe 03): every delivery, return and settlement for one
// publisher with a running balance, plus the publisher overview and account actions.

import { ArrowLeft, Download, RotateCcw, Truck, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { loadLedger } from '../api/shop.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  KeyValue,
  PageHeader,
  SkeletonRows,
  StatusPill,
  cx,
} from '../components/ui.jsx';
import { DeliveryDialog } from '../dialogs/StockDialogs.jsx';
import { SupplierPaymentDialog, SupplierReturnDialog } from '../dialogs/SupplierDialogs.jsx';
import { downloadCsv, fmtDate, money, plural } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';

const TYPE_LABELS = {
  delivery: 'Delivery received',
  return: 'Supplier return',
  payment: 'Settlement',
};

export default function PublisherLedger() {
  const { id } = useParams();
  const ledger = useApi(() => loadLedger(id), [id]);
  const [dialog, setDialog] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const supplier = ledger.data?.supplier;
  const products = ledger.data?.products;
  const entries = ledger.data ? [...ledger.data.entries].reverse() : [];
  const visible = showAll ? entries : entries.slice(0, 15);

  function exportCsv() {
    downloadCsv(
      `${supplier.name.replace(/\W+/g, '-')}-ledger.csv`,
      ['Date', 'Transaction', 'Description', 'Note', 'Amount (GHS)', 'Balance (GHS)'],
      ledger.data.entries.map((e) => [
        fmtDate(e.date),
        TYPE_LABELS[e.type],
        e.description,
        e.note,
        (e.amount / 100).toFixed(2),
        (e.balance / 100).toFixed(2),
      ]),
    );
  }

  return (
    <>
      <PageHeader
        crumbs={
          <Link to="/publishers" className="crumb">
            Publishers & Debts /{' '}
          </Link>
        }
        title="Ledger"
        subtitle="A transaction-level view with clear balances and recorded reasons."
        actions={
          <Link to="/publishers" className="btn btn-secondary">
            <ArrowLeft size={16} aria-hidden />
            <span>Back</span>
          </Link>
        }
      />

      {ledger.error && !ledger.data ? (
        <Card>
          <ErrorState error={ledger.error} onRetry={ledger.reload} />
        </Card>
      ) : (
        <div className="grid-3-2">
          <Card
            title={supplier ? `${supplier.name} account` : 'Account'}
            actions={
              supplier &&
              entries.length > 0 && (
                <Button variant="ghost" size="sm" icon={Download} onClick={exportCsv}>
                  Export CSV
                </Button>
              )
            }
          >
            {!ledger.data ? (
              <SkeletonRows rows={6} />
            ) : entries.length === 0 ? (
              <EmptyState
                compact
                title="No transactions yet"
                message="Deliveries, returns and settlements will appear here."
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Transaction</th>
                        <th className="num">Amount</th>
                        <th className="num">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((e) => (
                        <tr key={`${e.type}-${e.id}`}>
                          <td className="nowrap">{fmtDate(e.date)}</td>
                          <td>
                            <span className="strong">{TYPE_LABELS[e.type]}</span>
                            <span className="muted small block">
                              {e.description}
                              {e.note ? ` · ${e.note}` : ''}
                            </span>
                          </td>
                          <td className={cx('num', e.amount < 0 && 'text-success')}>
                            {money(e.amount, { signed: true })}
                          </td>
                          <td className="num strong">{money(e.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {entries.length > 15 && (
                  <button
                    type="button"
                    className="table-more"
                    onClick={() => setShowAll((v) => !v)}
                  >
                    {showAll ? 'Show recent only' : `View full ledger (${entries.length} records)`}
                  </button>
                )}
              </>
            )}
          </Card>

          <div className="stack">
            <Card title="Publisher overview">
              {!supplier ? (
                <SkeletonRows rows={4} />
              ) : (
                <div className="publisher-panel">
                  <div>
                    <div className="muted small">Outstanding balance</div>
                    <div className="big-figure">{money(supplier.balance)}</div>
                    <div className="muted small">
                      Account balance updated{' '}
                      {supplier.last_activity_at ? fmtDate(supplier.last_activity_at) : '—'}.{' '}
                      {!supplier.active && <Badge>Inactive</Badge>}
                    </div>
                  </div>
                  <div className="mini-stats">
                    <KeyValue label="Status" value={<StatusPill status={supplier.status} />} />
                    <KeyValue label="Phone" value={supplier.phone || '—'} />
                    <KeyValue
                      label="Stock on hand"
                      value={`${supplier.units_in_stock} units · ${money(supplier.stock_value)}`}
                    />
                  </div>
                  <div className="panel-buttons">
                    <Button block icon={RotateCcw} onClick={() => setDialog('return')}>
                      Record return
                    </Button>
                    <Button
                      block
                      variant="secondary"
                      icon={Wallet}
                      onClick={() => setDialog('payment')}
                      disabled={supplier.balance <= 0}
                    >
                      Record settlement
                    </Button>
                    <Button
                      block
                      variant="secondary"
                      icon={Truck}
                      onClick={() => setDialog('delivery')}
                    >
                      Receive delivery
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            <Card
              title="Titles from this publisher"
              subtitle={products ? plural(products.length, 'product') : undefined}
            >
              {!products ? (
                <SkeletonRows rows={3} />
              ) : products.length === 0 ? (
                <p className="muted small">No products yet.</p>
              ) : (
                <ul className="record-list">
                  {products.map((p) => (
                    <li key={p.product_id}>
                      <span>
                        {p.name}
                        <span className="muted small block">{p.level_name ?? p.brand_name}</span>
                      </span>
                      <StatusPill status={p.stock_status} label={`${p.quantity} in stock`} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      <SupplierReturnDialog
        open={dialog === 'return'}
        supplierId={id}
        onClose={() => setDialog(null)}
        onSaved={ledger.reload}
      />
      <SupplierPaymentDialog
        open={dialog === 'payment'}
        supplier={supplier}
        onClose={() => setDialog(null)}
        onSaved={ledger.reload}
      />
      <DeliveryDialog
        open={dialog === 'delivery'}
        supplierId={id}
        onClose={() => setDialog(null)}
        onSaved={ledger.reload}
      />
    </>
  );
}
