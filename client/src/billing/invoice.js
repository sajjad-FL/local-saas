// Ported from QEVION/lib/invoice.ts (keep the two in step): the bill as a printable invoice.
// The bill as a customer sees it: a tax invoice (shop has a GSTIN) or a plain bill, with the GST
// breakup, what they saved, and a barcode of the bill number. For PDF, printing and offline bills.
// Kept in step with the server's addons/invoice.js (the bill link page).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (paise) => (Math.round(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rupee = (paise) => `₹${money(paise)}`;
/** What is left of a line after returns, and its share of the bill discount. */
function netLines(bill) {
    const sub = bill.items.reduce((s, l) => s + l.totalPaise, 0) || 1;
    const disc = bill.discountPaise || 0;
    return bill.items.map((l) => {
        const kept = l.qty > 0 ? Math.max(0, l.qty - (l.returnedQty || 0)) / l.qty : 0;
        const gross = l.totalPaise * kept;
        return { line: l, kept, gross, net: gross - (disc * l.totalPaise * kept) / sub };
    });
}
/**
 * GST inside the prices, by rate: [{ rate, taxablePaise, cgstPaise, sgstPaise }]. Intra-state
 * (CGST + SGST, half each). Lines with no rate set are left out; null when no line has one.
 */
export function gstBreakup(bill) {
    const by = new Map();
    for (const { line, net } of netLines(bill)) {
        if (line.gstRate == null || net <= 0)
            continue;
        const r = line.gstRate;
        const taxable = (net * 100) / (100 + r);
        const g = by.get(r) || { rate: r, taxable: 0, tax: 0 };
        g.taxable += taxable;
        g.tax += net - taxable;
        by.set(r, g);
    }
    if (!by.size)
        return null;
    return [...by.values()].sort((a, b) => a.rate - b.rate).map((g) => {
        const half = Math.round(g.tax / 2);
        return { rate: g.rate, taxablePaise: Math.round(g.taxable), cgstPaise: half, sgstPaise: half };
    });
}
/** Below MRP plus the bill discount: "You saved ₹68". */
export function savedPaise(bill) {
    let saved = bill.discountPaise || 0;
    for (const { line, kept, gross } of netLines(bill)) {
        if (!line.mrpPaise || kept <= 0)
            continue;
        const atMrp = line.mrpPaise * line.qty * kept;
        if (atMrp > gross)
            saved += atMrp - gross;
    }
    return Math.round(saved);
}
// Code 128 (set B): bar/space widths of each symbol, 0–106 (103 start A, 104 start B, 106 stop).
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 '
    + '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 '
    + '111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 '
    + '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 '
    + '141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 '
    + '124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 '
    + '311141 411131 211412 211214 211232 2331112').split(' ');
/** The bill number as a Code 128 barcode (SVG), readable by any counter scanner. */
export function code128Svg(text, height = 44) {
    const chars = [...String(text)].filter((c) => c >= ' ' && c <= '~').slice(0, 40);
    const codes = [104, ...chars.map((c) => c.charCodeAt(0) - 32)];
    const check = codes.reduce((s, c, i) => s + c * (i || 1), 0) % 103;
    const widths = [...codes, check, 106].map((c) => C128[c]).join('');
    let x = 10; // quiet zone
    const bars = [];
    [...widths].forEach((w, i) => {
        const n = Number(w);
        if (i % 2 === 0)
            bars.push(`<rect x="${x}" y="0" width="${n}" height="${height}"/>`);
        x += n;
    });
    const total = x + 10;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total * 1.6}" height="${height}" preserveAspectRatio="none" role="img" aria-label="Bill ${esc(text)}" class="bc">${bars.join('')}</svg>`;
}
const fmtDate = (d, tz) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: tz }).format(d);
const fmtTime = (d, tz) => new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: tz }).format(d).toUpperCase();
const qtyNum = (q) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 1000) / 1000));
/** "Dine In: 2", "Takeaway", "Delivery"; empty for a shop bill. */
export function orderLabel(orderType, tableNo) {
    if (orderType === 'dinein')
        return tableNo ? `Dine In: ${tableNo}` : 'Dine In';
    if (orderType === 'takeaway')
        return 'Takeaway';
    if (orderType === 'delivery')
        return 'Delivery';
    return '';
}
/** A restaurant line as the roll prints it: "Rasgulla 22", "Dal Makhani Half 90" (name, portion, price). */
function dishLabel(l) {
  const portion = l.unitLabel ? '' : (/^[\d.]+ (.+)$/.exec(l.qtyLabel || '')?.[1] ?? '');
  const price = l.pricePaise % 100 ? (l.pricePaise / 100).toFixed(2) : String(l.pricePaise / 100);
  const name = [l.name, l.detail, portion].filter(Boolean).join(' ');
  return name.endsWith(` ${price}`) ? name : `${name} ${price}`;
}

