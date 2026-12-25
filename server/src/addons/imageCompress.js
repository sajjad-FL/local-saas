// Shrinks any photo over the size cap (1 MB by default) before it is kept in storage.
// Photos already under the cap are stored untouched.
import sharp from 'sharp';

export const maxStoredImageBytes = () => Number(process.env.IMAGE_MAX_BYTES) || 1_048_576;

// Tried in order until the photo fits: first only re-encode, then step the size down.
const STEPS = [
  { edge: 2560, quality: 82 },
  { edge: 2048, quality: 78 },
  { edge: 1600, quality: 74 },
  { edge: 1280, quality: 70 },
  { edge: 1024, quality: 64 },
  { edge: 800, quality: 58 },
  { edge: 640, quality: 50 },
];

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// A copy for link cards: WhatsApp skips the photo of a link when the file is big.
const CARD_BYTES = 280_000;
const CARD_STEPS = [{ edge: 1080, quality: 80 }, { edge: 960, quality: 70 }, { edge: 800, quality: 60 }, { edge: 640, quality: 50 }];
export async function cardImage(body) {
  let out;
  try {
    for (const { edge, quality } of CARD_STEPS) {
      out = await sharp(body, { failOn: 'none' }).rotate()
        .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
      if (out.byteLength <= CARD_BYTES) break;
    }
  } catch {
    throw httpError(415, 'This photo could not be read. Try another one.');
  }
  return { body: out, contentType: 'image/jpeg' };
}

// Returns { body, contentType }. Photos with see-through parts become WebP (keeps the
// transparency), everything else JPEG; camera rotation is applied so nothing ends up sideways.
export async function compressImage(body, contentType) {
  const limit = maxStoredImageBytes();
  if (body.byteLength <= limit) return { body, contentType };

  let meta;
  try {
    meta = await sharp(body, { failOn: 'none' }).metadata();
  } catch {
    throw httpError(415, 'This photo format cannot be resized here — send it as JPEG, PNG or WebP');
  }
  const toWebp = Boolean(meta.hasAlpha);

  for (const { edge, quality } of STEPS) {
    const pipeline = sharp(body, { failOn: 'none' })
      .rotate()
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
    const out = toWebp
      ? await pipeline.webp({ quality, effort: 4 }).toBuffer()
      : await pipeline.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.byteLength <= limit) return { body: out, contentType: toWebp ? 'image/webp' : 'image/jpeg' };
  }
  throw httpError(413, 'Photo could not be made small enough — try a smaller picture');
}
