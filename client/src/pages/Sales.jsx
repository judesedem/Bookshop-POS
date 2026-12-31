// Purpose: Sales & Receipts (wireframes 01, 05): transaction history with receipt search, date range
// and customer filters, a receipt preview panel, and a Customers tab for credit sales and payments.

import {
  CalendarRange,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Users,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { listAll, loadCustomers, loadSale, loadSales, loadSalesStats } from '../api/shop.js';
import { ReceiptView } from '../components/ReceiptView.jsx';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  SkeletonRows,
  StatCard,
  StatusPill,
  cx,
} from '../components/ui.jsx';
import { CustomerDialog, CustomerPaymentDialog, PeriodDialog } from '../dialogs/SalesDialogs.jsx';
import {
  billNumber,
  fmtDate,
  fmtDay,
  fmtTime,
  money,
  monthStart,
  num,
  plural,
  shiftDay,
  todayKey,
} from '../lib/format.js';
import { useApi, useDebounced, useMediaQuery } from '../lib/hooks.js';

const PAGE_SIZE = 25;

/**
 * Turn a preset into a from/to range.
 *
 * @param {string} preset - Preset key.
 * @returns {{ from?: string, to?: string }} Range.
 */
function presetRange(preset) {
  const today = todayKey();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: shiftDay(today, -6), to: today };
    case '30d':
      return { from: shiftDay(today, -29), to: today };
    case 'month':
      return { from: monthStart(today), to: today };
    default:
      return {};
  }
}

export default function Sales() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'customers' ? 'customers' : 'transactions';
  const navigate = useNavigate();

  const { data: stats } = useApi(loadSalesStats, []);

  return (
    <>
      <PageHeader
        title="Sales & Receipts"
        subtitle="Transactions, receipt details and sharing"
        actions={
          <Button icon={Plus} onClick={() => navigate('/pos')}>
            New sale
          </Button>
        }
      />
      <div className="stat-grid">
        <StatCard
          icon={ReceiptText}
          label="Today's receipts"
          loading={!stats}
          value={stats && num(stats.receipts)}
          hint="Completed transactions"
        />
        <StatCard
          icon={Wallet}
          label="Today's revenue"
          loading={!stats}
          value={stats && money(stats.revenue, { compact: true })}
          hint="Net of refunds"
        />
        <StatCard
          label="Average sale"
          loading={!stats}
          value={stats && money(stats.average)}
          hint="Per transaction today"
        />
        <StatCard
          icon={RotateCcw}
          label="Returns / adjustments"
          loading={!stats}
          value={stats && num(stats.corrections)}
          hint="This month"
        />
      </div>

      <Segmented
        className="page-tabs"
        ariaLabel="View"
        value={tab}
        onChange={(value) => setParams(value === 'customers' ? { tab: 'customers' } : {})}
        options={[
          { value: 'transactions', label: 'Transactions', icon: ReceiptText },
          { value: 'customers', label: 'Customers', icon: Users },
        ]}
      />

      {tab === 'transactions' ? (
        <Transactions initialCustomer={params.get('customer')} />
      ) : (
        <Customers />
      )}
    </>
  );
}

