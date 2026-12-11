/**
 * Owner, 29 Nov: «شيخة تشوف الصور». Downloads a photo / file someone sent on WhatsApp
 * (Meta Cloud API for Sheikha's number, 360dialog for 0777), hosts a copy on
 * Cloudinary, and records it in wa_media so Sheikha can look at it and attach it
 * to a receipt.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { uploadBytes } from './cloudinary.js';
import type { InboundMessage } from './whatsapp.js';

export type Line = 'meta' | '0777';
export type Fetched = { bytes: Uint8Array; mime: string };

const MAX = 15 * 1024 * 1024;

async function getBytes(url: string, headers: Record<string, string>): Promise<Fetched | null> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { console.error(`[wa-media] download ${r.status}`); return null; }
  const buf = new Uint8Array(await r.arrayBuffer());
  if (!buf.length || buf.length > MAX) return null;
  return { bytes: buf, mime: (r.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]! };
}

/** Fetch the media bytes for a WhatsApp media id. */
export async function fetchMedia(mediaId: string, line: Line): Promise<Fetched | null> {
  try {
    if (line === 'meta') {
      const token = config.whatsapp.accessToken;
      if (!token) return null;
      const auth = { authorization: `Bearer ${token}` };
      const meta = await fetch(`https://graph.facebook.com/${config.meta.graphVersion}/${encodeURIComponent(mediaId)}`, { headers: auth, signal: AbortSignal.timeout(15000) });
      if (!meta.ok) { console.error(`[wa-media] meta lookup ${meta.status}`); return null; }
      const j = (await meta.json()) as { url?: string };
      return j.url ? await getBytes(j.url, auth) : null;
    }
    const { d360Key } = await import('./d360.js');
    const key = await d360Key();
    if (!key) return null;
    const h = { 'D360-API-KEY': key };
    const meta = await fetch(`https://waba-v2.360dialog.io/${encodeURIComponent(mediaId)}`, { headers: h, signal: AbortSignal.timeout(15000) });
    if (!meta.ok) { console.error(`[wa-media] 360 lookup ${meta.status}`); return null; }
    const j = (await meta.json()) as { url?: string };
    if (!j.url) return null;
    // 360dialog proxies Meta's media host: same path, their domain, their key.
    const u = new URL(j.url);
    return await getBytes(`https://waba-v2.360dialog.io${u.pathname}${u.search}`, h);
  } catch (e) {
    console.error('[wa-media] fetch failed:', (e as Error).message);
    return null;
  }
}

/**
 * Save an inbound photo / file: download, host, record. Returns the bytes too so the
 * caller can show the image to the AI right away. Never throws.
 */
export async function saveInboundMedia(msg: InboundMessage, line: Line): Promise<{ url: string | null; fetched: Fetched | null } | null> {
  const m = msg.media;
  if (!m) return null;
  try {
    let fetched: Fetched | null = null;
    let url: string | null = null;
    let transcript: string | null = null;
    if (m.kind === 'audio') {
      // Owner, 29 Nov: voice notes are turned into text so Sheikha / Shamma understand them.
      const { sttReady, transcribe } = await import('./stt.js');
      if (await sttReady()) {
        const a = await fetchMedia(m.id, line);
        if (a) transcript = await transcribe(a.bytes, a.mime);
        if (transcript) {
          msg.text = `🎤 Voice note: "${transcript}"`;
          await pool.query(`UPDATE whatsapp_messages SET body = $2 WHERE wa_message_id = $1`, [msg.messageId, msg.text]).catch(() => {});
        }
      }
    }
    if (m.kind === 'image' || m.kind === 'document') {
      fetched = await fetchMedia(m.id, line);
      if (fetched) {
        const ext = (fetched.mime.split('/')[1] ?? 'bin').replace('jpeg', 'jpg');
        url = await uploadBytes(fetched.bytes, 'eventana/receipts', `wa-${msg.messageId.slice(-12)}.${ext}`, 25000);
      }
    }
    await pool.query(
      `INSERT INTO wa_media (wa_message_id, phone, line, kind, media_id, mime, caption, url, transcript)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (wa_message_id) DO UPDATE SET url = COALESCE(EXCLUDED.url, wa_media.url), transcript = COALESCE(EXCLUDED.transcript, wa_media.transcript)`,
      [msg.messageId, msg.phone, line, m.kind, m.id, fetched?.mime ?? m.mime, m.caption, url, transcript]);
    return { url, fetched };
  } catch (e) {
    console.error('[wa-media] save failed:', (e as Error).message);
    return null;
  }
}

/** Images (and PDFs, owner 12 Dec) Claude can read directly. */
export function visionMime(mime: string | null | undefined): string | null {
  const t = String(mime ?? '').toLowerCase().split(';')[0]!.trim();
  return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'].includes(t) ? t : null;
}

