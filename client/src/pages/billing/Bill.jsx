import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { confirmAction } from '../../confirm.jsx';
import { PrinterIcon, DownloadIcon, WhatsAppIcon, LinkIcon, PlusIcon, ChevronIcon, Loader, CheckCircleIcon, ClockIcon, AlertIcon } from '../../ui.jsx';
import { shopApi, receiptHtml, printHtml, formatRupees, paymentLabel, prettyPhone, normalizeWhatsApp, addNumberAndSend, lineQtyLabel, qtyLabel, MODE_LABEL } from '../../billing/lib.js';
import { Modal, Seg } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const orderText = (t, table) => (t === 'dinein' ? (table ? `Dine-in · Table ${table}` : 'Dine-in') : t === 'takeaway' ? 'Takeaway' : t === 'delivery' ? 'Delivery' : '');

/** One bill: the invoice as the customer gets it, and print, PDF, WhatsApp, add a number, cancel. */
export default function Bill() {
  const biz = useBiz();
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({ queryKey: ['qv-settings', biz._id], queryFn: () => shopApi(biz._id, '/settings').then((r) => r.settings) });
  const { data: bill, error } = useQuery({ queryKey: ['qv-bill', biz._id, id], queryFn: () => shopApi(biz._id, `/bills/${id}`).then((r) => r.bill) });
  const [busy, setBusy] = useState(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const level = settings?.access?.level ?? 0;

  const setBill = (next) => {
    queryClient.setQueryData(['qv-bill', biz._id, id], next);
    queryClient.invalidateQueries({ queryKey: ['qv-bills', biz._id] });
  };

  // "Print every bill after saving": print once, then drop ?print from the address.
  const printed = useRef(false);
  useEffect(() => {
    if (params.get('print') !== '1' || !bill || !settings || printed.current) return;
    printed.current = true;
    printHtml(receiptHtml(bill, settings, 'print'));
    setParams((p) => { p.delete('print'); return p; }, { replace: true });
  }, [params, bill, settings, setParams]);

  if (error) return <div className="qv-empty card"><h2>Could not open this bill</h2><p>{error.message}</p><Link className="btn" to="/billing/bills">All bills</Link></div>;
  if (!bill || !settings) return <Loader label="Opening the bill" />;

  const cancelled = !!bill.cancelledAt;
  const order = orderText(bill.orderType, bill.tableNo);
  const shortStock = state?.stockShort ?? [];

  async function sendWhatsApp() {
    if (!bill.whatsappUrl) return;
    window.open(bill.whatsappUrl, '_blank', 'noopener');
    const next = await shopApi(biz._id, `/bills/${bill.id}/sent`, { method: 'POST' }).catch(() => null);
    if (next?.bill) setBill(next.bill);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(bill.shareUrl);
      toast('Bill link copied.');
    } catch {
      window.prompt('Copy the bill link:', bill.shareUrl);
    }
  }

  async function onCancel() {
    const ok = await confirmAction({
      title: `Cancel bill ${bill.billNo}?`,
      message: `It stays in the list marked cancelled, items go back into stock${bill.duePaise > 0 ? `, and ${formatRupees(bill.duePaise)} comes off what ${bill.customerName || 'the customer'} owes` : ''}${bill.paidLaterPaise > 0 ? `. The ${formatRupees(bill.paidLaterPaise)} they paid later stays in their account` : ''}. This can't be undone.`,
      confirmText: 'Cancel bill',
      cancelText: 'Keep bill',
      danger: true,
    });
    if (!ok) return;
    setBusy('cancel');
    try {
      const next = await shopApi(biz._id, `/bills/${bill.id}/cancel`, { method: 'POST' });
      setBill(next.bill);
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
      toast('Bill cancelled. Its items are back in stock.');
    } catch (e) {
      toast.error(e.message || 'Could not cancel the bill.');
    } finally {
      setBusy(null);
    }
  }

  const tone = cancelled ? 'off' : bill.duePaise > 0 ? 'due' : 'ok';
  const StatusIcon = cancelled ? AlertIcon : bill.duePaise > 0 ? ClockIcon : CheckCircleIcon;

  return (
    <div className="qv-billpage">
      <nav className="qv-crumbs" aria-label="Breadcrumb">
        <Link to="/billing/bills">Bills</Link> <ChevronIcon size={14} /> <span>{bill.billNo}</span>
      </nav>
      <div className="qv-bill">
        <div className="qv-invoice card">
          <iframe title={`Bill ${bill.billNo}`} srcDoc={receiptHtml(bill, settings, 'screen')} />
        </div>

        <aside className="qv-bill-side">
          <div className={`qv-status ${tone}`}>
            <StatusIcon size={22} />
            <div>
              <b>
                {cancelled ? 'Cancelled' : bill.duePaise > 0 ? `${formatRupees(bill.duePaise)} to pay later` : `Paid ${formatRupees(bill.totalPaise - bill.returnedPaise)}${settings.shopKind === 'restaurant' ? '' : bill.paymentMode === 'credit' ? ' in full' : ` by ${paymentLabel(bill.paymentMode)}`}`}
              </b>
              <small>{order ? `${order} · ` : ''}{when(bill.soldAt)}{bill.cashierName ? ` · ${bill.cashierName}` : ''}{bill.sentAt ? ' · sent on WhatsApp' : ''}</small>
            </div>
          </div>

          {shortStock.length > 0 && (
            <div className="qv-note">
              <b>Stock was short.</b> {shortStock.map((s) => `${s.name}: sold ${s.sold}, only ${s.hadInStock} in stock`).join('; ')}. Stock is now 0 for these: count them and correct it in the app.
            </div>
          )}

          <div className="card qv-side-card">
            <div className="qv-cust-row">
              <div>
                <b>{bill.customerName || (bill.customerPhone ? 'Customer' : 'Walk-in')}</b>
                {bill.customerPhone && <small>{prettyPhone(bill.customerPhone)}</small>}
              </div>
              {!bill.customerPhone && !cancelled && level >= 1 && <button type="button" className="btn-secondary" onClick={() => setCustomerOpen(true)}>Add number</button>}
              {bill.customerId && bill.duePaise > 0 && level >= 1 && <Link className="btn-secondary" to={`/billing/customers/${bill.customerId}?pay=1`}>Take payment</Link>}
            </div>
            <div className="qv-lines">
              {bill.items.map((l, i) => (
                <div key={`${l.name}-${i}`} className="qv-bline">
                  <span>{l.name}<small>{lineQtyLabel(l)} @ {formatRupees(l.pricePaise)}{l.returnedQty ? ` · ${lineQtyLabel(l, l.returnedQty)} returned` : ''}</small></span>
                  <b>{formatRupees(l.totalPaise)}</b>
                </div>
              ))}
              <div className="qv-bline total"><span>Total</span><b>{formatRupees(bill.totalPaise)}</b></div>
              {bill.paymentMode === 'credit' && !cancelled && (
                <>
                  <div className="qv-bline"><span>Paid at the counter</span><b>{formatRupees(bill.paidPaise)}</b></div>
                  {bill.paidLaterPaise > 0 && <div className="qv-bline"><span>Paid later</span><b className="t-green">{formatRupees(bill.paidLaterPaise)}</b></div>}
                  <div className="qv-bline"><span>Still to pay</span><b className={bill.duePaise > 0 ? 't-amber' : 't-green'}>{formatRupees(bill.duePaise)}</b></div>
                </>
              )}
            </div>
          </div>

          <div className="qv-actions">
            <button type="button" className="btn qv-big" onClick={() => printHtml(receiptHtml(bill, settings, 'print'))}>
              <PrinterIcon size={16} /> Print{settings.paper === 'a4' ? ' (A4)' : ` (${settings.paper} mm)`}
            </button>
            <button type="button" className="btn-secondary qv-big" onClick={() => printHtml(receiptHtml(bill, settings, 'pdf'))} title="In the print window, choose Save as PDF">
              <DownloadIcon size={16} /> PDF
            </button>
            {bill.customerPhone && !cancelled && (
              <button type="button" className="btn wa qv-big" onClick={() => void sendWhatsApp()}>
                <WhatsAppIcon size={16} /> {bill.sentAt ? 'Send again' : 'Send on WhatsApp'}
              </button>
            )}
            <button type="button" className="btn-secondary qv-big" onClick={() => void copyLink()}>
              <LinkIcon size={16} /> Copy bill link
            </button>
          </div>
          <p className="qv-hint">PDF: in the print window, choose “Save as PDF”.</p>

          <button type="button" className="btn qv-big qv-gold" onClick={() => navigate('/billing/new')}><PlusIcon size={16} /> New sale</button>

          {!cancelled && level >= 2 && (
            <button type="button" className="btn-link qv-cancel" onClick={() => void onCancel()} disabled={busy === 'cancel'}>
              {busy === 'cancel' ? 'Cancelling…' : 'Cancel bill'}
            </button>
          )}
          {/* Restaurants don't take food back: a wrong bill is cancelled instead. */}
          {settings?.shopKind !== 'restaurant' && bill.items.some((l) => l.qty - l.returnedQty > 0) && !cancelled && level >= 2 && (
            <button type="button" className="btn-secondary" onClick={() => setReturnOpen(true)}>Return items</button>
          )}
          {bill.returns?.length > 0 && (
            <div className="card qv-side-card">
              <b>Returns</b>
              {bill.returns.map((r, i) => (
                <div key={i} className="qv-bline">
                  <span>{when(r.at)}<small>{r.items.map((x) => `${lineQtyLabel(bill.items[x.line] ?? {}, x.qty)} ${bill.items[x.line]?.name ?? ''}${x.damaged ? ' (damaged)' : ''}`).join(', ')}</small></span>
                  <b>−{formatRupees(r.refundPaise)}<small>{r.refundMode === 'credit' ? 'off the account' : MODE_LABEL[r.refundMode]}</small></b>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      {returnOpen && (
        <ReturnItems
          bill={bill}
          onClose={() => setReturnOpen(false)}
          onSave={async (body) => {
            const res = await shopApi(biz._id, `/bills/${bill.id}/return`, { method: 'POST', body });
            setBill(res.bill);
            setReturnOpen(false);
            queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
            toast(`Return saved. ${body.refundMode === 'credit' ? `${formatRupees(res.refundPaise)} taken off what they owe.` : `Give back ${formatRupees(res.refundPaise)} (${MODE_LABEL[body.refundMode]}).`}`);
          }}
        />
      )}
      {customerOpen && (
        <AddCustomer
          onClose={() => setCustomerOpen(false)}
          onSave={(phone, name, promoOptIn) => addNumberAndSend(biz._id, bill.id, { phone, name, promoOptIn }, (next) => { setBill(next); setCustomerOpen(false); })}
        />
      )}
    </div>
  );
}

export function AddCustomer({ onClose, onSave }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [optIn, setOptIn] = useState(null); // null: not touched (new customers on, a saved one keeps their choice)
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const wa = normalizeWhatsApp(phone);
    if (!wa) return setErr('Enter a 10-digit WhatsApp number.');
    setSaving(true);
    setErr(null);
    try {
      await onSave(wa, name.trim(), optIn ?? undefined);
    } catch (x) {
      setErr(x.message || 'Could not save');
      setSaving(false);
    }
  };
  return (
    <Modal onClose={onClose} label="Add the customer's number">
      <form onSubmit={submit} className="qv-form">
        <h3>Add the customer’s number</h3>
        <p className="qv-muted">The bill is saved on their page and WhatsApp opens to send it.</p>
        <input autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number" inputMode="tel" aria-label="WhatsApp number" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Name" />
        <label className="qv-check"><input type="checkbox" checked={optIn ?? true} onChange={(e) => setOptIn(e.target.checked)} /> Send offers on WhatsApp</label>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn wa qv-big" disabled={saving}>{saving ? 'Saving…' : <><WhatsAppIcon size={16} /> Save &amp; send bill</>}</button>
      </form>
    </Modal>
  );
}

/** Some items came back: how many of each, damaged or not, and how the money goes back. */
function ReturnItems({ bill, onClose, onSave }) {
  const lines = bill.items.map((l, i) => ({ ...l, index: i, left: Math.round((l.qty - (l.returnedQty || 0)) * 1000) / 1000 })).filter((l) => l.left > 0);
  const [qty, setQty] = useState({});
  const [damaged, setDamaged] = useState({});
  const [mode, setMode] = useState(bill.duePaise > 0 && bill.customerId ? 'credit' : ['cash', 'upi', 'card', 'other'].includes(bill.paymentMode) ? bill.paymentMode : 'cash');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const ratio = bill.subtotalPaise > 0 ? bill.totalPaise / bill.subtotalPaise : 0;
  const picked = lines.filter((l) => Number(qty[l.index]) > 0);
  const refund = Math.min(
    picked.reduce((s, l) => s + Math.round((l.totalPaise / l.qty) * Number(qty[l.index]) * ratio), 0),
    bill.totalPaise - (bill.returnedPaise || 0),
  );
  const modes = [
    ...['cash', 'upi', 'card', 'other'].map((k) => ({ key: k, label: MODE_LABEL[k] })),
    ...(bill.customerId ? [{ key: 'credit', label: 'Off account' }] : []),
  ];

  async function submit(e) {
    e.preventDefault();
    if (!picked.length) return setErr('Enter how many of an item came back.');
    for (const l of picked) {
      const n = Number(qty[l.index]);
      if (n > l.left) return setErr(`${l.name}: up to ${qtyLabel(l.left, l.unit)} can come back.`);
      if ((l.unit || 'pcs') === 'pcs' && !Number.isInteger(n)) return setErr(`${l.name}: whole numbers only.`);
    }
    setSaving(true);
    try {
      await onSave({ items: picked.map((l) => ({ line: l.index, qty: Number(qty[l.index]), damaged: !!damaged[l.index] })), refundMode: mode });
    } catch (x) { setErr(x.message); setSaving(false); }
  }

  return (
    <Modal onClose={onClose} label="Return items" wide>
      <form className="qv-form" onSubmit={submit}>
        <h3>Return items · Bill {bill.billNo}</h3>
        <p className="qv-muted qv-small">Returned items go back into stock. Tick Damaged for ones you’ll throw away: they don’t go back.</p>
        <div className="qv-return-list">
          {lines.map((l) => (
            <div key={l.index} className="qv-return-row">
              <span className="qv-line-name"><b>{l.name}</b><small>{lineQtyLabel(l, l.left)} can come back · {formatRupees(l.pricePaise)} each</small></span>
              <input className="qv-cell-in" value={qty[l.index] ?? ''} onChange={(e) => setQty((x) => ({ ...x, [l.index]: e.target.value }))} inputMode="decimal" placeholder="0" aria-label={`How many ${l.name} came back`} />
              {!l.service && <label className="qv-check"><input type="checkbox" checked={!!damaged[l.index]} onChange={(e) => setDamaged((x) => ({ ...x, [l.index]: e.target.checked }))} /> Damaged</label>}
            </div>
          ))}
        </div>
        <span className="qv-field-label">Money back</span>
        <Seg options={modes} value={mode} onChange={setMode} small />
        <div className="qv-due"><span>{mode === 'credit' ? 'Comes off what they owe' : 'Give back'}</span><b>{formatRupees(refund)}</b></div>
        {mode === 'credit' && refund > bill.duePaise && <p className="qv-muted qv-small">Anything over what they owe is kept as their advance.</p>}
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : 'Save return'}</button>
      </form>
    </Modal>
  );
}
