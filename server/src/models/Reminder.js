import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, index: true });

const reminderSchema = new Schema({
  memberId: ref('Member'),
  businessId: ref('Business'),
  amount: Number,
  template: String, // which message, see services/whatsappService.js
  result: { type: String, enum: ['sent', 'unknown'], default: 'sent' }, // unknown = Authkey gave no clear answer
  sentAt: { type: Date, default: Date.now },
});

export const Reminder = model('Reminder', reminderSchema);
export default Reminder;

