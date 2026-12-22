import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { confirmAction } from '../../confirm.jsx';
import { Loader, EditIcon, PrinterIcon, TrashIcon, PlusIcon } from '../../ui.jsx';
import {
  shopApi, qs, formatRupees, qtyLabel, perUnit, packLabel, isService, isExpiredIso, expiryLabel, shopProfile, barcodeSvg, formatWhen, parseRupeesInput, stockState,
} from '../../billing/lib.js';
import { useShopSettings, PageHead, Modal, Seg, Field, Stat, canManage } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const REASON = {
  opening: 'Opening stock', sale: 'Sold', return: 'Returned by customer', cancel: 'Bill cancelled', stock_in: 'Stock in',
  correction: 'Correction', expired: 'Expired', supplier_return: 'Sent back to supplier',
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
  const [msg, setMsg] = useState(null);

  if (error) return <div className="qv-empty card"><h2>Could not open this item</h2><p>{error.message}</p><Link className="btn" to="/billing/stock">Stock</Link></div>;
  if (!product || !settings) return <Loader label="Opening" />;

  const profile = shopProfile(settings.shopKind);
  const manage = canManage(settings);
  const owner = (settings.access?.level ?? 0) >= 3;
  const st = stockState(product);
  const service = isService(product);
  const moves = history.data?.pages.flatMap((p) => p.items) ?? [];

  const changed = (p) => {
    queryClient.setQueryData(['qv-product', biz._id, id], p);
    queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
    queryClient.invalidateQueries({ queryKey: ['qv-history', biz._id, id] });
  };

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
      navigate('/billing/stock', { replace: true });
    } catch (e) {
      setMsg(e.message);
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
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Stock', to: '/billing/stock' }, { label: product.name }]} title={product.name} kicker={service ? (profile.kindLabels?.service ?? 'Service') : st?.text}>
        <Link to={`/billing/stock/labels?id=${product.id}`} className="btn-secondary"><PrinterIcon size={15} /> Labels</Link>
        {manage && <Link to={`/billing/stock/${product.id}/edit`} className="btn-secondary"><EditIcon size={15} /> Edit</Link>}
        {!service && <button type="button" className="btn qv-gold" onClick={() => setAdjust({})}><PlusIcon size={15} /> Change stock</button>}
      </PageHead>
      {msg && <div className="qv-toast ok" role="status">{msg}</div>}

      <div className="card qv-stats">
        <Stat label={`Price${product.unit === 'pcs' ? '' : ` ${perUnit(product.unit)}`}`} value={formatRupees(product.pricePaise)} />
        {product.wholesalePricePaise != null && <Stat label={settings.wholesaleLabel} value={formatRupees(product.wholesalePricePaise)} />}
        <Stat label="Cost" value={product.costPaise != null ? formatRupees(product.costPaise) : '—'} sub={product.costPaise != null && product.pricePaise > 0 ? `${Math.round(((product.pricePaise - product.costPaise) / product.pricePaise) * 100)}% margin` : null} />
        {!service && <Stat label="In stock" value={qtyLabel(product.stockQty, product.unit)} tone={st?.tone} sub={product.reorderLevel ? `Low at ${qtyLabel(product.reorderLevel, product.unit)}` : null} />}
        {!service && product.stockQty > 0 && <Stat label="Stock worth" value={formatRupees(Math.round(product.stockQty * (product.costPaise ?? product.pricePaise)))} sub={product.costPaise != null ? 'at cost' : 'at selling price'} />}
      </div>

      <div className="qv-item-grid">
        <div className="qv-col">
          {product.tracksBatches && (
            <section className="card qv-section">
              <h2>Batches</h2>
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
            <h2>Stock history</h2>
            {history.isLoading ? <Loader label="Loading" /> : !moves.length ? <p className="qv-muted">No changes yet.</p> : (
              <table className="qv-table plain">
                <thead><tr><th>When</th><th>What</th><th className="n">Change</th><th className="n">After</th></tr></thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id}>
                      <td className="qv-muted">{formatWhen(m.at)}</td>
                      <td>
                        {REASON[m.reason] ?? m.reason}
                        {m.billId && <> · <Link to={`/billing/bills/${m.billId}`}>Bill {m.billNo}</Link></>}
                        {(m.note || m.byName) && <small className="qv-block qv-muted">{[m.note, m.byName && `by ${m.byName}`].filter(Boolean).join(' · ')}</small>}
                      </td>
                      <td className={`n b ${m.delta > 0 ? 't-green' : 't-red'}`}>{m.delta > 0 ? '+' : '−'}{qtyLabel(Math.abs(m.delta), product.unit)}</td>
                      <td className="n qv-muted">{m.after != null ? qtyLabel(m.after, product.unit) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {history.hasNextPage && <div className="qv-more"><button type="button" className="btn-secondary" onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage}>Show older</button></div>}
          </section>
        </div>

        <aside className="qv-col">
          {product.imageUrl && (
            <section className="card qv-section">
              <div className="qv-photo big"><img src={product.imageUrl} alt={product.name} /></div>
            </section>
          )}
          <section className="card qv-section">
            <h2>Barcode</h2>
            <div className="qv-bars" dangerouslySetInnerHTML={{ __html: barcodeSvg(product.barcode, 44) }} />
            <p className="mono qv-center">{product.barcode}</p>
          </section>
          {product.packs.length > 0 && (
            <section className="card qv-section">
              <h2>Pack sizes</h2>
              {product.packs.map((k) => (
                <div key={k.name} className="qv-bline">
                  <span>{packLabel(k, product.unit)}{k.wholesalePricePaise != null && <small>{settings.wholesaleLabel} {formatRupees(k.wholesalePricePaise)}</small>}</span>
                  <b>{formatRupees(k.pricePaise)}</b>
                </div>
              ))}
            </section>
          )}
          {(detail.length > 0 || product.notes) && (
            <section className="card qv-section">
              <h2>Details</h2>
              {detail.map(([k, v]) => <div key={k} className="qv-bline"><span className="qv-muted">{k}</span><span>{v}</span></div>)}
              {product.notes && <p className="qv-small">{product.notes}</p>}
            </section>
          )}
          {owner && <button type="button" className="btn-link qv-cancel" onClick={() => void onDelete()}><TrashIcon size={14} /> Delete {profile.item}</button>}
        </aside>
      </div>

      {adjust && (
        <AdjustStock
          biz={biz}
          product={product}
          batch={adjust.batch}
          onClose={() => setAdjust(null)}
          onDone={(p, text) => { changed(p); setAdjust(null); setMsg(text); }}
        />
      )}
    </div>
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
