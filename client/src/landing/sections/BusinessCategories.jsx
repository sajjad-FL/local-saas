import { BusinessCard, SectionHeading } from '../ui.jsx';
import { CATEGORY_PHOTOS } from '../assets.jsx';
import { CATEGORIES, SIGNUP } from '../content.js';

export default function BusinessCategories() {
  return (
    <section id="who-its-for" className="qv-section" aria-labelledby="qv-biz-title">
      <div className="qv-wrap">
        <SectionHeading
          id="qv-biz-title"
          eyebrow="Who it's for"
          title="One app, shaped around your business"
          text="Pick your business type and Quivom sets up the right screens — from stock and bills to rooms, batches and meal plans."
        />
        <div className="qv-biz-grid">
          {CATEGORIES.map((c, i) => (
            <BusinessCard
              key={c.key}
              icon={c.icon}
              title={c.title}
              blurb={c.blurb}
              photo={CATEGORY_PHOTOS[c.key]}
              delay={i * 0.05}
              to={c.signupType ? `${SIGNUP}?type=${c.signupType}` : SIGNUP}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
