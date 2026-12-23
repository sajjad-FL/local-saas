import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { PlusIcon, SearchIcon, Loader } from '../../ui.jsx';
import { shopApi, qs, formatRupees, formatWhen, normalizeWhatsApp, parseRupeesInput, shopProfile } from '../../billing/lib.js';
import { useShopSettings, PageHead, Tabs, Empty, Modal, Field, Stat } from '../../billing/parts.jsx';
import '../../billing/billing.css';

/** Suppliers and what the shop owes each of them. */
export default function Suppliers() {
  const biz = useBiz();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const profile = shopProfile(settings?.shopKind);
  const [filter, setFilter] = useState('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const { data, error, isLoading } = useQuery({
    queryKey: ['qv-suppliers', biz._id, `${filter}|${q}`],
    queryFn: () => shopApi(biz._id, `/suppliers${qs({ q, filter: filter === 'owe' ? 'owe' : undefined })}`),
  });
  const rows = data?.items ?? [];

  return (
    <div className="qv-page">
      <PageHead kicker="Who you buy from, and what you owe them" title="Suppliers">
        <Link to="/billing/stock/in" className="btn-secondary">Stock in</Link>
        <button type="button" className="btn qv-gold" onClick={() => setAdding(true)}><PlusIcon size={15} /> Add supplier</button>
      </PageHead>
      {data?.toPay?.count > 0 && (
        <div className="card qv-stats">
          <Stat label="You owe" value={formatRupees(data.toPay.paise)} tone="amber" sub={`to ${data.toPay.count} ${data.toPay.count === 1 ? 'supplier' : 'suppliers'}`} />
        </div>
      )}
      <div className="qv-bills-tools">
        <Tabs tabs={[{ key: 'all', label: 'All' }, { key: 'owe', label: 'You owe', count: data?.toPay?.count }]} value={filter} onChange={setFilter} />
        <label className="qv-search small"><SearchIcon size={16} /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Supplier name" aria-label="Search suppliers" /></label>
      </div>
      {error ? <Empty title="Could not load suppliers">{error.message}</Empty> : isLoading ? <Loader label="Loading" /> : !rows.length ? (
        <Empty title={q || filter !== 'all' ? 'No suppliers match' : 'No suppliers yet'}>
          {q || filter !== 'all' ? 'Try another search.' : 'Add a supplier here, or type their name on Stock in. Their bills and your payments are kept, so you always know what you owe.'}
        </Empty>
      ) : (
        <div className="card qv-table-wrap">
          <table className="qv-table">
            <thead><tr><th>Supplier</th><th>Phone</th><th className="n">Bought in all</th><th>Last bought</th><th>Last paid</th><th className="n">You owe</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/billing/suppliers/${s.id}`)}>
                  <td className="qv-name-cell"><Link to={`/billing/suppliers/${s.id}`} onClick={(e) => e.stopPropagation()}>{s.name}</Link>{s.note && <small>{s.note}</small>}</td>
                  <td className="qv-muted">{s.phoneDisplay ?? '—'}</td>
                  <td className="n">{formatRupees(s.totalPurchasedPaise)}</td>
                  <td className="qv-muted">{s.lastPurchaseAt ? formatWhen(s.lastPurchaseAt) : '—'}</td>
                  <td className="qv-muted">{s.lastPaidAt ? formatWhen(s.lastPaidAt) : '—'}</td>
                  <td className="n">{s.balancePaise > 0 ? <span className="badge amber">{formatRupees(s.balancePaise)}</span> : s.balancePaise < 0 ? <span className="badge green">Advance {formatRupees(-s.balancePaise)}</span> : <span className="qv-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <SupplierForm
          title="Add supplier"
          example={profile.supplierExample}
          onClose={() => setAdding(false)}
          onSave={async (body) => {
            const res = await shopApi(biz._id, '/suppliers', { method: 'POST', body });
            queryClient.invalidateQueries({ queryKey: ['qv-suppliers', biz._id] });
            toast(`${res.supplier.name} added.`);
            navigate(`/billing/suppliers/${res.supplier.id}`);
          }}
        />
      )}
    </div>
  );
}

/** Add or edit a supplier. A new one may start with what was owed before the app. */
export function SupplierForm({ title, supplier, example, onClose, onSave }) {
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phoneDisplay ?? '');
  const [note, setNote] = useState(supplier?.note ?? '');
  const [opening, setOpening] = useState('');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return setErr('Enter the supplier’s name.');
    const wa = phone.trim() ? normalizeWhatsApp(phone) : null;
    if (phone.trim() && !wa) return setErr('Enter a valid phone number, or leave it empty.');
    setSaving(true);
    try {
      await onSave({ name: name.trim(), phone: wa ?? (supplier ? null : undefined), note: note.trim() || (supplier ? null : undefined), ...(!supplier && opening.trim() ? { openingDueRupees: parseRupeesInput(opening) } : {}) });
    } catch (x) { setErr(x.message); setSaving(false); }
  }
  return (
    <Modal onClose={onClose} label={title}>
      <form className="qv-form" onSubmit={submit}>
        <h3>{title}</h3>
        <Field label="Name"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={example ? `e.g. ${example}` : ''} /></Field>
        <Field label="Phone / WhatsApp"><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Optional" /></Field>
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What they supply, visit day… (optional)" /></Field>
        {!supplier && <Field label="Already owe them ₹" hint="What you owed before using QEVION."><input value={opening} onChange={(e) => setOpening(e.target.value)} inputMode="decimal" placeholder="0" /></Field>}
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : 'Save supplier'}</button>
      </form>
    </Modal>
  );
}