function Transactions({ initialCustomer }) {
  const navigate = useNavigate();
  const isPhone = useMediaQuery('(max-width: 1023px)');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 300);
  const [preset, setPreset] = useState('30d');
  const [custom, setCustom] = useState({ from: shiftDay(todayKey(), -6), to: todayKey() });
  const [periodOpen, setPeriodOpen] = useState(false);
  const [customerId, setCustomerId] = useState(initialCustomer ?? '');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);

  const billNo = billNumber(debouncedQuery);
  // Why: A receipt number names one sale, so look for it in every period.
  const range = billNo ? {} : preset === 'custom' ? custom : presetRange(preset);
  const filters = { from: range.from, to: range.to, bill_no: billNo, customer_id: customerId };
  const filterKey = JSON.stringify(filters);
  const customers = useApi(() => listAll('/customers'), []);
  const sales = useApi(() => loadSales({ ...filters, page, limit: PAGE_SIZE }), [filterKey, page]);
  const preview = useApi(
    () => (selectedId && !isPhone ? loadSale(selectedId) : Promise.resolve(null)),
    [selectedId, isPhone],
  );

  const items = useMemo(() => sales.data?.items ?? [], [sales.data]);
  const total = sales.data?.meta.total ?? 0;
  useEffect(() => setPage(1), [filterKey]);
  useEffect(() => {
    if (!isPhone && items.length > 0 && !items.some((s) => s.sale_id === selectedId))
      setSelectedId(items[0].sale_id);
  }, [items, selectedId, isPhone]);

  return (
    <>
      <div className="filter-bar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Find a receipt number, e.g. 12 or B-000012"
          className="filter-search"
        />
        <select
          className="input select"
          value={preset}
          aria-label="Date range"
          onChange={(e) => {
            if (e.target.value === 'custom') setPeriodOpen(true);
            else setPreset(e.target.value);
          }}
        >
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="month">This month</option>
          <option value="all">All time</option>
          <option value="custom">
            {preset === 'custom'
              ? `${fmtDay(custom.from)} – ${fmtDay(custom.to)}`
              : 'Custom range…'}
          </option>
        </select>
        <select
          className="input select"
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
          aria-label="Customer"
        >
          <option value="">All customers</option>
          {(customers.data ?? []).map((c) => (
            <option key={c.customer_id} value={c.customer_id}>
              {c.name}
            </option>
          ))}
        </select>
        <Button variant="ghost" icon={CalendarRange} onClick={() => setPeriodOpen(true)}>
          Pick dates
        </Button>
      </div>

      <div className="grid-3-2">
        <Card title="Transactions" subtitle={sales.data ? plural(total, 'receipt') : undefined}>
          {sales.error && !sales.data ? (
            <ErrorState error={sales.error} onRetry={sales.reload} />
          ) : !sales.data ? (
            <SkeletonRows rows={8} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No transactions found"
              message="Try another date range, customer or receipt number."
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table table-click">
                  <thead>
                    <tr>
                      <th>Receipt</th>
                      <th>Date</th>
                      <th className="num hide-sm">Items</th>
                      <th className="num">Total</th>
                      <th className="hide-sm">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => {
                      const open = () =>
                        isPhone ? navigate(`/sales/${s.sale_id}`) : setSelectedId(s.sale_id);
                      return (
                        <tr
                          key={s.sale_id}
                          className={cx(s.sale_id === selectedId && !isPhone && 'is-selected')}
                          onClick={open}
                          tabIndex={0}
                          onKeyDown={(e) => e.key === 'Enter' && open()}
                        >
                          <td className="strong">
                            #{s.bill_no}
                            {s.customer_name && (
                              <span className="muted small block">{s.customer_name}</span>
                            )}
                          </td>
                          <td className="nowrap">
                            {fmtDate(s.sold_at)}
                            <span className="muted small block">{fmtTime(s.sold_at)}</span>
                          </td>
                          <td className="num hide-sm">{s.units}</td>
                          <td className="num strong">
                            {money(s.net_total)}
                            {s.balance_due > 0 && !s.voided && (
                              <span className="text-warning small block">
                                {money(s.balance_due)} on credit
                              </span>
                            )}
                          </td>
                          <td className="hide-sm">
                            <StatusPill status={s.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                pageCount={Math.max(1, sales.data.meta.total_pages)}
                onPage={setPage}
                total={total}
                pageSize={PAGE_SIZE}
              />
            </>
          )}
        </Card>

        {!isPhone && (
          <Card
            className="sticky-card"
            title={preview.data ? `Receipt preview / #${preview.data.bill_no}` : 'Receipt preview'}
          >
            {!selectedId ? (
              <EmptyState compact icon={ReceiptText} title="Select a transaction" />
            ) : preview.error ? (
              <ErrorState error={preview.error} onRetry={preview.reload} />
            ) : !preview.data ? (
              <SkeletonRows rows={6} />
            ) : (
              <div className="preview-panel">
                <ReceiptView sale={preview.data} compact />
                <div className="panel-buttons">
                  <Button
                    block
                    icon={Printer}
                    onClick={() => navigate(`/sales/${preview.data.sale_id}?print=1`)}
                  >
                    Print / share receipt
                  </Button>
                  <Button
                    block
                    variant="secondary"
                    onClick={() => navigate(`/sales/${preview.data.sale_id}`)}
                  >
                    Open receipt
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>

      <PeriodDialog
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        from={custom.from}
        to={custom.to}
        onApply={(r) => {
          setCustom(r);
          setPreset('custom');
        }}
      />
    </>
  );
}

function Customers() {
  const navigate = useNavigate();
  const customers = useApi(() => loadCustomers(), []);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(null);

  const list = (customers.data ?? []).filter((c) => {
    const q = query.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q);
  });
  const owed = (customers.data ?? []).reduce((sum, c) => sum + Math.max(0, c.balance), 0);

  return (
    <>
      <div className="filter-bar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search customers…"
          className="filter-search"
        />
        <Button icon={Plus} onClick={() => setDialog({ type: 'add' })}>
          Add customer
        </Button>
      </div>
      <Card
        title="Customers"
        subtitle={
          customers.data
            ? `${plural(list.length, 'customer')} · ${money(owed)} owed to the shop`
            : undefined
        }
      >
        {customers.error && !customers.data ? (
          <ErrorState error={customers.error} onRetry={customers.reload} />
        ) : !customers.data ? (
          <SkeletonRows rows={5} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Users}
            title={customers.data.length === 0 ? 'No customers yet' : 'No matching customers'}
            message="Walk-in sales do not need a customer. Add named customers to sell on credit."
            action={
              <Button icon={Plus} onClick={() => setDialog({ type: 'add' })}>
                Add customer
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="hide-sm">Type</th>
                  <th className="num">Balance</th>
                  <th className="num hide-md">Credit limit</th>
                  <th className="actions-col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.customer_id} className={cx(!c.active && 'is-hidden')}>
                    <td>
                      <span className="strong">{c.name}</span>
                      <span className="muted small block">
                        {c.phone || 'No phone'}
                        {!c.active && ' · Inactive'}
                      </span>
                    </td>
                    <td className="hide-sm">
                      {c.type === 'bookseller' ? (
                        <Badge tone="info">Book seller</Badge>
                      ) : (
                        'Customer'
                      )}
                    </td>
                    <td className={cx('num strong', c.balance > 0 && 'text-warning')}>
                      {money(c.balance)}
                    </td>
                    <td className="num hide-md">
                      {c.credit_limit === null ? 'No limit' : money(c.credit_limit)}
                    </td>
                    <td className="actions-col">
                      <div className="row-actions">
                        <IconButton
                          icon={ReceiptText}
                          label={`Sales for ${c.name}`}
                          onClick={() => navigate(`/sales?customer=${c.customer_id}`)}
                        />
                        <IconButton
                          icon={Wallet}
                          label={`Record payment from ${c.name}`}
                          onClick={() => setDialog({ type: 'pay', customer: c })}
                          disabled={c.balance <= 0}
                        />
                        <IconButton
                          icon={Pencil}
                          label={`Edit ${c.name}`}
                          onClick={() => setDialog({ type: 'edit', customer: c })}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <CustomerDialog
        open={dialog?.type === 'add' || dialog?.type === 'edit'}
        customer={dialog?.type === 'edit' ? dialog.customer : null}
        onClose={() => setDialog(null)}
        onSaved={customers.reload}
      />
      <CustomerPaymentDialog
        open={dialog?.type === 'pay'}
        customer={dialog?.customer}
        onClose={() => setDialog(null)}
        onSaved={customers.reload}
      />
    </>
  );
}
