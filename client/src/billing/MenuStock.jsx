import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '../toast.jsx';
import { PlusIcon, SearchIcon, XIcon, Loader, TruckIcon, TagIcon, PrinterIcon, ClockIcon, EditIcon, TrashIcon, AlertIcon } from '../ui.jsx';
import { shopApi, formatRupees, qtyLabel, searchProducts, isService, isOut, neverStocked, stockState, soldBothWays, parseRupeesInput, orderSections } from './lib.js';
import { Chips, Empty } from './parts.jsx';
import './menu-stock.css';

const needsStock = (p) => isOut(p) || stockState(p)?.tone === 'amber';
const sectionOf = (p) => p.category || 'Other';
const rupees = (paise) => paise / 100;

/** What a dish is sold as, smallest first: Quarter, Half, Full, then 1 kg. key says which saved price it is. */
function pricesOf(p) {
  const packs = [...(p.packs ?? [])].sort((a, b) => a.pricePaise - b.pricePaise).map((k) => ({ key: `pack:${k.name}`, label: k.name, paise: k.pricePaise }));
  const plates = isService(p) && p.unit === 'pcs' && packs.length > 0;
  const own = { key: 'own', label: p.unit !== 'pcs' ? `1 ${p.unit}` : plates ? 'Full' : packs.length || soldBothWays(p) ? '1 piece' : '', paise: p.pricePaise };
  return [...(plates ? [...packs, own] : [own, ...packs]), ...(soldBothWays(p) ? [{ key: 'kg', label: '1 kg', paise: p.kgPricePaise }] : [])];
}
/** The same item with one price changed. */
const withPrice = (p, key, paise) => (key === 'own' ? { ...p, pricePaise: paise }
  : key === 'kg' ? { ...p, kgPricePaise: paise }
    : { ...p, packs: p.packs.map((k) => (`pack:${k.name}` === key ? { ...k, pricePaise: paise } : k)) });

const ICONS = [
  [/sweet|dessert|mithai|ice ?cream/i, <><circle cx="8" cy="13" r="3.4" /><circle cx="16" cy="13" r="3.4" /><path d="M8.7 7.5a3.4 3.4 0 0 1 6.6 0M3 20h18" /></>],
  [/drink|juice|tea|coffee|beverage|shake|lassi/i, <path d="M6 8h12l-1.4 12H7.4zM5 8h14M13 8l1.500-5H17" />],
  [/rice|bread|roti|naan|biryani|soup/i, <path d="M3 12h18a9 9 0 0 1-6 8H9a9 9 0 0 1-6-8zM6 12a6 6 0 0 1 12 0" />],
  [/./, <path d="M3 17h18M5 17a7 7 0 0 1 14 0M12 10V7M10.500 7h3M6 20h12" />],
];
function SectionIcon({ name }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS.find(([r]) => r.test(name))[1]}</svg>;
}

function Marked({ text, q }) {
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

/** The jobs done less often. */
function More({ children }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="mst-more" ref={box}>
      <button type="button" className="btn-secondary" aria-expanded={open} onClick={() => setOpen(!open)}>More</button>
      {open && <div className="mst-menu">{children}</div>}
    </div>
  );
}

/** A price or a count being typed in the row. Enter saves, Tab saves and goes to the next price, Escape closes. */
function TypeBox({ label, start, name, action, onSave, onNext, onClose, valueRef }) {
  const [value, setValue] = useState(start);
  const input = useRef(null);
  valueRef.current = value === start ? null : value; // only a changed value is worth saving when another box opens
  useEffect(() => { input.current.select(); input.current.scrollIntoView({ block: 'nearest' }); }, []);
  const onKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); onSave(value); }
    else if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    else if (e.key === 'Tab' && onNext) { e.preventDefault(); onNext(value, e.shiftKey ? -1 : 1); }
  };
  return (
    <div className="mst-price typing">
      <span>{label}</span>
      <input ref={input} autoFocus value={value} inputMode="decimal" maxLength={9} aria-label={name} onKeyDown={onKeyDown} onChange={(e) => { setValue(e.target.value); toast.clearErrors(); }} />
      <button type="button" onClick={() => onSave(value)}>{action}</button>
    </div>
  );
}

