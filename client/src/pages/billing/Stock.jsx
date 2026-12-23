import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { confirmAction } from '../../confirm.jsx';
import { PlusIcon, SearchIcon, Loader, TruckIcon, TagIcon, PrinterIcon, ClockIcon, EditIcon, TrashIcon } from '../../ui.jsx';
import { shopApi, formatRupees, qtyLabel, perUnit, searchProducts, isService, neverStocked, shopProfile, cap, stockState } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, PageHead, Chips, Empty, canManage } from '../../billing/parts.jsx';
import MenuStock from '../../billing/MenuStock.jsx';
import '../../billing/billing.css';

/** Stock: every item with its price and count; find, filter, and the stock jobs (stock in, rates, expiry, labels). */
export default function Stock() {
  const biz = useBiz();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') || 'all';
  const category = params.get('category') || '';
  const [q, setQ] = useState('');
  const { data: settings } = useShopSettings(biz._id);
  const { data: products, error, isLoading } = useShopProducts(biz._id);
  const { data: summary } = useQuery({ queryKey: ['qv-summary', biz._id, products?.length], queryFn: () => shopApi(biz._id, '/products-summary'), enabled: !!products });
  const profile = shopProfile(settings?.shopKind);
  const manage = canManage(settings);
  const owner = (settings?.access?.level ?? 0) >= 3; // only the owner may delete
  const queryClient = useQueryClient();

  async function remove(p) {
    const ok = await confirmAction({
      title: `Delete ${p.name}?`,
      message: 'It goes from your stock and its stock history is deleted. Old bills keep it. This can’t be undone.',
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await shopApi(biz._id, `/products/${p.id}`, { method: 'DELETE' });
      toast(`${p.name} deleted.`);
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
    } catch (e) {
      toast.error(e.message);
    }
  }

  const set = (k, v) => setParams((p) => { if (v && v !== 'all') p.set(k, v); else p.delete(k); return p; }, { replace: true });

  const rows = useMemo(() => {
    let list = products ?? [];
    if (filter === 'low') list = list.filter((p) => !isService(p) && !neverStocked(p) && p.reorderLevel > 0 && p.stockQty <= p.reorderLevel);
    else if (filter === 'out') list = list.filter((p) => !isService(p) && !neverStocked(p) && p.stockQty <= 0);
    else if (filter === 'favorite') list = list.filter((p) => p.favorite);
    else if (filter === 'service') list = list.filter(isService);
    else if (filter === 'nostock') list = list.filter(neverStocked);
    if (category) list = list.filter((p) => p.category === category);
    return q.trim() ? searchProducts(list, q, 2000) : [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [products, filter, category, q]);

  const hasPhotos = (products ?? []).some((p) => p.imageUrl);
  const notStocked = (products ?? []).filter(neverStocked).length;
  const tabs = [
    { key: 'all', label: 'All', count: 0 },
    { key: 'low', label: 'Low', count: summary?.low },
    { key: 'out', label: 'Out of stock', count: summary?.out },
    notStocked > 0 && { key: 'nostock', label: 'No stock yet', count: notStocked },
    summary?.favorite > 0 && { key: 'favorite', label: 'Tap buttons', count: 0 },
    (profile.services || summary?.service > 0) && { key: 'service', label: profile.kindLabels?.service ? `${profile.kindLabels.service}es` : 'Services', count: 0 },
  ].filter(Boolean);

  // a restaurant's menu has its own list, by section
  if (profile.menu) return <MenuStock biz={biz} settings={settings} profile={profile} products={products} error={error} isLoading={isLoading} manage={manage} owner={owner} onRemove={remove} />;

  return (
    <div className="qv-page">
      <PageHead title="Stock">
        <Link to="/billing/stock/in" className="btn-secondary"><TruckIcon size={15} /> Stock in</Link>
        {profile.rates && manage && <Link to="/billing/stock/rates" className="btn-secondary"><TagIcon size={15} /> Today’s rates</Link>}
        {(settings?.batchesEnabled || (products ?? []).some((p) => p.tracksBatches)) && <Link to="/billing/stock/expiry" className="btn-secondary"><ClockIcon size={15} /> Expiry</Link>}
        <Link to="/billing/stock/labels" className="btn-secondary"><PrinterIcon size={15} /> Labels</Link>
        <Link to="/billing/stock/new" className="btn"><PlusIcon size={15} /> Add {profile.item}</Link>
      </PageHead>

      <div className="qv-bills-tools">
        <Chips tabs={tabs} value={filter} onChange={(k) => set('filter', k)} />
        <div className="qv-row">
          {summary?.categories?.length > 0 && (
            <select value={category} onChange={(e) => set('category', e.target.value)} aria-label="Category" className="qv-select">
              <option value="">Every {profile.short?.category?.toLowerCase() || 'category'}</option>
              {summary.categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <label className="qv-search small">
            <SearchIcon size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { const code = q.trim(); if (e.key === 'Enter' && /^\d{8,14}$/.test(code) && !rows.length && canManage(settings)) navigate(`/billing/stock/new?barcode=${code}`); }}
              placeholder={(profile.searchHint || 'Search {n}').replace('{n}', String(products?.length ?? ''))} aria-label="Search stock" />
          </label>
        </div>
      </div>

      {error ? (
        <Empty title="Could not load stock">{error.message}</Empty>
      ) : isLoading ? (
        <Loader label="Loading stock" />
      ) : !rows.length ? (
        <Empty
          title={q || filter !== 'all' || category ? `No ${profile.items} match` : `No ${profile.items} yet`}
          action={/^\d{8,14}$/.test(q.trim())
            ? <Link to={`/billing/stock/new?barcode=${q.trim()}`} className="btn">Add {q.trim()} as a new {profile.item}</Link>
            : !q && filter === 'all' && !category && <Link to="/billing/stock/new" className="btn">Add the first {profile.item}</Link>}>
          {q || filter !== 'all' || category ? 'Try another search or filter.' : `Add ${profile.items} here or in the app. ${profile.tip}`}
        </Empty>
      ) : (
        <>
          <div className="qv-sheet">
            <table className="qv-list qv-list-stock">
              <thead>
                <tr>
                  <th>{cap(profile.item)}</th>
                  <th>Barcode</th>
                  <th className="n">Price</th>
                  {settings?.wholesaleEnabled && <th className="n">{settings.wholesaleLabel}</th>}
                  <th className="n">Cost</th>
                  <th className="n">In stock</th>
                  {manage && <th className="a-do"><span className="qv-sr">Edit or delete</span></th>}
                </tr>
              </thead>
              <tbody>
                  {rows.map((p) => {
                    const st = isService(p) ? null : stockState(p);
                    const packs = p.packs?.length ? p.packs.map((k) => `${k.name} ${formatRupees(k.pricePaise)}`).join(', ') : '';
                    const detail = [p.brand, p.category, profile.lineDetail(p), packs].filter(Boolean).join(', ');
                    const batches = p.tracksBatches ? p.batches?.filter((b) => b.qty > 0).length || 0 : 0;
                    return (
                      <tr key={p.id} onClick={() => navigate(`/billing/stock/${p.id}`)}>
                        <td className="a-main">
                          <div className={hasPhotos ? 'qv-with-thumb' : undefined}>
                            {hasPhotos && (p.imageUrl ? <img className="qv-thumb" src={p.imageUrl} alt="" loading="lazy" /> : <span className="qv-thumb" />)}
                            <div>
                              <Link to={`/billing/stock/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.name}</Link>
                              {detail && <small>{detail}</small>}
                            </div>
                          </div>
                        </td>
                        <td className="a-code">{p.barcode}</td>
                        <td className="n a-amt">{formatRupees(p.pricePaise)}{p.unit !== 'pcs' && <small> {perUnit(p.unit)}</small>}{p.kgPricePaise != null && <div>{formatRupees(p.kgPricePaise)}<small> per kg</small></div>}</td>
                        {settings?.wholesaleEnabled && <td className="n a-trade">{p.wholesalePricePaise != null ? formatRupees(p.wholesalePricePaise) : ''}</td>}
                        <td className="n a-cost">{p.costPaise != null ? formatRupees(p.costPaise) : <span className="qv-faint">Not set</span>}{p.kgPricePaise != null && <div>{p.kgCostPaise != null ? formatRupees(p.kgCostPaise) : <span className="qv-faint">Not set</span>}</div>}</td>
                        <td className="n a-stock">
                          {isService(p) ? '' : st ? <span className={`t-${st.tone}`}>{st.tone === 'amber' ? `${qtyLabel(p.stockQty, p.unit)}, low` : st.text}</span> : <>{qtyLabel(p.stockQty, p.unit)}<span className="qv-phone-only"> in stock</span></>}
                          {batches > 0 && <small>{batches} {batches === 1 ? 'batch' : 'batches'}</small>}
                        </td>
                        {manage && (
                          <td className="a-do" onClick={(e) => e.stopPropagation()}>
                            <div>
                              <Link to={`/billing/stock/${p.id}/edit`} className="qv-do" aria-label={`Edit ${p.name}`} title="Edit"><EditIcon size={16} /></Link>
                              {owner && <button type="button" className="qv-do del" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => remove(p)}><TrashIcon size={16} /></button>}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {summary && filter === 'all' && !category && !q && <p className="qv-foot">{summary.all} {summary.all === 1 ? profile.item : profile.items}. Counted stock is worth {formatRupees(summary.stockValuePaise)}.</p>}
        </>
      )}
    </div>
  );
}
