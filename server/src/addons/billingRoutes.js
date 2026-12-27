// QEVION billing: bills, customers (saved by WhatsApp number), credit (udhaar), returns,
// WhatsApp offers, the dashboard and profit reports, offline sync and shop settings.
// billingRoutes is mounted inside inventoryRoutes (/api/businesses/:bizId/inventory), so the
// Shop inventory add-on, staff access levels, pause and view-only mode all apply.
// billPages serves the public pages: a customer's bill (/bill/<shareToken>) and the app's
// privacy and account-deletion pages that the Play Store links to.
//
// WhatsApp messages go out from the shop's own phone through wa.me links: the API returns the
// link with the text ready, the app opens it, and the shop presses send. No Business API needed.
import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { Business, User } from '../models/index.js';
import { Expense } from '../models/Expense.js';
import {
  AUDIENCES, InventoryBill, InventoryCounter, InventoryCustomer, InventoryPayment, InventoryProduct, InventoryPromotion,
  InventoryShop, InventoryStockMove, InventorySupplier, InventoryTombstone, ORDER_TYPES, PAID_MODES, PAYMENT_MODES, AccountDeletionRequest,
} from './models.js';
import {
  billDate, billDue, billMessage, billOnAccount, billPaidLater, spreadBalance, billNoFor, billTotals, fyLabel, normalizeWhatsApp, paymentLabel, prettyPhone,
  lineBatchLabel, lineQtyLabel, promoMessage, qtyLabel, reminderMessage, rupees, startOfDay, upiLink, waLink,
} from './billing.js';
import { bad, escapeHtml as e, publicBase, wrap } from './common.js';
import { adPhotos, adText, offerGoneHtml, offerHtml, readAd, serializeAd } from './offers.js';
import { SHOP_KINDS, lineDetail, shopKindOf } from './shopKinds.js';
import { gstBreakup, invoiceHtml, savedPaise } from './invoice.js';
import { billPdf, canMakeBillPdf } from './billPdf.js';
import { LIST_SELECT, MARK_STOCKED, escapeRegex, logStock, roundQty, serializeListItem, stockUnits } from './stock.js';
import { changeBatches, putBack, sellOrder, takeUnits, unitsToReturn } from './batches.js';

const MAX_PAISE = 1_000_000_000; // ₹1 crore
const MAX_LINES = 200;
const DAY = 24 * 60 * 60 * 1000;

export const billingRoutes = Router({ mergeParams: true });

const bizId = (req) => req.business._id;
const tz = (req) => req.business.timezone || 'Asia/Kolkata';
const validId = (id) => mongoose.isValidObjectId(id);
// Under /api so it reaches this server: on quivom.com only /api/* goes to the API, every other path
// is the website (which also forwards old /bill/<token> links here).
const billUrl = (req, bill) => `${publicBase(req)}/api/bill/${bill.shareToken}`;
const offerUrl = (req, promotion) => `${publicBase(req)}/api/offer/${promotion.shareToken}`;
const oid = (id) => new mongoose.Types.ObjectId(String(id));

async function shopSettings(req) {
  if (!req.shopSettings) {
    req.shopSettings = await InventoryShop.findOne({ businessId: bizId(req) }).lean() || {};
  }
  return req.shopSettings;
}

function serializeCustomer(req, c, settings) {
  const balancePaise = c.balancePaise ?? 0;
  const out = {
    id: String(c._id),
    phone: c.phone,
    phoneDisplay: prettyPhone(c.phone),
    name: c.name ?? null,
    promoOptIn: !!c.promoOptIn,
    optInAt: c.optInAt ?? null,
    priceLevel: c.priceLevel === 'wholesale' ? 'wholesale' : 'retail',
    billCount: c.billCount ?? 0,
    totalSpentPaise: c.totalSpentPaise ?? 0,
    balancePaise,
    lastBillAt: c.lastBillAt ?? null,
    lastPromoAt: c.lastPromoAt ?? null,
    lastReminderAt: c.lastReminderAt ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    reminderUrl: null,
  };
  if (balancePaise > 0 && settings) {
    out.reminderUrl = waLink(c.phone, reminderMessage({ shopName: req.business.name, name: c.name, balancePaise, upiId: settings.upiId }));
  }
  return out;
}

// What each customer still owes, bill by bill: Map(bill id -> paise). who: more of a customer filter.
async function openDues(businessId, who = {}) {
  const customers = await InventoryCustomer.find({ businessId, balancePaise: { $gt: 0 }, ...who }).select('balancePaise').lean();
  if (!customers.length) return new Map();
  const bills = await InventoryBill.find({ businessId, customerId: { $in: customers.map((c) => c._id) }, paymentMode: 'credit', cancelledAt: null })
    .select('customerId paymentMode totalPaise paidPaise returns.refundMode returns.refundPaise').sort({ soldAt: -1, _id: -1 }).lean();
  const byCustomer = new Map(customers.map((c) => [String(c._id), []]));
  for (const b of bills) byCustomer.get(String(b.customerId)).push(b);
  return new Map(customers.flatMap((c) => [...spreadBalance(c.balancePaise, byCustomer.get(String(c._id)))]));
}

/** Sets what is owed now on these bills (one or a list), so billDue counts payments taken later. */
async function withDues(bills) {
  const owing = [bills].flat().filter((b) => b.paymentMode === 'credit' && !b.cancelledAt);
  if (!owing.length) return bills;
  const dues = await openDues(owing[0].businessId, { _id: { $in: owing.map((b) => b.customerId).filter(Boolean) } });
  for (const b of owing) b.$locals.duePaise = dues.get(String(b._id)) ?? 0;
  return bills;
}

function serializeBill(req, b) {
  const shareUrl = billUrl(req, b);
  const pdfUrl = canMakeBillPdf({ ...req.shopSettings, name: req.business.name }, b) ? `${shareUrl}.pdf` : null;
  const whatsappText = billMessage({ shopName: req.business.name, bill: b, url: shareUrl, pdfUrl, timeZone: tz(req) });
  return {
    id: String(b._id),
    number: b.number,
    billNo: b.billNo || String(b.number),
    clientId: b.clientId ?? null,
    customerId: b.customerId ? String(b.customerId) : null,
    customerName: b.customerName ?? null,
    customerPhone: b.customerPhone ?? null,
    items: b.items.map((l) => ({
      productId: l.productId ? String(l.productId) : null,
      name: l.name,
      barcode: l.barcode ?? null,
      unit: l.unit || 'pcs',
      qty: l.qty,
      pricePaise: l.pricePaise,
      totalPaise: l.totalPaise,
      returnedQty: l.returnedQty || 0,
      packName: l.packName ?? null,
      detail: l.detail || null,
      gstRate: l.gstRate ?? null,
      hsn: l.hsn ?? null,
      mrpPaise: l.mrpPaise ?? null,
      packSize: l.packSize ?? null,
      baseUnit: l.baseUnit ?? null,
      service: !!l.service,
      batches: (l.batches || []).map((x) => ({ batchNo: x.batchNo, expiry: x.expiry ?? null, units: x.units })),
    })),
    subtotalPaise: b.subtotalPaise,
    discountPaise: b.discountPaise,
    totalPaise: b.totalPaise,
    paymentMode: b.paymentMode,
    paidPaise: b.paidPaise ?? b.totalPaise,
    paidMode: b.paidMode ?? null,
    duePaise: billDue(b),
    paidLaterPaise: billPaidLater(b),
    returnedPaise: b.returnedPaise || 0,
    gst: gstBreakup(b),
    savedPaise: savedPaise(b),
    returns: (b.returns || []).map((r) => ({ refundPaise: r.refundPaise, refundMode: r.refundMode, at: r.at, items: r.items })),
    note: b.note ?? null,
    orderType: b.orderType ?? null,
    tableNo: b.tableNo ?? null,
    cashierName: b.cashierName ?? null,
    shareUrl,
    whatsappText,
    whatsappUrl: b.customerPhone ? waLink(b.customerPhone, whatsappText) : null,
    sentAt: b.sentAt ?? null,
    cancelledAt: b.cancelledAt ?? null,
    soldAt: b.soldAt || b.createdAt,
    createdAt: b.createdAt,
  };
}

const billListItem = (b) => ({
  id: String(b._id),
  number: b.number,
  billNo: b.billNo || String(b.number),
  customerName: b.customerName ?? null,
  customerPhone: b.customerPhone ?? null,
  itemCount: b.items.length,
  itemNames: b.items.slice(0, 3).map((i) => i.name), // "Rasgulla, Lassi +2" in the bill list
  // the website's list shows quantities too: "Butter Naan × 3"
  lines: b.items.slice(0, 4).map((i) => ({ name: i.name, qty: i.qty, unit: i.unit || 'pcs', packName: i.packName ?? null, packSize: i.packSize ?? null, baseUnit: i.baseUnit ?? null })),
  discountPaise: b.discountPaise || 0,
  totalPaise: b.totalPaise,
  paymentMode: b.paymentMode,
  paidPaise: b.paidPaise ?? b.totalPaise, // at the counter
  duePaise: billDue(b),
  returnedPaise: b.returnedPaise || 0,
  orderType: b.orderType ?? null,
  tableNo: b.tableNo ?? null,
  sentAt: b.sentAt ?? null,
  cancelledAt: b.cancelledAt ?? null,
  soldAt: b.soldAt || b.createdAt,
  createdAt: b.createdAt,
});

const paise = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw bad(400, `Enter a valid ${field} in ₹`);
  const p = Math.round(value * 100);
  if (p > MAX_PAISE) throw bad(400, `${field} must be ₹1 crore or less`);
  return p;
};

function cleanName(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw bad(400, 'Name must be text');
  const name = value.trim();
  if (name.length > 100) throw bad(400, 'Name is too long (max 100 characters)');
  return name || undefined;
}

function cleanPhone(value) {
  const phone = normalizeWhatsApp(value);
  if (!phone) throw bad(400, 'Enter a valid WhatsApp number (10-digit mobile, or with country code)');
  return phone;
}

const cleanClientId = (v) => (typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : undefined);

// A time the phone says something happened (offline sales sync later). Up to 30 days back.
function pastTime(value) {
  if (value == null) return new Date();
  const t = new Date(value);
  const now = Date.now();
  if (Number.isNaN(t.getTime()) || t.getTime() > now + 5 * 60 * 1000 || t.getTime() < now - 30 * DAY) return new Date();
  return t;
}

// Find the customer by number, or create them. A name or opt-in given here updates them.
// retail | wholesale: which price their bills use.
function cleanPriceLevel(v) {
  if (v !== 'retail' && v !== 'wholesale') throw bad(400, 'priceLevel must be retail or wholesale');
  return v;
}

