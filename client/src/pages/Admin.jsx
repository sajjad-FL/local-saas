import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Link, matchPath, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { api, rupees, waLink } from '../api.js';
import {
  Avatar, ShieldIcon, SearchIcon, XIcon, PhoneIcon, WhatsAppIcon, CopyIcon, LogOutIcon,
  PauseIcon, PlayIcon, ChevronIcon, PlusIcon, EyeIcon, CheckIcon, DownloadIcon, PrinterIcon, LinkIcon, EditIcon, AlertCircleIcon, BuildingIcon, BIZ_TYPES,
  Loader,
} from '../ui.jsx';

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const typeLabel = (t) => BIZ_TYPES[t]?.label || t;
const ACTIONS = {
  suspend_business: 'Paused business',
  resume_business: 'Resumed business',
  note_business: 'Updated note on',
  suspend_owner: 'Paused all businesses of',
  resume_owner: 'Resumed all businesses of',
  reset_password: 'Reset password for',
  disable_write: 'Disabled write access for',
  enable_write: 'Enabled write access for',
  disable_owner_write: 'Disabled write access for all businesses of',
  enable_owner_write: 'Enabled write access for all businesses of',
  addon_on: 'Switched on an add-on for',
  addon_off: 'Switched off an add-on for',
  create_account: 'Created the account of',
  edit_business: 'Edited details of',
  edit_owner: 'Edited the owner account of',
  store_links: 'Updated store links for',
};
// Paid extras the admin switches on per business (server: Business.addons)
const ADDONS = [
  ['storeQr', 'Store QR page', 'One QR for the shop: customers see Google review, Instagram, Facebook, WhatsApp and directions. The admin or the owner (in Settings) fills the links.'],
  ['productQr', 'Product QR (ELQIVO app)', 'Products with photos and a certificate QR per product, made in the ELQIVO phone app with the owner’s usual login.'],
  ['shopInventory', 'Shop inventory (QEVION app)', 'Scan barcodes to add products with ₹ prices, photos and stock counts, in the QEVION phone app with the owner’s usual login.'],
];
// QEVION: the kind of shop. The app's words, fields and screens follow it (server: addons/shopKinds.js).
const SHOP_KINDS = [
  ['general', 'General / Kirana store'],
  ['medical', 'Medical store / Pharmacy'],
  ['electrical', 'Electrical & hardware'],
  ['textile', 'Cloth & garments'],
  ['eggs', 'Eggs & poultry'],
  ['motorparts', 'Motor & spare parts'],
  ['restaurant', 'Restaurant / Hotel / Sweet shop'],
];
const SHOP_KIND_HINT = {
  general: 'Plain products, MRP and stock.',
  medical: 'Batches and expiry, drug licence on bills, expiring-stock list.',
  electrical: 'Contractor prices, labour/service items, boxes and coils.',
  textile: 'Sizes and colours, sell by metre, cloth wording.',
  eggs: 'Trays and pieces, daily rates, wholesale buyers.',
  motorparts: 'Part numbers, mechanic prices, labour charges.',
  restaurant: 'Menu of dishes, dine-in table / takeaway on bills, cashier name, short bill numbers.',
};
function ShopKindField({ value, onChange }) {
  return (
    <label className="field" style={{ marginTop: 10 }}>
      <span className="input-label">Shop kind (QEVION app)</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {SHOP_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <span className="field-hint">The app’s screens and words fit this shop: {SHOP_KIND_HINT[value]}</span>
    </label>
  );
}

const ADDON_SHORT = { storeQr: 'Store QR', productQr: 'Product QR', shopInventory: 'Inventory' };
const ADDON_HINT = {
  storeQr: 'One shop QR for reviews, socials, WhatsApp and directions.',
  productQr: 'Photos and a certificate QR per product, from the ELQIVO app.',
  shopInventory: 'Barcode scanning, prices and stock, from the QEVION app.',
};
const REASONS = ['Platform fee not paid', 'Requested by the owner', 'Account under review'];
const WRITE_REASONS = ['Platform fee pending', 'Requested by the owner', 'Account under review'];

// A business only stands out when something is off: paused, view-only, or no member payment lately.
const DAY = 86400000;
const QUIET_DAYS = 30;
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / DAY) : null);
function flagsOf(b) {
  const paused = b.status === 'suspended';
  const viewOnly = !paused && b.writeEnabled === false;
  const days = daysSince(b.lastPayment);
  return { paused, viewOnly, noPayEver: days === null, quiet: days !== null && days > QUIET_DAYS, days };
}
const needsAttention = (f) => f.paused || f.viewOnly || f.quiet || f.noPayEver;
const ago = (days) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`);

// Platform admin: every business and owner on this Local SaaS, with pause/resume and support tools
export default function AdminPanel({ me, onLogout, hasBusiness }) {
  const [tab, setTab] = useState('overview');
  const [openBiz, setOpenBiz] = useState(null);
  const [toast, setToast] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const editId = matchPath('/admin/businesses/:id', location.pathname)?.params.id;
  const notify = (text) => setToast({ text, at: Date.now() });
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);
  const backToList = () => { setTab('businesses'); navigate('/admin'); };

  return (
    <div className="admin">
      <header className="admin-top">
        <div className="admin-brand">
          <span className="admin-mark"><ShieldIcon size={18} /></span>
          <div>
            <b>Platform admin</b>
            <span className="muted small">{me.name || me.phone}</span>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {hasBusiness && <Link to="/" className="btn btn-secondary">My business</Link>}
          <button type="button" className="btn-secondary" onClick={onLogout} aria-label="Sign out"><LogOutIcon size={15} /><span className="hide-sm"> Sign out</span></button>
        </div>
      </header>

      {editId && <main className="admin-main"><EditBusiness key={editId} id={editId} onBack={backToList} notify={notify} /></main>}

      {/* kept mounted while editing so the list keeps its search, filters and sort */}
      <main className="admin-main" hidden={!!editId}>
        <div className="money-tabs admin-tabs" role="tablist" aria-label="Admin sections">
          {[['overview', 'Overview'], ['businesses', 'Businesses'], ['owners', 'Owners'], ['log', 'Activity']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>

        {tab === 'overview' && <Overview onOpen={setOpenBiz} />}
        {tab === 'businesses' && <Businesses onOpen={setOpenBiz} />}
        {tab === 'owners' && <Owners />}
        {tab === 'log' && <ActivityLog />}
      </main>

      <AnimatePresence>
        {openBiz && !editId && <BusinessDetail id={openBiz} onClose={() => setOpenBiz(null)} notify={notify} />}
      </AnimatePresence>
      <AnimatePresence>
        {toast && (
          <motion.div key={toast.at} className="admin-toast" role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
            <span className="admin-toast-tick"><CheckIcon size={14} /></span>{toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Overview({ onOpen }) {
  const { data: s } = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api('/admin/stats') });
  const { data: paused = [] } = useQuery({ queryKey: ['admin', 'businesses', '', 'suspended', '', ''], queryFn: () => api('/admin/businesses?status=suspended') });
  const { data: readOnly = [] } = useQuery({ queryKey: ['admin', 'businesses', '', 'active', '', 'disabled'], queryFn: () => api('/admin/businesses?status=active&write=disabled') });
  if (!s) return <div className="card skeleton" style={{ minHeight: 200 }} aria-hidden="true" />;
  return (
    <>
      <div className="money-cards">
        <div className="money-card"><span className="money-label">Businesses</span><b>{s.businesses}</b><span className="muted small">{s.active} running · {s.readOnly || 0} view-only · {s.suspended} paused</span></div>
        <div className="money-card"><span className="money-label">Owners</span><b>{s.owners}</b><span className="muted small">{s.users} accounts in total</span></div>
        <div className="money-card"><span className="money-label">Active members</span><b>{s.activeMembers.toLocaleString('en-IN')}</b><span className="muted small">across all businesses</span></div>
        <div className="money-card"><span className="money-label">Collected this month</span><b className="green-text">{rupees(s.receivedThisMonth)}</b><span className="muted small">{s.paymentsThisMonth} payments recorded</span></div>
      </div>
      <div className="analytics-card admin-types">
        <span className="muted small">New in the last 30 days: <b>{s.newBusinesses30d}</b></span>
        {Object.entries(s.byType).map(([t, n]) => <span key={t} className="badge gray">{typeLabel(t)}: {n}</span>)}
      </div>
      <div className="analytics-card">
        <h3 className="analytics-card-title">View-only businesses (writes blocked)</h3>
        {!readOnly.length && <p className="muted small" style={{ margin: '6px 0 0' }}>None. All active businesses have write access.</p>}
        {readOnly.length > 0 && <BizTable list={readOnly} onOpen={onOpen} />}
      </div>
      <div className="analytics-card">
        <h3 className="analytics-card-title">Paused businesses</h3>
        {!paused.length && <p className="muted small" style={{ margin: '6px 0 0' }}>None. Every business is running.</p>}
        {paused.length > 0 && <BizTable list={paused} onOpen={onOpen} />}
      </div>
    </>
  );
}

// onTurnOn: switching on opens a form first (Store QR page asks for the shop's links)
function AddonSwitch({ businessId, addon, enabled, onTurnOn }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: () => api(`/admin/businesses/${businessId}/addons`, { method: 'POST', body: { [addon]: !enabled } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  return (
    <button type="button" role="switch" aria-checked={enabled} aria-label={`Toggle ${addon}`} disabled={toggle.isPending}
      className={`admin-switch ${enabled ? 'on' : 'off'}`} onClick={() => (!enabled && onTurnOn ? onTurnOn() : toggle.mutate())}>
      <span className="admin-switch-thumb" />
    </button>
  );
}

// Exceptions only: nothing is shown for a business that is running with write access
function StateBadges({ f }) {
  if (f.paused) return <span className="badge red">Paused</span>;
  if (f.viewOnly) return <span className="badge amber">View-only</span>;
  return <span className="admin-ok">Running</span>;
}

function StateNote({ b, f }) {
  if (f.paused) return <span className="admin-note-line red-text">Paused {fmt(b.suspendedAt)}{b.suspendedReason ? `: ${b.suspendedReason}` : ''}</span>;
  if (f.viewOnly) return <span className="admin-note-line amber-text">View-only since {fmt(b.readOnlyAt)}: {b.readOnlyReason || 'Writes disabled'}</span>;
  return null;
}

function LastPaid({ b, f }) {
  if (f.noPayEver) return <span className="admin-dim">No payments yet</span>;
  return (
    <span className={f.quiet ? 'amber-text' : ''} title={f.quiet ? `No member payment in over ${QUIET_DAYS} days` : undefined}>
      {fmt(b.lastPayment)} <span className="admin-dim">· {ago(f.days)}</span>
    </span>
  );
}

const AddonChips = ({ b }) => {
  const on = ADDONS.filter(([k]) => b.addons?.[k]);
  if (!on.length) return <span className="admin-dim">—</span>;
  return <span className="admin-addons">{on.map(([k, label]) => <span key={k} className="badge gray" title={label}>{ADDON_SHORT[k]}</span>)}</span>;
};

// Read-only list: a table on wide screens, cards on phones. Controls live in the business detail.
function BizTable({ list, onOpen }) {
  const open = (id) => () => onOpen(id);
  const key = (id) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(id); } };
  return (
    <>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr className="admin-th-groups">
              <th colSpan={2} />
              <th className="grp">Plan</th>
              <th colSpan={3} className="grp">Usage &amp; revenue</th>
              <th colSpan={2} />
            </tr>
            <tr>
              <th>Business</th>
              <th>Owner</th>
              <th>Add-ons</th>
              <th className="num">Members</th>
              <th className="num">This month</th>
              <th>Last payment</th>
              <th>Status</th>
              <th aria-label="Edit" />
            </tr>
          </thead>
          <tbody>
            {list.map((b) => {
              const f = flagsOf(b);
              return (
                <tr key={b._id} className={f.paused ? 'is-paused' : f.viewOnly ? 'is-viewonly' : ''} tabIndex={0} onClick={open(b._id)} onKeyDown={key(b._id)} aria-label={`Open ${b.name}`}>
                  <td>
                    <span className="admin-biz">
                      <Avatar name={b.name} />
                      <span className="admin-biz-text">
                        <b>{b.name}</b>
                        <span className="admin-dim">{typeLabel(b.type)}</span>
                        <StateNote b={b} f={f} />
                      </span>
                    </span>
                  </td>
                  <td>
                    {b.owner
                      ? <span className="admin-stack"><span>{b.owner.name || 'Owner'}</span><span className="admin-dim">{b.owner.phone}</span></span>
                      : <span className="admin-dim">No owner</span>}
                  </td>
                  <td><AddonChips b={b} /></td>
                  <td className="num">{b.activeMembers ? <b>{b.activeMembers}</b> : <span className="admin-dim">0</span>}</td>
                  <td className="num">{b.receivedThisMonth ? <b className="green-text">{rupees(b.receivedThisMonth)}</b> : <span className="admin-dim">{rupees(0)}</span>}</td>
                  <td><LastPaid b={b} f={f} /></td>
                  <td><StateBadges f={f} /></td>
                  <td className="chev">
                    <Link to={`/admin/businesses/${b._id}`} className="admin-row-edit" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} aria-label={`Edit ${b.name}`} title="Edit business">
                      <EditIcon size={14} />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="admin-cards">
        {list.map((b) => {
          const f = flagsOf(b);
          return (
            <li key={b._id}>
              <button type="button" className={`admin-card ${f.paused ? 'is-paused' : f.viewOnly ? 'is-viewonly' : ''}`} onClick={open(b._id)}>
                <span className="admin-card-head">
                  <Avatar name={b.name} />
                  <span className="admin-biz-text">
                    <b>{b.name}</b>
                    <span className="admin-dim">{typeLabel(b.type)} · {b.owner ? `${b.owner.name || 'Owner'} · ${b.owner.phone}` : 'no owner'}</span>
                  </span>
                  {(f.paused || f.viewOnly) && <StateBadges f={f} />}
                  <span className="admin-card-chev-space" aria-hidden="true" />
                </span>
                <StateNote b={b} f={f} />
                <span className="admin-card-stats">
                  <span><small>Members</small><b>{b.activeMembers}</b></span>
                  <span><small>This month</small><b className={b.receivedThisMonth ? 'green-text' : ''}>{rupees(b.receivedThisMonth)}</b></span>
                  <span><small>Last payment</small><LastPaid b={b} f={f} /></span>
                </span>
                {ADDONS.some(([k]) => b.addons?.[k]) && <AddonChips b={b} />}
              </button>
              <Link to={`/admin/businesses/${b._id}`} className="admin-card-edit" aria-label={`Edit ${b.name}`}><EditIcon size={15} /></Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const SORTS = [
  ['attention', 'Needs attention first'],
  ['newest', 'Newest first'],
  ['name', 'Name A–Z'],
  ['members', 'Most members'],
  ['revenue', 'Most collected this month'],
  ['lastPayment', 'Latest payment'],
];
const attentionRank = (b) => { const f = flagsOf(b); return f.paused ? 0 : f.viewOnly ? 1 : f.quiet ? 2 : f.noPayEver ? 3 : 4; };
const sorters = {
  attention: (a, b) => attentionRank(a) - attentionRank(b),
  newest: () => 0, // the server already sends newest first
  name: (a, b) => a.name.localeCompare(b.name),
  members: (a, b) => b.activeMembers - a.activeMembers,
  revenue: (a, b) => b.receivedThisMonth - a.receivedThisMonth,
  lastPayment: (a, b) => new Date(b.lastPayment || 0) - new Date(a.lastPayment || 0),
};

function Businesses({ onOpen }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [write, setWrite] = useState('');
  const [view, setView] = useState('all'); // summary tile: all | attention | paused | viewonly | quiet
  const [sort, setSort] = useState('attention');
  // One fetch for everything: counts stay the same while searching and filtering
  const { data: all, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'businesses', 'all'],
    queryFn: () => api('/admin/businesses'),
  });

  const counts = useMemo(() => {
    const c = { all: 0, attention: 0, paused: 0, viewonly: 0, quiet: 0 };
    (all || []).forEach((b) => {
      const f = flagsOf(b);
      c.all += 1;
      if (needsAttention(f)) c.attention += 1;
      if (f.paused) c.paused += 1;
      if (f.viewOnly) c.viewonly += 1;
      if (f.quiet || f.noPayEver) c.quiet += 1;
    });
    return c;
  }, [all]);

  const list = useMemo(() => {
    if (!all) return null;
    const needle = q.trim().toLowerCase();
    const rows = all.filter((b) => {
      const f = flagsOf(b);
      if (needle && ![b.name, b.owner?.name, b.owner?.phone].some((v) => String(v || '').toLowerCase().includes(needle))) return false;
      if (status === 'active' && f.paused) return false;
      if (status === 'suspended' && !f.paused) return false;
      if (write === 'disabled' && b.writeEnabled !== false) return false;
      if (write === 'enabled' && b.writeEnabled === false) return false;
      if (type && b.type !== type) return false;
      if (view === 'attention' && !needsAttention(f)) return false;
      if (view === 'paused' && !f.paused) return false;
      if (view === 'viewonly' && !f.viewOnly) return false;
      if (view === 'quiet' && !(f.quiet || f.noPayEver)) return false;
      return true;
    });
    return sort === 'newest' ? rows : [...rows].sort(sorters[sort]);
  }, [all, q, status, write, type, view, sort]);

  const filtered = q || status || write || type || view !== 'all';
  const clear = () => { setQ(''); setStatus(''); setWrite(''); setType(''); setView('all'); };
  const tiles = [
    ['all', 'All businesses', counts.all, ''],
    ['attention', 'Need attention', counts.attention, 'amber'],
    ['paused', 'Paused', counts.paused, 'red'],
    ['viewonly', 'View-only', counts.viewonly, 'amber'],
    ['quiet', `No payment in ${QUIET_DAYS}d`, counts.quiet, 'gray'],
  ];

  return (
    <div className="admin-biz-page">
      <div className="admin-tiles" role="group" aria-label="Quick filters">
        {tiles.map(([k, label, n, tone]) => (
          <button key={k} type="button" className={`admin-tile ${tone} ${view === k ? 'active' : ''}`} aria-pressed={view === k}
            onClick={() => setView(view === k && k !== 'all' ? 'all' : k)} disabled={!all}>
            <b>{all ? n : '–'}</b>
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="analytics-card admin-list-card">
        <div className="admin-filters">
          <div className="search-input-wrap">
            <SearchIcon size={14} className="search-icon" />
            <input type="search" placeholder="Business, owner or phone" aria-label="Search businesses" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option><option value="active">Running</option><option value="suspended">Paused</option>
          </select>
          <select value={write} onChange={(e) => setWrite(e.target.value)} aria-label="Write access">
            <option value="">All access</option><option value="enabled">Write allowed</option><option value="disabled">View-only</option>
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
            <option value="">All types</option>
            {Object.entries(BIZ_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>

        <div className="admin-list-bar">
          <span className="muted small" aria-live="polite">
            {isLoading ? 'Loading businesses…' : list ? (filtered ? `Showing ${list.length} of ${all.length}` : `${list.length} business${list.length === 1 ? '' : 'es'}`) : ''}
            {isFetching && !isLoading ? ' · updating…' : ''}
          </span>
          {filtered && <button type="button" className="btn-link small" onClick={clear}>Clear filters</button>}
          <label className="admin-sort">
            <span className="muted small">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort businesses">
              {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        </div>

        {isLoading && (
          <div className="admin-skeletons" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="card skeleton" />)}
          </div>
        )}

        {error && (
          <div className="admin-empty">
            <AlertCircleIcon size={26} />
            <b>Couldn't load businesses</b>
            <span className="muted small">{error.message}</span>
            <button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>
          </div>
        )}

        {list && !list.length && (
          all.length ? (
            <div className="admin-empty">
              <SearchIcon size={26} />
              <b>{q ? `No business matches “${q}”` : 'No businesses match these filters'}</b>
              <span className="muted small">Search looks at the business name, owner's name and phone.</span>
              <button type="button" className="btn-secondary" onClick={clear}>Clear search and filters</button>
            </div>
          ) : (
            <div className="admin-empty">
              <BuildingIcon size={26} />
              <b>No businesses yet</b>
              <span className="muted small">Create an owner's account from the Owners tab; their first business shows up here.</span>
            </div>
          )
        )}

        {list?.length > 0 && <BizTable list={list} onOpen={onOpen} />}
      </div>
    </div>
  );
}

// Full-page editor for one business (/admin/businesses/:id): basics, owner contact, add-ons and
// the private note are saved together; access and pause stay in the danger zone and apply at once.
const formOf = (b) => ({
  name: b.name || '',
  type: b.type || '',
  ownerName: b.owner?.name || '',
  ownerPhone: b.owner?.phone || '',
  addons: Object.fromEntries(ADDONS.map(([k]) => [k, !!b.addons?.[k]])),
  shopKind: b.shopKind || 'general',
  note: b.adminNote || '',
});
const sameForm = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function validate(f, b) {
  const e = {};
  if (!f.name.trim()) e.name = 'Enter the business name.';
  else if (f.name.trim().length > 80) e.name = 'Keep it under 80 characters.';
  if (!BIZ_TYPES[f.type]) e.type = 'Pick a business type.';
  if (b.owner) {
    if (!f.ownerName.trim()) e.ownerName = "Enter the owner's name.";
    else if (f.ownerName.trim().length > 60) e.ownerName = 'Keep it under 60 characters.';
    if (f.ownerPhone.replace(/\D/g, '').length !== 10) e.ownerPhone = 'Enter a 10-digit mobile number.';
  }
  if (f.note.length > 1000) e.note = 'Keep the note under 1,000 characters.';
  return e;
}

function EditBusiness({ id, onBack, notify }) {
  const qc = useQueryClient();
  const { data: b, error: loadError, isLoading } = useQuery({ queryKey: ['admin', 'business', id], queryFn: () => api(`/admin/businesses/${id}`) });
  const [form, setForm] = useState(null);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [storeDlg, setStoreDlg] = useState(null); // 'enable' | 'manage'
  const base = useMemo(() => (b ? formOf(b) : null), [b]);
  // start from the server copy; after a save the refreshed copy becomes the new baseline
  useEffect(() => { if (base && (!form || !touched)) setForm(base); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!(form && base && !sameForm(form, base));
  const errors = form && b ? validate(form, b) : {};
  const invalid = Object.keys(errors).length > 0;

  // closing or reloading the tab with unsaved edits asks first
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: async () => {
      const basics = {};
      if (form.name.trim() !== base.name) basics.name = form.name.trim();
      if (form.type !== base.type) basics.type = form.type;
      if (form.shopKind !== base.shopKind) basics.shopKind = form.shopKind;
      if (b.owner && form.ownerName.trim() !== base.ownerName) basics.ownerName = form.ownerName.trim();
      if (b.owner && form.ownerPhone.replace(/\D/g, '') !== base.ownerPhone) basics.ownerPhone = form.ownerPhone.replace(/\D/g, '');
      if (Object.keys(basics).length) await api(`/admin/businesses/${id}`, { method: 'PATCH', body: basics });
      const addons = Object.fromEntries(Object.entries(form.addons).filter(([k, v]) => v !== base.addons[k]));
      if (Object.keys(addons).length) await api(`/admin/businesses/${id}/addons`, { method: 'POST', body: addons });
      if (form.note !== base.note) await api(`/admin/businesses/${id}/note`, { method: 'PUT', body: { note: form.note } });
    },
    onSuccess: async () => {
      setTouched(false);
      await qc.invalidateQueries({ queryKey: ['admin'] });
      notify('Changes saved');
    },
    // part of a save may have gone through: reload so the page shows what is stored now
    onError: () => qc.invalidateQueries({ queryKey: ['admin', 'business', id] }),
  });

  const set = (k) => (e) => { setTouched(true); setForm({ ...form, [k]: e.target.value }); };
  const leave = () => (dirty ? setLeaving(true) : onBack());
  const submit = (e) => { e.preventDefault(); setTouched(true); if (!invalid && dirty) save.mutate(); };
  const showErr = (k) => (touched || save.isError) && errors[k];

  if (isLoading || (b && !form)) return <div className="admin-edit"><div className="card skeleton" style={{ minHeight: 320 }} aria-hidden="true" /></div>;
  if (loadError) {
    return (
      <div className="admin-edit">
        <div className="analytics-card admin-empty">
          <AlertCircleIcon size={26} />
          <b>Couldn't open this business</b>
          <span className="muted small">{loadError.message}</span>
          <button type="button" className="btn-secondary" onClick={onBack}>Back to businesses</button>
        </div>
      </div>
    );
  }

  const ownerChanged = b.owner && (form.ownerName.trim() !== base.ownerName || form.ownerPhone.replace(/\D/g, '') !== base.ownerPhone);
  const f = flagsOf(b);

  return (
    <div className="admin-edit">
      <button type="button" className="btn-link admin-back" onClick={leave}><ChevronIcon size={14} className="flip" /> Businesses</button>
      <div className="admin-edit-head">
        <Avatar name={b.name} />
        <div className="grow">
          <h2>Edit {b.name}</h2>
          <span className="muted small">{typeLabel(b.type)} · on the platform since {fmt(b.createdAt)}</span>
        </div>
        {(f.paused || f.viewOnly) && <StateBadges f={f} />}
      </div>

      <form className="admin-edit-form" onSubmit={submit} noValidate>
        <section className="analytics-card admin-edit-card">
          <h3>Business</h3>
          <div className="admin-edit-grid">
            <label className="field">
              <span className="input-label">Business name</span>
              <input value={form.name} onChange={set('name')} maxLength={80} aria-invalid={!!showErr('name')} />
              {showErr('name') && <span className="field-error">{errors.name}</span>}
            </label>
            <label className="field">
              <span className="input-label">Business type</span>
              <select value={form.type} onChange={set('type')} aria-invalid={!!showErr('type')}>
                {Object.entries(BIZ_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              {showErr('type')
                ? <span className="field-error">{errors.type}</span>
                : form.type !== base.type && <span className="field-hint amber-text">Changes the screens and wording the owner sees. All of an owner's businesses must share one type.</span>}
            </label>
          </div>
        </section>

        <section className="analytics-card admin-edit-card">
          <h3>Owner account</h3>
          {!b.owner ? <p className="muted small">This business has no owner account.</p> : (
            <>
              <div className="admin-edit-grid">
                <label className="field">
                  <span className="input-label">Owner's name</span>
                  <input value={form.ownerName} onChange={set('ownerName')} maxLength={60} aria-invalid={!!showErr('ownerName')} />
                  {showErr('ownerName') && <span className="field-error">{errors.ownerName}</span>}
                </label>
                <label className="field">
                  <span className="input-label">Mobile number (login)</span>
                  <input value={form.ownerPhone} onChange={set('ownerPhone')} inputMode="numeric" maxLength={14} aria-invalid={!!showErr('ownerPhone')} />
                  {showErr('ownerPhone') && <span className="field-error">{errors.ownerPhone}</span>}
                </label>
              </div>
              <p className={`small ${ownerChanged ? 'amber-text' : 'muted'}`} style={{ margin: '8px 0 0' }}>
                {ownerChanged && form.ownerPhone.replace(/\D/g, '') !== base.ownerPhone
                  ? 'The owner will log in with the new number. Tell them before saving.'
                  : 'This is the owner’s login. A change here shows on every business they own.'}
              </p>
            </>
          )}
        </section>

        <section className="analytics-card admin-edit-card">
          <h3>Add-ons <span className="muted small">Paid extras</span></h3>
          {ADDONS.map(([key, label, hint]) => (
            <div key={key} className="admin-addon-row">
              <div className="grow" title={hint}>
                <b>{label}</b>
                <span>{ADDON_HINT[key] || hint}</span>
              </div>
              {key === 'storeQr' && base.addons.storeQr && (
                <button type="button" className="btn-secondary admin-addon-link" onClick={() => setStoreDlg('manage')}>QR &amp; links</button>
              )}
              <span className={`admin-addon-state ${form.addons[key] ? 'on' : ''}`}>{form.addons[key] ? 'On' : 'Off'}</span>
              <button type="button" role="switch" aria-checked={form.addons[key]} aria-label={label}
                className={`admin-switch ${form.addons[key] ? 'on' : 'off'}`}
                onClick={() => {
                  // switching the Store QR page on asks for the links and saves at once
                  if (key === 'storeQr' && !form.addons.storeQr && !base.addons.storeQr) { setStoreDlg('enable'); return; }
                  setTouched(true); setForm({ ...form, addons: { ...form.addons, [key]: !form.addons[key] } });
                }}>
                <span className="admin-switch-thumb" />
              </button>
            </div>
          ))}
          {form.addons.shopInventory && (
            <ShopKindField value={form.shopKind} onChange={(v) => { setTouched(true); setForm({ ...form, shopKind: v }); }} />
          )}
        </section>

        <section className="analytics-card admin-edit-card">
          <h3>Private note <span className="muted small">Only admins see this</span></h3>
          <textarea rows={3} value={form.note} onChange={set('note')} maxLength={1000} placeholder="e.g. Pays yearly by bank transfer" aria-label="Private note" />
          {showErr('note') && <span className="field-error">{errors.note}</span>}
        </section>

        <div className={`admin-savebar ${dirty ? 'dirty' : ''}`} role="region" aria-label="Save changes">
          <span className="small">
            {save.isError ? <span className="red-text">{save.error.message}</span>
              : dirty ? (invalid ? <span className="red-text">Fix the highlighted fields to save.</span> : 'You have unsaved changes.')
                : <span className="muted">All changes saved.</span>}
          </span>
          <button type="button" className="btn-secondary" onClick={() => (dirty ? (setTouched(false), setForm(base)) : onBack())} disabled={save.isPending}>
            {dirty ? 'Discard' : 'Back'}
          </button>
          <button type="submit" className="btn" disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>

      <DangerZone b={b} onDone={notify} />

      {createPortal(
        <AnimatePresence>
          {storeDlg && (
            <StoreQrDialog biz={b} enabling={storeDlg === 'enable'} onClose={() => setStoreDlg(null)}
              onDone={(msg) => { notify(msg); setForm((f0) => ({ ...f0, addons: { ...f0.addons, storeQr: true } })); setStoreDlg('manage'); }} />
          )}
          {leaving && (
            <ReasonDialog title="Leave without saving?" reasons={null} confirmText="Leave and discard" busyText="" danger
              note="Your changes to this business haven't been saved."
              onClose={() => setLeaving(false)} onConfirm={() => { setLeaving(false); onBack(); }} />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

// Store QR page add-on: the admin fills the shop's links (the same Business.storePage the owner
// edits in Settings), and gets the QR to send to the owner. Main fields first, the rest folded.
const STORE_MAIN = [
  ['googleReviewUrl', 'Google review link', 'g.page/r/…', 'url'],
  ['instagram', 'Instagram', '@yourshop or link', 'social'],
  ['facebook', 'Facebook', 'Page name or link', 'social'],
  ['whatsapp', 'WhatsApp number', '10-digit number', 'phone'],
  ['email', 'Email', 'shop@example.com', 'email'],
  ['mapsUrl', 'Google Maps link', 'maps.app.goo.gl/…', 'url'],
];
const STORE_MORE = [
  ['tagline', 'Tagline', 'e.g. Handloom sarees since 1998', 'text'],
  ['address', 'Address', 'Shop address', 'text'],
  ['phone', 'Call number', '10-digit number', 'phone'],
  ['website', 'Website', 'yourshop.com', 'url'],
  ['youtube', 'YouTube', 'Channel link', 'url'],
];
const storeFields = [...STORE_MAIN, ...STORE_MORE];

// Light checks so mistakes show at the field; the server cleans and checks again.
function storeFieldError(kind, raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (kind === 'phone') { const d = v.replace(/\D/g, ''); return d.length < 10 || d.length > 13 ? 'Enter a 10-digit number.' : ''; }
  if (kind === 'social') {
    if (/^https?:\/\//i.test(v) || v.includes('.')) return /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(v) ? '' : "Doesn't look like a link.";
    return /^@?[A-Za-z0-9._-]{1,50}$/.test(v) ? '' : 'Enter a link or a username like @yourshop.';
  }
  if (kind === 'email') return v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : "Doesn't look like an email address.";
  if (kind === 'url') return /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(v) ? '' : "Doesn't look like a link.";
  return '';
}

function StoreQrDialog({ biz, enabling, onClose, onDone }) {
  const qc = useQueryClient();
  const key = ['admin', 'store', biz._id];
  const { data, error: loadError } = useQuery({ queryKey: key, queryFn: () => api(`/admin/businesses/${biz._id}/store`) });
  const [form, setForm] = useState(null); // null = showing the QR
  const [more, setMore] = useState(false);
  const [svg, setSvg] = useState('');
  const [copied, setCopied] = useState(false);
  const url = data?.publicUrl || '';
  const filled = data ? storeFields.filter(([f]) => data.storePage[f]).length : 0;

  // turning the add-on on, or no links yet: start on the form
  useEffect(() => {
    if (data && form === null && (enabling || !filled)) {
      setForm({ ...data.storePage });
      setMore(STORE_MORE.some(([f]) => data.storePage[f]));
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!url) { setSvg(''); return; }
    QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg).catch(() => setSvg(''));
  }, [url]);

  const errors = form ? Object.fromEntries(storeFields.map(([f, , , kind]) => [f, storeFieldError(kind, form[f])]).filter(([, e]) => e)) : {};
  const save = useMutation({
    mutationFn: () => api(`/admin/businesses/${biz._id}/store`, { method: 'PUT', body: { ...form, ...(enabling ? { enable: true } : {}) } }),
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      qc.invalidateQueries({ queryKey: ['admin'] });
      setForm(null);
      onDone?.(enabling && !data?.enabled ? 'Store QR page switched on' : 'Store links saved', next);
    },
  });

  const fileName = `${biz.name}-store-qr`.replace(/[^\w-]+/g, '-');
  const downloadPng = async () => {
    const png = await QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: 'M' });
    const a = document.createElement('a');
    a.href = png;
    a.download = `${fileName}.png`;
    a.click();
  };
  // A one-page poster in its own window: Print, or "Save as PDF" in the print dialog
  const printPoster = () => {
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) return;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    w.document.write(`<!doctype html><html><head><title>${esc(fileName)}</title><style>
      @page { size: A5; margin: 14mm; } body { font-family: system-ui, sans-serif; text-align: center; color: #1c1917; margin: 0; padding: 24px; }
      h1 { font-size: 30px; margin: 0 0 6px; } .sub { font-size: 18px; color: #57534e; margin: 0 0 22px; }
      .qr { width: 300px; height: 300px; margin: 0 auto 22px; } .qr svg { width: 100%; height: 100%; }
      .foot { font-size: 14px; color: #57534e; } .url { font-size: 11px; color: #a8a29e; margin-top: 14px; word-break: break-all; }
    </style></head><body><h1>${esc(biz.name)}</h1><p class="sub">Scan to review us &amp; follow us</p><div class="qr">${svg}</div>
    <p class="foot">Google review · Instagram · Facebook · WhatsApp — all in one place.</p><p class="url">${esc(url)}</p>
    <script>window.onload = () => { window.focus(); window.print(); };<\/script></body></html>`);
    w.document.close();
  };
  const ownerMsg = biz.owner
    ? `Hi ${biz.owner.name || ''}, your Store QR page for ${biz.name} is ready: ${url}\nPrint the QR and keep it at your counter. Customers scan it to leave a Google review, follow you on Instagram and Facebook, and message you on WhatsApp. You can change the links any time in Settings → Store QR.`
    : '';

  return (
    <div className="modal-overlay" style={{ zIndex: 130 }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
        className="modal-content admin-store" onClick={(e) => e.stopPropagation()}>
        <div className="form-header" style={{ marginBottom: 6 }}>
          <div style={{ minWidth: 0 }}>
            <h3 className="form-title" style={{ margin: 0 }}>{form ? (enabling ? 'Switch on Store QR page' : 'Store links') : 'Store QR'}</h3>
            <span className="muted small">{biz.name}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><XIcon size={14} /></button>
        </div>

        {loadError && <p className="error" role="alert">{loadError.message}</p>}
        {!data && !loadError && <Loader />}

        {data && form && (
          <form onSubmit={(e) => { e.preventDefault(); if (!Object.keys(errors).length) save.mutate(); }} noValidate>
            <p className="small muted" style={{ marginTop: 0 }}>
              {enabling ? 'Add the shop’s links. Saving switches the add-on on and gives you the QR to send the owner. ' : ''}
              All fields are optional; the page shows a button for each one filled. The owner sees and can change these in Settings.
            </p>
            <div className="admin-store-grid">
              {(more ? storeFields : STORE_MAIN).map(([f, label, placeholder]) => (
                <label key={f} className="field">
                  <span className="input-label">{label}</span>
                  <input value={form[f] || ''} placeholder={placeholder} aria-invalid={!!errors[f]}
                    inputMode={f === 'whatsapp' || f === 'phone' ? 'tel' : f === 'email' ? 'email' : undefined}
                    type={f === 'email' ? 'email' : 'text'} autoComplete="off"
                    onChange={(e) => { setForm({ ...form, [f]: e.target.value }); save.reset(); }} />
                  {errors[f] && <span className="field-error">{errors[f]}</span>}
                </label>
              ))}
            </div>
            {!more && <button type="button" className="btn-link small admin-store-more" onClick={() => setMore(true)}><PlusIcon size={12} /> Tagline, address, call number, website, YouTube</button>}
            {save.error && <p className="error small" role="alert">{save.error.message}</p>}
            <div className="expense-form-actions">
              <button type="button" className="btn-secondary" onClick={() => (filled && !enabling ? setForm(null) : onClose())}>Cancel</button>
              <button type="submit" className="btn" disabled={save.isPending || Object.keys(errors).length > 0}>
                {save.isPending ? 'Saving…' : enabling ? 'Save & switch on' : 'Save links'}
              </button>
            </div>
          </form>
        )}

        {data && !form && (
          <>
            <div className="admin-store-qr">
              {svg ? <span className="admin-store-code" aria-label="QR code for the store page" dangerouslySetInnerHTML={{ __html: svg }} /> : <span className="admin-store-code" />}
              <div className="admin-store-side">
                <b>{filled ? `${filled} of ${storeFields.length} links added` : 'No links yet'}</b>
                <a href={url} target="_blank" rel="noreferrer" className="admin-store-url">{url.replace(/^https?:\/\//, '')}</a>
                <span className="small muted">Customers who scan it see the shop’s review, social and WhatsApp buttons.</span>
                {!data.enabled && <span className="small amber-text">The add-on is off, so this page shows “not found” until it is switched on.</span>}
              </div>
            </div>
            {data.publicIsLocal && (
              <div className="admin-banner amber" role="note">
                <AlertCircleIcon size={16} />
                <span>This link points to this computer, so phones elsewhere can’t open it. Set <code>PUBLIC_PAGES_URL</code> on the server to its public address before sending the QR.</span>
              </div>
            )}
            <div className="admin-store-actions">
              <button type="button" className="btn" disabled={!svg} onClick={downloadPng}><DownloadIcon size={14} /> PNG</button>
              <button type="button" className="btn-secondary" disabled={!svg} onClick={printPoster}><PrinterIcon size={14} /> Print / PDF</button>
              <button type="button" className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><CopyIcon size={14} /> {copied ? 'Copied' : 'Copy link'}</button>
              <a className="btn btn-secondary" href={url} target="_blank" rel="noreferrer"><LinkIcon size={14} /> Open page</a>
              {biz.owner && <a className="btn btn-secondary admin-store-wa" href={waLink(biz.owner.phone, ownerMsg)} target="_blank" rel="noreferrer"><WhatsAppIcon size={15} /> Send to owner</a>}
              <button type="button" className="btn-secondary" onClick={() => { setForm({ ...data.storePage }); setMore(STORE_MORE.some(([f]) => data.storePage[f])); }}><EditIcon size={14} /> Edit links</button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}

function BusinessDetail({ id, onClose, notify }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(null);
  const [storeDlg, setStoreDlg] = useState(null); // 'enable' | 'manage'
  const [loginDlg, setLoginDlg] = useState(false);
  const { data: b } = useQuery({ queryKey: ['admin', 'business', id], queryFn: () => api(`/admin/businesses/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const saveNote = useMutation({ mutationFn: () => api(`/admin/businesses/${id}/note`, { method: 'PUT', body: { note } }), onSuccess: () => { setNote(null); refresh(); } });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
        className="modal-content admin-detail" onClick={(e) => e.stopPropagation()}>
        {!b ? <Loader /> : (
          <>
            <div className="form-header" style={{ marginBottom: 12 }}>
              <div style={{ minWidth: 0 }}>
                <h3 className="form-title" style={{ margin: 0 }}>{b.name}</h3>
                <span className="muted small">{typeLabel(b.type)}</span>
              </div>
              <span className="row" style={{ gap: 8, flex: 'none' }}>
                <Link to={`/admin/businesses/${b._id}`} className="btn btn-secondary admin-edit-btn" onClick={onClose}><EditIcon size={14} /> Edit</Link>
                <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><XIcon size={14} /></button>
              </span>
            </div>

            {(b.status === 'suspended' || b.writeEnabled === false) && (
              <div className={`admin-banner ${b.status === 'suspended' ? 'red' : 'amber'}`} role="status">
                <AlertCircleIcon size={16} />
                <span>
                  {b.status === 'suspended'
                    ? <><b>Paused</b> since {fmt(b.suspendedAt)}. Owner sees: “{b.suspendedReason}”</>
                    : <><b>View-only</b> since {fmt(b.readOnlyAt)}: {b.readOnlyReason || 'Writes disabled'}</>}
                </span>
              </div>
            )}

            <div className="admin-facts">
              <div><span>Active members</span><b>{b.activeMembers}</b><small>{b.totalMembers} in total</small></div>
              <div><span>Collected this month</span><b className={b.receivedThisMonth ? 'green-text' : ''}>{rupees(b.receivedThisMonth)}</b><small>{rupees(b.receivedAllTime)} in total</small></div>
              <div><span>Last payment</span><b>{b.lastPayment ? fmt(b.lastPayment) : 'None yet'}</b><small>{b.paymentsAllTime} payment{b.paymentsAllTime === 1 ? '' : 's'} in total</small></div>
              <div><span>Staff</span><b>{b.staffCount}</b><small>staff login{b.staffCount === 1 ? '' : 's'}</small></div>
            </div>
            <dl className="admin-meta">
              <div><dt>UPI ID</dt><dd>{b.upiId || <span className="amber-text">Not set up</span>}</dd></div>
              <div><dt>On the platform since</dt><dd>{fmt(b.createdAt)}</dd></div>
            </dl>

            {b.owner && (
              <div className="admin-person">
                <Avatar name={b.owner.name || b.owner.phone} />
                <div className="grow"><b>{b.owner.name || 'Owner'}</b><span className="muted small">Owner · {b.owner.phone}</span></div>
                {b.owner.role !== 'admin' && (
                  <button type="button" className="btn btn-secondary today-icon-btn" onClick={() => setLoginDlg(true)} aria-label="Change login number or password" title="Change login number or password"><EditIcon size={16} /></button>
                )}
                <a className="btn btn-secondary today-icon-btn att-call" href={`tel:${b.owner.phone}`} aria-label="Call owner"><PhoneIcon size={17} /></a>
                <a className="btn btn-secondary today-icon-btn" target="_blank" rel="noreferrer" href={waLink(b.owner.phone, `Hi ${b.owner.name || ''}, this is Local SaaS support about ${b.name}.`)} aria-label="WhatsApp owner"><WhatsAppIcon size={18} /></a>
              </div>
            )}
            {b.staff.map((s) => (
              <div key={s._id} className="admin-person"><Avatar name={s.name || s.phone} /><div className="grow"><b>{s.name || 'Staff'}</b><span className="muted small">Staff · {s.phone}</span></div></div>
            ))}

            <section className="admin-section" aria-label="Add-ons">
              <h4>Add-ons <span>Paid extras</span></h4>
              {ADDONS.map(([key, label, hint]) => (
                <div key={key} className="admin-addon-row">
                  <div className="grow" title={hint}>
                    <b>{label}</b>
                    <span>{ADDON_HINT[key] || hint}</span>
                  </div>
                  {key === 'storeQr' && b.addons?.storeQr && (
                    <button type="button" className="btn-secondary admin-addon-link" onClick={() => setStoreDlg('manage')}>QR &amp; links</button>
                  )}
                  <span className={`admin-addon-state ${b.addons?.[key] ? 'on' : ''}`}>{b.addons?.[key] ? 'On' : 'Off'}</span>
                  <AddonSwitch businessId={b._id} addon={key} enabled={!!b.addons?.[key]} onTurnOn={key === 'storeQr' ? () => setStoreDlg('enable') : undefined} />
                </div>
              ))}
            </section>

            <label className="admin-note">
              <span className="small muted">Private note (only admins see this)</span>
              <textarea rows={2} value={note ?? b.adminNote} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Pays yearly by bank transfer" />
            </label>
            {note !== null && note !== b.adminNote && (
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn-secondary" onClick={() => setNote(null)}>Cancel</button>
                <button type="button" className="btn" disabled={saveNote.isPending} onClick={() => saveNote.mutate()}>Save note</button>
              </div>
            )}


            <DangerZone b={b} />

            {b.log.length > 0 && (
              <div className="admin-log-mini">
                <span className="small muted">History</span>
                {b.log.map((l) => <div key={l._id} className="small"><b>{ACTIONS[l.action] || l.action}</b>{l.detail ? ` · ${l.detail}` : ''} <span className="muted">· {l.admin} · {fmtTime(l.at)}</span></div>)}
              </div>
            )}
          </>
        )}
      </motion.div>

      {createPortal(
        <AnimatePresence>
          {storeDlg && b && (
            <StoreQrDialog biz={b} enabling={storeDlg === 'enable'} onClose={() => setStoreDlg(null)}
              onDone={(msg) => { notify?.(msg); setStoreDlg('manage'); }} />
          )}
          {loginDlg && b?.owner && <OwnerLoginDialog biz={b} notify={notify} onClose={() => setLoginDlg(false)} />}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

// Owner's login, from the business window: change the mobile number they log in with, and set
// a new password (typed by the admin, or a made-up temporary one). Both are logged.
function OwnerLoginDialog({ biz, onClose, notify }) {
  const qc = useQueryClient();
  const owner = biz.owner;
  const [phone, setPhone] = useState(owner.phone);
  const [pwMode, setPwMode] = useState('type'); // 'type' | 'temp'
  const [password, setPassword] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [shown, setShown] = useState(false);
  const [result, setResult] = useState(null); // { password, mustChange, phone }
  const [copied, setCopied] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });

  const digits = phone.replace(/\D/g, '');
  const phoneChanged = digits !== owner.phone;
  const phoneError = phoneChanged && digits.length !== 10 ? 'Enter a 10-digit mobile number.' : '';
  const savePhone = useMutation({
    mutationFn: () => api(`/admin/businesses/${biz._id}`, { method: 'PATCH', body: { ownerPhone: digits } }),
    onSuccess: () => { refresh(); notify?.(`Login number changed to ${digits}`); },
  });

  const pwError = pwMode === 'type' && password && password.length < 6 ? 'At least 6 characters.' : '';
  const canSetPw = pwMode === 'temp' || (password.length >= 6 && password.length <= 100);
  const savePw = useMutation({
    mutationFn: () => api(`/admin/owners/${owner._id}/reset-password`, {
      method: 'POST',
      body: pwMode === 'type' ? { password, mustChange } : {},
    }),
    onSuccess: (d) => { setCopied(false); setResult({ password: d.tempPassword, mustChange: d.mustChangePassword, phone: owner.phone }); refresh(); },
  });

  if (result) {
    const msg = `Hi ${owner.name || ''}, your Quivom password was changed by support. Log in at ${window.location.origin}/login with ${result.phone} and this password: ${result.password}${result.mustChange ? ' — you\'ll be asked to set your own.' : ''}`;
    return (
      <div className="modal-overlay" onClick={onClose}>
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="modal-content" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
          <h3 className="form-title" style={{ marginTop: 0 }}>Password changed</h3>
          <p className="small muted">
            For {owner.name || result.phone} ({result.phone}). It's shown only now: send it to them.
            {result.mustChange ? ' They\'ll set their own password when they next log in.' : ' They can keep using it.'}
          </p>
          <div className="admin-temp"><code>{result.password}</code>
            <button type="button" className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(result.password); setCopied(true); }}><CopyIcon size={14} /> {copied ? 'Copied' : 'Copy'}</button>
          </div>
          <div className="expense-form-actions">
            <a className="btn btn-secondary" target="_blank" rel="noreferrer" href={waLink(result.phone, msg)}><WhatsAppIcon size={15} /> Send on WhatsApp</a>
            <button type="button" className="btn" onClick={onClose}>Done</button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="modal-content" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="form-header" style={{ marginBottom: 8 }}>
          <h3 className="form-title" style={{ margin: 0 }}>{owner.name || 'Owner'}'s login</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><XIcon size={14} /></button>
        </div>

        <form className="admin-login-block" onSubmit={(e) => { e.preventDefault(); if (phoneChanged && !phoneError) savePhone.mutate(); }}>
          <label className="field">
            <span className="input-label">Mobile number (login)</span>
            <input value={phone} onChange={(e) => { setPhone(e.target.value); savePhone.reset(); }} inputMode="numeric" maxLength={14} autoComplete="off" aria-invalid={!!phoneError} />
            {phoneError
              ? <span className="field-error">{phoneError}</span>
              : <span className={`field-hint ${phoneChanged ? 'amber-text' : ''}`}>{phoneChanged ? 'They will log in with the new number. Tell them first.' : 'Used on every business they own.'}</span>}
          </label>
          {savePhone.error && <p className="error" role="alert">{savePhone.error.message}</p>}
          {savePhone.isSuccess && !phoneChanged && <p className="small green-text" role="status">Number saved.</p>}
          <div className="expense-form-actions">
            <button type="submit" className="btn" disabled={!phoneChanged || !!phoneError || savePhone.isPending}>{savePhone.isPending ? 'Saving…' : 'Save number'}</button>
          </div>
        </form>

        <form className="admin-login-block" onSubmit={(e) => { e.preventDefault(); if (canSetPw) savePw.mutate(); }}>
          <span className="input-label">Password</span>
          <div className="admin-pw-modes" role="radiogroup" aria-label="New password">
            <label><input type="radio" name="pwmode" checked={pwMode === 'type'} onChange={() => setPwMode('type')} /> Type a new one</label>
            <label><input type="radio" name="pwmode" checked={pwMode === 'temp'} onChange={() => setPwMode('temp')} /> Make a temporary one</label>
          </div>
          {pwMode === 'type' ? (
            <>
              <div className="field">
                <span className="admin-pw-input">
                  <input type={shown ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={100} autoComplete="new-password" placeholder="At least 6 characters" aria-label="New password" aria-invalid={!!pwError} />
                  <button type="button" className="btn-secondary" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'}><EyeIcon size={15} /></button>
                </span>
                {pwError && <span className="field-error">{pwError}</span>}
              </div>
              <label className="admin-new-addon">
                <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask them to set their own at next login
              </label>
            </>
          ) : (
            <p className="small muted" style={{ margin: '6px 0 0' }}>An 8-character password is made up and shown once. They set their own at next login.</p>
          )}
          <p className="small muted" style={{ margin: '6px 0 0' }}>Their current password stops working straight away.</p>
          {savePw.error && <p className="error" role="alert">{savePw.error.message}</p>}
          <div className="expense-form-actions">
            <button type="submit" className="btn" disabled={!canSetPw || savePw.isPending}>{savePw.isPending ? 'Saving…' : 'Set password'}</button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// Access and pause controls: each asks first, and each is logged. Dialogs go to <body> so a
// transformed parent (the detail window's animation) can't trap them.
function DangerZone({ b, onDone }) {
  const qc = useQueryClient();
  const id = b._id;
  const [pausing, setPausing] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [writing, setWriting] = useState(null); // 'off' | 'on' while asking
  const refresh = (msg) => { qc.invalidateQueries({ queryKey: ['admin'] }); onDone?.(msg); };
  const resume = useMutation({ mutationFn: () => api(`/admin/businesses/${id}/resume`, { method: 'POST' }), onSuccess: () => { setResuming(false); refresh('Service resumed'); } });
  const setWrite = useMutation({
    mutationFn: ({ enabled, reason }) => api(`/admin/businesses/${id}/write`, { method: 'POST', body: { enabled, reason } }),
    onSuccess: (_, v) => { setWriting(null); refresh(v.enabled ? 'Writes allowed' : 'Business is now view-only'); },
  });
  const pause = useMutation({ mutationFn: (reason) => api(`/admin/businesses/${id}/suspend`, { method: 'POST', body: { reason } }), onSuccess: () => { setPausing(false); refresh('Service paused'); } });
  return (
    <>
      <section className="admin-controls" aria-label="Danger zone">
        <h4><AlertCircleIcon size={15} /> Danger zone</h4>
        <p>Changes what the owner, staff and members can do. Each asks first and is logged in the history.</p>
        <div className="admin-control">
          <div>
            <b>{b.writeEnabled === false ? 'View-only (writes blocked)' : 'Write access allowed'}</b>
            <div className="small muted">
              {b.writeEnabled === false
                ? `Since ${fmt(b.readOnlyAt)} the owner and staff can only view data.`
                : 'View-only blocks new members, products, payments and notifications. Data stays visible.'}
            </div>
          </div>
          {b.writeEnabled === false
            ? <button type="button" className="btn" onClick={() => setWriting('on')}><EditIcon size={14} /> Allow writes</button>
            : <button type="button" className="btn-secondary amber-text" onClick={() => setWriting('off')}><EyeIcon size={14} /> Make view-only</button>}
        </div>
        <div className={`admin-control ${b.status === 'suspended' ? 'danger-on' : ''}`}>
          <div>
            <b>{b.status === 'suspended' ? `Paused since ${fmt(b.suspendedAt)}` : 'Service running'}</b>
            <div className="small muted">Pausing locks out the owner and staff, member statement links, the QR and reminders. Data is kept.</div>
          </div>
          {b.status === 'suspended'
            ? <button type="button" className="btn" onClick={() => setResuming(true)}><PlayIcon size={14} /> Resume service</button>
            : <button type="button" className="btn-secondary red-text" onClick={() => setPausing(true)}><PauseIcon size={14} /> Pause service</button>}
        </div>
      </section>
      {createPortal(
        <AnimatePresence>
          {pausing && <ReasonDialog title={`Pause ${b.name}?`} onClose={() => setPausing(false)} onConfirm={(r) => pause.mutate(r)} busy={pause.isPending} error={pause.error?.message} />}
          {resuming && (
            <ReasonDialog title={`Resume ${b.name}?`} reasons={null} danger={false} confirmText="Resume service" busyText="Resuming…"
              note="The owner, staff and members get access again straight away, and automatic reminders restart."
              onClose={() => setResuming(false)} onConfirm={() => resume.mutate()} busy={resume.isPending} error={resume.error?.message} />
          )}
          {writing === 'off' && (
            <ReasonDialog title={`Make ${b.name} view-only?`} reasons={WRITE_REASONS} initial="Platform fee pending" confirmText="Make view-only" busyText="Saving…"
              note="The owner and staff can still see everything but can't add members, products or payments, or send notifications. They see this reason."
              onClose={() => setWriting(null)} onConfirm={(reason) => setWrite.mutate({ enabled: false, reason })} busy={setWrite.isPending} error={setWrite.error?.message} />
          )}
          {writing === 'on' && (
            <ReasonDialog title={`Allow writes for ${b.name}?`} reasons={null} danger={false} confirmText="Allow writes" busyText="Saving…"
              note="The owner and staff can add and change data again."
              onClose={() => setWriting(null)} onConfirm={() => setWrite.mutate({ enabled: true, reason: '' })} busy={setWrite.isPending} error={setWrite.error?.message} />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

// Confirmation for risky admin actions. With reasons (default) it asks for a reason the owner will see.
function ReasonDialog({ title, note, onClose, onConfirm, busy, error, reasons = REASONS, initial = '', confirmText = 'Pause service', busyText = 'Pausing…', danger = true }) {
  const [reason, setReason] = useState(initial);
  const asks = !!reasons;
  return (
    <div className="modal-overlay" style={{ zIndex: 130 }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <motion.form initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
        className="modal-content" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); onConfirm(reason.trim()); }}>
        <h3 className="form-title" style={{ marginTop: 0 }}>{title}</h3>
        <p className="small muted">{note || 'The owner and staff will see this reason. Members can no longer open their statement links. Nothing is deleted.'}</p>
        {asks && (
          <>
            <div className="chips-row" style={{ margin: '8px 0' }}>
              {reasons.map((r) => <button key={r} type="button" className={`chip ${reason === r ? 'active' : ''}`} onClick={() => setReason(r)}>{r}</button>)}
            </div>
            <textarea rows={3} required minLength={3} maxLength={200} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason shown to the owner" aria-label="Reason" />
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="expense-form-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className={danger ? 'btn-danger' : 'btn'} autoFocus={!asks} disabled={busy || (asks && reason.trim().length < 3)}>{busy ? busyText : confirmText}</button>
        </div>
      </motion.form>
    </div>
  );
}

function Owners() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [pausing, setPausing] = useState(null);
  const [viewOnlyFor, setViewOnlyFor] = useState(null);
  const [resetFor, setResetFor] = useState(null);
  const [temp, setTemp] = useState(null); // { owner, password, isNew }
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);
  const { data: list } = useQuery({ queryKey: ['admin', 'owners', q], queryFn: () => api(`/admin/owners?q=${encodeURIComponent(q)}`), placeholderData: (p) => p });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const pause = useMutation({ mutationFn: ({ id, reason }) => api(`/admin/owners/${id}/suspend`, { method: 'POST', body: { reason } }), onSuccess: () => { setPausing(null); refresh(); } });
  const resume = useMutation({ mutationFn: (id) => api(`/admin/owners/${id}/resume`, { method: 'POST' }), onSuccess: refresh });
  const toggleWrite = useMutation({ mutationFn: ({ id, enabled, reason }) => api(`/admin/owners/${id}/write`, { method: 'POST', body: { enabled, reason: reason || 'Platform fee pending' } }), onSuccess: () => { setViewOnlyFor(null); refresh(); } });
  const reset = useMutation({
    mutationFn: (o) => api(`/admin/owners/${o._id}/reset-password`, { method: 'POST' }),
    onSuccess: (d, o) => { setResetFor(null); setCopied(false); setTemp({ owner: o, password: d.tempPassword }); refresh(); },
  });

  return (
    <div className="analytics-card">
      <div className="admin-filters">
        <div className="search-input-wrap">
          <SearchIcon size={14} className="search-icon" />
          <input type="search" placeholder="Name, phone or business" aria-label="Search owners" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button type="button" className="btn" onClick={() => setCreating(true)}><PlusIcon size={14} /> New account</button>
      </div>
      <p className="muted small" style={{ margin: '10px 0 2px' }}>{list ? `${list.length} account${list.length === 1 ? '' : 's'}` : 'Loading…'}</p>
      {list?.map((o) => (
        <div key={o._id} className="admin-row static">
          <Avatar name={o.name || o.phone} />
          <span className="admin-row-main">
            <b>{o.name || 'No name'} {o.role === 'admin' && <span className="badge blue">Admin</span>}</b>
            <span className="muted small">{o.phone} · joined {fmt(o.joinedAt)}</span>
            <span className="small">{o.businesses ? `${o.businesses} business${o.businesses === 1 ? '' : 'es'}: ${o.businessNames.join(', ')}` : <span className="muted">No business of their own (staff or not set up)</span>}</span>
            {o.suspended > 0 && <span className="red-text small">{o.suspended} paused</span>}
            {o.readOnly > 0 && <span className="amber-text small">{o.readOnly} view-only</span>}
          </span>
          {o.role !== 'admin' && (
            <span className="admin-row-actions">
              {o.businesses > 0 && (
                o.readOnly > 0
                  ? <button type="button" className="btn-secondary" disabled={toggleWrite.isPending} onClick={() => toggleWrite.mutate({ id: o._id, enabled: true })}>Allow writes</button>
                  : <button type="button" className="btn-secondary amber-text" disabled={toggleWrite.isPending} onClick={() => setViewOnlyFor(o)}>View-only</button>
              )}
              {o.suspended > 0
                ? <button type="button" className="btn-secondary" disabled={resume.isPending} onClick={() => resume.mutate(o._id)}><PlayIcon size={14} /> Resume all</button>
                : o.businesses > 0 && <button type="button" className="btn-secondary red-text" onClick={() => setPausing(o)}><PauseIcon size={14} /> Pause all</button>}
              <button type="button" className="btn-secondary" onClick={() => setResetFor(o)}>Reset password</button>
            </span>
          )}
        </div>
      ))}

      <AnimatePresence>
        {pausing && (
          <ReasonDialog title={`Pause all of ${pausing.name || pausing.phone}'s businesses?`}
            note={`${pausing.businessNames.join(', ')} will be paused. The owner and staff will see this reason; nothing is deleted.`}
            onClose={() => setPausing(null)} onConfirm={(reason) => pause.mutate({ id: pausing._id, reason })} busy={pause.isPending} error={pause.error?.message} />
        )}
        {viewOnlyFor && (
          <ReasonDialog title={`Make all of ${viewOnlyFor.name || viewOnlyFor.phone}'s businesses view-only?`} reasons={WRITE_REASONS} initial="Platform fee pending"
            confirmText="Make view-only" busyText="Saving…"
            note={`${viewOnlyFor.businessNames.join(', ')} will stop accepting new members, products, payments and notifications. Data stays visible; the owner sees this reason.`}
            onClose={() => setViewOnlyFor(null)} onConfirm={(reason) => toggleWrite.mutate({ id: viewOnlyFor._id, enabled: false, reason })}
            busy={toggleWrite.isPending} error={toggleWrite.error?.message} />
        )}
        {resetFor && (
          <div className="modal-overlay" onClick={() => setResetFor(null)}>
            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="modal-content" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
              <h3 className="form-title" style={{ marginTop: 0 }}>Reset {resetFor.name || resetFor.phone}'s password?</h3>
              <p className="small muted">Their current password stops working. You'll see a temporary password once, to send them.</p>
              {reset.error && <p className="error" role="alert">{reset.error.message}</p>}
              <div className="expense-form-actions">
                <button type="button" className="btn-secondary" onClick={() => setResetFor(null)}>Cancel</button>
                <button type="button" className="btn" disabled={reset.isPending} onClick={() => reset.mutate(resetFor)}>Reset password</button>
              </div>
            </motion.div>
          </div>
        )}
        {creating && (
          <NewAccountDialog onClose={() => setCreating(false)}
            onCreated={(d) => { setCreating(false); setCopied(false); setTemp({ owner: d.owner, password: d.tempPassword, isNew: true, business: d.business }); refresh(); }} />
        )}
        {temp && (
          <div className="modal-overlay" onClick={() => setTemp(null)}>
            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="modal-content" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
              <h3 className="form-title" style={{ marginTop: 0 }}>{temp.isNew ? 'Account created' : 'Temporary password'}</h3>
              <p className="small muted">For {temp.owner.name || temp.owner.phone} ({temp.owner.phone}){temp.business ? `, ${temp.business.name}` : ''}. It's shown only now: send it to them. They'll set their own password when they first log in.</p>
              <div className="admin-temp"><code>{temp.password}</code>
                <button type="button" className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(temp.password); setCopied(true); }}><CopyIcon size={14} /> {copied ? 'Copied' : 'Copy'}</button>
              </div>
              <div className="expense-form-actions">
                <a className="btn btn-secondary" target="_blank" rel="noreferrer"
                  href={waLink(temp.owner.phone, temp.isNew
                    ? `Hi ${temp.owner.name || ''}, your Quivom account for ${temp.business?.name || 'your business'} is ready. Log in at ${window.location.origin}/login with your number ${temp.owner.phone} and this temporary password: ${temp.password} — you'll be asked to set your own password.`
                    : `Hi ${temp.owner.name || ''}, your Quivom password was reset. Log in at ${window.location.origin}/login with ${temp.owner.phone} and this temporary password: ${temp.password} — you'll be asked to set a new one.`)}>
                  <WhatsAppIcon size={15} /> Send on WhatsApp
                </a>
                <button type="button" className="btn" onClick={() => setTemp(null)}>Done</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

// The only way an owner gets an account: made here with their first business, then the
// phone + temporary password are sent to them (they must change it at first login).
function NewAccountDialog({ onClose, onCreated }) {
  const [f, setF] = useState({ name: '', phone: '', businessName: '', type: 'shop', addons: {}, shopKind: 'general' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const create = useMutation({ mutationFn: () => api('/admin/owners', { method: 'POST', body: f }), onSuccess: onCreated });
  return (
    <div className="modal-overlay" onClick={onClose}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="modal-content" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <div className="form-header" style={{ marginBottom: 8 }}>
            <h3 className="form-title" style={{ margin: 0 }}>New account</h3>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><XIcon size={14} /></button>
          </div>
          <p className="small muted" style={{ marginTop: 0 }}>Creates the owner's login and their first business. You'll get a temporary password to send them.</p>
          <div className="admin-new-grid">
            <label className="field"><span className="input-label">Owner's name</span><input required value={f.name} onChange={set('name')} placeholder="e.g. Rahul Sharma" /></label>
            <label className="field"><span className="input-label">Mobile number</span><input required inputMode="numeric" value={f.phone} onChange={set('phone')} placeholder="10 digits" /></label>
            <label className="field"><span className="input-label">Business name</span><input required value={f.businessName} onChange={set('businessName')} placeholder="e.g. Rahul Textiles" /></label>
            <label className="field"><span className="input-label">Business type</span>
              <select value={f.type} onChange={set('type')}>
                {Object.entries(BIZ_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
          </div>
          <span className="input-label" style={{ marginTop: 10 }}>Add-ons</span>
          {ADDONS.map(([key, label]) => (
            <label key={key} className="admin-new-addon">
              <input type="checkbox" checked={!!f.addons[key]} onChange={(e) => setF({ ...f, addons: { ...f.addons, [key]: e.target.checked } })} /> {label}
            </label>
          ))}
          {f.addons.shopInventory && <ShopKindField value={f.shopKind} onChange={(v) => setF({ ...f, shopKind: v })} />}
          {create.error && <p className="error" role="alert">{create.error.message}</p>}
          <div className="expense-form-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create account'}</button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function ActivityLog() {
  const { data: list } = useQuery({ queryKey: ['admin', 'log'], queryFn: () => api('/admin/log') });
  return (
    <div className="analytics-card">
      <h3 className="analytics-card-title">Admin activity</h3>
      {list && !list.length && <p className="muted small">Nothing yet.</p>}
      {list?.map((l) => (
        <div key={l._id} className="admin-log-row">
          <span className="muted small admin-log-time">{fmtTime(l.at)}</span>
          <span>
            <b>{ACTIONS[l.action] || l.action}</b> {l.business || l.owner}
            {l.detail && <span className="muted"> · {l.detail}</span>}
            <span className="muted small"> · by {l.admin}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
