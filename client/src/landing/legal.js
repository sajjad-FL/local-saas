// The privacy policy, terms and account-deletion pages: /privacy, /terms, /delete-account.
// The app stores link to these, so keep them true: when the app starts keeping something new or
// sends data to a new service, change it here and move UPDATED. The Quivom app's shop side also
// has its own short versions at /qevion/privacy and /qevion/delete-account (server/src/addons/billingRoutes.js).
//
// Shown by pages/Legal.jsx, and written as plain HTML at build time by scripts/prerender-cities.js.
// Text can hold links written as [label](address).
import { CONTACT } from './content.js';
import { SITE_URL } from './cities.js';

const UPDATED = '26 December 2026';

const whatsapp = CONTACT.whatsapp && `[WhatsApp](https://wa.me/${CONTACT.whatsapp})`;
const email = CONTACT.email && `[${CONTACT.email}](mailto:${CONTACT.email})`;
const reach = [whatsapp, email].filter(Boolean).join(' or ');
const contact = reach
  ? `Reach Quivom on ${reach}.`
  : 'Message the Quivom team member who set up your account.';

export const LEGAL = [
  {
    path: '/privacy',
    label: 'Privacy Policy',
    title: 'Privacy policy',
    description: 'What Quivom and ELQIVO keep, why, who it is shared with, and how to have it deleted.',
    intro: 'This policy covers the Quivom website, web app and mobile app, and the ELQIVO mobile app.',
    sections: [
      { h: 'What we keep', list: [
        'Your account: your name, phone number, a scrambled (hashed) form of your password, and the businesses you run or work for.',
        'What you enter for your business: products, prices, stock, bills, payments, expenses, plans, rooms, attendance and notes.',
        'People you add: the names and phone numbers of your customers, members, staff and enquiries, with their bills, dues and payments.',
        'Photos you add of your products.',
      ] },
      { h: 'Camera and photos', p: ['The mobile apps use the camera only to scan barcodes and QR codes and to take product photos. They open your gallery only when you choose a photo. They do not record sound or use your location.'] },
      { h: 'How we use it', p: ['To run the service for your business: billing, stock, fees, attendance, reports, reminders and support. We do not sell your data and we do not show ads.'] },
      { h: 'Who it is shared with', p: ['We share only what a feature needs:'], list: [
        'Hosting and database providers that store the data for us. Product photos are stored with Cloudflare.',
        'WhatsApp (Meta), when a bill, reminder or offer is sent: the phone number and the message. Businesses can turn automatic reminders off in Settings.',
        'Product databases (UPCitemdb and Open Food Facts), when you look up a barcode: the barcode number only.',
        'Google Fonts, which supplies the lettering on our website and receives your IP address when a page loads.',
        'Authorities, when the law requires it.',
      ] },
      { h: 'Pages anyone with the link can open', p: ['Some pages work without a login so customers can use them: a bill, a member’s statement, a check-in page, a shop’s store page and a product’s certificate. Share those links only with the people they are for. Product photos also have public addresses.'] },
      { h: 'If a business added you', p: ['A shop, gym, hostel, mess or tuition centre that uses Quivom decides what it keeps about you. Ask that business to see, correct or delete it, or to stop its messages. If it does not help, contact us. A tuition centre may keep a student’s details, and is responsible for having a parent’s consent.'] },
      { h: 'On your device', p: ['We keep your sign-in and settings such as your theme in your browser or phone. The Quivom mobile app also keeps a copy of your shop’s data on the phone so you can bill without internet. We do not use advertising or tracking cookies.'] },
      { h: 'Security', p: ['Data travels over encrypted connections, and only people the business invites can sign in to it. No system is perfectly safe, so use a strong password and do not share it.'] },
      { h: 'How long we keep it', p: ['For as long as your account is open. After you ask us to delete it, we do so within 7 days. We keep only the records the law requires, such as payments you made to Quivom, for as long as it requires.'] },
      { h: 'Your choices', p: ['You can see and correct your data in the app, download a backup from Settings, or [delete your account](/delete-account). You can also ask us for any of these.'] },
      { h: 'Changes', p: ['When this policy changes, we update this page and the date at the top.'] },
      { h: 'Contact and complaints', p: [contact] },
    ],
  },
  {
    path: '/terms',
    label: 'Terms of Service',
    title: 'Terms of service',
    description: 'The rules for using Quivom and ELQIVO.',
    intro: 'These terms apply when you use the Quivom website, web app or mobile app, or the ELQIVO mobile app. By using them, you agree to these terms.',
    sections: [
      { h: 'Your account', p: ['Quivom sets up accounts for business owners, and owners can add staff. Keep your password private. You are responsible for what is done with your login and by the staff you add.'] },
      { h: 'Your data', p: ['The data you enter stays yours. You let us store and process it to run the service for you, as our [privacy policy](/privacy) explains.'] },
      { h: 'Your customers and members', p: ['Add people’s details only when you are allowed to, and send offers only to people who agreed to get them. Stop when they ask.'] },
      { h: 'Bills, tax and payments', p: ['Quivom helps you make bills and keep records. You are responsible for checking that prices, GST, dues and other details are right, and for your own tax filings and licences. UPI payments go straight from your customer to you. Quivom does not hold that money.'] },
      { h: 'Fair use', p: ['Do not use Quivom to:'], list: ['break the law, or cheat or harass anyone', 'send spam', 'make false bills or product certificates', 'get into data that is not yours, or disrupt the service'] },
      { h: 'Plans and fees', p: ['Paid plans cost the amount agreed when your plan is set up. If a plan is not paid, we may make the account view-only until it is.'] },
      { h: 'Availability', p: ['We work to keep Quivom running, but it may sometimes be down for repairs or because of problems outside our control. Download a backup from Settings regularly.'] },
      { h: 'Closing an account', p: ['You can stop at any time and [delete your account](/delete-account). We may pause an account that breaks these terms or puts others at risk.'] },
      { h: 'Our responsibility', p: ['As far as the law allows, Quivom is not responsible for lost profit or other indirect loss from using the service. Nothing here takes away rights the law gives you.'] },
      { h: 'Law and changes', p: ['The laws of India apply. When these terms change, we update this page and the date at the top.'] },
      { h: 'Contact', p: [contact] },
    ],
  },
  {
    path: '/delete-account',
    label: 'Delete your account',
    title: 'Delete your account',
    description: 'How to delete your Quivom or ELQIVO account and data.',
    intro: 'One login works across Quivom and ELQIVO, so deleting your account removes it from both.',
    sections: [
      { h: 'If you run a shop in the Quivom app', p: ['Open More, then Delete my account, and send the request.'] },
      { h: 'If you use the website or ELQIVO, or run a gym, hostel, mess or tuition centre', p: [`${contact} Give the phone number you sign in with and say you want your account deleted.`] },
      { h: 'What we delete', p: ['Within 7 days we delete your login, your businesses and their data: products, stock, bills, customers, members, payments, attendance and photos. This cannot be undone, so download a backup from Settings first if you need your records.'] },
      { h: 'What stays', list: ['Bills and messages already sent stay on your customers’ phones.', 'Records the law makes us keep, such as payments you made to Quivom, stay for as long as it requires.'] },
      { h: 'To delete only some data', p: ['On the website, an owner can open Settings and use the Danger zone to clear data or delete one outlet. You can also delete individual customers and items in the app.'] },
      { h: 'If you are staff', p: ['Ask the business owner to remove your access, or contact us to delete your login. The business’s own records stay with the business.'] },
    ],
  },
];

export const legalFromPath = (pathname) => LEGAL.find((l) => l.path === pathname.replace(/\/+$/, '')) ?? null;
export const legalSeo = (l) => ({ title: `${l.title} — Quivom`, description: l.description, url: `${SITE_URL}${l.path}` });
export const legalUpdated = `Last updated ${UPDATED}`;

/** "See [this](/x)." as [{ text: 'See ' }, { text: 'this', href: '/x' }, { text: '.' }] */
export const linkParts = (s) => s.split(/(\[[^\]]+\]\([^)]+\))/).filter(Boolean).map((t) => {
  const m = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  return m ? { text: m[1], href: m[2] } : { text: t };
});
