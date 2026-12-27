// Shared by the product and billing routes: catalog rows, quantities and the stock history log.
import { InventoryStockMove } from './models.js';
import { serializeBatches } from './batches.js';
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
  // searched on the phone: part no. / size, vehicle model / colour
  sku: p.sku ?? null,
  color: p.color ?? null,
  imageUrl: p.imageUrl ?? null,
  ...sellFields(p),
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});
export const serializeListItem = listItem;

// How it's sold: second price, packs, service or goods, tap button. The phone bills offline from these.
export function sellFields(p) {
  return {
    wholesalePricePaise: p.wholesalePricePaise ?? null,
    kgPricePaise: p.kgPricePaise ?? null, // also sold by weight
    kgCostPaise: p.kgCostPaise ?? null,
    packs: (p.packs || []).map((k) => ({
      name: k.name,
      size: k.size,
      pricePaise: k.pricePaise,
      wholesalePricePaise: k.wholesalePricePaise ?? null,
    })),
    kind: p.kind || 'goods',
    favorite: !!p.favorite,
    tracksBatches: !!p.tracksBatches,
    batches: serializeBatches(p),
    gstRate: p.gstRate ?? null,
    hsn: p.hsn ?? null,
    mrpPaise: p.mrpPaise ?? null,
    neverStocked: !!p.neverStocked,
  };
}

// The fields a catalog row needs (list, sync, dashboard).
export const LIST_SELECT = 'name barcode pricePaise costPaise unit stockQty reorderLevel brand category sku color imageUrl wholesalePricePaise kgPricePaise kgCostPaise packs kind favorite tracksBatches batches gstRate hsn mrpPaise neverStocked createdAt updatedAt';

// Out or low only counts items that have had stock at least once.
export const STOCKED = { neverStocked: { $ne: true } };

// Last stage of a stock update pipeline: the first stock in clears neverStocked.
export const MARK_STOCKED = { $set: { neverStocked: { $cond: [{ $gt: ['$stockQty', 0] }, '$$REMOVE', '$neverStocked'] } } };

// Goods only: services have no stock to run low on.
export const GOODS = { kind: { $ne: 'service' } };

// How much of the product's own unit a bill line takes from stock (packs × pack size; services none).
export const stockUnits = (line, qty) => (line.service ? 0 : roundQty(qty * (line.packSize || 1)));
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
/** What broken stock cost the shop, saved on its stock move. */
export const damageLoss = (product, units, costPaise) => ({
  name: product.name,
  unit: product.unit || 'pcs',
  ...(costPaise != null ? { lossPaise: Math.round(units * costPaise) } : {}),
});
export const escapeRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

