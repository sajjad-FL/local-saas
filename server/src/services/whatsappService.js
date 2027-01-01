// WhatsApp messages through Authkey (console.authkey.io), from the Quivom number.
// Only templates approved by Meta can start a chat, so every message is a template id plus its values.

const SEND_URL = 'https://console.authkey.io/restapi/requestjson.php';

// Template ids (WID) in Authkey → WhatsApp → WhatsApp Template. Values fill {{1}}, {{2}}… in order.
export const TEMPLATES = {
  paymentDue: '60985',  // quivom_payment_due: name, amount, business
  planExpiring: '60988', // gym_plan_expiring: name, business, end date, renewal amount
  rentDue: '60991',     // hostel_rent_due: name, amount, room and hostel, due date
  rentOverdue: '60992', // hostel_rent_overdue: name, amount, room and hostel, due date
};

export const whatsappReady = () => !!process.env.AUTHKEY;

// A 10-digit Indian mobile number, or null. Made-up and landline numbers are never messaged.
export function indianMobile(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

// WhatsApp refuses values with line breaks or long runs of spaces
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) || '-';

// Errors that mean the message certainly never left this server
const NEVER_LEFT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Send one template. Returns:
 *   { result: 'sent' }
 *   { result: 'refused', reason, stop } — not sent; stop = the whole account is refused (key or balance)
 *   { result: 'unknown', reason } — no clear answer, so it may have been delivered
 */
export async function sendTemplate(mobile, wid, values) {
  let res;
  let body;
  try {
    res = await fetch(SEND_URL, {
      method: 'POST',
      headers: { Authorization: `Basic ${process.env.AUTHKEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        country_code: '91', mobile, wid, type: 'text',
        bodyValues: Object.fromEntries(values.map((v, i) => [String(i + 1), clean(v)])),
      }),
      signal: AbortSignal.timeout(20000),
    });
    body = await res.text();
  } catch (err) {
    const reason = err.cause?.code || err.name;
    return { result: NEVER_LEFT.has(reason) ? 'refused' : 'unknown', reason };
  }
  let data = null;
  try { data = JSON.parse(body); } catch { /* handled below */ }
  const status = String(data?.status ?? data?.Status ?? '');
  const reason = clean(data?.Message ?? data?.message ?? `HTTP ${res.status}`);
  // Authkey answers 200 even when it refuses, e.g. {"status":"Fail","Message":"Invalid authkey or insufficient balance"}
  if (/fail|error|false/i.test(status) || (res.status >= 400 && res.status < 500)) {
    return { result: 'refused', reason, stop: [401, 403].includes(res.status) || /authkey|balance/i.test(reason) };
  }
  if (res.ok && /success|submitted|sent|true|^200$/i.test(`${status} ${reason}`)) return { result: 'sent' };
  return { result: 'unknown', reason };
}