async function upsertCustomer(req, { phone, name, promoOptIn, priceLevel }) {
  const set = {};
  if (name) set.name = name;
  if (priceLevel) set.priceLevel = cleanPriceLevel(priceLevel);
  if (typeof promoOptIn === 'boolean') set.promoOptIn = promoOptIn;
  if (promoOptIn === true) set.optInAt = new Date();
  return InventoryCustomer.findOneAndUpdate(
    { businessId: bizId(req), phone },
    { $set: set, $setOnInsert: { businessId: bizId(req), phone } },
    { new: true, upsert: true },
  );
}


// ---------------------------------------------------------------- settings

function serializeSettings(req, s) {
  return {
    shopName: req.business.name,
    // Set by the platform admin: the app's words, fields and screens follow it.
    shopKind: shopKindOf(req.business),
    shopKindLabel: SHOP_KINDS[shopKindOf(req.business)].label,
    address: s.address ?? req.business.storePage?.address ?? null,
    phone: s.phone ?? req.business.storePage?.phone ?? req.business.storePage?.whatsapp ?? null,
    upiId: s.upiId ?? null,
    billFooter: s.billFooter ?? null,
    billNoStyle: s.billNoStyle === 'short' ? 'short' : 'fy',
    // Restaurants are paid on the spot: never credit, whatever was saved before.
    creditEnabled: !!s.creditEnabled && shopKindOf(req.business) !== 'restaurant',
    wholesaleEnabled: !!s.wholesaleEnabled,
    wholesaleLabel: s.wholesaleLabel || 'Wholesale',
    batchesEnabled: !!s.batchesEnabled,
    sectionOrder: s.sectionOrder ?? [],
    licenceNo: s.licenceNo ?? null, // drug licence, printed on bills
    gstin: s.gstin ?? null, // set: bills are tax invoices with a GST breakup
    paper: s.paper || '80',
    timezone: tz(req),
    fy: fyLabel(new Date(), tz(req)),
    access: { owner: !!req.access?.owner, level: req.access?.level ?? 0 },
  };
}

billingRoutes.get('/settings', wrap(async (req, res) => {
  res.json({ settings: serializeSettings(req, await shopSettings(req)) });
}));

billingRoutes.patch('/settings', wrap(async (req, res) => {
  const b = req.body ?? {};
  const set = {};
  const unset = {};
  const text = (field, max) => {
    if (b[field] === undefined) return;
    if (b[field] === null || b[field] === '') { unset[field] = 1; return; }
    if (typeof b[field] !== 'string') throw bad(400, `${field} must be text`);
    const v = b[field].trim();
    if (v.length > max) throw bad(400, `${field} is too long (max ${max} characters)`);
    if (v) set[field] = v; else unset[field] = 1;
  };
  text('address', 300);
  text('phone', 40);
  text('billFooter', 200);
  if (b.billNoStyle !== undefined) {
    if (!['fy', 'short'].includes(b.billNoStyle)) throw bad(400, 'billNoStyle must be fy or short');
    set.billNoStyle = b.billNoStyle;
  }
  if (b.upiId !== undefined) {
    if (b.upiId === null || b.upiId === '') unset.upiId = 1;
    else {
      const upi = String(b.upiId).trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,64}$/.test(upi)) throw bad(400, 'Enter a UPI ID like shopname@okaxis');
      set.upiId = upi;
    }
  }
  if (b.creditEnabled !== undefined) {
    if (typeof b.creditEnabled !== 'boolean') throw bad(400, 'creditEnabled must be true or false');
    if (b.creditEnabled && shopKindOf(req.business) === 'restaurant') throw bad(400, 'Restaurants are paid on the spot: credit (pay later) is not available');
    set.creditEnabled = b.creditEnabled;
  }
  if (b.paper !== undefined) {
    if (!['58', '80', 'a4'].includes(b.paper)) throw bad(400, 'paper must be 58, 80 or a4');
    set.paper = b.paper;
  }
  if (b.wholesaleEnabled !== undefined) {
    if (typeof b.wholesaleEnabled !== 'boolean') throw bad(400, 'wholesaleEnabled must be true or false');
    set.wholesaleEnabled = b.wholesaleEnabled;
  }
  text('wholesaleLabel', 20);
  text('licenceNo', 60);
  if (b.gstin !== undefined) {
    const g = String(b.gstin ?? '').replace(/\s/g, '').toUpperCase();
    if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) throw bad(400, 'GSTIN is 15 characters, like 27AABCR4821K1Z5');
    if (g) set.gstin = g; else unset.gstin = 1;
  }
  if (b.batchesEnabled !== undefined) {
    if (typeof b.batchesEnabled !== 'boolean') throw bad(400, 'batchesEnabled must be true or false');
    set.batchesEnabled = b.batchesEnabled;
  }
  if (b.sectionOrder !== undefined) {
    const list = b.sectionOrder;
    if (!Array.isArray(list) || list.length > 500 || list.some((x) => typeof x !== 'string' || !x || x.length > 200)) throw bad(400, 'sectionOrder must be a list of section names');
    set.sectionOrder = [...new Set(list)];
  }
  if (b.shopName !== undefined) {
    if (!req.access?.owner) throw bad(403, 'Only the owner can rename the shop');
    const name = typeof b.shopName === 'string' ? b.shopName.trim() : '';
    if (!name || name.length > 100) throw bad(400, 'Shop name is required (max 100 characters)');
    await Business.updateOne({ _id: bizId(req) }, { $set: { name } });
    req.business.name = name;
  }
  const s = await InventoryShop.findOneAndUpdate(
    { businessId: bizId(req) },
    { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}), $setOnInsert: { businessId: bizId(req) } },
    { new: true, upsert: true },
  ).lean();
  res.json({ settings: serializeSettings(req, s) });
}));

// ---------------------------------------------------------------- customers

// filter: owes (they owe the shop, most first) | optIn | inactive30 (no bill in 30 days).
billingRoutes.get('/customers', wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const skip = Math.max(Number(req.query.skip) || 0, 0);
  const q = String(req.query.q ?? '').trim().slice(0, 60);
  const filter = { businessId: bizId(req) };
  if (q) {
    const digits = q.replace(/\D/g, '');
    filter.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, ...(digits.length >= 3 ? [{ phone: { $regex: digits } }] : [])];
  }
  const f = req.query.filter ?? (req.query.optIn === '1' ? 'optIn' : undefined);
  let sort = { lastBillAt: -1, createdAt: -1 };
  if (f === 'owes') { filter.balancePaise = { $gt: 0 }; sort = { balancePaise: -1 }; }
  if (f === 'optIn') filter.promoOptIn = true;
  if (f === 'inactive30') filter.lastBillAt = { $lt: new Date(Date.now() - 30 * DAY) };
  const [rows, total, owed, settings] = await Promise.all([
    InventoryCustomer.find(filter).sort(sort).skip(skip).limit(limit + 1),
    InventoryCustomer.countDocuments(filter),
    skip ? null : InventoryCustomer.aggregate([
      { $match: { businessId: bizId(req), balancePaise: { $gt: 0 } } },
      { $group: { _id: null, paise: { $sum: '$balancePaise' }, count: { $sum: 1 } } },
    ]),
    shopSettings(req),
  ]);
  const hasMore = rows.length > limit;
  res.json({
    items: rows.slice(0, limit).map((c) => serializeCustomer(req, c, settings)),
    total,
    nextSkip: hasMore ? skip + limit : null,
    owed: owed ? { paise: owed[0]?.paise ?? 0, count: owed[0]?.count ?? 0 } : undefined,
  });
}));

// Checkout: is this number a customer already? 404 when not.
billingRoutes.get('/customers/by-phone/:phone', wrap(async (req, res) => {
  const phone = normalizeWhatsApp(req.params.phone);
  if (!phone) return res.status(400).json({ error: 'Enter a valid WhatsApp number' });
  const customer = await InventoryCustomer.findOne({ businessId: bizId(req), phone });
  if (!customer) return res.status(404).json({ error: 'Not a customer yet', phone });
  res.json({ customer: serializeCustomer(req, customer, await shopSettings(req)) });
}));

billingRoutes.post('/customers', wrap(async (req, res) => {
  const b = req.body ?? {};
  const phone = cleanPhone(b.phone);
  if (await InventoryCustomer.exists({ businessId: bizId(req), phone })) throw bad(409, 'A customer with this number already exists');
  const customer = await upsertCustomer(req, { phone, name: cleanName(b.name), promoOptIn: b.promoOptIn !== false });
  res.status(201).json({ customer: serializeCustomer(req, customer, await shopSettings(req)) });
}));

const findCustomer = (req) => (validId(req.params.id) ? InventoryCustomer.findOne({ _id: req.params.id, businessId: bizId(req) }) : null);

