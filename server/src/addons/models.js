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
