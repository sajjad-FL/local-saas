import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { Loader } from '../../ui.jsx';
import { shopApi } from '../../billing/lib.js';
import { useShopSettings, PageHead, Field, Seg, canManage } from '../../billing/parts.jsx';
import '../../billing/billing.css';

/** The shop's billing settings, the same ones as Settings in the app. */
export default function ShopSettings() {
  const biz = useBiz();
  const { data: settings } = useShopSettings(biz._id);
  if (!settings) return <Loader label="Loading settings" />;
  return <Form biz={biz} settings={settings} />;
}

function Form({ biz, settings }) {
  const queryClient = useQueryClient();
  const s = settings;
  const [v, setV] = useState({
    shopName: s.shopName ?? '', address: s.address ?? '', phone: s.phone ?? '', upiId: s.upiId ?? '', billFooter: s.billFooter ?? '',
    billNoStyle: s.billNoStyle, paper: s.paper, creditEnabled: s.creditEnabled, wholesaleEnabled: s.wholesaleEnabled, wholesaleLabel: s.wholesaleLabel ?? 'Wholesale',
    batchesEnabled: s.batchesEnabled, gstin: s.gstin ?? '', licenceNo: s.licenceNo ?? '',
  });
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const manage = canManage(s);
  const owner = !!s.access?.owner;
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const medical = s.shopKind === 'medical';

  async function save(e) {
    e.preventDefault();
    const body = {};
    for (const [k, val] of Object.entries(v)) {
      const before = k === 'wholesaleLabel' ? (s.wholesaleLabel ?? 'Wholesale') : (s[k] ?? (typeof val === 'string' ? '' : s[k]));
      if (val !== before) body[k] = typeof val === 'string' ? val.trim() : val;
    }
    if (!owner) delete body.shopName;
    if (!Object.keys(body).length) return setMsg('Nothing changed.');
    setSaving(true);
    setErr(null);
    try {
      const res = await shopApi(biz._id, '/settings', { method: 'PATCH', body });
      queryClient.setQueryData(['qv-settings', biz._id], res.settings);
      setMsg('Settings saved. New bills use them.');
    } catch (x) {
      setErr(x.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="qv-page" onSubmit={save}>
      <PageHead title="Shop settings" kicker={`${s.shopKindLabel} · bills for FY ${s.fy}`}>
        {manage && <button type="submit" className="btn qv-gold" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>}
      </PageHead>
      {!manage && <div className="qv-note">Only the owner or a manager can change these.</div>}
      {msg && <div className="qv-toast ok" role="status">{msg}</div>}
      {err && <div className="qv-error" role="alert">{err}</div>}
      <fieldset className="qv-form-grid qv-fieldset" disabled={!manage}>
        <section className="card qv-section">
          <h2>On the bill</h2>
          <Field label="Shop name" hint={owner ? null : 'Only the owner can rename the shop.'}><input value={v.shopName} onChange={set('shopName')} disabled={!owner} maxLength={100} /></Field>
          <Field label="Address"><textarea value={v.address} onChange={set('address')} rows={2} maxLength={300} /></Field>
          <div className="qv-two">
            <Field label="Phone on the bill"><input value={v.phone} onChange={set('phone')} maxLength={40} /></Field>
            <Field label="UPI ID" hint="For the UPI QR at New sale and the pay link on bills."><input value={v.upiId} onChange={set('upiId')} placeholder="shopname@okaxis" /></Field>
          </div>
          <Field label="Line at the bottom of the bill"><input value={v.billFooter} onChange={set('billFooter')} maxLength={200} placeholder="Thank you for shopping with us!" /></Field>
          <div className="qv-two">
            <Field label="GSTIN" hint="Set it and bills become tax invoices with the GST split."><input value={v.gstin} onChange={set('gstin')} placeholder="Optional" className="mono" /></Field>
            {(medical || s.licenceNo) && <Field label="Drug licence no."><input value={v.licenceNo} onChange={set('licenceNo')} maxLength={60} /></Field>}
          </div>
        </section>
        <section className="card qv-section">
          <h2>Bills and printing</h2>
          <Field label="Bill numbers"><Seg options={[{ key: 'fy', label: `By year (${s.fy}/0001)` }, { key: 'short', label: 'Short (1, 2, 3…)' }]} value={v.billNoStyle} onChange={set('billNoStyle')} small /></Field>
          <Field label="Paper" hint="Print on the website uses this size."><Seg options={[{ key: '58', label: '58 mm roll' }, { key: '80', label: '80 mm roll' }, { key: 'a4', label: 'A4' }]} value={v.paper} onChange={set('paper')} small /></Field>
          <h2 className="qv-h2-gap">Selling</h2>
          <label className="qv-check"><input type="checkbox" checked={v.creditEnabled} onChange={set('creditEnabled')} /> Credit (pay later): customers can owe you</label>
          <label className="qv-check"><input type="checkbox" checked={v.wholesaleEnabled} onChange={set('wholesaleEnabled')} /> A second, lower price for bulk buyers</label>
          {v.wholesaleEnabled && <Field label="Name for that price"><input value={v.wholesaleLabel} onChange={set('wholesaleLabel')} maxLength={20} /></Field>}
          {(medical || s.batchesEnabled) && <label className="qv-check"><input type="checkbox" checked={v.batchesEnabled} onChange={set('batchesEnabled')} /> New {medical ? 'medicines' : 'items'} keep stock by batch and expiry</label>}
        </section>
      </fieldset>
    </form>
  );
}
