// QEVION supplier dues: who the shop buys from, what each bill came to, what was paid and what
// is still owed. Mounted inside inventoryRoutes, so staff access levels and pause apply.
// Stock in can record the supplier's bill at the same time (see recordSupplierBill).
import { Router } from 'express';
import mongoose from 'mongoose';
import { InventorySupplier, InventorySupplierEntry, PAID_MODES } from './models.js';
import { normalizeWhatsApp, prettyPhone, rupees, waLink } from './billing.js';
import { bad, wrap } from './common.js';
import { escapeRegex } from './stock.js';

export const supplierRoutes = Router({ mergeParams: true });

const MAX_PAISE = 1_000_000_000; // ₹1 crore
const DAY = 24 * 60 * 60 * 1000;
const bizId = (req) => req.business._id;
const validId = (id) => mongoose.isValidObjectId(id);

export function supplierName(value, { optional = false } = {}) {
  if (value == null || value === '') {
    if (optional) return undefined;
    throw bad(400, 'Enter the supplier name');
  }
  if (typeof value !== 'string') throw bad(400, 'Supplier name must be text');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name && !optional) throw bad(400, 'Enter the supplier name');
  if (name.length > 80) throw bad(400, 'Supplier name is too long (max 80 characters)');
  return name || undefined;
}

export function rupeesToPaise(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw bad(400, `Enter a valid ${field} in ₹`);
  const p = Math.round(value * 100);
  if (p > MAX_PAISE) throw bad(400, `${field} must be ₹1 crore or less`);
  return p;
}

function cleanPhone(value) {
  if (value == null || value === '') return null;
  const phone = normalizeWhatsApp(value);
  if (!phone) throw bad(400, 'Enter a valid WhatsApp number for the supplier, or leave it empty');
  return phone;
}

function cleanNote(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw bad(400, 'Note must be text');
  return value.trim().slice(0, 200) || undefined;
}

export function cleanMode(value) {
  const mode = value ?? 'cash';
  if (!PAID_MODES.includes(mode)) throw bad(400, `mode must be one of ${PAID_MODES.join(', ')}`);
  return mode;
}

const cleanClientId = (v) => (typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : undefined);

// When it happened: the phone may send it later. Up to 90 days back (an old supplier bill).
function pastTime(value) {
  if (value == null) return new Date();
  const t = new Date(value);
  const now = Date.now();
  if (Number.isNaN(t.getTime()) || t.getTime() > now + 5 * 60 * 1000 || t.getTime() < now - 90 * DAY) return new Date();
  return t;
}

