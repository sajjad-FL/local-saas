// The local landing pages (/billing-software-<city>). Plain data with no JSX, so the build-time
// prerender (scripts/prerender-cities.js) can import it in Node as well as the React page.
//
// Copy rules: say what Quivom does for businesses in that place. No invented customers,
// reviews, ratings, addresses or phone numbers. Accounts are set up by us (public sign-up is
// closed), so calls to action say "Get an account", never "Sign up free".

// The site's public origin. Also hard-coded in index.html, public/robots.txt and public/sitemap.xml.
export const SITE_URL = 'https://quivom.com';
export const SITE_NAME = 'Quivom';

const STATES = {
  AS: { name: 'Assam', region: 'IN-AS' },
  WB: { name: 'West Bengal', region: 'IN-WB' },
  TG: { name: 'Telangana', region: 'IN-TG' },
};

export const CITIES = [
  {
    slug: 'guwahati',
    city: 'Guwahati',
    state: 'AS',
    title: 'Billing & Fee Management Software in Guwahati, Assam | Quivom',
    description: 'Billing, stock and monthly fee tracking for shops, gyms, hostels, PGs, mess and coaching centres in Guwahati. Bills and UPI payment links on WhatsApp.',
    h1: 'Billing and fee management software for Guwahati businesses',
    intro: [
      'Guwahati is where much of Assam comes to study, work and shop, and a lot of small businesses here run on monthly payments: rent from hostel and PG residents, fees from coaching students, memberships at the gym, meal plans at the mess. Keeping that in a register or on WhatsApp chats works until someone asks what they owe.',
      'Quivom keeps every customer, member and student in one list with what they have paid and what is due, sends reminders with a UPI payment link on WhatsApp, and makes counter bills for shops with stock that updates itself.',
    ],
    local: [
      { key: 'shop', text: 'Retail shops and counters in the busy markets bill from a phone, send the bill on WhatsApp and see which items are running low before the weekend rush.' },
      { key: 'hostel', text: 'Hostels and PGs near the colleges and universities track rooms, beds, rent and deposits, so a new term of residents does not start with a pile of paper.' },
      { key: 'tuition', text: 'Coaching and tuition centres keep batches, monthly fees and reminders to parents in one place instead of a notebook per teacher.' },
      { key: 'mess', text: 'Mess owners run meal plans and pause days for members who go home, and the month\'s dues are worked out from that.' },
      { key: 'gym', text: 'Gyms and fitness studios see renewals coming up, record payments and let members check in with a QR code.' },
    ],
    faq: [
      ['Can you set up Quivom for my business in Guwahati?', 'Yes. Accounts are created by our team: tell us your business type and we set it up for you and send your login on WhatsApp. Everything runs in the browser, so there is nothing to install and no visit needed.'],
      ['Does it handle both rent and meals for a hostel with a mess?', 'Yes. Hostel rooms and beds, rent and deposits are tracked per resident, and a mess can be run with meal plans and pause days. Each person sees one balance.'],
    ],
  },
  {
    slug: 'bijni',
    city: 'Bijni',
    state: 'AS',
    title: 'Billing Software for Shops, Tuition & Gyms in Bijni, Assam | Quivom',
    description: 'Simple mobile billing, stock and fee tracking for shops, tuition centres, gyms and hostels in Bijni, Chirang. Bills and payment reminders on WhatsApp.',
    h1: 'Simple billing and fee tracking for shops and tuition centres in Bijni',
    intro: [
      'In a town like Bijni most businesses are run by the owner, often from a phone: a shop on the main road, a tuition class at home or in a rented room, a small gym. Software made for big chains is too much, and a notebook makes month-end collections slow.',
      'Quivom is built for that size. Make a bill on your phone and send it on WhatsApp, keep stock counts right without a computer, and keep a list of who has paid this month\'s fees and who has not, with a reminder and UPI link one tap away.',
    ],
    local: [
      { key: 'shop', text: 'General stores, medical shops, mobile and electronics shops make bills on the phone, track stock and ask happy customers for a Google review.' },
      { key: 'tuition', text: 'Tuition teachers and coaching classes for school and board-exam students keep batches and monthly fees, and send reminders to parents on WhatsApp.' },
      { key: 'gym', text: 'Gyms record memberships and renewals, so nobody keeps training for months on an expired plan.' },
      { key: 'hostel', text: 'Hostels and lodges for students track rooms, rent and dues per resident.' },
      { key: 'mess', text: 'Mess and tiffin services keep monthly meal plans and days off for each member.' },
    ],
    faq: [
      ['Do I need a computer to use Quivom in Bijni?', 'No. Quivom works in the browser on any smartphone, and on a laptop if you have one. If you can use WhatsApp, you can use Quivom.'],
      ['Do you serve Chirang and nearby towns as well?', 'Yes. Quivom runs online, so businesses in Bijni, Kajalgaon, Bongaigaon and the rest of lower Assam use it the same way. We set up your account and send the login on WhatsApp.'],
    ],
  },
  {
    slug: 'bongaigaon',
    city: 'Bongaigaon',
    state: 'AS',
    title: 'Billing & Fee Management Software in Bongaigaon, Assam | Quivom',
    description: 'Billing, inventory and monthly fee tracking for shops, coaching centres, gyms, hostels and mess in Bongaigaon. Bills and UPI reminders on WhatsApp.',
    h1: 'Billing, stock and fee management for Bongaigaon businesses',
    intro: [
      'Bongaigaon is a trading and railway town for lower Assam, with shops serving customers from the villages around, coaching centres for students from across the district, and hostels, mess and gyms that live on monthly payments.',
      'Quivom brings these into one app: counter billing with stock that updates on every sale, monthly fees and rent with a clear due list, and payment reminders with a UPI link sent on WhatsApp. It works on the phone you already have.',
    ],
    local: [
      { key: 'shop', text: 'Retail and wholesale shops bill quickly at the counter, keep stock levels right and see the day\'s sales at a glance.' },
      { key: 'tuition', text: 'Coaching centres preparing students for board exams and entrance tests manage batches, new enquiries and monthly fees.' },
      { key: 'hostel', text: 'Student hostels and PGs track rooms, beds and rent, and see at once which residents are behind.' },
      { key: 'mess', text: 'Mess owners handle monthly meal plans and pause days, with the bill worked out automatically.' },
      { key: 'gym', text: 'Gyms keep memberships, renewals and QR check-ins in one list.' },
    ],
    faq: [
      ['Is Quivom available for businesses in Bongaigaon?', 'Yes. Quivom is online software, so it works anywhere in Assam. Our team sets up your account and sends your login on WhatsApp, usually within a day.'],
      ['Can staff at my shop make bills without seeing reports?', 'Yes. Staff logins can bill and record payments, while settings, reports and deleting records stay with the owner.'],
    ],
  },
  {
    slug: 'kolkata',
    city: 'Kolkata',
    state: 'WB',
    title: 'Billing Software for Shops, Mess, PGs & Tuition in Kolkata | Quivom',
    description: 'Billing, inventory and monthly dues for Kolkata shops, mess houses, PGs, gyms and tuition centres. Send bills and UPI payment reminders on WhatsApp.',
    h1: 'Billing and monthly dues software for Kolkata shops, mess and tuition',
    intro: [
      'Kolkata runs on small businesses: neighbourhood shops, private tuition for every class, mess houses and PGs for students and working people, and local gyms. Most of them collect money every month, and most still track it in a khata.',
      'Quivom keeps the khata for you. Every member, student or resident has a running balance, new dues are created each month on their own, and a reminder with a UPI link goes out on WhatsApp. Shops get quick billing with stock that keeps itself up to date.',
    ],
    local: [
      { key: 'mess', text: 'Mess houses track each boarder\'s seat, meals and days away, and work out the month\'s dues without arguments.' },
      { key: 'tuition', text: 'Private tutors and coaching centres keep batches by class and subject, monthly fees, and reminders to parents.' },
      { key: 'shop', text: 'Shops and stores bill from the phone, send the bill on WhatsApp, track stock and collect Google reviews from regular customers.' },
      { key: 'hostel', text: 'PGs and hostels manage rooms, beds, rent and deposits for every resident.' },
      { key: 'gym', text: 'Gyms manage memberships, renewals and QR check-ins.' },
    ],
    faq: [
      ['Can Quivom replace the khata for my mess or PG in Kolkata?', 'Yes. Each boarder or resident has an account with every payment and due, and Quivom adds the new month\'s dues automatically. You can download everything to Excel at any time.'],
      ['How do I get a Quivom account in Kolkata?', 'Contact us on WhatsApp from the Get an account page. We set up your business and send your login; you set your own password the first time you sign in.'],
    ],
  },
  {
    slug: 'hyderabad',
    city: 'Hyderabad',
    state: 'TG',
    title: 'Billing & Fee Management Software in Hyderabad, Telangana | Quivom',
    description: 'Billing, inventory and fee tracking for Hyderabad shops, PGs and hostels, coaching institutes, gyms and mess. Bills and UPI reminders on WhatsApp.',
    h1: 'Billing and fee management for Hyderabad shops, PGs and coaching institutes',
    intro: [
      'Hyderabad draws students and working people from across India, and many of them live in PGs and hostels, eat at a mess, join a coaching institute or a gym. Each of those businesses collects money every month from a changing list of people.',
      'Quivom gives owners one list with who has paid and who is due, monthly fees and rent that renew on their own, and reminders with a UPI link on WhatsApp. Shops and stores get mobile billing with live stock and low-stock alerts.',
    ],
    local: [
      { key: 'hostel', text: 'PGs and hostels for students and IT professionals manage rooms, beds, rent and deposits, with residents moving in and out every month.' },
      { key: 'tuition', text: 'Coaching and training institutes keep batches, enquiries, monthly fees and reminders in one place.' },
      { key: 'gym', text: 'Gyms and fitness studios track memberships and renewals, and members check in with a QR code.' },
      { key: 'mess', text: 'Mess and tiffin services keep meal plans and pause days for each member.' },
      { key: 'shop', text: 'Retail shops bill from the phone, track stock, and send a Google review link after every bill.' },
    ],
    faq: [
      ['Can a PG in Hyderabad with several buildings use Quivom?', 'Yes. Add each building with its rooms and beds; Quivom shows occupancy and rent due across all of them, and staff can be given limited logins.'],
      ['Do my members need to install an app?', 'No. Members get their bill and payment link on WhatsApp and can open their statement in the browser.'],
    ],
  },
];

