import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { SearchIcon, TrashIcon, Loader } from '../../ui.jsx';
import { shopApi, formatRupees, qtyLabel, parseRupeesInput, searchProducts, barcodeKey, isService, shopProfile, MODE_LABEL, packLabel, perUnit, roundQty } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, PageHead, Field, Seg, Empty, takesDues } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const MODES = ['cash', 'upi', 'card', 'other'].map((k) => ({ key: k, label: MODE_LABEL[k] }));

/** How many units a line adds: 60 petis of 210 are 12,600 eggs. */
const unitsOf = (l) => roundQty((Number(l.qty) || 0) * ((l.pack && l.product.packs?.find((k) => k.name === l.pack)?.size) || 1));

/** Goods arriving: scan or find each item, how many came and at what cost; optionally the supplier's bill. */
export default function StockIn() {
  const biz = useBiz();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data: products, isLoading } = useShopProducts(biz._id);
  const { data: suppliers } = useQuery({ queryKey: ['qv-suppliers', biz._id, ''], queryFn: () => shopApi(biz._id, '/suppliers'), enabled: takesDues(biz) });
  const profile = shopProfile(settings?.shopKind);
  const [q, setQ] = useState('');
  const [lines, setLines] = useState([]); // { product, qty, pack, cost, batchNo, expiry, mrp }; pack: the count is in trays, petis…; cost is always for one unit
  const [supplier, setSupplier] = useState('');
  const [billNo, setBillNo] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [paid, setPaid] = useState('');
  const [mode, setMode] = useState('cash');
  const [saving, setSaving] = useState(false);
  const search = useRef(null);

  const goods = useMemo(() => (products ?? []).filter((p) => !isService(p)), [products]);
  const matches = q.trim() ? searchProducts(goods, q, 8) : [];
  const costed = lines.reduce((s, l) => s + (parseRupeesInput(l.cost) != null && unitsOf(l) > 0 ? Math.round(unitsOf(l) * parseRupeesInput(l.cost) * 100) : 0), 0);

  function add(p) {
    setLines((list) => (list.some((l) => l.product.id === p.id && !p.tracksBatches)
      ? list.map((l) => (l.product.id === p.id ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l))
      : [...list, { key: `${p.id}-${Date.now()}`, product: p, qty: '1', pack: '', cost: p.costPaise != null ? String(p.costPaise / 100) : '', batchNo: '', expiry: '', mrp: '' }]));
    setQ('');
    search.current?.focus();
  }

  function onKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const key = barcodeKey(q);
    const byCode = key.length >= 8 ? goods.find((p) => barcodeKey(p.barcode) === key) : null;
    if (byCode) return add(byCode);
    if (matches.length === 1) add(matches[0]);
    else if (key.length >= 8) toast.error(`No ${profile.item} has barcode ${q.trim()}. Add it on Stock first.`);
  }

  const set = (key, patch) => setLines((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function save() {
    if (!lines.length) return toast.error(`Add at least one ${profile.item}.`);
    const items = [];
    for (const l of lines) {
      const qty = unitsOf(l);
      if (!(qty > 0) || (l.product.unit === 'pcs' && !Number.isInteger(qty))) return toast.error(`${l.product.name}: enter how many came.`);
      const item = { productId: l.product.id, qty };
      if (l.cost.trim()) {
        const c = parseRupeesInput(l.cost);
        if (c == null) return toast.error(`${l.product.name}: the cost price isn’t a number.`);
        item.costRupees = c;
      }
      if (l.product.tracksBatches) {
        if (!l.batchNo.trim() || !l.expiry) return toast.error(`${l.product.name}: enter the batch number and expiry.`);
        Object.assign(item, { batchNo: l.batchNo.trim(), expiry: l.expiry, ...(l.mrp.trim() ? { mrpRupees: parseRupeesInput(l.mrp) } : {}) });
      }
      items.push(item);
    }
    const body = { items };
    if (supplier.trim()) {
      Object.assign(body, {
        supplier: supplier.trim(),
        supplierBill: billNo.trim() || undefined,
        billAmountRupees: billAmount.trim() ? parseRupeesInput(billAmount) : undefined,
        paidRupees: paid.trim() ? parseRupeesInput(paid) : undefined,
        paidMode: mode,
      });
    }
    setSaving(true);
    try {
      const res = await shopApi(biz._id, '/stock-in', { method: 'POST', body });
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
      queryClient.invalidateQueries({ queryKey: ['qv-suppliers', biz._id] });
      toast(`Stock in saved: ${res.items.length} ${res.items.length === 1 ? profile.item : profile.items}.`);
      navigate(res.supplier ? `/billing/suppliers/${res.supplier.id}` : '/billing/stock');
    } catch (x) {
      toast.error(x.message);
      setSaving(false);
    }
  }

  if (isLoading || !settings) return <Loader label="Loading stock" />;
  const amount = billAmount.trim() ? Math.round((parseRupeesInput(billAmount) ?? 0) * 100) : costed;
  const paidP = paid.trim() ? Math.round((parseRupeesInput(paid) ?? 0) * 100) : amount;

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Stock', to: '/billing/stock' }, { label: 'Stock in' }]} title="Stock in" kicker="Goods arrived: add them to stock">
        <Link to="/billing/stock" className="btn-secondary">Cancel</Link>
        <button type="button" className="btn qv-gold" onClick={() => void save()} disabled={saving || !lines.length}>{saving ? 'Saving…' : 'Save stock in'}</button>
      </PageHead>

      <div className="qv-item-grid">
        <div className="qv-col">
          <div className="qv-find">
            <label className="qv-search">
              <SearchIcon size={18} />
              <input ref={search} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={`Scan a barcode or type a ${profile.item} name…`} aria-label="Find an item" />
            </label>
            {matches.length > 0 && (
              <div className="qv-dropdown card">
                {matches.map((p) => (
                  <button key={p.id} type="button" onClick={() => add(p)}>
                    <b>{p.name}</b><small>{qtyLabel(p.stockQty, p.unit)} in stock{p.costPaise != null ? ` · cost ${formatRupees(p.costPaise)}` : ''}</small>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!lines.length ? (
            <Empty title={`Scan or find each ${profile.item} that came`}>Then enter how many and the cost price. Cost prices make profit reports right.</Empty>
          ) : (
            <div className="card qv-table-wrap">
              <table className="qv-table plain qv-edit-table">
                <thead><tr><th>{profile.item}</th><th className="n">Qty</th><th className="n">Cost ₹ each</th>{lines.some((l) => l.product.tracksBatches) && <><th>Batch</th><th>Expiry</th><th className="n">MRP ₹</th></>}<th className="n">Amount</th><th /></tr></thead>
                <tbody>
                  {lines.map((l) => {
                    const c = parseRupeesInput(l.cost);
                    const units = unitsOf(l);
                    return (
                      <tr key={l.key}>
                        <td className="qv-name-cell"><b>{l.product.name}</b><small>{qtyLabel(l.product.stockQty, l.product.unit)} in stock now{units > 0 ? `, ${qtyLabel(roundQty(l.product.stockQty + units), l.product.unit)} after` : ''}</small></td>
                        <td className="n"><input className="qv-cell-in" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} inputMode="decimal" aria-label="Quantity" />
                          {l.product.packs?.length ? (
                            <select className="qv-pack qv-in-pack" value={l.pack} onChange={(e) => set(l.key, { pack: e.target.value })} aria-label="Count in">
                              <option value="">{l.product.unit === 'pcs' ? 'Pieces' : l.product.unit}</option>
                              {l.product.packs.map((k) => <option key={k.name} value={k.name}>{packLabel(k, l.product.unit)}</option>)}
                            </select>
                          ) : l.product.unit !== 'pcs' && <small className="qv-muted"> {l.product.unit}</small>}
                          {l.pack && units > 0 && <small className="qv-muted qv-in-units">= {qtyLabel(units, l.product.unit)}</small>}
                        </td>
                        <td className="n"><input className="qv-cell-in" value={l.cost} onChange={(e) => set(l.key, { cost: e.target.value })} inputMode="decimal" placeholder="—" aria-label="Cost price" />{l.pack && <small className="qv-muted qv-in-units">{l.product.unit === 'pcs' ? 'for 1 piece' : perUnit(l.product.unit)}</small>}</td>
                        {lines.some((x) => x.product.tracksBatches) && (l.product.tracksBatches ? (
                          <>
                            <td><input className="qv-cell-in wide" value={l.batchNo} onChange={(e) => set(l.key, { batchNo: e.target.value.toUpperCase() })} aria-label="Batch number" /></td>
                            <td><input className="qv-cell-in wide" type="month" value={l.expiry} onChange={(e) => set(l.key, { expiry: e.target.value })} aria-label="Expiry" /></td>
                            <td className="n"><input className="qv-cell-in" value={l.mrp} onChange={(e) => set(l.key, { mrp: e.target.value })} inputMode="decimal" aria-label="MRP" /></td>
                          </>
                        ) : <><td /><td /><td /></>)}
                        <td className="n b">{c != null && units > 0 ? formatRupees(Math.round(units * c * 100)) : '—'}</td>
                        <td className="n"><button type="button" className="qv-icon-btn" aria-label="Remove" onClick={() => setLines((list) => list.filter((x) => x.key !== l.key))}><TrashIcon size={15} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="qv-col">
          {/* a restaurant has no Suppliers page, so nothing it would owe is recorded here */}
          {takesDues(biz) && <section className="card qv-section">
            <h2>Supplier <small className="qv-muted">optional</small></h2>
            <p className="qv-muted qv-small">Add the supplier to keep track of what you owe them.</p>
            <Field label="Supplier">
              <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder={`e.g. ${profile.supplierExample}`} list="qv-supplier-list" />
              <datalist id="qv-supplier-list">{(suppliers?.items ?? []).map((s) => <option key={s.id} value={s.name} />)}</datalist>
            </Field>
            {supplier.trim() && (
              <>
                <div className="qv-two">
                  <Field label="Their bill no."><input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="Optional" /></Field>
                  <Field label="Bill amount ₹" hint={costed ? `From cost prices: ${formatRupees(costed)}` : null}><input value={billAmount} onChange={(e) => setBillAmount(e.target.value)} inputMode="decimal" placeholder={costed ? String(costed / 100) : '0'} /></Field>
                </div>
                <Field label="Paid now ₹" hint="Leave empty if you paid all of it."><input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder={amount ? String(amount / 100) : '0'} /></Field>
                {paidP > 0 && <Seg options={MODES} value={mode} onChange={setMode} small />}
                {amount - paidP > 0 && <div className="qv-due"><span>You’ll owe {supplier.trim()}</span><b>{formatRupees(amount - paidP)}</b></div>}
              </>
            )}
          </section>}
          <div className="card qv-section">
            <div className="qv-bline"><span>{profile.items[0].toUpperCase() + profile.items.slice(1)}</span><b>{lines.length}</b></div>
            <div className="qv-bline total"><span>Cost of this stock</span><b>{formatRupees(costed)}</b></div>
          </div>
        </aside>
      </div>
    </div>
  );
}
