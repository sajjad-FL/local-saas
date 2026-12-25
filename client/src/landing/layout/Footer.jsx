import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../../brand.jsx';
import Icon from '../icons.jsx';
import { useMediaQuery } from '../ui.jsx';
import { CATEGORIES, CONTACT, FOOTER, LOGIN, SIGNUP } from '../content.js';
import { CITIES, cityPath } from '../cities.js';
import '../city.css';

function FooterLink({ href, label }) {
  if (href.startsWith('/')) return <Link to={href}>{label}</Link>;
  const external = /^https?:/.test(href);
  return <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{label}</a>;
}

/** A footer column: always open on desktop, a collapsible section on phones. */
function Column({ title, links }) {
  const mobile = useMediaQuery('(max-width: 767px)');
  const [open, setOpen] = useState(false);
  const id = `qv-foot-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div className="qv-foot-col">
      {mobile ? (
        <h3>
          <button type="button" className="qv-foot-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
            {title} <Icon name="chevron" size={18} className={open ? 'flip' : ''} />
          </button>
        </h3>
      ) : (
        <h3>{title}</h3>
      )}
      <ul id={id} hidden={mobile && !open}>
        {links.map((l) => <li key={l.label}><FooterLink {...l} /></li>)}
      </ul>
    </div>
  );
}

export default function Footer() {
  const business = CATEGORIES.map((c) => ({ label: c.title, href: c.signupType ? `${SIGNUP}?type=${c.signupType}` : SIGNUP }));
  const company = [
    { label: 'Start free', href: SIGNUP },
    { label: 'Login', href: LOGIN },
  ];
  const contact = [];
  if (CONTACT.email) contact.push({ label: CONTACT.email, href: `mailto:${CONTACT.email}` });
  if (CONTACT.whatsapp) contact.push({ label: 'WhatsApp us', href: `https://wa.me/${CONTACT.whatsapp}` });
  const legal = [];
  if (CONTACT.privacyUrl) legal.push({ label: 'Privacy Policy', href: CONTACT.privacyUrl });
  if (CONTACT.termsUrl) legal.push({ label: 'Terms of Service', href: CONTACT.termsUrl });
  if (CONTACT.deleteUrl) legal.push({ label: 'Delete account', href: CONTACT.deleteUrl });

  return (
    <footer className="qv-footer">
      <div className="qv-wrap">
        <div className="qv-foot-grid">
          <div className="qv-foot-brand">
            <Link to="/" aria-label="Quivom home"><Logo size={30} /></Link>
            <p>{FOOTER.blurb}</p>
          </div>
          <Column title="Product" links={FOOTER.product} />
          <Column title="Businesses" links={business} />
          <Column title="Company" links={[...company, ...contact]} />
        </div>
        <nav className="qv-foot-areas" aria-label="Areas we serve">
          <b>Serving Assam, Kolkata and Hyderabad:</b>
          <ul>
            {CITIES.map((c) => <li key={c.slug}><Link to={cityPath(c)}>Billing software in {c.city}</Link></li>)}
          </ul>
        </nav>
        <div className="qv-foot-bottom">
          <span>© {new Date().getFullYear()} Quivom. Made in India for local businesses.</span>
          {legal.length > 0 && (
            <nav aria-label="Legal" className="qv-foot-legal">
              {legal.map((l) => <FooterLink key={l.label} {...l} />)}
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}
