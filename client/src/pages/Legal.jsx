import { useEffect } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Logo } from '../brand.jsx';
import { useSeo } from '../landing/seo.js';
import { LEGAL, legalFromPath, legalSeo, legalUpdated, linkParts } from '../landing/legal.js';
import '../landing/landing.css';
import '../landing/legal.css';

const Text = ({ children }) => linkParts(children).map((t, i) => (
  !t.href ? t.text : t.href.startsWith('/') ? <Link key={i} to={t.href}>{t.text}</Link> : <a key={i} href={t.href}>{t.text}</a>
));

/** /privacy, /terms and /delete-account: public, signed in or not. The words are in landing/legal.js. */
export default function Legal() {
  const { pathname } = useLocation();
  const doc = legalFromPath(pathname);
  useSeo(doc ? legalSeo(doc) : {});
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  if (!doc) return <Navigate to="/" replace />;
  return (
    <div className="qv-root qv-legal">
      <a href="#main" className="qv-skip">Skip to content</a>
      <header className="qv-legal-head"><Link to="/" aria-label="Quivom home"><Logo size={30} /></Link></header>
      <main id="main">
        <h1>{doc.title}</h1>
        <p className="qv-legal-date">{legalUpdated}</p>
        <p><Text>{doc.intro}</Text></p>
        {doc.sections.map((s) => (
          <section key={s.h}>
            <h2>{s.h}</h2>
            {s.p?.map((p) => <p key={p}><Text>{p}</Text></p>)}
            {s.list && <ul>{s.list.map((l) => <li key={l}><Text>{l}</Text></li>)}</ul>}
          </section>
        ))}
      </main>
      <nav className="qv-legal-foot" aria-label="Legal">
        <Link to="/">Home</Link>
        {LEGAL.map((l) => <Link key={l.path} to={l.path} aria-current={l === doc ? 'page' : undefined}>{l.label}</Link>)}
      </nav>
    </div>
  );
}
