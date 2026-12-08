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

const TITLE = 'Quivom — Billing, Inventory & Fee Management for Indian Businesses';
const DESCRIPTION = 'Quivom is an all-in-one app for Indian shops, gyms, tuition centres, hostels and mess businesses: digital billing, inventory, recurring fees, payments, Google reviews and reports.';

export default function Landing() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = TITLE;
    let meta = document.querySelector('meta[name="description"]');
    const created = !meta;
    if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta); }
    const prevDesc = meta.content;
    meta.content = DESCRIPTION;
    document.documentElement.classList.add('qv-smooth');
    return () => {
      document.title = prevTitle;
      if (created) meta.remove(); else meta.content = prevDesc;
      document.documentElement.classList.remove('qv-smooth');
    };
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