/**
 * Download a hosted copy again (for a photo / PDF that is not in memory any more). Review 12 Dec: our older PDFs
 * (stored as images) answer 401 on their public address, so those come through the signed API download.
 */
export async function fetchHosted(url: string): Promise<Fetched | null> {
  let f = await getBytes(url, {}).catch(() => null);
  if (!f) {
    const { privateDownloadUrl } = await import('./cloudinary.js');
    const dl = privateDownloadUrl(url);
    if (dl) f = await getBytes(dl, {}).catch(() => null);
  }
  if (!f) return null;
  // A raw / octet-stream answer: the bytes say whether it is a PDF.
  const { isPdfBytes } = await import('./cloudinary.js');
  if (!visionMime(f.mime) && (isPdfBytes(f.bytes) || /\.pdf(\?|$)/i.test(url))) return { ...f, mime: 'application/pdf' };
  // Review 3: a photo through the signed download comes as octet-stream too: its first bytes say what it is.
  const b = f.bytes;
  if (!visionMime(f.mime) && b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ...f, mime: 'image/jpeg' };
  if (!visionMime(f.mime) && b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ...f, mime: 'image/png' };
  return f;
}

/** Attach a hosted photo to a sales receipt (by receipt number). */
export async function attachToReceipt(receiptNumber: string, url: string): Promise<{ ok: boolean; number?: string; error?: string }> {
  const raw = String(receiptNumber ?? '').trim();
  const ev = /^EV-\d{4}-\d+$/i.test(raw) ? raw.toUpperCase() : null;
  const n = ev ? ev : raw.replace(/\D/g, '');
  if (!n) return { ok: false, error: 'no receipt number' };
  if (!/^https:\/\//.test(url)) return { ok: false, error: 'the photo is not saved' };
  const r = await pool.query<{ number: string }>(
    `UPDATE finance_receipts SET attachments = CASE WHEN attachments @> jsonb_build_array($2::text) THEN attachments ELSE attachments || jsonb_build_array($2::text) END
      WHERE id = (SELECT id FROM finance_receipts WHERE ${ev ? 'event_id = $1' : 'number::text = $1'} ORDER BY id LIMIT 1)
      RETURNING number::text`, [n, url]);
  return r.rowCount ? { ok: true, number: r.rows[0]!.number } : { ok: false, error: `receipt ${n} not found` };
}

/** The photo just received, ready to show the AI (Sheikha and Shamma share this). */
/**
 * What the model can take: PDFs up to the 15 MB we download (review 12 Dec). Review 3: a photo goes as base64 and
 * the model refuses images over 5 MB of base64, i.e. about 3.7 MB of file (4.5 MB was refused every time).
 */
export const MAX_PHOTO_BYTES = 3_700_000;
export function fitsModel(mime: string, size: number): boolean {
  return size < (mime === 'application/pdf' ? MAX : MAX_PHOTO_BYTES);
}
export function imagesFor(saved: { fetched: Fetched | null } | null | undefined): Array<{ mime: string; data: string }> {
  const f = saved?.fetched;
  let vm = f ? visionMime(f.mime) : null;
  if (f && !vm && f.bytes.length > 4 && f.bytes[0] === 0x25 && f.bytes[1] === 0x50 && f.bytes[2] === 0x44 && f.bytes[3] === 0x46) vm = 'application/pdf';
  return f && vm && fitsModel(vm, f.bytes.length) ? [{ mime: vm, data: Buffer.from(f.bytes).toString('base64') }] : [];
}

/** The P-ref of a saved message's photo, e.g. "P12". */
export async function photoRef(waMessageId: string): Promise<string> {
  const r = await pool.query<{ id: string }>(`SELECT id::text FROM wa_media WHERE wa_message_id = $1`, [waMessageId]).catch(() => ({ rows: [] as { id: string }[] }));
  return r.rows[0] ? `P${r.rows[0].id}` : '';
}

/** attach_photo action: photo P-ref (or the sender's newest photo) → receipt. */
export async function attachPhotoAction(act: { receipt?: unknown; photo?: unknown }, senderLast9: string): Promise<{ ok: boolean; number?: string; error?: string }> {
  const ref = String(act?.photo ?? '').replace(/\D/g, '');
  const ph = await pool.query<{ url: string | null }>(
    ref ? `SELECT url FROM wa_media WHERE id = $1::bigint` : `SELECT url FROM wa_media WHERE right(phone,9) = $1 AND kind IN ('image','document') ORDER BY created_at DESC LIMIT 1`,
    [ref || senderLast9]).catch(() => ({ rows: [] as { url: string | null }[] }));
  return ph.rows[0]?.url ? attachToReceipt(String(act?.receipt ?? ''), ph.rows[0].url) : { ok: false, error: 'I could not find that photo saved' };
}

/** Recent photos list for an assistant's prompt (last 3 days). */
export async function recentPhotosText(): Promise<string> {
  const r = await pool.query<{ id: string; who: string; kind: string; caption: string | null; url: string | null; at: string }>(
    `SELECT m.id::text,
            CASE WHEN right(m.phone,9) = '564500777' THEN 'Marsha (company phone)'
                 WHEN EXISTS (SELECT 1 FROM team_members t WHERE t.access_level = 'owner' AND right(regexp_replace(COALESCE(t.phone,''),'\\D','','g'),9) = right(m.phone,9)) THEN 'Sheem'
                 ELSE 'customer ' || m.phone END AS who,
            m.kind, m.caption, m.url, to_char(m.created_at AT TIME ZONE 'Asia/Dubai','DD Mon HH24:MI') AS at
       FROM wa_media m WHERE m.created_at > now() - interval '3 days' AND m.kind IN ('image','document')
      ORDER BY m.created_at DESC LIMIT 15`).catch(() => ({ rows: [] as any[] }));
  if (!r.rows.length) return 'PHOTOS: none in the last 3 days.';
  return 'PHOTOS (newest first; use the P-ref with attach_photo):\n' + r.rows.map((p: any) =>
    `P${p.id} · ${p.at} · from ${p.who} · ${p.kind}${p.caption ? ` · caption "${p.caption}"` : ''}${p.url ? '' : ' · (could not be downloaded)'}`).join('\n');
}

/**
 * Owner, 7 Dec: photos for a supplier. `"latest"` (or true) = Marsha's photos from the last
 * 3 hours (oldest first, max 10, like send_photos); an array of P-refs = those photos, in that
 * order. Only hosted images (a file can't go as a photo). Never throws.
 */
export async function photoUrls(photos: unknown): Promise<{ urls: string[]; missing: string[] }> {
  try {
    if (photos === true || String(photos ?? '').trim().toLowerCase() === 'latest') {
      const r = await pool.query<{ url: string }>(`SELECT url FROM wa_media WHERE right(phone, 9) = '564500777' AND kind = 'image'
          AND url IS NOT NULL AND created_at > now() - interval '3 hours' ORDER BY created_at DESC LIMIT 10`);
      return { urls: r.rows.map((x) => x.url).reverse(), missing: [] };
    }
    const refs = (Array.isArray(photos) ? photos : typeof photos === 'string' ? photos.split(/[\s,]+/) : [])
      .map((p) => String(p ?? '').replace(/\D/g, '')).filter(Boolean);
    const ids = [...new Set(refs)].slice(0, 10);
    if (!ids.length) return { urls: [], missing: [] };
    const r = await pool.query<{ id: string; url: string }>(
      `SELECT id::text, url FROM wa_media WHERE id = ANY($1::bigint[]) AND kind = 'image' AND url IS NOT NULL`, [ids]);
    const byId = new Map(r.rows.map((x) => [x.id, x.url]));
    return { urls: ids.map((i) => byId.get(i)).filter((u): u is string => !!u), missing: ids.filter((i) => !byId.has(i)).map((i) => `P${i}`) };
  } catch (e) {
    console.error('[wa-media] photo lookup failed:', (e as Error).message);
    return { urls: [], missing: [] };
  }
}

/**
 * Owner, 11 Dec (expense receipts): the other photos of a burst (sent since the last answer, within 30 minutes),
 * downloaded again from their hosted copy so the AI sees every receipt, not only the last one.
 */
export async function burstImages(phone9: string, exceptMessageId: string, max: number): Promise<{ images: Array<{ mime: string; data: string }>; refs: string[] }> {
  if (max <= 0) return { images: [], refs: [] };
  const r = await pool.query<{ id: string; url: string }>(
    `SELECT id::text, url FROM wa_media WHERE right(phone,9) = $1 AND kind IN ('image','document') AND line = 'meta' AND url IS NOT NULL
        AND wa_message_id <> $2 AND created_at > now() - interval '30 minutes'
        AND created_at > COALESCE((SELECT max(created_at) FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND sent_by = 'agent'), now() - interval '1 day')
      ORDER BY created_at DESC LIMIT $3`, [phone9, exceptMessageId, max]);
  const images: Array<{ mime: string; data: string }> = [], refs: string[] = [];
  for (const p of r.rows.reverse()) {
    const f = await fetchHosted(p.url);
    const vm = f ? visionMime(f.mime) : null;
    if (f && vm && fitsModel(vm, f.bytes.length)) { images.push({ mime: vm, data: Buffer.from(f.bytes).toString('base64') }); refs.push(`P${p.id}`); }
  }
  return { images, refs };
}
