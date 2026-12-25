import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { PlusIcon, SearchIcon, Loader, WhatsAppIcon } from '../../ui.jsx';
import { shopApi, qs, formatRupees, formatWhen, normalizeWhatsApp } from '../../billing/lib.js';
import { PageHead, Tabs, Empty, Modal, Field, Stat, useShopSettings, showsDues } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'owes', label: 'Owe you' },
  { key: 'optIn', label: 'Get offers' },
  { key: 'inactive30', label: 'Not seen in 30 days' },
];

/** The shop's customers (from bills with a WhatsApp number): who owes what, who gets offers. */
export default function Customers() {
  const biz = useBiz();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.some((f) => f.key === params.get('filter')) ? params.get('filter') : 'all';
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);

  const { data, error, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['qv-customers', biz._id, filter, q],
    queryFn: ({ pageParam }) => shopApi(biz._id, `/customers${qs({ limit: 50, skip: pageParam || undefined, filter: filter === 'all' ? undefined : filter, q })}`),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextSkip ?? undefined,
  });
  const first = data?.pages[0];
  const rows = data?.pages.flatMap((p) => p.items) ?? [];
  const { data: settings } = useShopSettings(biz._id);
  const dues = showsDues(biz, settings, first?.owed?.count > 0 || filter === 'owes');
  const owed = dues ? first?.owed : null;
  const filters = dues ? FILTERS : FILTERS.filter((f) => f.key !== 'owes');

  return (
    <div className="qv-page">
      <PageHead kicker={first ? `${first.total} ${first.total === 1 ? 'customer' : 'customers'}` : 'People who bought with their number'} title={dues ? 'Customers & dues' : 'Customers'}>
        <button type="button" className="btn qv-gold" onClick={() => setAdding(true)}><PlusIcon size={15} /> Add customer</button>
      </PageHead>

      {owed?.count > 0 && filter === 'all' && !q && (
        <div className="card qv-stats">
          <Stat label="To collect" value={formatRupees(owed.paise)} tone="amber" sub={`${owed.count} ${owed.count === 1 ? 'customer owes' : 'customers owe'} you`} />
        </div>
      )}

      <div className="qv-bills-tools">
        <Tabs tabs={filters.map((f) => (f.key === 'owes' ? { ...f, count: owed?.count } : f))} value={filter} onChange={(k) => setParams((p) => { if (k !== 'all') p.set('filter', k); else p.delete('filter'); return p; }, { replace: true })} />
        <label className="qv-search small"><SearchIcon size={16} /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or phone" aria-label="Search customers" /></label>
      </div>

      {error ? <Empty title="Could not load customers">{error.message}</Empty> : isLoading ? <Loader label="Loading customers" /> : !rows.length ? (
        <Empty title={q || filter !== 'all' ? 'No customers match' : 'No customers yet'}>
          {q || filter !== 'all' ? 'Try another search or filter.' : 'Enter the customer’s WhatsApp number on New sale and they’re saved here, with every bill.'}
        </Empty>
      ) : (
        <div className="card qv-table-wrap">
          <table className="qv-table">
            <thead><tr><th>Customer</th><th>Phone</th><th className="n">Bills</th><th className="n">Spent</th><th>Last bill</th>{dues && <th className="n">Owes</th>}</tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} onClick={() => navigate(`/billing/customers/${c.id}`)}>
                  <td className="qv-name-cell">
                    <Link to={`/billing/customers/${c.id}`} onClick={(e) => e.stopPropagation()}>{c.name || 'No name'}</Link>
                    <small>{[c.priceLevel === 'wholesale' && 'Wholesale', c.promoOptIn && 'Gets offers'].filter(Boolean).join(' · ')}</small>
                  </td>
                  <td className="qv-muted">{c.phoneDisplay}</td>
                  <td className="n">{c.billCount}</td>
                  <td className="n">{formatRupees(c.totalSpentPaise)}</td>
                  <td className="qv-muted">{c.lastBillAt ? formatWhen(c.lastBillAt) : '—'}</td>
                  {dues && <td className="n">
                    {c.balancePaise > 0 ? <span className="badge amber">{formatRupees(c.balancePaise)}</span> : c.balancePaise < 0 ? <span className="badge green">Advance {formatRupees(-c.balancePaise)}</span> : <span className="qv-muted">—</span>}
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
          {hasNextPage && <div className="qv-more"><button type="button" className="btn-secondary" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? 'Loading…' : 'Show more'}</button></div>}
        </div>
      )}

      {adding && (
        <NewCustomer
          onClose={() => setAdding(false)}
          onSave={async (body) => {
            const res = await shopApi(biz._id, '/customers', { method: 'POST', body });
            queryClient.invalidateQueries({ queryKey: ['qv-customers', biz._id] });
            toast(`${res.customer.name || 'Customer'} added.`);
            navigate(`/billing/customers/${res.customer.id}`);
          }}
        />
      )}
    </div>
  );
}

function NewCustomer({ onClose, onSave }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const wa = normalizeWhatsApp(phone);
    if (!wa) return setErr('Enter a 10-digit WhatsApp number.');
    setSaving(true);
    try {
      await onSave({ phone: wa, name: name.trim() || undefined, promoOptIn: optIn });
    } catch (x) {
      setErr(x.message);
      setSaving(false);
    }
  }
  return (
    <Modal onClose={onClose} label="Add customer">
      <form className="qv-form" onSubmit={submit}>
        <h3>Add customer</h3>
        <Field label="WhatsApp number"><input autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></Field>
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" /></Field>
        <label className="qv-check"><input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> They agreed to get offers on WhatsApp</label>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : <><WhatsAppIcon size={16} /> Save customer</>}</button>
      </form>
    </Modal>
  );
}
