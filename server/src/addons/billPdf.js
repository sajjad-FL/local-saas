// A customer's bill as a real PDF file (/api/bill/<token>.pdf), drawn with pdfkit so the server needs no
// browser. Same content and order as invoice.js: shops get the A5 invoice, restaurants their plain receipt.
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { code128Svg, dishLabel, gstBreakup, orderLabel, savedPaise } from './invoice.js';

const font = (name) => fileURLToPath(new URL(`./assets/fonts/${name}.ttf`, import.meta.url));
const REGULAR = font('IBMPlexSans_400Regular');
const BOLD = font('IBMPlexSans_600SemiBold');

const money = (paise) => (Math.round(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rupee = (paise) => `₹${money(paise)}`;
const qtyNum = (q) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 1000) / 1000));
// Emoji are left out (no font draws them here); any odd space becomes a plain one.
const clean = (s) => String(s ?? '').replace(/[\p{Extended_Pictographic}\u200D\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();

let glyphs;
const drawable = (text) => {
  glyphs ??= new PDFDocument({ font: REGULAR })._font.font;
  return [...clean(text)].every((c) => glyphs.hasGlyphForCodePoint(c.codePointAt(0)));
};

/** False when a name is in a script the PDF font can't draw (Hindi, Bengali…): those bills keep only the web page. */
export function canMakeBillPdf(shop, bill) {
  return [shop.name, shop.address, shop.footer, bill.customerName, bill.byName, bill.tableNo, ...(bill.items || []).flatMap((l) => [l.name, l.detail, l.extra, l.qtyLabel, l.packName])].every(drawable);
}

const start = (size, title) => {
  const doc = new PDFDocument({ size, margin: 0, font: REGULAR, info: { Title: title } });
  doc.registerFont('r', REGULAR).registerFont('b', BOLD);
  return doc;
};

/** Text in a box at x, y; returns its height. */
function put(doc, text, x, y, w, { size = 9, bold = false, color = '#1A1F27', align = 'left' } = {}) {
  const s = clean(text);
  if (!s) return 0;
  doc.font(bold ? 'b' : 'r').fontSize(size).fillColor(color);
  const h = doc.heightOfString(s, { width: w, align });
  doc.text(s, x, y, { width: w, align });
  return h;
}
const high = (doc, text, w, size, bold = false) => (clean(text) ? doc.font(bold ? 'b' : 'r').fontSize(size).heightOfString(clean(text), { width: w }) : 0);

function sheet(shop, bill, { payUrl, payLabel }) {
  const [W, H] = [420, 595];
  const M = 28;
  const IN = W - 2 * M;
  const MUTED = '#4C5563';
  const NAVY = '#12305C';
  const tz = bill.timeZone || 'Asia/Kolkata';
  const sold = new Date(bill.soldAt);
  const title = shop.gstin ? 'Tax invoice' : 'Bill';
  const doc = start([W, H], `${title} ${bill.billNo}`);
  const gst = shop.gstin ? gstBreakup(bill) : null;
  let y = M;
  const room = (need) => {
    if (y + need <= H - M) return false;
    doc.addPage();
    y = M;
    return true;
  };
  const rule = (color = '#E6E9EE', width = 0.75) => doc.moveTo(M, y).lineTo(W - M, y).lineWidth(width).stroke(color);

  // Shop on the left; what this is, and whether it's paid, on the right
  const [status, bg, fg] = bill.cancelled ? ['Cancelled', '#FBE3E1', '#93000A'] : bill.duePaise > 0 ? ['Payment due', '#FDF0D8', '#7A4A00'] : ['Paid', '#E3F4EA', '#0B5B35'];
  put(doc, title, W - M - 110, y + 2, 110, { size: 12, bold: true, align: 'right' });
  const sw = doc.font('b').fontSize(8.5).widthOfString(status) + 12;
  doc.roundedRect(W - M - sw, y + 21, sw, 15, 3).fill(bg);
  put(doc, status, W - M - sw, y + 23, sw, { size: 8.5, bold: true, color: fg, align: 'center' });
  const left = IN - 122;
  let hy = y + put(doc, shop.name, M, y, left, { size: 16, bold: true, color: NAVY }) + 2;
  for (const t of [shop.address, shop.phone && `Phone ${shop.phone}`, shop.gstin && `GSTIN ${shop.gstin}`, shop.licenceNo && `Drug licence ${shop.licenceNo}`]) {
    if (t) hy += put(doc, t, M, hy, left, { color: MUTED });
  }
  y = Math.max(hy, y + 38) + 10;
  rule(NAVY, 1.5);
  y += 12;

  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).format(sold);
  const time = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: tz }).format(sold).toUpperCase();
  const meta = [['Bill no.', bill.billNo], ['Date', `${day}, ${time}`]];
  if (bill.customerName || bill.customerPhone) meta.push(['Billed to', [bill.customerName, bill.customerPhone].filter(Boolean).join(', ')]);
  if (bill.byName) meta.push(['Billed by', bill.byName]);
  const half = IN / 2 - 8;
  for (let i = 0; i < meta.length; i += 2) {
    const hs = meta.slice(i, i + 2).map(([label, value], k) => {
      const x = M + k * (half + 16);
      put(doc, label, x, y, half, { size: 8, color: '#667080' });
      return 11 + put(doc, value, x, y + 11, half, { size: 9.5 });
    });
    y += Math.max(...hs) + 8;
  }
  y += 4;

  // Items: the column names repeat on every page
  const cols = [{ w: IN - 208 }, { w: 58 }, { w: 70 }, { w: 80 }];
  cols.reduce((x, c) => { c.x = x; return x + c.w; }, M);
  const head = (names) => {
    doc.rect(M, y, IN, 20).fill('#F2F4F7');
    names.forEach((n, i) => put(doc, n, cols[i].x + 6, y + 4.5, cols[i].w - 12, { size: 8.5, color: MUTED, align: i ? 'right' : 'left' }));
    y += 20;
  };
  const row = (cells, subs, names, bold = false) => {
    const w0 = cols[0].w - 12;
    const need = 12 + Math.max(high(doc, cells[0], w0, 9.5, bold), ...cells.slice(1).map((c, i) => high(doc, c, cols[i + 1].w - 10, 9.5, bold))) + subs.reduce((s, t) => s + high(doc, t, w0, 8), 0);
    if (room(need)) head(names);
    let ty = y + 6;
    cells.slice(1).forEach((c, i) => put(doc, c, cols[i + 1].x + 4, ty, cols[i + 1].w - 10, { size: 9.5, bold, align: 'right' }));
    ty += put(doc, cells[0], cols[0].x + 6, ty, w0, { size: 9.5, bold });
    for (const t of subs) ty += put(doc, t, cols[0].x + 6, ty, w0, { size: 8, color: '#667080' });
    y += need;
    rule();
  };
  const ITEM = ['Item', 'Qty', 'Rate', 'Amount'];
  head(ITEM);
  for (const l of bill.items) {
    row([l.name, l.qtyLabel || qtyNum(l.qty), money(l.pricePaise), money(l.totalPaise)], [
      l.detail, l.extra, l.hsn && shop.gstin ? `HSN ${l.hsn}${l.gstRate != null ? ` · GST ${l.gstRate}%` : ''}` : '',
      l.returnedQty ? `${l.returnedLabel || qtyNum(l.returnedQty)} returned` : '',
    ].filter(Boolean), ITEM);
  }

  // Totals
  const SX = W - M - 210;
  const sum = (label, value, o = {}) => {
    const size = o.size || 9.5;
    const h = size * 1.3 + 5;
    put(doc, label, SX + 6, y, 100, { size, color: MUTED, ...o });
    put(doc, value, SX + 80, y, 124, { size, color: MUTED, ...o, align: 'right' });
    y += h;
  };
  const saved = savedPaise(bill);
  room(130);
  y += 10;
  const totalQty = bill.items.reduce((s, l) => s + l.qty, 0);
  put(doc, `${bill.items.length} ${bill.items.length === 1 ? 'item' : 'items'}${bill.items.some((l) => l.unitLabel) ? '' : `, ${qtyNum(totalQty)} qty`}`, M + 6, y, 130, { color: MUTED });
  if (bill.discountPaise > 0) {
    sum('Subtotal', rupee(bill.subtotalPaise));
    sum('Discount', `−${rupee(bill.discountPaise)}`);
    y += 2;
  }
  doc.moveTo(SX, y).lineTo(W - M, y).lineWidth(0.75).stroke('#1A1F27');
  y += 6;
  sum('Total', rupee(bill.totalPaise), { size: 13, bold: true, color: '#1A1F27' });
  doc.moveTo(SX, y).lineTo(W - M, y).lineWidth(0.75).stroke('#1A1F27');
  y += 6;
  if (gst) sum('Tax', 'Included');
  if (bill.returnedPaise > 0) sum('Returned', `−${rupee(bill.returnedPaise)}`);
  if (bill.paymentMode === 'credit') {
    if (bill.paidPaise > 0) sum('Paid', rupee(bill.paidPaise));
    if (bill.duePaise > 0) sum('Balance due', rupee(bill.duePaise), { bold: true, color: '#7A4A00' });
  } else sum('Payment', bill.paymentLabel || bill.paymentMode);
  if (saved > 0) sum('You saved', rupee(saved), { color: '#0B5B35' });

  if (payUrl) {
    room(48);
    y += 8;
    doc.roundedRect(M, y, IN, 30, 6).fill('#0B5B35');
    put(doc, payLabel || 'Pay by UPI', M, y + 8, IN, { size: 10.5, bold: true, color: '#fff', align: 'center' });
    doc.link(M, y, IN, 30, payUrl);
    y += 32;
  }
  if (gst) {
    room(70 + gst.length * 26);
    y += 14;
    put(doc, 'GST summary', M, y, IN, { bold: true });
    y += 17;
    const G = ['Rate', 'Taxable', 'CGST', 'SGST'];
    cols.forEach((c, i) => { c.w = i ? IN * 0.27 : IN * 0.19; });
    cols.reduce((x, c) => { c.x = x; return x + c.w; }, M);
    head(G);
    const t = (k) => gst.reduce((s, g) => s + g[k], 0);
    for (const g of gst) row([`${g.rate}%`, money(g.taxablePaise), money(g.cgstPaise), money(g.sgstPaise)], [], G);
    row(['Total', money(t('taxablePaise')), money(t('cgstPaise')), money(t('sgstPaise'))], [], G, true);
  }
  const footer = shop.footer || 'Thank you for shopping with us.';
  const fh = high(doc, footer, IN, 9);
  room(12 + fh);
  y += 12;
  // The barcode only when it fits: never a page of its own
  if (y + 34 + fh <= H - M) {
    const bars = [...code128Svg(bill.billNo).matchAll(/<rect x="(\d+)" y="0" width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const k = 150 / (bars.at(-1)[0] + bars.at(-1)[1] + 10);
    bars.forEach(([x, w]) => doc.rect((W - 150) / 2 + x * k, y, w * k, 26));
    doc.fill('#000');
    y += 34;
  }
  put(doc, footer, M, y, IN, { color: MUTED, align: 'center' });
  return doc;
}

/** The restaurant's receipt on an 80 mm wide page, as long as the bill. */
function receipt(shop, bill, { payUrl, payLabel }) {
  const W = 227;
  const M = 12;
  const IN = W - 2 * M;
  const S = 8.5;
  const tz = bill.timeZone || 'Asia/Kolkata';
  const sold = new Date(bill.soldAt);
  const draw = (H) => {
    const doc = start([W, H], `Bill ${bill.billNo}`);
    let y = 14;
    const K = { size: S, color: '#000' };
    const rule = () => {
      y += 4;
      doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.9).dash(5, { space: 1 }).stroke('#000').undash();
      y += 5;
    };
    const mid = (t, o = {}) => { y += put(doc, t, M, y, IN, { ...K, bold: true, align: 'center', ...o }); };
    const pair = (label, value, o = {}) => {
      put(doc, label, M, y, IN - 74, { ...K, align: 'right', ...o });
      put(doc, value, W - M - 72, y, 72, { ...K, align: 'right', ...o });
      y += (o.size || S) * 1.3 + 2;
    };
    mid(shop.name, { size: 11 });
    const phones = clean(shop.phone).replace(/^(?=\d{10}(?!\d))/, '+91 ').split(/\s*[/,]\s*/).filter(Boolean);
    phones.forEach((p, i) => mid(`${i ? '' : 'Ph. No. : '}${p}${i < phones.length - 1 ? ' /' : ''}`));
    if (shop.gstin) mid(`GSTIN : ${shop.gstin}`);
    rule();
    y += put(doc, `Name: ${bill.customerName || ''}`, M, y, IN, K);
    rule();
    if (bill.cancelled) { mid('CANCELLED', { size: 10 }); y += 4; }
    const L = IN * 0.52;
    const f = (o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: tz }).format(sold);
    y += Math.max(put(doc, `Date: ${f({ day: '2-digit', month: '2-digit', year: '2-digit' })}`, M, y, L, K), put(doc, orderLabel(bill.orderType, bill.tableNo), M + L, y, IN - L, { ...K, bold: true }));
    y += put(doc, f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), M, y, L, K);
    y += Math.max(put(doc, bill.byName ? `Cashier: ${bill.byName}` : '', M, y, L - 4, K), put(doc, `Bill No.: ${bill.billNo}`, M + L, y, IN - L, K));
    rule();
    const C = [[M, 14], [M + 14, IN - 14 - 118], [W - M - 118, 28], [W - M - 88, 40], [W - M - 46, 46]];
    const cells = (t) => { y += Math.max(...t.map((s, i) => put(doc, s, C[i][0], y, C[i][1], { ...K, align: i > 1 ? 'right' : 'left' }))) + 2.5; };
    put(doc, 'No.Item', M, y, 80, K);
    cells(['', '', 'Qty.', 'Price', 'Amount']);
    rule();
    bill.items.forEach((l, i) => cells([String(i + 1), dishLabel(l), l.unitLabel ? l.qtyLabel : qtyNum(l.qty), money(l.pricePaise), money(l.totalPaise)]));
    rule();
    if (!bill.items.some((l) => l.unitLabel)) put(doc, `Total Qty: ${qtyNum(bill.items.reduce((s, l) => s + l.qty, 0))}`, M, y, 80, K);
    pair('Sub Total', money(bill.subtotalPaise));
    if (bill.discountPaise > 0) pair('Discount', `−${money(bill.discountPaise)}`);
    rule();
    pair('Grand Total', rupee(bill.totalPaise), { bold: true, size: 9.5 });
    if (bill.returnedPaise > 0) pair('Returned', `−${money(bill.returnedPaise)}`);
    if (bill.duePaise > 0) pair('To pay', money(bill.duePaise));
    rule();
    mid(shop.footer || '!! Thanks & Visit Again !!');
    if (payUrl) {
      y += 8;
      doc.rect(M, y, IN, 24).lineWidth(1).stroke('#000');
      put(doc, payLabel || 'Pay by UPI', M, y + 6.5, IN, { ...K, bold: true, align: 'center' });
      doc.link(M, y, IN, 24, payUrl);
      y += 24;
    }
    return { doc, height: Math.ceil(y + 14) };
  };
  return draw(draw(14000).height).doc; // once to measure, once for real
}

/** The bill as a pdfkit document, ready to pipe. Same shop, bill and pay arguments as invoiceHtml. */
export function billPdf(shop, bill, opts = {}) {
  const doc = shop.kind === 'restaurant' ? receipt(shop, bill, opts) : sheet(shop, bill, opts);
  doc.end();
  return doc;
}
