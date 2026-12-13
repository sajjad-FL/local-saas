// Barcode helpers for the Shop inventory add-on (the QEVION app in QEVION/):
// normalising what the camera read, and looking a code up in public product databases.

// Keep digits only; reject anything that isn't a product code (8–14 digits).
export function normalizeBarcode(raw) {
  const digits = String(raw ?? '').trim().replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  return digits;
}

// UPC-A / EAN-13 often differ by a leading zero, and EAN-8 may be stored padded: match all.
export function barcodeVariants(raw) {
  const base = normalizeBarcode(raw);
  if (!base) return [];
  const variants = new Set([base]);
  if (base.length === 12) variants.add(`0${base}`);
  if (base.length === 13 && base.startsWith('0')) variants.add(base.slice(1));
  if (base.length === 8) {
    variants.add(base.padStart(13, '0'));
    variants.add(base.padStart(12, '0'));
  }
  return [...variants];
}

const firstCategory = (raw) => raw?.split(',').map((part) => part.trim()).filter(Boolean)[0] || null;

// Prefer full-size Open Food Facts assets over .400 / thumb variants.
function upgradeImageUrl(url) {
  let next = url.trim();
  if (!next) return next;
  next = next.replace(/\.(100|200|400)\.(jpe?g|png|webp)(\?.*)?$/i, '.full.$2$3');
  next = next.replace(/\/(100|200|400)\.(jpe?g|png|webp)(\?.*)?$/i, '/full.$2$3');
  next = next.replace(/\._[A-Z]{2}\d+_\./g, '.'); // Amazon-style size tokens
  return next;
}

function imageScore(url) {
  const u = url.toLowerCase();
  let score = 0;
  if (u.includes('openfoodfacts')) score += 30;
  if (u.includes('.full.')) score += 40;
  if (u.includes('front')) score += 15;
  if (u.includes('large')) score += 20;
  if (/\.(100|200|thumb)/.test(u)) score -= 40;
  if (/\.400\./.test(u)) score -= 10;
  if (u.includes('ingredients') || u.includes('nutrition')) score -= 5;
  return score;
}

function uniqSortedImages(urls) {
  const seen = new Set();
  const out = [];
  for (const raw of urls) {
    if (!raw) continue;
    const url = upgradeImageUrl(raw);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out.sort((a, b) => imageScore(b) - imageScore(a));
}

const langValues = (map) => (map ? Object.values(map) : []);

// Both lookups are best-effort: a slow or failing source must not hang the scan screen.
const fetchJson = async (url, headers) => {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(8000) });
  return response.ok ? response.json() : null;
};

async function lookupUpcItemDb(barcode) {
  const data = await fetchJson(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`);
  const item = data?.items?.[0];
  if (!item?.title) return null;
  const offerPrice = item.offers?.find((o) => typeof o.price === 'number')?.price;
  const suggestedPrice = typeof item.lowest_recorded_price === 'number'
    ? item.lowest_recorded_price
    : typeof offerPrice === 'number' ? offerPrice : null;
  const images = uniqSortedImages(item.images ?? []);
  return {
    name: item.title.trim(),
    brand: item.brand?.trim() || null,
    category: item.category?.trim() || null,
    description: item.description?.trim() || null,
    images,
    ingredients: null,
    quantity: null,
    suggestedPrice, // an online reference (often USD), not the shop's price
    suggestedPriceCurrency: suggestedPrice != null ? item.currency?.trim() || 'USD' : null,
  };
}

async function lookupOpenFoodFacts(barcode) {
  const data = await fetchJson(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}`,
    { 'User-Agent': 'QEVION/1.0 (shop inventory)' },
  );
  if (data?.status !== 1 || !data.product) return null;
  const product = data.product;
  const name = product.product_name?.trim() || product.product_name_en?.trim() || product.generic_name?.trim();
  if (!name) return null;
  const front = product.selected_images?.front;
  const images = uniqSortedImages([
    product.image_front_large_url,
    ...langValues(front?.display),
    product.image_front_url,
    product.image_url,
    product.image_packaging_url,
    product.image_ingredients_url,
    product.image_nutrition_url,
    ...langValues(front?.small),
  ]);
  return {
    name,
    brand: product.brands?.split(',')[0]?.trim() || null,
    category: firstCategory(product.categories),
    description: null,
    images,
    ingredients: product.ingredients_text?.trim() || product.ingredients_text_en?.trim() || null,
    quantity: product.quantity?.trim() || null,
    suggestedPrice: null,
    suggestedPriceCurrency: null,
  };
}

// UPCitemdb + Open Food Facts in parallel; merge the richest fields. null when neither knows it.
export async function lookupPublicBarcode(raw) {
  const barcode = normalizeBarcode(raw);
  if (!barcode) return null;
  const [upcResult, offResult] = await Promise.allSettled([lookupUpcItemDb(barcode), lookupOpenFoodFacts(barcode)]);
  const upc = upcResult.status === 'fulfilled' ? upcResult.value : null;
  const off = offResult.status === 'fulfilled' ? offResult.value : null;
  const name = off?.name || upc?.name;
  if (!name) return null;
  const images = uniqSortedImages([...(off?.images ?? []), ...(upc?.images ?? [])]); // OFF photos first
  return {
    barcode,
    name,
    brand: off?.brand || upc?.brand || null,
    category: off?.category || upc?.category || null,
    description: upc?.description || off?.description || null,
    imageUrl: images[0] ?? null,
    images,
    ingredients: off?.ingredients || upc?.ingredients || null,
    quantity: off?.quantity || upc?.quantity || null,
    suggestedPrice: upc?.suggestedPrice ?? off?.suggestedPrice ?? null,
    suggestedPriceCurrency: upc?.suggestedPriceCurrency ?? off?.suggestedPriceCurrency ?? null,
    source: upc && off ? 'merged' : off ? 'openfoodfacts' : 'upcitemdb',
  };
}
