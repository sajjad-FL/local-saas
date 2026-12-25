// Pieces shared by the QEVION shop pages on the website.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { XIcon, ChevronIcon } from '../ui.jsx';
import { shopApi, loadAllProducts } from './lib.js';

/** The shop's settings (name, kind, UPI, credit, GST, access level). */
export function useShopSettings(bizId) {
  return useQuery({ queryKey: ['qv-settings', bizId], queryFn: () => shopApi(bizId, '/settings').then((r) => r.settings) });
}

/** Every product of the shop, kept in one cache that New sale, Stock and Labels share. */
export function useShopProducts(bizId) {
  return useQuery({ queryKey: ['qv-products', bizId], queryFn: () => loadAllProducts(bizId), staleTime: 15_000 });
}

/** A popup: Escape or a click outside closes it. */
export function Modal({ onClose, label, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className={`modal-content qv-modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="qv-icon-btn qv-close" aria-label="Close" onClick={onClose}><XIcon size={18} /></button>
        {children}
      </div>
    </div>
  );
}

/** A row of choices where one is picked. */
export function Seg({ options, value, onChange, small }) {
  return (
    <div className={`qv-seg${small ? ' small' : ''}`} role="radiogroup">
      {options.map((o) => (
        <button key={String(o.key)} type="button" role="radio" aria-checked={o.key === value} className={o.key === value ? 'on' : ''} onClick={() => onChange(o.key)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Page title with an optional line above it and buttons on the right. */
export function PageHead({ kicker, title, children, crumbs }) {
  return (
    <>
      {crumbs && (
        <nav className="qv-crumbs" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={c.label} className="qv-crumb">
              {i > 0 && <ChevronIcon size={14} />}
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="page-header home-header db-head qv-pagehead">
        <div className="page-title-wrap">
          {kicker && <p className="db-date">{kicker}</p>}
          <h1 className="db-hello">{title}</h1>
        </div>
        {children && <div className="qv-head-actions">{children}</div>}
      </div>
    </>
  );
}

/** Tabs across the top of a page. */
export function Tabs({ tabs, value, onChange, label = 'Show' }) {
  return (
    <div className="db-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={String(t.key)} type="button" role="tab" aria-selected={value === t.key} className={`db-tab ${value === t.key ? 'on' : ''}`} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count > 0 && <span className="db-tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Round filter buttons, the same as the menu sections on New sale. */
export function Chips({ tabs, value, onChange, label = 'Show' }) {
  return (
    <div className="qv-chips" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={String(t.key)} type="button" role="tab" aria-selected={value === t.key} className={`qv-chip${value === t.key ? ' on' : ''}`} onClick={() => onChange(t.key)}>
          {t.label}{t.count > 0 && <span className="qv-chip-n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A labelled form field. */
export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`qv-field ${className}`}>
      <span className="qv-field-label">{label}</span>
      {children}
      {hint && <small className="qv-field-hint">{hint}</small>}
    </label>
  );
}

/** One number on a summary card. */
export function Stat({ label, value, tone, sub, to }) {
  const body = (
    <>
      <small>{label}</small>
      <b className={tone ? `t-${tone}` : ''}>{value}</b>
      {sub && <span className="qv-stat-sub">{sub}</span>}
    </>
  );
  return to ? <Link to={to} className="qv-stat link">{body}</Link> : <div className="qv-stat">{body}</div>;
}

export function Empty({ title, children, action }) {
  return (
    <div className="qv-empty card">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Only owners and managers (access level 2+) may change stock, prices and settings. */
/** Restaurants are paid on the spot: no customer dues, credit, payments or reminders. */
export const takesDues = (biz) => biz?.shopKind !== 'restaurant';
/** Udhaar is switched on, or an old balance is still open (it must stay visible to be collected). */
export const showsDues = (biz, settings, open) => takesDues(biz) && (!!settings?.creditEnabled || !!open);

export const canManage = (settings) => (settings?.access?.level ?? 0) >= 2;
