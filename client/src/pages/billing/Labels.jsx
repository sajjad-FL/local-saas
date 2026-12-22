import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBiz } from '../../contexts.js';
import { SearchIcon, Loader, PrinterIcon } from '../../ui.jsx';
import { encodeBarcode } from '../../billing/barcodeEncode.js';
import { formatRupees, qtyLabel, searchProducts, labelsHtml, printHtml, barcodeSvg, shopProfile } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, PageHead, Seg, Tabs, Empty } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const PAPERS = [
  { key: 'a4', label: 'A4 sheet · 65 per page' },
  { key: '50x25', label: '50 × 25 mm roll' },
  { key: '38x25', label: '38 × 25 mm roll' },
];
const PER_SHEET = 65;

/** Barcode stickers: pick items and how many of each, then print (or Save as PDF). */
export default function Labels() {
  const biz = useBiz();
  const [params] = useSearchParams();
  const { data: settings } = useShopSettings(biz._id);
  const { data: products, isLoading } = useShopProducts(biz._id);
  const profile = shopProfile(settings?.shopKind);
  const [copies, setCopies] = useState(() => (params.get('id') ? { [params.get('id')]: 1 } : {}));
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(params.get('id') ? 'picked' : 'all');
  const [layout, setLayout] = useState('a4');

  const printable = useMemo(() => (products ?? []).filter((p) => encodeBarcode(p.barcode)), [products]);
  const rows = useMemo(() => {
    let list = [...printable].sort((a, b) => a.name.localeCompare(b.name));
    if (filter === 'new') { const week = Date.now() - 7 * 86400000; list = list.filter((p) => new Date(p.createdAt).getTime() >= week); }
    if (filter === 'picked') list = list.filter((p) => (copies[p.id] ?? 0) > 0);
    return q.trim() ? searchProducts(list, q, 500) : list;
  }, [printable, filter, copies, q]);
  const picked = Object.entries(copies).filter(([, n]) => n > 0);
  const total = picked.reduce((s, [, n]) => s + n, 0);
  const sheets = Math.ceil(total / PER_SHEET);
  const setN = (id, n) => setCopies((c) => ({ ...c, [id]: Math.max(0, Math.min(500, Number.isFinite(n) ? Math.round(n) : 0)) }));
  const sample = printable.find((p) => copies[p.id] > 0) ?? rows[0];

  function print() {
    const byId = new Map(printable.map((p) => [p.id, p]));
    printHtml(labelsHtml(picked.flatMap(([id, n]) => (byId.has(id) ? [{ name: byId.get(id).name, barcode: byId.get(id).barcode, pricePaise: byId.get(id).pricePaise, copies: n }] : [])), layout));
  }

  if (isLoading || !settings) return <Loader label="Loading" />;

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Stock', to: '/billing/stock' }, { label: 'Labels' }]} title="Barcode labels" kicker={total ? (layout === 'a4' ? `${total} stickers · ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}` : `${total} stickers off the roll`) : 'Pick items and how many stickers each'}>
        {total > 0 && <button type="button" className="btn-secondary" onClick={() => setCopies({})}>Clear</button>}
        <button type="button" className="btn qv-gold" onClick={print} disabled={!total}><PrinterIcon size={15} /> Print {total || ''} {total === 1 ? 'sticker' : 'stickers'}</button>
      </PageHead>

      <div className="qv-item-grid">
        <div className="qv-col">
          <div className="qv-bills-tools">
            <Tabs tabs={[{ key: 'all', label: 'All' }, { key: 'new', label: 'Added this week' }, { key: 'picked', label: 'Picked', count: picked.length }]} value={filter} onChange={setFilter} />
            <div className="qv-row">
              <button type="button" className="btn-secondary" onClick={() => setCopies((c) => ({ ...c, ...Object.fromEntries(rows.filter((p) => p.stockQty > 0).map((p) => [p.id, p.unit === 'pcs' ? Math.min(500, Math.ceil(p.stockQty)) : 1])) }))}>One per piece in stock</button>
              <label className="qv-search small"><SearchIcon size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a ${profile.item}`} aria-label="Find" /></label>
            </div>
          </div>
          {!rows.length ? <Empty title={filter === 'picked' ? 'Nothing picked yet' : `No ${profile.items} with a barcode`} /> : (
            <div className="card qv-table-wrap">
              <table className="qv-table plain">
                <thead><tr><th>{profile.item}</th><th>Barcode</th><th className="n">Price</th><th className="n">In stock</th><th className="n">Stickers</th></tr></thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className={copies[p.id] > 0 ? 'picked' : ''}>
                      <td><b>{p.name}</b></td>
                      <td className="mono qv-muted">{p.barcode}</td>
                      <td className="n">{formatRupees(p.pricePaise)}</td>
                      <td className="n qv-muted">{qtyLabel(p.stockQty, p.unit)}</td>
                      <td className="n">
                        <div className="qv-step qv-step-inline">
                          <button type="button" aria-label="One less" onClick={() => setN(p.id, (copies[p.id] ?? 0) - 1)}>−</button>
                          <input value={copies[p.id] ?? 0} onChange={(e) => setN(p.id, Number(e.target.value.replace(/\D/g, '')))} inputMode="numeric" aria-label={`Stickers for ${p.name}`} />
                          <button type="button" aria-label="One more" onClick={() => setN(p.id, (copies[p.id] ?? 0) + 1)}>+</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <aside className="qv-col">
          <section className="card qv-section">
            <h2>Paper</h2>
            <div className="qv-seg-col"><Seg options={PAPERS} value={layout} onChange={setLayout} small /></div>
            {sample && (
              <div className={`qv-sticker ${layout}`}>
                <div className="n">{sample.name}</div>
                <div className="qv-bars" dangerouslySetInnerHTML={{ __html: barcodeSvg(sample.barcode, 30) }} />
                <div className="b">{sample.barcode}</div>
                <div className="p">{formatRupees(sample.pricePaise)}</div>
              </div>
            )}
            <p className="qv-muted qv-small">In the print window, pick your label printer, or “Save as PDF”. Set scale to 100% and margins to none for rolls.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
