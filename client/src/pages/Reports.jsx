// Purpose: Reports & Analytics (wireframe 06): revenue and profit over a chosen period, top-selling
// items, category and publisher breakdowns, stock snapshot and returns, with CSV export.

import { BarChart3, CalendarRange, Download, Package, TrendingUp, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadReport } from '../api/shop.js';
import { BarChart } from '../components/BarChart.jsx';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  KeyValue,
  PageHeader,
  SkeletonRows,
  StatCard,
  cx,
} from '../components/ui.jsx';
import { PeriodDialog } from '../dialogs/SalesDialogs.jsx';
import {
  downloadCsv,
  fmtDay,
  fmtShortDay,
  fmtWeekday,
  money,
  monthStart,
  num,
  plural,
  shiftDay,
  todayKey,
  axisMoney,
} from '../lib/format.js';
import { useApi } from '../lib/hooks.js';
import { useSlidingPill } from '../lib/useSlidingPill.jsx';

const PRESETS = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'month', label: 'This month' },
  { value: '90d', label: '90 days' },
  { value: 'custom', label: 'Custom' },
];

function rangeFor(preset, custom) {
  const today = todayKey();
  switch (preset) {
    case '7d':
      return { from: shiftDay(today, -6), to: today };
    case 'month':
      return { from: monthStart(today), to: today };
    case '90d':
      return { from: shiftDay(today, -89), to: today };
    case 'custom':
      return custom;
    default:
      return { from: shiftDay(today, -29), to: today };
  }
}

/**
 * Group daily rows into weeks or months when the period is long, so the chart stays readable.
 *
 * @param {Array<{ day: string, revenue: number, profit: number, transactions: number }>} daily - Rows.
 * @returns {{ unit: string, buckets: Array<{ label: string, sublabel: string, revenue: number, profit: number, transactions: number }> }} Grouped.
 */
function groupDaily(daily) {
  if (daily.length <= 31) {
    return {
      unit: 'day',
      buckets: daily.map((d) => ({
        label: daily.length <= 7 ? fmtWeekday(d.day) : fmtShortDay(d.day),
        sublabel: `${fmtWeekday(d.day)} ${fmtShortDay(d.day)} · ${plural(d.transactions, 'sale')}`,
        revenue: d.revenue,
        profit: d.profit,
        transactions: d.transactions,
      })),
    };
  }
  const byMonth = daily.length > 120;
  const groups = new Map();
  daily.forEach((d, index) => {
    const key = byMonth ? d.day.slice(0, 7) : `w${Math.floor(index / 7)}`;
    if (!groups.has(key))
      groups.set(key, { first: d.day, last: d.day, revenue: 0, profit: 0, transactions: 0 });
    const g = groups.get(key);
    g.last = d.day;
    g.revenue += d.revenue;
    g.profit += d.profit;
    g.transactions += d.transactions;
  });
  return {
    unit: byMonth ? 'month' : 'week',
    buckets: [...groups.values()].map((g) => ({
      label: byMonth
        ? new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(
            new Date(`${g.first}T00:00:00Z`),
          )
        : fmtShortDay(g.first),
      sublabel: `${fmtDay(g.first)} – ${fmtDay(g.last)} · ${plural(g.transactions, 'sale')}`,
      revenue: g.revenue,
      profit: g.profit,
      transactions: g.transactions,
    })),
  };
}

