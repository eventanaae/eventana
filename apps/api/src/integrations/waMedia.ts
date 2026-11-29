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
    if (m.kind === 'image' || m.kind === 'document') {
      fetched = await fetchMedia(m.id, line);
      if (fetched) {
        const ext = (fetched.mime.split('/')[1] ?? 'bin').replace('jpeg', 'jpg');
        url = await uploadBytes(fetched.bytes, 'eventana/receipts', `wa-${msg.messageId.slice(-12)}.${ext}`, 25000);
      }
    }
    await pool.query(
      `INSERT INTO wa_media (wa_message_id, phone, line, kind, media_id, mime, caption, url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (wa_message_id) DO UPDATE SET url = COALESCE(EXCLUDED.url, wa_media.url)`,
      [msg.messageId, msg.phone, line, m.kind, m.id, fetched?.mime ?? m.mime, m.caption, url]);
    return { url, fetched };
  } catch (e) {
    console.error('[wa-media] save failed:', (e as Error).message);
    return null;
  }
}

/** Images Claude can read directly. */
export function visionMime(mime: string | null | undefined): string | null {
  const t = String(mime ?? '').toLowerCase();
  return ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(t) ? t : null;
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
