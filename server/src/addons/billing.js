// Pure helpers for QEVION billing: phone numbers, bill totals and WhatsApp message text.
// No database here, so test.js can check them.
import { orderLabel } from './invoice.js';

// A WhatsApp number as digits with the country code. A bare 10-digit number (or 0 + 10) is Indian.
// Returns null when it can't be a phone number.
export function normalizeWhatsApp(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) {
    return /^[6-9]/.test(d) ? `91${d}` : null; // Indian mobiles start 6–9
  }
  if (d.length === 12 && d.startsWith('91')) return /^[6-9]/.test(d.slice(2)) ? d : null;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export const prettyPhone = (d) => (d && d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : d ? `+${d}` : '');

export const rupees = (paise) => {
  const r = paise / 100;
  return `₹${Number.isInteger(r) ? r.toLocaleString('en-IN') : r.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

// lines: [{ qty, pricePaise }]. Discount is capped at the subtotal. Weighed items round to the paisa.
export function billTotals(lines, discountPaise = 0) {
  const items = lines.map((l) => ({ ...l, totalPaise: Math.round(l.qty * l.pricePaise) }));
  const subtotalPaise = items.reduce((sum, l) => sum + l.totalPaise, 0);
  const discount = Math.min(Math.max(0, discountPaise), subtotalPaise);
  return { items, subtotalPaise, discountPaise: discount, totalPaise: subtotalPaise - discount };
}

const MODE_LABEL = { cash: 'Cash', upi: 'UPI', card: 'Card', other: 'Other', credit: 'Credit (pay later)' };
export const paymentLabel = (mode) => MODE_LABEL[mode] || 'Other';

export function billDate(date, timeZone = 'Asia/Kolkata') {
  return new Date(date).toLocaleString('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Indian financial year (April to March) a date falls in, e.g. "2026-27".
export function fyLabel(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' })
    .formatToParts(new Date(date)).map((p) => [p.type, p.value]));
  const y = Number(parts.year);
  const start = Number(parts.month) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const billNoFor = (fy, n) => (fy && fy !== 'legacy' ? `${fy}/${String(n).padStart(4, '0')}` : String(n));

const UNIT_LABEL = { pcs: '', kg: ' kg', g: ' g', l: ' L', ml: ' ml', m: ' m' };
export const qtyLabel = (qty, unit = 'pcs') => `${Number(qty).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${UNIT_LABEL[unit] ?? ''}`;
// A bill line's quantity: "2 kg", or for packs "2 × Tray of 30".
export const lineQtyLabel = (l, qty = l.qty) => (l.packName
  // "Strip of 15" already says its size; a restaurant's "Half" plate (1 piece) needs none.
  ? `${qtyLabel(qty)} × ${l.packName}${/\d/.test(l.packName) || (l.packSize === 1 && (l.baseUnit || 'pcs') === 'pcs') ? '' : ` of ${qtyLabel(l.packSize, l.baseUnit || 'pcs')}`}`
  : qtyLabel(qty, l.unit));

// Medicines: "Batch B123 · Exp 03/27" for each batch a line was sold from.
export const expiryLabel = (d) => {
  if (!d) return '';
  const t = new Date(d);
  return `${String(t.getUTCMonth() + 1).padStart(2, '0')}/${String(t.getUTCFullYear()).slice(2)}`;
};
export const lineBatchLabel = (l) => (l.batches || [])
  .map((b) => `Batch ${b.batchNo}${b.expiry ? ` · Exp ${expiryLabel(b.expiry)}` : ''}`)
  .join(', ');

// What a bill put on the customer's account: the part not paid at the counter, less returns taken
// off the account. Below 0 when more came back than was left to pay.
export function billOnAccount(bill) {
  if (bill.cancelledAt) return 0;
  const creditReturns = (bill.returns || []).filter((r) => r.refundMode === 'credit').reduce((s, r) => s + r.refundPaise, 0);
  return (bill.paymentMode === 'credit' ? bill.totalPaise - (bill.paidPaise ?? 0) : 0) - creditReturns;
}

/**
 * Payments are taken for the customer, not for one bill, and clear the oldest bill first. So what
 * they still owe sits on their newest bills. bills: newest first. Returns Map(bill id -> paise due).
 */
export function spreadBalance(balancePaise, bills) {
  const dues = new Map();
  let left = balancePaise;
  for (const b of bills) {
    if (left <= 0) break;
    const due = b.paymentMode === 'credit' ? Math.min(left, billOnAccount(b)) : 0;
    if (due <= 0) continue;
    dues.set(String(b._id), due);
    left -= due;
  }
  return dues;
}

// What is still owed on a bill. $locals.duePaise (set by withDues in billingRoutes) counts payments
// taken later; without it, this is what was owed when the bill was made.
export function billDue(bill) {
  if (bill.cancelledAt || bill.paymentMode !== 'credit') return 0;
  return bill.$locals?.duePaise ?? Math.max(0, billOnAccount(bill));
}

// How much of a bill was paid after the sale.
export const billPaidLater = (bill) => (bill.paymentMode === 'credit' ? Math.max(0, billOnAccount(bill)) - billDue(bill) : 0);

// upi://pay link: any UPI app opens it with the amount filled in. Also the content of the QR.
export function upiLink({ upiId, payee, amountPaise, note }) {
  if (!upiId) return null;
  const q = new URLSearchParams({ pa: upiId, pn: (payee || '').slice(0, 50), cu: 'INR' });
  if (amountPaise > 0) q.set('am', (amountPaise / 100).toFixed(2));
  if (note) q.set('tn', note.slice(0, 50));
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

// WhatsApp turns bill numbers and prices into links; inside ``` it leaves them alone, and columns line up.
const ROW = 26; // letters that fit one line of a phone's chat bubble
const plain = (s) => String(s ?? '').replace(/[`\s]+/g, ' ').trim();
const two = (a, b) => (a.length + b.length < ROW ? a + ' '.repeat(ROW - a.length - b.length) + b : `${a}\n${b.padStart(ROW)}`);
const amount = (paise) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Breaks long names between words. */
function wrap(text) {
  const out = [''];
  for (const w of plain(text).split(' ')) {
    if (out[out.length - 1] && out[out.length - 1].length + w.length >= ROW) out.push(w);
    else out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + w;
  }
  return out;
}

const MAX_MESSAGE_LINES = 12; // longer bills list the first items and point to the link

// The text WhatsApp opens with when the shop sends a bill.
export function billMessage({ shopName, bill, url, pdfUrl, timeZone }) {
  const number = bill.billNo || bill.number;
  const items = bill.items || [];
  const shown = items.length > MAX_MESSAGE_LINES ? items.slice(0, 10) : items;
  const sold = new Date(bill.soldAt || bill.createdAt);
  const zone = timeZone || 'Asia/Kolkata';
  const order = orderLabel(bill.orderType, bill.tableNo);
  const line = '-'.repeat(ROW);
  const rows = [
    two('Bill no.', String(number)),
    two('Date', sold.toLocaleDateString('en-IN', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' })),
    two('Time', sold.toLocaleTimeString('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' })),
    ...(order ? [two('Order', plain(order))] : []),
    line,
    ...shown.flatMap((l) => [
      ...wrap(`${l.name}${l.detail ? ` (${l.detail})` : ''}`),
      ...(l.batches?.length ? wrap(lineBatchLabel(l)) : []),
      two(`${plain(lineQtyLabel(l).replace(' × ', ' '))} x ${amount(l.pricePaise)}`, amount(l.totalPaise)),
    ]),
  ];
  if (shown.length < items.length) rows.push(`+ ${items.length - shown.length} more items`);
  rows.push(line);
  if (bill.discountPaise > 0) rows.push(two('Subtotal', amount(bill.subtotalPaise)), two('Discount', `-${amount(bill.discountPaise)}`));
  rows.push(two('TOTAL', `₹${amount(bill.totalPaise)}`));
  if (bill.returnedPaise > 0) rows.push(two('Returned', `-${amount(bill.returnedPaise)}`));
  if (bill.paymentMode === 'credit') {
    const due = billDue(bill);
    const paid = (bill.paidPaise ?? 0) + billPaidLater(bill);
    if (paid > 0) rows.push(two('Paid', amount(paid)));
    if (due > 0) rows.push(two('BALANCE DUE', `₹${amount(due)}`));
  } else {
    rows.push(two('Paid by', paymentLabel(bill.paymentMode)));
  }
  const lines = [`*${shopName}*`, `Dear ${plain(bill.customerName) || 'customer'}, thank you for your purchase.`, '', `\`\`\`${rows.join('\n')}\`\`\``];
  if (url) lines.push('', shown.length < items.length ? 'See all items and your full bill:' : 'View your full bill:', url);
  if (pdfUrl) lines.push('', 'Download PDF:', pdfUrl);
  return lines.join('\n');
}

// A polite nudge about what a customer owes, with a UPI link when the shop has one.
export function reminderMessage({ shopName, name, balancePaise, upiId }) {
  const first = (name || '').trim().split(/\s+/)[0];
  const lines = [
    `Hi${first ? ` ${first}` : ''}, a gentle reminder from *${shopName}*.`,
    `Your balance with us is *${rupees(balancePaise)}*.`,
  ];
  const link = upiLink({ upiId, payee: shopName, amountPaise: balancePaise, note: `${shopName} balance` });
  if (link) lines.push('', `Pay by UPI to ${upiId}`);
  lines.push('', 'Thank you!');
  return lines.join('\n');
}

// Offer text for one customer: {name} becomes their name ("there" when we don't know it).
// product: the text about the advertised product, with its link (offers.js adText).
export function promoMessage(template, { name, shopName, product }) {
  const first = (name || '').trim().split(/\s+/)[0];
  const body = template.replaceAll('{name}', first || 'there').replaceAll('{shop}', shopName || '');
  return `${body}${product ? `\n\n${product}` : ''}\n\n— ${shopName}`;
}

export const waLink = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

// Midnight today in the shop's time zone, as a Date.
export function startOfDay(now = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000; // zone ahead of UTC by this much
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
}
