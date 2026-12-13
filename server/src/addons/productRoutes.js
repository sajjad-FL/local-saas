// Product QR add-on API, used by the ELQIVO mobile app (elqivo/).
// Mounted at /api/businesses/:bizId/elqivo, so the usual sign-in, staff access levels and
// paused / view-only checks apply before anything here runs.
import { Router } from 'express';
import mongoose from 'mongoose';
import { AVAILABILITY, CLOTH_TYPES, ElqivoProduct } from './models.js';
import { createPresignedUpload, deleteStoredPhotos, finalizeStoredPhoto, locateOwnPhoto, maxUploadBytes, uploadObject } from './r2.js';
import { bad, productSite, requireAddon, wrap } from './common.js';
import { sendLabelPdf } from './labelPdf.js';

// Photos arrive as base64 JSON, about a third bigger than the file. index.js parses this one
// path with this limit, ahead of the app-wide 5 MB parser.
export const uploadBodyLimit = () => Math.ceil(maxUploadBytes() * 1.4) + 1024;

export function serializeProduct(product, req) {
  const imageUrls = product.imageUrls || [];
  return {
    id: String(product._id),
    name: product.name,
    category: product.clothType || 'Cotton',
    categoryLabel: product.categoryLabel || product.clothType || 'Cotton',
    description: product.description || '',
    availability: product.availability,
    imageUrls,
    image: imageUrls[0] ?? null,
    images: imageUrls,
    publicSlug: product.publicSlug,
    qrCode: product.qrCode,
    // The label QR opens the public site, never the LAN address the app used to save the product.
    publicUrl: `${productSite()}/v/${encodeURIComponent(product.qrCode)}`,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function makeSlug(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${base || 'product'}-${Date.now().toString(36)}`;
}

async function makeUniqueQrCode() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const qrCode = `G-${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    if (!(await ElqivoProduct.exists({ qrCode }))) return qrCode;
  }
  return `G-${Date.now().toString().slice(-8)}`;
}

const str = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : undefined);

// Validates a create (partial = false) or an edit (partial = true) body.
function parseProduct(body, partial) {
  const out = {};
  if (body.name !== undefined || !partial) {
    const name = str(body.name, 80);
    if (!name) throw bad(400, 'Invalid product: name is required');
    out.name = name;
  }
  if (body.clothType !== undefined) {
    if (!CLOTH_TYPES.includes(body.clothType)) throw bad(400, `Invalid product: clothType must be one of ${CLOTH_TYPES.join(', ')}`);
    out.clothType = body.clothType;
  }
  if (body.categoryLabel !== undefined) out.categoryLabel = str(body.categoryLabel, 40) ?? '';
  if (body.description !== undefined) out.description = str(body.description, 2000) ?? '';
  if (body.availability !== undefined) {
    if (!AVAILABILITY.includes(body.availability)) throw bad(400, `Invalid product: availability must be one of ${AVAILABILITY.join(', ')}`);
    out.availability = body.availability;
  }
  if (body.imageUrls !== undefined || !partial) {
    const urls = body.imageUrls;
    const valid = Array.isArray(urls) && urls.length >= 1 && urls.length <= 4
      && urls.every((url) => typeof url === 'string' && /^https?:\/\//.test(url));
    if (!valid) throw bad(400, 'Invalid product: add 1 to 4 photos');
    out.imageUrls = urls;
  }
  return out;
}

export const productRoutes = Router({ mergeParams: true });
productRoutes.use(requireAddon('productQr'));

const bizId = (req) => req.business._id;
const PROJECT = 'elqivo'; // this add-on's R2 bucket (see r2.js)
const photoOwner = (req) => ({ project: PROJECT, businessId: String(bizId(req)) });

// Photos this shop uploaded that aren't on the product yet go through the size check
// (and get compressed when over 1 MB); outside links are kept as they are.
async function finalizeNewPhotos(req, urls, existing = []) {
  const out = [];
  for (const url of urls) {
    const fresh = !existing.includes(url) && locateOwnPhoto(url, photoOwner(req));
    out.push(fresh ? await finalizeStoredPhoto(url, photoOwner(req)) : url);
  }
  return out;
}

productRoutes.post('/uploads/presign', wrap(async (req, res) => {
  const contentType = str(req.body?.contentType, 50);
  if (!contentType) return res.status(400).json({ error: 'contentType required' });
  res.json(await createPresignedUpload({ ...photoOwner(req), contentType }));
}));

// RN FormData over LAN is flaky, so the app sends { contentType, data: base64 }.
productRoutes.post('/uploads', wrap(async (req, res) => {
  const contentType = str(req.body?.contentType, 50);
  const data = req.body?.data;
  if (!contentType || typeof data !== 'string' || !data) return res.status(400).json({ error: 'contentType and data required' });
  const raw = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
  res.json(await uploadObject({ ...photoOwner(req), contentType, body: Buffer.from(raw, 'base64') }));
}));

const findMine = (req) => (mongoose.isValidObjectId(req.params.id)
  ? ElqivoProduct.findOne({ _id: req.params.id, businessId: bizId(req) })
  : null);

productRoutes.get('/products', wrap(async (req, res) => {
  const products = await ElqivoProduct.find({ businessId: bizId(req) }).sort({ createdAt: -1 });
  res.json({ products: products.map((p) => serializeProduct(p, req)) });
}));

// In-app scanner: takes whatever the camera read off a label — the certificate link
// (…/v/G-12345678), an older product link (…/p/<slug>) or the bare code — and returns the
// product. Only this shop's products are found; another shop's label reads as unknown.
export function parseScanned(raw) {
  const text = String(raw ?? '').trim().slice(0, 500);
  if (!text) return null;
  let path = text;
  try { path = new URL(text).pathname; } catch { /* not a link: a bare code */ }
  const m = path.match(/\/(v|p)\/([^/?#]+)\/?$/);
  if (m) {
    const value = decodeURIComponent(m[2]);
    return m[1] === 'v' ? { qrCode: value } : { publicSlug: value };
  }
  if (/^G-\d{6,10}$/i.test(text)) return { qrCode: text.toUpperCase() };
  return null;
}

productRoutes.get('/products/lookup', wrap(async (req, res) => {
  const query = parseScanned(req.query.code);
  if (!query) return res.status(400).json({ error: "That QR code isn't an ELQIVO certificate", reason: 'not_certificate' });
  const product = await ElqivoProduct.findOne({ ...query, businessId: bizId(req) });
  if (!product) return res.status(404).json({ error: 'No product in your shop has this code. It may have been deleted.', reason: 'not_found' });
  res.json({ product: serializeProduct(product, req) });
}));

productRoutes.get('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: serializeProduct(product, req) });
}));

productRoutes.post('/products', wrap(async (req, res) => {
  const data = parseProduct(req.body || {}, false);
  data.imageUrls = await finalizeNewPhotos(req, data.imageUrls);
  const clothType = data.clothType || 'Cotton';
  const product = await ElqivoProduct.create({
    businessId: bizId(req),
    ...data,
    clothType,
    categoryLabel: data.categoryLabel || clothType,
    publicSlug: makeSlug(data.name),
    qrCode: await makeUniqueQrCode(),
  });
  res.status(201).json({ product: serializeProduct(product, req) });
}));

// The printable Silk Mark label. The app sends the colour's swatch (its colour list lives
// there): a hex like #C0573E, or "multi" for Multi-color.
// Both paths: older builds used …/label.pdf; some proxies mishandle a ".pdf" URL segment.
const sendProductLabel = wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const swatch = String(req.query.swatch || '').slice(0, 9);
  try {
    sendLabelPdf(res, {
      serial: product.qrCode,
      url: serializeProduct(product, req).publicUrl,
      name: (product.name || '').trim(),
      colorName: String(req.query.color || product.categoryLabel || '').trim().slice(0, 60),
      swatch,
    });
  } catch (err) {
    if (!res.headersSent) throw err;
    console.error('label PDF failed after headers sent', err);
    res.end();
  }
});
productRoutes.get('/products/:id/label.pdf', sendProductLabel);
productRoutes.get('/products/:id/label-pdf', sendProductLabel);

// No regenerate route: a product's QR is fixed once made, so a printed label never stops working.

productRoutes.patch('/products/:id', wrap(async (req, res) => {
  const data = parseProduct(req.body || {}, true);
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (data.clothType && data.categoryLabel === undefined) data.categoryLabel = data.clothType;
  if (data.imageUrls) data.imageUrls = await finalizeNewPhotos(req, data.imageUrls, product.imageUrls);
  const dropped = data.imageUrls ? product.imageUrls.filter((url) => !data.imageUrls.includes(url)) : [];
  Object.assign(product, data);
  await product.save();
  await deleteStoredPhotos(dropped, photoOwner(req));
  res.json({ product: serializeProduct(product, req) });
}));

productRoutes.delete('/products/:id', wrap(async (req, res) => {
  const product = await findMine(req);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  await product.deleteOne();
  await deleteStoredPhotos(product.imageUrls, photoOwner(req));
  res.json({ ok: true });
}));
