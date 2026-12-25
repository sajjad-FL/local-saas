import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { isBillingShop } from '../../wording.js';
import { confirmAction } from '../../confirm.jsx';
import { PlusIcon, SearchIcon, XIcon, WhatsAppIcon, CheckIcon, PrinterIcon, RupeeIcon, Loader } from '../../ui.jsx';
import ExpenseButton from '../../billing/ExpenseButton.jsx';
import {
  shopApi, loadAllProducts, useCart, searchProducts, barcodeKey, stockMessage, isOut, isLow, isService, neverStocked,
  formatRupees, parseRupeesInput, qtyLabel, perUnit, billTotals, priceFor, findPack, packLabel, normalizeWhatsApp,
  upiLink, shopProfile, sellOrder, isExpiredIso, laterTab, roundQty, soldBothWays, orderSections, visitText
} from '../../billing/lib.js';
import { Modal, Seg, takesDues, canManage } from '../../billing/parts.jsx';
import HowMuch from '../../billing/HowMuch.jsx';
import { useSectionMover, Dots } from '../../billing/SectionMover.jsx';
import '../../billing/billing.css';

export { Modal };

const PAID = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'card', label: 'Card' },
];
const ORDER_TYPES = [
  { key: 'dinein', label: 'Dine-in' },
  { key: 'takeaway', label: 'Takeaway' },
  { key: 'delivery', label: 'Delivery' },
];
const PRINT_KEY = 'qv-print-after';

