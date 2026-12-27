// QEVION billing on the website: helpers shared by New sale, Bills and the bill page.
// The rules match the phone app (QEVION/lib/money.ts, lib/store.ts, context/ScanSessionContext.tsx).
import { useCallback, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { invoiceHtml, orderSlipBlock } from './invoice.js';
import { encodeBarcode } from './barcodeEncode.js';

/** Calls the shop's inventory API: /api/businesses/<id>/inventory/... */
export const shopApi = (bizId, path, opts) => api(`/businesses/${bizId}/inventory${path}`, opts);

export const qs = (params) => {
  const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? `?${p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}` : '';
};

/** Every product of the shop (the server pages them 100 at a time). */
export async function loadAllProducts(bizId) {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 100; i += 1) {
    const page = await shopApi(bizId, `/products${qs({ limit: 100, cursor })}`);
    all.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return all;
}

// ---------- money and quantities ----------

/** ₹1,234.50: Indian grouping, paise only when there are any. */
export function formatRupees(paise) {
  const r = (paise || 0) / 100;
  const sign = r < 0 ? '−' : '';
  const abs = Math.abs(r);
  return `${sign}₹${abs.toLocaleString('en-IN', Number.isInteger(abs) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function parseRupeesInput(value) {
  const cleaned = String(value ?? '').trim().replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

const UNIT_SHORT = { pcs: '', kg: ' kg', g: ' g', l: ' L', ml: ' ml', m: ' m' };

/** 3 · 1.5 kg · 250 g */
export const qtyLabel = (qty, unit = 'pcs') =>
  `${Number(Number(qty).toFixed(3)).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${UNIT_SHORT[unit] ?? ''}`;

/** "per kg" / "each" */
export const perUnit = (unit = 'pcs') => (unit === 'pcs' ? 'each' : `per ${UNIT_SHORT[unit].trim()}`);

export const roundQty = (q) => Math.round(q * 1000) / 1000;

/** A bill line's amount: "2 × Tray of 30" for packs, else "1.5 kg". */
export function lineQtyLabel(l, qty = l.qty) {
  if (!l.packName) return qtyLabel(qty, l.unit);
  const base = l.baseUnit ?? 'pcs';
  const one = l.packSize === 1 && base === 'pcs';
  const size = l.packSize && !one && !/\d/.test(l.packName) ? ` of ${qtyLabel(l.packSize, base)}` : '';
  return `${qtyLabel(qty)} × ${l.packName}${size}`;
}

/** Same sums as the server: weighed lines round to the paisa; the discount is capped at the subtotal. */
export function billTotals(lines, discountPaise = 0) {
  const totals = lines.map((l) => Math.round(l.qty * l.pricePaise));
  const subtotalPaise = totals.reduce((s, t) => s + t, 0);
  const discount = Math.min(Math.max(0, discountPaise), subtotalPaise);
  return { lineTotals: totals, subtotalPaise, discountPaise: discount, totalPaise: subtotalPaise - discount };
}

export const MODE_LABEL = { cash: 'Cash', upi: 'UPI', card: 'Card', other: 'Other', credit: 'Udhaar' };
export const paymentLabel = (m) => (m === 'credit' ? 'Udhaar (pay later)' : MODE_LABEL[m] ?? m);

// ---------- phone numbers and links ----------

/** A WhatsApp number as digits with the country code (same rule as the server). Null when it isn't one. */
export function normalizeWhatsApp(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) return /^[6-9]/.test(d) ? `91${d}` : null;
  if (d.length === 12 && d.startsWith('91')) return /^[6-9]/.test(d.slice(2)) ? d : null;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export function prettyPhone(d) {
  if (!d) return '';
  return d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`;
}

/** upi://pay link: any UPI app opens it with the amount filled in. Also what the QR holds. */
export function upiLink({ upiId, payee, amountPaise, note }) {
  if (!upiId) return null;
  const parts = [`pa=${encodeURIComponent(upiId)}`, `pn=${encodeURIComponent(String(payee).slice(0, 50))}`, 'cu=INR'];
  if (amountPaise > 0) parts.push(`am=${(amountPaise / 100).toFixed(2)}`);
  if (note) parts.push(`tn=${encodeURIComponent(note.slice(0, 50))}`);
  return `upi://pay?${parts.join('&')}`;
}

// ---------- products ----------

export const barcodeKey = (b) => String(b ?? '').replace(/\D/g, '').replace(/^0+/, '');
export const isService = (p) => p.kind === 'service';
export const neverStocked = (p) => !!p.neverStocked && p.stockQty <= 0;
export const isOut = (p) => !isService(p) && !neverStocked(p) && p.stockQty <= 0;
/** How an item's stock reads in the list. */
export function stockState(p) {
  if (isService(p)) return { text: 'Service', tone: 'gray' };
  if (neverStocked(p)) return { text: 'No stock yet', tone: 'gray' };
  if (p.stockQty <= 0) return { text: 'Out of stock', tone: 'red' };
  if (p.reorderLevel > 0 && p.stockQty <= p.reorderLevel) return { text: 'Low', tone: 'amber' };
  return null;
}

export const isLow = (p) => !isService(p) && !neverStocked(p) && (p.stockQty <= 0 || (p.reorderLevel > 0 && p.stockQty <= p.reorderLevel));

/** Every word must appear in the name, brand, category, part no., colour or barcode. */
export function searchProducts(products, q, limit = 60) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return products.slice(0, limit);
  const out = [];
  for (const p of products) {
    const hay = `${p.name} ${p.brand ?? ''} ${p.category ?? ''} ${p.sku ?? ''} ${p.color ?? ''} ${p.barcode}`.toLowerCase();
    if (words.every((w) => hay.includes(w))) {
      out.push(p);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export const findPack = (product, name) => (name && product?.packs?.find((k) => k.name === name)) || null;

/** "Tray of 30", "Coil of 90 m" */
export function packLabel(pack, unit) {
  const size = Number(pack.size).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  if (/\d/.test(pack.name)) return pack.name;
  if (Number(pack.size) === 1 && unit === 'pcs') return pack.name;
  return `${pack.name} of ${size}${unit === 'pcs' ? '' : ` ${unit}`}`;
}

/**
 * Today's rates: the price of one was changed, so its tray, dozen and peti move by the same share
 * (₹7 → ₹7.70 is 10% more, so a ₹195 tray becomes ₹215). Retail and wholesale move separately.
 * typed: prices the person typed, "id" | "id#pack", with "~w" for wholesale. A pack typed by hand is left alone.
 */
export function followRates(p, typed) {
  const out = {};
  for (const w of ['', '~w']) {
    const old = w ? p.wholesalePricePaise : p.pricePaise;
    const now = parseRupeesInput(typed[p.id + w]);
    if (!(old > 0) || !(now > 0) || Math.round(now * 100) === old) continue;
    for (const k of p.packs) {
      const was = w ? k.wholesalePricePaise : k.pricePaise;
      const key = `${p.id}#${k.name}${w}`;
      if (!(was > 0) || typed[key] !== undefined) continue;
      const next = (was * now * 100) / old;
      const step = next >= 5000 ? 100 : 10; // whole rupees from ₹50, else 10 paise
      const paise = Math.max(step, Math.round(next / step) * step);
      if (paise !== was) out[key] = String(paise / 100);
    }
  }
  return out;
}

/** What broken stock is called: eggs break, other goods are damaged. */
export const damageWord = (shopKind, unit) => (shopKind === 'eggs' && unit === 'pcs' ? 'Broken' : 'Damaged');

/** Why a product can't go in the cart. */
export function stockMessage(product, left) {
  if (product.stockQty <= 0) return product.neverStocked ? `${product.name}: no stock yet. Add stock to sell it.` : `${product.name} is out of stock.`;
  if (left <= 0) return `All ${qtyLabel(product.stockQty, product.unit)} of ${product.name} are in the cart.`;
  return `Only ${qtyLabel(left, product.unit)} of ${product.name} left.`;
}

/** A catalog line's price for this customer: wholesale when they buy at trade prices and one is set. */
export function priceFor(item, level = 'retail') {
  if (item.priceEdited || !item.product) return item.pricePaise;
  if (item.byKg) return item.product.kgPricePaise ?? item.pricePaise;
  const pack = findPack(item.product, item.packName);
  const retail = pack ? pack.pricePaise : item.product.pricePaise;
  const trade = pack ? pack.wholesalePricePaise : item.product.wholesalePricePaise;
  return level === 'wholesale' && trade != null ? trade : retail;
}

// ---------- medicines ----------

export const isExpiredIso = (iso, now = Date.now()) => !!iso && new Date(iso).getTime() < now;

/** Good batches first by nearest expiry, then expired: the order the server sells in. */
export function sellOrder(batches) {
  const t = (b) => (b.expiry ? new Date(b.expiry).getTime() : Number.MAX_SAFE_INTEGER);
  return [...(batches ?? [])].filter((b) => b.qty > 0).sort((a, b) => Number(isExpiredIso(a.expiry)) - Number(isExpiredIso(b.expiry)) || t(a) - t(b));
}

const shortExpiry = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCFullYear()).slice(2)}`;
};

export const lineBatchText = (batches) => (batches ?? []).map((b) => `Batch ${b.batchNo}${b.expiry ? ` · Exp ${shortExpiry(b.expiry)}` : ''}`).join(', ');

// ---------- what each kind of shop calls things ----------

// The app's own list (words, units, pack sizes, field names for each kind of shop).
export { shopProfile, unitChoices, cap } from './shopKind.js';

// ---------- the cart ----------

/** A dish with a price for one piece and a price for 1 kg. */
/** Menu sections in the order the shop dragged them into; ones it never placed keep their order, after the rest. */
export function orderSections(names, saved = []) {
  const at = (n) => (saved.includes(n) ? saved.indexOf(n) : saved.length);
  return [...names].sort((a, b) => at(a) - at(b));
}
export const soldBothWays = (p) => p.unit === 'pcs' && isService(p) && p.kgPricePaise != null;

const itemKey = (barcode, packName) => (packName ? `${barcode}#${packName}` : barcode);
let quickSeq = 0;

function readSaved(key) {
  if (!key) return [];
  try {
    const list = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * The cart being sold, with the app's stock rules: never more than is in stock (services aside),
 * packs take their size from the same stock, the newest line on top.
 */
export function useCart(storageKey = null) {
  // With a storageKey the cart survives a trip to another page (adding an unknown barcode as a
  // product) for this browser tab only.
  const [items, setItems] = useState(() => readSaved(storageKey));
  const live = useRef(items);
  const commit = useCallback((next) => {
    live.current = next;
    setItems(next);
    if (storageKey) {
      try {
        if (next.length) sessionStorage.setItem(storageKey, JSON.stringify(next));
        else sessionStorage.removeItem(storageKey);
      } catch { /* private mode or full: the cart just isn't kept */ }
    }
  }, [storageKey]);

  const inCart = useCallback((productId, exceptKey) => {
    if (!productId) return 0;
    return roundQty(live.current.filter((l) => l.productId === productId && l.key !== exceptKey).reduce((s, l) => s + l.qty * (findPack(l.product, l.packName)?.size ?? 1), 0));
  }, []);

  const stockLeft = useCallback((product) => (isService(product) ? Infinity : roundQty(product.stockQty - inCart(product.id))), [inCart]);

  /** Adds the product (or one of its packs). Returns the new qty, or 0 when there isn't enough stock. */
  /** byKg: sell by weight a dish that also has a price for one piece; it gets its own line. */
  const addProduct = useCallback((product, packName = null, qtyIn, byKg = false) => {
    const pack = findPack(product, packName);
    const key = byKg ? `${product.barcode}~kg` : itemKey(product.barcode, pack?.name);
    const prev = live.current;
    const idx = prev.findIndex((p) => p.key === key);
    const left = stockLeft(product);
    const size = pack?.size ?? 1;
    let add = qtyIn ?? 1;
    if (add * size > left + 1e-9) {
      const loose = !pack && product.unit !== 'pcs';
      if (loose && left > 0) add = roundQty(left);
      else return 0;
    }
    const price = pack ? pack.pricePaise : byKg ? product.kgPricePaise : product.pricePaise;
    if (idx >= 0) {
      const line = prev[idx];
      const next = { ...line, product, qty: roundQty(line.qty + add), ...(line.priceEdited ? {} : { pricePaise: price }) };
      commit([next, ...prev.filter((_, i) => i !== idx)]);
      return next.qty;
    }
    commit([{ key, barcode: product.barcode, name: product.name, pricePaise: price, productId: product.id, product, packName: pack?.name, unit: pack ? 'pcs' : byKg ? 'kg' : product.unit, ...(byKg ? { byKg } : {}), qty: add }, ...prev]);
    return add;
  }, [commit, stockLeft]);

  const addQuick = useCallback((name, pricePaise, qty, unit = 'pcs') => {
    quickSeq += 1;
    commit([{ key: `quick:${Date.now()}:${quickSeq}`, barcode: '', name, pricePaise, unit, qty: roundQty(qty) }, ...live.current]);
  }, [commit]);

  /** Returns the quantity kept: less than asked when stock is too low; 0 removes the line. */
  const setQty = useCallback((key, qty) => {
    const prev = live.current;
    const item = prev.find((p) => p.key === key);
    if (!item) return 0;
    const min = item.unit === 'pcs' ? 1 : 0.001;
    if (!(qty >= min)) {
      commit(prev.filter((p) => p.key !== key));
      return 0;
    }
    let next = item.unit === 'pcs' ? Math.round(qty) : roundQty(qty);
    if (item.product && !isService(item.product)) {
      const size = findPack(item.product, item.packName)?.size ?? 1;
      const free = (item.product.stockQty - inCart(item.productId, key)) / size;
      const max = item.unit === 'pcs' ? Math.floor(free + 1e-9) : roundQty(free);
      if (next > max) next = Math.max(max, Math.min(item.qty, next));
    }
    commit(prev.map((p) => (p.key === key ? { ...p, qty: next } : p)));
    return next;
  }, [commit, inCart]);

  /** Sell this line loose or as another pack (merges into a line that's already there). False when stock is too low. */
  const setPack = useCallback((key, packName) => {
    const prev = live.current;
    const item = prev.find((p) => p.key === key);
    if (!item?.product) return false;
    const pack = findPack(item.product, packName);
    const nextKey = itemKey(item.barcode, pack?.name);
    if (nextKey === key) return true;
    const unit = pack ? 'pcs' : item.product.unit;
    const qty = unit === 'pcs' ? Math.max(1, Math.round(item.qty)) : item.qty;
    const other = prev.find((p) => p.key === nextKey);
    if (!isService(item.product)) {
      const rest = inCart(item.productId, key) - (other ? other.qty * (findPack(item.product, other.packName)?.size ?? 1) : 0);
      const need = ((other?.qty ?? 0) + qty) * (pack?.size ?? 1);
      if (rest + need > item.product.stockQty + 1e-9) return false;
    }
    const moved = { ...item, key: nextKey, packName: pack?.name, unit, qty: other ? roundQty(other.qty + qty) : qty, pricePaise: pack ? pack.pricePaise : item.product.pricePaise, priceEdited: false };
    commit(prev.filter((p) => p.key !== nextKey).map((p) => (p.key === key ? moved : p)));
    return true;
  }, [commit, inCart]);

  const setPrice = useCallback((key, pricePaise) => commit(live.current.map((p) => (p.key === key ? { ...p, pricePaise, priceEdited: true } : p))), [commit]);
  const remove = useCallback((key) => commit(live.current.filter((p) => p.key !== key)), [commit]);
  const clear = useCallback(() => commit([]), [commit]);
  /** After a bill: newer stock counts on the lines still in a cart (none, normally). */
  const refresh = useCallback((products) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    commit(live.current.map((l) => (l.productId && byId.has(l.productId) ? { ...l, product: byId.get(l.productId) } : l)));
  }, [commit]);

  return useMemo(() => ({ items, addProduct, addQuick, setQty, setPack, setPrice, remove, clear, refresh, stockLeft }), [items, addProduct, addQuick, setQty, setPack, setPrice, remove, clear, refresh, stockLeft]);
}

// ---------- printing ----------

/** The bill as an invoice: pdf (colour, A4) or print (black and white for the shop's paper). */
export function receiptHtml(bill, settings, mode = 'print') {
  const paper = mode === 'pdf' ? 'a4' : (settings.paper ?? '80');
  const shop = { kind: settings.shopKind, name: settings.shopName, address: settings.address, phone: settings.phone, gstin: settings.gstin, licenceNo: settings.licenceNo, footer: settings.billFooter };
  const iBill = {
    billNo: bill.billNo,
    soldAt: bill.soldAt,
    timeZone: settings.timezone,
    byName: bill.cashierName ?? null,
    orderType: bill.orderType ?? null,
    tableNo: bill.tableNo ?? null,
    customerName: bill.customerName,
    customerPhone: bill.customerPhone ? prettyPhone(bill.customerPhone) : null,
    items: bill.items.map((l) => ({
      name: l.name,
      detail: l.detail,
      extra: l.batches?.length ? lineBatchText(l.batches) : null,
      qty: l.qty,
      qtyLabel: l.packName ? `${l.qty} ${l.packName}` : l.unit && l.unit !== 'pcs' ? `${l.qty} ${l.unit}` : String(l.qty),
      unitLabel: l.unit && l.unit !== 'pcs' && !l.packName ? String(l.unit) : null,
      pricePaise: l.pricePaise,
      totalPaise: l.totalPaise,
      returnedQty: l.returnedQty ?? 0,
      returnedLabel: l.returnedQty ? lineQtyLabel(l, l.returnedQty) : null,
      gstRate: l.gstRate ?? null,
      hsn: l.hsn ?? null,
      mrpPaise: l.mrpPaise ?? null,
    })),
    subtotalPaise: bill.subtotalPaise,
    discountPaise: bill.discountPaise,
    totalPaise: bill.totalPaise,
    returnedPaise: bill.returnedPaise,
    paidPaise: bill.paidPaise + (bill.paidLaterPaise ?? 0),
    duePaise: bill.duePaise,
    paymentMode: bill.paymentMode,
    paymentLabel: paymentLabel(bill.paymentMode),
    cancelled: !!bill.cancelledAt,
  };
  const due = bill.duePaise;
  const html = invoiceHtml(shop, iBill, {
    paper: mode === 'screen' ? 'screen' : paper,
    payUrl: mode === 'pdf' && due > 0 && settings.upiId ? upiLink({ upiId: settings.upiId, payee: settings.shopName, amountPaise: due, note: `Bill ${bill.billNo}` }) : null,
    payLabel: `Pay ${formatRupees(due)} by UPI`,
  });
  // Restaurants print two slips: the customer's bill, then the order slip the waiter takes.
  return mode === 'print' && settings.shopKind === 'restaurant' ? html.replace('</body>', `${orderSlipBlock(shop, iBill, { paper })}</body>`) : html;
}

/**
 * Receipts ([data-roll], 58 or 80 mm) ask the print window for roll-size paper, as long as the longest
 * slip; without this the browser lays them out on A4. Never wider than long: browsers turn that sideways.
 * No page margin (the slips carry their own space): browsers print the date and web address in it.
 */
function setRollPage(doc, frame) {
  const slips = [...doc.querySelectorAll('[data-roll]')];
  if (!slips.length) return;
  const width = Number(slips[0].dataset.roll);
  frame.style.width = `${width}mm`;
  const style = doc.createElement('style');
  style.textContent = '[data-roll]{padding:3mm 0!important}';
  doc.head.appendChild(style);
  const longest = Math.max(...slips.map((el) => el.getBoundingClientRect().height)) * (25.4 / 96);
  style.textContent += `@page{size:${width}mm ${Math.max(width + 1, Math.ceil(longest) + 3)}mm;margin:0}`;
}

/** Prints a whole HTML page through a hidden frame (the browser's print window opens). */
export function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();
  const go = () => {
    setRollPage(doc, frame);
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  // Give the page a moment to lay out (fonts, the barcode SVG) before the print window opens.
  setTimeout(go, 250);
}

/** Opens a link in a new tab. Call open() inside the click, then go(url) after any await (popup blockers). */
export function laterTab() {
  const w = window.open('', '_blank');
  return {
    go(url) {
      if (w && !w.closed) w.location.href = url;
      else window.open(url, '_blank', 'noopener');
    },
    close() { if (w && !w.closed) w.close(); },
  };
}

/** Puts a customer's number on a bill, then opens WhatsApp with it. onBill gets the bill after each step. */
export async function addNumberAndSend(bizId, billId, { phone, name, promoOptIn }, onBill) {
  const tab = laterTab();
  try {
    const { bill } = await shopApi(bizId, `/bills/${billId}/customer`, { method: 'POST', body: { phone, name: name || undefined, promoOptIn } });
    onBill(bill);
    if (!bill.whatsappUrl) { tab.close(); return; }
    tab.go(bill.whatsappUrl);
    const sent = await shopApi(bizId, `/bills/${billId}/sent`, { method: 'POST' }).catch(() => null);
    if (sent?.bill) onBill(sent.bill);
  } catch (e) {
    tab.close();
    throw e;
  }
}

/** What the shop knows about a saved customer, in plain words: "Bought 3 times before · last on 20 Dec". */
export function visitText(c, now = new Date()) {
  if (!(c.billCount > 0)) return 'Saved customer · no bills yet';
  const times = c.billCount === 1 ? 'Bought once before' : `Bought ${c.billCount} times before`;
  if (!c.lastBillAt) return times;
  const at = new Date(c.lastBillAt);
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(at)) / 86400000);
  if (days <= 0) return `${times} · last today`;
  if (days === 1) return `${times} · last yesterday`;
  const date = at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(at.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `${times} · last on ${date}`;
}

export const formatWhen = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** A random id for one save (the server ignores the same one sent twice). */
export const newClientId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, '').slice(0, 40);

export const UNIT_NAME = { pcs: 'Pieces', kg: 'Kilogram (kg)', g: 'Gram (g)', l: 'Litre (L)', ml: 'Millilitre (ml)', m: 'Metre (m)' };

/** "Dec 2026" for a batch expiry. */
export const expiryLabel = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'No expiry');

