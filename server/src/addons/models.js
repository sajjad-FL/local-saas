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

export const PRODUCT_KINDS = ['goods', 'service'];
export const MAX_PACKS = 6;

// GST rates a product can carry (prices are tax-inclusive). 0.25 and 3: diamonds, gold.
export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

const packSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 }, // Tray, Dozen, Coil, Box
  size: { type: Number, required: true, min: 0 }, // how many of the product's unit are in one
  pricePaise: { type: Number, required: true, min: 0 },
  wholesalePricePaise: { type: Number, min: 0 },
}, { _id: false });

// One delivery of a medicine (or anything with an expiry): its batch number, expiry and how
// many of the product's unit are left from it. A product's stockQty is the sum of its batches.
const batchSchema = new Schema({
  batchNo: { type: String, required: true, trim: true, maxlength: 40 },
  expiry: Date, // the last day it can be sold (end of the month printed on the strip); empty = none
  qty: { type: Number, required: true, min: 0 },
  mrpPaise: { type: Number, min: 0 },
  costPaise: { type: Number, min: 0 },
  receivedAt: { type: Date, default: Date.now },
}, { _id: false });
export const MAX_BATCHES = 60;

const inventoryProductSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  barcode: { type: String, required: true }, // digits only, 8–14 (see barcode.js)
  pricePaise: { type: Number, required: true, min: 0 },
  costPaise: { type: Number, min: 0 }, // buying price; profit reports need it
  unit: { type: String, enum: UNITS, default: 'pcs' },
  stockQty: { type: Number, default: 0, min: 0 },
  // Added with no stock and none received yet (e.g. from the starter list): not counted as out or low until the first stock arrives.
  neverStocked: { type: Boolean },
  reorderLevel: { type: Number, default: 0, min: 0 }, // 0 = no low-stock alert
  brand: { type: String, trim: true, maxlength: 200 },
  category: { type: String, trim: true, maxlength: 200 },
  sku: { type: String, trim: true, maxlength: 200 },
  color: { type: String, trim: true, maxlength: 200 },
  notes: { type: String, trim: true, maxlength: 2000 },
  imageUrl: String, // public R2 URL under qevion/products/<businessId>/
  // Second price for trade buyers (shops, hotels, contractors): used for customers set to wholesale.
  wholesalePricePaise: { type: Number, min: 0 },
  // A dish sold by the piece (the price above) and also by weight: its price and cost for 1 kg. Dishes only: nothing is counted in stock.
  kgPricePaise: { type: Number, min: 0 },
  kgCostPaise: { type: Number, min: 0 },
  // Bigger ways to sell it, taken from the same stock: a tray of 30 eggs, a 90 m coil of wire.
  packs: { type: [packSchema], default: [] },
  // service: labour or a charge (fan fitting, repair); sold like an item, never counted in stock.
  kind: { type: String, enum: PRODUCT_KINDS, default: 'goods' },
  favorite: { type: Boolean, default: false }, // a tap button on the Sell screen
  // Medicines: stock is kept per batch with its expiry, and sold first-to-expire.
  tracksBatches: { type: Boolean, default: false },
  batches: { type: [batchSchema], default: [] },
  batchRev: { type: Number, default: 0 }, // bumped on every batch change, so two sales can't both take the same strip
  // Tax invoice: the GST rate inside the price (prices include tax), its HSN code, and the
  // printed MRP (a price below it shows as "You saved" on the bill).
  gstRate: { type: Number, enum: [...GST_RATES, null] },
  hsn: { type: String, trim: true, maxlength: 8 },
  mrpPaise: { type: Number, min: 0 },
}, { timestamps: true });
inventoryProductSchema.index({ businessId: 1, barcode: 1 }, { unique: true }); // one row per barcode per shop
inventoryProductSchema.index({ businessId: 1, createdAt: -1, _id: -1 }); // catalog list, newest first
inventoryProductSchema.index({ businessId: 1, updatedAt: 1 }); // offline sync: what changed since

export const InventoryProduct = model('InventoryProduct', inventoryProductSchema);

