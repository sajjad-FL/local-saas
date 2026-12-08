import mongoose from 'mongoose';

const { Schema, model } = mongoose;

const userSchema = new Schema({
  name: String,
  phone: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' }, // admin = platform admin, granted with `npm run make-admin`
  // Accounts are made by the platform admin (or an owner, for staff) with a temporary password;
  // the app asks for a new one at the first sign-in.
  mustChangePassword: { type: Boolean, default: false },
});

export const User = model('User', userSchema);
export default User;

