import { useId, useState } from 'react';
import Icon from '../icons.jsx';
import { Reveal, SectionHeading } from '../ui.jsx';
import { FAQ as ITEMS } from '../content.js';

function Item({ q, a, open, onToggle }) {
  const id = useId();
  return (
    <div className={`qv-q${open ? ' open' : ''}`}>
      <h3>
        <button type="button" className="qv-q-btn" id={`${id}-b`} aria-expanded={open} aria-controls={`${id}-p`} onClick={onToggle}>
          <span>{q}</span>
          <span className="qv-q-ic"><Icon name="chevron" size={18} /></span>
        </button>
      </h3>
      <div id={`${id}-p`} role="region" aria-labelledby={`${id}-b`} className="qv-a" inert={!open}>
        <div><p>{a}</p></div>
      </div>
    </div>
  );
}

/** `items` lets a city page put its own questions first; the home page uses the shared list. */
export default function FAQ({ items = ITEMS }) {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="qv-section" aria-labelledby="qv-faq-title">
      <div className="qv-wrap qv-faq-wrap">
        <SectionHeading id="qv-faq-title" eyebrow="FAQ" title="Questions, answered" />
        <Reveal className="qv-faq">
          {items.map(([q, a], i) => (
            <Item key={q} q={q} a={a} open={open === i} onToggle={() => setOpen(open === i ? -1 : i)} />
          ))}
        </Reveal>
      </div>
    </section>
  );
}
