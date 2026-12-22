import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { PlusIcon, SearchIcon, Loader, WhatsAppIcon } from '../../ui.jsx';
import { shopApi, qs, formatRupees, prettyPhone, MODE_LABEL, formatWhen } from '../../billing/lib.js';
import '../../billing/billing.css';

const FILTERS = [
  { key: null, label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'returns', label: 'Returns' },
  { key: 'cancelled', label: 'Cancelled' },
];

/** Every bill, newest first: search by bill no., name or phone; filter today / unpaid / returns / cancelled. */
export default function Bills() {
  const biz = useBiz();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.some((f) => f.key === params.get('filter')) ? params.get('filter') : null;
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const { data, error, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['qv-bills', biz._id, filter, q],
    queryFn: ({ pageParam }) => shopApi(biz._id, `/bills${qs({ limit: 50, cursor: pageParam, filter, q })}`),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const first = data?.pages[0];
  const bills = data?.pages.flatMap((p) => p.items) ?? [];
  const today = first?.today;
  const unpaidCount = first?.unpaidCount ?? 0;
  const setFilter = (k) => setParams((p) => { if (k) p.set('filter', k); else p.delete('filter'); return p; }, { replace: true });

  return (
    <div className="qv-bills">
      <div className="page-header home-header db-head">
        <div className="page-title-wrap">
          <p className="db-date">{today ? `Today · ${today.count} ${today.count === 1 ? 'bill' : 'bills'} · ${formatRupees(today.totalPaise)}` : 'Every bill, newest first'}</p>
          <h1 className="db-hello">Bills</h1>
        </div>
        <nav className="db-quick" aria-label="Quick actions">
          <Link to="/billing/new" className="db-quick-btn pri">
            <span className="db-quick-icon"><PlusIcon size={15} /></span>
            <span className="db-quick-long">New sale</span><span className="db-quick-short">New sale</span>
          </Link>
        </nav>
      </div>

      {today?.count > 0 && !filter && !q && today.byMode && (
        <div className="qv-today card">
          <div>
            <small>Today</small>
            <b>{formatRupees(today.totalPaise)}</b>
          </div>
          {Object.entries(today.byMode).filter(([, p]) => (p ?? 0) > 0).sort((a, b) => b[1] - a[1]).map(([m, p]) => (
            <div key={m} className={`qv-mode m-${m}`}><small>{MODE_LABEL[m] ?? m}</small><b>{formatRupees(p)}</b></div>
          ))}
        </div>
      )}

      <div className="qv-bills-tools">
        <div className="db-tabs" role="tablist" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.label} type="button" role="tab" aria-selected={filter === f.key} className={`db-tab ${filter === f.key ? 'on' : ''}`} onClick={() => setFilter(f.key)}>
              {f.label}
              {f.key === 'unpaid' && unpaidCount > 0 && <span className="db-tab-count">{unpaidCount}</span>}
            </button>
          ))}
        </div>
        <label className="qv-search small">
          <SearchIcon size={16} />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Bill no., name or phone" aria-label="Search bills" />
        </label>
      </div>

      {error ? (
        <div className="qv-empty card"><h2>Could not load bills</h2><p>{error.message}</p></div>
      ) : isLoading ? (
        <Loader label="Loading bills" />
      ) : !bills.length ? (
        <div className="qv-empty card">
          <h2>{q || filter ? 'No bills match' : 'No bills yet'}</h2>
          <p>{q || filter ? 'Try another search or filter.' : 'Bills you make here or in the app show up here.'}</p>
          {!q && !filter && <Link to="/billing/new" className="btn">Make the first bill</Link>}
        </div>
      ) : (
        <div className="card qv-table-wrap">
          <table className="qv-table">
            <thead>
              <tr><th>Bill</th><th>Customer</th><th>When</th><th className="n">Items</th><th>Paid by</th><th className="n">Amount</th><th>Status</th></tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const cancelled = !!b.cancelledAt;
                const who = b.customerName || (b.customerPhone ? prettyPhone(b.customerPhone) : null);
                return (
                  <tr key={b.id} onClick={() => navigate(`/billing/bills/${b.id}`)} className={cancelled ? 'off' : ''}>
                    <td className="mono"><Link to={`/billing/bills/${b.id}`} onClick={(e) => e.stopPropagation()}>{b.billNo}</Link></td>
                    <td className={who ? '' : 'qv-muted'}>{who ?? 'Walk-in'}{b.tableNo ? <small className="qv-muted"> · Table {b.tableNo}</small> : null}</td>
                    <td className="qv-muted">{formatWhen(b.soldAt)}</td>
                    <td className="n">{b.itemCount}</td>
                    <td><span className={`qv-mode-pill m-${b.paymentMode}`}>{MODE_LABEL[b.paymentMode] ?? b.paymentMode}</span></td>
                    <td className={`n b${cancelled ? ' struck' : ''}`}>{formatRupees(b.totalPaise)}</td>
                    <td>
                      {cancelled ? <span className="badge red">Cancelled</span>
                        : b.duePaise > 0 ? <span className="badge amber">Owes {formatRupees(b.duePaise)}</span>
                          : b.returnedPaise > 0 ? <span className="badge blue">−{formatRupees(b.returnedPaise)} returned</span>
                            : b.sentAt ? <span className="qv-sent"><WhatsAppIcon size={13} /> Sent</span> : <span className="qv-muted">Paid</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {hasNextPage && (
            <div className="qv-more">
              <button type="button" className="btn-secondary" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? 'Loading…' : 'Show older bills'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
