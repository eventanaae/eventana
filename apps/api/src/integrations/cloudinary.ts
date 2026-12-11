/**
 * Cloudinary image storage — signed direct uploads.
 *
 * The API secret never leaves the server. The client asks us to sign an
 * upload; we return a short-lived signature and the client PUTs the file
 * straight to Cloudinary, so image bytes never pass through our (small) box.
 * A no-op with a clear flag until credentials are set.
 */
import { createHash } from 'node:crypto';
import { config } from '../config.js';

export function uploadsEnabled(): boolean {
  const c = config.cloudinary;
  return Boolean(c.cloudName && c.apiKey && c.apiSecret);
}

/** Folders keep the media library tidy and let us scope what each caller can write. */
export type UploadFolder =
  | 'eventana/receipts'
  | 'eventana/themes'
  | 'eventana/designs'
  | 'eventana/setup-photos'
  | 'eventana/customers'
  | 'eventana/reference'
  | 'eventana/event-photos'
  | 'eventana/ad-voice'
  | 'eventana/ad-videos';

export interface SignedUpload {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  uploadUrl: string;
  /** Signed, so the client must send it as `allowed_formats` (customer signers only). */
  allowedFormats?: string;
}

/**
 * Audit 11 Dec: Cloudinary does not sign resource_type, so the same signature also works on
 * /raw/upload or /auto/upload. Signing `allowed_formats` makes Cloudinary itself refuse any
 * file that is not a photo (an .html or .exe), whichever endpoint it is sent to.
 */
export const CUSTOMER_IMAGE_FORMATS = 'jpg,jpeg,png,webp,heic,heif,gif,avif';

/**
 * Signs an upload for a folder. Cloudinary's rule: SHA-1 of the
 * alphabetically-sorted params (`folder`, `timestamp`) as `k=v&k2=v2`, with
 * the API secret appended — hex digest.
 */
export function signUpload(folder: UploadFolder, opts: { imagesOnly?: boolean } = {}): SignedUpload | null {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const allowedFormats = opts.imagesOnly ? CUSTOMER_IMAGE_FORMATS : undefined;
  // Params in alphabetical order: allowed_formats, folder, timestamp.
  const toSign = `${allowedFormats ? `allowed_formats=${allowedFormats}&` : ''}folder=${folder}&timestamp=${timestamp}`;
  const signature = createHash('sha1').update(toSign + apiSecret).digest('hex');

  // Folders a CUSTOMER can sign for (public theme refs, event setup photos) are
  // image-only: the /image/upload endpoint refuses raw files (.html/.js/…) that
  // /auto/upload would host as-is on our Cloudinary.
  const imageOnly = folder === 'eventana/themes' || folder === 'eventana/setup-photos';
  return {
    cloudName,
    apiKey,
    timestamp,
    signature,
    folder,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${imageOnly ? 'image' : 'auto'}/upload`,
    ...(allowedFormats ? { allowedFormats } : {}),
  };
}

/**
 * Server-side upload of raw bytes (e.g. a receipt fetched from QuickBooks) to
 * Cloudinary. Returns the hosted secure URL, or null if uploads aren't
 * configured / the upload fails. Signs the same way as signUpload.
 */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

export async function uploadBytes(bytes: Uint8Array, folder: UploadFolder, filename = 'receipt', timeoutMs = 15000): Promise<string | null> {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) return null;
  try {
    // Review 12 Dec: a PDF uploaded as an image is refused on delivery (401: «PDF delivery» is off on our account),
    // so 30 receipts could not be opened. PDFs go up as raw files, which are served as they are, with the
    // file name (and its .pdf) kept in the address.
    const pdf = isPdfBytes(bytes) || /\.pdf$/i.test(filename);
    const name = pdf && !/\.pdf$/i.test(filename) ? `${filename.replace(/\.[a-z0-9]+$/i, '')}.pdf` : filename;
    const timestamp = Math.floor(Date.now() / 1000);
    const toSign = pdf ? `folder=${folder}&timestamp=${timestamp}&unique_filename=true&use_filename=true` : `folder=${folder}&timestamp=${timestamp}`;
    const signature = createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(bytes)]), name);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    if (pdf) { form.append('use_filename', 'true'); form.append('unique_filename', 'true'); }
    form.append('signature', signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${pdf ? 'raw' : 'auto'}/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const j = (await res.json()) as { secure_url?: string };
    return j.secure_url ?? null;
  } catch {
    return null;
  }
}

/**
 * Review 12 Dec: a file on our Cloudinary that its public address refuses (the older PDFs, stored as images) is
 * fetched through the signed API download instead (server side, with our key). Null when it isn't ours / fails.
 */
export function privateDownloadUrl(url: string, now = Math.floor(Date.now() / 1000)): string | null {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) return null;
  const m = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|raw|video)\/upload\/(?:v\d+\/)?(.+)$/.exec(url.split('?')[0]!);
  if (!m || m[1] !== cloudName) return null;
  const rtype = m[2]!;
  let publicId = decodeURIComponent(m[3]!), format = '';
  if (rtype !== 'raw') { const e = /\.([a-z0-9]+)$/i.exec(publicId); if (e) { format = e[1]!.toLowerCase(); publicId = publicId.slice(0, -e[0].length); } }
  const params: Record<string, string> = { public_id: publicId, timestamp: String(now), type: 'upload', ...(format ? { format } : {}) };
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  const signature = createHash('sha1').update(toSign + apiSecret).digest('hex');
  const q = new URLSearchParams({ ...params, api_key: apiKey, signature });
  return `https://api.cloudinary.com/v1_1/${cloudName}/${rtype}/download?${q.toString()}`;
}

/** Re-host a file as a raw PDF (for the older PDFs stored as images). */
export async function rehostPdf(url: string, filename: string): Promise<string | null> {
  const dl = privateDownloadUrl(url);
  if (!dl) return null;
  const r = await fetch(dl, { signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!r?.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  return isPdfBytes(bytes) ? uploadBytes(bytes, 'eventana/receipts', filename, 30000) : null;
}