// Every change to a product's stock, so the shop can see why a count is what it is.
export const STOCK_REASONS = ['opening', 'sale', 'return', 'cancel', 'stock_in', 'correction', 'expired', 'supplier_return', 'damaged'];

const inventoryStockMoveSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'InventoryProduct', required: true },
  delta: { type: Number, required: true },
  after: Number, // stock right after this change
  reason: { type: String, enum: STOCK_REASONS, required: true },
  billId: { type: Schema.Types.ObjectId, ref: 'InventoryBill' },
  billNo: String,
  note: { type: String, trim: true, maxlength: 200 },
  // damaged only: what was lost, kept here so reports stay right after a price change or a delete
  name: String,
  unit: String,
  lossPaise: Number, // at cost; missing when the product had no cost price
  undoneAt: Date, // entered by mistake: stock went back, no loss
  by: { type: Schema.Types.ObjectId, ref: 'User' },
  byName: String,
}, { timestamps: { createdAt: true, updatedAt: false } });
inventoryStockMoveSchema.index({ productId: 1, createdAt: -1 });
inventoryStockMoveSchema.index({ businessId: 1, createdAt: -1 }, { partialFilterExpression: { reason: 'damaged' } }); // reports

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
// promoOptIn: gets offers on WhatsApp. On for a new customer; off once they say no, and then it stays off.
// balancePaise is what they owe the shop (credit / udhaar); below 0 is an advance.
const inventoryCustomerSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  phone: { type: String, required: true }, // WhatsApp number, digits with country code (91XXXXXXXXXX)
  name: { type: String, trim: true, maxlength: 100 },
  promoOptIn: { type: Boolean, default: true },
  optInAt: Date,
  billCount: { type: Number, default: 0 },
  totalSpentPaise: { type: Number, default: 0 },
  balancePaise: { type: Number, default: 0 },
  lastBillAt: Date,
  lastPromoAt: Date,
  lastReminderAt: Date,
  priceLevel: { type: String, enum: ['retail', 'wholesale'], default: 'retail' }, // wholesale: trade prices on their bills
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
  // Sold as a pack (2 trays): qty counts packs, each takes packSize of the product's baseUnit.
  packName: String,
  detail: String, // size / part no. / salt, by kind of shop (shopKinds.lineDetail)
  gstRate: Number, // GST % inside the price when sold (tax invoice breakup)
  hsn: String,
  mrpPaise: Number, // MRP of what was sold (per pack for a pack), for "You saved"
  packSize: Number,
  baseUnit: { type: String, enum: UNITS },
  service: Boolean, // labour or a charge: no stock taken or put back
  // Which batches the units came from (first to expire), for the bill and for returns.
  batches: [{ _id: false, batchNo: String, expiry: Date, units: Number, back: { type: Number, default: 0 } }],
}, { _id: false });

export const PAYMENT_MODES = ['cash', 'upi', 'card', 'other', 'credit'];
export const PAID_MODES = ['cash', 'upi', 'card', 'other'];

const billReturnSchema = new Schema({
  items: [{ _id: false, line: Number, qty: Number, amountPaise: Number, damaged: Boolean }], // damaged: thrown away, not back in stock
  refundPaise: { type: Number, required: true },
  refundMode: { type: String, enum: [...PAID_MODES, 'credit'], default: 'cash' }, // credit: taken off what they owe
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
}, { _id: false });

export const ORDER_TYPES = ['dinein', 'takeaway', 'delivery'];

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
  // Restaurants: how the food went out, and the table for dine-in.
  orderType: { type: String, enum: ORDER_TYPES },
  tableNo: { type: String, trim: true, maxlength: 12 },
  cashierName: { type: String, trim: true, maxlength: 40 }, // who made the bill, as printed on it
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

// QEVION supplier dues: who the shop buys from and what it still owes them.
// balancePaise is what the shop owes this supplier; below 0 is an advance paid to them.
const inventorySupplierSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  nameKey: { type: String, required: true }, // lower-case name: one supplier per name
  phone: String, // WhatsApp number with country code, optional
  note: { type: String, trim: true, maxlength: 200 },
  balancePaise: { type: Number, default: 0 },
  totalPurchasedPaise: { type: Number, default: 0 },
  lastPurchaseAt: Date,
  lastPaidAt: Date,
}, { timestamps: true });
inventorySupplierSchema.index({ businessId: 1, nameKey: 1 }, { unique: true });
inventorySupplierSchema.index({ businessId: 1, balancePaise: -1 });

