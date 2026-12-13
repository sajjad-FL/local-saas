// Shop inventory add-on: the QEVION phone app (QEVION/). Mounted at
// /api/businesses/:bizId/inventory, after resolveBizParam, so the owner's usual login, staff
// access levels, pause and view-only mode all apply. Products belong to the business.
import { Router } from 'express';
import mongoose from 'mongoose';
import { InventoryProduct } from './models.js';
import { barcodeVariants, lookupPublicBarcode, normalizeBarcode } from './barcode.js';
import { createPresignedUpload, deleteStoredPhotos, finalizeStoredPhoto, publicUrlFor } from './r2.js';
import { bad, requireAddon, wrap } from './common.js';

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
    stockQty: p.stockQty,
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

// Catalog rows: just what the list shows.
const listItem = (p) => ({
  id: String(p._id),
  name: p.name,
  barcode: p.barcode,
  pricePaise: p.pricePaise,
  priceRupees: p.pricePaise / 100,
  stockQty: p.stockQty,
  brand: p.brand ?? null,
  category: p.category ?? null,
  imageUrl: p.imageUrl ?? null,
  createdAt: p.createdAt,
});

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
  if (b.stockQty !== undefined || !partial) {
    const qty = b.stockQty ?? 0;
    if (!Number.isInteger(qty) || qty < 0) throw bad(400, 'Stock must be a whole number, 0 or more');
    if (qty > 1_000_000) throw bad(400, 'Stock is too large');
    out.stockQty = qty;
  }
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

inventoryRoutes.get('/products', wrap(async (req, res) => {
  const limit = req.query.limit === undefined ? 30 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return res.status(400).json({ error: 'Invalid list query' });
  const cursor = req.query.cursor ? decodeCursor(String(req.query.cursor)) : null;
  if (req.query.cursor && !cursor) return res.status(400).json({ error: 'Invalid cursor' });

  const rows = await InventoryProduct.find({
    businessId: bizId(req),
    ...(cursor ? { $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }] } : {}),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select('name barcode pricePaise stockQty brand category imageUrl createdAt');

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  res.set('Cache-Control', 'private, max-age=30');
  res.json({ items: page.map(listItem), nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null });
}));

inventoryRoutes.post('/products', wrap(async (req, res) => {
  const fields = await productFields(req, false);
  try {
    const product = await InventoryProduct.create({ ...fields, businessId: bizId(req), createdBy: req.userId });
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
  const fields = await productFields(req, true);
  const oldImage = product.imageUrl;
  product.set(fields);
  try {
    await product.save();
  } catch (err) {
    if (duplicate(err)) throw bad(409, DUPLICATE);
    throw err;
  }
  if (oldImage && oldImage !== product.imageUrl) await deleteStoredPhotos([oldImage], photoOwner(req));
  res.json({ product: serializeInventoryProduct(product) });
}));

inventoryRoutes.delete('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  await product.deleteOne();
  if (product.imageUrl) await deleteStoredPhotos([product.imageUrl], photoOwner(req));
  res.json({ ok: true });
}));

// { delta: +n | -n }. Atomic: two phones adjusting at once can't push stock below 0.
inventoryRoutes.post('/products/:id/stock', wrap(async (req, res) => {
  const delta = req.body?.delta;
  if (!Number.isInteger(delta)) return res.status(400).json({ error: 'delta must be an integer' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Product not found' });
  const product = await InventoryProduct.findOneAndUpdate(
    { _id: req.params.id, businessId: bizId(req), stockQty: { $gte: -delta } },
    { $inc: { stockQty: delta } },
    { new: true },
  );
  if (product) return res.json({ product: serializeInventoryProduct(product) });
  const exists = await InventoryProduct.exists({ _id: req.params.id, businessId: bizId(req) });
  if (!exists) return res.status(404).json({ error: 'Product not found' });
  res.status(400).json({ error: 'Stock cannot go below 0' });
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