/**
 * A restaurant's bill: the plain counter receipt, black on white, the same on paper, PDF and the bill link.
 * Layout is fixed to the shop's own printed receipt: no title, tax table, payment line or barcode.
 * Discount, returned, to pay and CANCELLED lines appear only when a bill has them.
 */
function restaurantBillHtml(shop, bill, opts) {
  const paper = opts.paper || 'screen';
  const thermal = paper === '58' || paper === '80';
  const tz = bill.timeZone || 'Asia/Kolkata';
  const sold = new Date(bill.soldAt);
  const date = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: tz }).format(sold);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(sold);
  const order = orderLabel(bill.orderType, bill.tableNo);
  const phone = String(shop.phone ?? '').trim().replace(/^(?=\d{10}(?!\d))/, '+91 ');
  const looseQty = bill.items.some((l) => l.unitLabel);
  const totalQty = bill.items.reduce((s, l) => s + l.qty, 0);
  // Drawn as SVG: printers drop CSS backgrounds.
  const rule = '<svg class="rule" width="100%" height="2" aria-hidden="true"><line x1="0" y1="1" x2="100%" y2="1" stroke="#000" stroke-width="1.6" stroke-dasharray="7 1.2"/></svg>';
  const rows = bill.items.map((l, i) => `<tr><td class="no">${i + 1}</td><td class="it">${esc(dishLabel(l))}</td><td class="n">${l.unitLabel ? esc(l.qtyLabel) : qtyNum(l.qty)}</td><td class="n">${money(l.pricePaise)}</td><td class="n">${money(l.totalPaise)}</td></tr>`).join('');
  const line = (label, value, cls = '') => `<div class="sum ${cls}"><span></span><span>${label}</span><span>${value}</span></div>`;
  const css = `
  *{box-sizing:border-box}
  body{margin:0;font-family:Verdana,"DejaVu Sans",Geneva,Roboto,sans-serif;color:#000;background:${paper === 'screen' ? '#EEF1F5' : '#fff'};font-size:${paper === '58' ? 9 : 13}px;line-height:1.3}
  .rb{background:#fff;${thermal ? `max-width:${paper === '58' ? 48 : 72}mm;margin:0 auto` : `max-width:340px;margin:${paper === 'screen' ? '16px auto' : '0 auto'};${paper === 'screen' ? 'padding:18px 16px;' : ''}`}}
  .rh{text-align:center;font-weight:700;font-size:.86em;line-height:1.35}
  .rh h1{font-size:1.24em;margin:0 0 .25em;font-weight:700;letter-spacing:.02em}
  .rule{display:block;margin:.45em 0}
  .rm{display:grid;grid-template-columns:52% 48%;padding:.55em 0 .1em}
  .rm b{font-weight:700}
  .cn{min-height:1.3em;padding:.1em 0}
  table{width:100%;border-collapse:collapse;font-size:inherit;line-height:inherit}
  thead{display:table-row-group}
  th{font-weight:400;text-align:right;padding:.1em 0;white-space:nowrap}
  th.l{text-align:left}
  td{padding:.22em 0;vertical-align:top}
  .no{width:10%;padding-left:.7em}
  .n{text-align:right;white-space:nowrap;padding-left:.55em}
  .q{width:9%}.p{width:18%}.a{width:21%}
  th.n{padding-left:.1em}
  .rr{padding:0 0 .3em}
  .sum{display:grid;grid-template-columns:42% 1fr minmax(${bill.subtotalPaise >= 100000 ? 30 : 22.5}%,auto)}
  .sum span:last-child{padding-left:.6em}
  .sum span{text-align:right;white-space:nowrap}
  .sum span:first-child{text-align:center}
  .gt{grid-template-columns:1fr minmax(32%,auto);font-weight:700;font-size:1.08em;padding:.15em 0}
  .gt span:first-child{text-align:right}
  .th{text-align:center;font-weight:700;font-size:.92em;padding:.35em 0 .2em}
  .void{text-align:center;font-weight:700;border:1.5px solid #000;padding:.25em;margin:.4em 0}
  .pay{display:block;margin:12px 0 0;border:1.5px solid #000;color:#000;text-align:center;text-decoration:none;font-weight:700;padding:10px}
  ${thermal ? '@page{margin:3mm 2mm}' : paper === 'a4' ? '@page{margin:12mm}' : ''}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bill ${esc(bill.billNo)} · ${esc(shop.name)}</title><meta name="robots" content="noindex"><style>${css}</style></head><body>
<div class="rb"${thermal ? ` data-roll="${paper}"` : ''}>
  <div class="rh"><h1>${esc(shop.name)}</h1>
    ${phone ? `<div>Ph. No. : ${esc(phone).replace(/\s*[\/,]\s*/, ' /<br>')}</div>` : ''}
    ${shop.gstin ? `<div>GSTIN : ${esc(shop.gstin)}</div>` : ''}
  </div>
  ${rule}
  <div class="cn">Name: ${esc(bill.customerName)}</div>
  ${rule}
  ${bill.cancelled ? '<div class="void">CANCELLED</div>' : ''}
  <div class="rm">
    <span>Date: ${date}<br>${time}</span><b>${esc(order)}</b>
    <span>${bill.byName ? `Cashier: ${esc(bill.byName)}` : ''}</span><span>Bill No.: ${esc(bill.billNo)}</span>
  </div>
  ${rule}
  <table><thead><tr><th class="l" colspan="2">No.Item</th><th class="n q">Qty.</th><th class="n p">Price</th><th class="n a">Amount</th></tr></thead>
  <tbody><tr><td class="rr" colspan="5">${rule}</td></tr>${rows}</tbody></table>
  ${rule}
  <div class="sum"><span>${looseQty ? '' : `Total Qty: ${qtyNum(totalQty)}`}</span><span>Sub Total</span><span>${money(bill.subtotalPaise)}</span></div>
  ${bill.discountPaise > 0 ? line('Discount', `−${money(bill.discountPaise)}`) : ''}
  ${rule}
  <div class="sum gt"><span>Grand Total</span><span>${rupee(bill.totalPaise)}</span></div>
  ${bill.returnedPaise > 0 ? line('Returned', `−${money(bill.returnedPaise)}`) : ''}
  ${bill.duePaise > 0 ? line('To pay', money(bill.duePaise)) : ''}
  ${rule}
  <div class="th">${shop.footer ? esc(shop.footer) : '!! Thanks &amp; Visit Again !!'}</div>
  ${opts.payUrl ? `<a class="pay" href="${esc(opts.payUrl)}">${esc(opts.payLabel || 'Pay by UPI')}</a>` : ''}
</div></body></html>`;
}

