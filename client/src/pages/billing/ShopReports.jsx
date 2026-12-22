import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { download } from '../../api.js';
import { Loader, DownloadIcon, PlusIcon } from '../../ui.jsx';
import { shopApi, qs, formatRupees, qtyLabel, MODE_LABEL, formatWhen, shopProfile } from '../../billing/lib.js';
import { useShopSettings, PageHead, Tabs, Stat, Empty } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const DAY = 86400000;
const midnight = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function rangeFor(key, custom) {
  const today = midnight(new Date());
  const tomorrow = new Date(today.getTime() + DAY);
  switch (key) {
    case 'yesterday': return { from: new Date(today.getTime() - DAY), to: today };
    case 'week': return { from: new Date(today.getTime() - 6 * DAY), to: tomorrow };
    case 'month': return { from: new Date(today.getFullYear(), today.getMonth(), 1), to: tomorrow };
    case 'lastmonth': return { from: new Date(today.getFullYear(), today.getMonth() - 1, 1), to: new Date(today.getFullYear(), today.getMonth(), 1) };
    case 'custom': {
      const from = custom.from ? midnight(new Date(`${custom.from}T00:00`)) : today;
      const to = custom.to ? new Date(midnight(new Date(`${custom.to}T00:00`)).getTime() + DAY) : tomorrow;
      return { from, to: to > from ? to : new Date(from.getTime() + DAY) };
    }
    default: return { from: today, to: tomorrow };
  }
}

const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastmonth', label: 'Last month' },
  { key: 'custom', label: 'Pick dates' },
];

