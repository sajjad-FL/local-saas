// Public pages a printed QR opens. No login, server-rendered so they load fast on any phone.
//   /store/:slug   Store QR add-on: the shop with review, social and contact buttons
//   /v/:qrCode     Product QR add-on: a product's certificate (the ELQIVO label QR)
//   /p/:slug       Product QR add-on: same page by product slug (older links)
// A page only shows while its add-on is on and the business isn't paused.
import { Router } from 'express';
import { Business, User } from '../models/index.js';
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

const prettyPhone = (d) => (d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`);
// Digits with the country code, as wa.me and tel: want them (a bare 10-digit number is Indian).
const intlDigits = (raw) => { const d = String(raw || '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };

// The number a certificate shows: the owner's login number, so it follows them when the admin
// changes it. Only a business with no owner falls back to the Store QR WhatsApp / phone.
async function certificateContact(biz) {
  const s = biz.storePage || {};
  const login = biz.ownerId ? (await User.findById(biz.ownerId).select('phone').lean())?.phone || '' : '';
  return {
    whatsapp: intlDigits(login || s.whatsapp || s.phone),
    phone: intlDigits(login || s.phone || s.whatsapp),
  };
}


// Store QR page, "bento" layout: light canvas, white rounded cards, one dark review card.
// Only what the shop filled in is shown; nothing is made up (no rating, hours or badges
// unless the data exists). Fonts load from Google Fonts with system fallbacks.
const STORE_CSS = `
  *{box-sizing:border-box}
  :root{--canvas:#F6F7F9;--surface:#fff;--muted-bg:#EFF1F5;--ink:#0F172A;--muted:#475569;--border:#E2E8F0;--cobalt:#1D4ED8;--cobalt-soft:#EFF6FF;--rose-soft:#FFF1F2;--emerald-soft:#ECFDF5;--red-soft:#FEF2F2;
    --display:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;--body:"Plus Jakarta Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
  html{-webkit-text-size-adjust:100%}
  body{margin:0;background:var(--canvas);color:var(--ink);font-family:var(--body);-webkit-font-smoothing:antialiased;line-height:1.45}
  a{color:inherit;text-decoration:none}
  svg{display:block;flex:none}
  .wrap{width:100%;max-width:448px;margin:0 auto;padding:24px 20px 96px;display:flex;flex-direction:column;gap:20px;min-height:100dvh}
  .head{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .id{display:flex;align-items:center;gap:12px;min-width:0}
  .logo{width:48px;height:48px;border-radius:16px;background:var(--ink);color:#fff;display:grid;place-items:center;font-family:var(--display);font-weight:700;font-size:18px;letter-spacing:-.02em;flex:none;box-shadow:0 1px 2px rgba(15,23,42,.08)}
  h1{margin:0;font-family:var(--display);font-size:20px;font-weight:700;letter-spacing:-.02em;line-height:1.15;overflow-wrap:anywhere}
  .meta{margin-top:3px;font-family:var(--mono);font-size:12px;color:var(--muted)}
  .round{width:40px;height:40px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--ink);display:grid;place-items:center;cursor:pointer;flex:none;padding:0;transition:transform .15s,background .15s}
  .round:hover{background:var(--muted-bg)}.round:active,.tile:active,.bar:active,.cta:active{transform:scale(.97)}
  .lede{margin:-6px 0 0;font-size:14px;color:var(--muted);line-height:1.45}
  .hero{background:var(--ink);color:#fff;border-radius:24px;padding:20px;display:flex;flex-direction:column;gap:16px;box-shadow:0 1px 2px rgba(15,23,42,.1)}
  .hero-top{display:flex;align-items:center;gap:8px;font-family:var(--mono);font-size:12px;color:rgba(255,255,255,.75)}
  .hero-g{width:22px;height:22px;border-radius:999px;background:#fff;display:grid;place-items:center}
  .hero h2{margin:0;font-family:var(--display);font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.2}
  .hero p{margin:-8px 0 0;font-size:13px;color:rgba(255,255,255,.7)}
  .cta{display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:var(--ink);font-weight:600;font-size:14px;padding:13px 16px;border-radius:16px;transition:transform .15s,background .15s}
  .cta:hover{background:var(--muted-bg)}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .tile{background:var(--surface);border:1px solid rgba(226,232,240,.8);border-radius:24px;padding:16px;display:flex;flex-direction:column;justify-content:space-between;gap:16px;min-width:0;box-shadow:0 1px 2px rgba(15,23,42,.03);transition:transform .15s,border-color .15s}
  .tile:hover{border-color:rgba(15,23,42,.25)}
  .grid .tile:last-child:nth-child(odd){grid-column:1/-1;flex-direction:row;align-items:center;justify-content:flex-start}
  .grid .tile:last-child:nth-child(odd) .tile-top{order:0;gap:0}.grid .tile:last-child:nth-child(odd) .ne{display:none}
  .tile-top{display:flex;align-items:center;justify-content:space-between}
  .badge{width:40px;height:40px;border-radius:16px;display:grid;place-items:center}
  .ne{color:var(--muted)}
  .tile b{display:block;font-family:var(--display);font-weight:600;font-size:16px}
  .tile small{display:block;font-family:var(--mono);font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bar{background:var(--surface);border:1px solid rgba(226,232,240,.8);border-radius:16px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;transition:transform .15s}
  .bar-main{display:flex;align-items:center;gap:12px;min-width:0;flex:1}
  .bar-ic{width:36px;height:36px;border-radius:12px;background:var(--cobalt-soft);color:var(--cobalt);display:grid;place-items:center;flex:none}
  .bar b{display:block;font-family:var(--display);font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .bar small{display:block;font-family:var(--mono);font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
  .bar span.txt{min-width:0}
  .bar small.ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .copy{width:36px;height:36px;border-radius:12px;border:0;background:transparent;color:var(--muted);display:grid;place-items:center;cursor:pointer;padding:0}
  .copy:hover{background:var(--muted-bg);color:var(--ink)}
  .foot-txt{font-size:14px;font-weight:500;line-height:1.35}
  .dir{font-family:var(--display);font-size:12px;font-weight:600;color:var(--cobalt);flex:none}
  .dir:hover{text-decoration:underline}
  h3{margin:8px 0 -8px;font-family:var(--display);font-size:16px;font-weight:600}
  .products{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .product{background:var(--surface);border:1px solid rgba(226,232,240,.8);border-radius:20px;overflow:hidden}
  .product img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:var(--muted-bg)}
  .product span{display:block;padding:10px 12px;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .empty{background:var(--surface);border:1px dashed var(--border);border-radius:24px;padding:28px 20px;text-align:center;color:var(--muted);font-size:14px}
  .thanks{margin-top:auto;text-align:center;font-family:var(--mono);font-size:11px;color:#94A3B8}
  .toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,16px);opacity:0;pointer-events:none;background:var(--ink);color:#fff;font-size:13px;font-weight:500;padding:10px 16px;border-radius:999px;box-shadow:0 8px 24px rgba(15,23,42,.25);transition:opacity .2s,transform .2s;white-space:nowrap}
  .toast.on{opacity:1;transform:translate(-50%,0)}
  @media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

const sv = (vb, inner, size = 20, attrs = '') => `<svg width="${size}" height="${size}" viewBox="${vb}" aria-hidden="true" ${attrs}>${inner}</svg>`;
const ICON = {
  google: (s = 18) => sv('0 0 48 48', '<path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/><path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"/><path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/>', s),
  instagram: () => sv('0 0 24 24', '<defs><linearGradient id="ig" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#F58529"/><stop offset=".5" stop-color="#DD2A7B"/><stop offset="1" stop-color="#8134AF"/></linearGradient></defs><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="none" stroke="url(#ig)" stroke-width="2"/><circle cx="12" cy="12" r="4.3" fill="none" stroke="url(#ig)" stroke-width="2"/><circle cx="17.6" cy="6.4" r="1.3" fill="url(#ig)"/>', 22),
  facebook: () => sv('0 0 24 24', '<path fill="#1877F2" d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/>', 22),
  whatsapp: () => sv('0 0 24 24', '<path fill="#25D366" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/>', 22),
  youtube: () => sv('0 0 24 24', '<path fill="#FF0000" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>', 22),
  globe: () => sv('0 0 24 24', '<g fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></g>', 22),
  arrow: () => sv('0 0 24 24', '<path d="M7 17 17 7M8 7h9v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 18),
  share: () => sv('0 0 24 24', '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></g>', 18),
  phone: () => sv('0 0 24 24', '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>', 18),
  copy: () => sv('0 0 24 24', '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></g>', 18),
  mail: () => sv('0 0 24 24', '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></g>', 18),
  pin: () => sv('0 0 24 24', '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></g>', 18),
};

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pathTail = (url) => { try { return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || ''); } catch { return ''; } };
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

// Tiles for every link the shop has, in a fixed order; each shows the handle / page / number
function storeTiles(s, name) {
  const tiles = [];
  if (s.instagram) tiles.push(['Instagram', s.instagram, ICON.instagram(), 'var(--rose-soft)', pathTail(s.instagram) ? `@${pathTail(s.instagram)}` : 'Follow us']);
  if (s.facebook) tiles.push(['Facebook', s.facebook, ICON.facebook(), 'var(--cobalt-soft)', pathTail(s.facebook) || name]);
  if (s.whatsapp) tiles.push(['WhatsApp', `https://wa.me/${s.whatsapp}`, ICON.whatsapp(), 'var(--emerald-soft)', prettyPhone(s.whatsapp)]);
  if (s.youtube) tiles.push(['YouTube', s.youtube, ICON.youtube(), 'var(--red-soft)', pathTail(s.youtube) || 'Watch us']);
  if (s.website) tiles.push(['Website', s.website, ICON.globe(), 'var(--muted-bg)', hostOf(s.website)]);
  return tiles.map(([label, href, icon, bg, sub]) => `
      <a class="tile" href="${e(href)}" target="_blank" rel="noopener" aria-label="${e(label)}: ${e(sub)}">
        <span class="tile-top"><span class="badge" style="background:${bg}">${icon}</span><span class="ne">${ICON.arrow()}</span></span>
        <span><b>${e(label)}</b><small>${e(sub)}</small></span>
      </a>`).join('');
}

export function storePageHtml(biz, products) {
  const s = biz.storePage || {};
  const name = biz.name;
  const tiles = storeTiles(s, name);
  const anything = s.googleReviewUrl || tiles || s.phone || s.email || s.address || s.mapsUrl;
  const review = s.googleReviewUrl ? `
    <section class="hero" aria-label="Google Reviews">
      <span class="hero-top"><span class="hero-g">${ICON.google(14)}</span>Google Reviews</span>
      <h2>Enjoyed your visit?</h2>
      <p>A quick review helps others find ${e(name)}.</p>
      <a class="cta" href="${e(s.googleReviewUrl)}" target="_blank" rel="noopener">${ICON.google()}<span>Leave a Google Review</span></a>
    </section>` : '';
  const call = s.phone ? `
    <div class="bar">
      <a class="bar-main" href="tel:+${e(s.phone)}" aria-label="Call ${e(name)}">
        <span class="bar-ic">${ICON.phone()}</span>
        <span class="txt"><b>Call ${e(name)}</b><small>${e(prettyPhone(s.phone))}</small></span>
      </a>
      <button type="button" class="copy" data-copy="+${e(s.phone)}" data-toast="Phone number copied" aria-label="Copy phone number">${ICON.copy()}</button>
    </div>` : '';
  const mail = s.email ? `
    <div class="bar">
      <a class="bar-main" href="mailto:${e(s.email)}" aria-label="Email ${e(name)}">
        <span class="bar-ic">${ICON.mail()}</span>
        <span class="txt"><b>Email ${e(name)}</b><small class="ell">${e(s.email)}</small></span>
      </a>
      <button type="button" class="copy" data-copy="${e(s.email)}" data-toast="Email copied" aria-label="Copy email address">${ICON.copy()}</button>
    </div>` : '';
  const foot = (s.address || s.mapsUrl) ? `
    <footer class="bar">
      <span class="bar-main">
        <span class="bar-ic">${ICON.pin()}</span>
        <span class="txt"><span class="foot-txt">${e(s.address || 'Find us on Google Maps')}</span></span>
      </span>
      ${s.mapsUrl ? `<a class="dir" href="${e(s.mapsUrl)}" target="_blank" rel="noopener">Directions</a>` : ''}
    </footer>` : '';
  const productGrid = products.length ? `<h3>Our collection</h3><div class="products">${products.map((p) => `
      <a class="product" href="/v/${encodeURIComponent(p.qrCode)}">
        ${p.imageUrls?.[0] ? `<img src="${e(p.imageUrls[0])}" alt="${e(p.name)}" loading="lazy" />` : ''}
        <span>${e(p.name)}</span></a>`).join('')}</div>` : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${e(name)}</title><meta name="theme-color" content="#F6F7F9" />
${s.tagline ? `<meta name="description" content="${e(s.tagline)}" />` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
<style>${STORE_CSS}</style></head>
<body><main class="wrap">
  <header class="head">
    <div class="id">
      <span class="logo" aria-hidden="true">${e(initials(name))}</span>
      <div style="min-width:0"><h1>${e(name)}</h1></div>
    </div>
    <button type="button" class="round" id="share" aria-label="Share this shop page">${ICON.share()}</button>
  </header>
  ${s.tagline ? `<p class="lede">${e(s.tagline)}</p>` : ''}
  ${review}
  ${tiles ? `<section class="grid" aria-label="Social media and shop links">${tiles}</section>` : ''}
  ${call}
  ${mail}
  ${foot}
  ${anything ? '' : '<div class="empty">Links coming soon.</div>'}
  ${productGrid}
  <p class="thanks">Thanks for visiting ${e(name)}</p>
</main>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
(function () {
  var toast = document.getElementById('toast'), t;
  function say(msg) { toast.textContent = msg; toast.classList.add('on'); clearTimeout(t); t = setTimeout(function () { toast.classList.remove('on'); }, 2000); }
  function copy(text, msg) {
    var done = function () { say(msg); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { var a = document.createElement('textarea'); a.value = text; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) { say(text); } a.remove(); }
  }
  document.getElementById('share').addEventListener('click', function () {
    var url = location.href.split('#')[0];
    if (navigator.share) navigator.share({ title: document.title, url: url }).catch(function () {});
    else copy(url, 'Shop link copied');
  });
  document.querySelectorAll('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { copy(b.getAttribute('data-copy'), b.getAttribute('data-toast')); }); });
})();
</script>
</body></html>`;
}

export const publicPages = Router();

publicPages.get('/store/:slug', wrap(async (req, res) => {
  const biz = await Business.findOne({ storeSlug: String(req.params.slug) });
  if (!live(biz, 'storeQr')) return notFound(res, 'store');
  const products = live(biz, 'productQr')
    ? await ElqivoProduct.find({ businessId: biz._id }).sort({ createdAt: -1 }).limit(12)
    : [];
  res.type('html').send(storePageHtml(biz, products));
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
  .call{margin-left:6px;padding:1px 8px;border:1px solid #c7d2fe;border-radius:9999px;font-size:11px}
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
  const images = (product.imageUrls || []).filter(Boolean);
  const clothBadge = product.clothType === 'Silk' ? 'Pure Silk' : (product.categoryLabel || product.clothType || 'Textile');
  const clothType = product.categoryLabel || product.clothType || '—';
  // Tapping the number opens a WhatsApp chat with the shop; the small button calls it.
  const contact = await certificateContact(biz);
  const phone = contact.whatsapp ? prettyPhone(contact.whatsapp) : '';
  const waText = `Hi ${biz.name}, I scanned the certificate for ${product.name} (Serial ${product.qrCode}).`;
  const phoneHref = contact.whatsapp ? `https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(waText)}` : '';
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
        <p>Congratulations! You have purchased an authentic pure silk product</p>
        <span class="from-label">From</span>
        <span class="seller">${e(biz.name.toUpperCase())}</span>
      </div>
      <div class="contact">
        <span>For further details</span>
        ${phone ? `<span class="phone"><a class="phone" href="${e(phoneHref)}" target="_blank" rel="noopener" aria-label="WhatsApp ${e(biz.name)}"><span class="wa" aria-hidden="true">✆</span><span>${e(phone)}</span></a>${contact.phone ? `<a class="call" href="tel:+${e(contact.phone)}" aria-label="Call ${e(biz.name)}">Call</a>` : ''}</span>` : ''}
        ${site ? `<span>Visit: <a href="${e(s.website)}" target="_blank" rel="noopener">${e(site)}</a></span>` : ''}
        ${!phone && !site ? `<span>Visit: <a href="https://www.silkmarkindia.com" target="_blank" rel="noopener">www.silkmarkindia.com</a></span>` : ''}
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
  const contact = await certificateContact(biz);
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
    whatsapp: contact.whatsapp,
    phone: contact.phone,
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