export function serializeSupplier(s) {
  return {
    id: String(s._id),
    name: s.name,
    phone: s.phone ?? null,
    phoneDisplay: s.phone ? prettyPhone(s.phone) : null,
    note: s.note ?? null,
    balancePaise: s.balancePaise ?? 0,
    totalPurchasedPaise: s.totalPurchasedPaise ?? 0,
    lastPurchaseAt: s.lastPurchaseAt ?? null,
    lastPaidAt: s.lastPaidAt ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

const serializeEntry = (x) => ({
  id: String(x._id),
  kind: x.kind,
  amountPaise: x.amountPaise,
  mode: x.mode ?? null,
  billNo: x.billNo ?? null,
  units: x.units ?? null,
  note: x.note ?? null,
  at: x.at,
});

/** The supplier with this name (any case), made if new. */
export async function findOrCreateSupplier(req, name) {
  const clean = supplierName(name);
  return InventorySupplier.findOneAndUpdate(
    { businessId: bizId(req), nameKey: clean.toLowerCase() },
    { $setOnInsert: { businessId: bizId(req), name: clean, nameKey: clean.toLowerCase() } },
    { new: true, upsert: true },
  );
}

/**
 * A supplier's bill (we owe them amountPaise), and what was paid on it now.
 * Returns the updated supplier.
 */
export async function recordSupplierBill(req, supplier, { amountPaise, paidPaise = 0, mode = 'cash', billNo, units, note, at = new Date() }) {
  const entries = [];
  if (amountPaise > 0) {
    entries.push({ businessId: bizId(req), supplierId: supplier._id, kind: 'purchase', amountPaise, billNo, units, note, at, by: req.userId });
  }
  if (paidPaise > 0) {
    entries.push({
      businessId: bizId(req), supplierId: supplier._id, kind: 'payment', amountPaise: paidPaise, mode, at: new Date(at.getTime() + 1),
      note: billNo ? `Paid on bill ${billNo}` : 'Paid on delivery', by: req.userId,
    });
  }
  if (!entries.length) return supplier;
  await InventorySupplierEntry.insertMany(entries);
  return InventorySupplier.findByIdAndUpdate(
    supplier._id,
    {
      $inc: { balancePaise: amountPaise - paidPaise, totalPurchasedPaise: amountPaise },
      $set: { ...(amountPaise > 0 ? { lastPurchaseAt: at } : {}), ...(paidPaise > 0 ? { lastPaidAt: at } : {}) },
    },
    { new: true },
  );
}

/** Goods sent back to a supplier (expired or damaged strips): the shop owes them less. */
export async function recordSupplierReturn(req, supplier, { amountPaise, units, note }) {
  if (!(amountPaise > 0)) return supplier;
  await InventorySupplierEntry.create({ businessId: bizId(req), supplierId: supplier._id, kind: 'return', amountPaise, units, note, at: new Date(), by: req.userId });
  return InventorySupplier.findByIdAndUpdate(supplier._id, { $inc: { balancePaise: -amountPaise } }, { new: true });
}

const findSupplier = (req) => (validId(req.params.id) ? InventorySupplier.findOne({ _id: req.params.id, businessId: bizId(req) }) : null);

// Everyone the shop buys from. filter=owe: only those still owed money. Biggest dues first.
supplierRoutes.get('/suppliers', wrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const find = { businessId: bizId(req) };
  if (q) find.name = { $regex: escapeRegex(q), $options: 'i' };
  if (req.query.filter === 'owe') find.balancePaise = { $gt: 0 };
  const [items, owed] = await Promise.all([
    InventorySupplier.find(find).sort({ balancePaise: -1, lastPurchaseAt: -1, name: 1 }).limit(500),
    InventorySupplier.aggregate([
      { $match: { businessId: bizId(req), balancePaise: { $gt: 0 } } },
      { $group: { _id: null, paise: { $sum: '$balancePaise' }, count: { $sum: 1 } } },
    ]),
  ]);
  res.json({ items: items.map(serializeSupplier), toPay: { paise: owed[0]?.paise ?? 0, count: owed[0]?.count ?? 0 } });
}));

// { name, phone?, note?, openingDueRupees? } — an opening due is what was owed before the app.
supplierRoutes.post('/suppliers', wrap(async (req, res) => {
  const b = req.body ?? {};
  const name = supplierName(b.name);
  if (await InventorySupplier.exists({ businessId: bizId(req), nameKey: name.toLowerCase() })) throw bad(409, `${name} is already in your suppliers`);
  const opening = b.openingDueRupees != null && b.openingDueRupees !== '' ? rupeesToPaise(b.openingDueRupees, 'opening due') : 0;
  let supplier = await InventorySupplier.create({
    businessId: bizId(req), name, nameKey: name.toLowerCase(), phone: cleanPhone(b.phone) ?? undefined, note: cleanNote(b.note),
  });
  if (opening > 0) supplier = await recordSupplierBill(req, supplier, { amountPaise: opening, note: 'Due before using the app' });
  res.status(201).json({ supplier: serializeSupplier(supplier) });
}));

// The supplier with their account (bills and payments), newest first.
supplierRoutes.get('/suppliers/:id', wrap(async (req, res) => {
  const supplier = await findSupplier(req);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
  const entries = await InventorySupplierEntry.find({ businessId: bizId(req), supplierId: supplier._id }).sort({ at: -1, _id: -1 }).limit(200);
  const due = supplier.balancePaise ?? 0;
  res.json({
    supplier: serializeSupplier(supplier),
    ledger: entries.map(serializeEntry),
    // A WhatsApp chat with the supplier, saying what the shop has on its books.
    chatUrl: supplier.phone
      ? waLink(supplier.phone, due > 0 ? `Hello ${supplier.name}, as per our account we owe you ${rupees(due)}. Please confirm.` : `Hello ${supplier.name},`)
      : null,
  });
}));

supplierRoutes.patch('/suppliers/:id', wrap(async (req, res) => {
  const supplier = await findSupplier(req);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
  const b = req.body ?? {};
  if (b.name !== undefined) {
    const name = supplierName(b.name);
    if (name.toLowerCase() !== supplier.nameKey && await InventorySupplier.exists({ businessId: bizId(req), nameKey: name.toLowerCase() })) {
      throw bad(409, `${name} is already in your suppliers`);
    }
    supplier.name = name;
    supplier.nameKey = name.toLowerCase();
  }
  if (b.phone !== undefined) supplier.phone = cleanPhone(b.phone) ?? undefined;
  if (b.note !== undefined) supplier.note = cleanNote(b.note);
  await supplier.save();
  res.json({ supplier: serializeSupplier(supplier) });
}));

