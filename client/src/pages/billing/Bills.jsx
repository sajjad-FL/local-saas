import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { SearchIcon, XIcon, CalendarIcon, ChevronIcon, Loader } from '../../ui.jsx';
import { shopApi, qs, formatRupees, prettyPhone, lineQtyLabel, MODE_LABEL } from '../../billing/lib.js';
import { useShopSettings, PageHead, Chips } from '../../billing/parts.jsx';
import BillPeek, { ORDER_NAME } from '../../billing/BillPeek.jsx';
import '../../billing/billing.css';

// Restaurants sort bills by how they were served; they take nothing back and give no credit.
const RESTAURANT_FILTERS = [
  { key: null, label: 'All' },
  { key: 'dinein', label: 'Dine-in' },
  { key: 'takeaway', label: 'Takeaway' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'cancelled', label: 'Cancelled' },
];
const SHOP_FILTERS = [
  { key: null, label: 'All' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'returns', label: 'Returns' },
  { key: 'cancelled', label: 'Cancelled' },
];

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "2026-12-22" as midnight that day here, or null when it isn't a date. */
const parseDay = (day) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) return null;
  const d = new Date(`${day}T00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayName = (d, month = 'long') => {
  const now = new Date();
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month, ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  if (isoDay(d) === isoDay(now)) return `Today, ${date}`;
  if (isoDay(d) === isoDay(addDays(now, -1))) return `Yesterday, ${date}`;
  return `${d.toLocaleDateString('en-IN', { weekday: month })}, ${date}`;
};
const clock = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const isTyping = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]');

/** "Butter Naan × 3, Rasgulla +2": what was sold, so a bill can be told from the next one. */
const sold = (b) => {
  if (!b.lines) return b.itemNames?.join(', ') || `${b.itemCount} ${b.itemCount === 1 ? 'item' : 'items'}`; // an older server
  const more = b.itemCount - b.lines.length;
  return b.lines.map((l) => (l.packName ? `${l.name} (${l.qty === 1 ? l.packName : lineQtyLabel(l)})` : l.unit === 'pcs' ? (l.qty === 1 ? l.name : `${l.name} × ${lineQtyLabel(l)}`) : `${l.name} ${lineQtyLabel(l)}`)).join(', ') + (more > 0 ? ` +${more}` : '');
};

/** The text with the searched words marked. */
function Marked({ text, q }) {
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

function useMedia(query) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const change = () => setOn(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return on;
}

/** The day's sales. How it was paid is in Shop reports. */
function Money({ summary: { count, totalPaise } }) {
  return (
    <section className="qv-sheet qv-money" aria-label="Sales">
      <span>Sales</span>
      <strong>{formatRupees(totalPaise)}</strong>
      <span>{count} {count === 1 ? 'bill' : 'bills'}{count > 1 && `, about ${formatRupees(Math.round(totalPaise / count / 100) * 100)} each`}</span>
    </section>
  );
}

/**
 * Bills, a day at a time and newest first. The day, filters, search and open bill live in the address,
 * so Back from a bill returns to the same list. A search looks through every day. The bill opens beside
 * the list (over it on tablets, on its own page on phones).
 */
export default function Bills() {
  const biz = useBiz();
  const { data: settings } = useShopSettings(biz._id);
  const restaurant = settings?.shopKind === 'restaurant';
  const navigate = useNavigate();
  const phone = useMedia('(max-width: 640px)');
  const wide = useMedia('(min-width: 1201px)');
  const [params, setParams] = useSearchParams();
  const filter = [...RESTAURANT_FILTERS, ...SHOP_FILTERS].some((f) => f.key === params.get('filter')) ? params.get('filter') : null;
  const q = params.get('q') ?? '';
  const today = parseDay(isoDay(new Date()));
  const allDays = params.get('day') === 'all';
  const day = parseDay(params.get('day')) ?? today;
  const everyDay = allDays || !!q;
  const range = everyDay ? null : { from: day.toISOString(), to: addDays(day, 1).toISOString() };

  const searchRef = useRef(null);
  const dateRef = useRef(null);
  const [text, setText] = useState(q);

  /** Changes the address without adding a Back step; an empty value removes the key. The open bill closes unless named. */
  const patch = (changes) => setParams((p) => {
    for (const [k, v] of Object.entries({ bill: null, ...changes })) { if (v) p.set(k, v); else p.delete(k); }
    return p;
  }, { replace: true });
  // the search timer must see the address as it is when it fires, not when typing began
  const latestPatch = useRef(patch);
  useEffect(() => { latestPatch.current = patch; });
  useEffect(() => {
    if (text.trim() === q) return undefined;
    const t = setTimeout(() => latestPatch.current({ q: text.trim() }), 300);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage, isPlaceholderData } = useInfiniteQuery({
    queryKey: ['qv-bills', biz._id, filter, q, everyDay ? 'all' : isoDay(day)],
    queryFn: ({ pageParam }) => shopApi(biz._id, `/bills${qs({ limit: 50, cursor: pageParam, q, ...(ORDER_NAME[filter] ? { orderType: filter } : { filter }), ...range })}`),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // keep the old rows up while a search or filter loads, but never another shop's
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === biz._id ? prev : undefined),
  });
  const first = data?.pages[0];
  const bills = data?.pages.flatMap((p) => p.items) ?? [];
  const summary = everyDay ? null : first?.summary;
  const counts = {
    ...(summary ? { null: summary.count, ...summary.byOrderType, cancelled: summary.cancelledCount } : {}),
    unpaid: first?.unpaidCount ?? 0, // every day's: money owed stays owed
  };
  // Unpaid bills are only there with udhaar on, or while an old one is still open.
  const filters = restaurant ? RESTAURANT_FILTERS : SHOP_FILTERS.filter((f) => f.key !== 'unpaid' || settings?.creditEnabled || counts.unpaid > 0 || filter === 'unpaid');

  // more than one day in the list: a heading for each
  const days = [];
  for (const b of bills) {
    const key = isoDay(new Date(b.soldAt));
    if (days.at(-1)?.key !== key) days.push({ key, bills: [] });
    days.at(-1).bills.push(b);
  }
  /** A day's total, when it can be right: every bill of the day is loaded and nothing is filtered out. */
  const dayTotal = (d, last) => {
    if (filter || q || (last && hasNextPage)) return null;
    const kept = d.bills.filter((b) => !b.cancelledAt);
    return { count: kept.length, paise: kept.reduce((n, b) => n + b.totalPaise - (b.returnedPaise || 0), 0) };
  };

  // Money owed is looked for over every day, not only the one on screen.
  const setFilter = (k) => patch({ filter: k, ...(k === 'unpaid' ? { day: 'all' } : {}) });
  const setDay = (d) => { setText(''); patch({ q: null, day: d === 'all' || isoDay(d) === isoDay(today) ? (d === 'all' ? 'all' : null) : isoDay(d) }); };
  const clearAll = () => { setText(''); patch({ q: null, filter: null, day: everyDay ? 'all' : null }); };
  const pickDate = () => { try { dateRef.current.showPicker(); } catch { dateRef.current?.focus(); } };

  // with room for it, the newest bill is already open
  const openId = params.get('bill') || (wide ? bills[0]?.id : null);
  const at = bills.findIndex((b) => b.id === openId);
  const step = (by) => { const next = bills[at + by]; if (at >= 0 && next) patch({ bill: next.id }); };
  const openBill = (id) => (phone ? navigate(`/billing/bills/${id}`) : patch({ bill: id }));

  // "/" goes to search; with a bill open, up and down move through the list and Escape closes it.
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('.modal-overlay')) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (params.get('bill') && e.key === 'Escape') patch({});
      else if (openId && !phone && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  const picked = params.get('bill');
  useEffect(() => {
    if (picked) document.getElementById(`bill-${picked}`)?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  const narrowed = !!(q || filter);
  const onToday = isoDay(day) === isoDay(today);
  const emptyTitle = q ? `No bills match “${q}”`
    : narrowed ? 'No bills like this'
      : allDays ? 'No bills yet'
        : onToday ? 'No bills yet today' : `No bills on ${day.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}`;

  return (
    <div className="qv-bills">
      <PageHead title="Bills">
        <div className="qv-daystep">
          <button type="button" className="prev" aria-label="Previous day" onClick={() => setDay(everyDay ? today : addDays(day, -1))}><ChevronIcon size={17} /></button>
          <button type="button" className="day" title="Pick a day" onClick={pickDate}><CalendarIcon size={15} /> {everyDay ? 'Every day' : dayName(day, 'short')}</button>
          <button type="button" aria-label="Next day" disabled={everyDay || day >= today} onClick={() => setDay(addDays(day, 1))}><ChevronIcon size={17} /></button>
          <button type="button" className="all" aria-pressed={everyDay} onClick={() => setDay(everyDay ? today : 'all')}>All days</button>
          <input ref={dateRef} type="date" tabIndex={-1} aria-label="Day" value={everyDay ? '' : isoDay(day)} max={isoDay(today)} onChange={(e) => { const d = parseDay(e.target.value); if (d && d <= today) setDay(d); }} />
        </div>
        <label className="qv-search small">
          <SearchIcon size={16} />
          <input
            ref={searchRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Bill no., item, name or phone" aria-label="Search all bills"
            onKeyDown={(e) => { if (e.key === 'Escape') { if (text) setText(''); else e.currentTarget.blur(); } }}
          />
          {text && <button type="button" className="qv-clear" aria-label="Clear search" onClick={() => { setText(''); searchRef.current?.focus(); }}><XIcon size={15} /></button>}
        </label>
      </PageHead>

      {summary && <Money summary={summary} />}
      <Chips tabs={filters.map((f) => ({ ...f, count: counts[f.key] ?? 0 }))} value={filter} onChange={setFilter} />

      {error ? (
        <div className="qv-empty card"><h2>Could not load bills</h2><p>{error.message}</p></div>
      ) : isLoading ? (
        <Loader label="Loading bills" />
      ) : !bills.length ? (
        <div className="qv-empty card">
          <h2>{emptyTitle}</h2>
          {q && <p>Every day was searched.</p>}
          {narrowed ? <button type="button" className="btn-secondary" onClick={clearAll}>Show all bills</button>
            : !allDays && !onToday ? <button type="button" className="btn-secondary" onClick={() => setDay(today)}>Back to today</button>
              : <Link to="/billing/new" className="btn">New sale</Link>}
        </div>
      ) : (
        <div className="qv-bills-split">
          <div className={`qv-sheet${isPlaceholderData ? ' loading' : ''}`} aria-busy={isPlaceholderData}>
            <table className="qv-list qv-list-bills">
              <thead className="qv-sr"><tr><th>Bill</th><th>Time</th><th>Items</th>{!restaurant && <th>Paid by</th>}<th>Amount</th></tr></thead>
              {days.map((d, i) => {
                const t = everyDay ? dayTotal(d, i === days.length - 1) : null;
                return (
                  <tbody key={d.key}>
                    {everyDay && (
                      <tr className="qv-group">
                        <th colSpan={restaurant ? 4 : 5} scope="rowgroup">
                          <div>
                            <span>{dayName(parseDay(d.key))}</span>
                            {t && <small>{t.count} {t.count === 1 ? 'bill' : 'bills'}</small>}
                            {t && <b>{formatRupees(t.paise)}</b>}
                          </div>
                        </th>
                      </tr>
                    )}
                    {d.bills.map((b) => {
                      const cancelled = !!b.cancelledAt;
                      const who = b.customerName || (b.customerPhone ? prettyPhone(b.customerPhone) : null);
                      // only what is out of the ordinary; a normal paid bill needs no label
                      const note = cancelled ? <em className="t-red">Cancelled</em>
                        : b.duePaise > 0 ? <em className="t-amber">Owes {formatRupees(b.duePaise)}</em>
                          : b.returnedPaise > 0 ? <em>{formatRupees(b.returnedPaise)} returned</em> : null;
                      const under = [who, b.tableNo && `Table ${b.tableNo}`, b.orderType !== 'dinein' && ORDER_NAME[b.orderType], b.discountPaise > 0 && `${formatRupees(b.discountPaise)} discount`].filter(Boolean).join(', ');
                      return (
                        <tr key={b.id} id={`bill-${b.id}`} onClick={() => openBill(b.id)} className={`${cancelled ? 'off' : ''}${b.id === openId ? ' picked' : ''}`}>
                          <td className="n a-no">
                            <Link
                              to={`/billing/bills/${b.id}`} aria-label={`Bill ${b.billNo}`} aria-current={b.id === openId || undefined}
                              onClick={(e) => { e.stopPropagation(); if (!(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); openBill(b.id); } }}
                            >{b.billNo}</Link>
                          </td>
                          <td className="a-time">{clock(b.soldAt)}</td>
                          <td className="a-main"><span><Marked text={sold(b)} q={q} /></span>{(under || note) && <small><Marked text={under} q={q} />{under && note ? ', ' : ''}{note}</small>}</td>
                          {!restaurant && <td className="a-mode">{MODE_LABEL[b.paymentMode] ?? b.paymentMode}</td>}
                          <td className={`n a-amt${cancelled ? ' struck' : ''}`}>{formatRupees(b.totalPaise)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
            {hasNextPage && (
              <div className="qv-more">
                <button type="button" className="btn-secondary" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? 'Loading…' : 'Show older bills'}</button>
              </div>
            )}
          </div>
          {openId && !phone && (
            <BillPeek
              key={openId} id={openId} onClose={() => patch({})}
              onNewer={at > 0 ? () => step(-1) : null} onOlder={at >= 0 && at < bills.length - 1 ? () => step(1) : null}
            />
          )}
        </div>
      )}
    </div>
  );
}