export default function Reports() {
  const navigate = useNavigate();
  const [preset, setPreset] = useState('30d');
  const periodPill = useSlidingPill();
  const [custom, setCustom] = useState({ from: shiftDay(todayKey(), -6), to: todayKey() });
  const [periodOpen, setPeriodOpen] = useState(false);

  const range = rangeFor(preset, custom);
  const report = useApi(() => loadReport(range), [range.from, range.to]);
  const data = report.data;
  const chart = useMemo(() => (data ? groupDaily(data.daily) : null), [data]);
  const top = data?.top_products[0];

  function exportCsv() {
    if (!data) return;
    const rows = [
      ['Summary', '', '', ''],
      ['Period', `${data.from} to ${data.to}`, '', ''],
      ['Revenue (GHS)', (data.totals.revenue / 100).toFixed(2), '', ''],
      ['Gross profit (GHS)', (data.totals.gross_profit / 100).toFixed(2), '', ''],
      ['Margin %', data.totals.margin, '', ''],
      ['Transactions', data.totals.transactions, '', ''],
      ['Units sold', data.totals.units_sold, '', ''],
      ['', '', '', ''],
      ['Day', 'Revenue (GHS)', 'Profit (GHS)', 'Transactions'],
      ...data.daily.map((d) => [
        d.day,
        (d.revenue / 100).toFixed(2),
        (d.profit / 100).toFixed(2),
        d.transactions,
      ]),
      ['', '', '', ''],
      ['Top product', 'Units', 'Revenue (GHS)', 'Profit (GHS)'],
      ...data.top_products.map((p) => [
        [p.name, p.detail, p.variant].filter(Boolean).join(' '),
        p.units,
        (p.revenue / 100).toFixed(2),
        (p.profit / 100).toFixed(2),
      ]),
    ];
    downloadCsv(`report-${data.from}-to-${data.to}.csv`, null, rows);
  }

  const periodLabel = data ? `${fmtDay(data.from)} – ${fmtDay(data.to)}` : '';

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        subtitle="Sales, profit and stock performance"
        actions={
          <Button variant="secondary" icon={Download} onClick={exportCsv} disabled={!data}>
            Export CSV
          </Button>
        }
      />

      <div className="filter-bar">
        <div
          ref={periodPill.ref}
          className={cx('segmented', periodPill.hasPill && 'has-pill')}
          role="radiogroup"
          aria-label="Period"
        >
          {periodPill.indicator}
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={preset === p.value}
              className={cx('segment', preset === p.value && 'is-active')}
              onClick={() => (p.value === 'custom' ? setPeriodOpen(true) : setPreset(p.value))}
            >
              {p.value === 'custom' && <CalendarRange size={15} aria-hidden />}
              {p.value === 'custom' && preset === 'custom'
                ? `${fmtDay(custom.from)} – ${fmtDay(custom.to)}`
                : p.label}
            </button>
          ))}
        </div>
      </div>

      {report.error && !data ? (
        <Card>
          <ErrorState error={report.error} onRetry={report.reload} />
        </Card>
      ) : (
        <>
          <div className="stat-grid">
            <StatCard
              icon={Wallet}
              label="Revenue"
              loading={!data}
              value={data && money(data.totals.revenue)}
              hint={
                data &&
                `${plural(data.totals.transactions, 'sale')} · avg ${money(data.totals.average_sale)}`
              }
            />
            <StatCard
              icon={TrendingUp}
              label="Gross profit"
              loading={!data}
              value={data && money(data.totals.gross_profit)}
              hint={data && `${data.totals.margin}% margin`}
            />
            <StatCard
              icon={Package}
              label="Units sold"
              loading={!data}
              value={data && num(data.totals.units_sold)}
              hint={
                data &&
                (data.by_category[0]
                  ? `Top category: ${data.by_category[0].label}`
                  : 'No sales yet')
              }
            />
            <StatCard
              icon={BarChart3}
              label="Top product"
              loading={!data}
              value={data && (top ? top.name : '—')}
              hint={
                top
                  ? `${plural(top.units, 'unit')} · ${money(top.revenue)}`
                  : 'No sales in this period'
              }
            />
          </div>

          <div className="grid-2-1">
            <Card
              title="Revenue & profit"
              subtitle={
                data
                  ? `${periodLabel}${chart.unit !== 'day' ? ` · by ${chart.unit}` : ''}`
                  : undefined
              }
            >
              {!data ? (
                <SkeletonRows rows={6} />
              ) : data.totals.transactions === 0 ? (
                <EmptyState
                  icon={BarChart3}
                  title="No sales in this period"
                  message="Pick another period."
                />
              ) : (
                <BarChart
                  ariaLabel="Revenue and profit"
                  height={240}
                  series={[{ name: 'Revenue' }, { name: 'Profit' }]}
                  formatValue={(v) => money(v)}
                  formatAxis={axisMoney}
                  data={chart.buckets.map((b) => ({
                    label: b.label,
                    sublabel: b.sublabel,
                    values: [b.revenue, b.profit],
                  }))}
                />
              )}
            </Card>

            <Card title="By category">
              {!data ? (
                <SkeletonRows rows={3} />
              ) : data.by_category.length === 0 ? (
                <EmptyState compact title="No sales yet" />
              ) : (
                <ShareList rows={data.by_category} total={data.totals.revenue} />
              )}
            </Card>
          </div>

          <div className="grid-2-1">
            <Card title="Top-selling items" subtitle="By units sold, net of returns">
              {!data ? (
                <SkeletonRows rows={6} />
              ) : data.top_products.length === 0 ? (
                <EmptyState compact title="No items sold in this period" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Item</th>
                        <th className="num">Units</th>
                        <th className="num">Revenue</th>
                        <th className="num hide-sm">Profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top_products.map((p, i) => (
                        <tr key={p.product_id}>
                          <td className="muted">{i + 1}</td>
                          <td>
                            <span className="strong">{p.name}</span>
                            <span className="muted small block">
                              {[p.detail, p.variant].filter(Boolean).join(' · ')}
                            </span>
                          </td>
                          <td className="num">{num(p.units)}</td>
                          <td className="num">{money(p.revenue)}</td>
                          <td className={cx('num hide-sm', p.profit < 0 && 'text-danger')}>
                            {money(p.profit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <div className="stack">
              <Card
                title="Stock snapshot"
                subtitle="On the shelf now"
                actions={
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => navigate('/inventory?stock=attention')}
                  >
                    View stock
                  </button>
                }
              >
                {!data ? (
                  <SkeletonRows rows={4} />
                ) : (
                  <div className="review-list">
                    <KeyValue
                      label="Value at cost"
                      value={money(data.stock.value_at_cost)}
                      strong
                    />
                    <KeyValue
                      label="Value at selling price"
                      value={money(data.stock.value_at_price)}
                    />
                    <KeyValue label="Units on shelf" value={num(data.stock.units)} />
                    <KeyValue
                      label="Low stock"
                      value={num(data.stock.low_stock)}
                      tone={data.stock.low_stock > 0 ? 'warning' : undefined}
                    />
                    <KeyValue
                      label="Out of stock"
                      value={num(data.stock.out_of_stock)}
                      tone={data.stock.out_of_stock > 0 ? 'warning' : undefined}
                    />
                  </div>
                )}
              </Card>
              <Card title="Returns & cash" subtitle="For the selected period">
                {!data ? (
                  <SkeletonRows rows={4} />
                ) : (
                  <div className="review-list">
                    <KeyValue label="Gross sales" value={money(data.totals.gross_sales)} />
                    <KeyValue label="Customer returns" value={money(-data.totals.returns_total)} />
                    <KeyValue label="Voided sales" value={money(-data.totals.voids_total)} />
                    <KeyValue
                      label="Debts collected"
                      value={money(data.totals.customer_payments_received)}
                    />
                    <KeyValue label="Net cash in" value={money(data.totals.net_cash_in)} strong />
                    <KeyValue
                      label="Paid to publishers"
                      value={money(data.totals.supplier_payments_made)}
                    />
                    <KeyValue
                      label="Stock written off"
                      value={money(data.totals.written_off)}
                      tone={data.totals.written_off > 0 ? 'warning' : undefined}
                    />
                  </div>
                )}
              </Card>
            </div>
          </div>

          <Card title="By publisher / supplier">
            {!data ? (
              <SkeletonRows rows={4} />
            ) : data.by_supplier.length === 0 ? (
              <EmptyState compact title="No sales yet" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Publisher</th>
                      <th className="num">Units</th>
                      <th className="num">Revenue</th>
                      <th className="num hide-sm">Profit</th>
                      <th className="num hide-sm">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.by_supplier.map((s) => (
                      <tr key={s.key}>
                        <td className="strong">{s.label}</td>
                        <td className="num">{num(s.units)}</td>
                        <td className="num">{money(s.revenue)}</td>
                        <td className="num hide-sm">{money(s.profit)}</td>
                        <td className="num hide-sm">
                          {data.totals.revenue > 0
                            ? `${Math.round((s.revenue / data.totals.revenue) * 100)}%`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <PeriodDialog
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        from={custom.from}
        to={custom.to}
        onApply={(r) => {
          setCustom(r);
          setPreset('custom');
        }}
        maxDays={366}
      />
    </>
  );
}

function ShareList({ rows, total }) {
  return (
    <ul className="share-list">
      {rows.map((row) => {
        const share = total > 0 ? Math.max(0, Math.round((row.revenue / total) * 100)) : 0;
        return (
          <li key={row.key}>
            <div className="share-head">
              <span className="strong">{row.label}</span>
              <span>{money(row.revenue)}</span>
            </div>
            <div className="share-bar" aria-hidden>
              <span style={{ width: `${Math.min(100, share)}%` }} />
            </div>
            <div className="muted small">
              {share}% of revenue · {plural(row.units, 'unit')} · {money(row.profit)} profit
            </div>
          </li>
        );
      })}
    </ul>
  );
}
