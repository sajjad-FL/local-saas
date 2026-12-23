// One demo shop owner per shop kind, for trying the QEVION app as each kind of shop sees it.
// Run on the server, never from the app:
//   npm run make-qevion-demo-shops
// Reads QEVION_DEMO_PASSWORD from server/.env (8+ characters). Each account has no
// "change password" prompt, the Shop inventory add-on on, its shop kind set (with that kind's
// settings) and sample stock: medicines with batches, eggs in trays, wire in coils, and so on.
// Running it again resets the passwords; it never touches an account it didn't make (the user's
// name must match) and never re-adds sample data to a shop that has products.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { Business, User } from '../src/models/index.js';
import { InventoryCustomer, InventoryProduct, InventoryStockMove } from '../src/addons/models.js';
import { applyShopKindDefaults, SHOP_KINDS } from '../src/addons/shopKinds.js';

const p = (rupees) => Math.round(rupees * 100);
// End of the month `months` from now: how expiry is stored.
const exp = (months) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0, 23, 59, 59)); };
// In-store EAN-13 (prefix 2…) with a valid check digit, unique per shop and item.
const ean = (shop, n) => {
  const body = `2${String(shop).padStart(2, '0')}${String(n).padStart(9, '0')}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return body + ((10 - (sum % 10)) % 10);
};

// Each item: name, price ₹, cost ₹, stock, plus any of unit, reorder, category, sku, color, brand,
// wholesale ₹, packs [name, size, price ₹, wholesale ₹], kind 'service', favorite, batches.
const SHOPS = [
  {
    kind: 'general', phone: '9000000101', owner: 'Demo Kirana Owner', shop: 'Demo Kirana Store',
    items: [
      { name: 'Parle-G Biscuits 250g', barcode: '8901719110016', price: 30, cost: 26, stock: 48, reorder: 10, category: 'Snacks' },
      { name: 'Tata Salt 1kg', barcode: '8904043901015', price: 28, cost: 24, stock: 30, reorder: 8, category: 'Grocery' },
      { name: 'Amul Butter 100g', barcode: '8901262010016', price: 58, cost: 52, stock: 6, reorder: 8, category: 'Dairy' },
      { name: 'Maggi Noodles 70g', barcode: '8901058000290', price: 14, cost: 12, stock: 0, reorder: 12, category: 'Snacks' },
      { name: 'Basmati Rice (loose)', price: 110, cost: 92, stock: 25.5, unit: 'kg', reorder: 5, category: 'Grocery', packs: [['Bag', 25, 2650]] },
      { name: 'Surf Excel 1kg', barcode: '8901030865237', price: 145, cost: 128, stock: 12, reorder: 4, category: 'Household' },
    ],
  },
  {
    kind: 'medical', phone: '9000000102', owner: 'Demo Pharmacist', shop: 'Demo Medical Store',
    licenceNo: '20B-DEMO-1234 / 21B-DEMO-1234',
    items: [
      { name: 'Dolo 650 Tablet', price: 2.2, cost: 1.6, category: 'Paracetamol 650mg', brand: 'Micro Labs', color: 'H', reorder: 60, packs: [['Strip of 15', 15, 33]],
        batches: [['DL2401', exp(-1), 15, 33], ['DL2405', exp(1), 45, 33], ['DL2411', exp(14), 150, 34]] },
      { name: 'Crocin Advance Tablet', price: 2, cost: 1.5, category: 'Paracetamol 500mg', brand: 'GSK', reorder: 40, packs: [['Strip', 10, 20]],
        batches: [['CR8812', exp(2), 40, 20], ['CR9020', exp(20), 100, 21]] },
      { name: 'Pan 40 Tablet', price: 15.5, cost: 11, category: 'Pantoprazole 40mg', brand: 'Alkem', color: 'H', reorder: 30, packs: [['Strip of 15', 15, 232]],
        batches: [['PN3307', exp(9), 90, 232]] },
      { name: 'Azithral 500 Tablet', price: 24, cost: 17, category: 'Azithromycin 500mg', brand: 'Alembic', color: 'H1', reorder: 10, packs: [['Strip of 5', 5, 120]],
        batches: [['AZ1102', exp(5), 25, 120]] },
      { name: 'Electral ORS Sachet', price: 22, cost: 17, category: 'Oral rehydration salts', brand: 'FDC', reorder: 20,
        batches: [['EL5521', exp(11), 50, 22]] },
      { name: 'Injection charge', price: 30, kind: 'service' },
    ],
  },
  {
    kind: 'electrical', phone: '9000000103', owner: 'Demo Electrician', shop: 'Demo Electricals',
    items: [
      { name: '1.5 sq mm Wire (Red)', price: 22, cost: 17, stock: 270, unit: 'm', wholesale: 19, sku: 'FR-1.5-R', brand: 'Havells', reorder: 90, favorite: true, packs: [['Coil', 90, 1850, 1650]] },
      { name: '2.5 sq mm Wire (Black)', price: 34, cost: 27, stock: 90, unit: 'm', wholesale: 30, sku: 'FR-2.5-B', brand: 'Polycab', reorder: 90, packs: [['Coil', 90, 2900, 2600]] },
      { name: '6A Modular Switch', price: 45, cost: 32, stock: 60, wholesale: 38, sku: 'ANC-6A', brand: 'Anchor', reorder: 20, packs: [['Box', 10, 420, 360]] },
      { name: 'LED Bulb 9W', price: 99, cost: 65, stock: 40, wholesale: 80, sku: 'LB-9W', brand: 'Philips', reorder: 10, packs: [['Box', 10, 900, 750]] },
      { name: 'MCB 32A Single Pole', price: 260, cost: 190, stock: 8, wholesale: 230, sku: 'DX3-32', brand: 'Legrand', reorder: 5 },
      { name: 'Fan fitting (labour)', price: 250, kind: 'service', favorite: true },
      { name: 'Wiring per point (labour)', price: 150, kind: 'service', favorite: true },
    ],
  },
  {
    kind: 'textile', phone: '9000000104', owner: 'Demo Cloth Merchant', shop: 'Demo Textiles',
    items: [
      { name: 'Cotton Shirting', price: 180, cost: 120, stock: 120, unit: 'm', category: 'Cotton', color: 'White', brand: 'Raymond', reorder: 20, favorite: true, packs: [['Than', 40, 6800]] },
      { name: 'Rayon Print Fabric', price: 140, cost: 90, stock: 75, unit: 'm', category: 'Rayon', color: 'Floral blue', reorder: 20, favorite: true, packs: [['Suit piece', 5, 650]] },
      { name: 'Kurti', price: 450, cost: 280, stock: 6, sku: 'M', color: 'Red', category: 'Ready-made', reorder: 3 },
      { name: 'Kurti', price: 450, cost: 280, stock: 4, sku: 'L', color: 'Blue', category: 'Ready-made', reorder: 3 },
      { name: 'Cotton Saree', price: 1250, cost: 820, stock: 10, color: 'Maroon', category: 'Saree', reorder: 2 },
      { name: 'Stitching (blouse)', price: 350, kind: 'service', favorite: true },
    ],
  },
  {
    kind: 'eggs', phone: '9000000105', owner: 'Demo Egg Trader', shop: 'Demo Egg Centre',
    items: [
      { name: 'White Eggs', price: 6.5, cost: 5.4, stock: 2100, wholesale: 5.9, reorder: 300, favorite: true, packs: [['Tray', 30, 190, 172], ['Dozen', 12, 78], ['Peti', 210, 1290, 1200]] },
      { name: 'Brown Eggs', price: 9, cost: 7.5, stock: 360, wholesale: 8.2, reorder: 90, favorite: true, packs: [['Tray', 30, 260, 240]] },
      { name: 'Country (Desi) Eggs', price: 14, cost: 11, stock: 120, wholesale: 12.5, reorder: 30, favorite: true, packs: [['Tray', 30, 400, 370]] },
      { name: 'Broiler Chicken (live)', price: 140, cost: 118, stock: 45, unit: 'kg', wholesale: 128, reorder: 10, favorite: true },
    ],
  },
  {
    kind: 'motorparts', phone: '9000000106', owner: 'Demo Spare Parts Owner', shop: 'Demo Motor Parts',
    items: [
      { name: 'Brake Shoe', price: 320, cost: 210, stock: 12, wholesale: 270, sku: 'BS-1021', color: 'Hero Splendor', brand: 'Bosch', reorder: 4, packs: [['Set', 2, 620, 520]] },
      { name: 'Spark Plug', price: 120, cost: 75, stock: 30, wholesale: 95, sku: 'NGK-CPR8EA', color: 'Honda Activa', brand: 'NGK', reorder: 10, packs: [['Box', 10, 1100, 900]] },
      { name: 'Engine Oil 20W-40', price: 380, cost: 300, stock: 24, unit: 'l', wholesale: 340, sku: 'CAS-20W40', brand: 'Castrol', reorder: 6 },
      { name: 'Chain Sprocket Kit', price: 1450, cost: 1080, stock: 5, wholesale: 1300, sku: 'CSK-150', color: 'Bajaj Pulsar 150', brand: 'Rolon', reorder: 2 },
      { name: 'Clutch Plate', price: 540, cost: 380, stock: 3, wholesale: 470, sku: 'CP-125', color: 'Honda Shine', reorder: 3 },
      { name: 'General service (labour)', price: 400, kind: 'service', favorite: true },
      { name: 'Puncture repair', price: 80, kind: 'service', favorite: true },
    ],
  },
  {
    kind: 'restaurant', phone: '9000000107', owner: 'Demo Restaurant Owner', shop: 'Demo Punjab Hotel',
    items: [
      { name: 'Rasgulla', price: 22, cost: 9, kind: 'service', category: 'Sweets', favorite: true },
      { name: 'Gulab Jamun', price: 22, cost: 9, kind: 'service', category: 'Sweets', favorite: true },
      { name: 'Kalakand', price: 30, cost: 14, kind: 'service', category: 'Sweets' },
      { name: 'Samosa', price: 15, cost: 6, kind: 'service', category: 'Snacks' },
      { name: 'Paneer Butter Masala', price: 220, cost: 110, kind: 'service', category: 'Main course', packs: [['Half', 1, 130]] },
      { name: 'Dal Makhani', price: 160, cost: 70, kind: 'service', category: 'Main course', packs: [['Half', 1, 90]] },
      { name: 'Butter Naan', price: 45, cost: 15, kind: 'service', category: 'Rice & breads' },
      { name: 'Jeera Rice', price: 120, cost: 45, kind: 'service', category: 'Rice & breads', packs: [['Half', 1, 70]] },
      { name: 'Lassi', price: 50, cost: 20, kind: 'service', category: 'Drinks' },
      { name: 'Water Bottle 1L', price: 20, cost: 12, stock: 48, reorder: 12, category: 'Drinks' },
    ],
  },
];

const CUSTOMERS = [
  { phone: '919999000011', name: 'Demo Customer', promoOptIn: true, balancePaise: 0 },
  { phone: '919999000012', name: 'Demo Customer (owes)', promoOptIn: false, balancePaise: 45000 },
];

const password = String(process.env.QEVION_DEMO_PASSWORD ?? '');
if (password.length < 8) {
  console.error('set QEVION_DEMO_PASSWORD (8+ characters) in server/.env');
  process.exit(1);
}

await connectDB();
try {
  const passwordHash = await bcrypt.hash(password, 10);
  for (const [si, s] of SHOPS.entries()) {
    let user = await User.findOne({ phone: s.phone });
    if (user && user.name !== s.owner) {
      console.error(`${s.phone} belongs to another account (${user.name || 'no name'}): skipped ${s.kind}`);
      process.exitCode = 1;
      continue;
    }
    if (user) {
      user.passwordHash = passwordHash;
      user.mustChangePassword = false;
      await user.save();
    } else {
      user = await User.create({ name: s.owner, phone: s.phone, passwordHash, mustChangePassword: false });
    }
    let business = await Business.findOne({ ownerId: user._id, name: s.shop });
    if (!business) business = await Business.create({ ownerId: user._id, name: s.shop, type: 'shop', attendanceEnabled: false });
    business.set('addons.shopInventory', true);
    business.shopKind = s.kind;
    business.status = 'active';
    business.writeEnabled = true;
    await business.save();
    await applyShopKindDefaults(business._id, s.kind);
    if (s.licenceNo) {
      const { InventoryShop } = await import('../src/addons/models.js');
      await InventoryShop.updateOne({ businessId: business._id }, { $set: { licenceNo: s.licenceNo } }, { upsert: true });
    }

    let seeded = '';
    if (!(await InventoryProduct.exists({ businessId: business._id }))) {
      for (const [n, it] of s.items.entries()) {
        const service = it.kind === 'service';
        const batches = (it.batches ?? []).map(([batchNo, expiry, qty, mrp]) => ({ batchNo, expiry, qty, mrpPaise: p(mrp), costPaise: it.cost != null ? p(it.cost) : undefined }));
        const stockQty = service ? 0 : batches.length ? batches.reduce((t, b) => t + b.qty, 0) : it.stock ?? 0;
        const product = await InventoryProduct.create({
          businessId: business._id, createdBy: user._id,
          name: it.name, barcode: it.barcode ?? ean(si + 1, n + 1), unit: it.unit ?? 'pcs',
          pricePaise: p(it.price), ...(it.cost != null ? { costPaise: p(it.cost) } : {}),
          stockQty, reorderLevel: it.reorder ?? 0,
          ...(it.category ? { category: it.category } : {}), ...(it.sku ? { sku: it.sku } : {}),
          ...(it.color ? { color: it.color } : {}), ...(it.brand ? { brand: it.brand } : {}),
          ...(it.wholesale != null ? { wholesalePricePaise: p(it.wholesale) } : {}),
          packs: (it.packs ?? []).map(([name, size, price, ws]) => ({ name, size, pricePaise: p(price), ...(ws != null ? { wholesalePricePaise: p(ws) } : {}) })),
          ...(service ? { kind: 'service' } : {}), ...(it.favorite ? { favorite: true } : {}),
          ...(batches.length ? { tracksBatches: true, batches } : {}),
        });
        if (stockQty > 0) {
          await InventoryStockMove.create({
            businessId: business._id, productId: product._id, delta: stockQty, after: stockQty,
            reason: 'opening', by: user._id, byName: s.owner,
          });
        }
      }
      seeded += `, ${s.items.length} sample items`;
    }
    if (!(await InventoryCustomer.exists({ businessId: business._id }))) {
      // Restaurants are paid on the spot: no customer who owes.
      const people = s.kind === 'restaurant' ? CUSTOMERS.filter((c) => !c.balancePaise) : CUSTOMERS;
      await InventoryCustomer.insertMany(people.map((c) => ({ ...c, businessId: business._id, optInAt: c.promoOptIn ? new Date() : undefined })));
      seeded += `, ${people.length} sample ${people.length === 1 ? 'customer' : 'customers'}`;
    }
    console.log(`${SHOP_KINDS[s.kind].label.padEnd(26)} ${s.phone} → "${s.shop}"${seeded}`);
  }
} finally {
  await mongoose.disconnect();
}