/**
 * The invoice as HTML.
 * shop: { kind, name, address, phone, gstin, licenceNo, footer }  (kind 'restaurant': the counter receipt above)
 * bill: { billNo, soldAt, timeZone, byName, orderType, tableNo, customerName, customerPhone, items[], subtotalPaise,
 *   discountPaise, totalPaise, returnedPaise, paidPaise, duePaise, paymentMode, paymentLabel, cancelled }
 *   each item: { name, detail, extra (batch text), qty, qtyLabel, unitLabel, pricePaise, totalPaise,
 *   returnedQty, returnedLabel, gstRate, hsn, mrpPaise }
 * opts: { paper: 'screen' | 'a4' | '80' | '58', payUrl, payLabel }
 */
export function invoiceHtml(shop, bill, opts = {}) {
    if (shop.kind === 'restaurant') return restaurantBillHtml(shop, bill, opts);
    const paper = opts.paper || 'screen';
    const thermal = paper === '58' || paper === '80';
    const tz = bill.timeZone || 'Asia/Kolkata';
    const sold = new Date(bill.soldAt);
    const gst = shop.gstin ? gstBreakup(bill) : null;
    const saved = savedPaise(bill);
    const totalQty = bill.items.reduce((s, l) => s + (l.unitLabel ? 1 : l.qty), 0);
    const looseQty = bill.items.some((l) => l.unitLabel);
    const title = shop.gstin ? 'Tax Invoice' : 'Bill';
    const rows = bill.items.map((l) => `<tr>
    <td class="desc"><div class="nm">${esc(l.name)}</div>${[
        l.detail, l.extra, l.hsn && shop.gstin ? `HSN ${l.hsn}${l.gstRate != null ? ` · GST ${l.gstRate}%` : ''}` : '',
        l.returnedQty ? `${l.returnedLabel || qtyNum(l.returnedQty)} returned` : '',
    ].filter(Boolean).map((t) => `<div class="sub">${esc(t)}</div>`).join('')}</td>
    <td class="q">${esc(l.qtyLabel || qtyNum(l.qty))}</td>
    <td class="n">${money(l.pricePaise)}</td>
    <td class="n b">${money(l.totalPaise)}</td></tr>`).join('');
    const gstRows = gst ? gst.map((g) => `<tr><td>${g.rate}%</td><td class="n">${money(g.taxablePaise)}</td><td class="n">${money(g.cgstPaise)}</td><td class="n">${money(g.sgstPaise)}</td></tr>`).join('') : '';
    const gstTotal = gst ? gst.reduce((t, g) => ({ taxable: t.taxable + g.taxablePaise, cgst: t.cgst + g.cgstPaise, sgst: t.sgst + g.sgstPaise }), { taxable: 0, cgst: 0, sgst: 0 }) : null;
    const after = [
        bill.discountPaise > 0 ? `<div class="line"><span>Subtotal</span><span>${rupee(bill.subtotalPaise)}</span></div><div class="line"><span>Discount</span><span>−${rupee(bill.discountPaise)}</span></div>` : '',
    ].join('');
    const settle = [
        bill.returnedPaise > 0 ? `<div class="line"><span>Returned</span><span>−${rupee(bill.returnedPaise)}</span></div>` : '',
        bill.paymentMode === 'credit' && bill.paidPaise > 0 ? `<div class="line"><span>Paid</span><span>${rupee(bill.paidPaise)}</span></div>` : '',
        bill.duePaise > 0 ? `<div class="line due"><span>To pay</span><span>${rupee(bill.duePaise)}</span></div>` : '',
    ].join('');
    const css = `
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#191C1E;background:${paper === 'screen' ? '#EEF1F5' : '#fff'};-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .inv{max-width:${paper === 'a4' ? '560px' : '480px'};margin:${paper === 'screen' ? '16px auto 32px' : '0 auto'};background:#fff;${paper === 'screen' ? 'border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,36,76,.10)' : ''}}
  .head{background:linear-gradient(135deg,#00244C,#0B3A6E);color:#fff;text-align:center;padding:22px 16px 18px}
  .head h1{margin:0;font-size:26px;letter-spacing:.06em;text-transform:uppercase;font-weight:800}
  .head p{margin:6px 0 0;font-size:14px;opacity:.92}
  .pill{display:inline-block;margin-top:10px;padding:5px 14px;border-radius:999px;background:rgba(255,255,255,.16);font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;letter-spacing:.06em}
  .stripe{height:5px;background:linear-gradient(90deg,#F5A524,#E4572E,#0B3A6E)}
  .body{padding:16px 18px 20px}
  .title{text-align:center;color:#0B3A6E;font-weight:800;letter-spacing:.18em;text-transform:uppercase;font-size:17px;margin:4px 0 14px}
  .meta{display:grid;grid-template-columns:1fr auto;gap:6px 12px;font-size:14px;color:#43474F}
  .meta b{color:#191C1E;font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:600}
  .meta .r{text-align:right}
  hr{border:0;border-top:1.5px dashed #C3C6D1;margin:14px 0}
  .cust{display:flex;justify-content:space-between;gap:12px;background:#EEF4FF;border:1px solid #C9DAF5;border-radius:12px;padding:12px 16px}
  .cust small{display:block;color:#1B4FA8;font-weight:700;font-size:11px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:3px}
  .cust div{font-weight:700;font-size:15px}.cust .r{text-align:right}.cust .ph{font-family:ui-monospace,Menlo,Consolas,monospace}
  table{width:100%;border-collapse:collapse}
  .items th{color:#1B4FA8;font-size:12px;letter-spacing:.04em;text-transform:uppercase;text-align:right;padding:6px 4px;border-bottom:1.5px dashed #C3C6D1}
  .items th:first-child{text-align:left}
  .items td{padding:10px 4px;border-bottom:1px dashed #E0E3E5;vertical-align:top;font-size:14px}
  .items .q{text-align:center;color:#43474F;white-space:nowrap}
  .n{text-align:right;font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}
  .b{font-weight:700}
  .nm{font-weight:500}.sub{color:#737780;font-size:12px;margin-top:2px}
  .count{display:flex;justify-content:space-between;color:#43474F;font-size:13px;margin:12px 0}
  .count b{color:#191C1E}
  .line{display:flex;justify-content:space-between;font-size:14px;color:#43474F;padding:3px 2px}
  .line span:last-child{font-family:ui-monospace,Menlo,Consolas,monospace}
  .line.due{color:#7A4A00;font-weight:700}
  .total{display:flex;justify-content:space-between;align-items:center;background:linear-gradient(135deg,#0B3A6E,#1B4FA8);color:#fff;border-radius:12px;padding:16px 20px;margin:10px 0}
  .total span:first-child{font-weight:800;letter-spacing:.06em;text-transform:uppercase}
  .total span:last-child{font-size:26px;font-weight:800;font-family:ui-monospace,Menlo,Consolas,monospace}
  .paid{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px;color:#43474F}
  .saved{background:#DDF5EA;color:#05603F;font-weight:700;border-radius:999px;padding:5px 12px;white-space:nowrap}
  .gst h3{text-align:center;color:#43474F;font-size:13px;letter-spacing:.06em;text-transform:uppercase;margin:0 0 8px}
  .gst table{background:#F5F7FA;border-radius:10px;overflow:hidden;font-size:13px}
  .gst th{text-align:right;padding:8px 10px;font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:600;border-bottom:1px solid #DDE1E7}
  .gst td{padding:6px 10px;font-family:ui-monospace,Menlo,Consolas,monospace}
  .gst th:first-child,.gst td:first-child{text-align:left}
  .gst tr.t td{font-weight:700;border-top:1px solid #DDE1E7}
  .bcw{text-align:center;margin-top:4px}.bc{max-width:100%;height:44px}
  .bcw div{font-family:ui-monospace,Menlo,Consolas,monospace;color:#43474F;letter-spacing:.12em;font-size:12px;margin-top:2px}
  .thanks{text-align:center;color:#0B3A6E;font-weight:700;margin:14px 0 2px;font-size:16px}
  .foot{text-align:center;color:#545F72;font-size:12px;margin:2px 0}
  .void{background:#FFDAD6;color:#93000A;border-radius:8px;padding:8px;text-align:center;font-weight:700;margin:10px 0}
  .pay{display:block;margin:14px 0 0;background:#05603F;color:#fff;text-align:center;text-decoration:none;font-weight:700;padding:13px;border-radius:10px}
  ${thermal ? `
  @page{margin:3mm 2mm}
  body{font-size:${paper === '58' ? 10 : 11}px;color:#000}
  .inv{max-width:none;margin:0}
  .head{background:none;color:#000;padding:4px 0 6px}.head h1{font-size:${paper === '58' ? 15 : 18}px}.head p{font-size:.95em;margin-top:2px}
  .pill{background:none;border:1px solid #000;padding:2px 8px;margin-top:4px;font-size:.9em}
  .stripe{display:none}.body{padding:0}.title{color:#000;font-size:1.15em;margin:6px 0}
  .meta{font-size:1em;color:#000}.cust{background:none;border:1px dashed #000;border-radius:4px;padding:5px 8px}.cust small{color:#000}.cust div{font-size:1em}
  .items th{color:#000;font-size:.85em;padding:3px 1px}.items td{font-size:1em;padding:4px 1px}.items td.q{padding-right:6px}.sub{color:#000}
  .total{background:none;color:#000;border:1.5px solid #000;border-radius:4px;padding:6px 8px}.total span:last-child{font-size:1.5em}
  .saved{background:none;color:#000;border:1px solid #000;padding:2px 6px}.paid,.line,.count{color:#000;font-size:1em}
  .gst table{background:none;font-size:.9em}.gst th,.gst td{padding:2px 3px}
  .gst h3{color:#000}.thanks{color:#000;font-size:1.1em}.foot{color:#000}hr{border-top-color:#000;margin:6px 0}` : ''}
  ${paper === 'a4' ? '@page{margin:12mm}' : ''}`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} ${esc(bill.billNo)} · ${esc(shop.name)}</title><meta name="robots" content="noindex"><style>${css}</style></head><body>
<div class="inv">
  <div class="head">
    <h1>${esc(shop.name)}</h1>
    ${shop.address ? `<p>${esc(shop.address)}</p>` : ''}
    ${shop.phone ? `<p>Ph: ${esc(shop.phone)}</p>` : ''}
    ${shop.gstin ? `<div class="pill">GSTIN: ${esc(shop.gstin)}</div>` : ''}
    ${shop.licenceNo ? `<p style="font-size:12px">Drug licence ${esc(shop.licenceNo)}</p>` : ''}
  </div>
  <div class="stripe"></div>
  <div class="body">
    <div class="title">${title}</div>
    <div class="meta">
      <span>Bill No: <b>${esc(bill.billNo)}</b></span><span class="r">Date: <b>${fmtDate(sold, tz)}</b></span>
      <span>${bill.byName ? `Billed by: <b style="font-family:inherit">${esc(bill.byName)}</b>` : ''}</span><span class="r">Time: <b>${fmtTime(sold, tz)}</b></span>
    </div>
    ${bill.cancelled ? '<div class="void">CANCELLED</div>' : ''}
    ${bill.customerName || bill.customerPhone ? `<hr><div class="cust">
      <div><small>Customer name</small>${esc(bill.customerName || 'Customer')}</div>
      ${bill.customerPhone ? `<div class="r"><small>Phone number</small><span class="ph">${esc(bill.customerPhone)}</span></div>` : ''}
    </div>` : ''}
    <hr>
    <table class="items"><thead><tr><th>Item description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="count"><span>Items: <b>${bill.items.length}</b>${looseQty ? '' : ` &nbsp;|&nbsp; Total Qty: <b>${qtyNum(totalQty)}</b>`}</span><span>${gst ? 'Incl. of all taxes' : ''}</span></div>
    ${after}
    <div class="total"><span>Total amount</span><span>${rupee(bill.totalPaise)}</span></div>
    ${settle}
    <div class="paid"><span>${bill.paymentMode === 'credit' ? (bill.duePaise > 0 ? 'On credit (pay later)' : 'Paid') : `Paid via ${esc(bill.paymentLabel || bill.paymentMode)}`}</span>${saved > 0 ? `<span class="saved">You Saved ${rupee(saved)}</span>` : ''}</div>
    ${opts.payUrl ? `<a class="pay" href="${esc(opts.payUrl)}">${esc(opts.payLabel || 'Pay by UPI')}</a>` : ''}
    ${gst ? `<hr><div class="gst"><h3>GST breakup details</h3><table>
      <thead><tr><th>GST%</th><th>Taxable</th><th>CGST</th><th>SGST</th></tr></thead>
      <tbody>${gstRows}<tr class="t"><td>Total</td><td class="n">${money(gstTotal.taxable)}</td><td class="n">${money(gstTotal.cgst)}</td><td class="n">${money(gstTotal.sgst)}</td></tr></tbody></table></div>` : ''}
    <hr>
    <div class="bcw">${code128Svg(bill.billNo)}<div>${esc(bill.billNo)}</div></div>
    <div class="thanks">* Thank you for shopping with us! *</div>
    ${shop.footer ? `<div class="foot">${esc(shop.footer)}</div>` : ''}
  </div>
</div></body></html>`;
}
/**
 * A restaurant's order slip (KOT): the second receipt that prints after the bill. The waiter takes it
 * to the counter or kitchen, so it shows the table, bill number, time and how many of each dish, and
 * no prices. Starts on a new page, so a thermal printer cuts it off as its own slip.
 */
export function orderSlipBlock(shop, bill, opts = {}) {
    const paper = opts.paper || '80';
    const tz = bill.timeZone || 'Asia/Kolkata';
    const sold = new Date(bill.soldAt);
    const order = orderLabel(bill.orderType, bill.tableNo) || 'Order';
    const totalQty = bill.items.reduce((s, l) => s + (l.unitLabel ? 1 : l.qty), 0);
    const looseQty = bill.items.some((l) => l.unitLabel);
    const size = paper === '58' ? 10 : 11;
    const rows = bill.items.map((l) => `<tr><td class="kq">${esc(l.qtyLabel || qtyNum(l.qty))}</td><td class="kn">${esc(l.name)}${l.detail ? `<div class="ks">${esc(l.detail)}</div>` : ''}</td></tr>`).join('');
    return `<style>
  .kot{break-before:page;page-break-before:always;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#000;font-size:${size}px;max-width:${paper === '58' ? '48mm' : paper === '80' ? '72mm' : '560px'};margin:0 auto;padding:2px 0}
  .kot .k1{text-align:center;font-weight:700;font-size:1.05em;text-transform:uppercase;letter-spacing:.04em}
  .kot .k2{text-align:center;font-weight:800;letter-spacing:.2em;margin:4px 0 6px;font-size:1.15em}
  .kot .ko{text-align:center;font-weight:800;font-size:2em;border:2px solid #000;border-radius:4px;padding:4px 6px;margin:4px 0 8px}
  .kot .km{display:flex;justify-content:space-between;gap:8px;margin:2px 0}
  .kot .km b{font-family:ui-monospace,Menlo,Consolas,monospace}
  .kot hr{border:0;border-top:1.5px dashed #000;margin:6px 0}
  .kot table{width:100%;border-collapse:collapse}
  .kot td{padding:4px 2px;vertical-align:top;border-bottom:1px dashed #999;font-size:1.25em}
  .kot .kq{width:1%;white-space:nowrap;font-weight:800;padding-right:10px}
  .kot .kn{font-weight:600}.kot .ks{font-weight:400;font-size:.8em}
  .kot .kt{display:flex;justify-content:space-between;margin-top:6px;font-weight:700}
  .kot .kv{text-align:center;font-weight:800;border:1.5px solid #000;padding:4px;margin:6px 0}
  </style>
  <section class="kot"${paper === '58' || paper === '80' ? ` data-roll="${paper}"` : ''}>
    <div class="k1">${esc(shop.name)}</div>
    <div class="k2">ORDER SLIP</div>
    <div class="ko">${esc(order)}</div>
    ${bill.cancelled ? '<div class="kv">CANCELLED</div>' : ''}
    <div class="km"><span>Bill No: <b>${esc(bill.billNo)}</b></span><span>${fmtTime(sold, tz)}</span></div>
    <div class="km"><span>${bill.byName ? `Cashier: ${esc(bill.byName)}` : ''}</span><span>${fmtDate(sold, tz)}</span></div>
    ${bill.customerName ? `<div class="km"><span>For: ${esc(bill.customerName)}</span><span></span></div>` : ''}
    <hr>
    <table><tbody>${rows}</tbody></table>
    <div class="kt"><span>Items: ${bill.items.length}</span><span>${looseQty ? '' : `Total Qty: ${qtyNum(totalQty)}`}</span></div>
  </section>`;
}
