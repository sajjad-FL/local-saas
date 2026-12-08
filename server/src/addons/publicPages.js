// Public pages a printed QR opens. No login, server-rendered so they load fast on any phone.
//   /store/:slug   Store QR add-on: the shop with review, social and contact buttons
//   /v/:qrCode     Product QR add-on: a product's certificate (the ELQIVO label QR)
//   /p/:slug       Product QR add-on: same page by product slug (older links)
// A page only shows while its add-on is on and the business isn't paused.
import { Router } from 'express';
import { Business } from '../models/index.js';
import { ElqivoProduct } from './models.js';
import { escapeHtml as e, productSite, wrap } from './common.js';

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

// Certificate card: shop header, a "genuine product" band, then contact details.
// Branded as the shop itself (never as a third-party certification body).
const CERT_CSS = `
  .cert{background:#fff;border:1px solid #E6D3CB;border-radius:6px;overflow:hidden;text-align:center}
  .cert-head{padding:28px 16px 20px}
  .cert-mono{width:72px;height:72px;margin:0 auto 12px;border-radius:50%;background:#B5646B;color:#fff;display:grid;place-items:center;font-family:Georgia,serif;font-size:2rem}
  .cert-head h1{margin:0;color:#8E3F47;font-size:1.6rem}
  .cert-head p{margin:4px 0 0;font-family:Georgia,serif;font-style:italic;color:#B5646B}
  .cert-band{background:#EAF4FB;border-top:1px solid #E3EAF0;border-bottom:1px solid #E3EAF0;padding:22px 18px;font-family:ui-monospace,Menlo,Consolas,monospace}
  .cert-band .big{font-size:1.15rem;line-height:1.5;margin:0}
  .cert-band .from{font-size:1.05rem;margin:10px 0 0;letter-spacing:.04em}
  .cert-band .meta{font-size:.85rem;color:#55606A;margin:12px 0 0}
  .cert-foot{background:#F8F8F7;padding:16px 14px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.8rem;color:#333}
  .cert-foot p{margin:6px 0}
  .cert-foot a{color:#1A6FD1;text-decoration:none}
  .cert-foot hr{border:0;border-top:1px solid #DDD;margin:14px 0}
`;

async function productPage(res, product) {
  const biz = product && await Business.findById(product.businessId);
  if (!live(biz, 'productQr')) return notFound(res, 'certificate');
  const s = biz.storePage || {};
  const material = product.clothType === 'Silk' ? 'pure silk ' : '';
  const contact = [
    s.whatsapp && `<p>WhatsApp: <a href="https://wa.me/${e(s.whatsapp)}">${e(prettyPhone(s.whatsapp))}</a></p>`,
    !s.whatsapp && s.phone && `<p>Call: <a href="tel:+${e(s.phone)}">${e(prettyPhone(s.phone))}</a></p>`,
    s.website && `<p>Visit: <a href="${e(s.website)}" target="_blank" rel="noopener">${e(s.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a></p>`,
    live(biz, 'storeQr') && biz.storeSlug && `<p><a href="/store/${e(biz.storeSlug)}">More from ${e(biz.name)} &rsaquo;</a></p>`,
  ].filter(Boolean).join('');
  res.type('html').send(page(`${product.name} · ${biz.name}`, `
    <style>${CERT_CSS}</style>
    <div class="cert">
      <div class="cert-head">
        <div class="cert-mono">${e((biz.name || '?').trim().charAt(0).toUpperCase())}</div>
        <h1>${e(biz.name)}</h1>
        ${s.tagline ? `<p>${e(s.tagline)}</p>` : ''}
      </div>
      <div class="cert-band">
        <p class="big">Congratulations! You have purchased a genuine ${material}product</p>
        <p class="big">From</p>
        <p class="from">${e(biz.name.toUpperCase())}</p>
        <p class="meta">${e(product.name)} · ${e(product.qrCode)}</p>
      </div>
      <div class="cert-foot">
        ${contact ? `<p>For further details</p>${contact}<hr />` : ''}
        <p>Powered by ELQIVO</p>
      </div>
    </div>`));
}

// Same certificate, as JSON, so quivom.com/v/<code> can render it. The printed QR points there.
export async function certificateData(qrCode) {
  const product = await ElqivoProduct.findOne({ qrCode: String(qrCode) });
  const biz = product && await Business.findById(product.businessId);
  if (!live(biz, 'productQr')) return null;
  const s = biz.storePage || {};
  return {
    productName: product.name,
    qrCode: product.qrCode,
    silk: product.clothType === 'Silk',
    businessName: biz.name,
    tagline: s.tagline || '',
    whatsapp: s.whatsapp || '',
    phone: s.whatsapp ? '' : (s.phone || ''),
    website: s.website || '',
  };
}

// A label that still points at this API (the phone's 192.168 address, or an older print)
// is sent on to the public site. If this process is already that site, show the page here.
publicPages.get('/v/:qrCode', wrap(async (req, res) => {
  const code = encodeURIComponent(req.params.qrCode);
  const target = `${productSite()}/v/${code}`;
  let targetHost = '';
  try { targetHost = new URL(target).host; } catch { /* productSite() is a fixed https origin */ }
  const here = req.get('x-forwarded-host') || req.get('host');
  if (targetHost && targetHost !== here) return res.redirect(302, target);
  return productPage(res, await ElqivoProduct.findOne({ qrCode: String(req.params.qrCode) }));
}));
publicPages.get('/p/:slug', wrap(async (req, res) => productPage(res, await ElqivoProduct.findOne({ publicSlug: String(req.params.slug) }))));
