import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { download } from '../../api.js';
import { Loader, FileSpreadsheetIcon, CalendarIcon, BarChartIcon, TrendingUpIcon, TrendingDownIcon, AlertCircleIcon, PlusIcon, WalletIcon, UtensilsIcon, BoxIcon } from '../../ui.jsx';
import { shopApi, qs, qtyLabel, MODE_LABEL, shopProfile, cap } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, Chips, Empty, takesDues } from '../../billing/parts.jsx';
import ExpenseButton from '../../billing/ExpenseButton.jsx';
import '../../billing/billing.css';
import '../../billing/reports.css';

const DAY = 86400000;
const MAX_YEARS = 10;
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
      const to = custom.to ? new Date(midnight(new Date(`${custom.to}T00:00`)).getTime() + DAY) : tomorrow;
      // Ten years at most. Also covers a year that is still being typed (0002, 0020…).
      const oldest = new Date(to.getFullYear() - MAX_YEARS, to.getMonth(), to.getDate());
      const picked = custom.from ? midnight(new Date(`${custom.from}T00:00`)) : today;
      const from = picked < oldest ? oldest : picked;
      return { from, to: to > from ? to : new Date(from.getTime() + DAY) };
    }
    default: return { from: today, to: tomorrow };
  }
}

/** Whole rupees: a report is read at a glance, the paise are on the bills. */
const rs = (paise) => `${paise < 0 ? '−' : ''}₹${Math.round(Math.abs(paise || 0) / 100).toLocaleString('en-IN')}`;

const PERIODS = [
  { key: 'today', label: <><CalendarIcon size={16} /> Today</> },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastmonth', label: 'Last month' },
  { key: 'custom', label: <><CalendarIcon size={16} /> Pick dates</> },
];

const line = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const CoinsIcon = ({ size }) => <svg {...line} width={size} height={size}><ellipse cx="10" cy="5.5" rx="7" ry="2.8" /><path d="M3 5.5v12c0 1.500 3.100 2.800 7 2.800M17 5.500V9M3 9.500c0 1.500 3.100 2.800 7 2.800M3 13.500c0 1.500 3.100 2.800 7 2.800" /><ellipse cx="16.500" cy="13" rx="5" ry="2.200" /><path d="M11.500 13v6c0 1.200 2.200 2.200 5 2.200s5-1 5-2.200v-6M11.500 16c0 1.200 2.200 2.200 5 2.200s5-1 5-2.200" /></svg>;
const TrophyIcon = ({ size }) => <svg {...line} width={size} height={size}><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 14v4M8 21h8M9.500 21c0-2 1-3 2.500-3s2.500 1 2.500 3" /></svg>;
const ScalesIcon = ({ size }) => <svg {...line} width={size} height={size}><path d="M12 3v18M7 21h10M4 6h16M6 6l-3.500 8h7zM18 6l-3.500 8h7zM2.500 14a3.500 2.500 0 0 0 7 0M14.500 14a3.500 2.500 0 0 0 7 0" /></svg>;

const Figure = ({ icon: Icon, tone = '', label, value, sub, children }) => (
  <div className={`rpt-fig ${tone}`}>
    <span className="rpt-ico"><Icon size={24} /></span>
    <div className="rpt-num"><small>{label}</small><strong className={value < 0 ? 'bad' : ''}>{rs(value)}</strong>{sub && <span>{sub}</span>}</div>
    {children}
  </div>
);
const Head = ({ icon: Icon, note, children }) => <div className="rpt-h"><Icon size={20} /><h2>{children}</h2>{note && <span>{note}</span>}</div>;
const Line = ({ label, cls = '', children }) => <div className={`rpt-line ${cls}`}><span>{label}</span><b>{children}</b></div>;

/** Round steps for the side of the chart, with some room above the best day. */
function ticksFor(max) {
  const raw = (max * 1.1) / 5;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find((m) => m * ten >= raw) * ten);
  return Array.from({ length: Math.ceil((max * 1.1) / step) + 1 }, (_, i) => i * step);
}

