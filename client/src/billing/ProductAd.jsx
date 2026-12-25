import { useId, useRef, useState } from 'react';
import { Field, useShopProducts } from './parts.jsx';
import { barcodeKey, cap, formatRupees, parseRupeesInput, perUnit, searchProducts, uploadShopPhoto } from './lib.js';

const two = (n) => String(n).padStart(2, '0');
/** Today plus some days as YYYY-MM-DD, for the date box. */
export const isoDay = (days = 0, now = new Date()) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const dayText = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const MAX_AD_PHOTOS = 4;
const newAd = (product) => ({ product, photos: product.imageUrl ? [product.imageUrl] : [], offerPrice: '', details: '', validTill: '' });
const priceLabel = (p, paise = p.pricePaise) => `${formatRupees(paise)}${p.unit && p.unit !== 'pcs' ? ` ${perUnit(p.unit)}` : ''}`;

/** What is wrong with the ad, or null. */
export function adError(ad) {
  if (ad.offerPrice.trim()) {
    const rupees = parseRupeesInput(ad.offerPrice);
    if (rupees == null || rupees <= 0) return 'Enter the offer price in ₹.';
    if (Math.round(rupees * 100) >= ad.product.pricePaise) return `The offer price must be less than ${formatRupees(ad.product.pricePaise)}.`;
  }
  if (ad.validTill && ad.validTill < isoDay()) return 'The last day of the offer has already passed.';
  return null;
}

export function adPriceText(ad) {
  if (ad.offerPrice.trim() && !adError({ ...ad, validTill: '' })) {
    return `${priceLabel(ad.product, Math.round(parseRupeesInput(ad.offerPrice) * 100))} (was ${formatRupees(ad.product.pricePaise)})`;
  }
  return ad.product.pricePaise > 0 ? priceLabel(ad.product) : '';
}

/** The product's lines in the message, like the server writes them. */
export const adPreview = (ad) => [
  `*${ad.product.name}*`, adPriceText(ad), ad.details.trim(), ad.validTill && `Offer till ${dayText(ad.validTill)}`, 'See it here: (product link)',
].filter(Boolean).join('\n');

/** A WhatsApp message as the chat shows it: *words between stars* in bold. */
export const WaText = ({ children }) => children.split(/\*([^*\n]+)\*/).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t));

/** What is sent to the server. The first photo is the main one (WhatsApp's card). */
export const adBody = (ad) => ({
  productId: ad.product.id,
  ...(ad.offerPrice.trim() ? { offerPriceRupees: parseRupeesInput(ad.offerPrice) } : {}),
  ...(ad.details.trim() ? { details: ad.details.trim() } : {}),
  ...(ad.validTill ? { validTill: ad.validTill } : {}),
  photos: ad.photos,
});

/** The product shown in a WhatsApp offer (optional). onBusy: a photo is uploading. */
export function ProductAdEditor({ bizId, profile, ad, onChange, onBusy }) {
  return ad
    ? <Editor bizId={bizId} profile={profile} ad={ad} onChange={onChange} onBusy={onBusy} />
    : <Picker bizId={bizId} profile={profile} onPick={(p) => onChange(newAd(p))} />;
}

function Picker({ bizId, profile, onPick }) {
  const { data: products, error } = useShopProducts(bizId);
  const [q, setQ] = useState('');
  const results = q.trim() && products ? searchProducts(products, q, 6) : [];

  // A barcode gun types the code and presses Enter; Enter must not send the form.
  function onKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const key = barcodeKey(q);
    const byCode = key.length >= 8 ? products?.find((p) => barcodeKey(p.barcode) === key) : null;
    if (byCode ?? (results.length === 1 && results[0])) onPick(byCode ?? results[0]);
  }

  return (
    <div className="qv-ad">
      <Field label={`${cap(profile.item)} to show (optional)`} hint="Customers get its photo and price with a link.">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={`Type a ${profile.item} name${profile.menu ? '' : ' or scan a barcode'}`} />
      </Field>
      {error && <p className="qv-muted qv-small">Could not load your {profile.items}: {error.message}</p>}
      {results.map((p) => (
        <button key={p.id} type="button" className="qv-ad-result" onClick={() => onPick(p)}>
          <span className="qv-ad-thumb">{p.imageUrl && <img src={p.imageUrl} alt="" />}</span>
          <span className="qv-ad-name">{p.name}</span>
          <span className="qv-muted">{priceLabel(p)}</span>
        </button>
      ))}
      {q.trim() && products && !results.length && <p className="qv-muted qv-small">Nothing in your list matches “{q.trim()}”.</p>}
    </div>
  );
}