function Profit({ p, manage }) {
  const plates = isService(p) && p.unit === 'pcs' && p.packs?.length > 0;
  const kg = soldBothWays(p) && p.kgCostPaise != null;
  const per = p.unit === 'pcs' ? '' : ` / ${p.unit}`;
  const lines = [
    p.costPaise != null && { left: p.pricePaise - p.costPaise, after: plates ? ' on full' : per, cost: formatRupees(p.costPaise) + per },
    kg && { left: p.kgPricePaise - p.kgCostPaise, after: ' / kg', cost: `${formatRupees(p.kgCostPaise)} / kg` },
  ].filter(Boolean);
  if (!lines.length) return <div className="mst-profit">{manage && <Link to={`/billing/stock/${p.id}/edit`}>Add cost</Link>}</div>;
  return (
    <div className="mst-profit">
      <b>{lines.map((l, i) => <span key={l.after} className={l.left <= 0 ? 'bad' : undefined}>{i > 0 && ', '}{l.left < 0 && '−'}{formatRupees(Math.abs(l.left))}{l.after}</span>)}</b>
      <small>Cost {lines.map((l) => l.cost).join(', ')}</small>
    </div>
  );
}

/**
 * Stock for a restaurant: the menu by section. Prices and the count of packed items change right in the list;
 * the rest of a dish is on its edit page.
 */
