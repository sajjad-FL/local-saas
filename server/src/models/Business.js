import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, index: true });

const businessSchema = new Schema({
  ownerId: ref('User'),
  name: { type: String, required: true },
  type: { type: String, enum: ['mess', 'tuition', 'gym', 'hostel', 'shop'], required: true },
  upiId: String,            // appended to reminder messages as a pay link
  reminderEveryDays: { type: Number, enum: [3, 5, 7], default: 3 },
  // platform admin can pause a business's service; owner and staff see the reason, data is kept
  status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
  suspendedAt: Date,
  suspendedReason: String,
  // platform admin can switch write operations off (view-only mode) while keeping read access
  writeEnabled: { type: Boolean, default: true },
  readOnlyAt: Date,
  readOnlyReason: String,
  adminNote: String, // only platform admins see this
  attendanceEnabled: { type: Boolean, default: true }, // owner can switch attendance off in Settings; records are kept
  salesEnabled: { type: Boolean, default: true }, // owner can hide selling (catalogue, Sell buttons, Sales page) in Settings
  attendanceChosen: { type: Boolean, default: false }, // the owner used the switch, so defaults never override it
  timezone: { type: String, default: 'Asia/Kolkata' }, // decides which day attendance falls on
  checkinToken: { type: String, index: { unique: true, sparse: true } }, // gym QR check-in secret; rotate to revoke
  staffIds: [ref('User')],  // full access except staff/UPI management
  // Paid extras, switched on only by the platform admin (Admin → business → Add-ons)
  addons: {
    productQr: { type: Boolean, default: false }, // ELQIVO app: products with photos and certificate QR codes
    storeQr: { type: Boolean, default: false },   // one QR for the shop: public page with review and social links
    shopInventory: { type: Boolean, default: false }, // QEVION app: barcode-scanned products, prices and stock
    waReminders: { type: Boolean, default: false }, // automatic WhatsApp reminders; each message costs money
  },
  // QEVION: what kind of shop (see addons/shopKinds.js). The app's words, fields and screens follow it.
  shopKind: { type: String, enum: ['general', 'medical', 'electrical', 'textile', 'eggs', 'motorparts', 'restaurant'], default: 'general' },
  storeSlug: { type: String, index: { unique: true, sparse: true } }, // public store page: /store/<storeSlug>
  storePage: { // what the store page shows; the owner fills it in Settings
    tagline: String,
    address: String,
    phone: String,
    whatsapp: String,
    googleReviewUrl: String,
    mapsUrl: String,
    instagram: String,
    facebook: String,
    youtube: String,
    website: String,
    email: String,
  },
  notifications: {
    renewalReminders: { type: Boolean, default: true },
    dailySummary: { type: Boolean, default: false },
    welcomeMessage: { type: Boolean, default: true },
    overdueAlerts: { type: Boolean, default: true },
  },
});

export const Business = model('Business', businessSchema);
export default Business;

