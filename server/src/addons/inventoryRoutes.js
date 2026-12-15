// Shop inventory add-on: the QEVION phone app (QEVION/). Mounted at
// /api/businesses/:bizId/inventory, after resolveBizParam, so the owner's usual login, staff
// access levels, pause and view-only mode all apply. Products belong to the business.
import { Router } from 'express';
import mongoose from 'mongoose';
import { InventoryProduct, InventoryStockMove, InventoryTombstone, UNITS } from './models.js';
import { escapeRegex, listItem, logStock, roundQty } from './stock.js';
import { barcodeVariants, lookupPublicBarcode, normalizeBarcode } from './barcode.js';
import { createPresignedUpload, deleteStoredPhotos, finalizeStoredPhoto, publicUrlFor } from './r2.js';
import { bad, requireAddon, wrap } from './common.js';
import { billingRoutes } from './billingRoutes.js';

const PROJECT = 'qevion'; // this add-on's R2 bucket (see r2.js)
const MAX_PAISE = 1_000_000_000; // ₹1 crore

export const inventoryRoutes = Router({ mergeParams: true });
inventoryRoutes.use(requireAddon('shopInventory'));

const bizId = (req) => req.business._id;
const photoOwner = (req) => ({ project: PROJECT, businessId: String(bizId(req)) });

export function serializeInventoryProduct(p) {
  return {
    id: String(p._id),
    name: p.name,
    barcode: p.barcode,
    pricePaise: p.pricePaise,
    priceRupees: p.pricePaise / 100,
    costPaise: p.costPaise ?? null,
    unit: p.unit || 'pcs',
    stockQty: p.stockQty,
    reorderLevel: p.reorderLevel || 0,
    brand: p.brand ?? null,
    category: p.category ?? null,
    sku: p.sku ?? null,
    color: p.color ?? null,
    notes: p.notes ?? null,
    imageUrl: p.imageUrl ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function checkQty(qty, unit, field, { allowZero = true } = {}) {
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0 || (!allowZero && qty === 0)) throw bad(400, `${field} must be a number, ${allowZero ? '0' : 'above 0'} or more`);
  if ((unit || 'pcs') === 'pcs' && !Number.isInteger(qty)) throw bad(400, `${field} must be a whole number`);
  if (qty > 1_000_000) throw bad(400, `${field} is too large`);
  return roundQty(qty);
}

// Optional text: '' or null clears it, undefined leaves it alone.
function optText(value, field, max = 200) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw bad(400, `${field} must be text`);
  const clean = value.trim();
  if (clean.length > max) throw bad(400, `${field} is too long (max ${max} characters)`);
  return clean || null;
}

