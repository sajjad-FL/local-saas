import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { Loader, PlusIcon, TrashIcon, CheckIcon, ChevronIcon, BoxIcon, TagIcon, EditIcon, ScanBarcodeIcon } from '../../ui.jsx';
import { generateInStoreEan13 } from '../../billing/barcodeEncode.js';
import { shopApi, formatRupees, parseRupeesInput, shopProfile, unitChoices, barcodeSvg, cap, monthValue, lookupBarcode, uploadShopPhoto, copyPhotoFromWeb } from '../../billing/lib.js';
import { useShopSettings, useShopProducts, Seg, Field, canManage } from '../../billing/parts.jsx';
import '../../billing/billing.css';
import '../../billing/item-form.css';

const GST = [0, 5, 12, 18, 28];
const money = (paise) => (paise == null ? '' : String(paise / 100));

const stroke = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
/** A covered dish, for restaurants. */
const DishIcon = ({ size = 18 }) => <svg {...stroke} width={size} height={size}><path d="M4 16a8 8 0 0 1 16 0z" /><path d="M2.5 19.5h19M12 8V5.500M10.500 5.500h3" /></svg>;
const DishFilledIcon = ({ size = 32 }) => <svg {...stroke} width={size} height={size}><path d="M4 16a8 8 0 0 1 16 0z" fill="currentColor" /><path d="M2.5 19.5h19M12 8V5.500M10.500 5.500h3" /></svg>;
const ListIcon = ({ size = 18 }) => <svg {...stroke} width={size} height={size}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>;
const PhotoIcon = ({ size = 26 }) => <svg {...stroke} strokeWidth={1.7} width={size} height={size}><path d="M14 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8" /><path d="m3 17 5-5 4 4 2.500-2.500L20 19M19 2v6M16 5h6" /><circle cx="14" cy="9.500" r="1" /></svg>;

const Req = () => <i className="itf-req" aria-hidden="true">*</i>;
/** An input with a small sign in front, like ₹. */
const Lead = ({ sign, children }) => <span className="itf-lead"><span aria-hidden="true">{sign}</span>{children}</span>;
const CardHead = ({ icon: Icon, title, optional }) => <h2 className="itf-card-head"><span><Icon size={18} /></span>{title}{optional && <small>(Optional)</small>}</h2>;

/** Add an item, or edit one (/billing/stock/:id/edit). Same fields and rules as the app's product form. */
export default function ItemForm() {
  const biz = useBiz();
  const { id } = useParams();
  const editing = !!id;
  const [params] = useSearchParams();
  const scanned = editing ? '' : (params.get('barcode') ?? '').replace(/\D/g, '');
  const fromSale = params.get('from') === 'sale';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [added, setAdded] = useState([]); // dishes added since the page opened, newest first
  const { data: settings } = useShopSettings(biz._id);
  const { data: products } = useShopProducts(biz._id);
  const { data: existing, error: loadError } = useQuery({
    queryKey: ['qv-product', biz._id, id],
    queryFn: () => shopApi(biz._id, `/products/${id}`).then((r) => r.product),
    enabled: editing,
  });
  if (loadError) return <div className="qv-empty card"><h2>Could not open this item</h2><p>{loadError.message}</p><Link className="btn" to="/billing/stock">Stock</Link></div>;
  if (!settings || (editing && !existing)) return <Loader label="Opening" />;
  return (
    <Form
      key={existing?.updatedAt ?? `new-${added.length}`}
      biz={biz}
      settings={settings}
      product={existing}
      scanned={added.length ? '' : scanned}
      start={{ category: params.get('category') ?? '', name: added.length ? '' : params.get('name') ?? '' }}
      products={products}
      added={added}
      fromSale={fromSale}
      categories={[...new Set([...added, ...(products ?? [])].map((p) => p.category).filter(Boolean))].sort()}
      onSaved={(p) => {
        queryClient.invalidateQueries({ queryKey: ['qv-products', biz._id] });
        queryClient.setQueryData(['qv-product', biz._id, p.id], p);
        if (editing) toast(`${p.name} saved.`);
        else if (!fromSale) toast(`${p.name} added.`); // New sale says it itself
        // Scanned at New sale: back to the sale with the new item in the cart, like the app.
        if (fromSale && !editing) navigate('/billing/new', { state: { addProductId: p.id } });
        // A menu has many dishes: the page clears for the next one instead of opening the saved one.
        else if (!editing && shopProfile(settings.shopKind).menu) setAdded((list) => [p, ...list]);
        else navigate(`/billing/stock/${p.id}`, { replace: editing });
      }}
    />
  );
}