// The customer with their account: bills and payments, newest first.
billingRoutes.get('/customers/:id', wrap(async (req, res) => {
  const customer = await findCustomer(req);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const [bills, payments, settings] = await Promise.all([
    InventoryBill.find({ businessId: bizId(req), customerId: customer._id }).sort({ soldAt: -1 }).limit(100),
    InventoryPayment.find({ businessId: bizId(req), customerId: customer._id }).sort({ receivedAt: -1 }).limit(100),
    shopSettings(req),
  ]);
  const ledger = [
    ...(await withDues(bills)).map((b) => ({ kind: 'bill', at: b.soldAt || b.createdAt, ...billListItem(b) })),
    ...payments.map((p) => ({ kind: 'payment', id: String(p._id), at: p.receivedAt, amountPaise: p.amountPaise, mode: p.mode, note: p.note ?? null })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json({ customer: serializeCustomer(req, customer, settings), bills: bills.map(billListItem), ledger });
}));

billingRoutes.patch('/customers/:id', wrap(async (req, res) => {
  const customer = await findCustomer(req);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const b = req.body ?? {};
  if (b.name !== undefined) customer.name = cleanName(b.name) ?? undefined;
  if (b.promoOptIn !== undefined) {
    if (typeof b.promoOptIn !== 'boolean') throw bad(400, 'promoOptIn must be true or false');
    if (b.promoOptIn && !customer.promoOptIn) customer.optInAt = new Date();
    customer.promoOptIn = b.promoOptIn;
  }
  if (b.priceLevel !== undefined) customer.priceLevel = cleanPriceLevel(b.priceLevel);
  if (b.phone !== undefined) {
    const phone = cleanPhone(b.phone);
    if (phone !== customer.phone && await InventoryCustomer.exists({ businessId: bizId(req), phone })) {
      throw bad(409, 'A customer with this number already exists');
    }
    customer.phone = phone;
  }
  await customer.save();
  res.json({ customer: serializeCustomer(req, customer, await shopSettings(req)) });
}));

// Their bills stay (with the name and number printed on them); only the saved contact goes.
billingRoutes.delete('/customers/:id', wrap(async (req, res) => {
  const customer = await findCustomer(req);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  if ((customer.balancePaise ?? 0) > 0) throw bad(400, `${customer.name || 'This customer'} still owes ${rupees(customer.balancePaise)}. Record the payment first.`);
  await customer.deleteOne();
  await InventoryBill.updateMany({ businessId: bizId(req), customerId: customer._id }, { $unset: { customerId: 1 } });
  await InventoryPayment.deleteMany({ businessId: bizId(req), customerId: customer._id });
  await InventoryTombstone.create({ businessId: bizId(req), kind: 'customer', refId: customer._id });
  res.json({ ok: true });
}));

// Money a customer paid towards what they owe: { amountRupees, mode?, note?, clientId?, receivedAt? }.
billingRoutes.post('/customers/:id/payments', wrap(async (req, res) => {
  const customer = await findCustomer(req);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const b = req.body ?? {};
  const amountPaise = paise(b.amountRupees, 'amount');
  if (amountPaise < 1) throw bad(400, 'Enter the amount received');
  const mode = b.mode ?? 'cash';
  if (!PAID_MODES.includes(mode)) throw bad(400, `mode must be one of ${PAID_MODES.join(', ')}`);
  const clientId = cleanClientId(b.clientId);
  if (clientId) {
    const seen = await InventoryPayment.findOne({ businessId: bizId(req), clientId });
    if (seen) return res.json({ payment: { id: String(seen._id), amountPaise: seen.amountPaise }, customer: serializeCustomer(req, customer, await shopSettings(req)), duplicate: true });
  }
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) || undefined : undefined;
  let payment;
  try {
    payment = await InventoryPayment.create({
      businessId: bizId(req), customerId: customer._id, amountPaise, mode, note, clientId, receivedAt: pastTime(b.receivedAt), by: req.userId,
    });
  } catch (err) {
    if (err?.code === 11000) return res.json({ duplicate: true, customer: serializeCustomer(req, customer, await shopSettings(req)) });
    throw err;
  }
  const updated = await InventoryCustomer.findByIdAndUpdate(customer._id, { $inc: { balancePaise: -amountPaise } }, { new: true });
  res.status(201).json({ payment: { id: String(payment._id), amountPaise }, customer: serializeCustomer(req, updated, await shopSettings(req)) });
}));

billingRoutes.delete('/customers/:id/payments/:paymentId', wrap(async (req, res) => {
  if (!validId(req.params.paymentId)) return res.status(404).json({ error: 'Payment not found' });
  const payment = await InventoryPayment.findOneAndDelete({ _id: req.params.paymentId, businessId: bizId(req), customerId: validId(req.params.id) ? req.params.id : null });
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  const customer = await InventoryCustomer.findByIdAndUpdate(payment.customerId, { $inc: { balancePaise: payment.amountPaise } }, { new: true });
  res.json({ customer: customer ? serializeCustomer(req, customer, await shopSettings(req)) : null });
}));

// The app opened WhatsApp with a balance reminder.
billingRoutes.post('/customers/:id/reminded', wrap(async (req, res) => {
  const customer = await findCustomer(req);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  customer.lastReminderAt = new Date();
  await customer.save();
  res.json({ customer: serializeCustomer(req, customer, await shopSettings(req)) });
}));

// ---------------------------------------------------------------- bills

// Body: {
//   items: [{ productId, qty, pack?, priceRupees? } | { name, priceRupees, qty, unit?, barcode? }],
//   customer?: { phone, name?, promoOptIn? }, discountRupees?, paymentMode?,
//   paidRupees? (credit bills: what was paid now), paidMode?, note?,
//   clientId? (the phone's id for this bill; sent again it returns the same bill), soldAt?
// }
// Catalog items use the catalog's name; the price can be changed for this bill. Stock never
// goes below 0: a short item is still sold and listed in `stockShort`.
billingRoutes.post('/bills', wrap(async (req, res) => {
  const b = req.body ?? {};
  const clientId = cleanClientId(b.clientId);
  if (clientId) {
    const seen = await InventoryBill.findOne({ businessId: bizId(req), clientId });
    if (seen) return res.json({ bill: serializeBill(req, await withDues(seen)), stockShort: [], duplicate: true });
  }
  if (!Array.isArray(b.items) || b.items.length === 0) throw bad(400, 'Add at least one item to the bill');
  if (b.items.length > MAX_LINES) throw bad(400, `A bill can have at most ${MAX_LINES} items`);

  const ids = b.items.map((l) => l?.productId).filter(Boolean);
  if (ids.some((id) => !validId(id))) throw bad(400, 'Unknown product on the bill');
  const products = new Map((await InventoryProduct.find({ businessId: bizId(req), _id: { $in: ids } }))
    .map((p) => [String(p._id), p]));

  const kind = shopKindOf(req.business);
  const lines = b.items.map((l, i) => {
    const product = l?.productId ? products.get(String(l.productId)) : null;
    if (l?.productId && !product) {
      // Deleted while the phone was offline: keep the sale as a plain line if we know its name and price.
      if (!(typeof l.name === 'string' && l.name.trim() && typeof l.priceRupees === 'number')) {
        throw bad(400, `Item ${i + 1} is no longer in the catalog — remove it and scan again`);
      }
    }
    // A pack (2 trays of eggs) is counted in whole packs; each takes its size from stock.
    const pack = product && l?.pack ? product.packs?.find((k) => k.name === l.pack) : null;
    if (product && l?.pack && !pack) throw bad(400, `${product.name} has no pack called ${l.pack}`);
    // A dish sold by the piece and by the kg: the line says which. A price sent with it keeps an offline sale good after the kg price is taken off.
    const byKg = !pack && product?.kind === 'service' && (product.unit || 'pcs') === 'pcs' && l.unit === 'kg' && (product.kgPricePaise != null || typeof l.priceRupees === 'number');
    const unit = pack ? 'pcs' : byKg ? 'kg' : product?.unit || (['kg', 'g', 'l', 'ml', 'm'].includes(l?.unit) ? l.unit : 'pcs');
    const qty = l?.qty;
    if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0 || qty > 100_000) throw bad(400, `Item ${i + 1}: enter a quantity above 0`);
    if (unit === 'pcs' && !Number.isInteger(qty)) throw bad(400, `Item ${i + 1}: quantity must be a whole number`);
    if (product) {
      const listPrice = pack ? pack.pricePaise : byKg ? product.kgPricePaise : product.pricePaise;
      const pricePaise = l.priceRupees == null ? listPrice : paise(l.priceRupees, `price for ${product.name}`);
      const service = product.kind === 'service';
      const unitCost = byKg ? product.kgCostPaise : product.costPaise;
      const costPaise = unitCost == null ? undefined : Math.round(unitCost * (pack ? pack.size : 1));
      return {
        productId: product._id, name: product.name, barcode: product.barcode, unit, qty: roundQty(qty), pricePaise, costPaise,
        ...(pack ? { packName: pack.name, packSize: pack.size, baseUnit: product.unit || 'pcs' } : {}),
        ...(service ? { service: true } : {}),
        ...(lineDetail(kind, product) ? { detail: lineDetail(kind, product) } : {}),
        ...(product.gstRate != null ? { gstRate: product.gstRate } : {}),
        ...(product.hsn ? { hsn: product.hsn } : {}),
        ...(product.mrpPaise && !byKg ? { mrpPaise: Math.round(product.mrpPaise * (pack ? pack.size : 1)) } : {}),
      };
    }
    const name = typeof l.name === 'string' ? l.name.trim() : '';
    if (!name) throw bad(400, `Item ${i + 1}: name is required`);
    return {
      name: name.slice(0, 200),
      barcode: typeof l.barcode === 'string' ? l.barcode.replace(/\D/g, '').slice(0, 14) || undefined : undefined,
      unit,
      qty: roundQty(qty),
      pricePaise: paise(l.priceRupees, `price for ${name}`),
    };
  });

  const discountPaise = b.discountRupees == null ? 0 : paise(b.discountRupees, 'discount');
  const totals = billTotals(lines, discountPaise);
  if (totals.subtotalPaise > MAX_PAISE) throw bad(400, 'Bill total must be ₹1 crore or less');

  const paymentMode = b.paymentMode ?? 'cash';
  if (!PAYMENT_MODES.includes(paymentMode)) throw bad(400, `paymentMode must be one of ${PAYMENT_MODES.join(', ')}`);
  let paidPaise = totals.totalPaise;
  let paidMode;
  if (paymentMode === 'credit') {
    const settings = await shopSettings(req);
    if (shopKindOf(req.business) === 'restaurant') throw bad(400, 'Restaurants are paid on the spot: credit (pay later) is not available');
    if (!settings.creditEnabled) throw bad(400, 'Udhaar (pay later) is off for this shop. Turn it on in Shop settings.');
    if (!b.customer?.phone) throw bad(400, 'Udhaar needs the customer\'s WhatsApp number');
    paidPaise = b.paidRupees == null ? 0 : paise(b.paidRupees, 'amount paid');
    if (paidPaise >= totals.totalPaise) throw bad(400, 'Paid in full: choose Cash, UPI or Card instead of Udhaar');
    paidMode = b.paidMode && PAID_MODES.includes(b.paidMode) ? b.paidMode : 'cash';
  }
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) || undefined : undefined;
  const soldAt = pastTime(b.soldAt);
  // Restaurants: dine-in (at a table), takeaway or delivery.
  if (b.orderType != null && !ORDER_TYPES.includes(b.orderType)) throw bad(400, `orderType must be one of ${ORDER_TYPES.join(', ')}`);
  const orderType = b.orderType ?? undefined;
  const tableNo = orderType === 'dinein' && (typeof b.tableNo === 'string' || typeof b.tableNo === 'number')
    ? String(b.tableNo).trim().slice(0, 12) || undefined
    : undefined;
  const settingsNow = await shopSettings(req);
  // The name printed as "Cashier" on the bill: the first name of whoever is signed in.
  const cashier = await User.findById(req.userId).select('name').lean();
  const cashierName = cashier?.name ? String(cashier.name).trim().split(/\s+/)[0].slice(0, 40) : undefined;

  let customer = null;
  if (b.customer?.phone) {
    customer = await upsertCustomer(req, {
      phone: cleanPhone(b.customer.phone),
      name: cleanName(b.customer.name),
      promoOptIn: typeof b.customer.promoOptIn === 'boolean' ? b.customer.promoOptIn : undefined,
      priceLevel: b.customer.priceLevel === 'wholesale' || b.customer.priceLevel === 'retail' ? b.customer.priceLevel : undefined,
    });
  }

  const fy = fyLabel(soldAt, tz(req));
  const counter = await InventoryCounter.findOneAndUpdate(
    { businessId: bizId(req), key: `bill:${fy}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  );

  let bill;
  try {
    bill = await InventoryBill.create({
      businessId: bizId(req),
      fy,
      number: counter.seq,
      // Short style prints just the number (143); it still restarts each April like the long one.
      billNo: settingsNow.billNoStyle === 'short' ? String(counter.seq) : billNoFor(fy, counter.seq),
      clientId,
      soldAt,
      createdBy: req.userId,
      customerId: customer?._id,
      customerName: customer?.name,
      customerPhone: customer?.phone,
      ...totals,
      paymentMode,
      paidPaise,
      paidMode,
      note,
      orderType,
      tableNo,
      cashierName,
      shareToken: crypto.randomBytes(12).toString('base64url'),
    });
  } catch (err) {
    // The same offline bill arrived twice at once: return the one that was saved.
    if (err?.code === 11000 && clientId) {
      const seen = await InventoryBill.findOne({ businessId: bizId(req), clientId });
      if (seen) return res.json({ bill: serializeBill(req, await withDues(seen)), stockShort: [], duplicate: true });
    }
    throw err;
  }

  // Take the sold units out of stock, never below 0.
  const stockShort = [];
  const moves = [];
  let batchLines = false;
  for (const [idx, line] of bill.items.entries()) {
    const units = stockUnits(line, line.qty);
    if (!line.productId || !units) continue;
    // Medicines: from the batch that expires first (or the strip the counter picked).
    if (products.get(String(line.productId))?.tracksBatches) {
      const prefer = typeof b.items[idx]?.batch === 'string' ? b.items[idx].batch : null;
      const done = await changeBatches({ _id: line.productId, businessId: bizId(req) }, (batches) => takeUnits(batches, units, prefer));
      if (!done) continue;
      const { taken, short } = done.result;
      bill.items[idx].batches = taken;
      batchLines = true;
      moves.push({
        productId: line.productId, delta: -roundQty(units - short), after: done.product.stockQty, reason: 'sale', billId: bill._id, billNo: bill.billNo,
        note: [line.packName && `${line.qty} × ${line.packName}`, taken.map((t) => `Batch ${t.batchNo}`).join(', ')].filter(Boolean).join(' · ') || undefined,
      });
      if (short > 0) stockShort.push({ productId: String(line.productId), name: line.name, sold: units, hadInStock: roundQty(units - short) });
      continue;
    }
    const after = await InventoryProduct.findOneAndUpdate(
      { _id: line.productId, businessId: bizId(req) },
      [{ $set: { stockQty: { $round: [{ $max: [0, { $subtract: ['$stockQty', units] }] }, 3] }, updatedAt: '$$NOW' } }],
      { new: true },
    );
    if (!after) continue;
    moves.push({ productId: line.productId, delta: -units, after: after.stockQty, reason: 'sale', billId: bill._id, billNo: bill.billNo, ...(line.packName ? { note: `${line.qty} × ${line.packName}` } : {}) });
    // Two lines of one product (loose eggs and a tray) share its stock: count what's left after each.
    const prod = products.get(String(line.productId));
    const before = prod?.stockQty ?? 0;
    if (before < units) stockShort.push({ productId: String(line.productId), name: line.name, sold: units, hadInStock: before });
    if (prod) prod.stockQty = Math.max(0, roundQty(before - units));
  }
  if (batchLines) {
    bill.markModified('items');
    await bill.save();
  }
  await logStock(req, moves);

  if (customer) {
    await InventoryCustomer.updateOne(
      { _id: customer._id },
      { $inc: { billCount: 1, totalSpentPaise: bill.totalPaise, balancePaise: billOnAccount(bill) }, $max: { lastBillAt: soldAt } },
    );
  }
  await withDues(bill);

  res.status(201).json({ bill: serializeBill(req, bill), stockShort });
}));

// Cursor = base64url("<soldAt ISO>|<id>") of the last row.
const encodeCursor = (b) => Buffer.from(`${(b.soldAt || b.createdAt).toISOString()}|${b._id}`, 'utf8').toString('base64url');
function decodeCursor(cursor) {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime()) || !validId(id)) return null;
  return { at, id: oid(id) };
}

/** What a stretch of days came to: bills, money (less returns) by payment and bills by order type. Cancelled ones are only counted. */
async function rangeSummary(req, soldAt) {
  const [r] = await InventoryBill.aggregate([
    { $match: { businessId: bizId(req), soldAt } },
    {
      $facet: {
        modes: [
          { $match: { cancelledAt: null } },
          { $group: { _id: '$paymentMode', count: { $sum: 1 }, totalPaise: { $sum: { $subtract: ['$totalPaise', { $ifNull: ['$returnedPaise', 0] }] } } } },
        ],
        types: [{ $match: { cancelledAt: null, orderType: { $in: ORDER_TYPES } } }, { $group: { _id: '$orderType', count: { $sum: 1 } } }],
        cancelled: [{ $match: { cancelledAt: { $ne: null } } }, { $count: 'n' }],
      },
    },
  ]);
  return {
    count: r.modes.reduce((n, m) => n + m.count, 0),
    totalPaise: r.modes.reduce((n, m) => n + m.totalPaise, 0),
    byMode: Object.fromEntries(r.modes.map((m) => [m._id || 'other', m.totalPaise])),
    byOrderType: Object.fromEntries(r.types.map((t) => [t._id, t.count])),
    cancelledCount: r.cancelled[0]?.n ?? 0,
  };
}

// filter: today | unpaid | returns | cancelled; mode: cash | upi | ...; orderType: dinein | takeaway | delivery;
// q: bill number, item, customer name or phone; from/to dates (with both, the first page also sums them up).
billingRoutes.get('/bills', wrap(async (req, res) => {
  const limit = req.query.limit === undefined ? 30 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return res.status(400).json({ error: 'Invalid list query' });
  const cursor = req.query.cursor ? decodeCursor(String(req.query.cursor)) : null;
  if (req.query.cursor && !cursor) return res.status(400).json({ error: 'Invalid cursor' });

  const and = [{ businessId: bizId(req) }];
  const f = req.query.filter;
  if (f === 'today') and.push({ soldAt: { $gte: startOfDay(new Date(), tz(req)) } });
  // Bills with money still owed: for the list, and for the "Unpaid 3" count on the first page.
  const dues = f === 'unpaid' || !cursor ? await openDues(bizId(req)) : null;
  if (f === 'unpaid') and.push({ _id: { $in: [...dues.keys()].map(oid) } });
  if (f === 'returns') and.push({ returnedPaise: { $gt: 0 } });
  if (f === 'cancelled') and.push({ cancelledAt: { $ne: null } });
  if (PAYMENT_MODES.includes(req.query.mode)) and.push({ paymentMode: req.query.mode });
  if (ORDER_TYPES.includes(req.query.orderType)) and.push({ orderType: req.query.orderType });
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;
  if (from && !Number.isNaN(from.getTime())) and.push({ soldAt: { $gte: from } });
  if (to && !Number.isNaN(to.getTime())) and.push({ soldAt: { $lt: to } });
  const wholeRange = from && to && !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime());
  const q = String(req.query.q ?? '').trim().slice(0, 40);
  if (q) {
    const or = [{ customerName: new RegExp(escapeRegex(q), 'i') }, { 'items.name': new RegExp(escapeRegex(q), 'i') }, { billNo: new RegExp(`${escapeRegex(q)}$`) }];
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 4) or.push({ customerPhone: { $regex: digits } });
    and.push({ $or: or });
  }
  if (cursor) and.push({ $or: [{ soldAt: { $lt: cursor.at } }, { soldAt: cursor.at, _id: { $lt: cursor.id } }] });

  const rows = await InventoryBill.find({ $and: and }).sort({ soldAt: -1, _id: -1 }).limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = await withDues(hasMore ? rows.slice(0, limit) : rows);

  // Today's sales on the first page, for the header of the bill list.
  let today;
  let unpaidCount;
  let summary;
  if (!cursor) {
    if (wholeRange) summary = await rangeSummary(req, { $gte: from, $lt: to });
    // Split by how it was paid (cash / UPI / card / credit), for "Cash ₹500 · UPI ₹500".
    const byMode = await InventoryBill.aggregate([
      { $match: { businessId: bizId(req), cancelledAt: null, soldAt: { $gte: startOfDay(new Date(), tz(req)) } } },
      { $group: { _id: '$paymentMode', count: { $sum: 1 }, totalPaise: { $sum: { $subtract: ['$totalPaise', { $ifNull: ['$returnedPaise', 0] }] } } } },
    ]);
    today = {
      count: byMode.reduce((n, m) => n + m.count, 0),
      totalPaise: byMode.reduce((n, m) => n + m.totalPaise, 0),
      byMode: Object.fromEntries(byMode.map((m) => [m._id || 'other', m.totalPaise])),
    };
    unpaidCount = dues.size;
  }
  res.json({ items: page.map(billListItem), nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null, today, unpaidCount, summary });
}));

// Two phones changing one bill at the same moment: the second is refused, or the customer's balance
// would count the bill twice. Every change to a bill's money or customer raises its version (__v).
const billChanged = () => bad(409, 'This bill was changed on another phone just now. Open it again and check.');
const sameVersion = (bill) => ({ _id: bill._id, cancelledAt: null, __v: bill.__v ?? null });

const findBill = (req) => (validId(req.params.id) ? InventoryBill.findOne({ _id: req.params.id, businessId: bizId(req) }) : null);

billingRoutes.get('/bills/:id', wrap(async (req, res) => {
  const bill = await findBill(req);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  res.json({ bill: serializeBill(req, await withDues(bill)) });
}));

// The app opened WhatsApp with the bill; remember when.
billingRoutes.post('/bills/:id/sent', wrap(async (req, res) => {
  const bill = await findBill(req);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  bill.sentAt = new Date();
  await bill.save();
  res.json({ bill: serializeBill(req, await withDues(bill)) });
}));

// Add or change the customer on a bill (e.g. they gave their number after paying).
billingRoutes.post('/bills/:id/customer', wrap(async (req, res) => {
  const bill = await findBill(req);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (bill.cancelledAt) throw bad(400, 'This bill was cancelled');
  const b = req.body ?? {};
  const customer = await upsertCustomer(req, {
    phone: cleanPhone(b.phone),
    name: cleanName(b.name),
    promoOptIn: typeof b.promoOptIn === 'boolean' ? b.promoOptIn : undefined,
  });
  if (String(bill.customerId) !== String(customer._id)) {
    const moved = await InventoryBill.updateOne(sameVersion(bill), { $set: { customerId: customer._id }, $inc: { __v: 1 } });
    if (!moved.modifiedCount) {
      const now = await findBill(req);
      if (String(now?.customerId) === String(customer._id)) return res.json({ bill: serializeBill(req, await withDues(now)) }); // tapped twice
      throw billChanged();
    }
    const net = bill.totalPaise - (bill.returnedPaise || 0);
    const due = billOnAccount(bill);
    if (bill.customerId) {
      await InventoryCustomer.updateOne({ _id: bill.customerId }, { $inc: { billCount: -1, totalSpentPaise: -net, balancePaise: -due } });
    }
    await InventoryCustomer.updateOne(
      { _id: customer._id },
      { $inc: { billCount: 1, totalSpentPaise: net, balancePaise: due }, $max: { lastBillAt: bill.soldAt || bill.createdAt } },
    );
  }
  bill.customerId = customer._id;
  bill.customerName = customer.name;
  bill.customerPhone = customer.phone;
  await bill.save();
  res.json({ bill: serializeBill(req, await withDues(bill)) });
}));

// Units of a bill line going back into stock (a return or a cancelled bill). Medicines go back
// into the batches they were sold from; anything left over (sold before batches were kept)
// goes into the batch that sells first. Returns the stock-history row.
async function stockBack(req, bill, index, units, reason) {
  const line = bill.items[index];
  const filter = { _id: line.productId, businessId: bizId(req) };
  const product = await InventoryProduct.findOne(filter).select('tracksBatches');
  if (!product) return null;
  if (product.tracksBatches) {
    const parts = unitsToReturn(line.batches, units);
    const placed = parts.reduce((s, x) => s + x.units, 0);
    const done = await changeBatches(filter, (batches) => {
      const rest = roundQty(units - placed);
      if (rest > 0) {
        const first = sellOrder(batches)[0];
        parts.push({ batchNo: first?.batchNo ?? 'RETURNED', expiry: first?.expiry ?? null, units: rest });
      }
      putBack(batches, parts);
    });
    if (!done) return null;
    return {
      productId: product._id, delta: units, after: done.product.stockQty, reason, billId: bill._id, billNo: bill.billNo,
      note: parts.map((x) => `Batch ${x.batchNo}`).join(', ') || undefined,
    };
  }
  const after = await InventoryProduct.findOneAndUpdate(
    filter,
    [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', units] }, 3] }, updatedAt: '$$NOW' } }, MARK_STOCKED],
    { new: true },
  );
  return after ? { productId: after._id, delta: units, after: after.stockQty, reason, billId: bill._id, billNo: bill.billNo } : null;
}

// Some items came back: { items: [{ line, qty, damaged? }], refundMode: cash|upi|card|other|credit }.
// Each line refunds its share of the bill after discount. Catalog items go back into stock,
// unless damaged: those are thrown away (the stock history shows the return and the write-off).
billingRoutes.post('/bills/:id/return', wrap(async (req, res) => {
  const bill = await findBill(req);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (bill.cancelledAt) throw bad(400, 'This bill was cancelled');
  const b = req.body ?? {};
  const refundMode = b.refundMode ?? (bill.paymentMode === 'credit' ? 'credit' : bill.paymentMode);
  if (![...PAID_MODES, 'credit'].includes(refundMode)) throw bad(400, 'refundMode must be cash, upi, card, other or credit');
  if (refundMode === 'credit' && !bill.customerId) throw bad(400, 'Only a bill with a customer can take a return off their account');
  const asked = Array.isArray(b.items) ? b.items : [];
  if (!asked.length) throw bad(400, 'Choose what came back');
  const ratio = bill.subtotalPaise > 0 ? bill.totalPaise / bill.subtotalPaise : 0; // the discount, shared out
  const picked = [];
  for (const a of asked) {
    const line = bill.items[a?.line];
    if (!line) throw bad(400, 'Unknown item on this bill');
    const left = roundQty(line.qty - (line.returnedQty || 0));
    const qty = roundQty(Number(a.qty));
    if (!(qty > 0) || qty > left) throw bad(400, `${line.name}: up to ${qtyLabel(left, line.unit)} can come back`);
    if ((line.unit || 'pcs') === 'pcs' && !Number.isInteger(qty)) throw bad(400, `${line.name}: whole numbers only`);
    picked.push({ index: a.line, line, qty, damaged: a.damaged === true, amountPaise: Math.round((line.totalPaise / line.qty) * qty * ratio) });
  }
  let refundPaise = picked.reduce((s, p) => s + p.amountPaise, 0);
  refundPaise = Math.min(refundPaise, bill.totalPaise - (bill.returnedPaise || 0));
  // Off the account: more than they owe becomes their advance, so nothing they returned is lost.

  for (const p of picked) bill.items[p.index].returnedQty = roundQty((p.line.returnedQty || 0) + p.qty);
  bill.markModified('items');
  bill.returns.push({ items: picked.map((p) => ({ line: p.index, qty: p.qty, amountPaise: p.amountPaise, ...(p.damaged ? { damaged: true } : {}) })), refundPaise, refundMode, by: req.userId });
  bill.returnedPaise = (bill.returnedPaise || 0) + refundPaise;
  try {
    await bill.save(); // changes items, so mongoose checks the version
  } catch (err) {
    if (err?.name === 'VersionError') throw billChanged();
    throw err;
  }

  const moves = [];
  let batchesChanged = false;
  for (const p of picked) {
    if (!p.line.productId || p.line.service) continue;
    if (p.damaged) {
      // Thrown away: those units don't go back to a batch.
      if (bill.items[p.index].batches?.length) {
        unitsToReturn(bill.items[p.index].batches, stockUnits(p.line, p.qty));
        batchesChanged = true;
      }
      const product = await InventoryProduct.findOne({ _id: p.line.productId, businessId: bizId(req) }).select('stockQty name unit');
      if (product) {
        const stock = product.stockQty;
        const units = stockUnits(p.line, p.qty);
        moves.push(
          { productId: product._id, delta: units, after: roundQty(stock + units), reason: 'return', billId: bill._id, billNo: bill.billNo },
          { productId: product._id, delta: -units, after: stock, reason: 'damaged', note: 'Damaged return · thrown away', billId: bill._id, billNo: bill.billNo,
            name: product.name, unit: product.unit || 'pcs', ...(p.line.costPaise != null ? { lossPaise: Math.round(p.line.costPaise * p.qty) } : {}) },
        );
      }
      continue;
    }
    const move = await stockBack(req, bill, p.index, stockUnits(p.line, p.qty), 'return');
    if (move) moves.push(move);
    if (bill.items[p.index].batches?.length) batchesChanged = true;
  }
  if (batchesChanged) {
    bill.markModified('items');
    await bill.save();
  }
  await logStock(req, moves);
  if (bill.customerId) {
    await InventoryCustomer.updateOne(
      { _id: bill.customerId },
      { $inc: { totalSpentPaise: -refundPaise, ...(refundMode === 'credit' ? { balancePaise: -refundPaise } : {}) } },
    );
  }
  res.json({ bill: serializeBill(req, await withDues(bill)), refundPaise });
}));

// Cancel a bill: it keeps its number, its catalog items go back into stock.
billingRoutes.post('/bills/:id/cancel', wrap(async (req, res) => {
  const before = await findBill(req);
  if (!before) return res.status(404).json({ error: 'Bill not found' });
  const due = billOnAccount(before); // what it put on the account; anything already paid towards it becomes their advance
  const bill = await InventoryBill.findOneAndUpdate(
    sameVersion(before),
    { $set: { cancelledAt: new Date() }, $inc: { __v: 1 } },
    { new: true },
  );
  if (!bill) {
    if ((await findBill(req))?.cancelledAt) throw bad(400, 'This bill is already cancelled');
    throw billChanged();
  }
  const moves = [];
  for (const [idx, line] of bill.items.entries()) {
    const back = stockUnits(line, roundQty(line.qty - (line.returnedQty || 0)));
    if (!line.productId || back <= 0) continue;
    const move = await stockBack(req, bill, idx, back, 'cancel');
    if (move) moves.push(move);
  }
  if (bill.items.some((l) => l.batches?.length)) {
    bill.markModified('items');
    await bill.save();
  }
  await logStock(req, moves);
  if (bill.customerId) {
    await InventoryCustomer.updateOne(
      { _id: bill.customerId },
      { $inc: { billCount: -1, totalSpentPaise: -(bill.totalPaise - (bill.returnedPaise || 0)), balancePaise: -due } },
    );
  }
  res.json({ bill: serializeBill(req, await withDues(bill)) });
}));

// ---------------------------------------------------------------- dashboard and reports

const NET = { $subtract: ['$totalPaise', { $ifNull: ['$returnedPaise', 0] }] };

// Sales, profit and payment split for bills in [from, to).
async function salesSummary(businessId, from, to) {
  const match = { businessId, cancelledAt: null, soldAt: { $gte: from, $lt: to } };
  const [totals, byMode, cost] = await Promise.all([
    InventoryBill.aggregate([
      { $match: match },
      { $group: {
        _id: null,
        count: { $sum: 1 },
        salesPaise: { $sum: NET },
        discountPaise: { $sum: '$discountPaise' },
        returnsPaise: { $sum: { $ifNull: ['$returnedPaise', 0] } },
        creditGivenPaise: { $sum: { $cond: [{ $eq: ['$paymentMode', 'credit'] }, { $subtract: ['$totalPaise', { $ifNull: ['$paidPaise', 0] }] }, 0] } },
      } },
    ]),
    InventoryBill.aggregate([
      { $match: match },
      { $project: {
        rows: [
          { mode: { $cond: [{ $eq: ['$paymentMode', 'credit'] }, { $ifNull: ['$paidMode', 'cash'] }, '$paymentMode'] }, paise: { $cond: [{ $eq: ['$paymentMode', 'credit'] }, { $ifNull: ['$paidPaise', 0] }, NET] } },
          // the part of the (net) sale not paid at the counter, so the split adds up to sales
          { mode: 'credit', paise: { $cond: [{ $eq: ['$paymentMode', 'credit'] }, { $max: [0, { $subtract: [NET, { $ifNull: ['$paidPaise', 0] }] }] }, 0] } },
        ],
      } },
      { $unwind: '$rows' },
      { $group: { _id: '$rows.mode', paise: { $sum: '$rows.paise' } } },
    ]),
    // Cost of what was sold (less what came back), and the sales of items with no cost price.
    InventoryBill.aggregate([
      { $match: match },
      { $project: { items: 1, ratio: { $cond: [{ $gt: ['$subtotalPaise', 0] }, { $divide: ['$totalPaise', '$subtotalPaise'] }, 0] } } },
      { $unwind: '$items' },
      { $project: {
        ratio: 1,
        cost: '$items.costPaise',
        netQty: { $subtract: ['$items.qty', { $ifNull: ['$items.returnedQty', 0] }] },
        lineSales: { $multiply: [{ $cond: [{ $gt: ['$items.qty', 0] }, { $divide: ['$items.totalPaise', '$items.qty'] }, 0] }, { $subtract: ['$items.qty', { $ifNull: ['$items.returnedQty', 0] }] }, '$ratio'] },
      } },
      { $group: {
        _id: null,
        cogsPaise: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$cost', null] }, null] }, { $multiply: ['$cost', '$netQty'] }, 0] } },
        costedSalesPaise: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$cost', null] }, null] }, '$lineSales', 0] } },
        uncostedSalesPaise: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$cost', null] }, null] }, 0, '$lineSales'] } },
      } },
    ]),
  ]);
  const t = totals[0] ?? {};
  const c = cost[0] ?? {};
  const modes = Object.fromEntries(byMode.map((m) => [m._id, Math.round(m.paise)]));
  const costedSales = Math.round(c.costedSalesPaise ?? 0);
  const cogs = Math.round(c.cogsPaise ?? 0);
  return {
    billCount: t.count ?? 0,
    salesPaise: t.salesPaise ?? 0,
    discountPaise: t.discountPaise ?? 0,
    returnsPaise: t.returnsPaise ?? 0,
    creditGivenPaise: t.creditGivenPaise ?? 0,
    byMode: { cash: modes.cash ?? 0, upi: modes.upi ?? 0, card: modes.card ?? 0, other: modes.other ?? 0, credit: modes.credit ?? 0 },
    cogsPaise: cogs,
    grossProfitPaise: costedSales - cogs, // only from items that have a cost price
    uncostedSalesPaise: Math.round(c.uncostedSalesPaise ?? 0),
  };
}

billingRoutes.get('/dashboard', wrap(async (req, res) => {
  const start = startOfDay(new Date(), tz(req));
  const yStart = new Date(start.getTime() - DAY);
  const soonDate = new Date(Date.now() + 60 * DAY);
  const [today, yesterday, owed, low, recent, settings, toPay, expiring] = await Promise.all([
    salesSummary(bizId(req), start, new Date(Date.now() + DAY)),
    salesSummary(bizId(req), yStart, start),
    InventoryCustomer.aggregate([
      { $match: { businessId: bizId(req), balancePaise: { $gt: 0 } } },
      { $group: { _id: null, paise: { $sum: '$balancePaise' }, count: { $sum: 1 } } },
    ]),
    InventoryProduct.find({ businessId: bizId(req), kind: { $ne: 'service' }, neverStocked: { $ne: true }, $or: [{ stockQty: { $lte: 0 } }, { reorderLevel: { $gt: 0 }, $expr: { $lte: ['$stockQty', '$reorderLevel'] } }] })
      .sort({ stockQty: 1 }).limit(5).select(LIST_SELECT),
    InventoryBill.find({ businessId: bizId(req) }).sort({ soldAt: -1, _id: -1 }).limit(3),
    shopSettings(req),
    InventorySupplier.aggregate([
      { $match: { businessId: bizId(req), balancePaise: { $gt: 0 } } },
      { $group: { _id: null, paise: { $sum: '$balancePaise' }, count: { $sum: 1 } } },
    ]),
    // Batches with stock that are expired, or expire within 60 days.
    InventoryProduct.aggregate([
      { $match: { businessId: bizId(req), tracksBatches: true } },
      { $unwind: '$batches' },
      { $match: { 'batches.qty': { $gt: 0 }, 'batches.expiry': { $ne: null, $lte: soonDate } } },
      { $group: { _id: { $lt: ['$batches.expiry', new Date()] }, count: { $sum: 1 } } },
    ]),
  ]);
  const lowCount = await InventoryProduct.countDocuments({ businessId: bizId(req), kind: { $ne: 'service' }, neverStocked: { $ne: true }, $or: [{ stockQty: { $lte: 0 } }, { reorderLevel: { $gt: 0 }, $expr: { $lte: ['$stockQty', '$reorderLevel'] } }] });
  res.json({
    today,
    yesterdaySalesPaise: yesterday.salesPaise,
    toCollect: shopKindOf(req.business) !== 'restaurant' && (settings.creditEnabled || owed[0]) ? { paise: owed[0]?.paise ?? 0, count: owed[0]?.count ?? 0 } : null,
    // What the shop owes its suppliers
    toPay: toPay[0] ? { paise: toPay[0].paise, count: toPay[0].count } : null,
    // Medicines: batches past expiry, and expiring in the next 60 days
    expiry: settings.batchesEnabled || expiring.length
      ? { expired: expiring.find((x) => x._id === true)?.count ?? 0, soon: expiring.find((x) => x._id === false)?.count ?? 0 }
      : null,
    lowStock: { count: lowCount, items: low.map(serializeListItem) },
    recentBills: (await withDues(recent)).map(billListItem),
  });
}));

// Day key in the shop's zone, e.g. 2026-12-15.
const dayKey = (d, zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

const MAX_REPORT_DAYS = 3660; // ten years

function parseRange(req) {
  const zone = tz(req);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + DAY);
  const from = req.query.from ? new Date(String(req.query.from)) : startOfDay(new Date(), zone);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw bad(400, 'Pick a valid date range');
  if (to - from > MAX_REPORT_DAYS * DAY) throw bad(400, 'Pick at most 10 years');
  return { from, to, zone };
}

// Profit and loss for a period: sales, cost of goods, gross profit, expenses, net profit;
// sales by day and payment mode; top products; money collected on credit.
billingRoutes.get('/reports', wrap(async (req, res) => {
  const { from, to, zone } = parseRange(req);
  const match = { businessId: bizId(req), cancelledAt: null, soldAt: { $gte: from, $lt: to } };
  const [summary, days, top, collected, expenses, damaged] = await Promise.all([
    salesSummary(bizId(req), from, to),
    InventoryBill.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$soldAt', timezone: zone } }, paise: { $sum: NET }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    InventoryBill.aggregate([
      { $match: match },
      { $project: { items: 1, ratio: { $cond: [{ $gt: ['$subtotalPaise', 0] }, { $divide: ['$totalPaise', '$subtotalPaise'] }, 0] } } },
      { $unwind: '$items' },
      { $project: {
        key: { $ifNull: [{ $toString: '$items.productId' }, '$items.name'] },
        name: '$items.name',
        unit: { $ifNull: ['$items.baseUnit', '$items.unit'] }, // packs are counted in the product's own unit
        qty: { $multiply: [{ $subtract: ['$items.qty', { $ifNull: ['$items.returnedQty', 0] }] }, { $ifNull: ['$items.packSize', 1] }] },
        paise: { $multiply: [{ $cond: [{ $gt: ['$items.qty', 0] }, { $divide: ['$items.totalPaise', '$items.qty'] }, 0] }, { $subtract: ['$items.qty', { $ifNull: ['$items.returnedQty', 0] }] }, '$ratio'] },
        cost: { $cond: [{ $ne: [{ $ifNull: ['$items.costPaise', null] }, null] }, { $multiply: ['$items.costPaise', { $subtract: ['$items.qty', { $ifNull: ['$items.returnedQty', 0] }] }] }, null] },
      } },
      // a dish sold by the piece and by the kg is two rows: 5 pieces and 2 kg can't be added up
      { $group: { _id: { key: '$key', unit: { $ifNull: ['$unit', 'pcs'] } }, name: { $last: '$name' }, unit: { $last: '$unit' }, qty: { $sum: '$qty' }, paise: { $sum: '$paise' }, cost: { $sum: '$cost' }, costKnown: { $min: { $cond: [{ $eq: ['$cost', null] }, 0, 1] } } } },
      { $sort: { paise: -1 } },
      { $limit: 10 },
    ]),
    InventoryPayment.aggregate([
      { $match: { businessId: bizId(req), receivedAt: { $gte: from, $lt: to } } },
      { $group: { _id: null, paise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
    Expense.aggregate([
      { $match: { businessId: bizId(req), date: { $gte: from, $lt: to } } },
      { $group: { _id: '$category', rupees: { $sum: '$amount' } } },
      { $sort: { rupees: -1 } },
    ]),
    // Broken stock, at cost
    InventoryStockMove.aggregate([
      { $match: { businessId: bizId(req), reason: 'damaged', undoneAt: null, createdAt: { $gte: from, $lt: to } } },
      { $sort: { createdAt: 1 } },
      { $group: { _id: { id: '$productId', unit: '$unit' }, name: { $last: '$name' }, qty: { $sum: { $multiply: ['$delta', -1] } }, lossPaise: { $sum: { $ifNull: ['$lossPaise', 0] } }, costKnown: { $min: { $cond: [{ $eq: [{ $ifNull: ['$lossPaise', null] }, null] }, 0, 1] } } } },
      { $sort: { lossPaise: -1, qty: -1 } },
    ]),
  ]);
  const expensesPaise = Math.round(expenses.reduce((s, x) => s + x.rupees, 0) * 100);
  const damagedPaise = damaged.reduce((s, x) => s + x.lossPaise, 0);
  // Fill missing days so the chart has a bar for each day.
  const byDay = [];
  const seen = new Map(days.map((d) => [d._id, d]));
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }); // made once: ten years is 3,660 days
  for (let t = from.getTime(); t < to.getTime(); t += DAY) {
    const key = fmt.format(t);
    if (byDay.length && byDay[byDay.length - 1].day === key) continue;
    byDay.push({ day: key, paise: Math.round(seen.get(key)?.paise ?? 0), count: seen.get(key)?.count ?? 0 });
  }
  res.json({
    from, to,
    ...summary,
    averageBillPaise: summary.billCount ? Math.round(summary.salesPaise / summary.billCount) : 0,
    expensesPaise,
    expensesByCategory: expenses.map((x) => ({ category: x._id, paise: Math.round(x.rupees * 100) })),
    // Broken stock: part of the loss in net profit
    damagedPaise,
    damagedItems: damaged.slice(0, 20).map((x) => ({ key: String(x._id.id), name: x.name, unit: x._id.unit || 'pcs', qty: roundQty(x.qty), lossPaise: x.costKnown ? x.lossPaise : null })),
    netProfitPaise: summary.grossProfitPaise - damagedPaise - expensesPaise,
    collectedPaise: collected[0]?.paise ?? 0,
    byDay,
    topProducts: top.map((p) => ({
      key: p._id.key, name: p.name, unit: p.unit || 'pcs', qty: roundQty(p.qty), salesPaise: Math.round(p.paise),
      profitPaise: p.costKnown ? Math.round(p.paise - p.cost) : null,
    })),
  });
}));

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
};
const csv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
const amt = (p) => (p / 100).toFixed(2);
// 98765 43210 for Indian numbers (a leading + would make Excel read a formula)
const csvPhone = (d) => (!d ? '' : d.length === 12 && d.startsWith('91') ? `${d.slice(2, 7)} ${d.slice(7)}` : d);

// Bills for the accountant (opens in Excel): one row per bill, or one row per item with ?items=1.
const MAX_CSV_BILLS = 50_000;
billingRoutes.get('/reports/bills.csv', wrap(async (req, res) => {
  const { from, to, zone } = parseRange(req);
  const bills = await InventoryBill.find({ businessId: bizId(req), soldAt: { $gte: from, $lt: to } }).sort({ soldAt: 1 }).limit(MAX_CSV_BILLS + 1);
  if (bills.length > MAX_CSV_BILLS) throw bad(400, 'That is more than 50,000 bills. Pick a shorter period for the Excel file.');
  await withDues(bills);
  const date = (d) => new Date(d).toLocaleString('en-IN', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
  let rows;
  if (req.query.items === '1') {
    rows = [['Bill no', 'Date', 'Item', 'Barcode', 'Qty', 'Unit', 'Price', 'Amount', 'Returned qty', 'Cost price', 'Status']];
    for (const b of bills) {
      for (const l of b.items) {
        rows.push([b.billNo || b.number, date(b.soldAt || b.createdAt), l.packName ? `${l.name} (${l.packName} of ${l.packSize})` : l.name, l.barcode, l.qty, l.packName || l.unit || 'pcs', amt(l.pricePaise), amt(l.totalPaise), l.returnedQty || 0, l.costPaise != null ? amt(l.costPaise) : '', b.cancelledAt ? 'Cancelled' : 'OK']);
      }
    }
  } else {
    rows = [['Bill no', 'Date', 'Customer', 'Phone', 'Items', 'Subtotal', 'Discount', 'Total', 'Returned', 'Payment', 'Paid now', 'Still due', 'Status']];
    for (const b of bills) {
      rows.push([
        b.billNo || b.number, date(b.soldAt || b.createdAt), b.customerName, csvPhone(b.customerPhone), b.items.length,
        amt(b.subtotalPaise), amt(b.discountPaise), amt(b.totalPaise), amt(b.returnedPaise || 0), paymentLabel(b.paymentMode),
        amt(b.paidPaise ?? b.totalPaise), amt(billDue(b)), b.cancelledAt ? 'Cancelled' : 'OK',
      ]);
    }
  }
  const name = `qevion-${req.query.items === '1' ? 'items' : 'bills'}-${dayKey(from, zone)}-to-${dayKey(new Date(to.getTime() - 1), zone)}.csv`;
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="${name}"`).send(csv(rows));
}));

