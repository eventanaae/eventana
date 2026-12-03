/**
 * Owner task 15: customers waiting on a reply. Every 2 hours (10:00–22:00 Dubai) Sheikha
 * tells Marsha who wrote on 0777 more than 30 minutes ago and got no answer yet (team,
 * suppliers and part-timers excluded). Each waiting message is reported once.
 */
import { pool } from '../db/pool.js';

export async function waitingCustomers(): Promise<Array<{ phone: string; name: string | null; last: string; at: string; mins: number; msgId: string }>> {
  const r = await pool.query<{ phone: string; name: string | null; last: string; at: string; mins: number; msg_id: string }>(`
    WITH m AS (
      SELECT phone, direction, body, created_at, wa_message_id,
             row_number() OVER (PARTITION BY phone ORDER BY created_at DESC) rn
        FROM whatsapp_messages WHERE line = '0777' AND created_at > now() - interval '3 days')
    SELECT m.phone, (SELECT c.name FROM customers c WHERE right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = right(m.phone,9) LIMIT 1) AS name,
           left(regexp_replace(COALESCE(m.body,''),'\\s+',' ','g'), 90) AS last,
           to_char(m.created_at AT TIME ZONE 'Asia/Dubai','Dy HH24:MI') AS at,
           (extract(epoch FROM now() - m.created_at) / 60)::int AS mins, m.wa_message_id AS msg_id
      FROM m WHERE m.rn = 1 AND m.direction = 'in' AND m.created_at < now() - interval '30 minutes'
       -- Owner, 2 Dec: before 2 Dec 13:00 Dubai, customer messages were saved with their (late) arrival time, so they
       -- looked newer than Marsha's replies. Only messages saved with the customer's real send time count.
       AND m.created_at >= TIMESTAMPTZ '2026-12-02 09:00:00+00'
     ORDER BY m.created_at`);
  const { isInternal } = await import('./sheikhaCustomer.js');
  const out = [];
  for (const x of r.rows) {
    if (await isInternal(x.phone).catch(() => false)) continue;
    // "ok / thanks / 👍" needs no answer.
    if (/^(ok|okay|okey|thanks|thank you|thx|👍|🙏|❤️|تمام|اوك|شكرا|مشكورة?|ok thanks)[.! ]*$/i.test(x.last.trim())) continue;
    out.push({ phone: x.phone, name: x.name, last: x.last, at: x.at, mins: x.mins, msgId: x.msg_id });
  }
  return out;
}

export async function sweepWaitingCustomers(): Promise<number> {
  const now = new Date(Date.now() + 4 * 3600 * 1000);
  const h = now.getUTCHours();
  // Owner, 30 Nov: too many messages to Marsha. Twice a day (11:00 and 17:00), short.
  if (h !== 11 && h !== 17) return 0;
  // Review 3 Dec: nothing proactive on Marsha's day off (owner rule).
  if ((await (await import('./staffDays.js')).marshaOff()).off) return 0;
  const slot = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`waiting_customers_${now.toISOString().slice(0, 13)}`]);
  if (!slot.rowCount) return 0;
  const list = await waitingCustomers();
  const fresh = [];
  for (const w of list) {
    const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`waiting_reported_${w.msgId}`]);
    if (once.rowCount) fresh.push(w);
  }
  if (!fresh.length) return 0;
  const wait = (m: number) => (m >= 120 ? `${Math.round(m / 60)}h` : `${m} min`);
  const cut = (t: string) => { const a = Array.from(t); return a.length > 35 ? a.slice(0, 34).join('') + '…' : t; };
  const { tapNumber } = await import('./sheikha.js');
  // Owner, 2 Dec: numbers as +971 5X XXX XXXX so Marsha can tap them.
  const lines = fresh.slice(0, 4).map((w) => `• ${w.name ? w.name + ' ' : ''}${tapNumber(w.phone)} (${wait(w.mins)}): "${cut(w.last || 'photo / voice')}"`);
  if (fresh.length > 4) lines.push(`• +${fresh.length - 4} more`);
  const text = `⏳ ${fresh.length} waiting on 0777:\n${lines.join('\n')}\nShall I reply for you? 🌸`;
  const { sendBrief } = await import('./sheikha.js');
  await sendBrief(text, 'Customers waiting ⏳');
  return fresh.length;
}
