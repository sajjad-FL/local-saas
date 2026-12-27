// Shop inventory add-on: the QEVION phone app (QEVION/). Mounted at
// /api/businesses/:bizId/inventory, after resolveBizParam, so the owner's usual login, staff
// access levels, pause and view-only mode all apply. Products belong to the business.
import { Router } from 'express';
import mongoose from 'mongoose';
import { InventoryProduct, InventoryStockMove, InventoryTombstone, GST_RATES, MAX_PACKS, PRODUCT_KINDS, UNITS } from './models.js';
import { GOODS, LIST_SELECT, MARK_STOCKED, STOCKED, damageLoss, escapeRegex, listItem, logStock, roundQty, sellFields } from './stock.js';
import { barcodeVariants, lookupPublicBarcode, normalizeBarcode } from './barcode.js';
import { createPresignedUpload, deleteStoredPhotos, finalizeStoredPhoto, publicUrlFor, uploadObject } from './r2.js';
import { bad, requireAddon, wrap } from './common.js';
import { billingRoutes } from './billingRoutes.js';
import { addBatch, changeBatches, cleanBatchNo, isExpired, parseExpiry, sellOrder, takeUnits } from './batches.js';
import { cleanMode, findOrCreateSupplier, recordSupplierBill, recordSupplierReturn, rupeesToPaise as supplierPaise, serializeSupplier, supplierRoutes } from './supplierRoutes.js';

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
    ...sellFields(p),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

// Rupees from the phone to paise; null/'' clears an optional price.
function rupeesToPaise(value, field, { optional = false } = {}) {
  if (optional && (value === null || value === '')) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw bad(400, `Enter a valid ${field} in ₹`);
  const p = Math.round(value * 100);
  if (p > MAX_PAISE) throw bad(400, `${field} must be ₹1 crore or less`);
  return p;
}