// Expenses, kept in the same list the Quivom web app uses (amounts in rupees there).
billingRoutes.get('/expenses', wrap(async (req, res) => {
  const { from, to } = parseRange(req);
  const rows = await Expense.find({ businessId: bizId(req), date: { $gte: from, $lt: to } }).sort({ date: -1 }).limit(500);
  res.json({ items: rows.map((x) => ({ id: String(x._id), amountPaise: Math.round(x.amount * 100), category: x.category, label: x.label ?? null, note: x.note ?? null, date: x.date })) });
}));

// ---------------------------------------------------------------- offline sync

// Everything the phone keeps for working offline, changed since `since` (or all of it):
// products, customers, what was deleted, and the shop settings. Bills go up through POST /bills.
billingRoutes.get('/sync', wrap(async (req, res) => {
  const serverTime = new Date();
  const since = req.query.since ? new Date(String(req.query.since)) : null;
  const changed = since && !Number.isNaN(since.getTime()) ? { updatedAt: { $gt: new Date(since.getTime() - 2000) } } : {};
  const LIMIT = 20_000;
  const [products, customers, gone, settings] = await Promise.all([
    InventoryProduct.find({ businessId: bizId(req), ...changed }).limit(LIMIT)
      .select(LIST_SELECT).lean(),
    InventoryCustomer.find({ businessId: bizId(req), ...changed }).limit(LIMIT).lean(),
    since ? InventoryTombstone.find({ businessId: bizId(req), at: { $gt: new Date(since.getTime() - 2000) } }).lean() : [],
    shopSettings(req),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    serverTime,
    full: !since,
    products: products.map(serializeListItem),
    customers: customers.map((c) => serializeCustomer(req, c, null)),
    deleted: {
      products: gone.filter((g) => g.kind === 'product').map((g) => String(g.refId)),
      customers: gone.filter((g) => g.kind === 'customer').map((g) => String(g.refId)),
    },
    settings: serializeSettings(req, settings),
    truncated: products.length >= LIMIT || customers.length >= LIMIT,
  });
}));

