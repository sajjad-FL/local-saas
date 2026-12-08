import { Button, Reveal } from '../ui.jsx';
import { SIGNUP } from '../content.js';

export default function FinalCTA() {
  return (
    <section className="qv-section qv-final-sec" aria-labelledby="qv-final-title">
      <div className="qv-wrap">
        <Reveal className="qv-final">
          <div className="qv-final-glow" aria-hidden="true" />
          <div className="qv-final-copy">
            <h2 id="qv-final-title">Ready to Simplify Your Business?</h2>
            <p>Manage billing, inventory, payments and more — all in one place.</p>
          </div>
          <Button to={SIGNUP} variant="white" size="lg" icon="arrow">Start Free</Button>
        </Reveal>
      </div>
    </section>
  );
}