// [{ name, size, priceRupees, wholesaleRupees? }]: up to 6 ways to sell more than one at a time.
function parsePacks(list, unit) {
  if (list === null) return [];
  if (!Array.isArray(list)) throw bad(400, 'packs must be a list');
  if (list.length > MAX_PACKS) throw bad(400, `Up to ${MAX_PACKS} pack sizes`);
  const seen = new Set();
  return list.map((k, i) => {
    const name = typeof k?.name === 'string' ? k.name.trim() : '';
    if (!name) throw bad(400, `Pack ${i + 1}: give it a name, like Tray or Box`);
    if (name.length > 40) throw bad(400, `Pack ${i + 1}: name is too long`);
    if (seen.has(name.toLowerCase())) throw bad(400, `Two packs are called ${name}`);
    seen.add(name.toLowerCase());
    const size = checkQty(k.size, unit, `${name}: how many in one`, { allowZero: false });
    return {
      name,
      size,
      pricePaise: rupeesToPaise(k.priceRupees, `${name} price`),
      ...(k.wholesaleRupees != null && k.wholesaleRupees !== '' ? { wholesalePricePaise: rupeesToPaise(k.wholesaleRupees, `${name} wholesale price`) } : {}),
    };
  });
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
  if (b.gstRate !== undefined) {
    if (b.gstRate !== null && !GST_RATES.includes(b.gstRate)) throw bad(400, `GST rate must be one of ${GST_RATES.join(', ')}%`);
    out.gstRate = b.gstRate;
  }
  if (b.hsn !== undefined) {
    const hsn = String(b.hsn ?? '').replace(/\s/g, '');
    if (hsn && !/^\d{4,8}$/.test(hsn)) throw bad(400, 'HSN code is 4 to 8 digits');
    out.hsn = hsn || null;
  }
  if (b.mrpRupees !== undefined) out.mrpPaise = rupeesToPaise(b.mrpRupees, 'MRP', { optional: true });
  if (b.wholesaleRupees !== undefined) out.wholesalePricePaise = rupeesToPaise(b.wholesaleRupees, 'wholesale price', { optional: true });
  if (b.packs !== undefined) out.packs = parsePacks(b.packs, unit);
  if (b.kind !== undefined) {
    if (!PRODUCT_KINDS.includes(b.kind)) throw bad(400, `kind must be ${PRODUCT_KINDS.join(' or ')}`);
    out.kind = b.kind;
  }
  if (b.favorite !== undefined) {
    if (typeof b.favorite !== 'boolean') throw bad(400, 'favorite must be true or false');
    out.favorite = b.favorite;
  }
  if (b.tracksBatches !== undefined) {
    if (typeof b.tracksBatches !== 'boolean') throw bad(400, 'tracksBatches must be true or false');
    out.tracksBatches = b.tracksBatches;
  }
  // A service has no stock: keep the count at 0 so it never shows as out or low.
  if ((out.kind ?? (partial ? req.productKind : 'goods')) === 'service') {
    out.stockQty = 0;
    out.reorderLevel = 0;
  }
  if (b.kgPriceRupees !== undefined) out.kgPricePaise = rupeesToPaise(b.kgPriceRupees, 'price for 1 kg', { optional: true });
  if (b.kgCostRupees !== undefined) out.kgCostPaise = rupeesToPaise(b.kgCostRupees, 'cost for 1 kg', { optional: true });
  // A second price by weight is only for dishes sold by the piece: counted stock can't be taken in both.
  if (unit !== 'pcs' || (out.kind ?? (partial ? req.productKind : 'goods')) !== 'service') {
    out.kgPricePaise = null;
    out.kgCostPaise = null;
  } else if (out.kgPricePaise === null) out.kgCostPaise = null;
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

// The website sends the photo through here as { contentType, data: base64 }: a browser
// can't PUT straight to R2 without CORS on the bucket. The page shrinks it first, so it fits
// the app-wide 5 MB JSON limit. The server compresses it again if needed.
inventoryRoutes.post('/uploads', wrap(async (req, res) => {
  const contentType = String(req.body?.contentType ?? '').trim().toLowerCase();
  const data = req.body?.data;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    return res.status(400).json({ error: 'contentType must be image/jpeg, image/png, or image/webp' });
  }
  if (typeof data !== 'string' || !data) return res.status(400).json({ error: 'data (base64) required' });
  const raw = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
  res.json(await uploadObject({ ...photoOwner(req), contentType, body: Buffer.from(raw, 'base64') }));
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
  if (req.query.filter === 'out') and.push(GOODS, STOCKED, { stockQty: { $lte: 0 } });
  else if (req.query.filter === 'low') and.push(GOODS, STOCKED, { reorderLevel: { $gt: 0 } }, { $expr: { $lte: ['$stockQty', '$reorderLevel'] } });
  else if (req.query.filter === 'favorite') and.push({ favorite: true });
  else if (req.query.filter === 'service') and.push({ kind: 'service' });
  if (req.query.category) and.push({ category: String(req.query.category) });
  if (cursor) and.push({ $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }] });

  const rows = await InventoryProduct.find({ $and: and })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select(LIST_SELECT);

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
      out: { $sum: { $cond: [{ $and: [{ $ne: ['$kind', 'service'] }, { $ne: ['$neverStocked', true] }, { $lte: ['$stockQty', 0] }] }, 1, 0] } },
      low: { $sum: { $cond: [{ $and: [{ $ne: ['$kind', 'service'] }, { $ne: ['$neverStocked', true] }, { $gt: ['$reorderLevel', 0] }, { $lte: ['$stockQty', '$reorderLevel'] }] }, 1, 0] } },
      favorite: { $sum: { $cond: ['$favorite', 1, 0] } },
      service: { $sum: { $cond: [{ $eq: ['$kind', 'service'] }, 1, 0] } },
      stockValuePaise: { $sum: { $multiply: ['$stockQty', { $ifNull: ['$costPaise', '$pricePaise'] }] } },
      categories: { $addToSet: '$category' },
    } },
  ]);
  res.json({
    all: row?.all ?? 0,
    low: row?.low ?? 0,
    out: row?.out ?? 0,
    favorite: row?.favorite ?? 0,
    service: row?.service ?? 0,
    stockValuePaise: Math.round(row?.stockValuePaise ?? 0),
    categories: (row?.categories ?? []).filter(Boolean).sort((a, b) => a.localeCompare(b)),
  });
}));