// The app sends { imageUrl } (a public URL it got from /uploads/presign) or { imageKey }.
// Only photos this business uploaded are accepted; '' / null removes the photo.
async function resolveImage(req, { imageUrl, imageKey }) {
  const url = typeof imageUrl === 'string' ? imageUrl.trim() : imageUrl;
  const key = typeof imageKey === 'string' ? imageKey.trim().replace(/^\//, '') : imageKey;
  if (url === undefined && key === undefined) return undefined;
  if (typeof url === 'string' && url.toLowerCase().startsWith('data:')) {
    throw bad(400, 'data: image URLs are not allowed — upload the photo first');
  }
  if (!url && !key) return null;
  const businessId = String(bizId(req));
  const photoUrl = url || (key.includes('..') ? '' : publicUrlFor(PROJECT, key));
  try {
    // Over 1 MB? It is compressed here, and the product gets the smaller copy's URL.
    return await finalizeStoredPhoto(photoUrl, { project: PROJECT, businessId });
  } catch (err) {
    if (err.status === 400 && /uploaded for this shop/.test(err.message)) {
      throw bad(400, 'imageUrl must be a photo uploaded for this shop (POST /uploads/presign first)');
    }
    throw err;
  }
}

// Validates a create (partial = false) or edit (partial = true) body into model fields.
async function productFields(req, partial) {
  const b = req.body ?? {};
  const out = {};

  if (b.name !== undefined || !partial) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name) throw bad(400, 'Name is required');
    if (name.length > 200) throw bad(400, 'Name is too long (max 200 characters)');
    out.name = name;
  }
  if (b.barcode !== undefined || !partial) {
    const raw = typeof b.barcode === 'string' ? b.barcode.trim() : '';
    if (raw.length < 4) throw bad(400, 'Barcode is required');
    if (!/^[0-9A-Za-z-]+$/.test(raw)) throw bad(400, 'Barcode must be letters, numbers, or dashes');
    const barcode = normalizeBarcode(raw);
    if (!barcode) throw bad(400, 'Barcode must be 8–14 digits');
    out.barcode = barcode;
  }
  if (b.priceRupees !== undefined || !partial) {
    const rupees = b.priceRupees;
    if (typeof rupees !== 'number' || !Number.isFinite(rupees) || rupees < 0) throw bad(400, 'Enter a valid sell price in ₹');
    const paise = Math.round(rupees * 100);
    if (paise > MAX_PAISE) throw bad(400, 'Price must be ₹1 crore or less');
    out.pricePaise = paise;
  }
  if (b.costRupees !== undefined) {
    if (b.costRupees === null || b.costRupees === '') out.costPaise = null;
    else {
      if (typeof b.costRupees !== 'number' || !Number.isFinite(b.costRupees) || b.costRupees < 0) throw bad(400, 'Enter a valid cost price in ₹');
      out.costPaise = Math.round(b.costRupees * 100);
      if (out.costPaise > MAX_PAISE) throw bad(400, 'Cost must be ₹1 crore or less');
    }
  }
  if (b.unit !== undefined) {
    if (!UNITS.includes(b.unit)) throw bad(400, `unit must be one of ${UNITS.join(', ')}`);
    out.unit = b.unit;
  }
  const unit = out.unit ?? (partial ? req.productUnit : 'pcs');
  if (b.stockQty !== undefined || !partial) out.stockQty = checkQty(b.stockQty ?? 0, unit, 'Stock');
  if (b.reorderLevel !== undefined) out.reorderLevel = checkQty(b.reorderLevel ?? 0, unit, 'Reorder level');
  for (const field of ['brand', 'category', 'sku', 'color']) {
    const v = optText(b[field], field);
    if (v !== undefined) out[field] = v;
  }
  const notes = optText(b.notes, 'notes', 2000);
  if (notes !== undefined) out.notes = notes;
  const imageUrl = await resolveImage(req, b);
  if (imageUrl !== undefined) out.imageUrl = imageUrl;
  return out;
}

const duplicate = (err) => err?.code === 11000;
const DUPLICATE = 'A product with this barcode already exists';

// Cursor = base64url("<createdAt ISO>|<id>") of the last row: stable while rows are added.
const encodeCursor = (p) => Buffer.from(`${p.createdAt.toISOString()}|${p._id}`, 'utf8').toString('base64url');
function decodeCursor(cursor) {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(iso);
  if (!iso || Number.isNaN(createdAt.getTime()) || !mongoose.isValidObjectId(id)) return null;
  return { createdAt, id: new mongoose.Types.ObjectId(id) };
}

const findMine = (req) => (mongoose.isValidObjectId(req.params.id)
  ? InventoryProduct.findOne({ _id: req.params.id, businessId: bizId(req) })
  : null);

// Photos go straight from the phone to R2 with a presigned PUT.
inventoryRoutes.post('/uploads/presign', wrap(async (req, res) => {
  const contentType = String(req.body?.contentType ?? '').trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    return res.status(400).json({ error: 'contentType must be image/jpeg, image/png, or image/webp' });
  }
  const { key, uploadUrl, publicUrl } = await createPresignedUpload({ project: PROJECT, businessId: String(bizId(req)), contentType });
  res.json({ uploadUrl, key, publicUrl, expiresIn: Number(process.env.PRESIGN_TTL_SECONDS) || 300 });
}));

// The catalog: newest first. q searches name, brand, SKU and barcode across the whole shop;
// filter=low (at or under the reorder level) or out (no stock); category narrows it.
inventoryRoutes.get('/products', wrap(async (req, res) => {
  const limit = req.query.limit === undefined ? 30 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return res.status(400).json({ error: 'Invalid list query' });
  const cursor = req.query.cursor ? decodeCursor(String(req.query.cursor)) : null;
  if (req.query.cursor && !cursor) return res.status(400).json({ error: 'Invalid cursor' });

  const and = [{ businessId: bizId(req) }];
  const q = String(req.query.q ?? '').trim().slice(0, 60);
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const digits = q.replace(/\D/g, '');
    and.push({ $or: [{ name: rx }, { brand: rx }, { sku: rx }, { category: rx }, ...(digits.length >= 4 ? [{ barcode: { $regex: digits } }] : [])] });
  }
  if (req.query.filter === 'out') and.push({ stockQty: { $lte: 0 } });
  else if (req.query.filter === 'low') and.push({ reorderLevel: { $gt: 0 } }, { $expr: { $lte: ['$stockQty', '$reorderLevel'] } });
  if (req.query.category) and.push({ category: String(req.query.category) });
  if (cursor) and.push({ $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }] });

  const rows = await InventoryProduct.find({ $and: and })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select('name barcode pricePaise costPaise unit stockQty reorderLevel brand category imageUrl createdAt updatedAt');

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  res.set('Cache-Control', 'no-store'); // stock changes with every sale
  res.json({ items: page.map(listItem), nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null });
}));

