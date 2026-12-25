// Build-time prerender of the city landing pages, as a small Vite plugin (no headless browser).
//
// The app is an SPA, so every URL is served the same dist/index.html and only crawlers that run
// JavaScript would see a city page's own title, description and JSON-LD. After `vite build`
// this writes dist/billing-software-<city>/index.html for each city: the built index.html with
// that city's <head> tags and JSON-LD, plus the page's main copy (H1, intro, business types,
// FAQ, links) as static HTML inside #root. React replaces #root when it boots, so visitors get
// the normal page; crawlers and link previews get real content from the first byte.
// The privacy, terms and account-deletion pages are written the same way, because app store checks
// may not run JavaScript.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITIES, SITE_NAME, SITE_URL, cityPath, citySeo, stateOf } from '../src/landing/cities.js';
import { CATEGORIES, FAQ } from '../src/landing/content.js';
import { LEGAL, legalSeo, legalUpdated, linkParts } from '../src/landing/legal.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// JSON inside <script>: keep "</script>" and friends from ending the block early
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

function setTag(html, re, tag) {
  if (!re.test(html)) throw new Error(`prerender-cities: index.html is missing ${re}`);
  return html.replace(re, tag);
}

function pageHtml(base, city) {
  const seo = citySeo(city);
  const st = stateOf(city);
  const cat = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
  let html = base;
  html = setTag(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`);
  html = setTag(html, /<meta name="description"[^>]*>/, `<meta name="description" content="${esc(seo.description)}" />`);
  html = setTag(html, /<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${esc(seo.url)}" />`);
  html = setTag(html, /<meta name="geo.region"[^>]*>/, `<meta name="geo.region" content="${esc(seo.geoRegion)}" />`);
  html = setTag(html, /<meta name="geo.placename"[^>]*>/, `<meta name="geo.placename" content="${esc(seo.geoPlacename)}" />`);
  html = setTag(html, /<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${esc(seo.url)}" />`);
  html = setTag(html, /<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(seo.title)}" />`);
  html = setTag(html, /<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(seo.description)}" />`);
  html = setTag(html, /<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${esc(seo.title)}" />`);
  html = setTag(html, /<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${esc(seo.description)}" />`);
  html = html.replace('</head>', `<script type="application/ld+json" id="ld-page">${ldJson(seo.jsonLd)}</script>\n</head>`);

  const others = CITIES.filter((c) => c.slug !== city.slug);
  const body = `
    <div class="qv-prerender" style="max-width:860px;margin:0 auto;padding:32px 20px;font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#2A1A0A">
      <nav aria-label="Breadcrumb"><a href="/">${esc(SITE_NAME)}</a> / ${esc(city.city)}</nav>
      <p>Serving ${esc(city.city)}, ${esc(st.name)}</p>
      <h1>${esc(city.h1)}</h1>
      ${city.intro.map((p) => `<p>${esc(p)}</p>`).join('\n      ')}
      <p><a href="/signup">Get an account</a> · <a href="/login">Log in</a></p>
      <h2>How ${esc(city.city)} businesses use Quivom</h2>
      <ul>
        ${city.local.map((l) => `<li><strong>${esc(cat[l.key].title)}:</strong> ${esc(l.text)}</li>`).join('\n        ')}
      </ul>
      <h2>Questions, answered</h2>
      ${[...city.faq, ...FAQ].map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n      ')}
      <h2>Also serving Assam, Kolkata and Hyderabad</h2>
      <ul>
        ${others.map((c) => `<li><a href="${cityPath(c)}">Billing software in ${esc(c.city)}, ${esc(stateOf(c).name)}</a></li>`).join('\n        ')}
      </ul>
    </div>`;
  return setTag(html, /<div id="root"><\/div>/, `<div id="root">${body}\n  </div>`);
}

function legalHtml(base, doc) {
  const seo = legalSeo(doc);
  const text = (s) => linkParts(s).map((t) => (t.href ? `<a href="${esc(t.href)}">${esc(t.text)}</a>` : esc(t.text))).join('');
  let html = setTag(base, /<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`);
  html = setTag(html, /<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${esc(seo.url)}" />`);
  for (const [key, name, value] of [
    ['name', 'description', seo.description], ['property', 'og:url', seo.url], ['property', 'og:title', seo.title],
    ['property', 'og:description', seo.description], ['name', 'twitter:title', seo.title], ['name', 'twitter:description', seo.description],
  ]) html = setTag(html, new RegExp(`<meta ${key}="${name}"[^>]*>`), `<meta ${key}="${name}" content="${esc(value)}" />`);
  const body = `
    <div class="qv-prerender" style="max-width:760px;margin:0 auto;padding:32px 20px;font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#2A1A0A">
      <nav aria-label="Breadcrumb"><a href="/">Quivom</a></nav>
      <h1>${esc(doc.title)}</h1>
      <p>${esc(legalUpdated)}</p>
      <p>${text(doc.intro)}</p>
      ${doc.sections.map((s) => `<h2>${esc(s.h)}</h2>${(s.p ?? []).map((p) => `<p>${text(p)}</p>`).join('')}${s.list ? `<ul>${s.list.map((l) => `<li>${text(l)}</li>`).join('')}</ul>` : ''}`).join('\n      ')}
      <p>${LEGAL.map((l) => `<a href="${l.path}">${esc(l.label)}</a>`).join(' · ')}</p>
    </div>`;
  return setTag(html, /<div id="root"><\/div>/, `<div id="root">${body}\n  </div>`);
}

export default function prerenderCities() {
  let outDir = 'dist';
  return {
    name: 'prerender-cities',
    apply: 'build',
    configResolved(cfg) { outDir = join(cfg.root, cfg.build.outDir); },
    closeBundle() {
      const base = readFileSync(join(outDir, 'index.html'), 'utf8');
      for (const city of CITIES) {
        const dir = join(outDir, cityPath(city).slice(1));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), pageHtml(base, city));
      }
      for (const doc of LEGAL) {
        const dir = join(outDir, doc.path.slice(1));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), legalHtml(base, doc));
      }
      this.info?.(`prerendered ${CITIES.length} city pages and ${LEGAL.length} legal pages for ${SITE_URL}`);
    },
  };
}
