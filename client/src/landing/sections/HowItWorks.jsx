import Icon from '../icons.jsx';
import { Reveal, SectionHeading } from '../ui.jsx';
import { STEPS } from '../content.js';

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="qv-section" aria-labelledby="qv-how-title">
      <div className="qv-wrap">
        <SectionHeading
          id="qv-how-title"
          eyebrow="How it works"
          title="Up and running in three steps"
          text="No hardware and no training. Start from your phone or laptop."
        />
        <ol className="qv-steps">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 0.08} className="qv-step">
              <span className="qv-step-art" aria-hidden="true">
                <Icon name={s.icon} size={44} strokeWidth={2} />
                <span className="qv-step-no">{i + 1}</span>
              </span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
