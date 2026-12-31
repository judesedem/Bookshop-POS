// Purpose: Dashboard (wireframe 01): today's sales, stock and publisher balances, a 7-day sales
// trend, low-stock highlights and the most recent transactions.

import { AlertTriangle, Boxes, Landmark, Plus, ReceiptText, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { loadDashboard } from '../api/shop.js';
import { BarChart } from '../components/BarChart.jsx';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  SkeletonRows,
  StatCard,
  StatusPill,
} from '../components/ui.jsx';
import {
  fmtShortDay,
  fmtTime,
  fmtWeekday,
  money,
  num,
  plural,
  productDetail,
  todayKey,
  axisMoney,
} from '../lib/format.js';
import { useApi } from '../lib/hooks.js';

export default function Dashboard() {
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(loadDashboard, []);

  if (error && !data) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle="Sales, stock alerts and publisher balances" />
        <Card>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      </>
    );
  }

  const today = todayKey();
  const attention = data ? data.stock.attention : 0;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Sales, stock alerts and publisher balances"
        actions={
          <Button icon={Plus} onClick={() => navigate('/pos')}>
            New sale
          </Button>
        }
      />

      <div className="stat-grid">
        <StatCard
          icon={Wallet}
          label="Today's sales"
          loading={loading && !data}
          value={data && money(data.today.revenue, { compact: true })}
          hint={data && `${plural(data.today.transactions, 'completed transaction')}`}
        />
        <StatCard
          icon={Boxes}
          label="Products in stock"
          loading={loading && !data}
          value={data && num(data.stock.units)}
          hint={data && `Across ${plural(data.stock.titles, 'title')}`}
        />
        <StatCard
          icon={AlertTriangle}
          tone={attention > 0 ? 'warning' : undefined}
          label="Low stock alerts"
          loading={loading && !data}
          value={data && num(attention)}
          hint={
            data && (attention > 0 ? 'At or below their alert level' : 'All levels are healthy')
          }
        />
        <StatCard
          icon={Landmark}
          label="Publisher balances"
          loading={loading && !data}
          value={data && money(data.publisher_balances, { compact: true })}
          hint={data && `Owed to ${plural(data.publishers_owed, 'publisher')}`}
        />
      </div>

      <div className="grid-2-1">
        <Card
          title="Sales trend / last 7 days"
          subtitle={data ? `${money(data.week_revenue)} this week` : undefined}
          actions={
            <Link className="link" to="/reports">
              Full report
            </Link>
          }
        >
          {data ? (
            <BarChart
              ariaLabel="Sales over the last 7 days"
              series={[{ name: 'Sales' }]}
              formatValue={(v) => money(v)}
              formatAxis={axisMoney}
              data={data.sales_trend.map((d) => ({
                label: fmtWeekday(d.day),
                sublabel: `${fmtWeekday(d.day)} ${fmtShortDay(d.day)} · ${plural(d.transactions, 'sale')}`,
                values: [d.revenue],
                highlight: d.day === today,
              }))}
            />
          ) : (
            <SkeletonRows rows={5} />
          )}
        </Card>

        <Card
          title="Low-stock highlights"
          actions={
            <Link className="link" to="/inventory?stock=attention">
              View all
            </Link>
          }
        >
          {!data ? (
            <SkeletonRows rows={4} />
          ) : data.low_stock_items.length === 0 ? (
            <EmptyState compact icon={Boxes} title="All stock levels are healthy" />
          ) : (
            <ul className="highlight-list">
              {data.low_stock_items.map((p) => (
                <li key={p.product_id}>
                  <Link to={`/inventory?focus=${p.product_id}`} className="highlight-item">
                    <span>
                      <span className="highlight-name">{p.name}</span>
                      <span className="highlight-detail">{productDetail(p)}</span>
                    </span>
                    <StatusPill
                      status={p.stock_status}
                      label={p.quantity === 0 ? 'Out of stock' : `${p.quantity} in stock`}
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card
        title="Recent transactions"
        actions={
          <Link className="link" to="/sales">
            All sales
          </Link>
        }
      >
        {!data ? (
          <SkeletonRows rows={3} />
        ) : data.recent_sales.length === 0 ? (
          <EmptyState
            compact
            icon={ReceiptText}
            title="No sales yet"
            message="Completed sales will appear here."
            action={<Button onClick={() => navigate('/pos')}>Start a sale</Button>}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-click">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Time</th>
                  <th className="hide-sm">Items</th>
                  <th className="num">Amount</th>
                  <th className="hide-sm">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_sales.map((s) => (
                  <tr
                    key={s.sale_id}
                    onClick={() => navigate(`/sales/${s.sale_id}`)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/sales/${s.sale_id}`)}
                  >
                    <td className="strong">#{s.bill_no}</td>
                    <td>
                      {fmtTime(s.sold_at)}
                      {s.sold_at.slice(0, 10) !== today && (
                        <span className="muted"> · {fmtShortDay(s.sold_at.slice(0, 10))}</span>
                      )}
                    </td>
                    <td className="hide-sm">{plural(s.units, 'item')}</td>
                    <td className="num strong">{money(s.net_total)}</td>
                    <td className="hide-sm">
                      <StatusPill status={s.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
