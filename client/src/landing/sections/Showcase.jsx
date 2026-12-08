import { Reveal, SectionHeading } from '../ui.jsx';
import { Art, ART } from '../assets.jsx';

const ITEMS = [
  { art: ART.laptop, title: 'On your laptop', text: 'The full dashboard: sales, bills, fees and reports at a glance.' },
  { art: ART.phone, title: 'On your phone', text: 'Create a bill and send it on WhatsApp from anywhere.' },
  { art: ART.posKit, title: 'At your counter', text: 'Bill customers at the counter and take UPI payments.' },
];

export default function Showcase() {
  return (
    <section className="qv-section qv-showcase-sec" aria-labelledby="qv-show-title">
      <div className="qv-wrap">
        <SectionHeading
          id="qv-show-title"
          eyebrow="Works everywhere"
          title="From the counter to your pocket"
          text="The same business, the same numbers — on whichever screen is in front of you."
        />
        <div className="qv-showcase">
          {ITEMS.map((it, i) => (
            <Reveal as="figure" key={it.title} delay={i * 0.06} className="qv-show-card">
              <div className="qv-show-img"><Art art={it.art} sizes="(max-width: 767px) 90vw, 380px" /></div>
              <figcaption>
                <b>{it.title}</b>
                <span>{it.text}</span>
              </figcaption>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
