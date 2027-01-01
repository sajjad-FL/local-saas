import cron from 'node-cron';
import { Subscription } from '../models/index.js';
import { rollForward, recomputeDues, createDues } from './billingService.js';
import { sendReminders } from './reminderService.js';
import { whatsappReady } from './whatsappService.js';

// For every active subscription whose period has ended, create the next due(s)
// and advance the period. Safe to run any number of times.
export async function rollCycles(now = new Date()) {
  const subs = await Subscription.find({ status: 'active', periodEnd: { $lte: now } })
    .populate('planId memberId');
  for (const sub of subs) {
    if (!sub.memberId || sub.memberId.status !== 'active' || !sub.planId) continue;
    const periods = rollForward(sub.periodEnd, sub.planId.cycleDays, now, sub.anchorDay);
    await createDues(sub, sub.memberId, sub.amount ?? sub.planId.amount, periods); // custom rent wins
    Object.assign(sub, periods.at(-1));
    await sub.save();
    await recomputeDues(sub.memberId._id); // advance payments cover new dues
  }
  if (subs.length) console.log(`rolled ${subs.length} subscription(s)`);
}

export function startCron() {
  cron.schedule('0 1 * * *', () => rollCycles().catch(console.error));
  if (!whatsappReady()) return console.log('auto-reminders off — set AUTHKEY to enable');
  // 10 AM in India whatever the server's clock says; bill anything that fell due this morning first
  cron.schedule('0 10 * * *', async () => {
    try {
      await rollCycles();
      await sendReminders();
    } catch (err) {
      console.error('reminders', err);
    }
  }, { timezone: 'Asia/Kolkata' });
}
