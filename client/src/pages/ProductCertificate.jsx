import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

const API = import.meta.env.VITE_API_URL || '';

function prettyPhone(value) {
  const n = String(value || '').replace(/\D/g, '');
  if (n.length === 12 && n.startsWith('91')) return `+91 ${n.slice(2, 7)} ${n.slice(7)}`;
  if (n.length === 10) return `+91 ${n.slice(0, 5)} ${n.slice(5)}`;
  return n ? `+${n}` : '';
}

function siteLabel(url) {
  return String(url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
}

// The page a product label QR opens: https://quivom.com/v/<code>. No login.
export default function ProductCertificate() {
  const { code } = useParams();
  const [data, setData] = useState(undefined);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let gone = false;
    setData(undefined);
    setMissing(false);
    fetch(`${API}/api/public/certificate/${encodeURIComponent(code)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('missing');
        return res.json();
      })
      .then((body) => { if (!gone) setData(body); })
      .catch(() => { if (!gone) setMissing(true); });
    return () => { gone = true; };
  }, [code]);

  useEffect(() => {
    const prev = document.title;
    if (data?.productName) document.title = `${data.productName} · ${data.businessName}`;
    return () => { document.title = prev; };
  }, [data]);

  if (missing) {
    return (
      <main className="cert-page">
        <h1>Not available</h1>
        <p>This certificate link isn’t active any more.</p>
      </main>
    );
  }
  if (!data) return <main className="cert-page"><p>Opening certificate…</p></main>;

  const initial = (data.businessName || '?').trim().charAt(0).toUpperCase();
  const material = data.silk ? 'pure silk ' : '';
  const phone = prettyPhone(data.phone);
  const wa = prettyPhone(data.whatsapp);
  const site = siteLabel(data.website);
  const hasContact = wa || phone || site;

  return (
    <main className="cert-page">
      <article className="cert-card">
        <header className="cert-head">
          <div className="cert-mono" aria-hidden="true">{initial}</div>
          <h1>{data.businessName}</h1>
          {data.tagline ? <p className="cert-tag">{data.tagline}</p> : null}
        </header>
        <div className="cert-band">
          <p>Congratulations! You have purchased a genuine {material}product</p>
          <p>From</p>
          <p className="cert-from">{(data.businessName || '').toUpperCase()}</p>
          <p className="cert-meta">{data.productName} · {data.qrCode}</p>
        </div>
        <footer className="cert-foot">
          {hasContact ? (
            <>
              <p>For further details</p>
              {wa ? <p>WhatsApp: <a href={`https://wa.me/${String(data.whatsapp).replace(/\D/g, '')}`}>{wa}</a></p> : null}
              {phone ? <p>Call: <a href={`tel:+${String(data.phone).replace(/\D/g, '')}`}>{phone}</a></p> : null}
              {site ? <p>Visit: <a href={data.website} target="_blank" rel="noreferrer">{site}</a></p> : null}
              <hr />
            </>
          ) : null}
          <p>Powered by ELQIVO</p>
        </footer>
      </article>
    </main>
  );
}