export default function MenuStock({ biz, settings, profile, products, error, isLoading, manage, owner, onRemove }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null); // { id, key } of the box being typed in; key is a price's, or 'stock'
  const typed = useRef(null);
  const search = useRef(null);
  const jobs = useRef(Promise.resolve());
  const waiting = useRef(0);
  const listKey = ['qv-products', biz._id];

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select') || document.querySelector('.modal-overlay')) return;
      e.preventDefault();
      search.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const all = products ?? [];
  const sections = orderSections([...new Set(all.map(sectionOf))].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b)), settings?.sectionOrder);
  const picked = sections.includes(params.get('category')) ? params.get('category') : null;
  const pick = (c) => { setOpen(null); setParams((p) => { if (c) p.set('category', c); else p.delete('category'); return p; }, { replace: true }); };
  const text = q.trim();
  const found = (text ? searchProducts(all, text, 2000) : [...all].sort((a, b) => a.name.localeCompare(b.name))).filter((p) => !picked || sectionOf(p) === picked);
  const groups = sections.map((s) => [s, found.filter((p) => sectionOf(p) === s)]).filter(([, list]) => list.length);
  const low = all.filter(needsStock);
  const hasPhotos = all.some((p) => p.imageUrl);

  const change = (id, fn) => queryClient.setQueryData(listKey, (list) => list?.map((p) => (p.id === id ? fn(p) : p)));
  /** The list changes at once; saves go one after another, because two at a time on one dish could undo each other. */
  const queue = (p, show, send, done) => {
    // a list still on its way would put the old price back
    void queryClient.cancelQueries({ queryKey: listKey });
    change(p.id, show);
    waiting.current += 1;
    jobs.current = jobs.current.then(async () => {
      try { await send(); done(); } catch (e) { toast.error(`${p.name} was not saved. ${e.message}`); }
      waiting.current -= 1;
      if (waiting.current) return;
      for (const key of ['qv-products', 'qv-product', 'qv-summary']) queryClient.invalidateQueries({ queryKey: [key, biz._id] });
    });
  };
  const savePrice = (p, { key, label }, paise, before) => queue(p, (x) => withPrice(x, key, paise), () => (key === 'kg'
    ? shopApi(biz._id, `/products/${p.id}`, { method: 'PATCH', body: { kgPriceRupees: rupees(paise) } })
    : shopApi(biz._id, '/products/rates', { method: 'POST', body: { items: [{ id: p.id, ...(key === 'own' ? { priceRupees: rupees(paise) } : { packs: [{ name: key.slice(5), priceRupees: rupees(paise) }] }) }] } })),
  () => (before == null ? toast('Old price is back.')
    : toast.undo(`${p.name}${label ? `, ${label.toLowerCase()}` : ''} is now ${formatRupees(paise)}.`, () => savePrice(p, { key, label }, before, null))));
  const addStock = (p, n, undoing) => queue(p, (x) => ({ ...x, stockQty: Math.round((x.stockQty + n) * 1000) / 1000, neverStocked: false }),
    () => shopApi(biz._id, `/products/${p.id}/stock`, { method: 'POST', body: undoing ? { delta: n, reason: 'correction', note: 'Undone on Stock' } : { delta: n, reason: 'stock_in' } }),
    () => (undoing ? toast('Old count is back.') : toast.undo(`${qtyLabel(n, p.unit)} added to ${p.name}.`, () => addStock(p, -n, true))));

  /** Saves what is typed in the open box. False, with a message, when it isn't a number. */
  const save = (value) => {
    const p = all.find((x) => x.id === open.id);
    const n = parseRupeesInput(value);
    if (open.key === 'stock') {
      if (!(n > 0) || (p.unit === 'pcs' && !Number.isInteger(n))) { toast.error(p.unit === 'pcs' ? 'Type how many came, as a whole number.' : 'Type how much came.'); return false; }
      addStock(p, n);
    } else {
      if (!(n > 0)) { toast.error('Type the price as a number.'); return false; }
      const price = pricesOf(p).find((x) => x.key === open.key);
      const paise = Math.round(n * 100);
      if (paise !== price.paise) savePrice(p, price, paise, price.paise);
    }
    setOpen(null);
    return true;
  };
  /** Opens a box; a price typed in the one before it is saved first. */
  const openBox = (next) => { if (!open || typed.current == null || save(typed.current)) { typed.current = null; setOpen(next); } };
  const goNext = (value, by) => {
    const list = groups.flatMap(([, g]) => g.flatMap((p) => pricesOf(p).map(({ key }) => ({ id: p.id, key }))));
    const next = list[list.findIndex((x) => x.id === open.id && x.key === open.key) + by];
    if (save(value) && next) setOpen(next);
  };
  const stockUp = (p) => { setQ(''); if (picked && picked !== sectionOf(p)) pick(null); openBox({ id: p.id, key: 'stock' }); };

  const newDish = (extra) => `/billing/stock/new${extra ? `?${new URLSearchParams(extra)}` : ''}`;
  const isOpen = (p, key) => open?.id === p.id && open.key === key;
  const batches = settings?.batchesEnabled || all.some((p) => p.tracksBatches);
  const [firstLow] = low.filter((p) => !p.tracksBatches);

  return (
    <div className="qv-page mst">
      <div className="mst-head">
        <h1>Stock</h1>
        {all.length > 0 && <p>{all.length} {all.length === 1 ? profile.item : profile.items}</p>}
        <More>
          <Link to="/billing/stock/in"><TruckIcon size={16} /><span>Stock in<small>Add bottles and packets that came</small></span></Link>
          {profile.rates && manage && <Link to="/billing/stock/rates"><TagIcon size={16} /><span>Today’s rates</span></Link>}
          {batches && <Link to="/billing/stock/expiry"><ClockIcon size={16} /><span>Expiry</span></Link>}
          <Link to="/billing/stock/labels"><PrinterIcon size={16} /><span>Labels<small>Print barcode stickers</small></span></Link>
        </More>
        <Link to={newDish()} className="btn"><PlusIcon size={15} /> Add {profile.item}</Link>
      </div>

      {error ? (
        <Empty title="Could not load stock">{error.message}</Empty>
      ) : isLoading ? (
        <Loader label="Loading stock" />
      ) : !all.length ? (
        <Empty title={`No ${profile.items} yet`} action={<Link to={newDish()} className="btn">Add the first {profile.item}</Link>}>{profile.tip}</Empty>
      ) : (
        <>
          <div className="mst-tools">
            <label className="qv-search small">
              <SearchIcon size={16} />
              <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); }} onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }} placeholder={`Search a ${profile.item}`} aria-label={`Search a ${profile.item}`} />
              {q ? <button type="button" className="qv-clear" aria-label="Clear search" onClick={() => { setQ(''); search.current?.focus(); }}><XIcon size={15} /></button> : <kbd title="Press / to search">/</kbd>}
            </label>
            {sections.length > 1 && <Chips label="Sections" value={picked} onChange={pick} tabs={[{ key: null, label: 'All', count: all.length }, ...sections.map((s) => ({ key: s, label: s, count: all.filter((p) => sectionOf(p) === s).length }))]} />}
          </div>

          {low.length > 0 && (
            <div className="mst-low">
              <AlertIcon size={18} />
              <p><b>Running low:</b> {low.slice(0, 3).map((p) => `${p.name}, ${isOut(p) ? 'none left' : `${qtyLabel(p.stockQty, p.unit)} left`}`).join('; ')}{low.length > 3 && `; and ${low.length - 3} more`}</p>
              {manage && (firstLow
                ? <button type="button" onClick={() => stockUp(firstLow)}>Add stock</button>
                : <Link to="/billing/stock/in">Stock in</Link>)}
            </div>
          )}

          {!groups.length ? (
            <div className="mst-card mst-none">
              <b>No {profile.item} called “{text}”{picked && ` in ${picked}`}</b>
              <p>Check the spelling, or add it to your menu.</p>
              <Link to={newDish({ ...(/^\d{8,14}$/.test(text) ? { barcode: text } : { name: text }), ...(picked && picked !== 'Other' ? { category: picked } : {}) })} className="btn"><PlusIcon size={15} /> <span>Add “{text}”</span></Link>
            </div>
          ) : groups.map(([section, list]) => (
            <section key={section} className="mst-card" aria-label={section}>
              <header>
                <span className="mst-icon"><SectionIcon name={section} /></span>
                <h2>{section}</h2>
                <span className="mst-count">{list.length}</span>
                <span className="mst-profit-head">Profit</span>
                <Link to={newDish(section === 'Other' ? null : { category: section })} aria-label={`Add to ${section}`} title={`Add to ${section}`}><PlusIcon size={14} /> Add</Link>
              </header>
              {list.map((p) => {
                const st = isService(p) ? null : stockState(p);
                const count = st?.tone === 'amber' ? `${qtyLabel(p.stockQty, p.unit)} left` : st ? st.text : `${qtyLabel(p.stockQty, p.unit)} in stock`;
                const detail = [p.brand, profile.lineDetail(p), settings?.wholesaleEnabled && p.wholesalePricePaise != null && `${settings.wholesaleLabel} ${formatRupees(p.wholesalePricePaise)}`].filter(Boolean).join(', ');
                const tone = needsStock(p) ? ' low' : '';
                return (
                  <div key={p.id} className="mst-row">
                    <div className="mst-name">
                      {hasPhotos && (p.imageUrl ? <img className="qv-thumb" src={p.imageUrl} alt="" loading="lazy" /> : <span className="qv-thumb" />)}
                      <div>
                        <Link to={`/billing/stock/${p.id}`}><Marked text={p.name} q={text} /></Link>
                        {detail && <small>{detail}</small>}
                      </div>
                      {!isService(p) && (isOpen(p, 'stock')
                        ? <TypeBox label="Came in" start="" name={`How many ${p.name} came`} action="Add" valueRef={typed} onSave={save} onClose={() => setOpen(null)} />
                        : !manage ? <span className={`mst-left${tone}`}>{count}</span>
                          : p.tracksBatches ? <Link className={`mst-left${tone}`} to={`/billing/stock/${p.id}`}>{count}</Link>
                            : <button type="button" className={`mst-left${tone}`} title="Add stock" aria-label={`${count}. Add stock of ${p.name}`} onClick={() => openBox({ id: p.id, key: 'stock' })}>{count}<PlusIcon size={13} /></button>)}
                    </div>
                    <div className="mst-prices">
                      {pricesOf(p).map(({ key, label, paise }) => {
                        const inside = <>{label && <span>{label}</span>}<b>{formatRupees(paise)}</b></>;
                        if (!manage) return <div key={key} className="mst-price">{inside}</div>;
                        return isOpen(p, key)
                          ? <TypeBox key={key} label={`${label ? `${label} ` : ''}₹`} start={String(rupees(paise))} name={`New price of ${p.name}${label ? `, ${label}` : ''}`} action="Save" valueRef={typed} onSave={save} onNext={goNext} onClose={() => setOpen(null)} />
                          : <button key={key} type="button" className="mst-price" title="Change the price" onClick={() => openBox({ id: p.id, key })}>{inside}</button>;
                      })}
                    </div>
                    <Profit p={p} manage={manage} />
                    {manage && (
                      <div className="mst-do">
                        <Link to={`/billing/stock/${p.id}/edit`} aria-label={`Edit ${p.name}`} title="Edit"><EditIcon size={16} /></Link>
                        {owner && <button type="button" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => onRemove(p)}><TrashIcon size={16} /></button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
          {manage && groups.length > 0 && <p className="qv-foot">Tap a price to change it.<span className="mst-keys"> Press Tab to go to the next price.</span></p>}
        </>
      )}
    </div>
  );
}