// Counts for the Stock tab's chips, and the shop's categories.
inventoryRoutes.get('/products-summary', wrap(async (req, res) => {
  const [row] = await InventoryProduct.aggregate([
    { $match: { businessId: bizId(req) } },
    { $group: {
      _id: null,
      all: { $sum: 1 },
      out: { $sum: { $cond: [{ $lte: ['$stockQty', 0] }, 1, 0] } },
      low: { $sum: { $cond: [{ $and: [{ $gt: ['$reorderLevel', 0] }, { $lte: ['$stockQty', '$reorderLevel'] }] }, 1, 0] } },
      stockValuePaise: { $sum: { $multiply: ['$stockQty', { $ifNull: ['$costPaise', '$pricePaise'] }] } },
      categories: { $addToSet: '$category' },
    } },
  ]);
  res.json({
    all: row?.all ?? 0,
    low: row?.low ?? 0,
    out: row?.out ?? 0,
    stockValuePaise: Math.round(row?.stockValuePaise ?? 0),
    categories: (row?.categories ?? []).filter(Boolean).sort((a, b) => a.localeCompare(b)),
  });
}));

inventoryRoutes.post('/products', wrap(async (req, res) => {
  const fields = await productFields(req, false);
  try {
    const product = await InventoryProduct.create({ ...fields, businessId: bizId(req), createdBy: req.userId });
    await logStock(req, [{ productId: product._id, delta: product.stockQty, after: product.stockQty, reason: 'opening' }]);
    res.status(201).json({ product: serializeInventoryProduct(product) });
  } catch (err) {
    if (duplicate(err)) throw bad(409, DUPLICATE);
    throw err;
  }
}));

inventoryRoutes.get('/products/by-barcode/:barcode', wrap(async (req, res) => {
  const variants = barcodeVariants(req.params.barcode);
  if (!variants.length) return res.status(400).json({ error: 'Enter a valid product barcode' });
  const product = await InventoryProduct.findOne({ businessId: bizId(req), barcode: { $in: variants } });
  if (!product) return res.status(404).json({ error: 'Product not found', barcode: normalizeBarcode(req.params.barcode) });
  res.json({ product: serializeInventoryProduct(product) });
}));

inventoryRoutes.get('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: serializeInventoryProduct(product) });
}));

inventoryRoutes.patch('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  req.productUnit = product.unit;
  const fields = await productFields(req, true);
  const oldImage = product.imageUrl;
  const oldStock = product.stockQty;
  product.set(fields);
  try {
    await product.save();
  } catch (err) {
    if (duplicate(err)) throw bad(409, DUPLICATE);
    throw err;
  }
  if (product.stockQty !== oldStock) {
    await logStock(req, [{ productId: product._id, delta: roundQty(product.stockQty - oldStock), after: product.stockQty, reason: 'correction', note: 'Edited' }]);
  }
  if (oldImage && oldImage !== product.imageUrl) await deleteStoredPhotos([oldImage], photoOwner(req));
  res.json({ product: serializeInventoryProduct(product) });
}));

inventoryRoutes.delete('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  await product.deleteOne();
  await InventoryTombstone.create({ businessId: bizId(req), kind: 'product', refId: product._id });
  await InventoryStockMove.deleteMany({ productId: product._id });
  if (product.imageUrl) await deleteStoredPhotos([product.imageUrl], photoOwner(req));
  res.json({ ok: true });
}));