// Only when nothing is owed either way, so no due is lost.
supplierRoutes.delete('/suppliers/:id', wrap(async (req, res) => {
  const supplier = await findSupplier(req);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
  if ((supplier.balancePaise ?? 0) !== 0) {
    throw bad(400, supplier.balancePaise > 0
      ? `You still owe ${supplier.name} ${rupees(supplier.balancePaise)}. Record the payment first.`
      : `${supplier.name} has ${rupees(-supplier.balancePaise)} of your advance. Settle it first.`);
  }
  await InventorySupplierEntry.deleteMany({ businessId: bizId(req), supplierId: supplier._id });
  await supplier.deleteOne();
  res.json({ ok: true });
}));

// Money paid to the supplier: { amountRupees, mode?, note?, clientId?, paidAt? }.
supplierRoutes.post('/suppliers/:id/payments', wrap(async (req, res) => {
  const supplier = await findSupplier(req);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
  const b = req.body ?? {};
  const amountPaise = rupeesToPaise(b.amountRupees, 'amount');
  if (amountPaise < 1) throw bad(400, 'Enter the amount paid');
  const clientId = cleanClientId(b.clientId);
  if (clientId && await InventorySupplierEntry.exists({ businessId: bizId(req), clientId })) {
    return res.json({ supplier: serializeSupplier(supplier), duplicate: true });
  }
  const at = pastTime(b.paidAt);
  try {
    await InventorySupplierEntry.create({
      businessId: bizId(req), supplierId: supplier._id, kind: 'payment', amountPaise, mode: cleanMode(b.mode), note: cleanNote(b.note), clientId, at, by: req.userId,
    });
  } catch (err) {
    if (err?.code === 11000) return res.json({ supplier: serializeSupplier(supplier), duplicate: true });
    throw err;
  }
  const updated = await InventorySupplier.findByIdAndUpdate(supplier._id, { $inc: { balancePaise: -amountPaise }, $set: { lastPaidAt: at } }, { new: true });
  res.status(201).json({ supplier: serializeSupplier(updated) });
}));

// A supplier bill without stock coming in through the app (transport, an old bill):
// { amountRupees, billNo?, note?, paidRupees?, mode?, billDate? }.
supplierRoutes.post('/suppliers/:id/bills', wrap(async (req, res) => {
  const supplier = await findSupplier(req);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
  const b = req.body ?? {};
  const amountPaise = rupeesToPaise(b.amountRupees, 'bill amount');
  if (amountPaise < 1) throw bad(400, 'Enter the bill amount');
  const paidPaise = b.paidRupees != null && b.paidRupees !== '' ? rupeesToPaise(b.paidRupees, 'amount paid') : 0;
  if (paidPaise > amountPaise) throw bad(400, 'Paid now is more than the bill');
  const billNo = typeof b.billNo === 'string' ? b.billNo.trim().slice(0, 40) || undefined : undefined;
  const updated = await recordSupplierBill(req, supplier, {
    amountPaise, paidPaise, mode: cleanMode(b.mode), billNo, note: cleanNote(b.note), at: pastTime(b.billDate),
  });
  res.status(201).json({ supplier: serializeSupplier(updated) });
}));

// Undo a wrong entry: the due goes back to what it was before it.
supplierRoutes.delete('/suppliers/:id/entries/:entryId', wrap(async (req, res) => {
  if (!validId(req.params.entryId) || !validId(req.params.id)) return res.status(404).json({ error: 'Entry not found' });
  const entry = await InventorySupplierEntry.findOneAndDelete({ _id: req.params.entryId, businessId: bizId(req), supplierId: req.params.id });
  if (!entry) return res.status(404).json({ error: 'Entry not found' });
  // payment and return both lowered what was owed: undoing them raises it again.
  const inc = entry.kind === 'purchase'
    ? { balancePaise: -entry.amountPaise, totalPurchasedPaise: -entry.amountPaise }
    : { balancePaise: entry.amountPaise };
  const supplier = await InventorySupplier.findByIdAndUpdate(entry.supplierId, { $inc: inc }, { new: true });
  res.json({ supplier: supplier ? serializeSupplier(supplier) : null });
}));