/** A smooth line through the points that never dips below or rises above them (monotone cubic). */
function smooth(pts) {
  const slope = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]));
  const m = pts.map((_, i) => {
    if (i === 0) return slope[0] ?? 0;
    if (i === pts.length - 1) return slope[i - 1];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return pts.map(([x, y], i) => {
    if (!i) return `M${x},${y}`;
    const [px, py] = pts[i - 1];
    const h = (x - px) / 3;
    return `C${px + h},${py + m[i - 1] * h} ${x - h},${y - m[i] * h} ${x},${y}`;
  }).join('');
}

const dayLabel = (d) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const monthLabel = (d) => d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

/** Days added up into months, for periods too long to show day by day. */
function byMonth(days) {
  const months = new Map();
  for (const d of days) {
    const key = d.day.slice(0, 7);
    const m = months.get(key) ?? { day: `${key}-01`, paise: 0, count: 0 };
    m.paise += d.paise;
    m.count += d.count;
    months.set(key, m);
  }
  return [...months.values()];
}

/** Sales per day (per month over about three months) as a line. The best one carries its amount; the others show theirs on hover or tap. */
function TrendChart({ byDay }) {
  const [at, setAt] = useState(null);
  const monthly = byDay.length > 92;
  const label = monthly ? monthLabel : dayLabel;
  const days = (monthly ? byMonth(byDay) : byDay).map((d) => ({ ...d, date: new Date(`${d.day}T00:00`) })); // the server sends every day, also the empty ones
  const max = Math.max(...days.map((d) => d.paise));
  if (!(max > 0)) return <p className="qv-muted qv-pad">No sales in these days.</p>;
  const n = days.length;
  const ticks = ticksFor(max / 100);
  const top = ticks[ticks.length - 1] * 100;
  const pts = days.map((d, i) => [((i + 0.5) / n) * 100, 100 - (Math.max(0, d.paise) / top) * 100]);
  const path = smooth(pts);
  const shown = at != null && at < n ? at : days.findIndex((d) => d.paise === max);
  const every = Math.ceil(n / 7);
  const [x, y] = pts[shown];
  const d = days[shown];
  return (
    <>
      <div className="rpt-chart" aria-hidden="true" onMouseLeave={() => setAt(null)}>
        {ticks.map((t) => <div key={t} className="rpt-tick" style={{ bottom: `${((t * 100) / top) * 100}%` }}><span>{t.toLocaleString('en-IN')}</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs><linearGradient id="rpt-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--primary)" stopOpacity="0.3" /><stop offset="1" stopColor="var(--primary)" stopOpacity="0.04" /></linearGradient></defs>
          <path d={`${path}L${pts[n - 1][0]},100L${pts[0][0]},100Z`} fill="url(#rpt-fade)" />
          <path className="line" d={path} />
        </svg>
        {days.map((v, i) => (
          <div key={v.day} className={`rpt-day${i === shown ? ' on' : ''}`} style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%`, '--y': `${pts[i][1]}%` }} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}>
            {(n <= 16 || i === shown) && <span className="rpt-dot" />}
            {i % every === 0 && <em className={monthly && (i / every) % 2 ? 'alt' : undefined}>{label(v.date)}</em>}
          </div>
        ))}
        <div className="rpt-tip" style={{ left: `${x}%`, top: `calc(${y}% - 14px)`, transform: `translate(-${x}%, -100%)` }}>{label(d.date)}{at != null && `, ${d.count} ${d.count === 1 ? 'bill' : 'bills'}`}<b>{rs(d.paise)}</b></div>
      </div>
      <table className="qv-sr"><caption>{monthly ? 'Sales by month' : 'Sales by day'}</caption><tbody>{days.filter((v) => v.count).map((v) => <tr key={v.day}><th scope="row">{label(v.date)}</th><td>{rs(v.paise)}</td><td>{v.count} bills</td></tr>)}</tbody></table>
    </>
  );
}

/** The shop's day and its profit and loss: sales, cost, profit, expenses, payment split, best sellers. */
export default function ShopReports() {
  const biz = useBiz();
  const dues = takesDues(biz);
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
  const oneDay = to - from <= DAY;
  // One day has no trend of its own: show the week that ends with it.
  const weekFrom = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 6);
  const { data: week } = useQuery({
    queryKey: ['qv-report', biz._id, weekFrom.toISOString(), to.toISOString()],
    queryFn: () => shopApi(biz._id, `/reports${qs({ from: weekFrom.toISOString(), to: to.toISOString() })}`),
    enabled: oneDay,
  });
  const trend = oneDay ? week?.byDay : r?.byDay;
  const { data: products } = useShopProducts(biz._id);
  const photos = useMemo(() => new Map((products ?? []).map((p) => [p.id, p.imageUrl])), [products]);
  const csv = (items) => download(`/businesses/${biz._id}/inventory/reports/bills.csv${qs({ from: from.toISOString(), to: to.toISOString(), items: items ? 1 : undefined })}`, `${items ? 'items' : 'bills'}-${ymd(from)}-to-${ymd(new Date(to.getTime() - 1))}.csv`);
  const setPeriod = (k) => setParams((p) => { if (k !== 'today') p.set('period', k); else p.delete('period'); return p; }, { replace: true });

  const lastDay = new Date(to.getTime() - 1);
  const full = (d) => (from.getFullYear() === new Date().getFullYear() ? dayLabel(d) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }));
  const when = oneDay ? full(from) : `${full(from)} to ${full(lastDay)}`;
  // Today against yesterday (or a picked day against the one before it).
  const before = oneDay && week?.byDay.length > 1 ? week.byDay[week.byDay.length - 2].paise : 0;
  const diff = r && before > 0 ? r.salesPaise - before : 0;
  const noCost = (r?.topProducts ?? []).filter((p, i, all) => all.findIndex((x) => x.key === p.key && x.profitPaise == null) === i && /^[a-f0-9]{24}$/.test(p.key));
  const PicIcon = profile.menu ? UtensilsIcon : BoxIcon;

  // Things waiting to be done now; a line shows only when there is something to do.
  const people = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const todo = period !== 'today' || !dash ? [] : [
    dues && dash.toCollect?.paise > 0 && { to: '/billing/customers?filter=owes', label: 'To collect', sub: people(dash.toCollect.count, 'customer'), value: rs(dash.toCollect.paise) },
    dash.toPay?.paise > 0 && { to: '/billing/suppliers', label: 'To pay suppliers', sub: people(dash.toPay.count, 'supplier'), value: rs(dash.toPay.paise) },
    dash.lowStock.count > 0 && { to: '/billing/stock?filter=low', label: 'Low or out of stock', sub: dash.lowStock.items.slice(0, 3).map((p) => p.name).join(', '), value: dash.lowStock.count },
    dash.expiry?.expired + dash.expiry?.soon > 0 && { to: '/billing/stock/expiry', label: 'Expired', sub: `${dash.expiry.soon} more within 60 days`, value: dash.expiry.expired },
  ].filter(Boolean);

  return (
    <div className="qv-page rpt">
      <header className="rpt-head">
        <span className="rpt-badge"><BarChartIcon size={30} strokeWidth="4" /></span>
        <div className="rpt-title">
          <h1>Shop Reports</h1>
          <p>See how much you sold and how much you earned</p>
        </div>
        <div className="rpt-actions">
          <button type="button" className="btn-secondary" onClick={() => csv(false)}><FileSpreadsheetIcon size={17} /> Bills in Excel</button>
          <button type="button" className="btn-secondary" onClick={() => csv(true)}><FileSpreadsheetIcon size={17} /> Items in Excel</button>
        </div>
      </header>
      <div className="qv-bills-tools">
        <Chips tabs={PERIODS} value={period} onChange={setPeriod} label="Period" />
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
          <div className="rpt-cards">
            <Figure icon={CoinsIcon} label="Total sale" value={r.salesPaise} sub={!r.billCount ? 'No bills yet' : `${r.billCount} ${r.billCount === 1 ? 'bill' : 'bills'}`}>
              {diff !== 0 && (
                <span className={`rpt-vs${diff < 0 ? ' down' : ''}`}>{diff < 0 ? <TrendingDownIcon size={16} /> : <TrendingUpIcon size={16} />}{rs(Math.abs(diff))} {diff < 0 ? 'less' : 'more'} than {period === 'today' ? 'yesterday' : 'the day before'}</span>
              )}
            </Figure>
            <Figure icon={WalletIcon} tone="spent" label="Money spent" value={r.cogsPaise + (r.damagedPaise ?? 0) + r.expensesPaise} sub={r.expensesPaise > 0 || r.damagedPaise > 0 ? [`${cap(profile.items)} ${rs(r.cogsPaise)}`, r.damagedPaise > 0 && `broken ${rs(r.damagedPaise)}`, r.expensesPaise > 0 && `other expenses ${rs(r.expensesPaise)}`].filter(Boolean).join(' + ') : r.cogsPaise === 0 && r.uncostedSalesPaise > 0 ? 'Cost price not added yet' : `To make or buy the ${profile.items}`} />
            <Figure icon={r.netProfitPaise < 0 ? TrendingDownIcon : TrendingUpIcon} tone={r.netProfitPaise < 0 ? 'loss' : 'green'} label={r.netProfitPaise < 0 ? 'Your loss' : 'Your profit'} value={Math.abs(r.netProfitPaise)} sub={r.uncostedSalesPaise > 0 ? `${rs(r.uncostedSalesPaise)} of sale not counted` : 'What you earned'} />
          </div>

          <div className="rpt-grid">
            <div className="rpt-col">
              <section className="rpt-card">
                <Head icon={BarChartIcon} note={oneDay ? `7 days to ${when}` : when}>{trend?.length > 92 ? 'Sale of each month' : 'Sale of each day'}</Head>
                {trend ? <TrendChart byDay={trend} /> : <Loader label="Adding it up" />}
              </section>

              <section className="rpt-card">
                <Head icon={TrophyIcon}>Most sold</Head>
                {!r.topProducts.length ? <p className="qv-muted">Nothing sold yet.</p> : (
                  <table className="rpt-best">
                    <thead><tr><th className="rank">#</th><th>{cap(profile.item)}</th><th className="n">Sold</th><th className="n">Sale</th><th className="n">Profit</th></tr></thead>
                    <tbody>
                      {r.topProducts.map((p, i) => {
                        const link = /^[a-f0-9]{24}$/.test(p.key) ? `/billing/stock/${p.key}` : null;
                        const photo = photos.get(p.key);
                        return (
                          <tr key={`${p.key} ${p.unit}`}>
                            <td className="rank"><span>{i + 1}</span></td>
                            <td><div className="rpt-dish">{photo ? <img className="rpt-pic" src={photo} alt="" loading="lazy" /> : <span className="rpt-pic"><PicIcon size={17} /></span>}{link ? <Link to={link}>{p.name}</Link> : p.name}</div></td>
                            <td className="n">{qtyLabel(p.qty, p.unit)}</td>
                            <td className="n">{rs(p.salesPaise)}</td>
                            <td className={`n ${p.profitPaise < 0 ? 'bad' : p.profitPaise > 0 ? 'good' : ''}`}>{p.profitPaise != null ? rs(p.profitPaise) : link ? <Link to={link} className="rpt-addcost">Add cost</Link> : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>
            </div>

            <aside className="rpt-col">
              <section className="rpt-card">
                <Head icon={ScalesIcon}>How profit is counted</Head>
                <Line label="Total sale">{rs(r.salesPaise)}</Line>
                <Line label={`Cost of ${profile.items}`}>{r.cogsPaise ? `−${rs(r.cogsPaise)}` : rs(0)}</Line>
                {r.damagedPaise > 0 && <Line label="Broken / damaged">−{rs(r.damagedPaise)}</Line>}
                {r.expensesByCategory.map((x) => <Line key={x.category} label={cap(x.category)}>−{rs(x.paise)}</Line>)}
                <Line label={r.netProfitPaise < 0 ? 'Your loss' : 'Your profit'} cls={`profit${r.netProfitPaise < 0 ? ' loss' : ''}`}>{rs(r.netProfitPaise)}</Line>
                {/* a bill keeps the cost price from the day it was made, so adding one now helps the next sales only */}
                {r.uncostedSalesPaise > 0 && (
                  <div className="rpt-note">
                    <AlertCircleIcon size={18} />
                    <div>
                      Cost price is what you pay to make or buy the {profile.item}. Add it, and your next sales will show the full profit.
                      {noCost.length > 0 && <div className="rpt-fix">{noCost.slice(0, 3).map((p) => <Link key={p.key} to={`/billing/stock/${p.key}/edit`}>Add cost of {p.name}</Link>)}</div>}
                    </div>
                  </div>
                )}
                <ExpenseButton className="btn-secondary rpt-expense"><PlusIcon size={16} /> Add expense</ExpenseButton>
              </section>
              {r.damagedItems?.length > 0 && (
                <section className="rpt-card">
                  <Head icon={AlertCircleIcon}>Broken / damaged</Head>
                  {r.damagedItems.map((x) => <Line key={`${x.key} ${x.unit}`} label={`${x.name} · ${qtyLabel(x.qty, x.unit)}`}>{x.lossPaise != null ? `−${rs(x.lossPaise)}` : 'No cost price'}</Line>)}
                </section>
              )}
              {/* a restaurant isn't asked how the customer paid, so only its returns and discounts are left to show */}
              {(profile.menu ? r.returnsPaise > 0 || r.discountPaise > 0 : r.billCount > 0 || r.collectedPaise > 0) && (
                <section className="rpt-card">
                  <Head icon={WalletIcon}>{profile.menu ? 'Returns and discounts' : 'How customers paid'}</Head>
                  {!profile.menu && Object.entries(r.byMode).filter(([m, p]) => p > 0 && (dues || m !== 'credit')).map(([m, p]) => (
                    <Line key={m} cls="fill" label={m === 'credit' ? 'Udhaar given' : MODE_LABEL[m]}>{rs(p)}</Line>
                  ))}
                  {dues && r.collectedPaise > 0 && <Line cls="fill" label="Udhaar collected">{rs(r.collectedPaise)}</Line>}
                  {r.returnsPaise > 0 && <Line cls="fill" label="Given back for returns">{rs(r.returnsPaise)}</Line>}
                  {r.discountPaise > 0 && <Line cls="fill" label="Discounts given">{rs(r.discountPaise)}</Line>}
                </section>
              )}
              {todo.length > 0 && (
                <section className="rpt-card">
                  <Head icon={AlertCircleIcon}>To look at</Head>
                  {todo.map((t, i) => <Link key={t.to} to={t.to} className={`rpt-line${i === todo.length - 1 ? ' last' : ''}`}><span>{t.label}{t.sub && <small>{t.sub}</small>}</span><b>{t.value}</b></Link>)}
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
