// Shared by the product and billing routes: catalog rows, quantities and the stock history log.
import { InventoryStockMove } from './models.js';
import { User } from '../models/User.js';

const bizId = (req) => req.business._id;

// Catalog rows: just what the list shows.
const listItem = (p) => ({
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
  imageUrl: p.imageUrl ?? null,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});
export const serializeListItem = listItem;
export { listItem };

// Whole numbers for pieces; up to 3 decimals for weight and volume.
export const roundQty = (q) => Math.round(q * 1000) / 1000;
// The signed-in person's first name, looked up once per request.
export async function actorName(req) {
  if (req.actorName === undefined) {
    const u = await User.findById(req.userId, 'name').lean().catch(() => null);
    req.actorName = (u?.name || '').trim().split(/\s+/)[0] || null;
  }
  return req.actorName || undefined;
}

// One row per stock change, for the product's history. Never blocks the change it records.
export async function logStock(req, rows) {
  const list = rows.filter((r) => r.delta);
  if (!list.length) return;
  const byName = await actorName(req);
  await InventoryStockMove.insertMany(list.map((r) => ({ businessId: bizId(req), by: req.userId, byName, ...r })), { ordered: false })
    .catch((err) => console.error('stock log', err.message));
}
export const escapeRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

