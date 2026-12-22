import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { confirmAction } from '../../confirm.jsx';
import { Loader, WhatsAppIcon, EditIcon, TrashIcon, RupeeIcon, PlusIcon } from '../../ui.jsx';
import { shopApi, formatRupees, formatWhen, MODE_LABEL, parseRupeesInput, newClientId } from '../../billing/lib.js';
import { useShopSettings, PageHead, Modal, Field, Seg, Stat, canManage } from '../../billing/parts.jsx';
import { SupplierForm } from './Suppliers.jsx';
import '../../billing/billing.css';

const MODES = ['cash', 'upi', 'card', 'other'].map((k) => ({ key: k, label: MODE_LABEL[k] }));
const KIND = { purchase: 'Bill', payment: 'You paid', return: 'Sent back' };
const today = () => new Date().toISOString().slice(0, 10);

/** One supplier: what you owe, their bills, your payments; pay, add a bill, undo a wrong entry. */
export default function Supplier() {
  const biz = useBiz();
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data, error } = useQuery({ queryKey: ['qv-supplier', biz._id, id], queryFn: () => shopApi(biz._id, `/suppliers/${id}`) });
  const [modal, setModal] = useState(null); // 'pay' | 'bill' | 'edit'
  const [msg, setMsg] = useState(state?.flash ?? null);

  if (error) return <div className="qv-empty card"><h2>Could not open this supplier</h2><p>{error.message}</p><Link className="btn" to="/billing/suppliers">Suppliers</Link></div>;
  if (!data || !settings) return <Loader label="Opening" />;
  const { supplier: s, ledger, chatUrl } = data;
  const manage = canManage(settings);
  const owner = (settings.access?.level ?? 0) >= 3;
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['qv-supplier', biz._id, id] });
    queryClient.invalidateQueries({ queryKey: ['qv-suppliers', biz._id] });
  };

  async function undo(x) {
    const ok = await confirmAction({ title: `Undo this ${KIND[x.kind].toLowerCase()} of ${formatRupees(x.amountPaise)}?`, message: 'What you owe goes back to what it was before it. Stock does not change.', confirmText: 'Undo', danger: true });
    if (!ok) return;
    try { await shopApi(biz._id, `/suppliers/${s.id}/entries/${x.id}`, { method: 'DELETE' }); refresh(); } catch (e) { setMsg(e.message); }
  }
  async function remove() {
    const ok = await confirmAction({ title: `Delete ${s.name}?`, message: 'Their account goes too. This can’t be undone.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try {
      await shopApi(biz._id, `/suppliers/${s.id}`, { method: 'DELETE' });
      queryClient.invalidateQueries({ queryKey: ['qv-suppliers', biz._id] });
      navigate('/billing/suppliers', { replace: true });
    } catch (e) { setMsg(e.message); }
  }

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Suppliers', to: '/billing/suppliers' }, { label: s.name }]} title={s.name} kicker={[s.phoneDisplay, s.note].filter(Boolean).join(' · ') || 'Supplier'}>
        {chatUrl && <a className="btn-secondary" href={chatUrl} target="_blank" rel="noreferrer"><WhatsAppIcon size={15} /> Chat</a>}
        {manage && <button type="button" className="btn-secondary" onClick={() => setModal('edit')}><EditIcon size={15} /> Edit</button>}
        <button type="button" className="btn-secondary" onClick={() => setModal('bill')}><PlusIcon size={15} /> Add their bill</button>
        <button type="button" className="btn qv-gold" onClick={() => setModal('pay')}><RupeeIcon size={15} /> Pay</button>
      </PageHead>
      {msg && <div className="qv-toast ok" role="status">{msg}</div>}

      <div className="card qv-stats">
        <Stat label={s.balancePaise < 0 ? 'Your advance with them' : 'You owe'} value={formatRupees(Math.abs(s.balancePaise))} tone={s.balancePaise > 0 ? 'amber' : s.balancePaise < 0 ? 'green' : null} />
        <Stat label="Bought in all" value={formatRupees(s.totalPurchasedPaise)} />
        <Stat label="Last bought" value={s.lastPurchaseAt ? formatWhen(s.lastPurchaseAt) : '—'} />
        <Stat label="Last paid" value={s.lastPaidAt ? formatWhen(s.lastPaidAt) : '—'} />
      </div>

      <section className="card qv-table-wrap">
        <h2 className="qv-table-title">Account</h2>
        {!ledger.length ? <p className="qv-muted qv-pad-x">No bills or payments yet. Stock in with this supplier adds their bill here.</p> : (
          <table className="qv-table plain">
            <thead><tr><th>When</th><th>What</th><th className="n">Bill</th><th className="n">Paid / back</th><th /></tr></thead>
            <tbody>
              {ledger.map((x) => (
                <tr key={x.id}>
                  <td className="qv-muted">{formatWhen(x.at)}</td>
                  <td>
                    {KIND[x.kind] ?? x.kind}{x.billNo ? ` ${x.billNo}` : ''}
                    <small className="qv-muted">{[x.units != null && `${x.units} units`, x.mode && x.kind === 'payment' && MODE_LABEL[x.mode], x.note].filter(Boolean).map((t) => ` · ${t}`).join('')}</small>
                  </td>
                  <td className="n b">{x.kind === 'purchase' ? formatRupees(x.amountPaise) : ''}</td>
                  <td className="n b t-green">{x.kind !== 'purchase' ? formatRupees(x.amountPaise) : ''}</td>
                  <td className="n">{owner && <button type="button" className="qv-icon-btn" aria-label="Undo" title="Undo this entry" onClick={() => void undo(x)}><TrashIcon size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {owner && <button type="button" className="btn-link qv-cancel" onClick={() => void remove()}>Delete supplier</button>}

      {modal === 'pay' && (
        <PayOrBill
          kind="pay"
          supplier={s}
          onClose={() => setModal(null)}
          onSave={async (body) => {
            const res = await shopApi(biz._id, `/suppliers/${s.id}/payments`, { method: 'POST', body });
            setModal(null);
            setMsg(`Paid ${formatRupees(Math.round(body.amountRupees * 100))}. ${res.supplier.balancePaise > 0 ? `You still owe ${formatRupees(res.supplier.balancePaise)}.` : 'Nothing owed now.'}`);
            refresh();
          }}
        />
      )}
      {modal === 'bill' && (
        <PayOrBill
          kind="bill"
          supplier={s}
          onClose={() => setModal(null)}
          onSave={async (body) => {
            await shopApi(biz._id, `/suppliers/${s.id}/bills`, { method: 'POST', body });
            setModal(null);
            setMsg('Their bill is added.');
            refresh();
          }}
        />
      )}
      {modal === 'edit' && (
        <SupplierForm
          title="Edit supplier"
          supplier={s}
          onClose={() => setModal(null)}
          onSave={async (body) => {
            await shopApi(biz._id, `/suppliers/${s.id}`, { method: 'PATCH', body });
            setModal(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function PayOrBill({ kind, supplier, onClose, onSave }) {
  const pay = kind === 'pay';
  const [amount, setAmount] = useState(pay && supplier.balancePaise > 0 ? String(supplier.balancePaise / 100) : '');
  const [paid, setPaid] = useState('');
  const [billNo, setBillNo] = useState('');
  const [date, setDate] = useState(today());
  const [mode, setMode] = useState('cash');
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const [clientId] = useState(newClientId);
  async function submit(e) {
    e.preventDefault();
    const a = parseRupeesInput(amount);
    if (!(a > 0)) return setErr(pay ? 'Enter the amount paid.' : 'Enter the bill amount.');
    const at = date === today() ? undefined : new Date(`${date}T12:00:00`).toISOString();
    setSaving(true);
    try {
      await onSave(pay
        ? { amountRupees: a, mode, note: note.trim() || undefined, clientId, paidAt: at }
        : { amountRupees: a, billNo: billNo.trim() || undefined, paidRupees: paid.trim() ? parseRupeesInput(paid) : undefined, mode, note: note.trim() || undefined, billDate: at });
    } catch (x) { setErr(x.message); setSaving(false); }
  }
  return (
    <Modal onClose={onClose} label={pay ? 'Pay supplier' : 'Add their bill'}>
      <form className="qv-form" onSubmit={submit}>
        <h3>{pay ? `Pay ${supplier.name}` : `Add a bill from ${supplier.name}`}</h3>
        {!pay && <p className="qv-muted qv-small">For a bill without stock coming in here, like transport or an old bill. For goods, use Stock in.</p>}
        <div className="qv-two">
          <Field label={pay ? 'Amount paid ₹' : 'Bill amount ₹'}><input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
          <Field label="Date"><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        {!pay && (
          <div className="qv-two">
            <Field label="Their bill no."><input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="Optional" /></Field>
            <Field label="Paid now ₹"><input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder="0" /></Field>
          </div>
        )}
        {(pay || parseRupeesInput(paid) > 0) && <Seg options={MODES} value={mode} onChange={setMode} small />}
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className={`btn qv-big${pay ? ' qv-green' : ''}`} disabled={saving}>{saving ? 'Saving…' : pay ? 'Save payment' : 'Save bill'}</button>
      </form>
    </Modal>
  );
}
