import { useEffect } from 'react';
import Navbar from '../landing/layout/Navbar.jsx';
import Footer from '../landing/layout/Footer.jsx';
import Hero from '../landing/sections/Hero.jsx';
import TrustBar from '../landing/sections/TrustBar.jsx';
import BusinessCategories from '../landing/sections/BusinessCategories.jsx';
import Features from '../landing/sections/Features.jsx';
import Showcase from '../landing/sections/Showcase.jsx';
import HowItWorks from '../landing/sections/HowItWorks.jsx';
import Pricing from '../landing/sections/Pricing.jsx';
import FAQ from '../landing/sections/FAQ.jsx';
import FinalCTA from '../landing/sections/FinalCTA.jsx';
import '../landing/landing.css';

import { useSeo } from '../landing/seo.js';
import { SITE_URL } from '../landing/cities.js';

// Keep in step with the defaults in index.html (what crawlers that don't run JS see).
const TITLE = 'Quivom — Billing & Fee Software for Assam, Kolkata & Hyderabad';
const DESCRIPTION = 'Quivom is a billing, inventory and fee tracking app for shops, gyms, hostels, mess and tuition centres in Guwahati, Bijni, Bongaigaon, Kolkata and Hyderabad.';

export default function Landing() {
  useSeo({ title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/`, geoRegion: 'IN', geoPlacename: 'Assam; Kolkata; Hyderabad' });
  useEffect(() => {
    document.documentElement.classList.add('qv-smooth');
    return () => document.documentElement.classList.remove('qv-smooth');
  }, []);

  return (
    <div className="qv-root">
      <a href="#main" className="qv-skip">Skip to content</a>
      <Navbar />
      <main id="main">
        <Hero />
        <TrustBar />
        <BusinessCategories />
        <Features />
        <Showcase />
        <HowItWorks />
        <Pricing />
        <FAQ />
        <FinalCTA />
      </main>
      <Footer />
    </div>
  );
}
