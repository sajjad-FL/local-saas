// Everything the landing page says, in one place. Edit copy, plans and links here;
// the components only render what this file holds.

export const SIGNUP = '/signup';
export const LOGIN = '/login';

// Contact and legal links. Leave a value null to hide its link in the footer
// until the page or address exists (no dead links on the live site).
// The email and WhatsApp number also show as the contact on the privacy, terms and deletion pages.
export const CONTACT = {
  email: null,          // e.g. 'hello@quivom.in'
  whatsapp: null,       // e.g. '919876543210'
  privacyUrl: '/privacy', // the words are in legal.js
  termsUrl: '/terms',
  deleteUrl: '/delete-account',
};

// Business types: `signupType` must match a type key the signup form knows (null opens the default).
export const CATEGORIES = [
  { key: 'shop', icon: 'store', title: 'Shops & Retail', tagline: 'Billing, inventory, GST', blurb: 'Bill from your phone, track stock and get more Google reviews.', signupType: null },
  { key: 'gym', icon: 'dumbbell', title: 'Gyms & Fitness', tagline: 'Memberships, fees, renewals', blurb: 'Memberships, QR check-ins, renewals and dues in one list.', signupType: 'gym' },
  { key: 'tuition', icon: 'grad', title: 'Tuition Centres', tagline: 'Student registration, fee collection', blurb: 'Batches, monthly fee cycles and reminders to parents.', signupType: 'tuition' },
  { key: 'hostel', icon: 'bed', title: 'Hostels & PGs', tagline: 'Room management, mess & payments', blurb: 'Buildings, rooms and beds with live occupancy and rent.', signupType: 'hostel' },
  { key: 'mess', icon: 'cloche', title: 'Mess & Canteens', tagline: 'Meal plans, billing & collections', blurb: 'Meal plans, pause days when members are away, monthly dues.', signupType: 'mess' },
];

// Wording from the asset pack's trust strip (26-trust-benefits-strip)
// Hero checklist, from the hero reference
export const HERO_CHECKS = ['Mobile Online Billing', 'Inventory & Stock Alerts', 'Automated Fee Reminders', 'Google Review System'];

export const TRUST = [
  { icon: 'zap', title: 'Setup in 5 Minutes', text: 'Get started quickly, no hassle.' },
  { icon: 'phone', title: 'Works on Mobile', text: 'Manage anywhere, anytime.' },
  { icon: 'cloud', title: 'No IT Team Needed', text: 'Simple and self-serve.' },
  { icon: 'shield', title: 'Secure & Reliable', text: 'Your data is safe with us.' },
];

export const FEATURES = [
  { icon: 'file', title: 'Digital Billing', text: 'Bills in seconds, sent on WhatsApp with a UPI link.' },
  { icon: 'package', title: 'Inventory Management', text: 'Live stock counts and low-stock alerts.' },
  { icon: 'calendar', title: 'Fee Collection', text: 'Monthly fee cycles with dues tracked per member.' },
  { icon: 'star', title: 'Google Reviews', text: 'A one-tap review link after every bill.' },
  { icon: 'users', title: 'Customer Management', text: 'Every customer with history and balance.' },
  { icon: 'bars', title: 'Reports & Analytics', text: 'Collections and profit, exportable to Excel.' },
];

// Wording from the asset pack's onboarding steps (25-onboarding-steps)
export const STEPS = [
  { icon: 'userPlus', title: 'Create Your Account', text: 'Sign up and set up your business.' },
  { icon: 'gear', title: 'Set Up & Customize', text: 'Add inventory, services, fees and users.' },
  { icon: 'rocket', title: 'Start Running', text: 'Create bills, collect payments and manage everything online.' },
];

// Prices are configuration, not copy: set `monthly` to a number (₹ per month) or null for "Contact us".
export const YEARLY_DISCOUNT = 0.2; // 20% off when billed yearly; set 0 to hide the yearly saving
// Plan cards follow the asset pack's pricing cards (24-pricing-cards).
export const PLANS = [
  {
    name: 'Starter', for: 'For small businesses getting started.', monthly: 999, cta: 'Get Started',
    highlights: ['Digital Billing', 'Basic Inventory', 'Customer Management'],
  },
  {
    name: 'Growth', for: 'For growing businesses with more needs.', monthly: 1999, recommended: true, cta: 'Start Free',
    highlights: ['Everything in Starter', 'Fee Collection', 'Reports & Analytics'],
  },
  {
    name: 'Business', for: 'For multi-user and larger operations.', monthly: 3999, cta: 'Get Started',
    highlights: ['Everything in Growth', 'Multi-user Access', 'Priority Support'],
  },
];

export const FAQ = [
  ['What types of businesses can use Quivom?', 'Retail shops, gyms and fitness centres, tuition and coaching centres, hostels and PGs, and mess or canteen businesses. Quivom adapts its screens to the type you choose — rooms and beds for hostels, batches for tuition, check-ins for gyms and meal pauses for mess.'],
  ['Do I need technical knowledge?', 'No. If you can use WhatsApp, you can use Quivom. Setup is a few guided steps, and everything works from your phone or a laptop browser.'],
  ['Can I manage inventory?', 'Yes. Add your items with prices and stock, and Quivom updates the count with every bill and warns you when an item is running low.'],
  ['Can I collect recurring fees?', 'Yes. Set monthly or custom fee cycles once; new dues are created automatically, and you can send reminders with a UPI payment link on WhatsApp.'],
  ['Is my business data secure?', 'Your data is stored on secure servers and only people you invite can sign in. Staff logins have limited permissions, so settings, reports and deletions stay with the owner. You can download a full backup at any time.'],
  ['Can I upgrade my plan?', 'Yes. Start on any plan and move up whenever your business grows. Your data stays exactly where it is.'],
];

export const FOOTER = {
  blurb: 'Billing, inventory, fees and reviews for Indian shops, gyms, tuition centres, hostels and mess businesses — in one simple app.',
  product: [
    { label: 'Features', href: '#features' },
    { label: 'How it works', href: '#how-it-works' },
    { label: 'Pricing', href: '#pricing' },
    { label: 'FAQ', href: '#faq' },
  ],
};
