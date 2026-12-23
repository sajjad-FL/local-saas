import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckIcon, XIcon } from './ui.jsx';
import './toast.css';

// A short message at the top of the screen, from anywhere:
//   toast('Dish saved.')   toast.error(err.message)   toast.warn('Only 2 left.')   toast.info('Nothing changed.')
//   toast.next('Data cleared.')  // the page is about to reload: show it afterwards
// Saves made with useMutation say it in meta instead (main.jsx shows it):
//   meta: { done: 'Plan saved.', fail: true }  // done can be (data, variables) => text; fail: the screen has no place for the error
// <ToastHost /> is mounted once in main.jsx.
const NEXT = 'toast-next';
const TIME = { ok: 3500, info: 3500, warn: 5000, error: 7000 };
let push = null;
let clear = null;
let seq = 0;

export function toast(text, tone = 'ok') {
  if (text && push) push({ id: ++seq, text: String(text), tone });
}
/** A success with an Undo button. */
toast.undo = (text, onUndo) => push?.({ id: ++seq, text, tone: 'ok', onUndo });
toast.error = (text) => toast(text || 'Something went wrong. Please try again.', 'error');
toast.warn = (text) => toast(text, 'warn');
toast.info = (text) => toast(text, 'info');
toast.clearErrors = () => clear?.(); // the person is fixing it
toast.next = (text) => { try { sessionStorage.setItem(NEXT, text); } catch { /* private mode: no message */ } };

function Toast({ item, onClose }) {
  const [held, setHeld] = useState(false); // the mouse is on it: let them finish reading
  useEffect(() => {
    if (held) return undefined;
    const t = setTimeout(onClose, item.onUndo ? 6000 : TIME[item.tone]);
    return () => clearTimeout(t);
  }, [held, item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div layout="position" className={`toast ${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}
      initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <span className="toast-mark" aria-hidden="true">{item.tone === 'ok' ? <CheckIcon size={13} /> : item.tone === 'info' ? 'i' : '!'}</span>
      <span className="toast-text">{item.text}</span>
      {item.onUndo && <button type="button" className="toast-undo" onClick={() => { onClose(); item.onUndo(); }}>Undo</button>}
      <button type="button" className="toast-x" aria-label="Close message" onClick={onClose}><XIcon size={14} /></button>
    </motion.div>
  );
}

export function ToastHost() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    // The same message again restarts it, a success clears the errors before it, and at most three show.
    push = (next) => setItems((list) => [...list.filter((x) => x.text !== next.text && !(next.tone === 'ok' && x.tone !== 'ok')), next].slice(-3));
    clear = () => setItems((list) => (list.some((x) => x.tone === 'error') ? list.filter((x) => x.tone !== 'error') : list));
    try {
      const waiting = sessionStorage.getItem(NEXT);
      sessionStorage.removeItem(NEXT);
      toast(waiting);
    } catch { /* private mode */ }
    return () => { push = null; clear = null; };
  }, []);
  return (
    <div className="toasts">
      <AnimatePresence>
        {items.map((x) => <Toast key={x.id} item={x} onClose={() => setItems((list) => list.filter((y) => y.id !== x.id))} />)}
      </AnimatePresence>
    </div>
  );
}
