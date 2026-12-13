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
const inventoryProductSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  barcode: { type: String, required: true }, // digits only, 8–14 (see barcode.js)
  pricePaise: { type: Number, required: true, min: 0 },
  stockQty: { type: Number, default: 0, min: 0 },
  brand: { type: String, trim: true, maxlength: 200 },
  category: { type: String, trim: true, maxlength: 200 },
  sku: { type: String, trim: true, maxlength: 200 },
  color: { type: String, trim: true, maxlength: 200 },
  notes: { type: String, trim: true, maxlength: 2000 },
  imageUrl: String, // public R2 URL under qevion/products/<businessId>/
}, { timestamps: true });
inventoryProductSchema.index({ businessId: 1, barcode: 1 }, { unique: true }); // one row per barcode per shop
inventoryProductSchema.index({ businessId: 1, createdAt: -1, _id: -1 }); // catalog list, newest first

export const InventoryProduct = model('InventoryProduct', inventoryProductSchema);
