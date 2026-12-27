import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { confirmAction } from '../../confirm.jsx';
import { Loader, EditIcon, PrinterIcon, TrashIcon, PlusIcon, ChevronIcon, TagIcon, BoxIcon, BarChartIcon, ScanBarcodeIcon } from '../../ui.jsx';
import {
  shopApi, qs, formatRupees, qtyLabel, perUnit, packLabel, isService, isExpiredIso, expiryLabel, shopProfile, barcodeSvg, formatWhen, parseRupeesInput, stockState, damageWord, roundQty,
} from '../../billing/lib.js';
import { useShopSettings, Modal, Seg, Field, canManage } from '../../billing/parts.jsx';
import '../../billing/billing.css';
import '../../billing/item.css';

const line = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const DishIcon = ({ size = 18 }) => <svg {...line} width={size} height={size}><path d="M4 16a8 8 0 0 1 16 0z" /><path d="M2.5 19.5h19M12 8V5.5M10.5 5.5h3" /></svg>;
const CoinsIcon = ({ size = 18 }) => <svg {...line} width={size} height={size}><ellipse cx="9" cy="6" rx="6" ry="2.5" /><path d="M3 6v9c0 1.400 2.700 2.500 6 2.500M15 6v3M3 10.500C3 11.900 5.700 13 9 13" /><ellipse cx="16" cy="12.500" rx="5" ry="2.300" /><path d="M11 12.500v5.200c0 1.300 2.200 2.300 5 2.300s5-1 5-2.300v-5.200M11 15.200c0 1.300 2.200 2.300 5 2.300s5-1 5-2.300" /></svg>;
const HistoryIcon = ({ size = 18 }) => <svg {...line} width={size} height={size}><path d="M3 12a9 9 0 1 0 9-9 9.750 9.750 0 0 0-6.740 2.740L3 8" /><path d="M3 3v5h5M12 7v5l4 2" /></svg>;
const InfoIcon = ({ size = 18 }) => <svg {...line} width={size} height={size}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>;

