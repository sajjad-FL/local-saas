import { FeatureCard, SectionHeading } from '../ui.jsx';
import { FEATURES } from '../content.js';

export default function Features() {
  return (
    <section id="features" className="qv-section qv-section-tint" aria-labelledby="qv-feat-title">
      <div className="qv-wrap">
        <SectionHeading
          id="qv-feat-title"
          eyebrow="Features"
          title="Everything you need to run and grow"
          text="The daily work of a small business — billing, stock, fees, customers and reviews — handled in one place."
        />
        <div className="qv-feature-grid">
          {FEATURES.map((f, i) => <FeatureCard key={f.title} {...f} delay={(i % 3) * 0.06} />)}
        </div>
      </div>
    </section>
  );
}
