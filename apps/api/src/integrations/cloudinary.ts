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
export async function uploadBytes(bytes: Uint8Array, folder: UploadFolder, filename = 'receipt', timeoutMs = 15000): Promise<string | null> {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) return null;
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${apiSecret}`).digest('hex');
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(bytes)]), filename);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const j = (await res.json()) as { secure_url?: string };
    return j.secure_url ?? null;
  } catch {
    return null;
  }
}
