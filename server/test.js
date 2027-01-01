import assert from 'node:assert';
import { dueStatuses, dueRemaining, rollForward, addPlanCycle, ledger, csv } from './src/services/billingService.js';
import { summarizePeriod, monthsBetween } from './src/services/reportService.js';
import { localDay, addDays, phoneKey, summarize as summarizeAttendance, isDay, detectColumns, findHeaderRow, parseWallTime, wallToUtc, buildPunches, firstPunchPerDay } from './src/services/attendanceService.js';

const utc = (s) => new Date(`${s}T00:00:00.000Z`);

// payment allocation: oldest due first, partials and advances
const dues = [{ amount: 100 }, { amount: 100 }];
assert.deepEqual(dueStatuses(dues, 0), ['unpaid', 'unpaid']);
assert.deepEqual(dueStatuses(dues, 100), ['paid', 'unpaid']);
assert.deepEqual(dueStatuses(dues, 150), ['paid', 'partial']);
assert.deepEqual(dueStatuses(dues, 250), ['paid', 'paid']); // overpaid = advance
assert.deepEqual(dueStatuses([], 500), []);
assert.deepEqual(dueRemaining(dues, 150), [0, 50]);
assert.deepEqual(dueRemaining(dues, 0), [100, 100]);
assert.deepEqual(dueRemaining(dues, 999), [0, 0]);

// cycle roll: catches up multiple missed cycles, no-op when period is current
const periods = rollForward(utc('2026-01-01'), 30, utc('2026-02-15'));
assert.equal(periods.length, 2);
assert.deepEqual(periods[0], { periodStart: utc('2026-01-01'), periodEnd: utc('2026-02-01') });
assert.deepEqual(periods[1].periodEnd, utc('2026-03-01'));
assert.equal(rollForward(utc('2026-01-01'), 30, utc('2025-12-31')).length, 0);

// month-end: clamp to the short month, then snap back to the anchor day (no Jan 31 → Mar 3)
assert.deepEqual(addPlanCycle(utc('2026-01-31'), 30), utc('2026-02-28'));
assert.deepEqual(addPlanCycle(utc('2028-01-31'), 30), utc('2028-02-29')); // leap year
const monthEnd = rollForward(utc('2026-01-31'), 30, utc('2026-04-15'), 31).map((p) => p.periodEnd);
assert.deepEqual(monthEnd, [utc('2026-02-28'), utc('2026-03-31'), utc('2026-04-30')]);
assert.deepEqual(addPlanCycle(utc('2026-11-30'), 90), utc('2027-02-28')); // quarterly across a year
assert.deepEqual(addPlanCycle(utc('2028-02-29'), 365), utc('2029-02-28')); // yearly from leap day

// day-count cycles stay plain day counts
assert.deepEqual(addPlanCycle(utc('2026-01-01'), 7), utc('2026-01-08'));
assert.deepEqual(addPlanCycle(utc('2026-02-25'), 15), utc('2026-03-12'));

// ledger: oldest first, running balance, same-day due before the payment that clears it
const rows = ledger(
  [{ _id: 'd1', dueDate: utc('2026-01-01'), amount: 1000 }, { _id: 'd2', dueDate: utc('2026-02-01'), amount: 1000 }],
  [{ _id: 'p1', date: utc('2026-02-01'), amount: 1500, mode: 'upi' }, { _id: 'p0', date: utc('2026-01-05'), amount: 400 }],
);
assert.deepEqual(rows.map((r) => r.id), ['d1', 'p0', 'd2', 'p1']);
assert.deepEqual(rows.map((r) => r.balance), [1000, 600, 1600, 100]);
assert.deepEqual(ledger([], []), []);

