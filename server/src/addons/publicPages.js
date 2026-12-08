// Public pages a printed QR opens. No login, server-rendered so they load fast on any phone.
//   /store/:slug   Store QR add-on: the shop with review, social and contact buttons
//   /v/:qrCode     Product QR add-on: a product's certificate (the ELQIVO label QR)
//   /p/:slug       Product QR add-on: same page by product slug (older links)
// A page only shows while its add-on is on and the business isn't paused.
import { Router } from 'express';
import { Business } from '../models/index.js';
import { ElqivoProduct } from './models.js';
import { escapeHtml as e, wrap } from './common.js';

const live = (biz, addon) => biz && biz.status !== 'suspended' && biz.addons?.[addon];

const CSS = `
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0;background:#FDF9F3;color:#1C1C18;line-height:1.5}
  main{max-width:560px;margin:0 auto;padding:28px 16px 48px}
  h1{font-family:Georgia,serif;font-size:1.9rem;line-height:1.2;margin:4px 0 6px}
  h2{font-family:Georgia,serif;font-size:1.2rem;margin:28px 0 12px}
  .muted{color:#6B5A54;margin:0 0 4px}
  .links{display:grid;gap:10px;margin-top:20px}
  .btn{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:14px;border:1px solid #E6D3CB;background:#fff;color:#1C1C18;text-decoration:none;font-weight:600}
  .btn small{display:block;font-weight:400;color:#6B5A54}
  .btn .ic{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:#fff;font-weight:700;flex:none}
  .btn.primary{background:#1C1C18;color:#fff;border-color:#1C1C18}.btn.primary small{color:#D9D2CC}
  .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
  .card{display:block;text-decoration:none;color:inherit;background:#fff;border:1px solid #E6D3CB;border-radius:12px;overflow:hidden}
  .card img{width:100%;aspect-ratio:1;object-fit:cover;display:block}
  .card span{display:block;padding:8px 10px;font-size:.9rem}
  .chip{display:inline-block;background:#F9DCD4;border-radius:999px;padding:4px 10px;font-size:.85rem;margin-right:8px}
  .gallery{display:grid;gap:12px}.gallery img{width:100%;border-radius:12px;border:1px solid #DCC1B9}
  footer{margin-top:36px;text-align:center;font-size:.8rem;color:#9A8B85}
`;

const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${e(title)}</title><style>${CSS}</style></head>
<body><main>${body}</main></body></html>`;

const notFound = (res, what) => res.status(404).type('html').send(page('Not available', `<h1>Not available</h1><p class="muted">This ${what} link isn't active any more.</p>`));

const BUTTONS = [
  ['googleReviewUrl', 'Rate us on Google', 'Your review helps others find us', '★', '#F4B400', true],
  ['whatsapp', 'WhatsApp us', 'Chat with the shop', 'W', '#25D366'],
  ['phone', 'Call', null, '☎', '#3B6D11'],
  ['mapsUrl', 'Directions', 'Open in Google Maps', '➤', '#4285F4'],
  ['instagram', 'Instagram', 'Follow us', 'IG', '#C13584'],
  ['facebook', 'Facebook', 'Like our page', 'f', '#1877F2'],
  ['youtube', 'YouTube', 'Watch our videos', '▶', '#FF0000'],
  ['website', 'Website', null, 'www', '#55423D'],
];

function hrefFor(key, value) {
  if (key === 'whatsapp') return `https://wa.me/${value}`;
  if (key === 'phone') return `tel:+${value}`;
  return value;
}

const prettyPhone = (d) => (d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`);

// The contact/social buttons; used on the store page and under each product certificate.
function linkButtons(store) {
  return BUTTONS.filter(([key]) => store?.[key]).map(([key, label, sub, icon, color, primary]) => {
    const subtitle = sub ?? (key === 'phone' ? prettyPhone(store[key]) : store[key].replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''));
    return `<a class="btn${primary ? ' primary' : ''}" href="${e(hrefFor(key, store[key]))}" target="_blank" rel="noopener">
      <span class="ic" style="background:${color}">${icon}</span><span>${e(label)}<small>${e(subtitle)}</small></span></a>`;
  }).join('\n');
}

export const publicPages = Router();

publicPages.get('/store/:slug', wrap(async (req, res) => {
  const biz = await Business.findOne({ storeSlug: String(req.params.slug) });
  if (!live(biz, 'storeQr')) return notFound(res, 'store');
  const s = biz.storePage || {};
  const products = live(biz, 'productQr')
    ? await ElqivoProduct.find({ businessId: biz._id }).sort({ createdAt: -1 }).limit(12)
    : [];
  const productGrid = products.length ? `<h2>Our collection</h2><div class="grid">${products.map((p) => `
    <a class="card" href="/v/${encodeURIComponent(p.qrCode)}">
      ${p.imageUrls?.[0] ? `<img src="${e(p.imageUrls[0])}" alt="${e(p.name)}" loading="lazy" />` : ''}
      <span>${e(p.name)}</span></a>`).join('')}</div>` : '';
  const buttons = linkButtons(s);
  res.type('html').send(page(biz.name, `
    <h1>${e(biz.name)}</h1>
    ${s.tagline ? `<p class="muted">${e(s.tagline)}</p>` : ''}
    ${s.address ? `<p class="muted">${e(s.address)}</p>` : ''}
    ${buttons ? `<div class="links">${buttons}</div>` : '<p class="muted">Links coming soon.</p>'}
    ${productGrid}
    <footer>Thanks for visiting ${e(biz.name)}</footer>`));
}));

async function productPage(res, product) {
  const biz = product && await Business.findById(product.businessId);
  if (!live(biz, 'productQr')) return notFound(res, 'certificate');
  const images = (product.imageUrls || []).map((url) => `<img src="${e(url)}" alt="${e(product.name)}" />`).join('\n');
  const store = live(biz, 'storeQr') && biz.storeSlug ? biz.storePage || {} : null;
  const storeBlock = store ? `<h2>From ${e(biz.name)}</h2>
    <div class="links"><a class="btn" href="/store/${e(biz.storeSlug)}"><span class="ic" style="background:#55423D">⌂</span><span>Visit the store<small>More from ${e(biz.name)}</small></span></a>
    ${linkButtons(store)}</div>` : '';
  res.type('html').send(page(`${product.name} · ${biz.name}`, `
    <div><span class="chip">${e(product.categoryLabel || product.clothType || 'Fabric')}</span><span class="chip">${e(product.availability)}</span></div>
    <h1>${e(product.name)}</h1>
    <p class="muted">${e(product.qrCode)} · ${e(biz.name)}</p>
    ${product.description ? `<p>${e(product.description)}</p>` : ''}
    <div class="gallery">${images}</div>
    ${storeBlock}`));
}

publicPages.get('/v/:qrCode', wrap(async (req, res) => productPage(res, await ElqivoProduct.findOne({ qrCode: String(req.params.qrCode) }))));
publicPages.get('/p/:slug', wrap(async (req, res) => productPage(res, await ElqivoProduct.findOne({ publicSlug: String(req.params.slug) }))));
