import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { Loader, PlusIcon, TrashIcon } from '../../ui.jsx';
import { generateInStoreEan13 } from '../../billing/barcodeEncode.js';
import { shopApi, parseRupeesInput, shopProfile, unitChoices, barcodeSvg, monthValue, lookupBarcode, uploadShopPhoto, copyPhotoFromWeb } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, PageHead, Seg, Field, canManage } from '../../billing/parts.jsx';
import '../../billing/billing.css';

const GST = [0, 5, 12, 18, 28];
const money = (paise) => (paise == null ? '' : String(paise / 100));

/** Add an item, or edit one (/billing/stock/:id/edit). Same fields and rules as the app's product form. */
export default function ItemForm() {
  const biz = useBiz();
  const { id } = useParams();
  const editing = !!id;
  const [params] = useSearchParams();
  const scanned = editing ? '' : (params.get('barcode') ?? '').replace(/\D/g, '');
  const fromSale = params.get('from') === 'sale';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data: products } = useShopProducts(biz._id);
  const { data: existing, error: loadError } = useQuery({
    queryKey: ['qv-product', biz._id, id],
    queryFn: () => shopApi(biz._id, `/products/${id}`).then((r) => r.product),
    enabled: editing,
  });
  if (loadError) return <div className="qv-empty card"><h2>Could not open this item</h2><p>{loadError.message}</p><Link className="btn" to="/billing/stock">Stock</Link></div>;
  if (!settings || (editing && !existing)) return <Loader label="Opening" />;
  return (
    <Form
      key={existing?.updatedAt ?? 'new'}
      biz={biz}
      settings={settings}
      product={existing}
      scanned={scanned}
      fromSale={fromSale}
      categories={[...new Set((products ?? []).map((p) => p.category).filter(Boolean))].sort()}
      onSaved={(p) => {
        queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
        queryClient.setQueryData(['qv-product', biz._id, p.id], p);
        // Scanned at New sale: back to the sale with the new item in the cart, like the app.
        if (fromSale && !editing) navigate('/billing/new', { state: { addProductId: p.id } });
        else navigate(`/billing/stock/${p.id}`, { replace: editing });
      }}
    />
  );
}

