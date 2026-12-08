// Cloudflare R2 (S3 API) storage for add-on photos (Product QR / ELQIVO).
// Photos go to the public bucket and are read back from PUBLIC_PHOTO_BASE_URL.
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';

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

const bucket = () => process.env.R2_PUBLIC_BUCKET || 'drive';
const publicBase = () => (process.env.PUBLIC_PHOTO_BASE_URL || '').replace(/\/$/, '');
export const maxUploadBytes = () => Number(process.env.MAX_UPLOAD_BYTES) || 10_485_760;

function newKey(businessId, contentType) {
  const ext = EXT[contentType];
  if (!ext) throw httpError(400, 'Only jpeg, png, webp, or heic images are allowed');
  return `elqivo/products/${businessId}/${randomUUID()}.${ext}`;
}

const publicUrlFor = (key) => `${publicBase()}/${key}`;

// For clients that upload straight to R2 with a PUT.
export async function createPresignedUpload({ businessId, contentType }) {
  const key = newKey(businessId, contentType);
  const uploadUrl = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }),
    { expiresIn: Number(process.env.PRESIGN_TTL_SECONDS) || 300 },
  );
  return { key, uploadUrl, publicUrl: publicUrlFor(key), maxBytes: maxUploadBytes() };
}

// The phone sends the photo as base64 JSON; the server puts it in R2.
export async function uploadObject({ businessId, contentType, body }) {
  const key = newKey(businessId, contentType);
  if (body.byteLength < 100) throw httpError(400, 'Image file could not be read');
  if (body.byteLength > maxUploadBytes()) throw httpError(413, `Image is larger than ${Math.round(maxUploadBytes() / 1048576)}MB`);
  await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
  return { key, publicUrl: publicUrlFor(key) };
}

// Remove photos we stored, once no product uses them. URLs from elsewhere are ignored.
export async function deleteStoredPhotos(urls) {
  const base = publicBase();
  if (!base) return;
  const keys = urls
    .filter((url) => typeof url === 'string' && url.startsWith(`${base}/elqivo/`))
    .map((url) => url.slice(base.length + 1));
  if (!keys.length) return;
  try {
    await s3().send(new DeleteObjectsCommand({
      Bucket: bucket(),
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }));
  } catch (err) {
    console.error('R2 cleanup failed (photos left in the bucket):', err.message);
  }
}
