import { Business, Member, Reminder, Subscription, Due, Payment, Room } from '../models/index.js';
import { remainingByDue } from './billingService.js';
import { TEMPLATES, indianMobile, sendTemplate } from './whatsappService.js';

const DAY = 86400000;
const SLACK = 3600000; // the job never starts at the exact same second, so "3 days ago" allows an hour
export const AHEAD_DAYS = 3; // heads-up this many days before a gym plan ends or rent is due

const rupees = (n) => Math.round(n).toLocaleString('en-IN');
const day = (date, timeZone) => new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone });

/**
 * Pure: the reminder this member should get now, or null.
 * owed: what is unpaid, oldest first: [{ amount, dueDate, kind }]. credit: paid in advance.
 */
export function pickReminder({ biz, member, owed, credit = 0, sub, fee, roomNo, now }) {
  const tz = biz.timezone || 'Asia/Kolkata';
  const place = roomNo ? `Room ${roomNo}, ${biz.name}` : biz.name;
  const late = owed.filter((d) => d.amount > 0 && new Date(d.dueDate) <= now);
  if (late.length) {
    const amount = late.reduce((sum, d) => sum + d.amount, 0);
    if (Math.round(amount) < 1) return null;
    // "your rent" only when rent is all they owe
    return biz.type === 'hostel' && late.every((d) => d.kind !== 'sale')
      ? { template: 'rentOverdue', amount, values: [member.name, rupees(amount), place, day(late[0].dueDate, tz)] }
      : { template: 'paymentDue', amount, values: [member.name, rupees(amount), biz.name] };
  }
  const end = sub?.periodEnd && new Date(sub.periodEnd);
  if (!['gym', 'hostel'].includes(biz.type) || !end || end <= now || end - now > AHEAD_DAYS * DAY) return null;
  const amount = (fee || 0) - credit;
  if (owed.some((d) => d.amount > 0) || Math.round(amount) < 1) return null; // already billed, or paid in advance
  return biz.type === 'gym'
    ? { template: 'planExpiring', amount, values: [member.name, biz.name, day(end, tz), rupees(amount)] }
    : { template: 'rentDue', amount, values: [member.name, rupees(amount), place, day(end, tz)] };
}

// Everyone in one business who should get a reminder now
async function remindersFor(biz, now) {
  const businessId = biz._id;
  const since = new Date(now - (biz.reminderEveryDays || 3) * DAY + SLACK);
  const [members, recent, dues, payments, rooms] = await Promise.all([
    Member.find({ businessId, status: 'active', phone: { $nin: [null, ''] } }),
    Reminder.find({ businessId, sentAt: { $gte: since } }),
    Due.find({ businessId }).sort('dueDate').lean(),
    Payment.find({ businessId }).lean(),
    Room.find({ businessId }).lean(),
  ]);
  const subs = await Subscription.find({ memberId: { $in: members.map((m) => m._id) }, status: 'active' }).populate('planId');
  const reminded = new Set(recent.map((r) => String(r.memberId)));
  const left = remainingByDue(dues, payments);
  const subBy = new Map(subs.map((s) => [String(s.memberId), s]));
  const roomBy = new Map(rooms.map((r) => [String(r._id), r.roomNo]));
  const duesBy = new Map();
  const balance = new Map();
  const add = (id, n) => balance.set(id, (balance.get(id) || 0) + n);
  for (const d of dues) {
    const id = String(d.memberId);
    if (!duesBy.has(id)) duesBy.set(id, []);
    duesBy.get(id).push({ amount: left.get(String(d._id)), dueDate: d.dueDate, kind: d.kind });
    add(id, d.amount);
  }
  for (const p of payments) add(String(p.memberId), -p.amount);

  const out = [];
  for (const member of members) {
    const id = String(member._id);
    const mobile = indianMobile(member.phone);
    if (!mobile || reminded.has(id)) continue;
    const sub = subBy.get(id);
    const pick = pickReminder({
      biz, member, now, sub,
      owed: duesBy.get(id) || [],
      credit: Math.max(0, -(balance.get(id) || 0)),
      fee: sub?.amount ?? sub?.planId?.amount,
      roomNo: roomBy.get(String(member.roomId)),
    });
    if (pick) out.push({ member, mobile, ...pick });
  }
  return out;
}

let running = false;

/**
 * Send today's reminders. Only for businesses where the admin switched "WhatsApp reminders" on and
 * the owner has not turned them off; each member at most once per the business's spacing (3/5/7 days).
 */
export async function sendReminders(now = new Date(), { send = sendTemplate } = {}) {
  if (running) return null;
  running = true;
  const count = { sent: 0, unknown: 0, refused: 0 };
  try {
    // Meta limits how many people a number may message in 24 hours (250 for a new number)
    const limit = Number(process.env.WA_DAILY_LIMIT) || 200;
    let room = limit - await Reminder.countDocuments({ sentAt: { $gte: new Date(now - DAY + SLACK) } });
    const businesses = await Business.find({
      'addons.waReminders': true,
      'notifications.renewalReminders': { $ne: false },
      status: { $ne: 'suspended' },
      writeEnabled: { $ne: false },
      $nor: [{ type: 'shop', 'addons.shopInventory': true }], // a billing shop has no reminder settings
    });
    for (const biz of businesses) {
      for (const r of await remindersFor(biz, now)) {
        if (room <= 0) {
          console.warn(`reminders: stopped at the daily limit of ${limit}; the rest go out tomorrow`);
          return count;
        }
        const { result, reason, stop } = await send(r.mobile, TEMPLATES[r.template], r.values);
        count[result] += 1;
        if (result !== 'sent') console.error(`reminder ${r.template} for member ${r.member._id}: ${result}, ${reason}`);
        if (result !== 'refused') {
          // no clear answer counts as sent: better one message missed than the same one every day
          room -= 1;
          await Reminder.create({ memberId: r.member._id, businessId: biz._id, amount: r.amount, template: r.template, result, sentAt: now });
        }
        if (stop) {
          console.error('reminders: Authkey refused the account (check AUTHKEY and the balance); stopped');
          return count;
        }
      }
    }
    return count;
  } finally {
    running = false;
    console.log(`reminders: ${count.sent} sent, ${count.unknown} unclear, ${count.refused} refused`);
  }
}