inventoryRoutes.post('/products', wrap(async (req, res) => {
  const fields = await productFields(req, false);
  // A medicine's opening stock goes into its first batch: { batch: { batchNo, expiry, mrpRupees? } }.
  if (fields.tracksBatches && fields.kind !== 'service' && fields.stockQty > 0) {
    const ob = req.body?.batch ?? {};
    fields.batches = [{
      batchNo: ob.batchNo ? cleanBatchNo(ob.batchNo) : 'OPENING',
      expiry: parseExpiry(ob.expiry, { required: !!ob.batchNo }),
      qty: fields.stockQty,
      mrpPaise: ob.mrpRupees != null && ob.mrpRupees !== '' ? rupeesToPaise(ob.mrpRupees, 'MRP') : undefined,
      costPaise: fields.costPaise ?? undefined,
      receivedAt: new Date(),
    }];
  }
  if (fields.kind === 'service') fields.tracksBatches = false;
  if (fields.kind !== 'service' && !(fields.stockQty > 0)) fields.neverStocked = true;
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
  req.productKind = product.kind || 'goods';
  const fields = await productFields(req, true);
  const oldImage = product.imageUrl;
  const oldStock = product.stockQty;
  const tracks = fields.tracksBatches ?? product.tracksBatches;
  if (tracks && product.tracksBatches && fields.stockQty !== undefined && fields.stockQty !== product.stockQty) {
    throw bad(400, 'This product keeps stock by batch: change it on Stock in or on the batch');
  }
  if (fields.tracksBatches === true && !product.tracksBatches) {
    // Turned on: today's stock becomes one batch to fill in later.
    const qty = fields.stockQty ?? product.stockQty;
    fields.batches = qty > 0 ? [{ batchNo: 'OPENING', expiry: null, qty, costPaise: product.costPaise ?? undefined, receivedAt: new Date() }] : [];
    fields.batchRev = (product.batchRev ?? 0) + 1;
  } else if (fields.tracksBatches === false && product.tracksBatches) {
    fields.batches = [];
    fields.batchRev = (product.batchRev ?? 0) + 1;
  }
  if ((fields.kind ?? product.kind) === 'service') {
    fields.tracksBatches = false;
    fields.batches = [];
  }
  product.set(fields);
  if (product.stockQty > 0 || product.kind === 'service') product.neverStocked = undefined;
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
  await InventoryStockMove.deleteMany({ productId: product._id, reason: { $ne: 'damaged' } }); // broken stock stays in the reports
  if (product.imageUrl) await deleteStoredPhotos([product.imageUrl], photoOwner(req));
  res.json({ ok: true });
}));

