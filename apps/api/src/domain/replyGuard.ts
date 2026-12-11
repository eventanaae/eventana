/**
 * Owner, 29 Nov: «الرد نفس الوقت». Safety net for Shamma (owner) and Sheikha (Marsha):
 * every 60 s, if the latest message from the owner or the company phone is 45 s – 90 min
 * old and nobody answered it (no agent message after it), answer it again (every 5 min, max 8).
 * Covers replies lost to a server restart or a failed AI call.
 */
import { pool } from '../db/pool.js';

let timer: NodeJS.Timeout | null = null;
let busy = false;

/**
 * Review 3: messages being answered right now (a #bill PDF read takes up to 90 s). The guard never answers one of
 * these a second time (it used to: two replies, every action twice, the bill line split between them).
 */
const answering = new Map<string, number>();
export function markAnswering(messageId: string): () => void {
  const k = String(messageId).replace(/-retry$/, '');
  answering.set(k, (answering.get(k) ?? 0) + 1);
  return () => { const n = (answering.get(k) ?? 1) - 1; if (n > 0) answering.set(k, n); else answering.delete(k); };
}
export const isAnswering = (messageId: string): boolean => answering.has(String(messageId).replace(/-retry$/, ''));

async function tick(): Promise<void> {
  if (busy) return; busy = true;
  try {
    const r = await pool.query<{ phone: string; wa_message_id: string; body: string; who: string }>(
      `WITH last_in AS (
         SELECT DISTINCT ON (right(phone,9)) phone, wa_message_id, body, created_at, right(phone,9) AS p9
           FROM whatsapp_messages WHERE direction = 'in' AND right(phone,9) IN ('564500777','566069616') AND COALESCE(body,'') <> '' AND COALESCE(line,'') <> '0777'
          ORDER BY right(phone,9), created_at DESC)
       SELECT l.phone, l.wa_message_id, l.body, CASE WHEN l.p9 = '566069616' THEN 'owner' ELSE 'marsha' END AS who
         FROM last_in l
        WHERE l.created_at BETWEEN now() - interval '90 minutes' AND now() - interval '45 seconds'
          AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = l.p9 AND o.direction = 'out' AND o.sent_by = 'agent' AND o.created_at > l.created_at)`);
    for (const m of r.rows) {
      if (isAnswering(m.wa_message_id)) continue;
      // Owner, 29 Nov: one try was not enough (the AI credit was out at that minute, so Marsha
      // never got an answer). Keep trying every 5 minutes, up to 8 times, until a reply goes out.
      const tries = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM app_kv WHERE k LIKE $1`, [`reply_retry_${m.wa_message_id}_%`]);
      if ((tries.rows[0]?.n ?? 0) >= 8) continue;
      const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`reply_retry_${m.wa_message_id}_${Math.floor(Date.now() / 300_000)}`]);
      if (!once.rowCount) continue;
      console.log(`[reply-guard] re-answering unanswered ${m.who} message`);
      const msg = { phone: m.phone, name: null, messageId: `${m.wa_message_id}-retry`, text: m.body, timestamp: new Date() } as any;
      // Review 12 Dec: a retried photo / PDF (an invoice with #bill) is shown again, never answered blind.
      let saved: { url: string | null; fetched: { bytes: Uint8Array; mime: string } | null } | null = null;
      const md = (await pool.query<{ media_id: string; kind: string; mime: string | null; caption: string | null; url: string | null }>(
        `SELECT media_id, kind, mime, caption, url FROM wa_media WHERE wa_message_id = $1 LIMIT 1`, [m.wa_message_id]).catch(() => ({ rows: [] as any[] }))).rows[0];
      if (md) {
        msg.media = { id: md.media_id, kind: md.kind, mime: md.mime, caption: md.caption };
        const { fetchHosted } = await import('../integrations/waMedia.js');
        saved = { url: md.url, fetched: md.url ? await fetchHosted(md.url).catch(() => null) : null };
      }
      // Review 3 Dec: one failing retry must not skip the other person's retry in the same tick.
      try {
        if (m.who === 'owner') { const { ownerInbound } = await import('./owner.js'); await ownerInbound(msg, saved); }
        else { const { sheikhaReply } = await import('./sheikha.js'); await sheikhaReply(msg, saved); }
      } catch (e) { console.error(`[reply-guard] ${m.who} retry failed:`, (e as Error).message); }
    }
  } catch (e) { console.error('[reply-guard] failed:', (e as Error).message); }
  finally { busy = false; }
}

export function startReplyGuard(): void {
  if (timer) return;
  timer = setInterval(() => { void tick(); }, 60_000);
  timer.unref();
}
