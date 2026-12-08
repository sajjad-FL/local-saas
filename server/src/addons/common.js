export const ADDONS = {
  productQr: 'Product QR (ELQIVO app)',
  storeQr: 'Store QR page',
};

// Route guard after resolveBizParam: the add-on must be switched on for this business.
export const requireAddon = (key) => (req, res, next) => {
  if (req.business?.addons?.[key]) return next();
  res.status(403).json({ error: `the ${ADDONS[key]} add-on is not active for this business — ask support to switch it on`, addonRequired: key });
};

// Where the public pages (/store, /v) live. Set PUBLIC_PAGES_URL to this server's public address
// in production; without it, the address the request came in on (fine on the same Wi-Fi / dev).
export function publicBase(req) {
  const fromEnv = process.env.PUBLIC_PAGES_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  return `${req.protocol}://${host}`;
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const bad = (status, message) => Object.assign(new Error(message), { status });

export const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