/** QEVION New sale on the website: find or scan items, the cart, and checkout in one screen. */
export default function NewSale() {
  const biz = useBiz();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({ queryKey: ['qv-settings', biz._id], queryFn: () => shopApi(biz._id, '/settings').then((r) => r.settings) });
  const { data: products, isLoading, error: loadError } = useQuery({ queryKey: ['qv-products', biz._id], queryFn: () => loadAllProducts(biz._id), staleTime: 30000 });
  const cart = useCart(`qv-cart-${biz._id}`);
  const location = useLocation();
  const profile = shopProfile(settings?.shopKind);
  const canBill = (settings?.access?.level ?? 0) >= 1;

  // ----- finding items -----
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(null);
  const searchRef = useRef(null);
  const say = (text, tone = 'warn') => toast(text, tone);

  // Back from adding a scanned barcode as a new product: bring saved lines up to date, then put
  // the new product in the cart, once.
  const addedFromForm = useRef(false);
  useEffect(() => {
    if (!products) return;
    cart.refresh(products);
    const id = location.state?.addProductId;
    if (!id || addedFromForm.current) return;
    addedFromForm.current = true;
    navigate('.', { replace: true, state: null });
    const p = products.find((x) => x.id === id);
    if (!p) return;
    if (cart.addProduct(p)) say(`Added ${p.name}`, 'ok');
    else say(stockMessage(p, cart.stockLeft(p)));
  }, [products]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every section: in the order the shop dragged them into, else the ones with the most dishes first.
  const allSections = useMemo(() => {
    const counts = new Map();
    for (const p of products ?? []) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    const names = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
    if (!counts.has('Other') && products?.some((p) => !p.category)) names.push('Other');
    return orderSections(names, settings?.sectionOrder);
  }, [products, settings?.sectionOrder]);
  const categories = useMemo(() => allSections.filter((c) => c !== 'Other' || products.some((p) => p.category === c)).slice(0, 12), [allSections, products]);
  const mover = useSectionMover(biz, allSections);
  const shown = useMemo(() => {
    const list = category ? (products ?? []).filter((p) => p.category === category) : products ?? [];
    const found = searchProducts(list, q, profile.menu ? 1000 : 60); // a menu card shows every dish
    // with nothing typed: favourites first, then the rest by name
    return q ? found : [...found].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
  }, [products, q, category, profile.menu]);
  // A menu card: dishes under their section.
  const sections = useMemo(() => {
    if (!profile.menu) return [];
    const by = new Map(allSections.map((c) => [c, []]));
    for (const p of shown) {
      const c = p.category || 'Other';
      if (!by.has(c)) by.set(c, []);
      by.get(c).push(p);
    }
    return [...by.entries()].filter(([, list]) => list.length);
  }, [shown, allSections, profile.menu]);

  const add = (p, packName = null) => {
    if (!canBill) return say('Your access is see-only. Ask the shop owner to let you make bills.');
    // Has a piece price and a kg price: ask which.
    if (!packName && soldBothWays(p)) return setWeigh(p);
    // Sweets sold by the kg on a menu: ask how much first.
    if (profile.menu && p.unit === 'kg' && !packName && p.pricePaise > 0 && cart.stockLeft(p) > 0) return setWeigh(p);
    const n = cart.addProduct(p, packName);
    if (!n) say(stockMessage(p, cart.stockLeft(p)));
  };

  // Enter in the search box: a scanned barcode (a USB barcode gun types it and presses Enter), or the only match.
  const onSearchKey = (e) => {
    if (e.key === 'Escape') { setQ(''); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    const code = barcodeKey(text);
    const byCode = code.length >= 4 ? (products ?? []).find((p) => barcodeKey(p.barcode) === code) : null;
    if (byCode) {
      add(byCode);
      setQ('');
      return;
    }
    if (shown.length === 1) {
      add(shown[0]);
      setQ('');
      return;
    }
    if (/^\d{8,14}$/.test(text)) {
      // Not in this shop's list: add it as a product first (the form looks the barcode up online).
      if ((settings?.access?.level ?? 0) >= 1) navigate(`/billing/stock/new?barcode=${text}&from=sale`);
      else say(`No ${profile.item} with barcode ${text}.`);
    } else if (/^\d{6,}$/.test(text)) say(`No ${profile.item} with barcode ${text}. Use + Quick item.`);
    else if (!shown.length) say(`Nothing matches “${text}”.`);
  };

  // F2 anywhere: back to the search box. Ctrl+Enter: save the bill.
  const saveRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus(); }
      if (document.querySelector('.modal-overlay')) return; // a popup is open: the keys belong to it
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveRef.current?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ----- checkout -----
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [optIn, setOptIn] = useState(null); // null: the customer's own choice (new: on)
  const [trade, setTrade] = useState(null); // null: the customer's saved price level
  const [known, setKnown] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [mode, setMode] = useState('cash');
  const [paidNow, setPaidNow] = useState('');
  const [paidMode, setPaidMode] = useState('cash');
  const [discount, setDiscount] = useState('');
  const [orderType, setOrderType] = useState('dinein');
  const [custOpen, setCustOpen] = useState(false);
  const [discOpen, setDiscOpen] = useState(false);
  const [printAfter, setPrintAfter] = useState(() => localStorage.getItem(PRINT_KEY) === '1');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(null); // 'save' | 'send'
  const [askPaid, setAskPaid] = useState(null); // UPI without the QR: 'save' | 'send'
  const [qrOpen, setQrOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [weigh, setWeigh] = useState(null); // the sweet being weighed

  // One id per bill being made: a retry after a dropped connection returns the same bill, never a second one.
  const newId = () => `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const billId = useRef(newId());

  const waNumber = normalizeWhatsApp(phone);
  useEffect(() => {
    setKnown(null);
    if (!waNumber) return undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      setLookingUp(true);
      shopApi(biz._id, `/customers/by-phone/${waNumber}`)
        .then(({ customer }) => !cancelled && setKnown(customer))
        .catch(() => !cancelled && setKnown(null))
        .finally(() => !cancelled && setLookingUp(false));
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [waNumber, biz._id]);

  // A changed cart, customer, discount or payment is a different bill.
  useEffect(() => { billId.current = newId(); }, [cart.items, phone, discount, mode, paidNow]);

  const creditOn = !!settings?.creditEnabled && takesDues(biz);
  const wholesaleOn = !!settings?.wholesaleEnabled;
  const tradeLabel = settings?.wholesaleLabel || 'Wholesale';
  const shownName = name || known?.name || '';
  const offersOn = !isBillingShop(biz); // no Offers page: don't ask, and don't save a yes nobody gave
  const shownOptIn = optIn ?? (known ? !!known.promoOptIn : true);
  const priceLevel = wholesaleOn && waNumber && (trade ?? known?.priceLevel === 'wholesale') ? 'wholesale' : 'retail';
  const items = useMemo(() => cart.items.map((i) => ({ ...i, pricePaise: priceFor(i, priceLevel) })), [cart.items, priceLevel]);
  const discountPaise = Math.round((parseRupeesInput(discount) ?? 0) * 100);
  const totals = billTotals(items, discountPaise);
  const paidNowPaise = Math.min(Math.round((parseRupeesInput(paidNow) ?? 0) * 100), totals.totalPaise);
  const duePaise = mode === 'credit' ? totals.totalPaise - paidNowPaise : 0;
  const upi = settings?.upiId ? upiLink({ upiId: settings.upiId, payee: settings.shopName, amountPaise: totals.totalPaise, note: 'Shop bill' }) : null;
  useEffect(() => { if (mode === 'credit' && !creditOn) setMode('cash'); }, [mode, creditOn]);

  function validate(send) {
    if (!canBill) return 'Your access is see-only. Ask the shop owner to let you make bills.';
    if (!items.length) return `The bill is empty. Add ${profile.items} first.`;
    const unpriced = items.find((i) => i.pricePaise <= 0);
    if (unpriced) return `Enter a price for “${unpriced.name}” in the cart.`;
    if (phone.trim() && !waNumber) return 'That WhatsApp number doesn’t look right. Use a 10-digit mobile number.';
    if (discount.trim() && parseRupeesInput(discount) == null) return 'Enter the discount in ₹.';
    if (mode === 'credit') {
      if (!waNumber) return 'Udhaar needs the customer’s WhatsApp number, so you know who owes it.';
      if (paidNow.trim() && parseRupeesInput(paidNow) == null) return 'Enter what was paid now in ₹.';
      if (paidNowPaise >= totals.totalPaise) return 'Paid in full: choose Cash, UPI or Card instead of Udhaar.';
    }
    if (send && !waNumber) return 'Enter the customer’s WhatsApp number to send the bill.';
    return null;
  }

  async function onSave(send, as, expiredOk = false) {
    setError(null);
    const finalMode = as ?? mode;
    const problem = validate(send);
    if (problem) { setError(problem); return; }
    // Medicines: never sell an expired strip without the counter saying so.
    if (!expiredOk) {
      const expired = items.filter((i) => {
        const b = i.product?.tracksBatches ? sellOrder(i.product.batches)[0] : null;
        return !!b && isExpiredIso(b.expiry);
      });
      if (expired.length) {
        const ok = await confirmAction({ title: 'Expired medicine', message: `${expired.map((i) => i.name).join(', ')} will be sold from an expired batch. Sell anyway?`, confirmText: 'Sell anyway', danger: true });
        if (!ok) return;
      }
    }
    // The website can't see UPI payments: the shopkeeper says it came in. `as` is set once they have.
    if (finalMode === 'upi' && !as && totals.totalPaise > 0) {
      setAskPaid(send ? 'send' : 'save');
      return;
    }
    const tab = send ? laterTab() : null;
    setSaving(send ? 'send' : 'save');
    try {
      const body = {
        items: items.map((i) =>
          i.productId
            ? { productId: i.productId, qty: i.qty, ...(i.packName ? { pack: i.packName } : {}), name: i.name, unit: i.unit, priceRupees: i.pricePaise / 100 }
            : { name: i.name, unit: i.unit, qty: i.qty, priceRupees: i.pricePaise / 100 },
        ),
        customer: waNumber ? { phone: waNumber, name: shownName.trim() || undefined, promoOptIn: offersOn ? shownOptIn : undefined, ...(wholesaleOn && trade !== null ? { priceLevel } : {}) } : undefined,
        discountRupees: totals.discountPaise > 0 ? totals.discountPaise / 100 : undefined,
        paymentMode: finalMode,
        ...(finalMode === 'credit' ? { paidRupees: paidNowPaise / 100, paidMode } : {}),
        ...(profile.menu ? { orderType } : {}),
        clientId: billId.current,
      };
      const res = await shopApi(biz._id, '/bills', { method: 'POST', body });
      if (send && res.bill.whatsappUrl) {
        tab.go(res.bill.whatsappUrl);
        await shopApi(biz._id, `/bills/${res.bill.id}/sent`, { method: 'POST' }).catch(() => undefined);
      } else tab?.close();
      billId.current = newId();
      cart.clear();
      setPhone(''); setName(''); setOptIn(null); setTrade(null); setDiscount(''); setPaidNow(''); setMode('cash'); setCustOpen(false); setDiscOpen(false);
      queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
      queryClient.invalidateQueries({ queryKey: ['qv-bills', biz._id] });
      navigate(`/billing/bills/${res.bill.id}${autoPrint ? '?print=1' : ''}`, { state: { stockShort: res.stockShort ?? [], justSaved: true } });
    } catch (e) {
      tab?.close();
      setError(e.message || 'Could not save the bill');
    } finally {
      setSaving(null);
      setAskPaid(null);
      setQrOpen(false);
    }
  }
  // Restaurants print every bill (the customer and the kitchen need paper), so there is no
  // checkbox: the main button is Save & print. Other shops choose with the checkbox.
  const autoPrint = !!profile.menu || printAfter;
  saveRef.current = () => { if (!saving && !askPaid && !qrOpen && !weigh) void onSave(false); };

  if (loadError) return <div className="qv-empty card"><h2>Could not load your {profile.items}</h2><p>{loadError.message}</p></div>;
  if (isLoading || !settings) return <Loader label={`Loading your ${profile.items}`} />;

  // a restaurant isn't asked how the customer paid: its bills are saved as cash
  const modes = [...PAID, ...(creditOn ? [{ key: 'credit', label: 'Udhaar' }] : [])];

  const customerInfo = waNumber && (
    <div className="qv-cust">
      {lookingUp ? <span className="qv-muted">Checking…</span> : known ? (
        <>
          <span className="badge gray">{visitText(known)}</span>
          {known.balancePaise > 0 && <span className="badge amber">Owes {formatRupees(known.balancePaise)}</span>}
        </>
      ) : <span className="qv-muted">New customer, saved with this bill</span>}
      {offersOn && <label className="qv-check"><input type="checkbox" checked={shownOptIn} onChange={(e) => setOptIn(e.target.checked)} /> Send offers on WhatsApp</label>}
      {wholesaleOn && <label className="qv-check"><input type="checkbox" checked={priceLevel === 'wholesale'} onChange={(e) => setTrade(e.target.checked)} /> {tradeLabel} prices</label>}
    </div>
  );
  const payInfo = (
    <>
      {mode === 'credit' && (
        <div className="qv-row">
          <input value={paidNow} onChange={(e) => setPaidNow(e.target.value)} placeholder="Paid now ₹ (optional)" inputMode="decimal" aria-label="Paid now" />
          <Seg options={PAID} value={paidMode} onChange={setPaidMode} small />
        </div>
      )}
      {mode === 'upi' && !settings.upiId && <p className="qv-muted qv-small">Add your UPI ID in the app’s Shop settings to show a QR with the amount.</p>}
    </>
  );
  const totalBox = (
    <div className="qv-total">
      {totals.discountPaise > 0 && <small>{formatRupees(totals.subtotalPaise)} − {formatRupees(totals.discountPaise)}</small>}
      <span>Total</span>
      <b>{formatRupees(totals.totalPaise)}</b>
    </div>
  );
  const showQr = () => { const p = validate(false); if (p) setError(p); else { setError(null); setQrOpen(true); } };
  const pieces = items.reduce((n, i) => n + (i.unit === 'pcs' ? i.qty : 1), 0);
  const looseLine = (p) => items.find((i) => i.productId === p.id && !i.packName && !!i.byKg === soldBothWays(p));
  const closeWeigh = () => { setWeigh(null); searchRef.current?.focus(); };
  // "3", or "3 + 0.5 kg" for a dish on the bill both ways
  const inCart = (p) => {
    const sum = (kg) => roundQty(items.reduce((n, i) => n + (i.productId === p.id && !!i.byKg === kg ? i.qty : 0), 0));
    const [pieces, kg] = [sum(false), sum(true)];
    return [pieces > 0 && qtyLabel(pieces), kg > 0 && qtyLabel(kg, 'kg')].filter(Boolean).join(' + ');
  };

  const canMove = canManage(settings) && sections.length > 1 && !q && !category;

  return (
    <div className={`qv-pos${profile.menu ? ' qv-menu' : ''}`}>
      <section className="qv-pick">
        <header className="qv-head">
          <div>
            <h1>New sale</h1>
            {profile.menu ? !canBill && <p className="qv-sub">See-only access</p> : <p className="qv-sub">{settings.shopName}{!canBill ? ' · see-only access' : ''}</p>}
          </div>
          <ExpenseButton className="btn-secondary qv-expense" onSaved={() => searchRef.current?.focus()}><RupeeIcon size={15} /> Add expense</ExpenseButton>
        </header>
        <label className="qv-search">
          <SearchIcon size={18} />
          <input
            ref={searchRef}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={profile.menu ? 'Search a dish' : `Scan a barcode or type a ${profile.item} name…`}
            aria-label={`Find a ${profile.item}`}
          />
          {q ? <button type="button" className="qv-icon-btn" aria-label="Clear search" onClick={() => { setQ(''); searchRef.current?.focus(); }}><XIcon size={16} /></button> : !profile.menu && <span className="qv-kbd">Barcode gun works here</span>}
        </label>
        <div className="qv-chips" role="tablist" aria-label="Categories">
          <button type="button" role="tab" aria-selected={!category} className={`qv-chip${!category ? ' on' : ''}`} onClick={() => setCategory(null)}>All</button>
          {categories.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={category === c} className={`qv-chip${category === c ? ' on' : ''}`} onClick={() => setCategory(category === c ? null : c)}>{c}</button>
          ))}
          <button type="button" className="qv-chip qv-chip-add" onClick={() => setQuickOpen(true)} disabled={!canBill}><PlusIcon size={14} /> Quick item</button>
        </div>
        {!products?.length ? (
          <div className="qv-empty card">
            <h2>No {profile.items} yet</h2>
            <p>Add your {profile.items} in the QEVION app (Stock), or sell with + Quick item.</p>
          </div>
        ) : !shown.length ? (
          <p className="qv-muted qv-pad">Nothing matches “{q}”. {profile.menu ? 'Use' : 'Press Enter on a barcode, or use'} + Quick item.</p>
        ) : profile.menu ? sections.map(([title, list]) => (
          <div key={title}>
            {canMove ? (
              <div className="qv-section-head" title="Drag to move this section" {...mover.head(title)}>
                <button type="button" aria-label={`Move ${title}. Drag, or press the up and down arrow keys`} {...mover.grip(title)}><Dots /></button>
                <h2 className="qv-section-name">{title}</h2>
              </div>
            ) : <h2 className="qv-section-name">{title}</h2>}
            <div className="qv-dishes">
              {list.map((p) => <DishTile key={p.id} product={p} count={inCart(p)} onAdd={() => add(p)} />)}
            </div>
          </div>
        )) : (
          <div className="qv-grid">
            {shown.map((p) => {
              const out = isOut(p) || neverStocked(p);
              const low = !out && isLow(p);
              return (
                <button key={p.id} type="button" className={`qv-tile${out ? ' out' : ''}`} onClick={() => add(p)} title={p.barcode}>
                  <b>{p.name}</b>
                  <span className="qv-price">{formatRupees(p.pricePaise)}{p.unit !== 'pcs' ? ` / ${p.unit}` : ''}</span>
                  <small className={out ? 'red' : low ? 'amber' : ''}>
                    {isService(p) ? 'Service' : neverStocked(p) ? 'No stock yet' : out ? 'Out of stock' : `${qtyLabel(p.stockQty, p.unit)} in stock${low ? ' · low' : ''}`}
                  </small>
                </button>
              );
            })}
          </div>
        )}
        {mover.list}
      </section>

      {profile.menu ? (
        <aside className="qv-cart" aria-label="Bill">
          <div className="qv-order">
            <Seg options={ORDER_TYPES} value={orderType} onChange={setOrderType} />
          </div>
          <div className="qv-rows">
            {!items.length ? <p className="qv-muted qv-cart-empty">Tap a dish to add it to the bill.</p> : items.map((i) => <CartRow key={i.key} item={i} cart={cart} say={say} menu />)}
            <div className="qv-extras">
              {!discOpen && !discount && <button type="button" className="btn-link" onClick={() => setDiscOpen(true)}>Add discount</button>}
              {items.length > 0 && <button type="button" className="btn-link qv-clear" onClick={cart.clear}>Clear all</button>}
            </div>
            {(custOpen || phone || name) && (
              <div className="qv-row qv-extra">
                <input autoFocus={custOpen} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number" inputMode="tel" aria-label="Customer WhatsApp number" />
                <input value={shownName} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Customer name" />
                <button type="button" className="qv-icon-btn" aria-label="Remove customer" onClick={() => { setPhone(''); setName(''); setOptIn(null); setTrade(null); setCustOpen(false); }}><XIcon size={15} /></button>
              </div>
            )}
            {customerInfo}
            {(discOpen || discount) && (
              <div className="qv-row qv-extra">
                <input autoFocus={discOpen} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Discount ₹" inputMode="decimal" aria-label="Discount" />
                <button type="button" className="qv-icon-btn" aria-label="Remove discount" onClick={() => { setDiscount(''); setDiscOpen(false); }}><XIcon size={15} /></button>
              </div>
            )}
          </div>
          <div className="qv-pay">
            <div className="qv-sum">
              <span className="qv-muted">Total{pieces > 0 ? `, ${qtyLabel(pieces)} ${pieces === 1 ? 'item' : 'items'}` : ''}</span>
              {totalBox}
            </div>
            {error && <div className="qv-error" role="alert">{error}</div>}
            <div className="qv-go">
              <button type="button" className="btn" onClick={() => void onSave(false)} disabled={!!saving || !items.length} title="Ctrl+Enter">{saving === 'save' ? 'Saving…' : 'Save and print'}</button>
              <button type="button" className="btn wa" aria-label="Save and send on WhatsApp" title="Save and send on WhatsApp" onClick={() => { if (!waNumber) setCustOpen(true); void onSave(true); }} disabled={!!saving || !items.length}><WhatsAppIcon size={18} /></button>
            </div>
          </div>
        </aside>
      ) : (
      <aside className="qv-cart" aria-label="Cart">
        <div className="qv-cart-head">
          <h2>Cart</h2>
          <span className="qv-muted">{items.length} {items.length === 1 ? 'item' : 'items'}</span>
          {items.length > 0 && <button type="button" className="btn-link" onClick={cart.clear}>Clear</button>}
        </div>
        <div className="qv-rows">
          {!items.length ? (
            <p className="qv-muted qv-cart-empty">Scan or click {profile.items} to add them here.</p>
          ) : items.map((i) => <CartRow key={i.key} item={i} cart={cart} say={say} />)}
        </div>

        <div className="qv-pay">
          <div className="qv-row">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number (optional)" inputMode="tel" aria-label="Customer WhatsApp number" />
            <input value={shownName} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Customer name" />
          </div>
          {customerInfo}
          <Seg options={modes} value={mode} onChange={setMode} />
          {payInfo}
          <div className="qv-row qv-row-end">
            <input className="qv-disc" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Discount ₹" inputMode="decimal" aria-label="Discount" />
            {totalBox}
          </div>
          {mode === 'credit' && <div className="qv-due">Pays later <b>{formatRupees(duePaise)}</b></div>}
          {mode === 'credit' && known?.balancePaise > 0 && <p className="qv-muted qv-small">With the old {formatRupees(known.balancePaise)}, they will owe {formatRupees(known.balancePaise + duePaise)}.</p>}
          {error && <div className="qv-error" role="alert">{error}</div>}
          <div className="qv-btns">
            <button type="button" className="btn-secondary qv-big" onClick={() => void onSave(false)} disabled={!!saving || !items.length}>
              {saving === 'save' ? 'Saving…' : autoPrint ? <><PrinterIcon size={16} /> Save &amp; print</> : 'Save bill'}
            </button>
            {mode === 'upi' && upi ? (
              <button type="button" className="btn qv-big qv-gold" onClick={showQr} disabled={!!saving || !items.length}>Show UPI QR</button>
            ) : (
              <button type="button" className="btn wa qv-big" onClick={() => void onSave(true)} disabled={!!saving || !items.length || !waNumber} title={waNumber ? '' : 'Enter the customer’s WhatsApp number to send'}>
                {saving === 'send' ? 'Saving…' : <><WhatsAppIcon size={16} /> Save &amp; send</>}
              </button>
            )}
          </div>
          <label className="qv-check qv-small">
            <input type="checkbox" checked={printAfter} onChange={(e) => { setPrintAfter(e.target.checked); localStorage.setItem(PRINT_KEY, e.target.checked ? '1' : '0'); }} />
            Print every bill after saving (this computer)
          </label>
          <p className="qv-hint">F2 = search · Enter adds the {profile.item} · Ctrl+Enter = {autoPrint ? 'Save & print' : 'Save bill'}</p>
        </div>
      </aside>
      )}

      {askPaid && (
        <Modal onClose={() => !saving && setAskPaid(null)} label="Payment received?">
          <h3>Payment received?</h3>
          <p className="qv-muted qv-center">Did you get this UPI payment?</p>
          <div className="qv-amount">{formatRupees(totals.totalPaise)}</div>
          <div className="qv-note">Check your UPI app or sound box first. The bill is made only after you click Yes.</div>
          {/* Any expired-medicine warning was already answered before this opened. */}
          <button type="button" className="btn qv-big qv-green" autoFocus onClick={() => void onSave(askPaid === 'send', 'upi', true)} disabled={!!saving}>
            {saving ? 'Saving…' : <><CheckIcon size={16} /> Yes, received</>}
          </button>
          <button type="button" className="btn-secondary qv-big" onClick={() => setAskPaid(null)} disabled={!!saving}>Not yet</button>
        </Modal>
      )}

      {qrOpen && (
        <Modal onClose={() => !saving && setQrOpen(false)} label={`Collect ${formatRupees(totals.totalPaise)}`}>
          <h3>Collect {formatRupees(totals.totalPaise)}</h3>
          <p className="qv-muted qv-center">Ask the customer to scan with any UPI app</p>
          <QrImage value={upi} />
          <p className="qv-muted qv-center">{settings.upiId} · {settings.shopName}</p>
          <div className="qv-note">The website can’t see UPI payments. Check your UPI app or sound box, then click Paid.</div>
          <button type="button" className="btn qv-big qv-green" onClick={() => void onSave(!!waNumber, 'upi', true)} disabled={!!saving}>{saving ? 'Saving…' : <><CheckIcon size={16} /> Paid · save bill</>}</button>
          <div className="qv-btns">
            <button type="button" className="btn-secondary" onClick={() => void onSave(!!waNumber, 'cash', true)} disabled={!!saving}>Paid in cash</button>
            {creditOn && waNumber && <button type="button" className="btn-secondary" onClick={() => { setQrOpen(false); setMode('credit'); }} disabled={!!saving}>Pay later</button>}
          </div>
        </Modal>
      )}

      {quickOpen && <QuickItem onClose={() => { setQuickOpen(false); searchRef.current?.focus(); }} onAdd={(n, price, qty) => { cart.addQuick(n, price, qty); setQuickOpen(false); searchRef.current?.focus(); }} />}
      {weigh && (
        <HowMuch
          product={weigh}
          pricePaise={looseLine(weigh)?.pricePaise ?? priceFor({ product: weigh, byKg: soldBothWays(weigh) }, priceLevel)}
          piecePaise={soldBothWays(weigh) ? items.find((i) => i.productId === weigh.id && !i.packName && !i.byKg)?.pricePaise ?? priceFor({ product: weigh }, priceLevel) : null}
          onPieces={(n) => { cart.addProduct(weigh, null, n); closeWeigh(); }}
          onBill={looseLine(weigh)?.qty ?? 0}
          left={cart.stockLeft(weigh)}
          onClose={closeWeigh}
          onAdd={(qty) => { if (!cart.addProduct(weigh, null, qty, soldBothWays(weigh))) say(stockMessage(weigh, cart.stockLeft(weigh))); closeWeigh(); }}
        />
      )}
    </div>
  );
}

/** A dish on the menu card: its price (every plate size) and how many are on the bill. */
function DishTile({ product: p, count, onAdd }) {
  const out = isOut(p) || neverStocked(p);
  const each = p.packs?.length
    ? [...p.packs.map((k) => `${k.name} ${formatRupees(k.pricePaise)}`), p.unit === 'pcs' ? `full ${formatRupees(p.pricePaise)}` : `${formatRupees(p.pricePaise)} / ${p.unit}`].join(', ')
    : `${formatRupees(p.pricePaise)}${p.unit !== 'pcs' ? ` / ${p.unit}` : ''}`;
  const price = soldBothWays(p) ? `${each} · ${formatRupees(p.kgPricePaise)} / kg` : each;
  const stock = isService(p) ? '' : neverStocked(p) ? 'No stock yet' : out ? 'Out of stock' : isLow(p) ? `${qtyLabel(p.stockQty, p.unit)} left` : '';
  return (
    <button type="button" className={`qv-dish${count ? ' on' : ''}${count.includes('+') ? ' two' : ''}${out ? ' out' : ''}`} onClick={onAdd}>
      <b>{p.name}</b>
      <span>{price}{stock && <small className={out ? 'red' : 'amber'}> · {stock}</small>}</span>
      {count && <em aria-label={`${count} on the bill`}>{count}</em>}
    </button>
  );
}

function CartRow({ item, cart, say, menu = false }) {
  const [qtyText, setQtyText] = useState(null); // typing a quantity
  const [priceText, setPriceText] = useState(null); // typing a price
  const p = item.product;
  const pack = findPack(p, item.packName);
  const step = item.unit === 'pcs' ? 1 : 0.5;
  const setQty = (n) => {
    const kept = cart.setQty(item.key, n);
    if (kept && kept < n && p) say(stockMessage(p, 0));
  };
  const commitQty = () => {
    const n = Number(String(qtyText).replace(',', '.'));
    if (Number.isFinite(n) && n > 0) setQty(item.unit === 'pcs' ? Math.round(n) : roundQty(n));
    setQtyText(null);
  };
  const commitPrice = () => {
    const r = parseRupeesInput(priceText);
    if (r != null) cart.setPrice(item.key, Math.round(r * 100));
    setPriceText(null);
  };
  return (
    <div className="qv-line">
      <div className="qv-line-name">
        <b>{item.name}</b>
        <small>
          {priceText !== null ? (
            <input className="qv-inline" autoFocus value={priceText} onChange={(e) => setPriceText(e.target.value)} onBlur={commitPrice} onKeyDown={(e) => { if (e.key === 'Enter') commitPrice(); if (e.key === 'Escape') setPriceText(null); }} aria-label={`Price of ${item.name}`} inputMode="decimal" />
          ) : (
            <button type="button" className="qv-price-btn" title="Change the price for this bill" onClick={() => setPriceText(String(item.pricePaise / 100))}>
              {formatRupees(item.pricePaise)}{menu && item.unit === 'pcs' ? '' : ` ${pack ? 'each' : perUnit(item.unit)}`}
            </button>
          )}
          {p?.packs?.length && !item.byKg ? (
            <select className="qv-pack" value={item.packName ?? ''} onChange={(e) => { if (!cart.setPack(item.key, e.target.value || null)) say(stockMessage(p, 0)); }} aria-label="Sell as">
              <option value="">{p.unit === 'pcs' ? (menu ? 'Full' : 'Single') : `Loose (${p.unit})`}</option>
              {p.packs.map((k) => <option key={k.name} value={k.name}>{packLabel(k, p.unit)}</option>)}
            </select>
          ) : null}
        </small>
      </div>
      <div className={`qv-step${item.unit === 'pcs' ? '' : ' loose'}`}>
        <button type="button" aria-label="One less" onClick={() => setQty(roundQty(item.qty - step))}>−</button>
        <input value={qtyText ?? qtyLabel(item.qty)} onFocus={() => setQtyText(String(item.qty))} onChange={(e) => setQtyText(e.target.value)} onBlur={commitQty} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} aria-label={`Quantity of ${item.name}`} inputMode="decimal" />
        <button type="button" aria-label="One more" onClick={() => setQty(roundQty(item.qty + step))}>+</button>
      </div>
      <div className="qv-line-total">{formatRupees(Math.round(item.qty * item.pricePaise))}</div>
      {!menu && <button type="button" className="qv-icon-btn" aria-label={`Remove ${item.name}`} onClick={() => cart.remove(item.key)}><XIcon size={15} /></button>}
    </div>
  );
}

function QrImage({ value }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: 240, margin: 1 }).then((u) => live && setSrc(u)).catch(() => live && setSrc(null));
    return () => { live = false; };
  }, [value]);
  return <div className="qv-qr">{src ? <img src={src} alt="UPI QR code" width={240} height={240} /> : null}</div>;
}

function QuickItem({ onClose, onAdd }) {
  const [n, setN] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [err, setErr] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    const r = parseRupeesInput(price);
    const k = Number(qty);
    if (!n.trim()) return setErr('Enter what you are selling.');
    if (r == null || r <= 0) return setErr('Enter the price in ₹.');
    if (!(k > 0)) return setErr('Enter how many.');
    onAdd(n.trim().slice(0, 80), Math.round(r * 100), Math.round(k));
  };
  return (
    <Modal onClose={onClose} label="Quick item">
      <form onSubmit={submit} className="qv-form">
        <h3>Quick item</h3>
        <p className="qv-muted">For something without a barcode. It is on this bill only, not added to stock.</p>
        <input autoFocus value={n} onChange={(e) => setN(e.target.value)} placeholder="Name, e.g. Carry bag" aria-label="Name" />
        <div className="qv-row">
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price ₹" inputMode="decimal" aria-label="Price" />
          <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Qty" inputMode="numeric" aria-label="Quantity" />
        </div>
        {err && <div className="qv-error">{err}</div>}
        <button type="submit" className="btn qv-big">Add to cart</button>
      </form>
    </Modal>
  );
}
