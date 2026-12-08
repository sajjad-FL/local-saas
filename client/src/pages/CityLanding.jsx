import { useEffect } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import Navbar from '../landing/layout/Navbar.jsx';
import Footer from '../landing/layout/Footer.jsx';
import Features from '../landing/sections/Features.jsx';
import Pricing from '../landing/sections/Pricing.jsx';
import FAQ from '../landing/sections/FAQ.jsx';
import { Button, FeatureCard, SectionHeading } from '../landing/ui.jsx';
import { CATEGORIES, FAQ as GENERAL_FAQ, LOGIN, SIGNUP } from '../landing/content.js';
import { CITIES, cityFromPath, cityPath, citySeo, stateOf } from '../landing/cities.js';
import { useSeo } from '../landing/seo.js';
import '../landing/landing.css';

export default function CityLanding() {
  const { pathname } = useLocation();
  const city = cityFromPath(pathname);
  const seo = city ? citySeo(city) : null;
  useSeo(seo || {});
  useEffect(() => {
    document.documentElement.classList.add('qv-smooth');
    window.scrollTo(0, 0);
    return () => document.documentElement.classList.remove('qv-smooth');
  }, [pathname]);

  if (!city) return <Navigate to="/" replace />;
  const st = stateOf(city);
  const cat = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
  const others = CITIES.filter((c) => c.slug !== city.slug);

  return (
    <div className="qv-root">
      <a href="#main" className="qv-skip">Skip to content</a>
      <Navbar />
      <main id="main">
        <section className="qv-city-hero" aria-labelledby="qv-city-title">
          <div className="qv-wrap qv-city-head">
            <nav aria-label="Breadcrumb" className="qv-crumbs">
              <Link to="/">Home</Link><span aria-hidden="true">/</span><span aria-current="page">{city.city}</span>
            </nav>
            <span className="qv-badge"><span className="qv-badge-flag" aria-hidden="true" />Serving {city.city}, {st.name}</span>
            <h1 id="qv-city-title">{city.h1}</h1>
            {city.intro.map((p) => <p key={p.slice(0, 24)} className="qv-city-lead">{p}</p>)}
            <div className="qv-hero-ctas">
              <Button to={SIGNUP} size="lg" icon="arrow">Get an account</Button>
              <Button to={LOGIN} variant="outline" size="lg">Log in</Button>
            </div>
            <p className="qv-city-note">Accounts are set up by our team: contact us, tell us about your business, and your login arrives on WhatsApp.</p>
          </div>
        </section>

        <section className="qv-section qv-section-tint" aria-labelledby="qv-city-who">
          <div className="qv-wrap">
            <SectionHeading
              id="qv-city-who"
              eyebrow={`In ${city.city}`}
              title={`How ${city.city} businesses use Quivom`}
              text="One app that changes its screens to fit the business you run."
            />
            <div className="qv-feature-grid">
              {city.local.map((l, i) => (
                <FeatureCard key={l.key} icon={cat[l.key].icon} title={cat[l.key].title} text={l.text} delay={(i % 3) * 0.06} />
              ))}
            </div>
          </div>
        </section>

        <Features />
        <Pricing />
        <FAQ items={[...city.faq, ...GENERAL_FAQ]} />

        <section className="qv-section qv-section-tint" aria-labelledby="qv-city-more">
          <div className="qv-wrap qv-city-more">
            <h2 id="qv-city-more">Also serving Assam, Kolkata and Hyderabad</h2>
            <ul>
              {others.map((c) => (
                <li key={c.slug}><Link to={cityPath(c)}>Billing software in {c.city}, {stateOf(c).name}</Link></li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
