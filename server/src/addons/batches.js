// Batches and expiry (medical stores). A product with tracksBatches keeps its stock per batch:
// batch number, expiry, quantity, MRP. Its stockQty is always the sum of its batches.
// Sales take from the batch that expires first (never an expired one while another is left);
// returns and cancelled bills put units back into the batches they came from.
// Every change goes through changeBatches, which saves only if nobody changed the batches
// meanwhile (batchRev), and tries again if they did.
import { InventoryProduct, MAX_BATCHES } from './models.js';
import { bad } from './common.js';

const roundQty = (q) => Math.round(q * 1000) / 1000;

/** The last moment of a month: medicines are good until the end of the month printed on them. */
const endOfMonth = (year, month) => new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

/**
 * Expiry from the phone: "2027-03", "03/27", "03/2027" or a full date. Returns a Date, or
 * null when empty and not required.
 */
export function parseExpiry(value, { required = false, label = 'Expiry' } = {}) {
  if (value == null || value === '') {
    if (required) throw bad(400, `${label}: enter the expiry (month and year)`);
    return null;
  }
  const v = String(value).trim();
  let year;
  let month;
  let m = v.match(/^(\d{4})-(\d{1,2})$/);
  if (m) [year, month] = [Number(m[1]), Number(m[2])];
  else if ((m = v.match(/^(\d{1,2})[/.-](\d{2}|\d{4})$/))) [month, year] = [Number(m[1]), Number(m[2].length === 2 ? `20${m[2]}` : m[2])];
  else {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw bad(400, `${label}: use month and year, like 03/27`);
    [year, month] = [d.getUTCFullYear(), d.getUTCMonth() + 1];
  }
  if (!(month >= 1 && month <= 12) || !(year >= 2000 && year <= 2100)) throw bad(400, `${label}: use month and year, like 03/27`);
  return endOfMonth(year, month);
}

export function cleanBatchNo(value, label = 'Batch') {
  if (typeof value !== 'string' || !value.trim()) throw bad(400, `${label}: enter the batch number`);
  const v = value.trim().toUpperCase().replace(/\s+/g, ' ');
  if (v.length > 40) throw bad(400, `${label}: batch number is too long`);
  return v;
}

export const isExpired = (b, now = Date.now()) => !!b.expiry && new Date(b.expiry).getTime() < now;

/** Which batch sells first: good ones by nearest expiry (no expiry last), then expired ones. */
export function sellOrder(batches, now = Date.now()) {
  const t = (b) => (b.expiry ? new Date(b.expiry).getTime() : Number.MAX_SAFE_INTEGER);
  return [...batches].sort((a, b) => Number(isExpired(a, now)) - Number(isExpired(b, now)) || t(a) - t(b));
}

/** For the phone and lists: batches with stock, first to sell first. */
export function serializeBatches(p) {
  if (!p.tracksBatches) return [];
  return sellOrder((p.batches || []).filter((b) => b.qty > 0)).map((b) => ({
    batchNo: b.batchNo,
    expiry: b.expiry ?? null,
    qty: b.qty,
    mrpPaise: b.mrpPaise ?? null,
    costPaise: b.costPaise ?? null,
  }));
}

const plain = (b) => ({ batchNo: b.batchNo, expiry: b.expiry ?? null, qty: b.qty, mrpPaise: b.mrpPaise, costPaise: b.costPaise, receivedAt: b.receivedAt });
const same = (a, b) => a.batchNo.toUpperCase() === String(b).toUpperCase();

/**
 * Changes a product's batches: fn(batches, product) edits the plain list in place and returns
 * anything. Empty batches are dropped and stockQty set to the total. Returns { product, result }
 * or null when the product isn't there.
 */
export async function changeBatches(filter, fn) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const product = await InventoryProduct.findOne(filter);
    if (!product) return null;
    const batches = (product.batches || []).map(plain);
    const result = fn(batches, product);
    const kept = batches.filter((b) => b.qty > 0);
    if (kept.length > MAX_BATCHES) throw bad(400, `${product.name} has too many batches. Remove finished or expired ones first.`);
    const rev = product.batchRev ?? 0;
    const after = await InventoryProduct.findOneAndUpdate(
      { _id: product._id, batchRev: rev === 0 ? { $in: [0, null] } : rev },
      { $set: { batches: kept, stockQty: roundQty(kept.reduce((s, b) => s + b.qty, 0)) }, $inc: { batchRev: 1 }, ...(kept.some((b) => b.qty > 0) ? { $unset: { neverStocked: 1 } } : {}) },
      { new: true },
    );
    if (after) return { product: after, result };
  }
  throw bad(409, 'The stock changed at the same moment. Try again.');
}

/**
 * Takes units out, first to expire first (a named batch first, when the counter picked a strip).
 * Returns what came from where; `short` is what wasn't there.
 */
export function takeUnits(batches, units, preferBatch) {
  const order = sellOrder(batches);
  if (preferBatch) {
    const i = order.findIndex((b) => same(b, preferBatch));
    if (i > 0) order.unshift(...order.splice(i, 1));
  }
  const taken = [];
  let left = units;
  for (const b of order) {
    if (left <= 0) break;
    const n = roundQty(Math.min(b.qty, left));
    if (n <= 0) continue;
    b.qty = roundQty(b.qty - n);
    left = roundQty(left - n);
    taken.push({ batchNo: b.batchNo, expiry: b.expiry ?? null, units: n });
  }
  return { taken, short: left };
}

/** Puts units back into the batches they came from, making a batch again if it was used up. */
export function putBack(batches, parts) {
  for (const p of parts) {
    if (!(p.units > 0)) continue;
    const b = batches.find((x) => same(x, p.batchNo));
    if (b) b.qty = roundQty(b.qty + p.units);
    else batches.push({ batchNo: p.batchNo, expiry: p.expiry ?? null, qty: p.units, receivedAt: new Date() });
  }
}

/** Adds a delivery: into the batch with the same number, or a new one. */
export function addBatch(batches, { batchNo, expiry, qty, mrpPaise, costPaise }) {
  const b = batches.find((x) => same(x, batchNo));
  if (b) {
    b.qty = roundQty(b.qty + qty);
    if (expiry) b.expiry = expiry;
    if (mrpPaise != null) b.mrpPaise = mrpPaise;
    if (costPaise != null) b.costPaise = costPaise;
    return;
  }
  batches.push({ batchNo, expiry, qty, mrpPaise: mrpPaise ?? undefined, costPaise: costPaise ?? undefined, receivedAt: new Date() });
}

/**
 * Which of a sold line's units go back for a return of `units`: from the batches it was sold
 * from, last-taken first, minus what already came back. Marks them on the line's batches.
 */
export function unitsToReturn(lineBatches, units) {
  const parts = [];
  let left = units;
  for (const b of [...(lineBatches || [])].reverse()) {
    if (left <= 0) break;
    const open = roundQty((b.units || 0) - (b.back || 0));
    const n = roundQty(Math.min(open, left));
    if (n <= 0) continue;
    b.back = roundQty((b.back || 0) + n);
    left = roundQty(left - n);
    parts.push({ batchNo: b.batchNo, expiry: b.expiry, units: n });
  }
  return parts;
}
