// Create (or reset) a test shop owner for the QEVION app (shop inventory + billing). Run on the
// server, never from the app:
//   npm run make-qevion-test-account
// Reads QEVION_TEST_PHONE and QEVION_TEST_PASSWORD from server/.env. Makes the user, a shop with
// the Shop inventory (QEVION app) add-on switched on, and no "change password" prompt. A new shop
// also gets a few sample products and customers so every screen has something to show.
// Running it again resets the password and switches the add-on back on; it never touches an
// account it didn't make (the user's name must be TEST_NAME) and never re-adds sample data.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { Business, User } from '../src/models/index.js';
import { InventoryCustomer, InventoryProduct, InventoryStockMove } from '../src/addons/models.js';

const TEST_NAME = 'QEVION Test Owner';
const BUSINESS_NAME = 'QEVION Test Shop';

// name, barcode, price ₹, cost ₹, stock, unit, reorder level, category
const SAMPLE_PRODUCTS = [
  ['Parle-G Biscuits 250g', '8901719110016', 30, 26, 48, 'pcs', 10, 'Snacks'],
  ['Tata Salt 1kg', '8904043901015', 28, 24, 30, 'pcs', 8, 'Grocery'],
  ['Amul Butter 100g', '8901262010016', 58, 52, 6, 'pcs', 8, 'Dairy'],
  ['Maggi Noodles 70g', '8901058000290', 14, 12, 0, 'pcs', 12, 'Snacks'],
  ['Basmati Rice (loose)', '20000001', 110, 92, 25.5, 'kg', 5, 'Grocery'],
  ['Surf Excel 1kg', '8901030865237', 145, 128, 12, 'pcs', 4, 'Household'],
];

// WhatsApp numbers in a range no real phone uses (91 + 9999 + 6 digits).
const SAMPLE_CUSTOMERS = [
  { phone: '919999000001', name: 'Test Customer One', promoOptIn: true, balancePaise: 0 },
  { phone: '919999000002', name: 'Test Customer Two (owes)', promoOptIn: false, balancePaise: 25000 },
];

const phone = String(process.env.QEVION_TEST_PHONE ?? '').replace(/\D/g, '');
const password = String(process.env.QEVION_TEST_PASSWORD ?? '');
if (phone.length !== 10 || password.length < 8) {
  console.error('set QEVION_TEST_PHONE (10 digits) and QEVION_TEST_PASSWORD (8+ characters) in server/.env');
  process.exit(1);
}

await connectDB();
try {
  let user = await User.findOne({ phone });
  if (user && user.name !== TEST_NAME) {
    console.error(`${phone} belongs to another account (${user.name || 'no name'}): pick another QEVION_TEST_PHONE`);
    process.exitCode = 1;
  } else {
    const passwordHash = await bcrypt.hash(password, 10);
    if (user) {
      user.passwordHash = passwordHash;
      user.mustChangePassword = false;
      await user.save();
    } else {
      user = await User.create({ name: TEST_NAME, phone, passwordHash, mustChangePassword: false });
    }
    let business = await Business.findOne({ ownerId: user._id, name: BUSINESS_NAME });
    if (!business) {
      business = await Business.create({ ownerId: user._id, name: BUSINESS_NAME, type: 'shop', attendanceEnabled: false });
    }
    business.set('addons.shopInventory', true);
    business.status = 'active';
    business.writeEnabled = true;
    await business.save();

    let seeded = '';
    if (!(await InventoryProduct.exists({ businessId: business._id }))) {
      for (const [name, barcode, price, cost, stockQty, unit, reorderLevel, category] of SAMPLE_PRODUCTS) {
        const product = await InventoryProduct.create({
          businessId: business._id, createdBy: user._id, name, barcode, unit, stockQty, reorderLevel, category,
          pricePaise: Math.round(price * 100), costPaise: Math.round(cost * 100),
        });
        if (stockQty > 0) {
          await InventoryStockMove.create({
            businessId: business._id, productId: product._id, delta: stockQty, after: stockQty,
            reason: 'opening', by: user._id, byName: TEST_NAME,
          });
        }
      }
      seeded += `, ${SAMPLE_PRODUCTS.length} sample products`;
    }
    if (!(await InventoryCustomer.exists({ businessId: business._id }))) {
      await InventoryCustomer.insertMany(SAMPLE_CUSTOMERS.map((c) => ({
        ...c, businessId: business._id, optInAt: c.promoOptIn ? new Date() : undefined,
      })));
      seeded += `, ${SAMPLE_CUSTOMERS.length} sample customers`;
    }
    console.log(`QEVION test account ready: ${phone} → "${BUSINESS_NAME}" (${business._id}), Shop inventory add-on on${seeded}`);
  }
} finally {
  await mongoose.disconnect();
}
