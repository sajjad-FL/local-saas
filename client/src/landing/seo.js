import { useEffect } from 'react';

// Sets a page's <title>, description, canonical, Open Graph / Twitter tags, geo tags and an
// optional JSON-LD block while the page is mounted, and puts back what was there on unmount
// (so leaving a city page for /login doesn't keep the city's tags).

function upsert(selector, create) {
  let el = document.head.querySelector(selector);
  const created = !el;
  if (!el) { el = create(); document.head.appendChild(el); }
  return { el, created };
}

function setAttr(selector, attr, value, create) {
  if (value == null) return () => {};
  const { el, created } = upsert(selector, create);
  const prev = el.getAttribute(attr);
  el.setAttribute(attr, value);
  return () => { if (created) el.remove(); else el.setAttribute(attr, prev); };
}

const meta = (key, name, content) =>
  setAttr(`meta[${key}="${name}"]`, 'content', content, () => {
    const m = document.createElement('meta');
    m.setAttribute(key, name);
    return m;
  });

export function useSeo({ title, description, url, geoRegion, geoPlacename, jsonLd }) {
  const ld = jsonLd ? JSON.stringify(jsonLd) : null;
  useEffect(() => {
    const prevTitle = document.title;
    if (title) document.title = title;
    const undo = [
      meta('name', 'description', description),
      meta('property', 'og:title', title),
      meta('property', 'og:description', description),
      meta('property', 'og:url', url),
      meta('name', 'twitter:title', title),
      meta('name', 'twitter:description', description),
      meta('name', 'geo.region', geoRegion),
      meta('name', 'geo.placename', geoPlacename),
      setAttr('link[rel="canonical"]', 'href', url, () => {
        const l = document.createElement('link');
        l.rel = 'canonical';
        return l;
      }),
    ];
    let script;
    if (ld) {
      // a prerendered city page already carries this block: replace it rather than doubling it
      document.head.querySelector('script#ld-page')?.remove();
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = 'ld-page';
      script.textContent = ld;
      document.head.appendChild(script);
    }
    return () => {
      document.title = prevTitle;
      undo.forEach((f) => f());
      script?.remove();
    };
  }, [title, description, url, geoRegion, geoPlacename, ld]);
}
