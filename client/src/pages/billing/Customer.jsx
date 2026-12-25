import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { confirmAction } from '../../confirm.jsx';
import { Loader, WhatsAppIcon, EditIcon, TrashIcon, RupeeIcon } from '../../ui.jsx';
import { shopApi, formatRupees, formatWhen, MODE_LABEL, normalizeWhatsApp, parseRupeesInput, newClientId } from '../../billing/lib.js';
import { useShopSettings, PageHead, Modal, Field, Seg, Stat, canManage, showsDues } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const MODES = ['cash', 'upi', 'card', 'other'].map((k) => ({ key: k, label: MODE_LABEL[k] }));

/** One customer: what they owe, their bills and payments; take a payment, remind on WhatsApp. */
export default function Customer() {
  const biz = useBiz();
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data, error } = useQuery({ queryKey: ['qv-customer', biz._id, id], queryFn: () => shopApi(biz._id, `/customers/${id}`) });
  // ?pay=1: opened from a bill to take its payment
  const [params, setParams] = useSearchParams();
  const [modal, setModal] = useState(params.get('pay') ? 'pay' : null); // 'pay' | 'edit'
  const closeModal = () => { setModal(null); if (params.get('pay')) setParams({}, { replace: true }); };

  if (error) return <div className="qv-empty card"><h2>Could not open this customer</h2><p>{error.message}</p><Link className="btn" to="/billing/customers">Customers</Link></div>;
  if (!data || !settings) return <Loader label="Opening" />;
  const { customer: c, ledger } = data;
  const manage = canManage(settings);
  const dues = showsDues(biz, settings, c.balancePaise !== 0);
  const owner = (settings.access?.level ?? 0) >= 3;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['qv-customer', biz._id, id] });
    queryClient.invalidateQueries({ queryKey: ['qv-customers', biz._id] });
    queryClient.invalidateQueries({ queryKey: ['qv-bills', biz._id] }); // a payment clears bills
  };

  async function remind() {
    if (!c.reminderUrl) return;
    window.open(c.reminderUrl, '_blank', 'noopener');
    await shopApi(biz._id, `/customers/${c.id}/reminded`, { method: 'POST' }).catch(() => null);
    refresh();
  }

  async function undoPayment(p) {
    const ok = await confirmAction({ title: `Remove this ${formatRupees(p.amountPaise)} payment?`, message: `${c.name || 'The customer'} will owe it again.`, confirmText: 'Remove payment', danger: true });
    if (!ok) return;
    try {
      await shopApi(biz._id, `/customers/${c.id}/payments/${p.id}`, { method: 'DELETE' });
      toast('Payment removed.');
      refresh();
    } catch (e) { toast.error(e.message); }
  }

  async function remove() {
    const ok = await confirmAction({ title: `Delete ${c.name || c.phoneDisplay}?`, message: 'Their saved number and payments go. Their bills stay, with the name printed on them.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try {
      await shopApi(biz._id, `/customers/${c.id}`, { method: 'DELETE' });
      queryClient.invalidateQueries({ queryKey: ['qv-customers', biz._id] });
      toast(`${c.name || c.phoneDisplay} deleted.`);
      navigate('/billing/customers', { replace: true });
    } catch (e) { toast.error(e.message); }
  }

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: dues ? 'Customers & dues' : 'Customers', to: '/billing/customers' }, { label: c.name || c.phoneDisplay }]} title={c.name || c.phoneDisplay} kicker={[c.name && c.phoneDisplay, c.priceLevel === 'wholesale' && `${settings.wholesaleLabel} prices`, c.promoOptIn ? 'Gets offers' : 'No offers'].filter(Boolean).join(' · ')}>
        <a className="btn-secondary" href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer"><WhatsAppIcon size={15} /> Chat</a>
        {manage && <button type="button" className="btn-secondary" onClick={() => setModal('edit')}><EditIcon size={15} /> Edit</button>}
        {dues && <button type="button" className="btn qv-gold" onClick={() => setModal('pay')}><RupeeIcon size={15} /> Take payment</button>}
      </PageHead>

      <div className="card qv-stats">
        {dues && <Stat label={c.balancePaise < 0 ? 'Advance with you' : 'Owes you'} value={formatRupees(Math.abs(c.balancePaise))} tone={c.balancePaise > 0 ? 'amber' : c.balancePaise < 0 ? 'green' : null} sub={c.lastReminderAt ? `Reminded ${formatWhen(c.lastReminderAt)}` : null} />}
        <Stat label="Bills" value={c.billCount} />
        <Stat label="Spent" value={formatRupees(c.totalSpentPaise)} />
        <Stat label="Last bill" value={c.lastBillAt ? formatWhen(c.lastBillAt) : '—'} />
        {dues && c.balancePaise > 0 && c.reminderUrl && (
          <div className="qv-stat-action"><button type="button" className="btn wa" onClick={() => void remind()}><WhatsAppIcon size={15} /> Send reminder</button></div>
        )}
      </div>

      <section className="card qv-table-wrap">
        <h2 className="qv-table-title">Account</h2>
        {!ledger.length ? <p className="qv-muted qv-pad-x">No bills or payments yet.</p> : (
          <table className="qv-table plain">
            <thead><tr><th>When</th><th>What</th><th className="n">Bill</th><th className="n">Paid</th><th /></tr></thead>
            <tbody>
              {ledger.map((x) => (x.kind === 'bill' ? (
                <tr key={`b${x.id}`} className={x.cancelledAt ? 'off' : ''}>
                  <td className="qv-muted">{formatWhen(x.at)}</td>
                  <td>
                    <Link to={`/billing/bills/${x.id}`}>Bill {x.billNo}</Link>
                    <small className="qv-muted"> · {x.itemCount} {x.itemCount === 1 ? 'item' : 'items'} · {MODE_LABEL[x.paymentMode]}</small>
                    {x.cancelledAt && <span className="badge red"> Cancelled</span>}
                    {dues && x.duePaise > 0 && !x.cancelledAt && <> <span className="badge amber">{formatRupees(x.duePaise)} to pay</span></>}
                  </td>
                  <td className={`n b${x.cancelledAt ? ' struck' : ''}`}>{formatRupees(x.totalPaise - (x.returnedPaise || 0))}</td>
                  <td className="n qv-muted">{x.paymentMode === 'credit' ? formatRupees(x.paidPaise) : formatRupees(x.totalPaise - (x.returnedPaise || 0))}</td>
                  <td />
                </tr>
              ) : (
                <tr key={`p${x.id}`}>
                  <td className="qv-muted">{formatWhen(x.at)}</td>
                  <td>Payment · {MODE_LABEL[x.mode] ?? x.mode}{x.note && <small className="qv-muted"> · {x.note}</small>}</td>
                  <td />
                  <td className="n b t-green">{formatRupees(x.amountPaise)}</td>
                  <td className="n">{owner && <button type="button" className="qv-icon-btn" aria-label="Remove payment" title="Remove payment" onClick={() => void undoPayment(x)}><TrashIcon size={14} /></button>}</td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </section>
      {owner && <button type="button" className="btn-link qv-cancel" onClick={() => void remove()}>Delete customer</button>}

      {modal === 'pay' && (
        <TakePayment
          customer={c}
          onClose={closeModal}
          onSave={async (body) => {
            const res = await shopApi(biz._id, `/customers/${c.id}/payments`, { method: 'POST', body });
            closeModal();
            toast(`${formatRupees(Math.round(body.amountRupees * 100))} received. ${res.customer.balancePaise > 0 ? `Still owes ${formatRupees(res.customer.balancePaise)}.` : 'All paid.'}`);
            refresh();
          }}
        />
      )}
      {modal === 'edit' && (
        <EditCustomer
          customer={c}
          settings={settings}
          onClose={closeModal}
          onSave={async (body) => {
            await shopApi(biz._id, `/customers/${c.id}`, { method: 'PATCH', body });
            toast('Customer details saved.');
            setModal(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function TakePayment({ customer, onClose, onSave }) {
  const [amount, setAmount] = useState(customer.balancePaise > 0 ? String(customer.balancePaise / 100) : '');
  const [mode, setMode] = useState('cash');
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const [clientId] = useState(newClientId);
  const over = Math.round((parseRupeesInput(amount) ?? 0) * 100) - Math.max(0, customer.balancePaise);
  async function submit(e) {
    e.preventDefault();
    const r = parseRupeesInput(amount);
    if (!(r > 0)) return setErr('Enter the amount received.');
    setSaving(true);
    try { await onSave({ amountRupees: r, mode, note: note.trim() || undefined, clientId }); } catch (x) { setErr(x.message); setSaving(false); }
  }
  return (
    <Modal onClose={onClose} label="Take payment">
      <form className="qv-form" onSubmit={submit}>
        <h3>Take payment</h3>
        <p className="qv-muted">{customer.name || customer.phoneDisplay}{customer.balancePaise > 0 ? ` owes ${formatRupees(customer.balancePaise)}` : ''}</p>
        <Field label="Amount received ₹"><input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
        {over > 0 && <p className="qv-muted qv-small">{formatRupees(over)} more than they owe. It is kept as their advance.</p>}
        <Seg options={MODES} value={mode} onChange={setMode} small />
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={200} /></Field>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big qv-green" disabled={saving}>{saving ? 'Saving…' : 'Save payment'}</button>
      </form>
    </Modal>
  );
}

function EditCustomer({ customer, settings, onClose, onSave }) {
  const [name, setName] = useState(customer.name ?? '');
  const [phone, setPhone] = useState(customer.phoneDisplay);
  const [optIn, setOptIn] = useState(customer.promoOptIn);
  const [level, setLevel] = useState(customer.priceLevel);
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const wa = normalizeWhatsApp(phone);
    if (!wa) return setErr('Enter a valid WhatsApp number.');
    setSaving(true);
    try {
      await onSave({ name: name.trim(), phone: wa, promoOptIn: optIn, ...(settings.wholesaleEnabled ? { priceLevel: level } : {}) });
    } catch (x) { setErr(x.message); setSaving(false); }
  }
  return (
    <Modal onClose={onClose} label="Edit customer">
      <form className="qv-form" onSubmit={submit}>
        <h3>Edit customer</h3>
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="WhatsApp number"><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></Field>
        {settings.wholesaleEnabled && (
          <Field label="Prices for them"><Seg options={[{ key: 'retail', label: 'Normal' }, { key: 'wholesale', label: settings.wholesaleLabel }]} value={level} onChange={setLevel} small /></Field>
        )}
        <label className="qv-check"><input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Gets offers on WhatsApp</label>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  );
}
