// Cloudflare R2 (S3 API) photo storage, one bucket per project:
//   elqivo -> R2_BUCKET_ELQIVO   (Product QR app, elqivo/)
//   qevion -> R2_BUCKET_QEVION   (Shop inventory app, QEVION/)
//   dwijo  -> R2_BUCKET_DWIJO
// Inside a project's bucket every shop owner (business) gets its own folder:
//   shops/<businessId>/<kind>/<uuid>.<ext>      e.g. shops/66f…/products/9b1….jpg
// A project whose bucket isn't set yet falls back to the shared R2_PUBLIC_BUCKET under a
// "<project>/" prefix, so nothing breaks before the new buckets exist.
// Photos already saved under the old layout (<project>/products/<businessId>/… in the shared
// bucket) are still recognised, so they can be kept and deleted as before.
// Every photo over IMAGE_MAX_BYTES (1 MB) is compressed before a product points at it.
import {
  DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { cardImage, compressImage, maxStoredImageBytes } from './imageCompress.js';

// Add a project here (and its R2_BUCKET_<NAME> / R2_PUBLIC_URL_<NAME> in .env) to give it a bucket.
export const PROJECTS = ['elqivo', 'qevion', 'dwijo'];

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heic',
};

let client;
function s3() {
  if (client) return client;
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ENDPOINT || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw httpError(503, 'photo storage is not configured (set the R2_* variables in server/.env)');
  }
  client = new S3Client({
    region: 'auto',
    endpoint: R2_ENDPOINT.replace(/\/$/, ''),
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    forcePathStyle: true,
  });
  return client;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

const trimSlash = (url) => (url || '').replace(/\/$/, '');
const sharedBucket = () => process.env.R2_PUBLIC_BUCKET || 'drive';
const sharedBase = () => trimSlash(process.env.PUBLIC_PHOTO_BASE_URL);

// Largest photo accepted from the phone, before compression.
export const maxUploadBytes = () => Number(process.env.MAX_UPLOAD_BYTES) || 20_971_520;

// Where a project's photos live: { bucket, base (public URL), prefix (key prefix) }.
export function storageFor(project) {
  if (!PROJECTS.includes(project)) throw new Error(`Unknown storage project "${project}"`);
  const name = project.toUpperCase();
  const bucket = process.env[`R2_BUCKET_${name}`];
  if (bucket) {
    const base = trimSlash(process.env[`R2_PUBLIC_URL_${name}`]);
    if (!base) throw httpError(503, `photo storage for ${project} is missing R2_PUBLIC_URL_${name}`);
    return { bucket, base, prefix: '' };
  }
  return { bucket: sharedBucket(), base: sharedBase(), prefix: `${project}/` };
}

// The shop's folder inside the project's storage.
export const shopFolder = (project, businessId, kind = 'products') => (
  `${storageFor(project).prefix}shops/${businessId}/${kind}/`
);

function newKey({ project, businessId, contentType, kind }) {
  const ext = EXT[contentType];
  if (!ext) throw httpError(400, 'Only jpeg, png, webp, or heic images are allowed');
  if (!/^[a-zA-Z0-9_-]+$/.test(String(businessId))) throw httpError(400, 'Invalid shop');
  return `${shopFolder(project, businessId, kind)}${randomUUID()}.${ext}`;
}

export const publicUrlFor = (project, key) => `${storageFor(project).base}/${key}`;

// Every place a project's photos may be: its own storage, plus the old shared-bucket layout.
function locations(project) {
  const current = storageFor(project);
  const legacy = { bucket: sharedBucket(), base: sharedBase(), prefix: `${project}/`, legacy: true };
  // No own bucket yet: the project already lives in the shared bucket, under both layouts.
  const same = legacy.bucket === current.bucket && legacy.base === current.base;
  return same ? [legacy] : [current, legacy];
}

// { bucket, key, base } of a photo this project stored for this shop, from its public URL;
// null for anything else (other shops, other projects, outside links).
export function locateOwnPhoto(url, { project, businessId, kind = 'products' }) {
  if (typeof url !== 'string' || url.includes('..')) return null;
  for (const loc of locations(project)) {
    if (!loc.base || !url.startsWith(`${loc.base}/`)) continue;
    const key = url.slice(loc.base.length + 1);
    const folders = loc.legacy
      ? [`${loc.prefix}${kind}/${businessId}/`, `${loc.prefix}shops/${businessId}/${kind}/`]
      : [`${loc.prefix}shops/${businessId}/${kind}/`];
    if (folders.some((f) => key.startsWith(f))) return { bucket: loc.bucket, key, base: loc.base };
  }
  return null;
}