// ---------------------------------------------------------------- WhatsApp offers

/** The advertised product's lines in the message; undefined for an offer without a product. */
const promoProduct = (req, p) => (p.ad ? adText(p.ad, offerUrl(req, p), tz(req)) : undefined);

const recipient = (req, c, message, product) => ({
  customerId: String(c._id),
  name: c.name ?? null,
  phone: c.phone,
  phoneDisplay: prettyPhone(c.phone),
  whatsappUrl: waLink(c.phone, promoMessage(message, { name: c.name, shopName: req.business.name, product })),
});

function serializePromotion(req, p) {
  return {
    id: String(p._id),
    message: p.message,
    audience: p.audience || 'all',
    audienceCount: p.audienceCount,
    sentCount: p.sentTo.length,
    createdAt: p.createdAt,
    product: serializeAd(p.ad, p.ad && offerUrl(req, p)),
  };
}

// Who an offer can go to. Only customers who said yes to offers, ever.
async function audienceIds(req, audience) {
  const base = { businessId: bizId(req), promoOptIn: true };
  if (audience === 'inactive30') {
    return (await InventoryCustomer.find({ ...base, lastBillAt: { $lt: new Date(Date.now() - 30 * DAY) } }, '_id').limit(5000)).map((c) => c._id);
  }
  if (audience === 'top') {
    const rows = await InventoryBill.aggregate([
      { $match: { businessId: bizId(req), cancelledAt: null, customerId: { $ne: null }, soldAt: { $gte: new Date(Date.now() - 90 * DAY) } } },
      { $group: { _id: '$customerId', paise: { $sum: NET } } },
      { $sort: { paise: -1 } },
      { $limit: 200 },
    ]);
    const opted = new Set((await InventoryCustomer.find({ ...base, _id: { $in: rows.map((r) => r._id) } }, '_id')).map((c) => String(c._id)));
    return rows.filter((r) => opted.has(String(r._id))).slice(0, 20).map((r) => r._id);
  }
  return (await InventoryCustomer.find(base, '_id').limit(5000)).map((c) => c._id);
}

