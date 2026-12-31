// Purpose: Receipt / Sale page (wireframes 03, 04): printable receipt preview with print, digital
// sharing, customer returns and voiding a sale rung up by mistake.

import { ArrowLeft, Ban, Printer, RotateCcw, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { loadSale } from '../api/shop.js';
import { ReceiptView } from '../components/ReceiptView.jsx';
import {
  Alert,
  Button,
  Card,
  ErrorState,
  KeyValue,
  PageHeader,
  SkeletonRows,
  StatusPill,
} from '../components/ui.jsx';
import { SaleReturnDialog, ShareReceiptDialog, VoidSaleDialog } from '../dialogs/SalesDialogs.jsx';
import { fmtDate, fmtDateTime, money } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';

export default function Receipt() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const sale = useApi(() => loadSale(id), [id]);
  const [dialog, setDialog] = useState(null);
  const data = sale.data;

  // "?print=1" (from the Sales preview) opens the print dialog once the receipt has loaded.
  useEffect(() => {
    if (data && params.get('print') === '1') {
      setParams({}, { replace: true });
      setTimeout(() => window.print(), 300);
    }
  }, [data, params, setParams]);

  return (
    <>
      <PageHeader
        crumbs={
          <Link to="/sales" className="crumb">
            Receipt /{' '}
          </Link>
        }
        title={data ? `Sale ${data.bill_no}` : 'Sale'}
        subtitle="Confirmed sale details with print and digital-sharing actions."
        actions={
          <Link to="/sales" className="btn btn-secondary">
            <ArrowLeft size={16} aria-hidden />
            <span>All sales</span>
          </Link>
        }
      />

      {sale.error && !data ? (
        <Card>
          <ErrorState error={sale.error} onRetry={sale.reload} />
        </Card>
      ) : (
        <div className="grid-3-2 receipt-layout">
          <Card title="Receipt preview" className="receipt-card">
            {!data ? <SkeletonRows rows={8} /> : <ReceiptView sale={data} />}
          </Card>

          <Card title="Receipt actions" className="no-print">
            {!data ? (
              <SkeletonRows rows={5} />
            ) : (
              <div className="form-stack">
                {data.status === 'completed' ? (
                  <Alert tone="success" title="Receipt ready" />
                ) : (
                  <Alert
                    tone="warning"
                    title={
                      { voided: 'Sale voided', returned: 'All items returned' }[data.status] ??
                      'Some items returned'
                    }
                  >
                    Refunded {money(data.refunded)}.
                  </Alert>
                )}
                <div className="review-list">
                  <KeyValue label="Receipt number" value={data.bill_no} />
                  <KeyValue label="Date" value={fmtDateTime(data.sold_at)} />
                  <KeyValue label="Amount paid" value={money(data.amount_paid)} />
                  {data.customer_name && <KeyValue label="Customer" value={data.customer_name} />}
                  <KeyValue label="Status" value={<StatusPill status={data.status} />} />
                  <KeyValue label="Net total" value={money(data.net_total)} strong />
                  {data.balance_due > 0 && !data.voided && (
                    <KeyValue
                      label="Sold on credit"
                      value={money(data.balance_due)}
                      tone="warning"
                    />
                  )}
                  {data.customer_balance > 0 && (
                    <KeyValue
                      label="Customer owes now"
                      value={money(data.customer_balance)}
                      tone="warning"
                    />
                  )}
                </div>
                <Button block icon={Printer} onClick={() => window.print()}>
                  Print receipt
                </Button>
                <Button block variant="secondary" icon={Share2} onClick={() => setDialog('share')}>
                  Share digital receipt
                </Button>
                <Button
                  block
                  variant="ghost"
                  icon={RotateCcw}
                  onClick={() => setDialog('return')}
                  disabled={data.items.every((i) => i.returnable_quantity === 0)}
                >
                  Record customer return
                </Button>
                <Button
                  block
                  variant="ghost"
                  className="text-danger"
                  icon={Ban}
                  onClick={() => setDialog('void')}
                  disabled={data.voided || data.items.every((i) => i.returnable_quantity === 0)}
                >
                  Void sale
                </Button>
                {data.returns.length > 0 && (
                  <div>
                    <h3 className="panel-subtitle">{data.voided ? 'Items put back' : 'Returns'}</h3>
                    <ul className="record-list">
                      {data.returns.map((r) => (
                        <li key={r.return_id}>
                          <span>
                            {r.quantity} × {r.product_name}
                            <span className="muted small block">
                              {fmtDate(r.returned_at)} · {r.kind === 'void' && 'Voided · '}
                              {r.reason}
                            </span>
                          </span>
                          <span className="strong">−{money(r.refund_total)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="muted small">
                  No customer personal information is included unless needed for the chosen delivery
                  method.
                </p>
              </div>
            )}
          </Card>
        </div>
      )}

      <ShareReceiptDialog open={dialog === 'share'} sale={data} onClose={() => setDialog(null)} />
      <SaleReturnDialog
        open={dialog === 'return'}
        sale={data}
        onClose={() => setDialog(null)}
        onSaved={sale.reload}
      />
      <VoidSaleDialog
        open={dialog === 'void'}
        sale={data}
        onClose={() => setDialog(null)}
        onSaved={sale.reload}
      />
    </>
  );
}