function Form({ biz, settings, product, categories, onSaved, scanned, fromSale }) {
  const profile = shopProfile(settings.shopKind);
  const editing = !!product;
  const [kind, setKind] = useState(product?.kind ?? profile.newItemKind ?? 'goods');
  const [barcodeMode, setBarcodeMode] = useState(editing || scanned ? 'own' : 'make');
  const [barcode, setBarcode] = useState(product?.barcode ?? (scanned || generateInStoreEan13()));
  const [photo, setPhoto] = useState(product?.imageUrl ?? '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNote, setPhotoNote] = useState(null);
  const [found, setFound] = useState(null); // barcode lookup: { match, product?, suggestion? }
  const looked = useRef('');
  const fileRef = useRef(null);
  const [name, setName] = useState(product?.name ?? '');
  const [price, setPrice] = useState(money(product?.pricePaise));
  const [cost, setCost] = useState(money(product?.costPaise));
  const [mrp, setMrp] = useState(money(product?.mrpPaise));
  const [wholesale, setWholesale] = useState(money(product?.wholesalePricePaise));
  const [unit, setUnit] = useState(product?.unit ?? profile.defaultUnit);
  const [stock, setStock] = useState(editing ? String(product.stockQty) : '');
  const [reorder, setReorder] = useState(product?.reorderLevel ? String(product.reorderLevel) : '');
  const [tracks, setTracks] = useState(product ? !!product.tracksBatches : !!settings.batchesEnabled);
  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState('');
  const [gstRate, setGstRate] = useState(product ? product.gstRate : settings.gstin ? profile.defaultGst : null);
  const [hsn, setHsn] = useState(product?.hsn ?? '');
  const [packs, setPacks] = useState(() => (product?.packs ?? []).map((k) => ({ name: k.name, size: String(k.size), price: money(k.pricePaise), wholesale: money(k.wholesalePricePaise) })));
  const [favorite, setFavorite] = useState(!!product?.favorite);
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [color, setColor] = useState(product?.color ?? '');
  const [notes, setNotes] = useState(product?.notes ?? '');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const service = kind === 'service';
  const units = unitChoices(profile, unit);
  const batchesOn = settings.batchesEnabled || product?.tracksBatches || settings.shopKind === 'medical';
  const unitWord = unit === 'pcs' ? '' : ` ${unit}`;

  useEffect(() => { if (service) setTracks(false); }, [service]);

  const presets = useMemo(() => profile.packs.filter((k) => k.units.includes(unit) && !packs.some((p) => p.name.toLowerCase() === k.name.toLowerCase())), [profile, unit, packs]);

  // A barcode the shop doesn't have yet: ask the server (this shop's list, then public product
  // databases) and fill in what it finds. The price stays the shop's to set.
  async function runLookup(raw) {
    const code = String(raw ?? '').replace(/\D/g, '');
    if (editing || !/^\d{8,14}$/.test(code) || looked.current === code) return;
    looked.current = code;
    setFound({ match: 'looking' });
    try {
      const r = await lookupBarcode(biz._id, code);
      if (looked.current !== code) return;
      setFound(r);
      if (r.match !== 'public') return;
      const s = r.suggestion;
      setName((v) => v || s.name || '');
      setBrand((v) => v || s.brand || '');
      setCategory((v) => v || s.category || '');
      if (s.suggestedPrice != null && Number.isFinite(s.suggestedPrice) && (s.suggestedPriceCurrency ?? 'INR') === 'INR') setPrice((v) => v || String(s.suggestedPrice));
      if (s.imageUrl && !photo) {
        setPhotoBusy(true);
        const url = await copyPhotoFromWeb(biz._id, s.imageUrl);
        setPhotoBusy(false);
        if (url) { setPhoto((v) => v || url); setPhotoNote('Photo found online. Change it if it is not right.'); }
        else setPhotoNote('A photo was found online but could not be copied. Add your own.');
      }
    } catch {
      if (looked.current === code) setFound(null);
    }
  }
  useEffect(() => { if (scanned) runLookup(scanned); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function pickPhoto(file) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoNote(null);
    try {
      setPhoto(await uploadShopPhoto(biz._id, file));
    } catch (x) {
      setPhotoNote(x.message || 'Could not upload the photo.');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    const priceR = parseRupeesInput(price);
    if (!name.trim()) return setError(`Enter the ${profile.item}’s name.`);
    if (priceR == null) return setError('Enter the selling price.');
    const code = barcode.replace(/\s/g, '');
    if (!/^\d{8,14}$/.test(code)) return setError('The barcode must be 8 to 14 digits.');
    if (photoBusy) return setError('Wait for the photo to finish uploading.');
    const stockN = stock.trim() === '' ? 0 : Number(stock);
    if (!service && (!Number.isFinite(stockN) || stockN < 0 || (unit === 'pcs' && !Number.isInteger(stockN)))) return setError(unit === 'pcs' ? 'Stock must be a whole number.' : 'Enter the stock as a number.');
    const reorderN = reorder.trim() === '' ? 0 : Number(reorder);
    if (!Number.isFinite(reorderN) || reorderN < 0) return setError('Enter the low-stock level as a number.');
    const packList = [];
    for (const k of packs) {
      if (!k.name.trim() && !k.size && !k.price) continue;
      const size = Number(k.size);
      const kp = parseRupeesInput(k.price);
      if (!k.name.trim() || !(size > 0) || kp == null) return setError('Each pack needs a name, how many are in it, and a price.');
      packList.push({ name: k.name.trim(), size, priceRupees: kp, ...(k.wholesale !== '' && parseRupeesInput(k.wholesale) != null ? { wholesaleRupees: parseRupeesInput(k.wholesale) } : {}) });
    }
    if (!editing && tracks && !service && stockN > 0 && batchNo.trim() && !expiry) return setError('Enter the batch’s expiry month.');

    const body = {
      name: name.trim(),
      barcode: code,
      priceRupees: priceR,
      costRupees: cost.trim() === '' ? null : parseRupeesInput(cost),
      unit,
      kind,
      reorderLevel: service ? 0 : reorderN,
      favorite,
      packs: packList,
      brand, category, sku, color, notes,
      ...(settings.wholesaleEnabled ? { wholesaleRupees: wholesale.trim() === '' ? null : parseRupeesInput(wholesale) } : {}),
      ...(settings.gstin || product?.gstRate != null ? { gstRate, hsn } : {}),
      mrpRupees: mrp.trim() === '' ? null : parseRupeesInput(mrp),
      ...(batchesOn ? { tracksBatches: tracks && !service } : {}),
    };
    if (editing ? photo !== (product.imageUrl ?? '') : photo) body.imageUrl = photo || null;
    // Stock by batch changes on Stock in or the batch, not here.
    if (!editing) {
      body.stockQty = service ? 0 : stockN;
      if (tracks && !service && stockN > 0) body.batch = { batchNo: batchNo.trim() || undefined, expiry: expiry || undefined, mrpRupees: mrp.trim() === '' ? undefined : parseRupeesInput(mrp) };
    } else if (!product.tracksBatches && !service && stockN !== product.stockQty) {
      body.stockQty = stockN;
    }
    setSaving(true);
    try {
      const res = await shopApi(biz._id, editing ? `/products/${product.id}` : '/products', { method: editing ? 'PATCH' : 'POST', body });
      onSaved(res.product);
    } catch (x) {
      setError(x.message || 'Could not save');
      setSaving(false);
    }
  }

  const setPack = (i, patch) => setPacks((list) => list.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const fields = profile.fields;

  return (
    <form className="qv-page" onSubmit={save}>
      <PageHead
        crumbs={[{ label: 'Stock', to: '/billing/stock' }, ...(editing ? [{ label: product.name, to: `/billing/stock/${product.id}` }] : []), { label: editing ? 'Edit' : `Add ${profile.item}` }]}
        title={editing ? `Edit ${product.name}` : `Add ${profile.item}`}>
        <Link to={editing ? `/billing/stock/${product.id}` : fromSale ? '/billing/new' : '/billing/stock'} className="btn-secondary">{fromSale ? 'Back to the sale' : 'Cancel'}</Link>
        <button type="submit" className="btn qv-gold" disabled={saving}>{saving ? 'Saving…' : `Save ${profile.item}`}</button>
      </PageHead>
      {editing && !canManage(settings) && <div className="qv-note">Your access can add stock but not change items. Ask the owner.</div>}
      {error && <div className="qv-error" role="alert">{error}</div>}

      <div className="qv-form-grid">
        <section className="card qv-section">
          <h2>Basics</h2>
          {(profile.services || service) && (
            <Field label="What is it?" hint={service ? profile.serviceHint : profile.kindLabels?.goodsHint ?? 'Kept in stock and counted.'}>
              <Seg options={[{ key: 'goods', label: profile.kindLabels?.goods ?? 'Item in stock' }, { key: 'service', label: profile.kindLabels?.service ?? 'Service / labour' }]} value={kind} onChange={setKind} small />
            </Field>
          )}
          <Field label="Name"><input autoFocus={!editing && !scanned} value={name} onChange={(e) => setName(e.target.value)} placeholder={profile.namePlaceholder} maxLength={200} /></Field>
          <div className="qv-photo-row">
            <div className="qv-photo">{photo ? <img src={photo} alt="" /> : <span>No photo</span>}</div>
            <div>
              <div className="qv-row">
                <button type="button" className="btn-secondary" disabled={photoBusy} onClick={() => fileRef.current?.click()}>{photoBusy ? 'Uploading…' : photo ? 'Change photo' : 'Add photo'}</button>
                {photo && !photoBusy && <button type="button" className="btn-link" onClick={() => { setPhoto(''); setPhotoNote(null); }}>Remove</button>}
              </div>
              <p className="qv-muted qv-small">{photoNote ?? 'Optional. Shown in your stock list and on the item.'}</p>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} aria-label="Product photo" />
            </div>
          </div>
          <div className="qv-two">
            <Field label={`Selling price (₹)${unitWord ? ` per${unitWord}` : ''}`}><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0" /></Field>
            <Field label="Cost price (₹)" hint="For profit. Only you see it."><input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
          </div>
          <div className="qv-two">
            {settings.wholesaleEnabled && (
              <Field label={`${settings.wholesaleLabel} price (₹)`} hint={profile.tradeHint}><input value={wholesale} onChange={(e) => setWholesale(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
            )}
            <Field label="MRP (₹)" hint="Printed on the bill, with how much the customer saved."><input value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
          </div>
          {units.length > 1 && (
            <Field label="Sold by">
              <Seg options={units} value={unit} onChange={setUnit} small />
            </Field>
          )}
          {(settings.gstin || product?.gstRate != null) && (
            <div className="qv-two">
              <Field label="GST (inside the price)">
                <select value={gstRate ?? ''} onChange={(e) => setGstRate(e.target.value === '' ? null : Number(e.target.value))}>
                  <option value="">Not set</option>
                  {[...new Set([...GST, ...(gstRate != null ? [gstRate] : [])])].map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
              </Field>
              <Field label="HSN code"><input value={hsn} onChange={(e) => setHsn(e.target.value)} inputMode="numeric" placeholder="4 to 8 digits" /></Field>
            </div>
          )}
        </section>

        <section className="card qv-section">
          <h2>Barcode</h2>
          {!editing && (
            <Seg options={[{ key: 'make', label: 'Make one for me' }, { key: 'own', label: 'It has a barcode' }]} value={barcodeMode} onChange={(m) => { setBarcodeMode(m); setBarcode(m === 'make' ? generateInStoreEan13() : ''); looked.current = ''; setFound(null); }} small />
          )}
          <Field label={barcodeMode === 'make' ? 'Shop barcode (print it on Labels)' : 'Barcode'} hint={barcodeMode === 'own' && !editing ? 'Click here and scan the pack with the barcode gun, or type the number.' : null}>
            <input value={barcode} onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ''); setBarcode(v); if (v !== looked.current) { looked.current = ''; setFound(null); } }} inputMode="numeric" className="mono" placeholder="8 to 14 digits" autoFocus={barcodeMode === 'own' && !editing && !scanned}
              onBlur={() => barcodeMode === 'own' && runLookup(barcode)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (barcodeMode === 'own') runLookup(barcode); } }} />
          </Field>
          {found?.match === 'looking' && <p className="qv-muted qv-small">Looking this barcode up…</p>}
          {found?.match === 'catalog' && (
            <div className="qv-note">Already in your stock as <Link to={`/billing/stock/${found.product.id}`}>{found.product.name}</Link>. Use a different barcode, or edit that one.</div>
          )}
          {found?.match === 'public' && <div className="qv-note ok">Found online: {found.suggestion.name}{found.suggestion.brand ? ` · ${found.suggestion.brand}` : ''}. Check the details and set your price.</div>}
          {found?.match === 'none' && <p className="qv-muted qv-small">Not found online. Fill in the details yourself.</p>}
          {fromSale && !service && <p className="qv-muted qv-small">Fill in Opening stock below, and it goes straight into the sale.</p>}
          {barcode.length >= 8 && <div className="qv-bars" dangerouslySetInnerHTML={{ __html: barcodeSvg(barcode, 44) }} />}

          {!service && (
            <>
              <h2 className="qv-h2-gap">Stock</h2>
              {batchesOn && (
                <label className="qv-check">
                  <input type="checkbox" checked={tracks} onChange={(e) => setTracks(e.target.checked)} />
                  Keep stock by batch and expiry
                </label>
              )}
              <div className="qv-two">
                <Field label={editing ? `In stock${unitWord ? ` (${unit})` : ''}` : `Opening stock${unitWord ? ` (${unit})` : ''}`} hint={editing && product.tracksBatches ? 'Kept by batch: change it on Stock in or a batch.' : editing ? 'A change here is saved in the history as a correction.' : 'Leave empty if you have none yet.'}>
                  <input value={stock} onChange={(e) => setStock(e.target.value)} inputMode="decimal" placeholder="0" disabled={editing && product.tracksBatches} />
                </Field>
                <Field label="Low stock at" hint="Shows as Low at or under this."><input value={reorder} onChange={(e) => setReorder(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
              </div>
              {!editing && tracks && Number(stock) > 0 && (
                <div className="qv-two">
                  <Field label="Batch no."><input value={batchNo} onChange={(e) => setBatchNo(e.target.value.toUpperCase())} placeholder="e.g. B2417" /></Field>
                  <Field label="Expiry"><input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} min={monthValue(new Date().toISOString())} /></Field>
                </div>
              )}
            </>
          )}
          <label className="qv-check"><input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} /> Tap button on New sale (for things sold without scanning)</label>
        </section>

        <section className="card qv-section">
          <h2>Pack sizes <small className="qv-muted">optional</small></h2>
          <p className="qv-muted qv-small">{profile.packHint}</p>
          {packs.map((k, i) => (
            <div key={i} className="qv-pack-row">
              <input value={k.name} onChange={(e) => setPack(i, { name: e.target.value })} placeholder={profile.packPlaceholder} aria-label="Pack name" />
              <input value={k.size} onChange={(e) => setPack(i, { size: e.target.value })} inputMode="decimal" placeholder={`How many${unitWord}`} aria-label="How many in one pack" />
              <input value={k.price} onChange={(e) => setPack(i, { price: e.target.value })} inputMode="decimal" placeholder="Price ₹" aria-label="Pack price" />
              {settings.wholesaleEnabled && <input value={k.wholesale} onChange={(e) => setPack(i, { wholesale: e.target.value })} inputMode="decimal" placeholder={`${settings.wholesaleLabel} ₹`} aria-label="Pack wholesale price" />}
              <button type="button" className="qv-icon-btn" aria-label="Remove pack" onClick={() => setPacks((l) => l.filter((_, j) => j !== i))}><TrashIcon size={15} /></button>
            </div>
          ))}
          {packs.length < 6 && (
            <div className="qv-chips">
              {presets.map((k) => (
                <button key={k.name} type="button" className="qv-chip" onClick={() => setPacks((l) => [...l, { name: k.name, size: String(k.size), price: '', wholesale: '' }])}>+ {k.name} of {k.size}{k.units[0] === 'pcs' ? '' : ` ${unit}`}</button>
              ))}
              <button type="button" className="qv-chip qv-chip-add" onClick={() => setPacks((l) => [...l, { name: '', size: '', price: '', wholesale: '' }])}><PlusIcon size={13} /> Other pack</button>
            </div>
          )}
        </section>

        <section className="card qv-section">
          <h2>Details <small className="qv-muted">optional</small></h2>
          <div className="qv-two">
            <Field label={fields.brand.replace(' (optional)', '')}><input value={brand} onChange={(e) => setBrand(e.target.value)} /></Field>
            <Field label={fields.category.replace(' (optional)', '')}>
              <input value={category} onChange={(e) => setCategory(e.target.value)} list="qv-categories" />
              <datalist id="qv-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          </div>
          <div className="qv-two">
            <Field label={fields.sku.replace(' (optional)', '')}><input value={sku} onChange={(e) => setSku(e.target.value)} /></Field>
            <Field label={fields.color.replace(' (optional)', '')}><input value={color} onChange={(e) => setColor(e.target.value)} /></Field>
          </div>
          <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={fields.notes} rows={3} maxLength={2000} /></Field>
        </section>
      </div>
    </form>
  );
}