/** "Half ₹130, full ₹220", "₹480 / kg", "₹22" or "₹22, ₹400 / kg" */
const priceText = (p) => {
  const one = formatRupees(p.pricePaise);
  if (p.unit !== 'pcs') return `${one} / ${p.unit}`;
  const kg = p.kgPricePaise != null ? `, ${formatRupees(p.kgPricePaise)} / kg` : '';
  return (p.packs?.length ? [...[...p.packs].sort((a, b) => a.pricePaise - b.pricePaise).map((k) => `${k.name} ${formatRupees(k.pricePaise)}`), `Full ${one}`].join(', ') : one) + kg;
};

/** The menu beside the form, by category. The dish being typed shows in its place before it is saved. */
function MenuList({ products, added, draft }) {
  const listRef = useRef(null);
  const isNew = new Set(added.map((p) => p.id));
  const all = [...added, ...(products ?? []).filter((p) => !isNew.has(p.id))];
  const typing = !!draft.name;
  const groups = [...new Set([...all.map((p) => p.category || ''), ...(typing ? [draft.category] : [])])].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
  // A long menu scrolls in its own panel: keep the dish being typed, or the one just added, in view.
  useEffect(() => {
    const box = listRef.current;
    const row = box?.querySelector('.live') ?? box?.querySelector('.just');
    if (row) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 60;
  }, [typing, draft.category, added.length]);
  return (
    <aside className="card itf-menu">
      <h2>Your menu<small>{all.length} {all.length === 1 ? 'dish' : 'dishes'}</small></h2>
      <div className="itf-menu-list" ref={listRef}>
        {!groups.length && <p className="qv-muted qv-small">Dishes you add show here.</p>}
        {groups.map((c) => (
          <section key={c}>
            <h3>{c || 'Other'}</h3>
            {typing && draft.category === c && <div className="itf-dish live"><span>{draft.name}</span><span>{priceText(draft)}</span></div>}
            {all.filter((p) => (p.category || '') === c).map((p) => (
              <Link key={p.id} className={`itf-dish${isNew.has(p.id) ? ' just' : ''}`} to={`/billing/stock/${p.id}/edit`}>
                <span>{p.name}{isNew.has(p.id) && <em>Added</em>}</span>
                <span>{priceText(p)}</span>
              </Link>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}

/** Pick one of the shop's categories or type a new one. A new name is saved with the item. */
function CategoryPick({ categories, value, onChange }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const list = value && !categories.includes(value) ? [...categories, value] : categories;
  const add = () => {
    const t = text.trim();
    if (t) onChange(list.find((c) => c.toLowerCase() === t.toLowerCase()) ?? t);
    setText('');
    setTyping(false);
  };
  return (
    <div className="qv-field" role="group" aria-label="Category">
      <span className="qv-field-label">Category <Req /></span>
      <div className="qv-chips itf-cats">
        {list.map((c) => <button key={c} type="button" className={`qv-chip${c === value ? ' on' : ''}`} aria-pressed={c === value} onClick={() => onChange(c)}>{c}</button>)}
        {typing
          ? <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={add} placeholder="e.g. Sweets" maxLength={60} aria-label="New category name"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } else if (e.key === 'Escape') { setText(''); setTyping(false); } }} />
          : <button type="button" className="qv-chip qv-chip-add" onClick={() => setTyping(true)}><PlusIcon size={13} /> New category</button>}
      </div>
    </div>
  );
}

function Form({ biz, settings, product, products, added, categories, onSaved, scanned, start, fromSale }) {
  const profile = shopProfile(settings.shopKind);
  const editing = !!product;
  const [kind, setKind] = useState(product?.kind ?? profile.newItemKind ?? 'goods');
  const [barcodeMode, setBarcodeMode] = useState(editing || scanned ? 'own' : 'make');
  const [barcode, setBarcode] = useState(product?.barcode ?? (scanned || generateInStoreEan13()));
  const [photo, setPhoto] = useState(product?.imageUrl ?? '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNote, setPhotoNote] = useState(null);
  const [found, setFound] = useState(null); // barcode lookup: { match, product?, suggestion? }
  const looked = useRef('');
  const fileRef = useRef(null);
  const [name, setName] = useState(product?.name ?? start.name);
  const [price, setPrice] = useState(money(product?.pricePaise));
  const [cost, setCost] = useState(money(product?.costPaise));
  const [mrp, setMrp] = useState(money(product?.mrpPaise));
  const [wholesale, setWholesale] = useState(money(product?.wholesalePricePaise));
  const [unit, setUnit] = useState(product?.unit ?? profile.defaultUnit);
  const [both, setBoth] = useState(product?.kgPricePaise != null); // a dish with a piece price and a kg price; its unit stays pcs
  const [kgPrice, setKgPrice] = useState(money(product?.kgPricePaise));
  const [kgCost, setKgCost] = useState(money(product?.kgCostPaise));
  const [stock, setStock] = useState(editing ? String(product.stockQty) : '');
  const [reorder, setReorder] = useState(product?.reorderLevel ? String(product.reorderLevel) : '');
  const [tracks, setTracks] = useState(product ? !!product.tracksBatches : !!settings.batchesEnabled);
  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState('');
  const [gstRate, setGstRate] = useState(product ? product.gstRate : profile.menu ? added[0]?.gstRate ?? null : settings.gstin ? profile.defaultGst : null); // the next dish keeps the last one's GST
  const [hsn, setHsn] = useState(product?.hsn ?? '');
  const [packs, setPacks] = useState(() => (product?.packs ?? []).map((k) => ({ name: k.name, size: String(k.size), price: money(k.pricePaise), wholesale: money(k.wholesalePricePaise), plate: k.size === 1, fixed: k.size === 1 && /^(half|quarter)$/i.test(k.name) })));
  const [favorite, setFavorite] = useState(!!product?.favorite);
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [category, setCategory] = useState(product ? product.category ?? '' : (profile.menu && added[0]?.category) || start.category); // the next dish starts in the same category
  const [sku, setSku] = useState(product?.sku ?? '');
  const [color, setColor] = useState(product?.color ?? '');
  const [notes, setNotes] = useState(product?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const service = kind === 'service';
  // A restaurant's dish is a name and prices. A packed item it already has (like bottled water) keeps its barcode and stock.
  const dishOnly = !!profile.menu && (!editing || product.kind === 'service');
  const units = unitChoices(profile, unit);
  // Half and quarter plates are a tap away under the full price; they are saved as packs like any other.
  const plates = dishOnly && unit === 'pcs';
  const priceRef = useRef(null);
  const nameRef = useRef(null);
  // The price typed stays when the unit changes. Other sizes belong to one unit, so they come back only with it.
  const byUnit = useRef({});
  const changeUnit = (next) => {
    byUnit.current[unit] = { packs, both, price, cost };
    const back = byUnit.current[next];
    if (both && kgPrice) { setPrice(kgPrice); setCost(kgCost); }
    else if (back?.both) { setPrice(back.price); setCost(back.cost); }
    setPacks(back?.packs ?? []);
    setBoth(back?.both ?? false);
    setUnit(next);
  };
  const [more, setMore] = useState(() => editing && [product.costPaise, product.kgCostPaise, product.mrpPaise, product.wholesalePricePaise, product.gstRate, product.hsn || null].some((v) => v != null));
  const batchesOn = settings.batchesEnabled || product?.tracksBatches || settings.shopKind === 'medical';
  const unitWord = unit === 'pcs' ? '' : ` ${unit}`;

  useEffect(() => { if (service) setTracks(false); }, [service]);

  const presets = useMemo(() => profile.packs.filter((k) => k.units.includes(unit) && !packs.some((p) => p.name.toLowerCase() === k.name.toLowerCase()) && !dishOnly), [profile, unit, packs, dishOnly]);

  // A barcode the shop doesn't have yet: ask the server (this shop's list, then public product
  // databases) and fill in what it finds. The price stays the shop's to set.
  async function runLookup(raw) {
    const code = String(raw ?? '').replace(/\D/g, '');
    if (editing || !/^\d{8,14}$/.test(code) || looked.current === code) return;
    looked.current = code;
    setFound({ match: 'looking' });
    try {
      const r = await lookupBarcode(biz._id, code);
      if (looked.current !== code) return;
      setFound(r);
      if (r.match !== 'public') return;
      const s = r.suggestion;
      setName((v) => v || s.name || '');
      setBrand((v) => v || s.brand || '');
      setCategory((v) => v || s.category || '');
      if (s.suggestedPrice != null && Number.isFinite(s.suggestedPrice) && (s.suggestedPriceCurrency ?? 'INR') === 'INR') setPrice((v) => v || String(s.suggestedPrice));
      if (s.imageUrl && !photo) {
        setPhotoBusy(true);
        const url = await copyPhotoFromWeb(biz._id, s.imageUrl);
        setPhotoBusy(false);
        if (url) { setPhoto((v) => v || url); setPhotoNote('Photo found online. Change it if it is not right.'); }
        else setPhotoNote('A photo was found online but could not be copied. Add your own.');
      }
    } catch {
      if (looked.current === code) setFound(null);
    }
  }
  useEffect(() => { if (scanned) runLookup(scanned); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function pickPhoto(file) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoNote(null);
    try {
      setPhoto(await uploadShopPhoto(biz._id, file));
    } catch (x) {
      setPhotoNote(x.message || 'Could not upload the photo.');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save(e) {
    e.preventDefault();
    const priceR = parseRupeesInput(price);
    if (!name.trim()) { nameRef.current?.focus(); return toast.error(`Enter the ${profile.item}’s name.`); }
    if (profile.menu && !category) return toast.error('Choose a category, or add a new one.');
    if (priceR == null) { priceRef.current?.focus(); return toast.error(dishOnly ? 'Enter the price.' : 'Enter the selling price.'); }
    const kgOn = dishOnly && both && !!kgPrice.trim(); // an extra price left empty is not saved
    if (dishOnly) {
      const wrong = [['cost price', cost], ['MRP', mrp], ...(settings.wholesaleEnabled ? [[`${settings.wholesaleLabel} price`, wholesale]] : [])].find(([, v]) => v.trim() && parseRupeesInput(v) == null);
      if (wrong) { setMore(true); return toast.error(`Enter the ${wrong[0]} as a number.`); }
    }
    if (kgOn && !(parseRupeesInput(kgPrice) > 0)) return toast.error('Enter the price for 1 kg.');
    if (kgOn && kgCost.trim() && parseRupeesInput(kgCost) == null) { setMore(true); return toast.error('Enter the cost of 1 kg as a number.'); }
    const code = barcode.replace(/\s/g, '');
    if (!/^\d{8,14}$/.test(code)) return toast.error('The barcode must be 8 to 14 digits.');
    if (photoBusy) return toast.error('Wait for the photo to finish uploading.');
    const stockN = stock.trim() === '' ? 0 : Number(stock);
    if (!service && (!Number.isFinite(stockN) || stockN < 0 || (unit === 'pcs' && !Number.isInteger(stockN)))) return toast.error(unit === 'pcs' ? 'Stock must be a whole number.' : 'Enter the stock as a number.');
    const reorderN = reorder.trim() === '' ? 0 : Number(reorder);
    if (!Number.isFinite(reorderN) || reorderN < 0) return toast.error('Enter the low-stock level as a number.');
    const packList = [];
    for (const k of packs) {
      if (!k.name.trim() && !k.size && !k.price) continue;
      if (plates && k.plate && !k.price && (k.fixed || !k.name.trim())) continue; // a size opened but left empty
      const size = Number(k.size);
      const kp = parseRupeesInput(k.price);
      if (!k.name.trim() || !(size > 0) || kp == null) return toast.error(plates && k.fixed ? `Enter the ${k.name.toLowerCase()} plate price as a number.` : plates ? 'Each size needs a name and a price.' : 'Each pack needs a name, how many are in it, and a price.');
      packList.push({ name: k.name.trim(), size, priceRupees: kp, ...(k.wholesale !== '' && parseRupeesInput(k.wholesale) != null ? { wholesaleRupees: parseRupeesInput(k.wholesale) } : {}) });
    }
    if (!editing && tracks && !service && stockN > 0 && batchNo.trim() && !expiry) return toast.error('Enter the batch’s expiry month.');

    const body = {
      name: name.trim(),
      barcode: code,
      priceRupees: priceR,
      costRupees: cost.trim() === '' ? null : parseRupeesInput(cost),
      unit,
      kind,
      ...(dishOnly ? { kgPriceRupees: kgOn ? parseRupeesInput(kgPrice) : null, kgCostRupees: kgOn && kgCost.trim() ? parseRupeesInput(kgCost) : null } : {}),
      reorderLevel: service ? 0 : reorderN,
      favorite,
      packs: packList,
      brand, category, sku, color, notes,
      ...(settings.wholesaleEnabled ? { wholesaleRupees: wholesale.trim() === '' ? null : parseRupeesInput(wholesale) } : {}),
      ...(settings.gstin || product?.gstRate != null ? { gstRate, hsn } : {}),
      mrpRupees: mrp.trim() === '' ? null : parseRupeesInput(mrp),
      ...(batchesOn ? { tracksBatches: tracks && !service } : {}),
    };
    if (editing ? photo !== (product.imageUrl ?? '') : photo) body.imageUrl = photo || null;
    // Stock by batch changes on Stock in or the batch, not here.
    if (!editing) {
      body.stockQty = service ? 0 : stockN;
      if (tracks && !service && stockN > 0) body.batch = { batchNo: batchNo.trim() || undefined, expiry: expiry || undefined, mrpRupees: mrp.trim() === '' ? undefined : parseRupeesInput(mrp) };
    } else if (!product.tracksBatches && !service && stockN !== product.stockQty) {
      body.stockQty = stockN;
    }
    setSaving(true);
    try {
      const res = await shopApi(biz._id, editing ? `/products/${product.id}` : '/products', { method: editing ? 'PATCH' : 'POST', body });
      onSaved(res.product);
    } catch (x) {
      toast.error(x.message || 'Could not save');
      if (/hsn|gst|mrp|cost/i.test(x.message ?? '')) setMore(true);
      setSaving(false);
    }
  }

  const setPack = (i, patch) => setPacks((list) => list.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const fields = profile.fields;
  const backTo = editing ? `/billing/stock/${product.id}` : fromSale ? '/billing/new' : '/billing/stock';
  const KindIcon = profile.menu ? DishIcon : TagIcon;

  const costField = <Field label="Cost price (₹)" hint="For profit. Only you see it."><Lead sign="₹"><input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="Optional" /></Lead></Field>;
  const otherPrices = (
    <>
        {settings.wholesaleEnabled && (
          <Field label={`${settings.wholesaleLabel} price (₹)`} hint={profile.tradeHint}><Lead sign="₹"><input value={wholesale} onChange={(e) => setWholesale(e.target.value)} inputMode="decimal" placeholder="Optional" /></Lead></Field>
        )}
        <Field label="MRP (₹)" hint="Printed on the bill, with how much the customer saved."><Lead sign="₹"><input value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" placeholder="Optional" /></Lead></Field>
    </>
  );
  const gstFields = (settings.gstin || product?.gstRate != null) && (
      <>
        <Field label={dishOnly ? 'GST' : 'GST (inside the price)'}>
          <select value={gstRate ?? ''} onChange={(e) => setGstRate(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">Not set</option>
            {[...new Set([...GST, ...(gstRate != null ? [gstRate] : [])])].map((r) => <option key={r} value={r}>{r}%</option>)}
          </select>
        </Field>
        <Field label="HSN code"><Lead sign={<TagIcon size={16} />}><input value={hsn} onChange={(e) => setHsn(e.target.value)} inputMode="numeric" placeholder="4 to 8 digits" /></Lead></Field>
      </>
    );
  const categoryField = <CategoryPick categories={categories} value={category} onChange={(c) => { setCategory(c); toast.clearErrors(); }} />;
  const packRows = (
    <>
      {packs.map((k, i) => (
        <div key={i} className="qv-pack-row">
          <input value={k.name} onChange={(e) => setPack(i, { name: e.target.value })} placeholder={profile.menu && unit !== 'pcs' ? 'Box' : profile.packPlaceholder} aria-label="Pack name" />
          <input value={k.size} onChange={(e) => setPack(i, { size: e.target.value })} inputMode="decimal" placeholder={`How many${unitWord}`} aria-label="How many in one pack" />
          <input value={k.price} onChange={(e) => setPack(i, { price: e.target.value })} inputMode="decimal" placeholder="Price ₹" aria-label="Pack price" />
          {settings.wholesaleEnabled && <input value={k.wholesale} onChange={(e) => setPack(i, { wholesale: e.target.value })} inputMode="decimal" placeholder={`${settings.wholesaleLabel} ₹`} aria-label="Pack wholesale price" />}
          <button type="button" className="qv-icon-btn" aria-label="Remove pack" onClick={() => setPacks((l) => l.filter((_, j) => j !== i))}><TrashIcon size={15} /></button>
        </div>
      ))}
      {packs.length < 6 && (
        <div className="qv-chips">
          {presets.map((k) => (
            <button key={k.name} type="button" className="qv-chip" onClick={() => setPacks((l) => [...l, { name: k.name, size: String(k.size), price: '', wholesale: '' }])}><PlusIcon size={14} /> {`${k.name} of ${k.size}${k.units[0] === 'pcs' ? '' : ` ${unit}`}`}</button>
          ))}
          <button type="button" className="qv-chip qv-chip-add" onClick={() => setPacks((l) => [...l, { name: '', size: '', price: '', wholesale: '' }])}><PlusIcon size={13} /> Other pack</button>
        </div>
      )}
    </>
  );
  // A dish's other prices: each opens as a row under the full price when its button is tapped.
  const focusNew = useRef(false); // the row just opened takes the cursor
  const autoFocusRow = (last) => last && focusNew.current;
  const addSize = (pack) => { focusNew.current = true; setPacks((l) => [...l, { name: '', size: plates ? '1' : '', price: '', wholesale: '', plate: plates, ...pack }]); };
  const dishPrices = (
    <>
      {both && (
        <div className="itf-extra">
          <span>Price per kg</span>
          <Lead sign="₹"><input autoFocus={focusNew.current} value={kgPrice} onChange={(e) => setKgPrice(e.target.value)} inputMode="decimal" placeholder="0" aria-label="Price per kg" /></Lead>
          <button type="button" className="qv-icon-btn" aria-label="Remove price per kg" onClick={() => { setBoth(false); setKgPrice(''); setKgCost(''); }}><TrashIcon size={15} /></button>
        </div>
      )}
      {packs.map((k, i) => {
        const fixed = plates && k.fixed;
        const last = i === packs.length - 1;
        const label = fixed ? `${cap(k.name)} plate` : k.name || 'Other size';
        return (
          <div key={i} className="itf-extra">
            {fixed ? <span>{label}</span> : <input autoFocus={autoFocusRow(last)} value={k.name} onChange={(e) => setPack(i, { name: e.target.value })} placeholder={plates ? 'Family plate' : '500 g box'} maxLength={40} aria-label="Size name" />}
            {!(plates && k.plate) && <input className="itf-extra-size" value={k.size} onChange={(e) => setPack(i, { size: e.target.value })} inputMode="decimal" placeholder={unit === 'kg' ? '0.5 kg' : `How many${unitWord}`} aria-label={`How many${unitWord} in one`} />}
            {settings.wholesaleEnabled && !fixed && <input className="itf-extra-size" value={k.wholesale} onChange={(e) => setPack(i, { wholesale: e.target.value })} inputMode="decimal" placeholder={`${settings.wholesaleLabel} ₹`} aria-label={`${label} ${settings.wholesaleLabel} price`} />}
            <Lead sign="₹"><input autoFocus={fixed && autoFocusRow(last)} value={k.price} onChange={(e) => setPack(i, { price: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`${label} price`} /></Lead>
            <button type="button" className="qv-icon-btn" aria-label={`Remove ${label}`} onClick={() => setPacks((l) => l.filter((_, j) => j !== i))}><TrashIcon size={15} /></button>
          </div>
        );
      })}
      <div className="qv-chips itf-adds">
        {plates && packs.length < 6 && profile.packs.filter((p) => !packs.some((k) => k.name.trim().toLowerCase() === p.name.toLowerCase())).map((p) => (
          <button key={p.name} type="button" className="qv-chip qv-chip-add" onClick={() => addSize({ name: p.name, fixed: true })}><PlusIcon size={13} /> {p.name} plate</button>
        ))}
        {plates && !both && <button type="button" className="qv-chip qv-chip-add" onClick={() => { focusNew.current = true; setBoth(true); }}><PlusIcon size={13} /> Price per kg</button>}
        {packs.length < 6 && <button type="button" className="qv-chip qv-chip-add" onClick={() => addSize()}><PlusIcon size={13} /> {plates ? 'Other size' : 'Ready pack'}</button>}
      </div>
    </>
  );
  const showGst = !!gstFields;
  const filled = [
    cost.trim() && `Cost ₹${cost.trim()}`,
    both && kgCost.trim() && `Cost of 1 kg ₹${kgCost.trim()}`,
    settings.wholesaleEnabled && wholesale.trim() && `${settings.wholesaleLabel} ₹${wholesale.trim()}`,
    mrp.trim() && `MRP ₹${mrp.trim()}`,
    showGst && gstRate != null && `GST ${gstRate}%`,
    showGst && hsn.trim() && `HSN ${hsn.trim()}`,
  ].filter(Boolean).join(', ');
  const addsNext = dishOnly && !editing && !fromSale;
  const rupees = (value, set) => <Lead sign="₹"><input value={value} onChange={(e) => set(e.target.value)} inputMode="decimal" placeholder="0" /></Lead>;
  const paise = (v) => Math.round((parseRupeesInput(v) ?? 0) * 100);
  const typed = name.trim().toLowerCase();
  const alike = dishOnly && !editing && typed.length > 1 ? [...added, ...(products ?? []).filter((p) => !added.some((a) => a.id === p.id))].filter((p) => p.name.toLowerCase().includes(typed)).slice(0, 2) : [];
  const actions = (
    <div className="itf-actions">
      <Link to={backTo} className="btn-secondary">{fromSale && !editing ? 'Back to the sale' : addsNext && !name.trim() && !price.trim() ? 'Done' : 'Cancel'}</Link>
      <button type="submit" className="btn qv-gold" disabled={saving}><CheckIcon size={17} />{saving ? 'Saving…' : addsNext ? 'Save and add next' : `Save ${cap(profile.item)}`}</button>
    </div>
  );

  return (
    <form className="qv-page itf" onSubmit={save} onInput={toast.clearErrors}>
      <div className="itf-head">
        <Link to={backTo} className="itf-back" aria-label={fromSale && !editing ? 'Back to the sale' : 'Back'}><ChevronIcon size={18} /></Link>
        <span className="itf-mark">{profile.menu ? <DishFilledIcon /> : <BoxIcon size={28} />}</span>
        <div className="itf-title">
          <h1>{editing ? `Edit ${product.name}` : `Add ${cap(profile.item)}`}</h1>
          <p>{editing ? `Change this ${profile.item}’s details` : dishOnly ? 'Name, price, category. That’s all you need.' : `Add a new ${profile.item} to your stock inventory`}</p>
        </div>
        {!dishOnly && actions}
      </div>
      {editing && !canManage(settings) && <div className="qv-note">Your access can add stock but not change items. Ask the owner.</div>}

      {dishOnly ? (
        <div className={`itf-one${editing ? ' itf-single' : ''}`}>
          <section className="card itf-dish-card">
            <div className="itf-sec">
              <div className="itf-top">
                <Field label={<>Dish name <Req /></>}>
                  <input ref={nameRef} autoFocus={!editing} value={name} onChange={(e) => setName(e.target.value)} placeholder={profile.namePlaceholder} maxLength={200}
                    onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && !price) { e.preventDefault(); priceRef.current?.focus(); } }} />
                </Field>
                <Field label={<>Price <Req /></>}>
                  <Lead sign="₹">
                    <input ref={priceRef} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0" />
                    <select value={unit} onChange={(e) => changeUnit(e.target.value)} aria-label="Price is for">
                      {units.map((u) => <option key={u.key} value={u.key}>{u.key === 'pcs' ? 'plate / piece' : u.label}</option>)}
                    </select>
                  </Lead>
                </Field>
              </div>
              {alike.length > 0 && <p className="itf-alike">Already on your menu: {alike.map((p) => `${p.name} (${priceText(p)})`).join(', ')}</p>}
              {dishPrices}
              {both && <p className="qv-muted qv-small">When you sell it, New sale asks: by piece or by weight.</p>}
            </div>
            <div className="itf-sec">{categoryField}</div>
            <div className="itf-sec itf-more-sec">
              <button type="button" className={`itf-more${more ? ' open' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
                <ChevronIcon size={16} /><span>More details</span><small>{filled || `${showGst ? 'Cost, MRP, GST, HSN' : 'Cost, MRP'} (optional)`}</small>
              </button>
              {more && (
                <div className="itf-cells">
                  <Field label={both ? 'Cost of 1 piece' : 'Cost price'}>{rupees(cost, setCost)}</Field>
                  {both && <Field label="Cost of 1 kg">{rupees(kgCost, setKgCost)}</Field>}
                  {settings.wholesaleEnabled && <Field label={settings.wholesaleLabel}>{rupees(wholesale, setWholesale)}</Field>}
                  <Field label="MRP">{rupees(mrp, setMrp)}</Field>
                  {gstFields}
                </div>
              )}
            </div>
            <div className="itf-save">
              <span>{addsNext && <>Press <kbd>Enter</kbd> to save and add the next dish</>}</span>
              {actions}
            </div>
          </section>
          {!editing && <MenuList products={products} added={added} draft={{ name: name.trim(), category, unit, pricePaise: paise(price), kgPricePaise: both && kgPrice ? paise(kgPrice) : null, packs: packs.filter((k) => k.price).map((k) => ({ name: k.name, pricePaise: paise(k.price) })) }} />}
        </div>
      ) : (
      <div className="qv-form-grid">
        <section className="card qv-section">
          <CardHead icon={ListIcon} title="Basic Details" />
          {!profile.menu && (profile.services || service) && (
            <Field label={<>What is it? <Req /></>} hint={service ? profile.serviceHint : profile.kindLabels?.goodsHint ?? 'Kept in stock and counted.'}>
              <Seg options={[{ key: 'goods', label: <><BoxIcon size={17} />{profile.kindLabels?.goods ?? 'Item in stock'}</> }, { key: 'service', label: <><KindIcon size={17} />{profile.kindLabels?.service ?? 'Service / labour'}</> }]} value={kind} onChange={setKind} small />
            </Field>
          )}
          <Field label={<>Name <Req /></>}><input autoFocus={!editing && !scanned} value={name} onChange={(e) => setName(e.target.value)} placeholder={profile.namePlaceholder} maxLength={200} /></Field>
          {!profile.menu && (
            <div className="qv-field">
              <span className="qv-field-label">Photo <small>(Optional)</small></span>
              <div className="itf-photo-row">
                <button type="button" className={`itf-photo${photo ? ' has' : ''}`} disabled={photoBusy} aria-label={photo ? 'Change photo' : 'Add photo'} onClick={() => fileRef.current?.click()}>
                  {photo ? <img src={photo} alt="" /> : <><PhotoIcon /><span>{photoBusy ? 'Uploading…' : 'Add Photo'}</span></>}
                </button>
                <div>
                  <p className="qv-muted qv-small">{photoNote ?? (photoBusy ? 'Uploading…' : `Upload an image of the ${profile.item} (JPG, PNG or WebP)`)}</p>
                  {photo && !photoBusy && (
                    <div className="qv-row">
                      <button type="button" className="btn-link" onClick={() => fileRef.current?.click()}>Change</button>
                      <button type="button" className="btn-link" onClick={() => { setPhoto(''); setPhotoNote(null); }}>Remove</button>
                    </div>
                  )}
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} aria-label="Product photo" />
              </div>
            </div>
          )}
          {units.length > 1 && (
            <Field label={<>Sold by <Req /></>}>
              <Seg options={units} value={unit} onChange={setUnit} small />
            </Field>
          )}
          <div className="qv-two">
            <Field label={<>{`Selling price (₹)${unitWord ? ` per${unitWord}` : ''}`} <Req /></>}><Lead sign="₹"><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0.00" /></Lead></Field>
            {costField}
          </div>
          <div className="qv-two">
            {otherPrices}
          </div>
          {gstFields && <div className="qv-two">{gstFields}</div>}
          {profile.menu && categoryField}
        </section>

        <div className="itf-col">
        {!dishOnly && (
          <section className="card qv-section">
            <CardHead icon={ScanBarcodeIcon} title="Barcode" />
            {!editing && (
              <Seg options={[{ key: 'make', label: 'Make one for me' }, { key: 'own', label: <><ScanBarcodeIcon size={16} />It has a barcode</> }]} value={barcodeMode} onChange={(m) => { setBarcodeMode(m); setBarcode(m === 'make' ? generateInStoreEan13() : ''); looked.current = ''; setFound(null); }} small />
            )}
            <Field label={barcodeMode === 'make' ? 'Shop barcode (print it on Labels)' : <>Barcode <Req /></>} hint={barcodeMode === 'own' && !editing ? 'Click here and scan the pack with the barcode gun, or type the number.' : null}>
              <Lead sign={<ScanBarcodeIcon size={16} />}><input value={barcode} onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ''); setBarcode(v); if (v !== looked.current) { looked.current = ''; setFound(null); } }} inputMode="numeric" className="mono" placeholder="8 to 14 digits" autoFocus={barcodeMode === 'own' && !editing && !scanned}
                onBlur={() => barcodeMode === 'own' && runLookup(barcode)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (barcodeMode === 'own') runLookup(barcode); } }} /></Lead>
            </Field>
            {found?.match === 'looking' && <p className="qv-muted qv-small">Looking this barcode up…</p>}
            {found?.match === 'catalog' && (
              <div className="qv-note">Already in your stock as <Link to={`/billing/stock/${found.product.id}`}>{found.product.name}</Link>. Use a different barcode, or edit that one.</div>
            )}
            {found?.match === 'public' && <div className="qv-note ok">Found online: {found.suggestion.name}{found.suggestion.brand ? ` · ${found.suggestion.brand}` : ''}. Check the details and set your price.</div>}
            {found?.match === 'none' && <p className="qv-muted qv-small">Not found online. Fill in the details yourself.</p>}
            {fromSale && !service && <p className="qv-muted qv-small">Fill in Opening stock below, and it goes straight into the sale.</p>}
            {barcode.length >= 8 && <div className="qv-bars" dangerouslySetInnerHTML={{ __html: barcodeSvg(barcode, 44) }} />}

            {!service && (
              <>
                <h2 className="qv-h2-gap">Stock</h2>
                {batchesOn && (
                  <label className="qv-check">
                    <input type="checkbox" checked={tracks} onChange={(e) => setTracks(e.target.checked)} />
                    Keep stock by batch and expiry
                  </label>
                )}
                <div className="qv-two">
                  <Field label={editing ? `In stock${unitWord ? ` (${unit})` : ''}` : `Opening stock${unitWord ? ` (${unit})` : ''}`} hint={editing && product.tracksBatches ? 'Kept by batch: change it on Stock in or a batch.' : editing ? 'A change here is saved in the history as a correction.' : 'Leave empty if you have none yet.'}>
                    <input value={stock} onChange={(e) => setStock(e.target.value)} inputMode="decimal" placeholder="0" disabled={editing && product.tracksBatches} />
                  </Field>
                  <Field label="Low stock at" hint="Shows as Low at or under this."><input value={reorder} onChange={(e) => setReorder(e.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
                </div>
                {!editing && tracks && Number(stock) > 0 && (
                  <div className="qv-two">
                    <Field label="Batch no."><input value={batchNo} onChange={(e) => setBatchNo(e.target.value.toUpperCase())} placeholder="e.g. B2417" /></Field>
                    <Field label="Expiry"><input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} min={monthValue(new Date().toISOString())} /></Field>
                  </div>
                )}
              </>
            )}
            <label className="qv-check"><input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} /> Tap button on New sale (for things sold without scanning)</label>
          </section>
        )}

        <section className="card qv-section">
          <CardHead icon={BoxIcon} title="Pack Sizes" optional />
          <p className="qv-muted qv-small">{profile.menu && unit !== 'pcs' ? `The price above is for 1 ${unit}. Add a ready pack, like a 500 g box (0.5 kg), at its own price.` : profile.packHint}</p>
          {packRows}
        </section>

        {!profile.menu && (
          <section className="card qv-section">
            <CardHead icon={EditIcon} title="More Details" optional />
            <div className="qv-two">
              <Field label={fields.brand.replace(' (optional)', '')}><input value={brand} onChange={(e) => setBrand(e.target.value)} /></Field>
              <Field label={profile.menu ? 'Menu section' : fields.category.replace(' (optional)', '')}>
                <input value={category} onChange={(e) => setCategory(e.target.value)} list="qv-categories" placeholder={profile.menu ? 'e.g. Sweets' : undefined} />
                <datalist id="qv-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
              </Field>
            </div>
            <div className="qv-two">
              <Field label={fields.sku.replace(' (optional)', '')}><input value={sku} onChange={(e) => setSku(e.target.value)} /></Field>
              <Field label={fields.color.replace(' (optional)', '')}><input value={color} onChange={(e) => setColor(e.target.value)} /></Field>
            </div>
            <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={fields.notes} rows={3} maxLength={2000} /></Field>
          </section>
        )}
        </div>
      </div>
      )}
    </form>
  );
}
