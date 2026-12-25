// Product ads in WhatsApp offers: one product with its photo, price and details. The message
// carries a link to a public page (/api/offer/<shareToken>); WhatsApp shows that page's photo,
// name and price as a card in the chat. A wa.me link can't attach the photo itself.
import { InventoryProduct } from './models.js';
import { normalizeWhatsApp, rupees, startOfDay, waLink } from './billing.js';
import { bad, escapeHtml as e } from './common.js';
import { copyPhotoForLink, deleteStoredPhotos, locateOwnPhoto } from './r2.js';

const PROJECT = 'qevion';
const DAY = 24 * 60 * 60 * 1000;
export const MAX_AD_DETAILS = 500;
export const MAX_AD_PHOTOS = 4;

const PER = { kg: ' per kg', g: ' per g', l: ' per litre', ml: ' per ml', m: ' per metre' };
const priceText = (paise, unit) => `${rupees(paise)}${PER[unit] || ''}`;

const dayText = (date, timeZone) => new Date(date).toLocaleDateString('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });

/** What it costs now, and what it cost before when this is a special price. */
function adPrice(ad) {
  if (ad.offerPricePaise != null) return { now: priceText(ad.offerPricePaise, ad.unit), was: rupees(ad.pricePaise) };
  return ad.pricePaise > 0 ? { now: priceText(ad.pricePaise, ad.unit), was: null } : null;
}

/** The last moment of a "2026-12-27" day in the shop's time zone. Null when it isn't a real date. */
export function endOfDay(day, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const noon = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(noon.getTime()) || noon.toISOString().slice(0, 10) !== day) return null;
  return new Date(startOfDay(noon, timeZone).getTime() + DAY - 1);
}

/** The product part of the WhatsApp message, with the link last. */
export function adText(ad, url, timeZone) {
  const price = adPrice(ad);
  return [
    `*${ad.name.replace(/[*\s]+/g, ' ').trim()}*`,
    price && (price.was ? `${price.now} (was ${price.was})` : price.now),
    ad.details,
    ad.endsAt && `Offer till ${dayText(ad.endsAt, timeZone)}`,
    `See it here: ${url}`,
  ].filter(Boolean).join('\n');
}

/**
 * Checks what the app sent about the product and returns the ad to save (without its photos yet).
 * Body: { productId, offerPriceRupees?, details?, validTill?: 'YYYY-MM-DD', photos? }
 * photos: the product's own photo and photos just uploaded, main one first; left out = the product's own.
 */
export async function readAd(body, { businessId, timeZone, now = new Date() }) {
  const id = typeof body.productId === 'string' && /^[a-f\d]{24}$/i.test(body.productId) ? body.productId : null;
  const product = id && await InventoryProduct.findOne({ _id: id, businessId });
  if (!product) throw bad(400, 'This product is not in your stock list any more. Pick another one.');
  const ad = { productId: product._id, name: product.name, unit: product.unit, pricePaise: product.pricePaise };

  if (body.offerPriceRupees != null && body.offerPriceRupees !== '') {
    const paise = Math.round(Number(body.offerPriceRupees) * 100);
    if (!Number.isFinite(paise) || paise <= 0) throw bad(400, 'Enter the offer price in ₹');
    if (paise >= product.pricePaise) throw bad(400, `The offer price must be less than the usual price, ${rupees(product.pricePaise)}`);
    ad.offerPricePaise = paise;
  }
  const details = typeof body.details === 'string' ? body.details.trim() : '';
  if (details.length > MAX_AD_DETAILS) throw bad(400, `Details are too long (max ${MAX_AD_DETAILS} characters)`);
  if (details) ad.details = details;
  if (body.validTill) {
    const end = endOfDay(String(body.validTill), timeZone);
    if (!end) throw bad(400, 'Pick the last day of the offer');
    if (end < now) throw bad(400, 'The last day of the offer has already passed');
    if (end - now > 366 * DAY) throw bad(400, 'The last day of the offer can be at most a year from now');
    ad.endsAt = end;
  }
  let photos = product.imageUrl ? [product.imageUrl] : [];
  if (body.photos !== undefined) {
    if (!Array.isArray(body.photos) || body.photos.some((u) => typeof u !== 'string' || !u)) throw bad(400, 'photos must be a list of uploaded photos');
    photos = [...new Set(body.photos)];
    if (photos.length > MAX_AD_PHOTOS) throw bad(400, `An offer can have up to ${MAX_AD_PHOTOS} photos`);
    if (photos.some((u) => u !== product.imageUrl && !locateOwnPhoto(u, { project: PROJECT, businessId: String(businessId) }))) {
      throw bad(400, 'Upload the photo again: this one is not from your shop');
    }
  }
  return { ad, photos };
}

/**
 * The ad gets its own copies of its photos: changing or deleting the product later removes the
 * product's photo, and offers already sent must keep showing theirs.
 */
export async function adPhotos(urls, businessId) {
  const owner = { project: PROJECT, businessId: String(businessId) };
  const mine = urls.filter((u) => locateOwnPhoto(u, owner));
  const made = await Promise.allSettled(mine.map((u) => copyPhotoForLink(u, { ...owner, toKind: 'offers' })));
  const copies = made.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = made.find((r) => r.status === 'rejected');
  if (failed) {
    await deleteStoredPhotos(copies, { ...owner, kind: 'offers' });
    throw failed.reason;
  }
  // Uploaded only for this ad: the copies replace them.
  const used = new Set(await InventoryProduct.distinct('imageUrl', { businessId, imageUrl: { $in: mine } }));
  await deleteStoredPhotos(mine.filter((u) => !used.has(u)), owner);
  return copies;
}