// money report: received − expenses = profit; pending is what's still unpaid of the period's fees
{
  const IST = -330; // getTimezoneOffset() in India
  const from = new Date('2026-09-30T18:30:00Z'); // 1 Oct 00:00 IST
  const to = new Date('2026-11-30T18:29:59Z');   // 30 Nov 23:59 IST
  const r = summarizePeriod({
    payments: [
      { amount: 1500, date: new Date('2026-10-05T10:00:00Z'), mode: 'upi' },
      { amount: 500, date: new Date('2026-10-31T19:00:00Z'), mode: 'cash' }, // 1 Nov 00:30 IST: November
      { amount: 999, date: new Date('2026-09-15T10:00:00Z'), mode: 'cash' }, // before the period
    ],
    expenses: [
      { amount: 3000, date: new Date('2026-10-01T05:00:00Z'), category: 'rent' },
      { amount: 200, date: new Date('2026-11-10T05:00:00Z') },
      { amount: 700, date: new Date('2026-11-11T05:00:00Z'), category: 'other', label: 'Generator diesel' },
    ],
    dues: [{ _id: 'a', amount: 1500, dueDate: new Date('2026-10-01T00:00:00Z') }, { _id: 'b', amount: 1500, dueDate: new Date('2026-11-01T00:00:00Z') }],
    remaining: (d) => (d._id === 'b' ? 1000 : 0),
    from, to, tzOffset: IST,
  });
  assert.equal(r.received, 2000);
  assert.equal(r.expenses, 3900);
  assert.equal(r.profit, -1900); // a loss
  assert.equal(r.billed, 3000);
  assert.equal(r.pending, 1000);
  assert.deepEqual(r.byMode, { upi: 1500, cash: 500 });
  assert.deepEqual(r.byCategory, { rent: 3000, other: 200, 'Generator diesel': 700 });
  assert.deepEqual(r.months, [
    { key: '2026-10', received: 1500, expenses: 3000, profit: -1500, pending: 0 },
    { key: '2026-11', received: 500, expenses: 900, profit: -400, pending: 1000 },
  ]);
  assert.deepEqual(monthsBetween(new Date('2026-11-15T00:00:00Z'), new Date('2027-02-01T00:00:00Z')), ['2026-11', '2026-12', '2027-01', '2027-02']);
}

// attendance: days in the business's timezone, phone matching, counts
assert.equal(localDay(new Date('2026-10-15T19:00:00Z'), 'Asia/Kolkata'), '2026-10-16'); // 00:30 IST next day
assert.equal(localDay(new Date('2026-10-15T18:00:00Z'), 'Asia/Kolkata'), '2026-10-15'); // 23:30 IST
assert.equal(addDays('2026-10-01', -1), '2026-09-30');
assert.equal(addDays('2028-02-28', 1), '2028-02-29');
assert.equal(phoneKey('+91 98765-43210'), '9876543210');
assert.equal(phoneKey('09876543210'), '9876543210');
assert.equal(phoneKey(null), '');
assert.ok(isDay('2026-10-16') && !isDay('2026-13-01') && !isDay('16-10-2026') && !isDay(undefined));
assert.deepEqual(
  summarizeAttendance([
    { day: '2026-10-01', status: 'present' }, { day: '2026-10-02', status: 'absent' },
    { day: '2026-10-05', status: 'present' }, { day: '2026-09-30', status: 'present' },
  ], '2026-10-01', '2026-10-31'),
  { present: 2, absent: 1, marked: 3, lastPresent: '2026-10-05' },
);

