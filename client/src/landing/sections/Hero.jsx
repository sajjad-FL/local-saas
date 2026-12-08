import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import Icon from '../icons.jsx';
import { Button } from '../ui.jsx';
import { Art, ART, CATEGORY_PHOTOS } from '../assets.jsx';
import { CATEGORIES, HERO_CHECKS, SIGNUP } from '../content.js';

const signupFor = (c) => (c.signupType ? `${SIGNUP}?type=${c.signupType}` : SIGNUP);

/** A card that floats gently over the hero art (still when the user prefers reduced motion). */
function Float({ className, children, delay = 0, distance = 6 }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={reduce ? undefined : { opacity: 1, y: [0, -distance, 0] }}
      transition={reduce ? undefined : {
        opacity: { duration: 0.5, delay },
        y: { duration: 5, repeat: Infinity, ease: 'easeInOut', delay: delay + 0.5 },
      }}
    >
      {children}
    </motion.div>
  );
}

function GoogleG() {
  return (
    <svg className="qv-g" viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function Hero() {
  return (
    <section className="qv-hero" aria-labelledby="qv-hero-title">
      <div className="qv-wrap qv-hero-grid">
        <div className="qv-hero-copy">
          <span className="qv-badge"><span className="qv-badge-flag" aria-hidden="true" />Built for Indian Shops, Gyms, Tuitions, Hostels &amp; Mess</span>
          <h1 id="qv-hero-title">
            Take your shop &amp; fee management <span className="qv-hl">online</span> from <span className="qv-swoosh">mobile</span><span className="qv-hl">.</span>
          </h1>
          <p className="qv-hero-lead">
            <span className="qv-lead-long">Generate digital bills on your phone, manage inventory, boost Google reviews automatically, and collect recurring fees for gyms, tuition, hostels &amp; mess — all in one clean platform.</span>
            <span className="qv-lead-short">Bills, stock, Google reviews and recurring fees — all from your phone.</span>
          </p>
          <div className="qv-hero-ctas">
            <Button to={SIGNUP} size="lg" icon="arrow">Get Started Free</Button>
            <Button to="#features" variant="outline" size="lg" iconStart="play">Explore Demo</Button>
          </div>
          <ul className="qv-hero-checks">
            {HERO_CHECKS.map((t) => <li key={t}><Icon name="check" size={18} strokeWidth={3} />{t}</li>)}
          </ul>
        </div>

        <div className="qv-hero-visual">
          <div className="qv-hero-glow" aria-hidden="true" />
          <Art art={ART.hero} eager className="qv-hero-img" sizes="(max-width: 767px) 100vw, (max-width: 1179px) 50vw, 560px" />
          <div aria-hidden="true">
            <Float className="qv-hcard qv-hcard-review" delay={0.3} distance={7}>
              <GoogleG />
              <span>
                <span className="qv-stars">{[0, 1, 2, 3, 4].map((i) => <Icon key={i} name="star" size={15} strokeWidth={1} fill="currentColor" />)}</span>
                <b>4.9 ★ Google Rating</b>
                <small>+126 reviews via auto-link</small>
              </span>
            </Float>
            <Float className="qv-hcard qv-hcard-stock" delay={0.45} distance={5}>
              <span className="qv-hcard-cube"><Icon name="package" size={22} strokeWidth={2.2} /></span>
              <span>
                <b>Inventory Synced</b>
                <small>142 low-stock alerts</small>
                <span className="qv-hcard-bar"><span /></span>
              </span>
            </Float>
          </div>
        </div>

        <nav className="qv-hero-rail" aria-label="Business types">
          <svg className="qv-rail-arc" viewBox="0 0 40 400" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id="qv-arc" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#F2B441" stopOpacity="0.25" />
                <stop offset="0.5" stopColor="#E9A23B" />
                <stop offset="1" stopColor="#F2B441" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path d="M36 4C2 120 2 280 36 396" fill="none" stroke="url(#qv-arc)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>
          <ul>
            {CATEGORIES.map((c) => {
              const p = CATEGORY_PHOTOS[c.key];
              return (
                <li key={c.key}>
                  <Link to={signupFor(c)} className="qv-rail-card">
                    <img src={p.src} srcSet={p.srcSet} width={p.w} height={p.h} alt="" decoding="async" />
                    <Icon name={c.icon} size={28} strokeWidth={1.8} className="qv-rail-ic" />
                    <span className="qv-rail-text"><b>{c.title}</b><small>{c.tagline}</small></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      {/* gold wave, redrawn from the asset pack's 13-gold-wave-background (that crop has other artwork cut into it) */}
      <svg className="qv-hero-wave" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="qv-wave-a" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#FCE3B4" stopOpacity="0" />
            <stop offset="0.45" stopColor="#F8C978" stopOpacity="0.55" />
            <stop offset="1" stopColor="#EFA42A" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="qv-wave-b" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#FDEBC8" stopOpacity="0.2" />
            <stop offset="1" stopColor="#F6B544" stopOpacity="0.6" />
          </linearGradient>
        </defs>
        <path d="M0 92C200 60 360 104 560 84S900 22 1110 40 1340 70 1440 30V120H0Z" fill="url(#qv-wave-b)" />
        <path d="M0 108C240 84 420 118 640 100S980 52 1180 66 1380 92 1440 70V120H0Z" fill="url(#qv-wave-a)" />
        <path d="M0 116C260 104 480 120 720 110S1100 86 1440 96V120H0Z" fill="#FFFCF7" />
      </svg>
    </section>
  );
}