// For clients that upload straight to R2 with a PUT. finalizeStoredPhoto() must run before a
// product points at it: a presigned PUT can't cap the size or compress.
export async function createPresignedUpload({ project, businessId, contentType, kind = 'products' }) {
  const { bucket } = storageFor(project);
  const key = newKey({ project, businessId, contentType, kind });
  const uploadUrl = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
    { expiresIn: Number(process.env.PRESIGN_TTL_SECONDS) || 300 },
  );
  return { key, uploadUrl, publicUrl: publicUrlFor(project, key), maxBytes: maxUploadBytes() };
}

// The phone sends the photo to the server, which compresses it and puts it in R2.
export async function uploadObject({ project, businessId, contentType, body, kind = 'products' }) {
  if (!EXT[contentType]) throw httpError(400, 'Only jpeg, png, webp, or heic images are allowed');
  if (body.byteLength < 100) throw httpError(400, 'Image file could not be read');
  if (body.byteLength > maxUploadBytes()) throw httpError(413, `Image is larger than ${Math.round(maxUploadBytes() / 1048576)}MB`);
  const small = await compressImage(body, contentType);
  const key = newKey({ project, businessId, contentType: small.contentType, kind });
  await s3().send(new PutObjectCommand({
    Bucket: storageFor(project).bucket, Key: key, Body: small.body, ContentType: small.contentType,
  }));
  return { key, publicUrl: publicUrlFor(project, key) };
}

// Checks a photo the phone PUT straight to R2 and compresses it if it is over the cap.
// Returns its public URL (a new one when it had to be compressed).
export async function finalizeStoredPhoto(url, { project, businessId, kind = 'products' }) {
  const loc = locateOwnPhoto(url, { project, businessId, kind });
  if (!loc) throw httpError(400, 'Photo must be one uploaded for this shop');
  let head;
  try {
    head = await s3().send(new HeadObjectCommand({ Bucket: loc.bucket, Key: loc.key }));
  } catch (err) {
    if (err.status) throw err; // storage not configured
    throw httpError(400, 'Uploaded image not found in storage — upload it again');
  }
  const size = head.ContentLength ?? 0;
  if (size <= 0) throw httpError(400, 'Uploaded image not found in storage — upload it again');
  if (size > maxUploadBytes()) {
    await deleteKeys(loc.bucket, [loc.key]);
    throw httpError(413, `Image is larger than ${Math.round(maxUploadBytes() / 1048576)}MB`);
  }
  if (size <= maxStoredImageBytes()) return url;

  const obj = await s3().send(new GetObjectCommand({ Bucket: loc.bucket, Key: loc.key }));
  const original = Buffer.from(await obj.Body.transformToByteArray());
  const small = await compressImage(original, head.ContentType || 'image/jpeg');
  const key = newKey({ project, businessId, contentType: small.contentType, kind });
  const { bucket } = storageFor(project);
  await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: small.body, ContentType: small.contentType }));
  await deleteKeys(loc.bucket, [loc.key]);
  return publicUrlFor(project, key);
}

// Saves a small JPEG copy of a photo this shop already stored, for a page shared as a link.
export async function copyPhotoForLink(url, { project, businessId, kind = 'products', toKind }) {
  const loc = locateOwnPhoto(url, { project, businessId, kind });
  if (!loc) throw httpError(400, 'Photo must be one uploaded for this shop');
  let original;
  try {
    const obj = await s3().send(new GetObjectCommand({ Bucket: loc.bucket, Key: loc.key }));
    if (obj.ContentLength > maxUploadBytes()) throw httpError(413, `Image is larger than ${Math.round(maxUploadBytes() / 1048576)}MB`);
    original = Buffer.from(await obj.Body.transformToByteArray());
  } catch (err) {
    if (err.status) throw err;
    if (err.name !== 'NoSuchKey') console.error('R2 read failed:', err.message);
    throw httpError(400, 'The photo could not be opened. Choose the photo again, or remove it.');
  }
  const small = await cardImage(original);
  const key = newKey({ project, businessId, contentType: small.contentType, kind: toKind });
  await s3().send(new PutObjectCommand({ Bucket: storageFor(project).bucket, Key: key, Body: small.body, ContentType: small.contentType }));
  return publicUrlFor(project, key);
}

async function deleteKeys(bucket, keys) {
  if (!keys.length) return;
  try {
    await s3().send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }));
  } catch (err) {
    console.error(`R2 cleanup failed (photos left in ${bucket}):`, err.message);
  }
}

// Remove photos this project stored for this shop, once no product uses them.
// URLs from elsewhere (other shops, other projects, outside links) are ignored.
export async function deleteStoredPhotos(urls, { project, businessId, kind = 'products' }) {
  const byBucket = new Map();
  for (const url of urls) {
    const loc = locateOwnPhoto(url, { project, businessId, kind });
    if (!loc) continue;
    byBucket.set(loc.bucket, [...(byBucket.get(loc.bucket) || []), loc.key]);
  }
  for (const [bucket, keys] of byBucket) await deleteKeys(bucket, keys);
}
