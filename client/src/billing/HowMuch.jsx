import { useEffect, useRef, useState } from 'react';
import { formatRupees, parseRupeesInput, qtyLabel } from './lib.js';
import { Modal } from './parts.jsx';

const weightLabel = (grams) => (grams < 1000 ? `${grams} g` : qtyLabel(grams / 1000, 'kg'));
const pieceLabel = (n) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

// usual: the tiles; step: what − and + change
const WAYS = {
  piece: { label: 'Quantity', usual: [1, 2, 5, 10], step: 1, name: pieceLabel, aria: 'How many pieces' },
  weight: { label: 'Weight', usual: [250, 500, 1000, 2000], step: 50, name: weightLabel, aria: 'Weight in grams' }, // grams
  amount: { label: 'Amount', usual: [250, 500, 1000, 2000], step: 10, name: weightLabel, aria: 'Amount in rupees' }, // "₹100 of it"
};

/**
 * How much of a sweet: by the piece, by weight, or for an amount like ₹100.
 * pricePaise: for 1 kg. piecePaise: for one piece, null when it is sold by weight only.
 */
export default function HowMuch({ product: p, pricePaise, piecePaise = null, onPieces, onBill, left, onClose, onAdd }) {
  const [way, setWay] = useState(piecePaise != null ? 'piece' : 'weight');
  const [text, setText] = useState(piecePaise != null ? '1' : '250');
  const [err, setErr] = useState(null);
  const input = useRef(null);
  const { label, usual, step, name, aria } = WAYS[way];

  // At a counter with a keyboard: type a number, press Enter. On a phone the keyboard would cover the buttons.
  const ready = () => { if (window.matchMedia('(pointer: fine)').matches) setTimeout(() => { input.current?.focus(); input.current?.select(); }); };
  useEffect(ready, []);
  const put = (v) => { setText(String(v)); setErr(null); };
  const go = (to, v) => { setWay(to); put(v); ready(); };

  const n = parseRupeesInput(text) ?? 0;
  const gramCost = (g) => Math.round((g / 1000) * pricePaise); // the same sum as the bill
  // Bills keep weight to the gram, so the total shows what the bill will really say.
  const grams = way === 'weight' ? Math.round(n) : way === 'amount' && pricePaise > 0 ? Math.round((n * 100 * 1000) / pricePaise) : 0;
  const total = way === 'piece' ? Math.round(n * piecePaise) : gramCost(grams);

  const submit = (e) => {
    e.preventDefault();
    if (way === 'piece') return n > 0 && Number.isInteger(n) ? onPieces(n) : setErr('Type how many pieces, like 3.');
    if (way === 'weight' && n > 0 && n < 1) return setErr('Type the weight in grams: 500 for half a kg.');
    if (!(grams > 0)) return setErr(way === 'weight' ? 'Type the weight in grams, like 350.' : 'Type the amount in ₹, like 100.');
    if (grams / 1000 > left + 1e-9) return setErr(`Only ${weightLabel(Math.round(left * 1000))} left in stock.`);
    onAdd(grams / 1000);
  };

  return (
    <Modal onClose={onClose} label={`How much ${p.name}?`}>
      <form className="qv-much" onSubmit={submit}>
        <header>
          <h3>{p.name}</h3>
          <p>{piecePaise != null && `${formatRupees(piecePaise)} per piece  •  `}{formatRupees(pricePaise)} per kg{onBill > 0 && <small>{weightLabel(Math.round(onBill * 1000))} already on the bill</small>}</p>
        </header>
        {piecePaise != null && (
          <div className="qv-much-ways" role="radiogroup" aria-label="Sell by">
            <button type="button" role="radio" aria-checked={way === 'piece'} onClick={() => go('piece', 1)}>By Piece</button>
            <button type="button" role="radio" aria-checked={way !== 'piece'} onClick={() => go('weight', 250)}>By Weight</button>
          </div>
        )}
        <div className="qv-much-usual">
          {usual.map((v) => (
            <button key={v} type="button" aria-pressed={(way === 'piece' ? n : grams) === v} disabled={way !== 'piece' && v / 1000 > left + 1e-9} onClick={() => go(way === 'amount' ? 'weight' : way, v)}>
              <b>{name(v)}</b><span>{formatRupees(way === 'piece' ? v * piecePaise : gramCost(v))}</span>
            </button>
          ))}
        </div>
        <div className="qv-much-sum">
          <div>
            <div className="qv-much-label">
              <span>{label}</span>
              {way !== 'piece' && <button type="button" onClick={() => (way === 'weight' ? go('amount', 100) : go('weight', 250))}>{way === 'weight' ? 'Type ₹ instead' : 'Type weight instead'}</button>}
            </div>
            <div className="qv-much-step">
              <button type="button" aria-label="Less" disabled={n <= step} onClick={() => put(Math.max(step, n - step))}>−</button>
              <label>
                {way === 'amount' && <span>₹</span>}
                <input ref={input} value={text} size={Math.max(1, text.length)} maxLength={6} inputMode={way === 'amount' ? 'decimal' : 'numeric'} aria-label={aria} onChange={(e) => put(e.target.value)} />
                {way === 'weight' && <span>g</span>}
              </label>
              <button type="button" aria-label="More" onClick={() => put(n + step)}>+</button>
            </div>
          </div>
          <div className="qv-much-total" aria-live="polite">
            <span>{way === 'amount' && grams > 0 ? `Total, ${weightLabel(grams)}` : 'Total'}</span>
            <b>{formatRupees(total)}</b>
          </div>
        </div>
        {err && <div className="qv-error" role="alert">{err}</div>}
        <button type="submit" className="btn qv-much-add">Add to bill</button>
      </form>
    </Modal>
  );
}