/** The shop's day and its profit and loss: sales, cost, profit, expenses, payment split, best sellers. */
export default function ShopReports() {
  const biz = useBiz();
  const [params, setParams] = useSearchParams();
  const period = PERIODS.some((p) => p.key === params.get('period')) ? params.get('period') : 'today';
  const [custom, setCustom] = useState({ from: ymd(new Date(Date.now() - 6 * DAY)), to: ymd(new Date()) });
  const { from, to } = useMemo(() => rangeFor(period, custom), [period, custom]);
  const { data: settings } = useShopSettings(biz._id);
  const profile = shopProfile(settings?.shopKind);
  const { data: dash } = useQuery({ queryKey: ['qv-dashboard', biz._id], queryFn: () => shopApi(biz._id, '/dashboard'), enabled: period === 'today' });
  const { data: r, error, isLoading } = useQuery({
    queryKey: ['qv-report', biz._id, from.toISOString(), to.toISOString()],
    queryFn: () => shopApi(biz._id, `/reports${qs({ from: from.toISOString(), to: to.toISOString() })}`),
  });
  const csv = (items) => download(`/businesses/${biz._id}/inventory/reports/bills.csv${qs({ from: from.toISOString(), to: to.toISOString(), items: items ? 1 : undefined })}`, `${items ? 'items' : 'bills'}-${ymd(from)}-to-${ymd(new Date(to.getTime() - 1))}.csv`);
  const setPeriod = (k) => setParams((p) => { if (k !== 'today') p.set('period', k); else p.delete('period'); return p; }, { replace: true });

  const maxDay = Math.max(1, ...(r?.byDay ?? []).map((d) => d.paise));
  const vsYesterday = period === 'today' && dash ? dash.today.salesPaise - dash.yesterdaySalesPaise : null;

  return (
    <div className="qv-page">
      <PageHead kicker={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} title="Shop reports">
        <button type="button" className="btn-secondary" onClick={() => csv(false)}><DownloadIcon size={15} /> Bills (Excel)</button>
        <button type="button" className="btn-secondary" onClick={() => csv(true)}><DownloadIcon size={15} /> Items (Excel)</button>
        <Link to="/billing/new" className="btn qv-gold"><PlusIcon size={15} /> New sale</Link>
      </PageHead>
      <div className="qv-bills-tools">
        <Tabs tabs={PERIODS} value={period} onChange={setPeriod} label="Period" />
        {period === 'custom' && (
          <div className="qv-row">
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="From" />
            <span className="qv-muted">to</span>
            <input type="date" value={custom.to} min={custom.from} max={ymd(new Date())} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="To" />
          </div>
        )}
      </div>

      {error ? <Empty title="Could not load the report">{error.message}</Empty> : isLoading || !r ? <Loader label="Adding it up" /> : (
        <>
          <div className="card qv-stats">
            <Stat label="Sales" value={formatRupees(r.salesPaise)} sub={vsYesterday != null ? `${vsYesterday >= 0 ? '+' : '−'}${formatRupees(Math.abs(vsYesterday))} vs yesterday` : `${r.billCount} ${r.billCount === 1 ? 'bill' : 'bills'}`} />
            <Stat label="Bills" value={r.billCount} sub={r.billCount ? `${formatRupees(r.averageBillPaise)} average` : null} />
            <Stat label="Gross profit" value={formatRupees(r.grossProfitPaise)} tone={r.grossProfitPaise < 0 ? 'red' : 'green'} sub={r.uncostedSalesPaise > 0 ? `${formatRupees(r.uncostedSalesPaise)} of sales have no cost price` : 'sales − cost of goods'} />
            <Stat label="Expenses" value={formatRupees(r.expensesPaise)} sub={<Link to="/reports">Add on Money</Link>} />
            <Stat label="Net profit" value={formatRupees(r.netProfitPaise)} tone={r.netProfitPaise < 0 ? 'red' : 'green'} />
          </div>

          {period === 'today' && dash && (
            <div className="qv-tiles">
              {dash.toCollect && <Stat to="/billing/customers?filter=owes" label="To collect" value={formatRupees(dash.toCollect.paise)} tone={dash.toCollect.paise ? 'amber' : null} sub={`${dash.toCollect.count} ${dash.toCollect.count === 1 ? 'customer' : 'customers'}`} />}
              {dash.toPay && <Stat to="/billing/suppliers" label="To pay suppliers" value={formatRupees(dash.toPay.paise)} tone="amber" sub={`${dash.toPay.count} ${dash.toPay.count === 1 ? 'supplier' : 'suppliers'}`} />}
              <Stat to="/billing/stock?filter=low" label="Low or out of stock" value={dash.lowStock.count} tone={dash.lowStock.count ? 'red' : null} sub={dash.lowStock.items.slice(0, 3).map((p) => p.name).join(', ') || 'All good'} />
              {dash.expiry && <Stat to="/billing/stock/expiry" label="Expiry" value={`${dash.expiry.expired} expired`} tone={dash.expiry.expired ? 'red' : null} sub={`${dash.expiry.soon} expiring in 60 days`} />}
            </div>
          )}

          <div className="qv-item-grid">
            <div className="qv-col">
              <section className="card qv-section">
                <h2>Sales by day</h2>
                {r.byDay.length <= 1 ? (
                  <p className="qv-muted">{r.billCount ? `${r.billCount} ${r.billCount === 1 ? 'bill' : 'bills'} · ${formatRupees(r.salesPaise)}` : 'No sales in this time.'}</p>
                ) : (
                  <div className="qv-bars-chart" role="img" aria-label="Sales by day">
                    {r.byDay.map((d) => (
                      <div key={d.day} className="qv-bar" title={`${d.day}: ${formatRupees(d.paise)} · ${d.count} bills`}>
                        <span className="qv-bar-fill" style={{ height: `${Math.max(2, (d.paise / maxDay) * 100)}%` }} />
                        {r.byDay.length <= 14 && <small>{new Date(`${d.day}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>}
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="card qv-table-wrap">
                <h2 className="qv-table-title">Best sellers</h2>
                {!r.topProducts.length ? <p className="qv-muted qv-pad-x">Nothing sold yet.</p> : (
                  <table className="qv-table plain">
                    <thead><tr><th>{profile.item}</th><th className="n">Sold</th><th className="n">Sales</th><th className="n">Profit</th></tr></thead>
                    <tbody>
                      {r.topProducts.map((p) => (
                        <tr key={p.key}>
                          <td>{/^[a-f0-9]{24}$/.test(p.key) ? <Link to={`/billing/stock/${p.key}`}>{p.name}</Link> : p.name}</td>
                          <td className="n">{qtyLabel(p.qty, p.unit)}</td>
                          <td className="n b">{formatRupees(p.salesPaise)}</td>
                          <td className={`n ${p.profitPaise < 0 ? 't-red' : ''}`}>{p.profitPaise != null ? formatRupees(p.profitPaise) : <span className="qv-muted">no cost</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
            <aside className="qv-col">
              <section className="card qv-section">
                <h2>Money in</h2>
                {Object.entries(r.byMode).filter(([, p]) => p > 0).map(([m, p]) => (
                  <div key={m} className="qv-bline"><span>{m === 'credit' ? 'On credit (not paid yet)' : MODE_LABEL[m]}</span><b>{formatRupees(p)}</b></div>
                ))}
                {r.collectedPaise > 0 && <div className="qv-bline"><span>Dues collected</span><b className="t-green">{formatRupees(r.collectedPaise)}</b></div>}
                {r.returnsPaise > 0 && <div className="qv-bline"><span>Returns</span><b>−{formatRupees(r.returnsPaise)}</b></div>}
                {r.discountPaise > 0 && <div className="qv-bline"><span>Discounts given</span><b>{formatRupees(r.discountPaise)}</b></div>}
                {!r.billCount && !r.collectedPaise && <p className="qv-muted">No money in yet.</p>}
              </section>
              <section className="card qv-section">
                <h2>Profit and loss</h2>
                <div className="qv-bline"><span>Sales</span><b>{formatRupees(r.salesPaise)}</b></div>
                <div className="qv-bline"><span>Cost of goods sold</span><b>−{formatRupees(r.cogsPaise)}</b></div>
                <div className="qv-bline total"><span>Gross profit</span><b>{formatRupees(r.grossProfitPaise)}</b></div>
                {r.expensesByCategory.map((x) => <div key={x.category} className="qv-bline"><span>{x.category}</span><b>−{formatRupees(x.paise)}</b></div>)}
                <div className="qv-bline total"><span>Net profit</span><b className={r.netProfitPaise < 0 ? 't-red' : 't-green'}>{formatRupees(r.netProfitPaise)}</b></div>
                {r.uncostedSalesPaise > 0 && <p className="qv-muted qv-small">Profit counts only {profile.items} with a cost price. Add cost prices on Stock in or the {profile.item}’s page.</p>}
              </section>
              {period === 'today' && dash?.recentBills?.length > 0 && (
                <section className="card qv-section">
                  <h2>Latest bills</h2>
                  {dash.recentBills.map((b) => (
                    <Link key={b.id} to={`/billing/bills/${b.id}`} className="qv-bline link">
                      <span>{b.billNo}<small>{b.customerName || 'Walk-in'} · {formatWhen(b.soldAt)}</small></span>
                      <b>{formatRupees(b.totalPaise)}</b>
                    </Link>
                  ))}
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