/** yyyy-mm for <input type="month"> from an ISO date. */
export const monthValue = (iso) => (iso ? new Date(iso).toISOString().slice(0, 7) : '');

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Barcode stickers, same layout as the app (QEVION/lib/receipt.ts labelsHtml). */
export function labelsHtml(labels, layout) {
  const cells = [];
  for (const l of labels) {
    const enc = encodeBarcode(l.barcode);
    let svg = '';
    if (enc) {
      const w = enc.modules.length;
      const rects = [];
      let i = 0;
      while (i < w) {
        if (enc.modules[i] !== '1') { i += 1; continue; }
        let run = 1;
        while (enc.modules[i + run] === '1') run += 1;
        rects.push(`<rect x="${i}" y="0" width="${run}" height="40"/>`);
        i += run;
      }
      svg = `<svg viewBox="-6 0 ${w + 12} 40" preserveAspectRatio="none" width="100%" height="${layout === 'a4' ? 34 : 30}">${rects.join('')}</svg>`;
    }
    for (let c = 0; c < l.copies; c += 1) {
      cells.push(`<div class="l"><div class="n">${esc(l.name)}</div>${svg}<div class="b">${esc(l.barcode)}</div><div class="p">${formatRupees(l.pricePaise)}</div></div>`);
    }
  }
  const roll = layout !== 'a4';
  const w = layout === '38x25' ? 38 : 50;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Barcode labels</title><style>
  @page{size:${roll ? `${w}mm 25mm` : 'A4'};margin:${roll ? '0' : '8mm 6mm'}}
  body{margin:0;font-family:-apple-system,Roboto,Segoe UI,sans-serif}
  .g{display:${roll ? 'block' : 'grid'};grid-template-columns:repeat(5,1fr);gap:0}
  .l{box-sizing:border-box;${roll ? `width:${w}mm;height:25mm;page-break-after:always;` : 'height:21.2mm;border:0.2mm dashed #ccc;'}padding:1mm 1.5mm;text-align:center;overflow:hidden}
  .n{font-size:7pt;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .b{font-family:monospace;font-size:6.5pt;letter-spacing:.5px}
  .p{font-size:8pt;font-weight:700}
  svg{display:block;fill:#000}
  </style></head><body><div class="g">${cells.join('')}</div></body></html>`;
}

/** The bars of a barcode as an inline SVG string, or '' when it can't be drawn. */
export function barcodeSvg(code, height = 48) {
  const enc = encodeBarcode(code);
  if (!enc) return '';
  const w = enc.modules.length;
  let out = '';
  let i = 0;
  while (i < w) {
    if (enc.modules[i] !== '1') { i += 1; continue; }
    let run = 1;
    while (enc.modules[i + run] === '1') run += 1;
    out += `<rect x="${i}" y="0" width="${run}" height="${height}"/>`;
    i += run;
  }
  return `<svg viewBox="-6 0 ${w + 12} ${height}" preserveAspectRatio="none" width="100%" height="${height}" fill="currentColor">${out}</svg>`;
}

/* ---------- product photos and barcode lookup ---------- */

/** Shrinks a picked photo (File or Blob) to at most `max` px wide as a JPEG data URL, like the app does. */
export async function shrinkPhoto(blob, max = 1200, quality = 0.82) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That file is not a photo we can read. Pick a JPG, PNG or WebP.'));
      el.src = url;
    });
    const scale = Math.min(1, max / img.naturalWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent PNGs get a white background, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Uploads a photo for this shop through the server. Returns the photo's public URL. */
export async function uploadShopPhoto(bizId, blob) {
  const data = await shrinkPhoto(blob);
  const res = await shopApi(bizId, '/uploads', { method: 'POST', body: { contentType: 'image/jpeg', data } });
  return res.publicUrl;
}

/** Copies a photo found online (barcode lookup) into the shop's storage. Null when the site won't let the browser read it. */
export async function copyPhotoFromWeb(bizId, url) {
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await uploadShopPhoto(bizId, blob);
  } catch {
    return null;
  }
}

/** Scan result: this shop's product ({match:'catalog', product}), a public suggestion ({match:'public', suggestion}) or {match:'none'}. */
export const lookupBarcode = (bizId, code) => shopApi(bizId, `/lookup/barcode/${encodeURIComponent(code)}`);
