import Icon from '../icons.jsx';
import { Reveal } from '../ui.jsx';
import { TRUST } from '../content.js';

// One rounded strip with four benefits, as in the asset pack (26-trust-benefits-strip)
export default function TrustBar() {
  return (
    <section className="qv-trust" aria-label="Why businesses choose Quivom">
      <div className="qv-wrap">
        <ul className="qv-trust-grid">
          {TRUST.map((t, i) => (
            <Reveal as="li" key={t.title} delay={i * 0.05} className="qv-trust-item">
              <Icon name={t.icon} size={36} strokeWidth={1.7} className="qv-trust-ic" />
              <span><b>{t.title}</b><small>{t.text}</small></span>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}
