import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBiz } from '../../contexts.js';
import { toast } from '../../toast.jsx';
import { Loader, WhatsAppIcon, CheckIcon, SendIcon } from '../../ui.jsx';
import { shopApi, formatWhen, shopProfile } from '../../billing/lib.js';
import { useShopSettings, PageHead, Empty, Seg, Field, canManage } from '../../billing/parts.jsx';
import { ProductAdEditor, WaText, adBody, adError, adPreview, adPriceText } from '../../billing/ProductAd.jsx';
import '../../billing/billing.css';

const AUDIENCE = { all: 'Everyone who agreed', inactive30: 'Not seen in 30 days', top: 'Top 20 customers' };
// Starts the message when a product is picked and nothing is written yet.
const AD_MESSAGE = 'Hi {name}! We have a special offer for you.';

/** WhatsApp offers: write one message, then send it to each customer who agreed to get offers. */
export default function Offers() {
  const biz = useBiz();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useShopSettings(biz._id);
  const { data, error, isLoading } = useQuery({ queryKey: ['qv-offers', biz._id], queryFn: () => shopApi(biz._id, '/promotions') });
  const profile = shopProfile(settings?.shopKind);
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState('all');
  const [ad, setAd] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [saving, setSaving] = useState(false);
  const manage = canManage(settings);

  // Takes the next ad, or a function of the current one (a photo can finish uploading later).
  function onAd(next) {
    if (typeof next === 'function') return setAd(next);
    if (next && !message.trim()) setMessage(AD_MESSAGE);
    if (!next && message === AD_MESSAGE) setMessage('');
    setAd(next);
  }

  async function create(e) {
    e.preventDefault();
    if (!message.trim()) return setErr('Write the offer message.');
    if (ad && adError(ad)) return setErr(adError(ad));
    setSaving(true);
    setErr(null);
    try {
      const res = await shopApi(biz._id, '/promotions', { method: 'POST', body: { message: message.trim(), audience, ...(ad ? { product: adBody(ad) } : {}) } });
      queryClient.invalidateQueries({ queryKey: ['qv-offers', biz._id] });
      // A server without product offers saves the message only: stop before it is sent without the product.
      if (ad && !res.promotion.product) throw new Error(`The ${profile.item} could not be added: the server needs an update first. Nothing was sent.`);
      toast('Offer saved. Send it to each customer from this list.');
      navigate(`/billing/offers/${res.promotion.id}`);
    } catch (x) {
      setErr(x.message);
      setSaving(false);
    }
  }

  if (isLoading || !settings) return <Loader label="Loading offers" />;
  if (error) return <Empty title="Could not load offers">{error.message}</Empty>;
  const counts = data.audiences ?? { all: data.audience };

  return (
    <div className="qv-page">
      <PageHead title="WhatsApp offers" kicker={`${counts.all} ${counts.all === 1 ? 'customer has' : 'customers have'} agreed to get offers`} />
      <div className="qv-item-grid">
        <form className="card qv-section" onSubmit={create}>
          <h2>New offer</h2>
          {!manage ? <p className="qv-muted">Only the owner or a manager can send offers.</p> : (
            <>
              <ProductAdEditor bizId={biz._id} profile={profile} ad={ad} onChange={onAd} onBusy={setPhotoBusy} />
              <Field label="Message" hint="{name} becomes the customer’s first name. Your shop name is added at the end.">
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={1000} placeholder="Hi {name}! …" />
              </Field>
              <div className="qv-chips">
                {profile.offerIdeas.map((idea) => <button key={idea} type="button" className="qv-chip qv-idea" onClick={() => setMessage(idea)}>{idea.length > 60 ? `${idea.slice(0, 58)}…` : idea}</button>)}
              </div>
              <Field label="Send to">
                <Seg options={Object.entries(AUDIENCE).map(([k, label]) => ({ key: k, label: `${label} (${counts[k] ?? 0})` }))} value={audience} onChange={setAudience} small />
              </Field>
              {ad && (
                <div className="qv-field">
                  <span className="qv-field-label">How it looks</span>
                  <div className="qv-wa-bubble">
                    <AdCard photo={ad.photos[0]} name={ad.product.name} price={adPriceText(ad)} />
                    <WaText>{`${message.trim().replaceAll('{name}', 'Ravi').replaceAll('{shop}', biz.name)}\n\n${adPreview(ad)}\n\n— ${biz.name}`}</WaText>
                  </div>
                  <small className="qv-field-hint">WhatsApp makes the photo card from the link, so it can look a little different.</small>
                </div>
              )}
              {err && <div className="qv-error">{err}</div>}
              <button type="submit" className="btn qv-big qv-gold" disabled={saving || photoBusy || !counts[audience]}>{saving ? 'Making the list…' : <><SendIcon size={15} /> Make the send list</>}</button>
              <p className="qv-muted qv-small">WhatsApp opens for each customer with the message ready. You press send. Only customers who said yes at billing are on the list.</p>
            </>
          )}
        </form>
        <section className="card qv-table-wrap">
          <h2 className="qv-table-title">Past offers</h2>
          {!data.items.length ? <p className="qv-muted qv-pad-x">No offers yet.</p> : (
            <table className="qv-table">
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/billing/offers/${p.id}`)}>
                    <td className="qv-name-cell qv-wrap"><Link to={`/billing/offers/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.message.length > 80 ? `${p.message.slice(0, 78)}…` : p.message}</Link><small>{p.product ? `${p.product.name} · ` : ''}{AUDIENCE[p.audience]} · {formatWhen(p.createdAt)}</small></td>
                    <td className="n">{p.sentCount >= p.audienceCount ? <span className="badge green">All sent</span> : <span className="badge amber">{p.sentCount} of {p.audienceCount} sent</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}

/** The photo card WhatsApp shows above the text of a message with a product link. */
const AdCard = ({ photo, name, price }) => (
  <div className="qv-ad-card">
    {photo && <img src={photo} alt="" />}
    <b>{name}</b>
    {price && <span>{price}</span>}
  </div>
);

/** One offer's send list: open WhatsApp for each customer; sent ones are ticked. */
export function Offer() {
  const biz = useBiz();
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { data, error } = useQuery({ queryKey: ['qv-offer', biz._id, id], queryFn: () => shopApi(biz._id, `/promotions/${id}`) });
  if (error) return <Empty title="Could not open this offer" action={<Link className="btn" to="/billing/offers">Offers</Link>}>{error.message}</Empty>;
  if (!data) return <Loader label="Opening" />;
  const { promotion: p, preview, recipients } = data;
  const left = recipients.filter((r) => !r.sent);

  async function send(r) {
    window.open(r.whatsappUrl, '_blank', 'noopener');
    await shopApi(biz._id, `/promotions/${p.id}/sent`, { method: 'POST', body: { customerId: r.customerId } }).catch(() => null);
    queryClient.invalidateQueries({ queryKey: ['qv-offer', biz._id, id] });
    queryClient.invalidateQueries({ queryKey: ['qv-offers', biz._id] });
  }

  return (
    <div className="qv-page">
      <PageHead crumbs={[{ label: 'Offers', to: '/billing/offers' }, { label: formatWhen(p.createdAt) }]} title="Send the offer" kicker={`${p.sentCount} of ${p.audienceCount} sent · ${AUDIENCE[p.audience]}`}>
        {left.length > 0 && <button type="button" className="btn wa" onClick={() => void send(left[0])}><WhatsAppIcon size={15} /> Send to next: {left[0].name || left[0].phoneDisplay}</button>}
      </PageHead>
      <div className="qv-item-grid">
        <section className="card qv-table-wrap">
          {!recipients.length ? <p className="qv-muted qv-pad-x">No one on this list still gets offers.</p> : (
            <table className="qv-table plain">
              <thead><tr><th>Customer</th><th>Phone</th><th className="n" /></tr></thead>
              <tbody>
                {recipients.map((r) => (
                  <tr key={r.customerId} className={r.sent ? 'off' : ''}>
                    <td><Link to={`/billing/customers/${r.customerId}`}>{r.name || 'No name'}</Link></td>
                    <td className="qv-muted">{r.phoneDisplay}</td>
                    <td className="n">
                      {r.sent ? <span className="qv-sent"><CheckIcon size={13} /> Sent</span> : null}
                      <button type="button" className={r.sent ? 'btn-link' : 'btn wa qv-small-btn'} onClick={() => void send(r)}>{r.sent ? 'Send again' : <><WhatsAppIcon size={13} /> Send</>}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <aside className="card qv-section">
          <h2>The message</h2>
          <div className="qv-wa-bubble"><WaText>{preview}</WaText></div>
          <p className="qv-muted qv-small">Each customer sees their own name.</p>
          {p.product && <a className="btn-secondary" href={p.product.url} target="_blank" rel="noopener noreferrer">See the page customers open</a>}
        </aside>
      </div>
    </div>
  );
}
