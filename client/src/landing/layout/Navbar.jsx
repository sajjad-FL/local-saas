import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../../brand.jsx';
import Icon from '../icons.jsx';
import { Button } from '../ui.jsx';
import { CATEGORIES, LOGIN, SIGNUP } from '../content.js';

const LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
];
const signupFor = (c) => (c.signupType ? `${SIGNUP}?type=${c.signupType}` : SIGNUP);

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);       // mobile drawer
  const [who, setWho] = useState(false);         // "Who it's for" dropdown
  const whoRef = useRef(null);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  // close the dropdown on outside click or Escape; close the drawer on Escape
  useEffect(() => {
    const click = (e) => { if (whoRef.current && !whoRef.current.contains(e.target)) setWho(false); };
    const key = (e) => { if (e.key === 'Escape') { setWho(false); setMenu(false); } };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, []);

  // lock page scroll behind the open drawer
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menu]);

  const close = () => setMenu(false);

  return (
    <header className={`qv-nav-outer${scrolled ? ' scrolled' : ''}`}>
      <div className="qv-wrap">
        <nav className="qv-nav" aria-label="Main">
          <Link to="/" className="qv-nav-logo" aria-label="Quivom home"><Logo size={30} /></Link>
  
          <ul className="qv-nav-links">
            <li className="qv-who" ref={whoRef}>
              <button type="button" className="qv-who-btn" aria-expanded={who} aria-controls="qv-who-menu" onClick={() => setWho((v) => !v)}>
                Who It&apos;s For <Icon name="chevron" size={16} className={who ? 'flip' : ''} />
              </button>
              <div id="qv-who-menu" className={`qv-who-menu${who ? ' open' : ''}`} hidden={!who}>
                {CATEGORIES.map((c) => (
                  <Link key={c.key} to={signupFor(c)} className="qv-who-item" onClick={() => setWho(false)}>
                    <span className="qv-who-ic"><Icon name={c.icon} size={18} /></span>
                    <span><b>{c.title}</b><small>{c.blurb}</small></span>
                  </Link>
                ))}
              </div>
            </li>
            {LINKS.map((l) => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}
          </ul>
  
          <div className="qv-nav-actions">
            <Link to={LOGIN} className="qv-nav-login">Log in</Link>
            <Button to={SIGNUP} size="sm" icon="arrow">Start Free</Button>
            <button type="button" className="qv-burger" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} aria-controls="qv-drawer" onClick={() => setMenu((v) => !v)}>
              <Icon name={menu ? 'x' : 'menu'} size={22} />
            </button>
          </div>
        </nav>
      </div>

      <div id="qv-drawer" className={`qv-drawer${menu ? ' open' : ''}`} hidden={!menu}>
        <div className="qv-wrap">
          <p className="qv-drawer-label">Who it&apos;s for</p>
          <div className="qv-drawer-cats">
            {CATEGORIES.map((c) => (
              <Link key={c.key} to={signupFor(c)} className="qv-drawer-cat" onClick={close}>
                <span className="qv-who-ic"><Icon name={c.icon} size={18} /></span>{c.title}
              </Link>
            ))}
          </div>
          <div className="qv-drawer-links">
            {LINKS.map((l) => <a key={l.href} href={l.href} onClick={close}>{l.label}</a>)}
            <Link to={LOGIN} onClick={close}>Log in</Link>
          </div>
          <Button to={SIGNUP} block onClick={close} icon="arrow">Start Free</Button>
        </div>
      </div>
    </header>
  );
}
