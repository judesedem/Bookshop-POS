// Purpose: The printable receipt (wireframes 01, 03, 04). Used on the receipt page and in the
// Sales preview panel; the print stylesheet prints only this block.

import { useApp } from '../context/AppContext.jsx';
import { fmtDateTime, money } from '../lib/format.js';
import { cx } from './ui.jsx';

export function ReceiptView({ sale, compact = false, footerOverride }) {
  const { settings } = useApp();
  const { shop } = sale;
  return (
    <article
      className={cx('receipt', compact && 'receipt-compact')}
      aria-label={`Receipt ${sale.bill_no}`}
    >
      <header className="receipt-head">
        <div className="receipt-shop">{shop.name}</div>
        {shop.address && <div className="receipt-meta">{shop.address}</div>}
        {shop.phone && <div className="receipt-meta">Tel: {shop.phone}</div>}
        <div className="receipt-meta">
          Receipt {sale.bill_no} · {fmtDateTime(sale.sold_at)}
        </div>
        {sale.voided && (
          <div className="receipt-returned strong">VOIDED {fmtDateTime(sale.voided_at)}</div>
        )}
      </header>

      <table className="receipt-lines">
        <thead className="sr-only">
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.items.map((item) => (
            <tr key={item.product_id}>
              <td>
                {item.product_name}
                {(item.detail || item.variant) && (
                  <span className="receipt-detail">
                    {' '}
                    {[item.detail, item.variant].filter(Boolean).join(' · ')}
                  </span>
                )}
                {!compact && item.quantity > 1 && (
                  <span className="receipt-detail block">
                    {item.quantity} × {money(item.unit_price)}
                  </span>
                )}
                {item.returned_quantity > 0 && (
                  <span className="receipt-returned block">{item.returned_quantity} returned</span>
                )}
              </td>
              <td className="num">{item.quantity}</td>
              <td className="num">{money(item.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="receipt-total">
        <span>TOTAL</span>
        <span>{money(sale.total)}</span>
      </div>
      {sale.refunded > 0 && (
        <div className="receipt-sub">
          <span>Refunded</span>
          <span>−{money(sale.refunded)}</span>
        </div>
      )}
      {sale.refunded > 0 && (
        <div className="receipt-sub strong">
          <span>Net total</span>
          <span>{money(sale.net_total)}</span>
        </div>
      )}
      <div className="receipt-sub">
        <span>Paid</span>
        <span>{money(sale.amount_paid)}</span>
      </div>
      {sale.customer_name && (
        <div className="receipt-sub">
          <span>Customer</span>
          <span>{sale.customer_name}</span>
        </div>
      )}
      {sale.balance_due > 0 && !sale.voided && (
        <div className="receipt-sub strong">
          <span>On credit</span>
          <span>{money(sale.balance_due)}</span>
        </div>
      )}
      <footer className="receipt-foot">
        {(footerOverride ?? settings.receipt_footer) || 'Thank you for shopping with us.'}
      </footer>
    </article>
  );
}