// biometric exports: column detection across eSSL / ZKTeco layouts, Indian dates, first punch a day
{
  // eSSL-style log with title rows above the table
  const essl = [
    ['KK Fitness'], ['Attendance Logs 01/10/2026 - 16/10/2026'], [],
    ['Sr No', 'Employee Code', 'Employee Name', 'Log Date Time', 'Direction'],
    ['1', '17', 'Sajjad', '16/10/2026 06:42:10', 'in'],
    ['2', '17', 'Sajjad', '16/10/2026 07:55:00', 'out'],
    ['3', '4', 'Ravi Kumar', '15/10/2026 05:58 PM', 'in'],
    ['4', '', '', '', ''],
    ['5', '9', 'Bad Row', 'not a date', 'in'],
  ];
  const h = findHeaderRow(essl);
  assert.equal(h, 3);
  const cols = detectColumns(essl[h]);
  assert.deepEqual([cols.id, cols.name, cols.datetime], [1, 2, 3]);
  const { punches, skipped } = buildPunches(essl.slice(h + 1), cols, 'Asia/Kolkata');
  assert.equal(punches.length, 3);
  assert.equal(skipped, 1); // the unreadable date; the blank row isn't counted
  assert.equal(punches[0].day, '2026-10-16');
  assert.equal(punches[0].at.toISOString(), '2026-10-16T01:12:10.000Z'); // 06:42 IST
  assert.equal(punches[2].at.toISOString(), '2026-10-15T12:28:00.000Z'); // 5:58 PM IST
  const first = firstPunchPerDay(punches);
  assert.equal(first.length, 2);
  assert.equal(first.find((p) => p.machineId === '17').at.toISOString(), '2026-10-16T01:12:10.000Z');

  // ZKTeco-style daily summary: separate Date and In Time; an empty In Time means no punch
  const zk = [['AC-No.', 'Name', 'Date', 'In Time', 'Out Time'], ['4', 'Ravi', '2026-10-14', '18:05', '19:30'], ['4', 'Ravi', '2026-10-15', '', '']];
  const zc = detectColumns(zk[0]);
  assert.deepEqual([zc.id, zc.date, zc.time, zc.datetime], [0, 2, 3, -1]);
  const zp = buildPunches(zk.slice(1), zc, 'Asia/Kolkata');
  assert.equal(zp.punches.length, 1);
  assert.equal(zp.skipped, 0); // a day with no punch isn't an error
  assert.equal(zp.punches[0].day, '2026-10-14');

  // date formats
  assert.deepEqual(parseWallTime('16-Oct-2026 6:42 am'), { day: '2026-10-16', hh: 6, mm: 42, ss: 0 });
  assert.deepEqual(parseWallTime('2026/10/16 12:05:09 AM'), { day: '2026-10-16', hh: 0, mm: 5, ss: 9 });
  assert.deepEqual(parseWallTime('05.11.26 21:00'), { day: '2026-11-05', hh: 21, mm: 0, ss: 0 }); // day first
  assert.equal(parseWallTime('31/02/2026 10:00'), null); // no such day
  assert.equal(parseWallTime('16/10/2026'), null); // a date without a time isn't a punch
  assert.equal(wallToUtc({ day: '2026-10-16', hh: 0, mm: 30, ss: 0 }, 'Asia/Kolkata').toISOString(), '2026-10-15T19:00:00.000Z');
  // separate columns: a Date cell that also shows 00:00 must not turn the punch into midnight
  const sep = buildPunches([['7', '16/10/2026 00:00', '06:42']], { id: 0, name: -1, datetime: -1, date: 1, time: 2 }, 'Asia/Kolkata');
  assert.equal(sep.punches[0].at.toISOString(), '2026-10-16T01:12:00.000Z');
}

// csv: quoting, escaped quotes, null-safe
assert.equal(csv([['a', 'b"c'], [1, null]]), '"a","b""c"\r\n"1",""');

console.log('all checks passed');

