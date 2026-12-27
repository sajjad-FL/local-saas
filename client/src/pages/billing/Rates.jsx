import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { SearchIcon, Loader } from '../../ui.jsx';
import { shopApi, formatRupees, parseRupeesInput, perUnit, packLabel, searchProducts, shopProfile, followRates } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, PageHead, Empty } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const r = (paise) => (paise == null ? '' : String(paise / 100));

/** Today's rates: change many prices at once (eggs, vegetables). Only changed prices are saved. */
export default function Rates() {
  const biz = useBiz();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data: products, isLoading } = useShopProducts(biz._id);
  const profile = shopProfile(settings?.shopKind);
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState({}); // "id" | "id#pack" | "id~w" -> text
  const [follow, setFollow] = useState(true); // changing the price of one moves its packs too
  const [saving, setSaving] = useState(false);
  const trade = settings?.wholesaleEnabled;

  const rows = useMemo(() => {
    const list = [...(products ?? [])].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
    return q.trim() ? searchProducts(list, q, 500) : list;
  }, [products, q]);

  const hasPacks = (products ?? []).some((p) => p.packs.length);
  // What is typed, plus the packs that move with it; only real changes count.
  const edits = useMemo(() => {
    const out = {};
    const ids = new Set(Object.keys(typed).map((k) => k.replace(/~w$/, '').split('#')[0]));
    for (const p of products ?? []) {
      if (!ids.has(p.id)) continue;
      const all = { ...(follow ? followRates(p, typed) : {}), ...Object.fromEntries(Object.entries(typed).filter(([k]) => k.startsWith(p.id))) };
      const now = { [p.id]: p.pricePaise, [`${p.id}~w`]: p.wholesalePricePaise };
      for (const k of p.packs) { now[`${p.id}#${k.name}`] = k.pricePaise; now[`${p.id}#${k.name}~w`] = k.wholesalePricePaise; }
      for (const [k, text] of Object.entries(all)) if (k in now && text !== r(now[k])) out[k] = text;
    }
    return out;
  }, [typed, follow, products]);
  const changed = Object.keys(edits).length;
  const cell = (key, paise, label) => (
    <input
      className={`qv-cell-in${edits[key] !== undefined ? ' changed' : ''}`}
      value={typed[key] ?? edits[key] ?? r(paise)}
      onChange={(e) => setTyped((x) => ({ ...x, [key]: e.target.value }))}
      inputMode="decimal"
      aria-label={label}
    />
  );

  async function save() {
    const byId = new Map();
    for (const [key, text] of Object.entries(edits)) {
      const wholesale = key.endsWith('~w');
      const [id, pack] = key.replace(/~w$/, '').split('#');
      const value = text.trim() === '' && wholesale ? null : parseRupeesInput(text);
      if (value === null && !wholesale) return toast.error('Every price must be a number.');
      const item = byId.get(id) ?? { id };
      if (pack) {
        item.packs = item.packs ?? [];
        let k = item.packs.find((x) => x.name === pack);
        if (!k) { k = { name: pack }; item.packs.push(k); }
        k[wholesale ? 'wholesaleRupees' : 'priceRupees'] = value;
      } else item[wholesale ? 'wholesaleRupees' : 'priceRupees'] = value;
      byId.set(id, item);
    }
    setSaving(true);
    try {
      const res = await shopApi(biz._id, '/products/rates', { method: 'POST', body: { items: [...byId.values()] } });
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
      setTyped({});
      toast(`New prices saved for ${res.items.length} ${res.items.length === 1 ? profile.item : profile.items}.`);
    } catch (x) {
      toast.error(x.message);
    } finally {
      setSaving(false);
    }
  }

  if (isLoading || !settings) return <Loader label="Loading prices" />;

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Stock', to: '/billing/stock' }, { label: 'Today’s rates' }]} title="Today’s rates" kicker="Change the prices that moved today, then save once">
        <Link to="/billing/stock" className="btn-secondary">Back</Link>
        <button type="button" className="btn qv-gold" onClick={() => void save()} disabled={!changed || saving}>{saving ? 'Saving…' : changed ? `Save ${changed} ${changed === 1 ? 'price' : 'prices'}` : 'Save prices'}</button>
      </PageHead>
      <label className="qv-search small">
        <SearchIcon size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a ${profile.item}`} aria-label="Find" />
      </label>
      {hasPacks && (
        <label className="qv-check">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> When I change the price of one, change its packs (tray, box…) by the same share
        </label>
      )}
      {!rows.length ? <Empty title={`No ${profile.items}`} /> : (
        <div className="card qv-table-wrap">
          <table className="qv-table plain qv-edit-table">
            <thead><tr><th>{profile.item}</th><th>Sold as</th><th className="n">Price ₹</th>{trade && <th className="n">{settings.wholesaleLabel} ₹</th>}</tr></thead>
            <tbody>
              {rows.flatMap((p) => [
                <tr key={p.id}>
                  <td className="qv-name-cell" rowSpan={1 + p.packs.length}><b>{p.name}</b><small>Now {formatRupees(p.pricePaise)} {p.unit === 'pcs' ? '' : perUnit(p.unit)}</small></td>
                  <td className="qv-muted">{p.unit === 'pcs' ? 'One' : perUnit(p.unit).replace('per ', '1 ')}</td>
                  <td className="n">{cell(p.id, p.pricePaise, `${p.name} price`)}</td>
                  {trade && <td className="n">{cell(`${p.id}~w`, p.wholesalePricePaise, `${p.name} ${settings.wholesaleLabel} price`)}</td>}
                </tr>,
                ...p.packs.map((k) => (
                  <tr key={`${p.id}#${k.name}`} className="qv-subrow">
                    <td className="qv-muted">{packLabel(k, p.unit)}</td>
                    <td className="n">{cell(`${p.id}#${k.name}`, k.pricePaise, `${k.name} price`)}</td>
                    {trade && <td className="n">{cell(`${p.id}#${k.name}~w`, k.wholesalePricePaise, `${k.name} ${settings.wholesaleLabel} price`)}</td>}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
