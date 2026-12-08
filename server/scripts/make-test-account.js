// Create (or reset) a test business owner for the ELQIVO app. Run on the server, never from the app:
//   npm run make-test-account
// Reads TEST_ACCOUNT_PHONE and TEST_ACCOUNT_PASSWORD from server/.env. Makes the user, a shop
// business with the Product QR (ELQIVO app) add-on switched on, and no "change password" prompt.
// Running it again resets the password and switches the add-on back on; it never touches an
// account it didn't make (the user's name must be TEST_NAME).
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { Business, User } from '../src/models/index.js';

const TEST_NAME = 'ELQIVO Test Owner';
const BUSINESS_NAME = 'ELQIVO Test Shop';

const phone = String(process.env.TEST_ACCOUNT_PHONE ?? '').replace(/\D/g, '');
const password = String(process.env.TEST_ACCOUNT_PASSWORD ?? '');
if (phone.length !== 10 || password.length < 8) {
  console.error('set TEST_ACCOUNT_PHONE (10 digits) and TEST_ACCOUNT_PASSWORD (8+ characters) in server/.env');
  process.exit(1);
}

await connectDB();
try {
  let user = await User.findOne({ phone });
  if (user && user.name !== TEST_NAME) {
    console.error(`${phone} belongs to a real account (${user.name || 'no name'}): pick another TEST_ACCOUNT_PHONE`);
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
    business.addons = { ...business.addons?.toObject?.(), productQr: true };
    business.status = 'active';
    business.writeEnabled = true;
    await business.save();
    console.log(`test account ready: ${phone} → "${BUSINESS_NAME}" (${business._id}), Product QR add-on on`);
  }
} finally {
  await mongoose.disconnect();
}
