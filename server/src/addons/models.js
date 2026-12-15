import mongoose from 'mongoose';

const { Schema, model } = mongoose;

// Product QR add-on (the ELQIVO app in elqivo/): fabric products with photos, each with a
// certificate serial whose QR opens a public page. Belongs to a business like everything else.
export const CLOTH_TYPES = ['Silk', 'Cotton', 'Linen', 'Georgette'];
export const AVAILABILITY = ['In stock', 'Low stock', 'Made to order'];

const elqivoProductSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  clothType: { type: String, enum: CLOTH_TYPES, default: 'Cotton' },
  categoryLabel: { type: String, trim: true, maxlength: 40 },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  availability: { type: String, enum: AVAILABILITY, default: 'In stock' },
  imageUrls: { type: [String], default: [] }, // public R2 URLs
  publicSlug: { type: String, required: true, unique: true },
  // Certificate serial (e.g. G-12345678). The QR the app prints encodes https://quivom.com/v/<qrCode>.
  qrCode: { type: String, required: true, unique: true },
}, { timestamps: true });

export const ElqivoProduct = model('ElqivoProduct', elqivoProductSchema);

// Shop inventory add-on (the QEVION app in QEVION/): barcode-scanned stock for a shop.
// Prices are whole paise so ₹ sums never drift; the app sends and shows rupees.
// Quantities are whole numbers for 'pcs'; items sold by weight or volume (kg, l…) allow 3 decimals.
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'm'];

const inventoryProductSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  barcode: { type: String, required: true }, // digits only, 8–14 (see barcode.js)
  pricePaise: { type: Number, required: true, min: 0 },
  costPaise: { type: Number, min: 0 }, // buying price; profit reports need it
  unit: { type: String, enum: UNITS, default: 'pcs' },
  stockQty: { type: Number, default: 0, min: 0 },
  reorderLevel: { type: Number, default: 0, min: 0 }, // 0 = no low-stock alert
  brand: { type: String, trim: true, maxlength: 200 },
  category: { type: String, trim: true, maxlength: 200 },
  sku: { type: String, trim: true, maxlength: 200 },
  color: { type: String, trim: true, maxlength: 200 },
  notes: { type: String, trim: true, maxlength: 2000 },
  imageUrl: String, // public R2 URL under qevion/products/<businessId>/
}, { timestamps: true });
inventoryProductSchema.index({ businessId: 1, barcode: 1 }, { unique: true }); // one row per barcode per shop
inventoryProductSchema.index({ businessId: 1, createdAt: -1, _id: -1 }); // catalog list, newest first
inventoryProductSchema.index({ businessId: 1, updatedAt: 1 }); // offline sync: what changed since

export const InventoryProduct = model('InventoryProduct', inventoryProductSchema);

// Every change to a product's stock, so the shop can see why a count is what it is.
export const STOCK_REASONS = ['opening', 'sale', 'return', 'cancel', 'stock_in', 'correction'];

const inventoryStockMoveSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'InventoryProduct', required: true },
  delta: { type: Number, required: true },
  after: Number, // stock right after this change
  reason: { type: String, enum: STOCK_REASONS, required: true },
  billId: { type: Schema.Types.ObjectId, ref: 'InventoryBill' },
  billNo: String,
  note: { type: String, trim: true, maxlength: 200 },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
  byName: String,
}, { timestamps: { createdAt: true, updatedAt: false } });
inventoryStockMoveSchema.index({ productId: 1, createdAt: -1 });

export const InventoryStockMove = model('InventoryStockMove', inventoryStockMoveSchema);

// Deleted products and customers, so phones working offline drop them on the next sync.
const inventoryTombstoneSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  kind: { type: String, enum: ['product', 'customer'], required: true },
  refId: { type: Schema.Types.ObjectId, required: true },
  at: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 180 }, // kept 180 days
});
inventoryTombstoneSchema.index({ businessId: 1, at: 1 });

export const InventoryTombstone = model('InventoryTombstone', inventoryTombstoneSchema);

// QEVION billing: a shop's customers, saved from bills by their WhatsApp number.
// promoOptIn is the customer's yes to offers on WhatsApp; promotions only go to them.
// balancePaise is what they owe the shop (credit / udhaar); below 0 is an advance.
const inventoryCustomerSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  phone: { type: String, required: true }, // WhatsApp number, digits with country code (91XXXXXXXXXX)
  name: { type: String, trim: true, maxlength: 100 },
  promoOptIn: { type: Boolean, default: false },
  optInAt: Date,
  billCount: { type: Number, default: 0 },
  totalSpentPaise: { type: Number, default: 0 },
  balancePaise: { type: Number, default: 0 },
  lastBillAt: Date,
  lastPromoAt: Date,
  lastReminderAt: Date,
}, { timestamps: true });
inventoryCustomerSchema.index({ businessId: 1, phone: 1 }, { unique: true });
inventoryCustomerSchema.index({ businessId: 1, lastBillAt: -1 });
inventoryCustomerSchema.index({ businessId: 1, updatedAt: 1 });

export const InventoryCustomer = model('InventoryCustomer', inventoryCustomerSchema);

const billLineSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: 'InventoryProduct' }, // empty for items not in the catalog
  name: { type: String, required: true },
  barcode: String,
  unit: { type: String, enum: UNITS, default: 'pcs' },
  qty: { type: Number, required: true, min: 0 },
  pricePaise: { type: Number, required: true, min: 0 },
  totalPaise: { type: Number, required: true, min: 0 },
  costPaise: Number, // buying price when sold (for profit); missing = unknown
  returnedQty: { type: Number, default: 0 },
}, { _id: false });

export const PAYMENT_MODES = ['cash', 'upi', 'card', 'other', 'credit'];
export const PAID_MODES = ['cash', 'upi', 'card', 'other'];

