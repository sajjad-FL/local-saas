// Store QR add-on: the owner fills in their shop's links in Settings, prints one QR,
// and customers who scan it land on /store/<slug> (see publicPages.js).
import { Router } from 'express';
import crypto from 'node:crypto';
import { Business } from '../models/index.js';
import { bad, publicBase, requireAddon, wrap } from './common.js';

const TEXT = { tagline: 80, address: 200 };
const URLS = ['googleReviewUrl', 'mapsUrl', 'website', 'youtube'];
const SOCIAL = { instagram: 'https://instagram.com/', facebook: 'https://facebook.com/' };
const PHONES = ['phone', 'whatsapp'];
export const STORE_FIELDS = [...Object.keys(TEXT), ...URLS, ...Object.keys(SOCIAL), ...PHONES, 'email'];

const LABEL = {
  tagline: 'Tagline', address: 'Address',
  googleReviewUrl: 'Google review link', mapsUrl: 'Google Maps link', website: 'Website', youtube: 'YouTube link',
  email: 'Email', instagram: 'Instagram', facebook: 'Facebook', phone: 'Phone number', whatsapp: 'WhatsApp number',
};

function toUrl(field, value) {
  const v = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const u = new URL(v);
    if (!u.hostname.includes('.') || /\s/.test(value)) throw new Error();
    return u.toString();
  } catch {
    throw bad(400, `${LABEL[field]} doesn't look like a link`);
  }
}

// One field from the form, cleaned; '' clears it.
function clean(field, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (field === 'email') {
    if (value.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) throw bad(400, "Email doesn't look like an email address");
    return value.toLowerCase();
  }
  if (TEXT[field]) return value.slice(0, TEXT[field]);
  if (URLS.includes(field)) return toUrl(field, value);
  if (SOCIAL[field]) {
    if (/^https?:\/\//i.test(value) || value.includes('.com')) return toUrl(field, value);
    const handle = value.replace(/^@/, '');
    if (!/^[A-Za-z0-9._-]{1,50}$/.test(handle)) throw bad(400, `${LABEL[field]}: enter a link or a username like @yourshop`);
    return SOCIAL[field] + handle;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) throw bad(400, `${LABEL[field]} should be 10 digits`);
  return digits.length === 10 ? `91${digits}` : digits; // stored with country code for wa.me / tel:
}

function slugFor(name) {
  const base = String(name || 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'store';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

export async function ensureSlug(biz) {
  if (biz.storeSlug) return biz.storeSlug;
  for (let i = 0; i < 5; i += 1) {
    const slug = slugFor(biz.name);
    if (!(await Business.exists({ storeSlug: slug }))) {
      biz.storeSlug = slug;
      await Business.updateOne({ _id: biz._id }, { $set: { storeSlug: slug } });
      return slug;
    }
  }
  throw bad(500, 'could not create a store link — try again');
}

export const storeView = (biz, req) => ({
  storePage: Object.fromEntries(STORE_FIELDS.map((f) => [f, biz.storePage?.[f] || ''])),
  storeSlug: biz.storeSlug,
  publicUrl: `${publicBase(req)}/store/${biz.storeSlug}`,
});
const view = storeView;

// Apply the sent fields (cleaned, '' clears) to biz.storePage; returns the labels that changed.
// Shared by the owner's Settings and the platform admin, so both edit the same data.
export function applyStorePage(biz, body = {}) {
  const prev = biz.storePage?.toObject?.() || { ...(biz.storePage || {}) };
  const next = { ...prev };
  for (const f of STORE_FIELDS) if (body[f] !== undefined) next[f] = clean(f, body[f]);
  biz.storePage = next;
  return STORE_FIELDS.filter((f) => (prev[f] || '') !== (next[f] || '')).map((f) => LABEL[f] || f);
}

export const storeRoutes = Router({ mergeParams: true });
storeRoutes.use(requireAddon('storeQr'));

storeRoutes.get('/', wrap(async (req, res) => {
  await ensureSlug(req.business);
  res.json(view(req.business, req));
}));

storeRoutes.put('/', wrap(async (req, res) => {
  if (!req.business.ownerId.equals(req.userId)) return res.status(403).json({ error: 'only the owner can change the store page' });
  applyStorePage(req.business, req.body || {});
  await ensureSlug(req.business);
  await req.business.save();
  res.json(view(req.business, req));
}));

// New link: the old printed QR stops working (e.g. it was copied by someone else)
storeRoutes.post('/new-link', wrap(async (req, res) => {
  if (!req.business.ownerId.equals(req.userId)) return res.status(403).json({ error: 'only the owner can change the store link' });
  req.business.storeSlug = undefined;
  await Business.updateOne({ _id: req.business._id }, { $unset: { storeSlug: 1 } });
  await ensureSlug(req.business);
  res.json(view(req.business, req));
}));
