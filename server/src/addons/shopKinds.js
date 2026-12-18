// What kind of shop a QEVION business is. The platform admin picks it when making the account
// (Admin → business → Shop kind); the app changes its words, fields and screens to fit, and the
// shop starts with the settings that kind needs (a medical store keeps batches and expiry).
import { InventoryShop } from './models.js';

export const SHOP_KINDS = {
  general: { label: 'General / Kirana store', defaults: {} },
  medical: { label: 'Medical store / Pharmacy', defaults: { batchesEnabled: true } },
  electrical: { label: 'Electrical & hardware', defaults: { wholesaleEnabled: true, wholesaleLabel: 'Contractor' } },
  textile: { label: 'Cloth & garments', defaults: {} },
  eggs: { label: 'Eggs & poultry', defaults: { wholesaleEnabled: true, wholesaleLabel: 'Wholesale' } },
  motorparts: { label: 'Motor & spare parts', defaults: { wholesaleEnabled: true, wholesaleLabel: 'Mechanic' } },
  // Dine-in, takeaway and delivery bills with a table number; dishes are made to order (no stock).
  restaurant: { label: 'Restaurant / Hotel / Sweet shop', defaults: { billNoStyle: 'short' }, fill: { billFooter: '!! Thanks & Visit Again !!' } },
};
export const SHOP_KIND_KEYS = Object.keys(SHOP_KINDS);

export const shopKindOf = (business) => (SHOP_KINDS[business?.shopKind] ? business.shopKind : 'general');

/**
 * Turns on what this kind of shop needs. The owner can still change any of it later in Shop settings.
 * `fill` values (the bill footer) are only put in where the shop has none, never over the owner's own.
 */
export async function applyShopKindDefaults(businessId, kind) {
  const set = { ...(SHOP_KINDS[kind]?.defaults || {}) };
  const fill = SHOP_KINDS[kind]?.fill || {};
  if (Object.keys(fill).length) {
    const shop = await InventoryShop.findOne({ businessId }).select(Object.keys(fill).join(' ')).lean();
    for (const [k, v] of Object.entries(fill)) if (!shop?.[k]) set[k] = v;
  }
  if (!Object.keys(set).length) return;
  await InventoryShop.updateOne({ businessId }, { $set: set, $setOnInsert: { businessId } }, { upsert: true });
}

// The line under an item on a bill, by kind of shop: "Size M · Red", "Part no. 4521 · Fits Splendor".
// Kept in step with QEVION lib/shopKind.ts lineDetail.
const clip = (v) => String(v ?? '').trim().slice(0, 40);
export function lineDetail(kind, p) {
  const sku = clip(p?.sku); const color = clip(p?.color); const category = clip(p?.category);
  switch (kind) {
    case 'medical': return category;
    case 'electrical': return sku ? `Model ${sku}` : '';
    case 'textile': return [sku && `Size ${sku}`, color].filter(Boolean).join(' · ');
    case 'motorparts': return [sku && `Part no. ${sku}`, color && `Fits ${color}`].filter(Boolean).join(' · ');
    default: return '';
  }
}
