import { useEffect, useRef, useState } from 'react';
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

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

// With the country code, as wa.me and tel: want it (a bare 10-digit number is Indian).
function intlDigits(value) {
  const n = digits(value);
  return n.length === 10 ? `91${n}` : n;
}

function useCertFonts() {
  useEffect(() => {
    const id = 'cert-verify-fonts';
    if (document.getElementById(id)) return undefined;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Lato:wght@400;700&family=Spline+Sans+Mono:wght@400;500&family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&display=swap';
    document.head.appendChild(link);
    return undefined;
  }, []);
}

// The page a product label QR opens: https://quivom.com/v/<code>. No login.
export default function ProductCertificate() {
  useCertFonts();
  const { code } = useParams();
  const [data, setData] = useState(undefined);
  const [missing, setMissing] = useState(false);
  const [slide, setSlide] = useState(0);
  const sliderRef = useRef(null);

  useEffect(() => {
    let gone = false;
    setData(undefined);
    setMissing(false);
    setSlide(0);
    fetch(`${API}/api/public/certificate/${encodeURIComponent(code)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('missing');
        return res.json();
      })
      .then((body) => {
        if (!gone) setData(body);
      })
      .catch(() => {
        if (!gone) setMissing(true);
      });
    return () => {
      gone = true;
    };
  }, [code]);

  useEffect(() => {
    const prev = document.title;
    if (data?.productName) document.title = `${data.productName} · ${data.businessName}`;
    else document.title = 'Product authenticity';
    return () => {
      document.title = prev;
    };
  }, [data]);

  const goSlide = (idx) => {
    const el = sliderRef.current;
    if (!el) return;
    const w = el.clientWidth || 1;
    el.scrollTo({ left: idx * w, behavior: 'smooth' });
    setSlide(idx);
  };

  const onSliderScroll = () => {
    const el = sliderRef.current;
    if (!el?.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== slide) setSlide(idx);
  };

  if (missing) {
    return (
      <div className="cert-shell">
        <main className="cert-main">
          <section className="cert-card">
            <div className="cert-congrats">
              <p>This certificate link isn’t active any more.</p>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="cert-shell">
        <main className="cert-main">
          <p className="cert-loading">Opening certificate…</p>
        </main>
      </div>
    );
  }

  const images = Array.isArray(data.imageUrls) ? data.imageUrls.filter(Boolean) : [];
  const phone = prettyPhone(data.phone);
  const wa = prettyPhone(data.whatsapp);
  const contactNumber = wa || phone;
  const waDigits = intlDigits(data.whatsapp || data.phone);
  const callDigits = intlDigits(data.phone || data.whatsapp);
  const waText = `Hi ${data.businessName}, I scanned the certificate for ${data.productName} (Serial ${data.qrCode}).`;
  const site = siteLabel(data.website);
  const clothBadge = data.silk ? 'Pure Silk' : data.categoryLabel || data.clothType || 'Textile';
  const clothType = data.categoryLabel || data.clothType || (data.silk ? 'Mulberry Silk' : '—');

  return (
    <div className="cert-shell">
      <header className="cert-topbar">
        <div className="cert-brand">
          <div className="cert-brand-icon" aria-hidden="true">
            <span className="material-symbols-outlined">verified</span>
          </div>
          <div className="cert-brand-text">
            <span className="cert-brand-name">{data.businessName}</span>
            <span className="cert-brand-sub">Product authenticity portal</span>
          </div>
        </div>
        <span className="cert-verified-pill">
          <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }} aria-hidden="true">
            verified
          </span>
          Verified
        </span>
      </header>

      <main className="cert-main">
        <section className="cert-card" aria-label="Authenticity verification">
          <div className="cert-emblem-wrap">
            <img
              className="cert-emblem"
              src="/silk-mark-india-emblem.png"
              alt="SILK MARK INDIA — Your Assurance of Pure Silk"
            />
          </div>

          <div className="cert-congrats">
            <p>Congratulations! You have purchased an authentic pure silk product</p>
            <span className="cert-from-label">From</span>
            <span className="cert-seller">{(data.businessName || '').toUpperCase()}</span>
          </div>

          <div className="cert-contact">
            <span>For further details</span>
            <div className="cert-contact-rows">
              {contactNumber ? (
                <span className="cert-phone-line">
                  {/* Tapping the number opens a WhatsApp chat with the shop; the small button calls it. */}
                  <a
                    className="cert-phone-row"
                    href={`https://wa.me/${waDigits}?text=${encodeURIComponent(waText)}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`WhatsApp ${data.businessName}`}
                  >
                    <span className="cert-wa-dot" aria-hidden="true">
                      <span className="material-symbols-outlined">chat</span>
                    </span>
                    <span>{contactNumber}</span>
                  </a>
                  <a className="cert-call-btn" href={`tel:+${callDigits}`} aria-label={`Call ${data.businessName}`}>
                    <span className="material-symbols-outlined" aria-hidden="true">call</span>
                    Call
                  </a>
                </span>
              ) : null}
              {site ? (
                <p>
                  Visit:{' '}
                  <a href={data.website} target="_blank" rel="noreferrer">
                    {site}
                  </a>
                </p>
              ) : null}
              {!contactNumber && !site ? (
                <p>
                  Visit:{' '}
                  <a href="https://www.silkmarkindia.com" target="_blank" rel="noreferrer">
                    www.silkmarkindia.com
                  </a>
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <section className="cert-details" aria-label="Verified product details">
          <div className="cert-details-head">
            <h2>Product details</h2>
            <span className="cert-serial">Serial {data.qrCode}</span>
          </div>

          {images.length ? (
            <div className="cert-gallery">
              <div className="cert-gallery-frame">
                <div
                  id="verify-slider"
                  ref={sliderRef}
                  className="cert-slider"
                  onScroll={onSliderScroll}
                >
                  {images.map((src) => (
                    <div className="cert-slide" key={src}>
                      <img src={src} alt={data.productName} />
                    </div>
                  ))}
                </div>
                <span className="cert-counter">
                  {slide + 1} / {images.length}
                </span>
              </div>
              {images.length > 1 ? (
                <div className="cert-thumbs">
                  {images.map((src, idx) => (
                    <button
                      key={src}
                      type="button"
                      className={idx === slide ? 'cert-thumb is-active' : 'cert-thumb'}
                      aria-label={`View photo ${idx + 1}`}
                      onClick={() => goSlide(idx)}
                    >
                      <img src={src} alt="" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="cert-copy">
            <span className="cert-pill">{clothBadge}</span>
            <h3>{data.productName}</h3>
            {data.description ? <p>{data.description}</p> : null}
          </div>

          <div className="cert-specs">
            <div className="cert-spec-row">
              <span>Cloth type</span>
              <strong>{clothType}</strong>
            </div>
            <div className="cert-spec-row">
              <span>Seller</span>
              <strong>{data.businessName}</strong>
            </div>
            <div className="cert-spec-row is-last">
              <span>Tag serial</span>
              <strong className="cert-spec-serial">{data.qrCode}</strong>
            </div>
          </div>
        </section>
      </main>

      <footer className="cert-footer">
        <span>
          {data.businessName} — Official Silk Mark Product Verification
        </span>
        <span>www.silkmarkindia.com</span>
      </footer>
    </div>
  );
}