billingRoutes.get('/promotions', wrap(async (req, res) => {
  const [rows, all, inactive30, top] = await Promise.all([
    InventoryPromotion.find({ businessId: bizId(req) }).sort({ createdAt: -1 }).limit(30),
    audienceIds(req, 'all'),
    audienceIds(req, 'inactive30'),
    audienceIds(req, 'top'),
  ]);
  res.json({ items: rows.map((p) => serializePromotion(req, p)), audience: all.length, audiences: { all: all.length, inactive30: inactive30.length, top: top.length } });
}));

// Body: { message, audience?: all | inactive30 | top, product?: { productId, offerPriceRupees?, details?, validTill?, photos? } }.
billingRoutes.post('/promotions', wrap(async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) throw bad(400, 'Write the offer message');
  if (message.length > 1000) throw bad(400, 'Message is too long (max 1000 characters)');
  const audience = req.body?.audience ?? 'all';
  if (!AUDIENCES.includes(audience)) throw bad(400, `audience must be one of ${AUDIENCES.join(', ')}`);
  const wanted = req.body?.product;
  const found = wanted && typeof wanted === 'object' ? await readAd(wanted, { businessId: bizId(req), timeZone: tz(req) }) : null;
  const ids = await audienceIds(req, audience);
  if (!ids.length) {
    throw bad(400, audience === 'all'
      ? 'No customer has agreed to get offers yet. Ask them at billing and tick "Send offers on WhatsApp".'
      : 'No customer who agreed to offers fits this group yet.');
  }
  const ad = found && { ...found.ad, photos: await adPhotos(found.photos, bizId(req)) };
  const promotion = await InventoryPromotion.create({
    businessId: bizId(req), createdBy: req.userId, message, audience, audienceIds: ids, audienceCount: ids.length,
    ...(ad ? { ad, shareToken: crypto.randomBytes(12).toString('base64url') } : {}),
  });
  res.status(201).json({ promotion: serializePromotion(req, promotion) });
}));

