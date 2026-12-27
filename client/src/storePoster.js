// The Store QR counter poster: the shop's name, a real QR and the buttons customers will find,
// drawn as one SVG so the preview, the PNG and the print all match.
import QRCode from 'qrcode';

const W = 1080;
const H = 1440;
const SERIF = "Georgia, 'Noto Serif', 'Times New Roman', serif";
const SANS = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const NAVY = '#0B1F45';
const GOLD = '#A87412';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let ctx;
/** The biggest size, up to `max`, at which the text fits in `width`. */
function fit(text, width, max, font, spacing = 0) {
  ctx ??= document.createElement('canvas').getContext('2d');
  ctx.font = `${font.weight ?? 400} 100px ${font.family}`;
  const at100 = ctx.measureText(text).width || 1;
  return Math.min(max, (100 * (width - spacing * text.length)) / at100);
}

/** A long shop name goes on two lines, split where the halves are most even. */
function nameLines(name) {
  const words = name.split(' ');
  if (name.length <= 18 || words.length < 2) return [name];
  let best = 1;
  for (let i = 1; i < words.length; i += 1) {
    const longest = (k) => Math.max(words.slice(0, k).join(' ').length, words.slice(k).join(' ').length);
    if (longest(i) < longest(best)) best = i;
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

// Each is drawn in a 24 x 24 box on a coloured or white tile.
const WHATSAPP = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z';
const line = (d) => `<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
const LINKS = [
  ['googleReviewUrl', 'Google review', '#fff', '<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>'],
  ['instagram', 'Instagram', 'url(#insta)', line('<rect x="2" y="2" width="20" height="20" rx="6"/><circle cx="12" cy="12" r="4.6"/><path d="M17.6 6.4h.01"/>')],
  ['facebook', 'Facebook', '#1877F2', '<path fill="#fff" d="M13.7 23v-9h3l.5-3.6h-3.5V8.2c0-1.1.4-1.8 1.9-1.8h1.8V3.200c-.4 0-1.500-.1-2.700-.1-2.700 0-4.600 1.600-4.600 4.700v2.600H7V14h3.100v9z"/>'],
  ['whatsapp', 'WhatsApp', '#25D366', `<path fill="#fff" d="${WHATSAPP}"/>`],
  ['mapsUrl', 'Directions', '#D93025', line('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>')],
  ['youtube', 'YouTube', '#FF0000', '<path fill="#fff" d="M8 5v14l12-7z"/>'],
  ['phone', 'Call', NAVY, line('<path d="M22 16.900v3a2 2 0 0 1-2.200 2 19.800 19.800 0 0 1-8.600-3.100 19.500 19.500 0 0 1-6-6A19.800 19.800 0 0 1 2.100 4.200 2 2 0 0 1 4.100 2h3a2 2 0 0 1 2 1.700c.1 1 .4 1.900.7 2.800a2 2 0 0 1-.5 2.100L8.100 9.900a16 16 0 0 0 6 6l1.300-1.300a2 2 0 0 1 2.100-.4c.9.3 1.800.6 2.800.7a2 2 0 0 1 1.700 2z"/>')],
  ['website', 'Website', NAVY, line('<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>')],
];

/** The poster as SVG text. `links` is the shop's storePage: only the first four filled in are shown. */
export function posterSvg({ name, url, links = {} }) {
  const shop = String(name || 'Our shop').trim().replace(/\s+/g, ' ');
  const lines = nameLines(shop.toUpperCase());
  const bold = { family: SERIF, weight: 700 };
  const nameSize = Math.min(...lines.map((l) => fit(l, 800, lines.length > 1 ? 66 : 92, bold)));
  const tagline = String(links.tagline || '').trim();
  const thanks = `Thank you for supporting ${shop}`;

  // A real QR, not artwork: whole squares, black on white, with the
  // full 4-module quiet margin the scanners need.
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'Q' });
  const unit = 524 / (modules.size + 8);
  let dots = '';
  for (let y = 0; y < modules.size; y += 1) {
    for (let x = 0; x < modules.size; x += 1) if (modules.get(y, x)) dots += `M${x + 4} ${y + 4}h1v1h-1z`;
  }

  // WhatsApp is always on the shop page: it uses the owner's own phone, not a typed-in link.
  const shown = LINKS.filter(([f]) => f === 'whatsapp' || links[f]).slice(0, 4);
  const step = shown.length > 3 ? 200 : 230;
  const icons = shown.map(([, label, bg, art], i) => {
    const x = W / 2 + (i - (shown.length - 1) / 2) * step;
    return `${i ? `<path d="M${x - step / 2} 1142v84" stroke="#D9B65D" stroke-width="2"/>` : ''}
      <rect x="${x - 39}" y="1132" width="78" height="78" rx="20" fill="${bg}" stroke="#00000014"/>
      <g transform="translate(${x - 24} 1147) scale(2)">${art}</g>
      <text x="${x}" y="1246" font-family="${SANS}" font-size="25" font-weight="600" fill="${NAVY}">${label}</text>`;
  }).join('');

  const top = lines.length > 1 ? 196 : 236;
  const nameText = lines.map((l, i) => `<text x="540" y="${top + i * 68}" font-family="${SERIF}" font-weight="700" font-size="${nameSize.toFixed(1)}" fill="${NAVY}">${esc(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" text-anchor="middle">
  <defs>
    <linearGradient id="silk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3E6D3"/><stop offset=".35" stop-color="#FFFBF4"/><stop offset=".65" stop-color="#F6EADA"/><stop offset="1" stop-color="#EAD9C1"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A6A10"/><stop offset=".3" stop-color="#F6DC8C"/><stop offset=".55" stop-color="#C08A1E"/><stop offset=".8" stop-color="#FBE9AE"/><stop offset="1" stop-color="#9A6A10"/></linearGradient>
    <linearGradient id="navy" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A1A3C"/><stop offset=".5" stop-color="#1B3F80"/><stop offset="1" stop-color="#08142E"/></linearGradient>
    <linearGradient id="insta" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#FDC04B"/><stop offset=".45" stop-color="#E1306C"/><stop offset="1" stop-color="#6F3BD0"/></linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="26"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#silk)"/>
  <g filter="url(#soft)" fill="none" stroke-linecap="round">
    <path d="M-60 760C220 640 300 420 700 300S1000 120 1160 60" stroke="#fff" stroke-width="70" opacity=".9"/>
    <path d="M-60 850C260 740 380 500 760 390S1040 250 1160 170" stroke="#D8BF9C" stroke-width="34" opacity=".55"/>
    <path d="M-40 1230C260 1130 700 1080 1140 700" stroke="#fff" stroke-width="80" opacity=".8"/>
    <path d="M-40 1300C300 1200 760 1150 1140 800" stroke="#D8BF9C" stroke-width="30" opacity=".5"/>
  </g>
  <path d="M0 0H400C250 40 190 110 130 205S50 330 0 366Z" fill="url(#gold)"/>
  <path d="M0 0H330C205 36 150 100 98 180S36 280 0 310Z" fill="url(#navy)"/>
  <path d="M0 1440V1378C200 1306 380 1288 580 1302S980 1290 1080 1120V1440Z" fill="url(#gold)"/>
  <path d="M0 1440V1394C200 1322 390 1304 590 1318S1000 1312 1080 1164V1440Z" fill="url(#navy)"/>
  <text x="540" y="${lines.length > 1 ? 122 : 142}" font-family="${SERIF}" font-weight="700" font-size="${lines.length > 1 ? 88 : 112}" fill="${NAVY}">${esc([...shop][0].toUpperCase())}</text>
  <path d="${lines.length > 1 ? 'M464 104c52-34 88-8 152-26-40 40-92 12-152 26z' : 'M446 118c66-42 112-10 188-32-50 50-114 16-188 32z'}" fill="url(#gold)"/>
  ${nameText}
  ${tagline ? `<text x="540" y="${lines.length > 1 ? 312 : 290}" font-family="${SANS}" font-size="${fit(tagline, 800, 28, { family: SANS }, 2).toFixed(1)}" letter-spacing="2" fill="${NAVY}">${esc(tagline)}</text>` : ''}
  <path d="M330 340H510M570 340H750" stroke="#C99A34" stroke-width="3"/><path d="M540 328l12 12-12 12-12-12z" fill="${GOLD}"/>
  <text x="540" y="430" font-family="${SERIF}" font-style="italic" font-weight="700" font-size="70" fill="${NAVY}">${links.googleReviewUrl ? 'Scan. Review.' : 'Scan. Connect.'} <tspan fill="${GOLD}">Follow.</tspan></text>
  <g fill="none" stroke="#DDAA3A" stroke-width="8" stroke-linecap="round"><path d="M236 530v-26a24 24 0 0 1 24-24h26M794 480h26a24 24 0 0 1 24 24v26M844 974v26a24 24 0 0 1-24 24h-26M286 1024h-26a24 24 0 0 1-24-24v-26"/></g>
  <rect x="268" y="480" width="544" height="544" rx="40" fill="url(#gold)"/>
  <rect x="278" y="490" width="524" height="524" rx="32" fill="#fff"/>
  <path transform="translate(278 490) scale(${unit})" shape-rendering="crispEdges" d="${dots}" fill="#000"/>
  <rect x="150" y="1046" width="780" height="66" rx="33" fill="url(#navy)" stroke="url(#gold)" stroke-width="4"/>
  <text x="540" y="1089" font-family="${SANS}" font-size="28" font-weight="600" letter-spacing="4" fill="#fff">ONE SCAN. ALL OUR LINKS.</text>
  ${icons}
  <text x="520" y="1378" font-family="${SERIF}" font-style="italic" font-size="${fit(thanks, 720, 32, { family: SERIF }).toFixed(1)}" fill="#F7E7BE">${esc(thanks)}</text>
</svg>`;
}

const loadSvg = async (svg) => {
  const src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(src); }
};

/** The poster as a PNG file, big enough for a sharp A4 print. */
export async function posterPng(shop) {
  const img = await loadSvg(posterSvg(shop));
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, no) => { canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the poster image.'))), 'image/png'); });
}

const save = (href, name) => { const a = document.createElement('a'); a.href = href; a.download = name; a.click(); };
const fileName = (name) => `${name}-store-qr`.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-');

export async function downloadPoster(shop) {
  const href = URL.createObjectURL(await posterPng(shop));
  save(href, `${fileName(shop.name)}-poster.png`);
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

export async function downloadQr({ name, url }) {
  save(await QRCode.toDataURL(url, { width: 1024, margin: 4, errorCorrectionLevel: 'M' }), `${fileName(name)}.png`);
}

/** The poster alone in its own window, one page: Print, or "Save as PDF" there. False if pop-ups are blocked. */
export function printPoster(shop) {
  const w = window.open('', '_blank', 'width=720,height=940');
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><title>${esc(fileName(shop.name))}</title><style>
    @page { margin: 0; } html, body { margin: 0; height: 100%; } body { display: grid; place-items: center; overflow: hidden; }
    svg { display: block; width: 100vw; height: 100vh; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style></head><body>${posterSvg(shop)}<script>window.onload = () => { window.focus(); window.print(); };<\/script></body></html>`);
  w.document.close();
  return true;
}