// QEVION billing: WhatsApp numbers, bill totals and message text
{
  const { normalizeWhatsApp, billTotals, billMessage, promoMessage, startOfDay, waLink } = await import('./src/addons/billing.js');
  assert.equal(normalizeWhatsApp('98765 43210'), '919876543210');
  assert.equal(normalizeWhatsApp('+91 98765-43210'), '919876543210');
  assert.equal(normalizeWhatsApp('09876543210'), '919876543210');
  assert.equal(normalizeWhatsApp('0091 9876543210'), '919876543210');
  assert.equal(normalizeWhatsApp('1234567890'), null); // not an Indian mobile
  assert.equal(normalizeWhatsApp('12'), null);
  assert.equal(normalizeWhatsApp('+44 7700 900123'), '447700900123');

  const t = billTotals([{ qty: 2, pricePaise: 5000 }, { qty: 1, pricePaise: 2550 }], 1000);
  assert.deepEqual(t.items.map((l) => l.totalPaise), [10000, 2550]);
  assert.equal(t.subtotalPaise, 12550);
  assert.equal(t.totalPaise, 11550);
  assert.equal(billTotals([{ qty: 1, pricePaise: 100 }], 500).totalPaise, 0); // discount capped at subtotal

  const text = billMessage({
    shopName: 'Asha Stores',
    bill: { number: 7, createdAt: new Date('2026-12-15T06:30:00Z'), ...t, items: t.items.map((l, i) => ({ ...l, name: `Item ${i}` })), paymentMode: 'upi', customerName: 'Ravi' },
    url: 'https://quivom.com/bill/abc',
  });
  assert.match(text, /\*Asha Stores\*/);
  assert.match(text, /Dear Ravi, thank you/);
  assert.match(text, /Bill no\. +7\nDate +15 Dec 2026\nTime +12:00 pm/);
  assert.match(text, /Item 0\n2 x 50\.00 +100\.00/);
  assert.match(text, /Discount +-10\.00/);
  assert.match(text, /TOTAL +₹115\.50\nPaid by +UPI```/);
  assert.ok(text.split('```')[1].split('\n').every((l) => l.length <= 26)); // fits a phone's chat bubble
  assert.match(text, /https:\/\/quivom\.com\/bill\/abc/);

  // The bill as a PDF file, linked in the message
  const pdfText = billMessage({ shopName: 'Asha', bill: { number: 7, createdAt: new Date(), ...t, items: [], paymentMode: 'upi' }, url: 'https://q.com/api/bill/abc', pdfUrl: 'https://q.com/api/bill/abc.pdf' });
  assert.match(pdfText, /Download PDF:\nhttps:\/\/q\.com\/api\/bill\/abc\.pdf$/);
  const { billPdf, canMakeBillPdf } = await import('./src/addons/billPdf.js');
  const pdfBill = { billNo: '2026-27/0015', soldAt: new Date(), customerName: 'Ravi 😀', items: Array.from({ length: 40 }, (_, i) => ({ name: `Item ${i}`, qty: 1, pricePaise: 5000, totalPaise: 5000, gstRate: 5 })), subtotalPaise: 200000, discountPaise: 1000, totalPaise: 199000, returnedPaise: 0, paidPaise: 199000, duePaise: 0, paymentMode: 'upi', paymentLabel: 'UPI' };
  for (const kind of ['general', 'restaurant']) {
    const shop = { kind, name: 'Asha', phone: '9876543210', gstin: '18ABCDE1234F1Z5' };
    assert.ok(canMakeBillPdf(shop, pdfBill));
    const chunks = [];
    for await (const c of billPdf(shop, pdfBill)) chunks.push(c);
    const file = Buffer.concat(chunks).toString('latin1');
    assert.match(file, /^%PDF-/);
    assert.equal(file.match(/\/Type \/Page\b/g).length, kind === 'restaurant' ? 1 : 3);
  }
  assert.equal(canMakeBillPdf({ name: 'आशा स्टोर्स' }, pdfBill), false);

  assert.match(promoMessage('Hi {name}, 20% off this week!', { name: 'Ravi Kumar', shopName: 'Asha' }), /^Hi Ravi, 20% off/);
  assert.match(promoMessage('Hi {name}!', { name: '', shopName: 'Asha' }), /^Hi there!/);
  assert.equal(waLink('919876543210', 'a b'), 'https://wa.me/919876543210?text=a%20b');

  // 15 Dec 2026, 02:00 IST is still 15 Dec: midnight IST = 14 Dec 18:30 UTC
  assert.deepEqual(startOfDay(new Date('2026-12-14T20:30:00Z'), 'Asia/Kolkata'), new Date('2026-12-14T18:30:00Z'));
  assert.deepEqual(startOfDay(new Date('2026-12-15T10:00:00Z'), 'UTC'), new Date('2026-12-15T00:00:00Z'));

  // Financial year and bill numbers: April starts a new year, 31 Mar 23:00 IST is still the old one
  const { fyLabel, billNoFor, billDue, billOnAccount, billPaidLater, spreadBalance, upiLink, qtyLabel, reminderMessage } = await import('./src/addons/billing.js');
  assert.equal(fyLabel(new Date('2026-12-15T06:00:00Z')), '2026-27');
  assert.equal(fyLabel(new Date('2027-03-31T17:00:00Z')), '2026-27');
  assert.equal(fyLabel(new Date('2027-03-31T19:00:00Z')), '2027-28'); // 1 Apr 00:30 IST
  assert.equal(fyLabel(new Date('2099-06-01T00:00:00Z')), '2099-00');
  assert.equal(billNoFor('2026-27', 143), '2026-27/0143');
  assert.equal(billNoFor('legacy', 12), '12');

  // Weighed items round to the paisa
  assert.equal(billTotals([{ qty: 1.5, pricePaise: 4600 }, { qty: 0.333, pricePaise: 1000 }]).subtotalPaise, 6900 + 333);
  assert.equal(qtyLabel(1.5, 'kg'), '1.5 kg');
  assert.equal(qtyLabel(3, 'pcs'), '3');

  // Credit: what is still due after a part payment and a return taken off the account
  assert.equal(billDue({ paymentMode: 'credit', totalPaise: 50000, paidPaise: 10000, returns: [] }), 40000);
  assert.equal(billDue({ paymentMode: 'credit', totalPaise: 50000, paidPaise: 10000, returns: [{ refundMode: 'credit', refundPaise: 5000 }, { refundMode: 'cash', refundPaise: 999 }] }), 35000);
  assert.equal(billDue({ paymentMode: 'cash', totalPaise: 50000 }), 0);
  assert.equal(billDue({ paymentMode: 'credit', totalPaise: 50000, paidPaise: 0, cancelledAt: new Date() }), 0);
  // Rs 1,000 of goods, Rs 700 paid now: Rs 300 stays on the account until it is paid
  const udhaar = { _id: 'b1', paymentMode: 'credit', totalPaise: 100000, paidPaise: 70000, returns: [] };
  assert.equal(billOnAccount(udhaar), 30000);
  assert.deepEqual([...spreadBalance(30000, [udhaar])], [['b1', 30000]]);
  assert.deepEqual([...spreadBalance(0, [udhaar])], []); // paid later: nothing due on the bill
  assert.deepEqual([...spreadBalance(-5000, [udhaar])], []); // an advance
  // Two bills, Rs 350 of Rs 500 paid: the older one is cleared first
  assert.deepEqual([...spreadBalance(15000, [{ ...udhaar, _id: 'new', paidPaise: 80000 }, { ...udhaar, _id: 'old' }])], [['new', 15000]]);
  assert.equal(billPaidLater({ ...udhaar, $locals: { duePaise: 10000 } }), 20000);
  // More came back than was owed: the rest is their advance
  assert.equal(billOnAccount({ ...udhaar, returns: [{ refundMode: 'credit', refundPaise: 50000 }] }), -20000);
  assert.equal(billOnAccount({ paymentMode: 'cash', totalPaise: 100000, returns: [{ refundMode: 'credit', refundPaise: 5000 }] }), -5000);

  const credit = billMessage({ shopName: 'Asha', bill: { billNo: '2026-27/0009', createdAt: new Date(), items: [{ name: 'Rice', qty: 2.5, unit: 'kg', pricePaise: 6000, totalPaise: 15000 }], subtotalPaise: 15000, discountPaise: 0, totalPaise: 15000, paymentMode: 'credit', paidPaise: 5000 } });
  assert.match(credit, /Bill no\. +2026-27\/0009/);
  assert.match(credit, /Rice\n2\.5 kg x 60\.00 +150\.00/);
  assert.match(credit, /Paid +50\.00\nBALANCE DUE +₹100\.00/);

  // Long bills list the first items so the wa.me link stays short enough to open
  const many = Array.from({ length: 60 }, (_, i) => ({ name: `Item number ${i}`, qty: 1, pricePaise: 100, totalPaise: 100 }));
  const long = billMessage({ shopName: 'A', bill: { number: 1, createdAt: new Date(), items: many, subtotalPaise: 6000, discountPaise: 0, totalPaise: 6000, paymentMode: 'cash' }, url: 'https://x/bill/y' });
  assert.match(long, /\+ 50 more items/);
  assert.ok(encodeURIComponent(long).length < 2000);

  assert.equal(upiLink({ upiId: 'shop@okaxis', payee: 'Asha Stores', amountPaise: 41200, note: 'Bill 1' }), 'upi://pay?pa=shop%40okaxis&pn=Asha%20Stores&cu=INR&am=412.00&tn=Bill%201');
  assert.equal(upiLink({ upiId: '', amountPaise: 1 }), null);
  const nudge = reminderMessage({ shopName: 'Asha', name: 'Ravi Kumar', balancePaise: 54000, upiId: 'shop@okaxis' });
  assert.match(nudge, /^Hi Ravi, a gentle reminder from \*Asha\*/);
  assert.match(nudge, /balance with us is \*₹540\*/);
  assert.match(nudge, /Pay by UPI to shop@okaxis/);
}
console.log('billing helpers ok');

// Product ads in WhatsApp offers: the message lines and the public page
{
  const { adText, endOfDay, offerHtml } = await import('./src/addons/offers.js');
  const { promoMessage } = await import('./src/addons/billing.js');
  const url = 'https://quivom.com/api/offer/abc';
  const end = endOfDay('2026-12-27', 'Asia/Kolkata');
  assert.equal(end.toISOString(), '2026-12-27T18:29:59.999Z'); // midnight in India
  assert.equal(endOfDay('2026-02-30', 'Asia/Kolkata'), null);
  assert.equal(endOfDay('27-12-2026', 'Asia/Kolkata'), null);

  const ad = { name: 'Ginger *Garlic* Paste', unit: 'pcs', pricePaise: 5000, offerPricePaise: 4000, details: 'Fresh, 200 g', endsAt: end, photos: ['https://p.example/a.jpg'] };
  const text = promoMessage('Hi {name}!', { name: 'Ravi Kumar', shopName: 'Asha', product: adText(ad, url, 'Asia/Kolkata') });
  assert.equal(text, `Hi Ravi!\n\n*Ginger Garlic Paste*\n₹40 (was ₹50)\nFresh, 200 g\nOffer till 27 Dec 2026\nSee it here: ${url}\n\n— Asha`);
  assert.equal(promoMessage('Hi', { shopName: 'Asha' }), 'Hi\n\n— Asha'); // without a product: as before
  assert.match(adText({ name: 'Rice', unit: 'kg', pricePaise: 11000 }, url), /^\*Rice\*\n₹110 per kg\nSee it here/);

  const shop = { name: 'Asha', address: '12 Market Road', phone: '95234 53222 / 95234 52888' };
  const live = offerHtml(ad, shop, { url, timeZone: 'Asia/Kolkata', now: new Date('2026-12-27T10:00:00Z') });
  assert.match(live, /og:image" content="https:\/\/p\.example\/a\.jpg"/);
  assert.match(live, /og:title" content="Ginger \*Garlic\* Paste: ₹40"/);
  assert.match(live, /wa\.me\/919523453222\?/);
  assert.doesNotMatch(live, /<figure>/); // one photo: no gallery
  const many = offerHtml({ ...ad, photos: ['https://p.example/a.jpg', 'https://p.example/b.jpg'] }, shop, { url });
  assert.equal(many.match(/<figure>/g).length, 2);
  assert.equal(many.match(/og:image"/g).length, 1); // the main photo is WhatsApp's card
  const over = offerHtml(ad, shop, { url, timeZone: 'Asia/Kolkata', now: new Date('2026-12-28T10:00:00Z') });
  assert.match(over, /This offer has ended/);
  assert.doesNotMatch(over, /₹/); // the old price is not promised any more
  assert.doesNotMatch(offerHtml({ ...ad, name: '<script>x</script>' }, shop, { url }), /<script>/);
}

// Automatic WhatsApp reminders: which approved message a member gets, and what Authkey's answers mean
{
  const { pickReminder } = await import('./src/services/reminderService.js');
  const { indianMobile, sendTemplate } = await import('./src/services/whatsappService.js');
  const now = utc('2027-01-10');
  const gym = { type: 'gym', name: 'Demo Fitness' };
  const hostel = { type: 'hostel', name: 'Demo Hostel' };
  const member = { name: 'Ravi' };
  const fee = { amount: 1500, dueDate: utc('2027-01-05'), kind: 'fee' };
  const pick = (o) => pickReminder({ member, owed: [], now, ...o });

  assert.deepEqual(pick({ biz: gym, owed: [fee] }), { template: 'paymentDue', amount: 1500, values: ['Ravi', '1,500', 'Demo Fitness'] });
  assert.deepEqual(pick({ biz: hostel, roomNo: '204', owed: [fee, { ...fee, dueDate: utc('2027-01-08') }] }).values, ['Ravi', '3,000', 'Room 204, Demo Hostel', '5 Jan 2027']);
  assert.equal(pick({ biz: hostel, owed: [fee, { ...fee, kind: 'sale' }] }).template, 'paymentDue'); // not only rent
  assert.equal(pick({ biz: gym, owed: [{ ...fee, amount: 0 }] }), null); // paid

  const sub = { periodEnd: utc('2027-01-12') };
  assert.deepEqual(pick({ biz: gym, sub, fee: 1500 }).values, ['Ravi', 'Demo Fitness', '12 Jan 2027', '1,500']);
  assert.deepEqual(pick({ biz: hostel, sub, fee: 6500, credit: 500, roomNo: '204' }).values, ['Ravi', '6,000', 'Room 204, Demo Hostel', '12 Jan 2027']);
  assert.equal(pick({ biz: gym, sub, fee: 1500, credit: 1500 }), null); // paid in advance
  assert.equal(pick({ biz: gym, sub: { periodEnd: utc('2027-01-20') }, fee: 1500 }), null); // too early
  assert.equal(pick({ biz: { type: 'mess', name: 'M' }, sub, fee: 1500 }), null); // no approved message for it

  assert.equal(indianMobile('+91 98765-43210'), '9876543210');
  assert.equal(indianMobile('09876543210'), '9876543210');
  assert.equal(indianMobile('1000000001'), null); // demo data
  assert.equal(indianMobile(''), null);

  const realFetch = globalThis.fetch;
  const answer = async (status, body) => {
    globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    return sendTemplate('9876543210', '1', ['a']);
  };
  try {
    // refused with a 200: this is what Authkey really answers to a wrong key
    const refused = await answer(200, { status: 'Fail', Message: 'Invalid authkey or insufficient balance' });
    assert.deepEqual([refused.result, refused.stop], ['refused', true]);
    assert.equal((await answer(200, { status: 'Fail', Message: 'Template not approved' })).stop, false);
    assert.equal((await answer(200, { status: 'Success', Message: 'Submitted Successfully' })).result, 'sent');
    assert.equal((await answer(200, 'oops')).result, 'unknown');
    assert.equal((await answer(502, 'bad gateway')).result, 'unknown');
    let body;
    globalThis.fetch = async (_url, opts) => { body = JSON.parse(opts.body); return new Response('{"status":"Success"}'); };
    await sendTemplate('9876543210', '60985', ['Ravi\nKumar', '1,500']);
    assert.deepEqual(body, { country_code: '91', mobile: '9876543210', wid: '60985', type: 'text', bodyValues: { 1: 'Ravi Kumar', 2: '1,500' } });
    globalThis.fetch = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); };
    assert.equal((await sendTemplate('9876543210', '1', ['a'])).result, 'refused');
    globalThis.fetch = async () => { throw new DOMException('slow', 'TimeoutError'); };
    assert.equal((await sendTemplate('9876543210', '1', ['a'])).result, 'unknown'); // may have gone out
  } finally {
    globalThis.fetch = realFetch;
  }
}