const findPromotion = (req) => (validId(req.params.id) ? InventoryPromotion.findOne({ _id: req.params.id, businessId: bizId(req) }) : null);

// The promotion with its send list: still-opted-in customers it was for, the ones not sent yet first.
billingRoutes.get('/promotions/:id', wrap(async (req, res) => {
  const promotion = await findPromotion(req);
  if (!promotion) return res.status(404).json({ error: 'Offer not found' });
  const sent = new Set(promotion.sentTo.map(String));
  const scope = promotion.audienceIds?.length ? { _id: { $in: promotion.audienceIds } } : {};
  const customers = await InventoryCustomer.find({ businessId: bizId(req), promoOptIn: true, ...scope }).sort({ name: 1 }).limit(5000);
  const product = promoProduct(req, promotion);
  const recipients = customers
    .map((c) => ({ ...recipient(req, c, promotion.message, product), sent: sent.has(String(c._id)) }))
    .sort((a, b) => Number(a.sent) - Number(b.sent));
  res.json({
    promotion: serializePromotion(req, promotion),
    preview: promoMessage(promotion.message, { name: 'Ravi', shopName: req.business.name, product }),
    recipients,
  });
}));

billingRoutes.post('/promotions/:id/sent', wrap(async (req, res) => {
  const customerId = req.body?.customerId;
  if (!validId(customerId)) throw bad(400, 'customerId is required');
  const customer = await InventoryCustomer.findOne({ _id: customerId, businessId: bizId(req) });
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const promotion = await InventoryPromotion.findOneAndUpdate(
    { _id: validId(req.params.id) ? req.params.id : null, businessId: bizId(req) },
    { $addToSet: { sentTo: customer._id } },
    { new: true },
  );
  if (!promotion) return res.status(404).json({ error: 'Offer not found' });
  customer.lastPromoAt = new Date();
  await customer.save();
  res.json({ promotion: serializePromotion(req, promotion) });
}));