export const InventorySupplier = model('InventorySupplier', inventorySupplierSchema);

// One line of a supplier's account: a purchase (their bill: we owe more) or a payment to them.
export const SUPPLIER_ENTRY_KINDS = ['purchase', 'payment', 'return']; // return: goods sent back, owed less
const inventorySupplierEntrySchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'InventorySupplier', required: true },
  kind: { type: String, enum: SUPPLIER_ENTRY_KINDS, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: PAID_MODES }, // payments
  billNo: { type: String, trim: true, maxlength: 40 }, // purchases: the supplier's bill number
  units: Number, // purchases from Stock in: how many units arrived
  note: { type: String, trim: true, maxlength: 200 },
  clientId: String,
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
inventorySupplierEntrySchema.index({ supplierId: 1, at: -1 });
inventorySupplierEntrySchema.index({ businessId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

export const InventorySupplierEntry = model('InventorySupplierEntry', inventorySupplierEntrySchema);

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

// A product advertised in an offer, as it was when the offer was made (see offers.js).
const promotionAdSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: 'InventoryProduct', required: true },
  name: { type: String, required: true, maxlength: 200 },
  unit: { type: String, enum: UNITS, default: 'pcs' },
  pricePaise: { type: Number, required: true, min: 0 }, // the usual price
  offerPricePaise: { type: Number, min: 0 }, // the special price, below the usual one
  details: { type: String, maxlength: 500 },
  photos: { type: [String], default: [] }, // the ad's own copies, the main one (WhatsApp's card) first
  endsAt: Date, // end of the last day; after it the page says the offer has ended
}, { _id: false });

const inventoryPromotionSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  message: { type: String, required: true, maxlength: 1000 },
  audience: { type: String, enum: AUDIENCES, default: 'all' },
  audienceIds: { type: [Schema.Types.ObjectId], default: [] }, // who it was for, fixed when created
  audienceCount: { type: Number, default: 0 },
  sentTo: { type: [Schema.Types.ObjectId], default: [] }, // customers it was sent to
  ad: { type: promotionAdSchema, default: undefined },
  shareToken: String, // the ad's public page: /api/offer/<shareToken>
}, { timestamps: true });
inventoryPromotionSchema.index({ shareToken: 1 }, { unique: true, sparse: true });

export const InventoryPromotion = model('InventoryPromotion', inventoryPromotionSchema);

// The shop's QEVION settings: what is printed on bills, the UPI ID for the QR, and switches.
const inventoryShopSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
  address: { type: String, trim: true, maxlength: 300 },
  phone: { type: String, trim: true, maxlength: 40 }, // room for two numbers: 95234 53222 / 95234 52888
  upiId: { type: String, trim: true, maxlength: 60 },
  billFooter: { type: String, trim: true, maxlength: 200 },
  billNoStyle: { type: String, enum: ['fy', 'short'], default: 'fy' }, // fy: 2026-27/0143 · short: 143
  creditEnabled: { type: Boolean, default: false }, // udhaar: bills paid later, balances, reminders
  paper: { type: String, enum: ['58', '80', 'a4'], default: '80' },
  wholesaleEnabled: { type: Boolean, default: false }, // second price for trade buyers
  batchesEnabled: { type: Boolean, default: false }, // medical stores: batches and expiry on stock and bills
  licenceNo: { type: String, trim: true, maxlength: 60 }, // drug licence number, printed on bills
  gstin: { type: String, trim: true, uppercase: true, maxlength: 15 }, // set: bills become tax invoices with a GST breakup
  sectionOrder: { type: [String], default: undefined }, // the menu's sections (item categories), top first; ones not in it come after
  wholesaleLabel: { type: String, trim: true, maxlength: 20 }, // what this shop calls it: Wholesale, Contractor, Dealer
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