// { delta: +n | -n, reason?: 'stock_in' | 'correction' | 'damaged', note? }. damaged: broken, thrown away;
// its cost is a loss in the reports. Atomic: two phones
// adjusting at once can't push stock below 0.
inventoryRoutes.post('/products/:id/stock', wrap(async (req, res) => {
  const delta = req.body?.delta;
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return res.status(400).json({ error: 'delta must be a number other than 0' });
  const reason = ['stock_in', 'damaged'].includes(req.body?.reason) ? req.body.reason : 'correction';
  if (reason === 'damaged' && delta > 0) return res.status(400).json({ error: 'Broken stock is taken away: delta must be below 0' });
  const note = optText(req.body?.note, 'note') ?? undefined;
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Product not found' });
  const current = await InventoryProduct.findOne({ _id: req.params.id, businessId: bizId(req) }, 'unit kind tracksBatches');
  if (!current) return res.status(404).json({ error: 'Product not found' });
  if (current.kind === 'service') return res.status(400).json({ error: 'A service has no stock to change' });
  if (current.unit === 'pcs' && !Number.isInteger(delta)) return res.status(400).json({ error: 'This product is counted in pieces: use a whole number' });
  if (current.tracksBatches) {
    // By batch: { delta, batchNo, expiry? (a new batch), reason?: correction | expired | supplier_return, note? }
    const batchNo = cleanBatchNo(req.body?.batchNo);
    const why = ['expired', 'supplier_return'].includes(req.body?.reason) ? req.body.reason : reason;
    const expiry = parseExpiry(req.body?.expiry);
    const done = await changeBatches({ _id: current._id, businessId: bizId(req) }, (batches) => {
      const b = batches.find((x) => x.batchNo.toUpperCase() === batchNo);
      if (!b) {
        if (delta < 0) throw bad(404, `No batch ${batchNo} in stock`);
        if (!expiry) throw bad(400, `Batch ${batchNo} is new: enter its expiry`);
        addBatch(batches, { batchNo, expiry, qty: delta });
        return;
      }
      if (b.qty + delta < 0) throw bad(400, `Batch ${batchNo} has only ${b.qty}`);
      b.qty = roundQty(b.qty + delta);
      if (expiry) b.expiry = expiry;
    });
    // Sent back to the supplier: { supplier, creditRupees } takes the credit off what's owed them.
    let supplierOut = null;
    let supplierName = null;
    if (why === 'supplier_return' && delta < 0 && req.body?.supplier) {
      const credit = req.body.creditRupees != null && req.body.creditRupees !== '' ? supplierPaise(req.body.creditRupees, 'credit') : 0;
      const found = await findOrCreateSupplier(req, req.body.supplier);
      supplierName = found.name;
      supplierOut = serializeSupplier(await recordSupplierReturn(req, found, {
        amountPaise: credit, units: -delta, note: `${done.product.name} · Batch ${batchNo}`,
      }));
    }
    const label = why === 'expired' ? 'Expired' : why === 'supplier_return' ? `Returned to ${supplierName ?? 'supplier'}` : null;
    await logStock(req, [{
      productId: done.product._id, delta: roundQty(delta), after: done.product.stockQty, reason: why,
      note: [label, `Batch ${batchNo}`, note].filter(Boolean).join(' · '),
    }]);
    return res.json({ product: serializeInventoryProduct(done.product), supplier: supplierOut });
  }
  const product = await InventoryProduct.findOneAndUpdate(
    { _id: req.params.id, businessId: bizId(req), stockQty: { $gte: -delta } },
    [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', delta] }, 3] }, updatedAt: '$$NOW' } }, MARK_STOCKED],
    { new: true },
  );
  if (!product) return res.status(400).json({ error: 'Stock cannot go below 0' });
  await logStock(req, [{
    productId: product._id, delta: roundQty(delta), after: product.stockQty, reason, note,
    ...(reason === 'damaged' ? damageLoss(product, -delta, product.costPaise) : {}),
  }]);
  res.json({ product: serializeInventoryProduct(product) });
}));

// A broken-stock entry made by mistake: the stock comes back and the loss goes. Works once.
inventoryRoutes.post('/products/:id/stock/:moveId/undo', wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.moveId)) throw bad(404, 'Entry not found');
  const current = await InventoryProduct.findOne({ _id: req.params.id, businessId: bizId(req) }, 'kind tracksBatches');
  if (!current) throw bad(404, 'Product not found');
  if (current.kind === 'service' || current.tracksBatches) throw bad(400, 'This entry can no longer be undone: correct the count instead');
  const move = await InventoryStockMove.findOneAndUpdate(
    { _id: req.params.moveId, productId: current._id, businessId: bizId(req), reason: 'damaged', billId: null, undoneAt: null },
    { $set: { undoneAt: new Date() } },
  );
  if (!move) throw bad(400, 'This entry was already undone');
  const product = await InventoryProduct.findOneAndUpdate(
    { _id: current._id, businessId: bizId(req) },
    [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', -move.delta] }, 3] }, updatedAt: '$$NOW' } }, MARK_STOCKED],
    { new: true },
  );
  if (!product) throw bad(404, 'Product not found');
  await logStock(req, [{ productId: product._id, delta: -move.delta, after: product.stockQty, reason: 'correction', note: 'Broken entry undone' }]);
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
  const products = await InventoryProduct.find({ _id: { $in: ids }, businessId: bizId(req) }, 'name unit kind tracksBatches');
  const service = products.find((p) => p.kind === 'service');
  if (service) throw bad(400, `${service.name} is a service: it has no stock`);
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const plan = items.map((i) => {
    const product = byId.get(String(i.productId));
    if (!product) throw bad(404, 'A product in this list was deleted');
    const unit = product.unit;
    const qty = checkQty(i.qty, unit, 'Quantity', { allowZero: false });
    // Medicines: each line is one batch, { batchNo, expiry, mrpRupees? }.
    let batch = null;
    if (product.tracksBatches) {
      batch = {
        batchNo: cleanBatchNo(i.batchNo, product.name),
        expiry: parseExpiry(i.expiry, { required: true, label: product.name }),
        mrpPaise: i.mrpRupees != null && i.mrpRupees !== '' ? rupeesToPaise(i.mrpRupees, `${product.name} MRP`) : undefined,
      };
    }
    let costPaise;
    if (i.costRupees != null && i.costRupees !== '') {
      if (typeof i.costRupees !== 'number' || !(i.costRupees >= 0)) throw bad(400, 'Enter a valid cost price in ₹');
      costPaise = Math.round(i.costRupees * 100);
    }
    return { id: i.productId, qty, costPaise, batch };
  });
  // Check the supplier's bill before any stock moves.
  let bill = null;
  if (supplier) {
    const b = req.body;
    const costed = plan.reduce((sum, p) => sum + (p.costPaise != null ? Math.round(p.qty * p.costPaise) : 0), 0);
    const amountPaise = b.billAmountRupees != null && b.billAmountRupees !== '' ? supplierPaise(b.billAmountRupees, 'bill amount') : costed;
    const paidPaise = b.paidRupees != null && b.paidRupees !== '' ? supplierPaise(b.paidRupees, 'amount paid') : amountPaise;
    if (paidPaise > amountPaise) throw bad(400, 'Paid now is more than the bill');
    bill = { amountPaise, paidPaise, mode: cleanMode(b.paidMode) };
  }
  const updated = [];
  for (const p of plan) {
    if (p.batch) {
      const done = await changeBatches({ _id: p.id, businessId: bizId(req) }, (batches) => addBatch(batches, { ...p.batch, qty: p.qty, costPaise: p.costPaise }));
      if (!done) continue;
      let product = done.product;
      if (p.costPaise != null) product = await InventoryProduct.findByIdAndUpdate(product._id, { $set: { costPaise: p.costPaise } }, { new: true });
      updated.push({ product, qty: p.qty, batchNo: p.batch.batchNo });
      continue;
    }
    const product = await InventoryProduct.findOneAndUpdate(
      { _id: p.id, businessId: bizId(req) },
      [{ $set: { stockQty: { $round: [{ $add: ['$stockQty', p.qty] }, 3] }, updatedAt: '$$NOW', ...(p.costPaise != null ? { costPaise: p.costPaise } : {}) } }, MARK_STOCKED],
      { new: true },
    );
    if (product) updated.push({ product, qty: p.qty });
  }
  await logStock(req, updated.map(({ product, qty, batchNo }) => ({
    productId: product._id, delta: qty, after: product.stockQty, reason: 'stock_in',
    note: [batchNo && `Batch ${batchNo}`, note].filter(Boolean).join(' · ') || undefined,
  })));
  const units = roundQty(updated.reduce((s, u) => s + u.qty, 0));

  // The supplier's bill: what this delivery cost (given, or from the cost prices) and what was
  // paid now. The rest is added to what the shop owes them.
  let supplierOut = null;
  if (bill) {
    const found = await findOrCreateSupplier(req, supplier);
    supplierOut = serializeSupplier(await recordSupplierBill(req, found, {
      ...bill, billNo: supplierBill, units, note: `Stock in · ${updated.length} ${updated.length === 1 ? 'product' : 'products'}`,
    }));
  }
  res.json({ items: updated.map(({ product }) => listItem(product)), units, supplier: supplierOut });
}));