function Editor({ bizId, profile, ad, onChange, onBusy }) {
  const fileRef = useRef(null);
  const detailsId = useId();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const set = (patch) => onChange((prev) => (prev ? { ...prev, ...patch } : prev));
  const own = ad.product.imageUrl ?? '';

  const room = MAX_AD_PHOTOS - ad.photos.length;

  async function pickPhotos(files) {
    if (!files.length) return;
    setBusy(true);
    onBusy(true);
    setNote(files.length > room ? `Only ${MAX_AD_PHOTOS} photos fit. The rest were left out.` : null);
    try {
      for (const file of files.slice(0, room)) {
        const url = await uploadShopPhoto(bizId, file);
        onChange((prev) => (prev && prev.photos.length < MAX_AD_PHOTOS ? { ...prev, photos: [...prev.photos, url] } : prev));
      }
    } catch (x) {
      setNote(x.message || 'Could not upload the photo.');
    } finally {
      setBusy(false);
      onBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="qv-ad">
      <span className="qv-field-label">{cap(profile.item)} in this offer</span>
      <div className="qv-ad-picked">
        <div>
          <b>{ad.product.name}</b>
          <p className="qv-muted qv-small">Usual price {priceLabel(ad.product)}</p>
        </div>
        <button type="button" className="btn-link" disabled={busy} onClick={() => onChange(null)}>Remove {profile.item}</button>
      </div>
      <span className="qv-field-label">Photos ({ad.photos.length} of {MAX_AD_PHOTOS})</span>
      <div className="qv-ad-photos">
        {ad.photos.map((url, i) => (
          <div key={url} className="qv-ad-slot">
            <span className="qv-ad-thumb big"><img src={url} alt={`Photo ${i + 1}`} /></span>
            {i === 0 ? <small>Main photo</small> : <button type="button" className="btn-link" onClick={() => set({ photos: [url, ...ad.photos.filter((u) => u !== url)] })}>Make main</button>}
            <button type="button" className="btn-link" aria-label={`Remove photo ${i + 1}`} onClick={() => { setNote(null); set({ photos: ad.photos.filter((u) => u !== url) }); }}>Remove</button>
          </div>
        ))}
        {room > 0 && <button type="button" className="qv-ad-thumb big add" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Uploading…' : '+ Add photos'}</button>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void pickPhotos([...(e.target.files ?? [])])} aria-label="Photos for this offer" />
      </div>
      {own && room > 0 && !ad.photos.includes(own) && <button type="button" className="btn-link" disabled={busy} onClick={() => set({ photos: [...ad.photos, own] })}>Use the {profile.item}’s own photo</button>}
      <p className="qv-muted qv-small">WhatsApp shows the main photo. The link shows all of them.</p>
      {note && <div className="qv-error">{note}</div>}
      <div className="qv-two">
        <Field label="Offer price in ₹ (optional)" hint="Leave empty to show the usual price.">
          <input value={ad.offerPrice} onChange={(e) => set({ offerPrice: e.target.value })} inputMode="decimal" />
        </Field>
        <Field label="Last day (optional)" hint="After it, the link says the offer has ended.">
          <input type="date" value={ad.validTill} min={isoDay()} max={isoDay(365)} onChange={(e) => set({ validTill: e.target.value })} />
        </Field>
      </div>
      <div className="qv-field">
        <label className="qv-field-label" htmlFor={detailsId}>Details (optional)</label>
        <textarea id={detailsId} value={ad.details} onChange={(e) => set({ details: e.target.value })} rows={3} maxLength={500} placeholder="Size, flavour, what is special about it" />
      </div>
    </div>
  );
}
