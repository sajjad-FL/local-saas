import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { Loader } from '../../ui.jsx';
import { shopApi } from '../../billing/lib.js';
import { useShopSettings, PageHead, Field, Seg, canManage, takesDues } from '../../billing/parts.jsx';
import '../../billing/billing.css';

/** The shop's one or two numbers are saved together, as the bill prints them: "9523453222 / 9523452888". */
const splitPhones = (phone) => {
  const [first, ...rest] = (phone ?? '').split('/').map((p) => p.trim());
  return [first, rest.join(' ').trim()];
};
const joinPhones = (...phones) => phones.map((p) => p.trim()).filter(Boolean).join(' / ');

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
    shopName: s.shopName ?? '', address: s.address ?? '', phone: splitPhones(s.phone)[0], phone2: splitPhones(s.phone)[1], upiId: s.upiId ?? '', billFooter: s.billFooter ?? '',
    billNoStyle: s.billNoStyle, paper: s.paper, creditEnabled: s.creditEnabled, wholesaleEnabled: s.wholesaleEnabled, wholesaleLabel: s.wholesaleLabel ?? 'Wholesale',
    batchesEnabled: s.batchesEnabled, gstin: s.gstin ?? '', licenceNo: s.licenceNo ?? '',
  });
  const [saving, setSaving] = useState(false);
  const manage = canManage(s);
  const owner = !!s.access?.owner;
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const medical = s.shopKind === 'medical';
  const restaurant = s.shopKind === 'restaurant'; // its bill is the short counter receipt

  async function save(e) {
    e.preventDefault();
    const body = {};
    const { phone2, ...fields } = v;
    fields.phone = joinPhones(v.phone, phone2);
    for (const [k, val] of Object.entries(fields)) {
      const before = k === 'wholesaleLabel' ? (s.wholesaleLabel ?? 'Wholesale') : (s[k] ?? (typeof val === 'string' ? '' : s[k]));
      if (val !== before) body[k] = typeof val === 'string' ? val.trim() : val;
    }
    if (!owner) delete body.shopName;
    if (!Object.keys(body).length) return toast.info('Nothing changed.');
    setSaving(true);
    try {
      const res = await shopApi(biz._id, '/settings', { method: 'PATCH', body });
      queryClient.setQueryData(['qv-settings', biz._id], res.settings);
      if (body.shopName) queryClient.invalidateQueries({ queryKey: ['businesses'] }); // the name in the menu and top bar
      toast('Settings saved. New bills use them.');
    } catch (x) {
      toast.error(x.message);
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
      <fieldset className="qv-form-grid qv-fieldset" disabled={!manage}>
        <section className="card qv-section">
          <h2>On the bill</h2>
          <Field label="Shop name" hint={owner ? null : 'Only the owner can rename the shop.'}><input value={v.shopName} onChange={set('shopName')} disabled={!owner} maxLength={100} /></Field>
          <Field label="Address" hint={restaurant ? 'Not printed on the restaurant bill.' : null}><textarea value={v.address} onChange={set('address')} rows={2} maxLength={300} /></Field>
          <div className="qv-two">
            <Field label="Phone on the bill"><input type="tel" value={v.phone} onChange={set('phone')} maxLength={18} /></Field>
            <Field label="Second phone on the bill"><input type="tel" value={v.phone2} onChange={set('phone2')} maxLength={18} placeholder="Optional" /></Field>
          </div>
          <Field label="UPI ID" hint="For the UPI QR at New sale and the pay link on bills."><input value={v.upiId} onChange={set('upiId')} placeholder="shopname@okaxis" /></Field>
          <Field label="Line at the bottom of the bill"><input value={v.billFooter} onChange={set('billFooter')} maxLength={200} placeholder="Thank you for shopping with us!" /></Field>
          <div className="qv-two">
            <Field label="GSTIN" hint={restaurant ? 'Printed at the top of the bill.' : 'Set it and bills become tax invoices with the GST split.'}><input value={v.gstin} onChange={set('gstin')} placeholder="Optional" className="mono" /></Field>
            {(medical || s.licenceNo) && <Field label="Drug licence no."><input value={v.licenceNo} onChange={set('licenceNo')} maxLength={60} /></Field>}
          </div>
        </section>
        <section className="card qv-section">
          <h2>Bills and printing</h2>
          <Field label="Bill numbers"><Seg options={[{ key: 'fy', label: `By year (${s.fy}/0001)` }, { key: 'short', label: 'Short (1, 2, 3…)' }]} value={v.billNoStyle} onChange={set('billNoStyle')} small /></Field>
          <Field label="Paper" hint="Print on the website uses this size."><Seg options={[{ key: '58', label: '58 mm roll' }, { key: '80', label: '80 mm roll' }, { key: 'a4', label: 'A4' }]} value={v.paper} onChange={set('paper')} small /></Field>
          <h2 className="qv-h2-gap">Selling</h2>
          {takesDues(biz) && <label className="qv-check"><input type="checkbox" checked={v.creditEnabled} onChange={set('creditEnabled')} /> Udhaar / Baki (pay later): customers can pay part now and the rest later. See who owes how much and remind them.</label>}
          <label className="qv-check"><input type="checkbox" checked={v.wholesaleEnabled} onChange={set('wholesaleEnabled')} /> A second, lower price for bulk buyers</label>
          {v.wholesaleEnabled && <Field label="Name for that price"><input value={v.wholesaleLabel} onChange={set('wholesaleLabel')} maxLength={20} /></Field>}
          {(medical || s.batchesEnabled) && <label className="qv-check"><input type="checkbox" checked={v.batchesEnabled} onChange={set('batchesEnabled')} /> New {medical ? 'medicines' : 'items'} keep stock by batch and expiry</label>}
        </section>
      </fieldset>
    </form>
  );
}