export const serializeAd = (ad, url) => (ad ? {
  productId: String(ad.productId),
  name: ad.name,
  unit: ad.unit,
  pricePaise: ad.pricePaise,
  offerPricePaise: ad.offerPricePaise ?? null,
  details: ad.details ?? null,
  photos: ad.photos ?? [],
  endsAt: ad.endsAt ?? null,
  url,
} : null);

const CSS = `
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1A1F27;background:#EEF0F3}
  main{width:calc(100% - 32px);max-width:400px;margin:16px auto;background:#fff;border:1px solid #DDE1E7;border-radius:8px;overflow:hidden}
  .photo{display:block;width:100%;max-height:400px;object-fit:contain;background:#F7F8FA;border-bottom:1px solid #E6E9EE}
  .photos{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;background:#F7F8FA;border-bottom:1px solid #E6E9EE}
  .photos:focus-visible{outline:3px solid #12305C;outline-offset:-3px}
  .photos figure{position:relative;flex:0 0 88%;margin:0;scroll-snap-align:center}
  .photos img{display:block;width:100%;height:340px;object-fit:contain}
  .photos figcaption{position:absolute;right:8px;bottom:8px;padding:2px 8px;border-radius:4px;background:rgba(26,31,39,.75);color:#fff;font-size:12px}
  .in{padding:16px}
  .shop{margin:0 0 4px;font-size:13px;color:#4C5563}
  h1{margin:0;font-size:20px;line-height:1.3;font-weight:600;overflow-wrap:anywhere}
  .price{margin:8px 0 0;font-size:24px;line-height:1.3;font-weight:600;color:#12305C}
  .price s{margin-left:8px;font-size:15px;font-weight:400;color:#667080}
  .till{margin:4px 0 0;font-size:14px;color:#4C5563}
  .details{margin:12px 0 0;white-space:pre-line;overflow-wrap:anywhere}
  .ended{margin:12px 0 0;padding:10px 12px;border-radius:6px;background:#FDF0D8;color:#7A4A00;font-weight:600}
  .ask{display:block;margin:16px 0 0;padding:13px;border-radius:8px;background:#0B6B5E;color:#fff;text-align:center;text-decoration:none;font-weight:600}
  .ask:focus-visible{outline:3px solid #12305C;outline-offset:2px}
  .addr{margin:16px 0 0;padding-top:12px;border-top:1px solid #E6E9EE;font-size:13px;color:#4C5563}
  .addr b{display:block;font-size:14px;font-weight:600;color:#1A1F27}`;

const shell = (head, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">${head}<style>${CSS}</style></head><body><main>${body}</main></body></html>`;

export const offerGoneHtml = () => shell('<title>Offer not available</title>', '<div class="in"><h1>Offer not available</h1><p class="details">This offer link is not active any more.</p></div>');

/** The page a customer opens. shop: { name, address, phone } (phone may hold two numbers). */
export function offerHtml(ad, shop, { url, timeZone, now = new Date() }) {
  const ended = !!ad.endsAt && ad.endsAt < now;
  const price = ended ? null : adPrice(ad);
  const till = !ended && ad.endsAt ? `Offer till ${dayText(ad.endsAt, timeZone)}` : '';
  const to = String(shop.phone || '').split(/[/,;]/).map(normalizeWhatsApp).find(Boolean);
  const title = price ? `${ad.name}: ${price.now}` : ad.name;
  const about = ended ? `This offer has ended. ${shop.name}`
    : [price?.was && `Was ${price.was}`, till, shop.name].filter(Boolean).join(' · ');
  const ask = ended ? `Hello, is ${ad.name} available?` : `Hello, I saw your offer on ${ad.name}${price ? ` (${price.now})` : ''}. Is it available?`;
  const photos = ad.photos ?? [];
  // More than one: swipe sideways; the edge of the next photo shows there are more.
  const gallery = photos.length > 1
    ? `<div class="photos" tabindex="0" role="group" aria-label="Photos of ${e(ad.name)}">${photos.map((p, i) => `<figure><img src="${e(p)}" alt="${e(ad.name)}, photo ${i + 1}"><figcaption>${i + 1} of ${photos.length}</figcaption></figure>`).join('')}</div>`
    : photos.length ? `<img class="photo" src="${e(photos[0])}" alt="${e(ad.name)}">` : '';
  const head = `<title>${e(title)} · ${e(shop.name)}</title>
<meta name="description" content="${e(about)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${e(shop.name)}"><meta property="og:url" content="${e(url)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(about)}">
${photos.length ? `<meta property="og:image" content="${e(photos[0])}"><meta property="og:image:alt" content="${e(ad.name)}"><meta name="twitter:card" content="summary_large_image">` : ''}`;
  return shell(head, `${gallery}
<div class="in">
  <p class="shop">${e(shop.name)}</p>
  <h1>${e(ad.name)}</h1>
  ${price ? `<p class="price">${e(price.now)}${price.was ? `<s>${e(price.was)}</s>` : ''}</p>` : ''}
  ${till ? `<p class="till">${e(till)}</p>` : ''}
  ${ended ? '<p class="ended">This offer has ended</p>' : ''}
  ${ad.details ? `<p class="details">${e(ad.details)}</p>` : ''}
  ${to ? `<a class="ask" href="${e(waLink(to, ask))}">Ask on WhatsApp</a>` : ''}
  ${shop.address || shop.phone ? `<p class="addr"><b>${e(shop.name)}</b>${[shop.address, shop.phone].filter(Boolean).map(e).join('<br>')}</p>` : ''}
</div>`);
}