// Medicines running out of date: every batch with stock that expires within `days` (default 90),
// expired ones first. { items, expired, soon, valuePaise (at cost, or MRP) }.
inventoryRoutes.get('/batches/expiring', wrap(async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 730);
  const now = new Date();
  const until = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  const rows = await InventoryProduct.aggregate([
    { $match: { businessId: bizId(req), tracksBatches: true } },
    { $unwind: '$batches' },
    { $match: { 'batches.qty': { $gt: 0 }, 'batches.expiry': { $ne: null, $lte: until } } },
    { $sort: { 'batches.expiry': 1, name: 1 } },
    { $limit: 500 },
    { $project: { name: 1, unit: 1, costPaise: 1, pricePaise: 1, batch: '$batches' } },
  ]);
  const items = rows.map((r) => ({
    productId: String(r._id),
    name: r.name,
    unit: r.unit || 'pcs',
    batchNo: r.batch.batchNo,
    expiry: r.batch.expiry,
    qty: r.batch.qty,
    mrpPaise: r.batch.mrpPaise ?? null,
    costPaise: r.batch.costPaise ?? r.costPaise ?? null,
    expired: isExpired(r.batch, now.getTime()),
  }));
  res.json({
    items,
    expired: items.filter((i) => i.expired).length,
    soon: items.filter((i) => !i.expired).length,
    valuePaise: Math.round(items.reduce((s, i) => s + i.qty * (i.costPaise ?? i.mrpPaise ?? 0), 0)),
  });
}));

