import { useState } from 'react';
import { PricingCard, SectionHeading } from '../ui.jsx';
import { PLANS, YEARLY_DISCOUNT } from '../content.js';

export default function Pricing() {
  const [yearly, setYearly] = useState(false);
  return (
    <section id="pricing" className="qv-section qv-section-tint" aria-labelledby="qv-price-title">
      <div className="qv-wrap">
        <SectionHeading
          id="qv-price-title"
          eyebrow="Pricing"
          title="Simple plans that grow with you"
          text="Start free, then pick the plan that fits. Upgrade any time — your data stays put."
        />
        <div className="qv-toggle" role="radiogroup" aria-label="Billing period">
          <button type="button" role="radio" aria-checked={!yearly} className={!yearly ? 'on' : ''} onClick={() => setYearly(false)}>Monthly</button>
          <button type="button" role="radio" aria-checked={yearly} className={yearly ? 'on' : ''} onClick={() => setYearly(true)}>
            Yearly {YEARLY_DISCOUNT > 0 && <span className="qv-save">Save {Math.round(YEARLY_DISCOUNT * 100)}%</span>}
          </button>
        </div>
        <div className="qv-plans">
          {PLANS.map((p, i) => (
            <PricingCard key={p.name} plan={p} yearly={yearly} discount={YEARLY_DISCOUNT} delay={i * 0.06} />
          ))}
        </div>
        <p className="qv-plan-note">Prices in Indian rupees. Taxes as applicable.</p>
      </div>
    </section>
  );
}