export const cityPath = (c) => `/billing-software-${c.slug}`;
export const cityBySlug = (slug) => CITIES.find((c) => c.slug === slug);
/** The city a path like /billing-software-guwahati points at, or undefined. */
export const cityFromPath = (pathname) => {
  const m = /^\/billing-software-([a-z-]+)\/?$/i.exec(pathname);
  return m ? cityBySlug(m[1].toLowerCase()) : undefined;
};
export const stateOf = (c) => STATES[c.state];

/** Everything the page head needs for one city: title, description, canonical, geo tags and JSON-LD. */
export function citySeo(c) {
  const st = stateOf(c);
  const url = `${SITE_URL}${cityPath(c)}`;
  const place = { '@type': 'City', name: c.city, containedInPlace: { '@type': 'State', name: st.name } };
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#page`,
        url,
        name: c.title,
        description: c.description,
        inLanguage: 'en-IN',
        isPartOf: { '@id': `${SITE_URL}/#website` },
        about: { '@id': `${url}#service` },
        breadcrumb: {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: `Billing software in ${c.city}`, item: url },
          ],
        },
      },
      {
        '@type': 'Service',
        '@id': `${url}#service`,
        name: `Billing and fee management software in ${c.city}`,
        serviceType: 'Billing, inventory and fee management software',
        description: c.description,
        url,
        areaServed: place,
        audience: { '@type': 'BusinessAudience', name: 'Shops and retail, gyms, hostels and PGs, mess businesses and tuition centres' },
        provider: { '@type': 'Organization', '@id': `${SITE_URL}/#org`, name: SITE_NAME, url: `${SITE_URL}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: c.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  };
  return {
    title: c.title,
    description: c.description,
    url,
    geoRegion: st.region,
    geoPlacename: `${c.city}, ${st.name}`,
    jsonLd,
  };
}
