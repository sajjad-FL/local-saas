export const ADDONS = {
  productQr: 'Product QR (ELQIVO app)',
  storeQr: 'Store QR page',
  shopInventory: 'Shop inventory (QEVION app)',
  waReminders: 'Automatic WhatsApp reminders',
};

// Route guard after resolveBizParam: the add-on must be switched on for this business.
export const requireAddon = (key) => (req, res, next) => {
  if (req.business?.addons?.[key]) return next();
  res.status(403).json({ error: `the ${ADDONS[key]} add-on is not active for this business — ask support to switch it on`, addonRequired: key });
};

// Where a printed QR should open. A phone on the office Wi-Fi calls this API at 192.168…,
// and that address must never be written into a label. Product certificates open on the
// public site; PUBLIC_PAGES_URL overrides that only when it is itself a public https address.
const PRIVATE_HOST = /localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[0-1])\./;

export function productSite() {
  const fromEnv = (process.env.PUBLIC_PAGES_URL || '').trim().replace(/\/$/, '');
  if (fromEnv.startsWith('https://') && !PRIVATE_HOST.test(fromEnv)) return fromEnv;
  return 'https://quivom.com';
}

// Store pages are still served by this API. Set PUBLIC_PAGES_URL to the API's public address
// in production; without it, the address the request came in on (fine on the same Wi-Fi / dev).
export function publicBase(req) {
  const fromEnv = process.env.PUBLIC_PAGES_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  // Behind nginx the request arrives as http; a public address is always served over https.
  const forwarded = String(req.get('x-forwarded-proto') || '').split(',')[0].trim();
  const proto = PRIVATE_HOST.test(host || '') ? (forwarded || req.protocol) : 'https';
  return `${proto}://${host}`;
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const bad = (status, message) => Object.assign(new Error(message), { status });

export const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