// { delta: +n | -n, reason?: 'stock_in' | 'correction', note? }. Atomic: two phones
// adjusting at once can't push stock below 0.
inventoryRoutes.post('/products/:id/stock', wrap(async (req, res) => {
  const delta = req.body?.delta;
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return res.status(400).json({ error: 'delta must be a number other than 0' });
  const reason = req.body?.reason === 'stock_in' ? 'stock_in' : 'correction';
  const note = optText(req.body?.note, 'note') ?? undefined;
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Product not found' });
  const current = await InventoryProduct.findOne({ _id: req.params.id, businessId: bizId(req) }, 'unit');
  if (!current) return res.status(404).json({ error: 'Product not found' });
  if (current.unit === 'pcs' && !Number.isInteger(delta)) return res.status(400).json({ error: 'This product is counted in pieces: use a whole number' });
  const product = await InventoryProduct.findOneAndUpdate(
    { _id: req.params.id, businessId: bizId(req), stockQty: { $gte: -delta } },
    [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', delta] }, 3] }, updatedAt: '$$NOW' } }],
    { new: true },
  );
  if (!product) return res.status(400).json({ error: 'Stock cannot go below 0' });
  await logStock(req, [{ productId: product._id, delta: roundQty(delta), after: product.stockQty, reason, note }]);
  res.json({ product: serializeInventoryProduct(product) });
}));

// Goods arriving: { items: [{ productId, qty, costRupees? }], supplier?, supplierBill? }.
inventoryRoutes.post('/stock-in', wrap(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) throw bad(400, 'Add at least one item');
  if (items.length > 200) throw bad(400, 'Up to 200 items at a time');
  const supplier = optText(req.body?.supplier, 'supplier', 80);
  const supplierBill = optText(req.body?.supplierBill, 'supplier bill', 40);
  const note = [supplier, supplierBill && `bill ${supplierBill}`].filter(Boolean).join(' · ') || undefined;
  const ids = items.map((i) => i?.productId).filter((id) => mongoose.isValidObjectId(id));
  if (ids.length !== items.length) throw bad(400, 'Every item needs a product');
  const products = await InventoryProduct.find({ _id: { $in: ids }, businessId: bizId(req) }, 'unit');
  const unitOf = new Map(products.map((p) => [String(p._id), p.unit]));
  const plan = items.map((i) => {
    const unit = unitOf.get(String(i.productId));
    if (!unit) throw bad(404, 'A product in this list was deleted');
    const qty = checkQty(i.qty, unit, 'Quantity', { allowZero: false });
    let costPaise;
    if (i.costRupees != null && i.costRupees !== '') {
      if (typeof i.costRupees !== 'number' || !(i.costRupees >= 0)) throw bad(400, 'Enter a valid cost price in ₹');
      costPaise = Math.round(i.costRupees * 100);
    }
    return { id: i.productId, qty, costPaise };
  });
  const updated = [];
  for (const p of plan) {
    const product = await InventoryProduct.findOneAndUpdate(
      { _id: p.id, businessId: bizId(req) },
      [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', p.qty] }, 3] }, updatedAt: '$$NOW', ...(p.costPaise != null ? { costPaise: p.costPaise } : {}) } }],
      { new: true },
    );
    if (product) updated.push({ product, qty: p.qty });
  }
  await logStock(req, updated.map(({ product, qty }) => ({ productId: product._id, delta: qty, after: product.stockQty, reason: 'stock_in', note })));
  res.json({ items: updated.map(({ product }) => listItem(product)), units: roundQty(updated.reduce((s, u) => s + u.qty, 0)) });
}));

// Why the count is what it is: newest first.
inventoryRoutes.get('/products/:id/history', wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Product not found' });
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  const rows = await InventoryStockMove.find({
    productId: req.params.id,
    businessId: bizId(req),
    ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { $lt: before } } : {}),
  }).sort({ createdAt: -1 }).limit(51);
  const page = rows.slice(0, 50);
  res.json({
    items: page.map((m) => ({
      id: String(m._id), delta: m.delta, after: m.after ?? null, reason: m.reason, billId: m.billId ? String(m.billId) : null,
      billNo: m.billNo ?? null, note: m.note ?? null, byName: m.byName ?? null, at: m.createdAt,
    })),
    nextBefore: rows.length > 50 ? page[page.length - 1].createdAt : null,
  });
}));

// Scan result: this shop's product, else a public database suggestion, else nothing.
inventoryRoutes.get('/lookup/barcode/:barcode', wrap(async (req, res) => {
  const barcode = normalizeBarcode(req.params.barcode);
  if (!barcode) return res.status(400).json({ error: 'Enter a valid product barcode (8–14 digits)' });
  const existing = await InventoryProduct.findOne({ businessId: bizId(req), barcode: { $in: barcodeVariants(barcode) } });
  if (existing) return res.json({ match: 'catalog', product: serializeInventoryProduct(existing) });
  const suggestion = await lookupPublicBarcode(barcode);
  if (suggestion) return res.json({ match: 'public', suggestion });
  res.json({ match: 'none', barcode });
}));

// Bills, customers and WhatsApp offers (billingRoutes.js).
inventoryRoutes.use(billingRoutes);