/** Drawn for bottled drinks that have no photo. */
const Bottle = () => (
  <svg viewBox="0 0 40 96" width="34" height="80" aria-hidden="true">
    <defs>
      <linearGradient id="itm-water" x1="0" x2="1"><stop offset="0" stopColor="#7DBDEB" /><stop offset=".28" stopColor="#E3F4FE" /><stop offset=".65" stopColor="#A9D6F4" /><stop offset="1" stopColor="#5FA6DC" /></linearGradient>
      <linearGradient id="itm-cap" x1="0" x2="1"><stop offset="0" stopColor="#1558A8" /><stop offset=".4" stopColor="#4C97E6" /><stop offset="1" stopColor="#124B91" /></linearGradient>
    </defs>
    <path d="M14 12h12v6c0 6 9 9 9 19v50c0 4-3 6-6 6H11c-3 0-6-2-6-6V37c0-10 9-13 9-19z" fill="url(#itm-water)" stroke="#5A9FD4" strokeWidth=".8" />
    <rect x="13" y="2" width="14" height="10" rx="2" fill="url(#itm-cap)" />
    <path d="M5 45h30v19H5z" fill="url(#itm-cap)" />
    <path d="M9 57c4-6 7-6 11-2s7 3 11-3" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    <path d="M6 71h28M6 78h28M6 85h28M8 38h24" stroke="#fff" strokeOpacity=".75" strokeWidth="1.400" />
    <path d="M11 32v10M11 67v20" stroke="#fff" strokeOpacity=".9" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const Figure = ({ icon: Icon, label, value, tone, children }) => (
  <div className="itm-stat"><span className="itm-ico"><Icon size={25} /></span><div><small>{label}</small><b className={tone ? `t-${tone}` : ''}>{value}</b>{children}</div></div>
);
const Head = ({ icon: Icon, children }) => <h2 className="itm-h"><span><Icon size={20} /></span>{children}</h2>;

const REASON = {
  opening: 'Opening stock', sale: 'Sold', return: 'Returned by customer', cancel: 'Bill cancelled', stock_in: 'Stock in',
  correction: 'Correction', expired: 'Expired', supplier_return: 'Sent back to supplier', damaged: 'Broken / damaged',
};

/** One item: price, stock, packs, batches, and why the count is what it is. */
export default function Item() {
  const biz = useBiz();
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data: product, error } = useQuery({ queryKey: ['qv-product', biz._id, id], queryFn: () => shopApi(biz._id, `/products/${id}`).then((r) => r.product) });
  const history = useInfiniteQuery({
    queryKey: ['qv-history', biz._id, id],
    queryFn: ({ pageParam }) => shopApi(biz._id, `/products/${id}/history${qs({ before: pageParam })}`),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const [adjust, setAdjust] = useState(null); // { batch? }
  const [breaking, setBreaking] = useState(false);
  const [undoing, setUndoing] = useState(false);

  if (error) return <div className="qv-empty card"><h2>Could not open this item</h2><p>{error.message}</p><Link className="btn" to="/billing/stock">Stock</Link></div>;
  if (!product || !settings) return <Loader label="Opening" />;

  const profile = shopProfile(settings.shopKind);
  const manage = canManage(settings);
  const owner = (settings.access?.level ?? 0) >= 3;
  const st = stockState(product);
  const service = isService(product);
  const KindIcon = service ? (profile.menu ? DishIcon : TagIcon) : BoxIcon;
  const bottle = !service && /\b(water|bottle|mineral)\b/i.test(product.name);
  const moves = history.data?.pages.flatMap((p) => p.items) ?? [];

  const changed = (p) => {
    queryClient.setQueryData(['qv-product', biz._id, id], p);
    queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
    queryClient.invalidateQueries({ queryKey: ['qv-history', biz._id, id] });
  };

  // Broken stock counts as a loss in Shop reports, so those numbers are old now.
  const lossChanged = () => queryClient.invalidateQueries({ queryKey: ['qv-report', biz._id] });

  async function undoBroken(m) {
    const ok = await confirmAction({
      title: 'Undo this entry?',
      message: `${qtyLabel(-m.delta, product.unit)} ${product.name} go back into stock, and the loss is taken off your reports.`,
      confirmText: 'Undo',
    });
    if (!ok) return;
    setUndoing(true);
    try {
      const res = await shopApi(biz._id, `/products/${product.id}/stock/${m.id}/undo`, { method: 'POST', body: {} });
      changed(res.product);
      lossChanged();
      toast(`Undone. Now ${qtyLabel(res.product.stockQty, product.unit)} in stock.`);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUndoing(false);
    }
  }

  async function onDelete() {
    const ok = await confirmAction({
      title: `Delete ${product.name}?`,
      message: 'It goes from your stock and its stock history is deleted. Old bills keep it. This can’t be undone.',
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await shopApi(biz._id, `/products/${product.id}`, { method: 'DELETE' });
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
      toast(`${product.name} deleted.`);
      navigate('/billing/stock', { replace: true });
    } catch (e) {
      toast.error(e.message);
    }
  }

  const detail = [
    product.brand && [profile.fields.brand.replace(' (optional)', ''), product.brand],
    product.category && [profile.fields.category.replace(' (optional)', ''), product.category],
    product.sku && [profile.short.sku, product.sku],
    product.color && [profile.short.color, product.color],
    product.gstRate != null && ['GST', `${product.gstRate}%${product.hsn ? ` · HSN ${product.hsn}` : ''}`],
    product.mrpPaise != null && ['MRP', formatRupees(product.mrpPaise)],
  ].filter(Boolean);

  return (
    <div className="qv-page itm">
      <nav className="qv-crumbs" aria-label="Breadcrumb">
        <span className="qv-crumb"><Link to="/billing/stock">Stock</Link></span>
        <span className="qv-crumb"><ChevronIcon size={15} /><span>{product.name}</span></span>
      </nav>
      <div className="itm-head">
        <span className="itm-photo">{product.imageUrl ? <img src={product.imageUrl} alt={product.name} /> : bottle ? <Bottle /> : <KindIcon size={46} />}</span>
        <div className="itm-name">
          <h1>{product.name}</h1>
          <span className="itm-tag"><KindIcon size={17} />{service ? (profile.kindLabels?.service ?? 'Service') : 'Stock Item'}</span>
        </div>
        <div className="itm-actions">
          <Link to={`/billing/stock/labels?id=${product.id}`} className="btn-secondary"><PrinterIcon size={18} /> Labels</Link>
          {manage && <Link to={`/billing/stock/${product.id}/edit`} className="btn-secondary"><EditIcon size={18} /> Edit</Link>}
          {!service && manage && !product.tracksBatches && product.stockQty > 0 && <button type="button" className="btn-secondary" onClick={() => setBreaking(true)}><TrashIcon size={18} /> {damageWord(settings.shopKind, product.unit)}</button>}
          {!service && <button type="button" className="btn qv-gold" onClick={() => setAdjust({})}><PlusIcon size={18} /> Change stock</button>}
        </div>
      </div>

      <div className="card itm-stats">
        <Figure icon={TagIcon} label={`Price${product.unit === 'pcs' ? '' : ` ${perUnit(product.unit)}`}`} value={formatRupees(product.pricePaise)}>{product.kgPricePaise != null && <span className="itm-sub">{formatRupees(product.kgPricePaise)} per kg</span>}</Figure>
        {product.wholesalePricePaise != null && <Figure icon={TagIcon} label={settings.wholesaleLabel} value={formatRupees(product.wholesalePricePaise)} />}
        <Figure icon={CoinsIcon} label="Cost" value={product.costPaise != null ? formatRupees(product.costPaise) : '—'}>
          {product.costPaise != null && product.pricePaise > 0 && <span className="itm-sub">{Math.round(((product.pricePaise - product.costPaise) / product.pricePaise) * 100)}% margin</span>}
        </Figure>
        {!service && (
          <Figure icon={BoxIcon} label={st ? `In stock · ${st.text}` : 'In stock'} value={qtyLabel(product.stockQty, product.unit)} tone={st?.tone}>
            {product.reorderLevel > 0 && <span className="itm-low">Low at {qtyLabel(product.reorderLevel, product.unit)}</span>}
          </Figure>
        )}
        {!service && product.stockQty > 0 && (
          <Figure icon={BarChartIcon} label="Stock worth" value={formatRupees(Math.round(product.stockQty * (product.costPaise ?? product.pricePaise)))}>
            <span className="itm-sub">{product.costPaise != null ? 'at cost' : 'at selling price'}</span>
          </Figure>
        )}
        <svg className="itm-wave" viewBox="0 0 360 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 100C70 92 90 50 150 48s70 26 110 14 60-58 100-60v98z" fill="currentColor" opacity=".07" />
          <path d="M90 100c60-6 80-40 130-42s80-2 140-32v74z" fill="currentColor" opacity=".08" />
        </svg>
      </div>

      <div className="qv-item-grid">
        <div className="qv-col">
          {product.tracksBatches && (
            <section className="card qv-section">
              <Head icon={BoxIcon}>Batches</Head>
              {!product.batches.length ? <p className="qv-muted">No batch in stock.</p> : (
                <table className="qv-table plain">
                  <thead><tr><th>Batch</th><th>Expiry</th><th className="n">Qty</th><th className="n">MRP</th><th /></tr></thead>
                  <tbody>
                    {product.batches.map((b) => {
                      const expired = isExpiredIso(b.expiry);
                      return (
                        <tr key={b.batchNo} className={expired ? 'bad' : ''}>
                          <td className="mono b">{b.batchNo}</td>
                          <td>{expiryLabel(b.expiry)} {expired && <span className="badge red">Expired</span>}</td>
                          <td className="n b">{qtyLabel(b.qty, product.unit)}</td>
                          <td className="n">{b.mrpPaise != null ? formatRupees(b.mrpPaise) : '—'}</td>
                          <td className="n"><button type="button" className="btn-link" onClick={() => setAdjust({ batch: b })}>Change</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}

          <section className="card qv-section">
            <Head icon={HistoryIcon}>Stock history</Head>
            {history.isLoading ? <Loader label="Loading" /> : !moves.length ? <p className="qv-muted">No changes yet.</p> : (
              <div className="itm-scroll"><table className="qv-table plain">
                <thead><tr><th>When</th><th>What</th><th className="n">Change</th><th className="n">After</th></tr></thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id}>
                      <td className="itm-when">{formatWhen(m.at)}</td>
                      <td className="itm-what">
                        {REASON[m.reason] ?? m.reason}
                        {m.billId && <> · <Link to={`/billing/bills/${m.billId}`}>Bill {m.billNo}</Link></>}
                        {(m.note || m.byName) && <small>{[m.note, m.byName && `by ${m.byName}`].filter(Boolean).join(' · ')}</small>}
                        {m.reason === 'damaged' && (
                          <small>
                            {m.undone ? 'Undone' : m.lossPaise != null ? `Loss ${formatRupees(m.lossPaise)}` : 'No cost price, so no loss counted'}
                            {!m.undone && !m.billId && manage && !product.tracksBatches && <> · <button type="button" className="btn-link" disabled={undoing} onClick={() => void undoBroken(m)}>Undo</button></>}
                          </small>
                        )}
                      </td>
                      <td className="n"><span className={`itm-delta ${m.delta > 0 ? 'up' : 'down'}`}>{m.delta > 0 ? '+' : '−'}{qtyLabel(Math.abs(m.delta), product.unit)}</span></td>
                      <td className="n">{m.after != null ? qtyLabel(m.after, product.unit) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
            {history.hasNextPage && <div className="qv-more"><button type="button" className="btn-secondary" onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage}>Show older</button></div>}
          </section>
        </div>

        <aside className="qv-col">
          <section className="card qv-section">
            <Head icon={ScanBarcodeIcon}>Barcode</Head>
            <div className="qv-bars" dangerouslySetInnerHTML={{ __html: barcodeSvg(product.barcode, 44) }} />
            <p className="itm-code">{product.barcode}</p>
          </section>
          {product.packs.length > 0 && (
            <section className="card qv-section">
              <Head icon={BoxIcon}>Pack sizes</Head>
              {product.packs.map((k) => (
                <div key={k.name} className="qv-bline">
                  <span>{packLabel(k, product.unit)}{k.wholesalePricePaise != null && <small>{settings.wholesaleLabel} {formatRupees(k.wholesalePricePaise)}</small>}</span>
                  <span className="itm-val">{formatRupees(k.pricePaise)}</span>
                </div>
              ))}
            </section>
          )}
          {(detail.length > 0 || product.notes) && (
            <section className="card qv-section">
              <Head icon={InfoIcon}>Details</Head>
              {detail.map(([k, v]) => <div key={k} className="qv-bline"><span>{k}</span><span className="itm-val">{v}</span></div>)}
              {product.notes && <p className="qv-small">{product.notes}</p>}
            </section>
          )}
          {owner && <button type="button" className="itm-delete" onClick={() => void onDelete()}><TrashIcon size={18} /> Delete {profile.item}</button>}
        </aside>
      </div>

      {breaking && (
        <BrokenStock
          biz={biz}
          product={product}
          word={damageWord(settings.shopKind, product.unit)}
          onClose={() => setBreaking(false)}
          onDone={(p, text) => { changed(p); lossChanged(); setBreaking(false); toast(text); }}
        />
      )}
      {adjust && (
        <AdjustStock
          biz={biz}
          product={product}
          batch={adjust.batch}
          onClose={() => setAdjust(null)}
          onDone={(p, text) => { changed(p); setAdjust(null); toast(text); }}
        />
      )}
    </div>
  );
}

/** Broken eggs, damaged goods: how many (loose or in trays), and what they cost the shop. */
function BrokenStock({ biz, product, word, onClose, onDone }) {
  const [qty, setQty] = useState('');
  const [pack, setPack] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const size = (pack && product.packs.find((k) => k.name === pack)?.size) || 1;
  const units = roundQty((Number(qty) || 0) * size);

  async function submit(e) {
    e.preventDefault();
    if (!(units > 0)) return setErr('Enter how many.');
    if (product.unit === 'pcs' && !Number.isInteger(units)) return setErr('Use a whole number.');
    if (units > product.stockQty) return setErr(`Only ${qtyLabel(product.stockQty, product.unit)} in stock.`);
    setSaving(true);
    setErr(null);
    try {
      const res = await shopApi(biz._id, `/products/${product.id}/stock`, { method: 'POST', body: { delta: -units, reason: 'damaged', note: note.trim() || undefined } });
      onDone(res.product, `${qtyLabel(units, product.unit)} taken off. Now ${qtyLabel(res.product.stockQty, product.unit)} in stock.`);
    } catch (x) {
      setErr(x.message);
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} label={word}>
      <form className="qv-form" onSubmit={submit}>
        <h3>{word}: {product.name}</h3>
        <p className="qv-muted">{qtyLabel(product.stockQty, product.unit)} in stock now. What you enter is taken off, and its cost shows as a loss in Shop reports.</p>
        {product.packs.length > 0 && (
          <Field label="Count in">
            <select value={pack} onChange={(e) => setPack(e.target.value)}>
              <option value="">{product.unit === 'pcs' ? 'Pieces' : product.unit}</option>
              {product.packs.map((k) => <option key={k.name} value={k.name}>{packLabel(k, product.unit)}</option>)}
            </select>
          </Field>
        )}
        <Field label={`How many${!pack && product.unit !== 'pcs' ? ` ${product.unit}` : ''}`}><input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" autoFocus /></Field>
        {units > 0 && (
          <div className="qv-due">
            <span>{pack ? `${qtyLabel(units, product.unit)} · ` : ''}Loss at cost</span>
            <b>{product.costPaise != null ? formatRupees(Math.round(units * product.costPaise)) : 'Add a cost price first'}</b>
          </div>
        )}
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={200} /></Field>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : 'Take off stock'}</button>
      </form>
    </Modal>
  );
}

/** Add or take away stock. Batches: pick the batch (or a new one), and say why (expired, sent back). */
export function AdjustStock({ biz, product, batch, onClose, onDone }) {
  const [dir, setDir] = useState(batch ? 'remove' : 'add');
  const [qty, setQty] = useState(batch && isExpiredIso(batch.expiry) ? String(batch.qty ?? '') : '');
  const [reason, setReason] = useState(batch && isExpiredIso(batch.expiry) ? 'expired' : 'correction');
  const [batchNo, setBatchNo] = useState(batch?.batchNo ?? product.batches?.[0]?.batchNo ?? '__new');
  const [newBatch, setNewBatch] = useState('');
  const [expiry, setExpiry] = useState('');
  const [supplier, setSupplier] = useState('');
  const [credit, setCredit] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const byBatch = product.tracksBatches;
  const isNew = byBatch && batchNo === '__new';
  const add = dir === 'add' || isNew;
  const unit = product.unit === 'pcs' ? '' : ` ${product.unit}`;

  async function submit(e) {
    e.preventDefault();
    const n = Number(qty);
    if (!(n > 0)) return setErr('Enter how many.');
    if (product.unit === 'pcs' && !Number.isInteger(n)) return setErr('Use a whole number.');
    const delta = add ? n : -n;
    const body = { delta, note: note.trim() || undefined };
    if (byBatch) {
      body.batchNo = isNew ? newBatch.trim() : batchNo;
      if (isNew) {
        if (!body.batchNo) return setErr('Enter the batch number.');
        if (!expiry) return setErr('Enter the expiry month.');
        body.expiry = expiry;
      }
      if (!add) body.reason = reason;
      if (!add && reason === 'supplier_return' && supplier.trim()) {
        body.supplier = supplier.trim();
        if (credit.trim()) body.creditRupees = parseRupeesInput(credit);
      }
    } else {
      body.reason = add && reason === 'stock_in' ? 'stock_in' : 'correction';
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await shopApi(biz._id, `/products/${product.id}/stock`, { method: 'POST', body });
      onDone(res.product, `${add ? 'Added' : 'Took away'} ${qtyLabel(n, product.unit)}. Now ${qtyLabel(res.product.stockQty, product.unit)} in stock.`);
    } catch (x) {
      setErr(x.message);
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} label="Change stock">
      <form className="qv-form" onSubmit={submit}>
        <h3>Change stock</h3>
        <p className="qv-muted">{product.name} · {qtyLabel(product.stockQty, product.unit)} in stock now</p>
        {byBatch && (
          <Field label="Batch">
            <select value={batchNo} onChange={(e) => setBatchNo(e.target.value)}>
              {product.batches.map((b) => <option key={b.batchNo} value={b.batchNo}>{b.batchNo} · {expiryLabel(b.expiry)} · {qtyLabel(b.qty, product.unit)}</option>)}
              <option value="__new">A new batch…</option>
            </select>
          </Field>
        )}
        {isNew && (
          <div className="qv-two">
            <Field label="Batch no."><input value={newBatch} onChange={(e) => setNewBatch(e.target.value.toUpperCase())} autoFocus /></Field>
            <Field label="Expiry"><input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
          </div>
        )}
        {!isNew && <Seg options={[{ key: 'add', label: 'Add' }, { key: 'remove', label: 'Take away' }]} value={dir} onChange={setDir} small />}
        <Field label={`How many${unit}`}><input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" autoFocus={!isNew} /></Field>
        {!byBatch && add && (
          <Seg options={[{ key: 'stock_in', label: 'New stock came' }, { key: 'correction', label: 'Count was wrong' }]} value={reason === 'stock_in' ? 'stock_in' : 'correction'} onChange={setReason} small />
        )}
        {byBatch && !add && (
          <Field label="Why">
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="correction">Count was wrong / damaged</option>
              <option value="expired">Expired, thrown away</option>
              <option value="supplier_return">Sent back to the supplier</option>
            </select>
          </Field>
        )}
        {byBatch && !add && reason === 'supplier_return' && (
          <div className="qv-two">
            <Field label="Supplier"><input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Optional" /></Field>
            <Field label="Credit they give ₹" hint="Comes off what you owe them."><input value={credit} onChange={(e) => setCredit(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
          </div>
        )}
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={200} /></Field>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  );
}
