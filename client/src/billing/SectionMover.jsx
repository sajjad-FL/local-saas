import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '../toast.jsx';
import { shopApi } from './lib.js';

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };

/**
 * Lets the menu's sections be dragged into another order, saved for the whole shop.
 * A section can be longer than the screen, so while one is dragged a short list of just the names shows under the pointer.
 * names: every section, in today's order. head(name) goes on the heading, grip(name) on its handle; put {list} anywhere.
 */
export function useSectionMover(biz, names) {
  const queryClient = useQueryClient();
  const [drag, setDrag] = useState(null); // { from, to, y, top, left, row }
  const stop = useRef(null);
  const jobs = useRef(Promise.resolve());
  const waiting = useRef(0);
  useEffect(() => () => stop.current?.(), []);

  /** Shows at once; saves go one after another so the last order wins. */
  const save = (order, before, text) => {
    const key = ['qv-settings', biz._id];
    void queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData(key, (s) => s && { ...s, sectionOrder: order });
    waiting.current += 1;
    jobs.current = jobs.current.then(async () => {
      let ok = false;
      try {
        await shopApi(biz._id, '/settings', { method: 'PATCH', body: { sectionOrder: order } });
        ok = true;
      } catch (e) { toast.error(`The new order was not saved. ${e.message}`); }
      waiting.current -= 1;
      if (waiting.current) return;
      queryClient.invalidateQueries({ queryKey: key });
      if (ok) { if (before) toast.undo(text, () => save(before, null, 'Old order is back.')); else toast(text); }
    });
  };
  const move = (from, to) => {
    if (to === from || to < 0 || to >= names.length) return;
    save(moved(names, from, to), names, to === 0 ? `${names[from]} is now on top.` : `${names[from]} moved below ${moved(names, from, to)[to - 1]}.`);
  };

  const start = (name) => (e) => {
    if (e.button || stop.current) return;
    e.preventDefault(); // no text selection, and the search box keeps its cursor
    const from = names.indexOf(name);
    const left = e.currentTarget.closest('.qv-section-head').getBoundingClientRect().left;
    const y0 = e.clientY;
    const row = Math.min(44, (window.innerHeight - 16) / names.length);
    const top = clamp(y0 - row * (from + 0.5), 8, window.innerHeight - 8 - row * names.length);
    let to = from;
    let on = false;
    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!on && Math.abs(ev.clientY - y0) < 5) return;
      on = true;
      to = clamp(Math.floor((ev.clientY - top) / row), 0, names.length - 1);
      setDrag({ from, to, y: clamp(ev.clientY - top - row / 2, 0, row * (names.length - 1)), top, left, row });
    };
    const end = (keep) => { stop.current(); setDrag(null); if (keep && on) move(from, to); };
    const onUp = (ev) => { if (ev.pointerId === e.pointerId) end(true); };
    const onCancel = (ev) => { if (ev.pointerId === e.pointerId) end(false); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); end(false); } };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    stop.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      stop.current = null;
    };
  };

  const order = drag && moved(names, drag.from, drag.to);
  return {
    // a finger on the heading scrolls the page, so only a mouse can drag by it; a finger uses the handle
    head: (name) => ({ onPointerDown: (e) => { if (e.pointerType === 'mouse') start(name)(e); } }),
    grip: (name) => ({
      onPointerDown: (e) => { if (e.pointerType !== 'mouse') start(name)(e); },
      onKeyDown: (e) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!by) return;
        e.preventDefault();
        const el = e.currentTarget;
        move(names.indexOf(name), names.indexOf(name) + by);
        requestAnimationFrame(() => el.focus());
      },
    }),
    list: drag && createPortal(
      <div className="qv-mover">
        <div className="qv-mover-list" style={{ top: drag.top, left: drag.left, height: drag.row * names.length }}>
          {names.map((name, i) => (
            <div key={name} className={i === drag.from ? 'on' : undefined} style={{ height: drag.row, transform: `translateY(${i === drag.from ? drag.y : order.indexOf(name) * drag.row}px)` }}>
              <Dots /><span>{name}</span>
            </div>
          ))}
        </div>
      </div>, document.body),
  };
}

export function Dots() {
  return <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">{[2.5, 7, 11.5].flatMap((y) => [4.5, 9.5].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.3" />))}</svg>;
}
