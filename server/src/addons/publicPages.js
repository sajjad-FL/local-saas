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

// Certificate page matching the Rahul Textile mobile verification mock
// (header + Silk Mark card + product photos/details). Used when Express itself
// serves /v/:code; the SPA on quivom.com renders the same layout in React.
const CERT_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@700&family=Lato:wght@400;700&family=Spline+Sans+Mono:wght@400;500&display=swap');
  *{box-sizing:border-box}
  body{margin:0;background:#FDF9F3;color:#1C1C18;font-family:Lato,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  .shell{min-height:100dvh;max-width:390px;margin:0 auto;display:flex;flex-direction:column;background:#FDF9F3}
  .top{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;background:#fff;border-bottom:1px solid #DCC1B9}
  .brand{display:flex;align-items:center;gap:8px;min-width:0}
  .brand-ic{width:36px;height:36px;border-radius:10px;background:#5E1700;color:#fff;display:grid;place-items:center;font-size:14px;font-weight:700;flex:none}
  .brand-name{font-family:"Cormorant Garamond",Georgia,serif;font-size:18px;font-weight:700;line-height:24px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .brand-sub{font-size:12px;line-height:16px;color:#55423D;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .pill{display:inline-flex;align-items:center;gap:4px;padding:4px 12px;border-radius:9999px;background:#dcfce7;color:#15803d;border:1px solid #bbf7d0;font-size:12px;font-weight:700;flex:none}
  .main{flex:1;padding:16px;display:flex;flex-direction:column;gap:20px}
  .card{background:#fff;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;text-align:center;box-shadow:0 1px 2px rgba(28,28,24,.04)}
  .emblem-wrap{padding:16px 12px 12px;display:flex;justify-content:center}
  .emblem{width:192px;height:162px;object-fit:cover;object-position:top;filter:brightness(1.1) contrast(1.25);mix-blend-mode:multiply;display:block}
  .congrats{padding:12px;background:#e6f4fc;border-top:1px solid #d8eaf5;border-bottom:1px solid #d8eaf5;font-family:"Spline Sans Mono",ui-monospace,monospace;display:flex;flex-direction:column;align-items:center;gap:4px}
  .congrats p{margin:0;font-size:14px;line-height:20px}
  .from-label{font-size:12px;line-height:16px;margin-top:2px}
  .seller{font-size:15px;line-height:22px;font-weight:500;color:#111827;letter-spacing:.08em}
  .contact{padding:12px;background:#f7f8fa;color:#4b5563;font-family:"Spline Sans Mono",ui-monospace,monospace;font-size:12px;line-height:16px;display:flex;flex-direction:column;align-items:center;gap:8px}
  .contact a{color:#1d4ed8;text-decoration:none}
  .phone{display:inline-flex;align-items:center;gap:6px}
  .wa{width:16px;height:16px;border-radius:9999px;background:#16a34a;color:#fff;display:inline-grid;place-items:center;font-size:9px}
  .powered{width:100%;margin-top:4px;padding-top:10px;border-top:1px solid #e5e7eb;display:flex;flex-direction:column;align-items:center;gap:4px}
  .details{display:flex;flex-direction:column;gap:12px}
  .details-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:8px;border-bottom:1px solid #DCC1B9}
  .details-head h2{margin:0;font-family:"Cormorant Garamond",Georgia,serif;font-size:22px;line-height:28px}
  .serial{font-family:"Spline Sans Mono",ui-monospace,monospace;font-size:12px;color:#55423D}
  .gallery{display:flex;flex-direction:column;gap:8px}
  .frame{position:relative;aspect-ratio:4/3;border-radius:12px;overflow:hidden;border:1px solid #DCC1B9;background:#fff}
  .slider{display:flex;width:100%;height:100%;overflow-x:auto;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none}
  .slider::-webkit-scrollbar{display:none}
  .slide{width:100%;height:100%;flex:none;scroll-snap-align:center}
  .slide img,.thumbs img{width:100%;height:100%;object-fit:cover;display:block}
  .counter{position:absolute;right:8px;bottom:8px;padding:2px 8px;border-radius:9999px;background:#1C1C18;color:#F4F0EA;font-family:"Spline Sans Mono",ui-monospace,monospace;font-size:12px}
  .thumbs{display:flex;gap:8px}
  .thumb{width:64px;height:64px;padding:0;border-radius:10px;overflow:hidden;border:1px solid #DCC1B9;background:#fff;opacity:.75}
  .thumb.on{border-color:#5E1700;opacity:1}
  .copy{display:flex;flex-direction:column;gap:4px}
  .chip{align-self:flex-start;padding:2px 8px;border-radius:9999px;background:#F9DCD4;color:#55423D;font-size:12px;font-weight:700}
  .copy h3{margin:0;font-family:"Cormorant Garamond",Georgia,serif;font-size:28px;line-height:34px}
  .copy p{margin:0;font-size:14px;line-height:20px;color:#55423D}
  .specs{padding:12px;border-radius:10px;background:#fff;border:1px solid #DCC1B9}
  .row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #DCC1B9;font-size:14px}
  .row:last-child{border-bottom:0}
  .row span{color:#55423D}.row strong{color:#1C1C18}.row .code{font-family:"Spline Sans Mono",ui-monospace,monospace;font-size:12px;color:#5E1700}
  .foot{border-top:1px solid #DCC1B9;background:#fff;padding:12px 16px;text-align:center;color:#55423D;font-size:12px;line-height:16px;display:flex;flex-direction:column;gap:4px}
  .foot .mono{font-family:"Spline Sans Mono",ui-monospace,monospace}
`;

async function productPage(res, product) {
  const biz = product && await Business.findById(product.businessId);
  if (!live(biz, 'productQr')) return notFound(res, 'certificate');
  const s = biz.storePage || {};
  const material = product.clothType === 'Silk' ? 'pure silk ' : '';
  const images = (product.imageUrls || []).filter(Boolean);
  const clothBadge = product.clothType === 'Silk' ? 'Pure Silk' : (product.categoryLabel || product.clothType || 'Textile');
  const clothType = product.categoryLabel || product.clothType || '—';
  const phoneRaw = s.whatsapp || s.phone || '';
  const phone = phoneRaw ? prettyPhone(String(phoneRaw).replace(/\D/g, '')) : '';
  const phoneHref = s.whatsapp
    ? `https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}`
    : (s.phone ? `tel:+${String(s.phone).replace(/\D/g, '')}` : '');
  const site = s.website ? s.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '';
  const emblem = `${productSite()}/silk-mark-india-emblem.png`;
  const slides = images.map((src, i) => `
    <div class="slide"${i === 0 ? '' : ''}>
      <img src="${e(src)}" alt="${e(product.name)}" loading="${i ? 'lazy' : 'eager'}" />
    </div>`).join('');
  const thumbs = images.length > 1 ? `<div class="thumbs">${images.map((src, i) => `
    <button type="button" class="thumb${i === 0 ? ' on' : ''}" data-i="${i}" aria-label="Photo ${i + 1}">
      <img src="${e(src)}" alt="" />
    </button>`).join('')}</div>` : '';
  const gallery = images.length ? `
    <div class="gallery">
      <div class="frame">
        <div class="slider" id="slider">${slides}</div>
        <span class="counter" id="counter">1 / ${images.length}</span>
      </div>
      ${thumbs}
    </div>` : '';

  res.type('html').send(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${e(`${product.name} · ${biz.name}`)}</title>
<style>${CERT_CSS}</style>
</head><body>
<div class="shell">
  <header class="top">
    <div class="brand">
      <div class="brand-ic" aria-hidden="true">✓</div>
      <div style="min-width:0">
        <div class="brand-name">${e(biz.name)}</div>
        <div class="brand-sub">Product authenticity portal</div>
      </div>
    </div>
    <span class="pill">Verified</span>
  </header>
  <main class="main">
    <section class="card" aria-label="Authenticity verification">
      <div class="emblem-wrap"><img class="emblem" src="${e(emblem)}" alt="SILK MARK INDIA — Your Assurance of Pure Silk" /></div>
      <div class="congrats">
        <p>Congratulations! You have purchased an Authentic ${material}product</p>
        <span class="from-label">From</span>
        <span class="seller">${e(biz.name.toUpperCase())}</span>
      </div>
      <div class="contact">
        <span>For further details</span>
        ${phone ? `<a class="phone" href="${e(phoneHref)}"><span class="wa" aria-hidden="true">☎</span><span>${e(phone)}</span></a>` : ''}
        ${site ? `<span>Visit: <a href="${e(s.website)}" target="_blank" rel="noopener">${e(site)}</a></span>` : ''}
        ${!phone && !site ? `<span>Visit: <a href="https://www.silkmarkindia.com" target="_blank" rel="noopener">www.silkmarkindia.com</a></span>` : ''}
        <div class="powered">
          <span>Powered By Quivom IT SOLUTIONS INDIA PVT.</span>
          <span>Visit: <a href="https://www.quivom.com" target="_blank" rel="noopener">www.quivom.com</a></span>
        </div>
      </div>
    </section>
    <section class="details" aria-label="Verified product details">
      <div class="details-head">
        <h2>Product details</h2>
        <span class="serial">Serial ${e(product.qrCode)}</span>
      </div>
      ${gallery}
      <div class="copy">
        <span class="chip">${e(clothBadge)}</span>
        <h3>${e(product.name)}</h3>
        ${product.description ? `<p>${e(product.description)}</p>` : ''}
      </div>
      <div class="specs">
        <div class="row"><span>Cloth type</span><strong>${e(clothType)}</strong></div>
        <div class="row"><span>Seller</span><strong>${e(biz.name)}</strong></div>
        <div class="row"><span>Tag serial</span><strong class="code">${e(product.qrCode)}</strong></div>
      </div>
    </section>
  </main>
  <footer class="foot">
    <span>${e(biz.name)} — Official Silk Mark Product Verification</span>
    <span class="mono">www.silkmarkindia.com</span>
  </footer>
</div>
<script>
(function(){
  var slider=document.getElementById('slider');
  if(!slider) return;
  var counter=document.getElementById('counter');
  var thumbs=[].slice.call(document.querySelectorAll('.thumb'));
  var n=thumbs.length || slider.children.length;
  function go(i){
    var w=slider.clientWidth||1;
    slider.scrollTo({left:i*w,behavior:'smooth'});
    set(i);
  }
  function set(i){
    if(counter) counter.textContent=(i+1)+' / '+n;
    thumbs.forEach(function(btn,idx){ btn.className=idx===i?'thumb on':'thumb'; });
  }
  slider.addEventListener('scroll',function(){
    var w=slider.clientWidth; if(!w) return;
    set(Math.round(slider.scrollLeft/w));
  },{passive:true});
  thumbs.forEach(function(btn){ btn.addEventListener('click',function(){ go(+btn.getAttribute('data-i')||0); }); });
})();
</script>
</body></html>`);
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
    clothType: product.clothType || 'Cotton',
    categoryLabel: product.categoryLabel || product.clothType || '',
    description: product.description || '',
    imageUrls: Array.isArray(product.imageUrls) ? product.imageUrls.filter(Boolean) : [],
    businessName: biz.name,
    tagline: s.tagline || '',
    whatsapp: s.whatsapp || '',
    phone: s.phone || '',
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