// ---------------------------------------------------------------- account deletion request

// Play Store rule: people can ask, from inside the app, for their account and data to be deleted.
billingRoutes.post('/account-deletion', wrap(async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : undefined;
  const open = await AccountDeletionRequest.findOne({ userId: req.userId, doneAt: null });
  if (!open) await AccountDeletionRequest.create({ userId: req.userId, reason });
  res.json({ ok: true, message: 'We got your request. Your account and data will be deleted within 7 days, and we will confirm on WhatsApp.' });
}));

// ---------------------------------------------------------------- public pages

const BILL_CSS = `
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0;background:#F2F4F6;color:#191C1E;line-height:1.45}
  main{max-width:480px;margin:0 auto;padding:20px 14px 40px}
  .slip{background:#fff;border:1px solid #E0E3E5;border-radius:14px;padding:22px 18px}
  h1{font-size:1.35rem;margin:0;color:#00244C}
  h2{font-size:1.05rem;margin:20px 0 6px;color:#00244C}
  .muted{color:#545F72;font-size:.9rem;margin:2px 0}
  .meta{display:flex;justify-content:space-between;gap:8px;margin:16px 0 10px;padding-top:14px;border-top:1px dashed #C3C6D1;font-size:.92rem}
  table{width:100%;border-collapse:collapse;font-size:.95rem}
  th{text-align:left;font-weight:600;color:#545F72;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;padding:8px 0;border-bottom:1px solid #E0E3E5}
  td{padding:9px 0;border-bottom:1px solid #F2F4F6;vertical-align:top}
  .r{text-align:right;white-space:nowrap}
  .sum td{border:0;padding:4px 0}
  .total td{font-size:1.15rem;font-weight:700;color:#00244C;padding-top:10px;border-top:1px dashed #C3C6D1}
  .due td{font-weight:700;color:#7A4A00}
  .void{background:#FFDAD6;color:#93000A;border-radius:8px;padding:8px 12px;margin:12px 0 0;font-weight:600;text-align:center}
  .pay{display:block;margin:16px 0 0;background:#0B3A6E;color:#fff;text-align:center;text-decoration:none;font-weight:600;padding:12px;border-radius:8px}
  p,li{font-size:.95rem}
  footer{margin-top:18px;text-align:center;font-size:.8rem;color:#737780}
`;

export const billPages = Router();

const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${e(title)}</title><style>${BILL_CSS}</style></head><body><main>${body}</main></body></html>`;

/** A shared bill as invoice.js and billPdf.js take it: [shop, bill, options]. Null when the link isn't active. */
async function sharedBill(token) {
  const bill = /^[\w-]{10,40}$/.test(token) ? await InventoryBill.findOne({ shareToken: token }) : null;
  const biz = bill && await Business.findById(bill.businessId);
  if (!bill || !biz || biz.status === 'suspended' || !biz.addons?.shopInventory) return null;
  const settings = await InventoryShop.findOne({ businessId: biz._id }).lean() || {};
  const due = billDue(await withDues(bill));
  const number = String(bill.billNo || bill.number);
  const upi = due > 0 ? upiLink({ upiId: settings.upiId, payee: biz.name, amountPaise: due, note: `Bill ${number}` }) : null;
  const by = !bill.cashierName && bill.createdBy ? await User.findById(bill.createdBy).select('name').lean() : null;
  return [
    {
      kind: shopKindOf(biz),
      name: biz.name,
      address: settings.address || biz.storePage?.address,
      phone: settings.phone || biz.storePage?.phone || biz.storePage?.whatsapp,
      gstin: settings.gstin,
      licenceNo: settings.licenceNo,
      footer: settings.billFooter,
    },
    {
      billNo: number,
      soldAt: bill.soldAt || bill.createdAt,
      timeZone: biz.timezone || 'Asia/Kolkata',
      byName: bill.cashierName || by?.name?.split(' ')[0] || null,
      orderType: bill.orderType || null,
      tableNo: bill.tableNo || null,
      customerName: bill.customerName,
      customerPhone: bill.customerPhone ? prettyPhone(bill.customerPhone) : null,
      items: bill.items.map((l) => ({
        name: l.name,
        detail: l.detail,
        extra: l.batches?.length ? lineBatchLabel(l) : '',
        qty: l.qty,
        qtyLabel: l.packName ? `${l.qty} ${l.packName}` : l.unit && l.unit !== 'pcs' ? `${l.qty} ${l.unit}` : String(l.qty),
        unitLabel: l.unit && l.unit !== 'pcs' && !l.packName ? l.unit : null,
        pricePaise: l.pricePaise,
        totalPaise: l.totalPaise,
        returnedQty: l.returnedQty || 0,
        returnedLabel: l.returnedQty ? lineQtyLabel(l, l.returnedQty) : null,
        gstRate: l.gstRate,
        hsn: l.hsn,
        mrpPaise: l.mrpPaise,
      })),
      subtotalPaise: bill.subtotalPaise,
      discountPaise: bill.discountPaise,
      totalPaise: bill.totalPaise,
      returnedPaise: bill.returnedPaise || 0,
      paidPaise: (bill.paidPaise ?? bill.totalPaise) + billPaidLater(bill),
      duePaise: due,
      paymentMode: bill.paymentMode,
      paymentLabel: paymentLabel(bill.paymentMode),
      cancelled: !!bill.cancelledAt,
    },
    { paper: 'screen', payUrl: upi, payLabel: `Pay ${rupees(due)} by UPI` },
  ];
}

const billGone = (res) => res.status(404).type('html').send(page('Bill not available', '<div class="slip"><h1>Bill not available</h1><p class="muted">This bill link isn\'t active any more.</p></div>'));

// The same bill as a PDF file to keep. A bill the PDF font can't draw (a Hindi name) opens as the web page.
billPages.get(['/bill/:token.pdf', '/api/bill/:token.pdf'], wrap(async (req, res) => {
  const found = await sharedBill(String(req.params.token));
  res.set('Cache-Control', 'no-store');
  if (!found) return billGone(res);
  const [shop, bill] = found;
  if (!canMakeBillPdf(shop, bill)) return res.redirect(302, `${publicBase(req)}/api/bill/${req.params.token}`);
  res.set({ 'Content-Type': 'application/pdf', 'X-Robots-Tag': 'noindex', 'Content-Disposition': `inline; filename="Bill-${bill.billNo.replace(/[^\w.-]+/g, '-')}.pdf"` });
  billPdf(...found).pipe(res);
}));

billPages.get(['/bill/:token', '/api/bill/:token'], wrap(async (req, res) => {
  const found = await sharedBill(String(req.params.token));
  res.set('Cache-Control', 'no-store');
  if (!found) return billGone(res);
  res.type('html').send(invoiceHtml(...found));
}));

// A product ad from a WhatsApp offer (see offers.js). Shows only what the shop put in the ad.
billPages.get(['/offer/:token', '/api/offer/:token'], wrap(async (req, res) => {
  const token = String(req.params.token);
  const promotion = /^[\w-]{10,40}$/.test(token) ? await InventoryPromotion.findOne({ shareToken: token }).lean() : null;
  const biz = promotion?.ad && await Business.findById(promotion.businessId);
  res.set('Cache-Control', 'no-store');
  if (!biz || biz.status === 'suspended' || !biz.addons?.shopInventory) return res.status(404).type('html').send(offerGoneHtml());
  const settings = await InventoryShop.findOne({ businessId: biz._id }).lean() || {};
  res.type('html').send(offerHtml(promotion.ad, {
    name: biz.name,
    address: settings.address || biz.storePage?.address,
    phone: settings.phone || biz.storePage?.whatsapp || biz.storePage?.phone,
  }, { url: offerUrl(req, promotion), timeZone: biz.timezone || 'Asia/Kolkata' }));
}));

// The Play Store needs a privacy policy and a way to ask for deletion, both at a public URL.
billPages.get(['/qevion/privacy', '/api/qevion/privacy'], (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600').type('html').send(page('Quivom privacy policy', `<div class="slip">
<h1>Quivom privacy policy</h1>
<p class="muted">This is the short version for shops that use the Quivom app. The <a href="https://quivom.com/privacy">full privacy policy</a> covers everything in Quivom. Last updated 26 December 2026.</p>
<h2>What we keep</h2>
<ul>
<li>Your shop account: name, phone number and the shops you run.</li>
<li>What you enter: products, prices, stock, bills, expenses, and your customers' names and WhatsApp numbers.</li>
<li>Product photos you take. The camera is used only to scan barcodes and take product photos; nothing is recorded in the background.</li>
</ul>
<h2>How it is used</h2>
<p>Only to run the app for your shop: billing, stock, reports and the WhatsApp messages you choose to send. We do not sell data or show ads. Bills and offers go out from your own WhatsApp, only when you press send.</p>
<h2>Your customers</h2>
<p>A customer's number is saved when you bill them. Offers go only to customers who agreed. When a customer asks to stop them, turn offers off on their page or delete them.</p>
<h2>Where it is stored</h2>
<p>On Quivom's servers in a managed database, over encrypted connections. A copy is kept on your phone so billing works without internet.</p>
<h2>Deleting your data</h2>
<p>In the app: More → Delete my account. Or see <a href="delete-account">how to delete your account</a>. We delete it within 7 days.</p>
<h2>Contact</h2>
<p>Quivom support, on WhatsApp from the app's Help.</p>
</div>`));
});

billPages.get(['/qevion/delete-account', '/api/qevion/delete-account'], (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600').type('html').send(page('Delete your Quivom account', `<div class="slip">
<h1>Delete your Quivom account</h1>
<p>If you run a shop, open Quivom, go to <strong>More → Delete my account</strong> and send the request. Or message Quivom support on WhatsApp from the app's Help with your registered phone number.</p>
<p>Within 7 days we delete your account and your shops' data: products, stock, bills, customers and photos. Bills you already sent stay on your customers' phones. We confirm on WhatsApp when it is done.</p>
<p class="muted">Records the law makes us keep, such as payments you made to Quivom, are kept for as long as the law requires and then deleted.</p>
</div>`));
});
