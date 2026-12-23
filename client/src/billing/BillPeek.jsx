import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../contexts.js';
import { toast } from '../toast.jsx';
import { PrinterIcon, WhatsAppIcon, ReceiptIcon, ChevronIcon, XIcon, Loader } from '../ui.jsx';
import { shopApi, receiptHtml, printHtml, formatRupees, formatWhen, paymentLabel, prettyPhone, lineQtyLabel, addNumberAndSend } from './lib.js';
import { useShopSettings } from './parts.jsx';
import { AddCustomer } from '../pages/billing/Bill.jsx';

export const ORDER_NAME = { dinein: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };

/** One bill beside the list: what was sold, how it was paid, print and send. Returns and cancelling stay on the full bill. */
export default function BillPeek({ id, onClose, onNewer, onOlder }) {
  const biz = useBiz();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const { data: settings } = useShopSettings(biz._id);
  const { data: bill, error } = useQuery({ queryKey: ['qv-bill', biz._id, id], queryFn: () => shopApi(biz._id, `/bills/${id}`).then((r) => r.bill) });

  const setBill = (next) => {
    queryClient.setQueryData(['qv-bill', biz._id, id], next);
    queryClient.invalidateQueries({ queryKey: ['qv-bills', biz._id] });
  };
  async function sendWhatsApp() {
    window.open(bill.whatsappUrl, '_blank', 'noopener');
    try {
      setBill((await shopApi(biz._id, `/bills/${id}/sent`, { method: 'POST' })).bill);
    } catch {
      toast.error('WhatsApp opened, but the bill could not be marked as sent.');
    }
  }

  const cancelled = !!bill?.cancelledAt;
  const canAdd = (settings?.access?.level ?? 0) >= 1;
  const about = bill && [ORDER_NAME[bill.orderType], bill.tableNo && `Table ${bill.tableNo}`, bill.cashierName && `by ${bill.cashierName}`].filter(Boolean).join(', ');

  return (
    <aside className="qv-peek" aria-label={bill ? `Bill ${bill.billNo}` : 'Bill'}>
      <header className="qv-peek-head">
        <div className="qv-peek-bar">
          <h2>{bill ? <>Bill {bill.billNo} <small>{formatWhen(bill.soldAt)}</small></> : 'Bill'}</h2>
          <button type="button" className="qv-clear up" aria-label="Newer bill" title="Newer bill (↑)" disabled={!onNewer} onClick={onNewer ?? undefined}><ChevronIcon size={17} /></button>
          <button type="button" className="qv-clear down" aria-label="Older bill" title="Older bill (↓)" disabled={!onOlder} onClick={onOlder ?? undefined}><ChevronIcon size={17} /></button>
          <button type="button" className="qv-clear shut" aria-label="Close bill" title="Close (Esc)" onClick={onClose}><XIcon size={17} /></button>
        </div>
        {bill && (
          <>
            <strong className={cancelled ? 'struck' : ''}>{formatRupees(bill.totalPaise)}</strong>
            <p>
              <b className={cancelled ? 't-red' : bill.duePaise > 0 ? 't-amber' : 't-green'}>{cancelled ? 'Cancelled' : bill.duePaise > 0 ? `${formatRupees(bill.duePaise)} to pay later` : settings?.shopKind === 'restaurant' ? 'Paid' : `Paid by ${paymentLabel(bill.paymentMode)}`}</b>
              {about && `, ${about}`}
            </p>
            {(bill.customerName || bill.customerPhone) && <p>{[bill.customerName, prettyPhone(bill.customerPhone)].filter(Boolean).join(', ')}</p>}
            {bill.sentAt && <p>Sent on WhatsApp {formatWhen(bill.sentAt)}</p>}
          </>
        )}
      </header>

      <div className="qv-peek-body">
        {error ? <div className="qv-error">Could not open this bill. {error.message}</div> : !bill ? <Loader label="Opening the bill" /> : (
          <>
            {bill.items.map((l, i) => (
              <div key={`${l.name}-${i}`} className="qv-rep-line">
                <span>{l.name}<small>{lineQtyLabel(l)} @ {formatRupees(l.pricePaise)}{l.returnedQty ? `, ${lineQtyLabel(l, l.returnedQty)} returned` : ''}</small></span>
                <b>{formatRupees(l.totalPaise)}</b>
              </div>
            ))}
            {bill.discountPaise > 0 && <div className="qv-rep-line"><span>Discount</span><b>−{formatRupees(bill.discountPaise)}</b></div>}
            <div className="qv-rep-line total"><span>Total</span><b>{formatRupees(bill.totalPaise)}</b></div>
            {bill.returnedPaise > 0 && <div className="qv-rep-line"><span>Returned</span><b>−{formatRupees(bill.returnedPaise)}</b></div>}
          </>
        )}
      </div>

      {bill && (
        <footer className="qv-peek-foot">
          <button type="button" className="btn wide" disabled={!settings} onClick={() => printHtml(receiptHtml(bill, settings, 'print'))}><PrinterIcon size={17} /> Print bill</button>
          {!cancelled && (bill.whatsappUrl || canAdd) && (
            <button type="button" onClick={() => (bill.whatsappUrl ? void sendWhatsApp() : setAsking(true))}><WhatsAppIcon size={16} /> {bill.sentAt ? 'Send again' : 'WhatsApp'}</button>
          )}
          <Link to={`/billing/bills/${id}`}><ReceiptIcon size={16} /> Full bill</Link>
        </footer>
      )}
      {asking && (
        <AddCustomer
          onClose={() => setAsking(false)}
          onSave={(phone, name, promoOptIn) => addNumberAndSend(biz._id, id, { phone, name, promoOptIn }, (next) => { setBill(next); setAsking(false); })}
        />
      )}
    </aside>
  );
}