// Today's rates: change several prices at once (eggs move daily). Prices only, nothing else:
// { items: [{ id, priceRupees?, wholesaleRupees?, packs?: [{ name, priceRupees?, wholesaleRupees? }] }] }.
inventoryRoutes.post('/products/rates', wrap(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) throw bad(400, 'Change at least one price');
  if (items.length > 200) throw bad(400, 'Up to 200 products at a time');
  if (items.some((i) => !mongoose.isValidObjectId(i?.id))) throw bad(400, 'Unknown product');
  const products = new Map((await InventoryProduct.find({ _id: { $in: items.map((i) => i.id) }, businessId: bizId(req) }))
    .map((p) => [String(p._id), p]));
  const changed = [];
  for (const i of items) {
    const product = products.get(String(i.id));
    if (!product) throw bad(404, 'A product in this list was deleted');
    if (i.priceRupees !== undefined) product.pricePaise = rupeesToPaise(i.priceRupees, `${product.name} price`);
    if (i.wholesaleRupees !== undefined) product.wholesalePricePaise = rupeesToPaise(i.wholesaleRupees, `${product.name} wholesale price`, { optional: true }) ?? undefined;
    if (Array.isArray(i.packs)) {
      for (const k of i.packs) {
        const pack = product.packs.find((x) => x.name === k?.name);
        if (!pack) throw bad(400, `${product.name} has no pack called ${k?.name}`);
        if (k.priceRupees !== undefined) pack.pricePaise = rupeesToPaise(k.priceRupees, `${pack.name} price`);
        if (k.wholesaleRupees !== undefined) pack.wholesalePricePaise = rupeesToPaise(k.wholesaleRupees, `${pack.name} wholesale price`, { optional: true }) ?? undefined;
      }
      product.markModified('packs');
    }
    changed.push(product);
  }
  for (const p of changed) await p.save();
  res.json({ items: changed.map(listItem) });
}));

// Why the count is what it is: newest first.
inventoryRoutes.get('/products/:id/history', wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Product not found' });
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  const rows = await InventoryStockMove.find({
    productId: req.params.id,
    businessId: bizId(req),
    ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { $lt: before } } : {}),
  }).sort({ createdAt: -1, _id: -1 }).limit(51); // _id: moves saved together (a damaged return) keep their order
  const page = rows.slice(0, 50);
  res.json({
    items: page.map((m) => ({
      id: String(m._id), delta: m.delta, after: m.after ?? null, reason: m.reason, billId: m.billId ? String(m.billId) : null,
      billNo: m.billNo ?? null, note: m.note ?? null, byName: m.byName ?? null, at: m.createdAt,
      ...(m.reason === 'damaged' ? { lossPaise: m.lossPaise ?? null, undone: !!m.undoneAt } : {}),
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
// Suppliers and what the shop owes them (supplierRoutes.js).
inventoryRoutes.use(supplierRoutes);