const billReturnSchema = new Schema({
  items: [{ _id: false, line: Number, qty: Number, amountPaise: Number }],
  refundPaise: { type: Number, required: true },
  refundMode: { type: String, enum: [...PAID_MODES, 'credit'], default: 'cash' }, // credit: taken off what they owe
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
}, { _id: false });

const inventoryBillSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  fy: String, // Indian financial year, e.g. 2026-27; numbers restart each April
  number: { type: Number, required: true }, // 1, 2, 3… within the financial year
  billNo: String, // 2026-27/0143
  clientId: String, // set by the phone; a resent offline bill is saved once
  soldAt: { type: Date, default: Date.now }, // when it was sold (an offline bill can be synced later)
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  customerId: { type: Schema.Types.ObjectId, ref: 'InventoryCustomer' },
  customerName: String,
  customerPhone: String,
  items: { type: [billLineSchema], default: [] },
  subtotalPaise: { type: Number, required: true },
  discountPaise: { type: Number, default: 0 },
  totalPaise: { type: Number, required: true },
  paymentMode: { type: String, enum: PAYMENT_MODES, default: 'cash' },
  paidPaise: Number, // paid at the counter; less than total only for credit bills
  paidMode: { type: String, enum: PAID_MODES }, // how the part paid now was paid, on a credit bill
  returns: { type: [billReturnSchema], default: [] },
  returnedPaise: { type: Number, default: 0 },
  note: { type: String, trim: true, maxlength: 500 },
  shareToken: { type: String, required: true, unique: true }, // public bill page: /bill/<shareToken>
  sentAt: Date, // last time it was sent on WhatsApp
  cancelledAt: Date, // cancelled bills keep their number; stock went back
}, { timestamps: true });
inventoryBillSchema.index({ businessId: 1, fy: 1, number: 1 }, { unique: true, name: 'bill_number_per_fy' });
inventoryBillSchema.index({ businessId: 1, soldAt: -1, _id: -1 });
inventoryBillSchema.index({ businessId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });
inventoryBillSchema.index({ customerId: 1, soldAt: -1 });

export const InventoryBill = model('InventoryBill', inventoryBillSchema);

// Money a customer paid towards what they owe.
const inventoryPaymentSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'InventoryCustomer', required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: PAID_MODES, default: 'cash' },
  note: { type: String, trim: true, maxlength: 200 },
  clientId: String,
  receivedAt: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
inventoryPaymentSchema.index({ customerId: 1, receivedAt: -1 });
inventoryPaymentSchema.index({ businessId: 1, receivedAt: -1 });
inventoryPaymentSchema.index({ businessId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

export const InventoryPayment = model('InventoryPayment', inventoryPaymentSchema);

// Next bill number per shop and financial year, handed out atomically.
const inventoryCounterSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
inventoryCounterSchema.index({ businessId: 1, key: 1 }, { unique: true });

export const InventoryCounter = model('InventoryCounter', inventoryCounterSchema);

// A WhatsApp offer message, sent by hand one customer at a time (wa.me links).
export const AUDIENCES = ['all', 'inactive30', 'top'];

const inventoryPromotionSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  message: { type: String, required: true, maxlength: 1000 },
  audience: { type: String, enum: AUDIENCES, default: 'all' },
  audienceIds: { type: [Schema.Types.ObjectId], default: [] }, // who it was for, fixed when created
  audienceCount: { type: Number, default: 0 },
  sentTo: { type: [Schema.Types.ObjectId], default: [] }, // customers it was sent to
}, { timestamps: true });

export const InventoryPromotion = model('InventoryPromotion', inventoryPromotionSchema);

// The shop's QEVION settings: what is printed on bills, the UPI ID for the QR, and switches.
const inventoryShopSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
  address: { type: String, trim: true, maxlength: 300 },
  phone: { type: String, trim: true, maxlength: 20 },
  upiId: { type: String, trim: true, maxlength: 60 },
  billFooter: { type: String, trim: true, maxlength: 200 },
  creditEnabled: { type: Boolean, default: false }, // udhaar: bills paid later, balances, reminders
  paper: { type: String, enum: ['58', '80', 'a4'], default: '80' },
}, { timestamps: true });

export const InventoryShop = model('InventoryShop', inventoryShopSchema);

// Someone asked, from the app, for their account and data to be deleted (Play Store rule).
const accountDeletionRequestSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  phone: String,
  reason: { type: String, trim: true, maxlength: 500 },
  source: { type: String, default: 'qevion' },
  doneAt: Date,
}, { timestamps: true });

export const AccountDeletionRequest = model('AccountDeletionRequest', accountDeletionRequestSchema);

// Bills made before financial-year numbering: give them a year, a bill number and a sale time,
// and drop the old one-number-per-shop index so a new year can start again at 1.
export async function migrateInventory() {
  // Raw update: loading through the model would fill soldAt with "now" from its default.
  await InventoryBill.collection.updateMany(
    { $or: [{ fy: { $exists: false } }, { soldAt: { $exists: false } }, { paidPaise: { $exists: false } }] },
    [{ $set: {
      soldAt: { $ifNull: ['$soldAt', '$createdAt'] },
      fy: { $ifNull: ['$fy', 'legacy'] },
      billNo: { $ifNull: ['$billNo', { $toString: '$number' }] },
      paidPaise: { $ifNull: ['$paidPaise', '$totalPaise'] },
    } }],
  );
  const indexes = await InventoryBill.collection.indexes().catch(() => []);
  if (indexes.some((i) => i.name === 'businessId_1_number_1')) {
    await InventoryBill.collection.dropIndex('businessId_1_number_1');
  }
  await InventoryBill.syncIndexes();
}
