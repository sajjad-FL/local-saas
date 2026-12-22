import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { Loader } from '../../ui.jsx';
import { shopApi, formatRupees, qtyLabel, expiryLabel } from '../../billing/lib.js';
import { useShopProducts, PageHead, Tabs, Empty, Stat } from '../../billing/parts.jsx';
import { AdjustStock } from './Item.jsx';
import '../../billing/billing.css';

const WINDOWS = [{ key: 30, label: '30 days' }, { key: 90, label: '90 days' }, { key: 180, label: '6 months' }];

/** Medicines running out of date: expired batches first, then the ones expiring soon. */
export default function Expiry() {
  const biz = useBiz();
  const queryClient = useQueryClient();
  const [days, setDays] = useState(90);
  const [open, setOpen] = useState(null); // { product, batch }
  const [msg, setMsg] = useState(null);
  const { data: products } = useShopProducts(biz._id);
  const { data, error, isLoading } = useQuery({ queryKey: ['qv-expiring', biz._id, days], queryFn: () => shopApi(biz._id, `/batches/expiring?days=${days}`) });

  const pick = (row) => {
    const product = (products ?? []).find((p) => p.id === row.productId);
    const batch = product?.batches.find((b) => b.batchNo === row.batchNo);
    if (product && batch) setOpen({ product, batch });
  };

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Stock', to: '/billing/stock' }, { label: 'Expiry' }]} title="Expiry" kicker="Batches with stock that are expired or expire soon" />
      {msg && <div className="qv-toast ok" role="status">{msg}</div>}
      {data && (
        <div className="card qv-stats">
          <Stat label="Expired" value={data.expired} tone={data.expired ? 'red' : null} />
          <Stat label={`Expiring in ${WINDOWS.find((w) => w.key === days).label}`} value={data.soon} tone={data.soon ? 'amber' : null} />
          <Stat label="Worth" value={formatRupees(data.valuePaise)} sub="at cost, or MRP" />
        </div>
      )}
      <Tabs tabs={WINDOWS} value={days} onChange={setDays} label="Expiring within" />
      {error ? <Empty title="Could not load">{error.message}</Empty> : isLoading ? <Loader label="Loading" /> : !data.items.length ? (
        <Empty title="Nothing expiring">No batch with stock expires in this time.</Empty>
      ) : (
        <div className="card qv-table-wrap">
          <table className="qv-table plain">
            <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="n">Qty</th><th className="n">Worth</th><th /></tr></thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={`${b.productId}-${b.batchNo}`} className={b.expired ? 'bad' : ''}>
                  <td><Link to={`/billing/stock/${b.productId}`}>{b.name}</Link></td>
                  <td className="mono">{b.batchNo}</td>
                  <td>{expiryLabel(b.expiry)} {b.expired ? <span className="badge red">Expired</span> : <span className="badge amber">Soon</span>}</td>
                  <td className="n b">{qtyLabel(b.qty, b.unit)}</td>
                  <td className="n">{b.costPaise ?? b.mrpPaise ? formatRupees(Math.round(b.qty * (b.costPaise ?? b.mrpPaise))) : '—'}</td>
                  <td className="n"><button type="button" className="btn-link" onClick={() => pick(b)}>{b.expired ? 'Remove' : 'Change'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="qv-hint">Remove expired stock, or send it back to the supplier for credit. New sale warns before selling an expired batch.</p>

      {open && (
        <AdjustStock
          biz={biz}
          product={open.product}
          batch={open.batch}
          onClose={() => setOpen(null)}
          onDone={(_, text) => {
            setOpen(null);
            setMsg(text);
            queryClient.invalidateQueries({ queryKey: ['qv-expiring', biz._id] });
            queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
          }}
        />
      )}
    </div>
  );
}
