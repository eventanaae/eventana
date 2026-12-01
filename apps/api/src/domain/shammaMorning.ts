import { pool } from '../db/pool.js';

/**
 * Owner, 30 Nov: «وين شما ماصبحت علي اليوم». Every morning at 09:00 Dubai, Shamma sends Sheem one
 * short good-morning on WhatsApp: today's and tomorrow's parties, yesterday's new bookings, the one
 * thing that needs attention today, and how many questions wait for her. Plain data, no AI, so it
 * always arrives. Once a day.
 */
const ar = (n: number) => String(n);

export async function shammaMorningText(): Promise<string> {
  const one = async <T>(sql: string): Promise<T> => ((await pool.query(sql).catch(() => ({ rows: [{}] }))).rows[0] ?? {}) as T;
  const D = `(now() AT TIME ZONE 'Asia/Dubai')::date`;
  const ev = await one<{ today: number; tomorrow: number; today_em: string | null }>(`
    SELECT count(*) FILTER (WHERE event_date = ${D})::int today,
           count(*) FILTER (WHERE event_date = ${D} + 1)::int tomorrow,
           string_agg(DISTINCT emirate, '، ') FILTER (WHERE event_date = ${D}) today_em
      FROM events WHERE cancelled_at IS NULL AND event_date BETWEEN ${D} AND ${D} + 1`);
  const bk = await one<{ n: number; aed: number }>(`
    SELECT count(*)::int n, COALESCE(round(sum(total_fils) / 100.0), 0)::int aed FROM orders
     WHERE status IN ('paid', 'partially_refunded', 'processing')
       AND (created_at AT TIME ZONE 'Asia/Dubai')::date = ${D} - 1`);
  // Audit E14: the sales funnel in one line — new chats yesterday, and yesterday's bookings above.
  const chats = await one<{ n: number }>(`SELECT count(DISTINCT right(phone, 9))::int n FROM whatsapp_messages
     WHERE line = '0777' AND direction = 'in' AND (created_at AT TIME ZONE 'Asia/Dubai')::date = ${D} - 1`);
  const crew = await one<{ n: number }>(`
    SELECT count(*)::int n FROM events e WHERE e.cancelled_at IS NULL AND e.event_date BETWEEN ${D} AND ${D} + 2
       AND NOT EXISTS (SELECT 1 FROM event_staff s WHERE s.event_id = e.id)`);
  const { openOwnerAsks } = await import('./ownerUpdate.js');
  const asks = (await openOwnerAsks().catch(() => [])).length;
  const lines = [
    '☀️ صباح الخير شيم',
    '',
    `🎉 حفلات اليوم: ${ar(ev.today ?? 0)}${ev.today && ev.today_em ? ` (${ev.today_em})` : ''} · باجر: ${ar(ev.tomorrow ?? 0)}`,
    `💬 زباين كلمونا أمس: ${ar(chats.n ?? 0)}`,
    `📥 حجوزات أمس: ${ar(bk.n ?? 0)}${bk.n ? ` (${Number(bk.aed).toLocaleString('en-US')} درهم)` : ''}`,
  ];
  if (crew.n) lines.push(`⚠️ ${ar(crew.n)} حفلة خلال يومين ما عليها فريق، مارشا تعرف`);
  if (asks) lines.push('', `❓ عندج ${ar(asks)} أسئلة تنتظر ردج، اكتبي «شو تحتاجون» وأطرشها لج`);
  return lines.join('\n');
}

export async function sweepShammaMorning(): Promise<void> {
  const now = new Date(Date.now() + 4 * 3600 * 1000);
  // 9:00, or as soon as the system is back if it was down at 9 (1 Dec outage) — but never after noon.
  if (now.getUTCHours() < 9 || now.getUTCHours() >= 12) return;
  const day = now.toISOString().slice(0, 10);
  const mark = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`shamma_morning_${day}`]);
  if (!mark.rowCount) return;
  const text = await shammaMorningText();
  const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  const { OWNER_PHONE } = await import('./owner.js');
  const open24 = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = '566069616'
      AND created_at > now() - interval '23 hours' LIMIT 1`).catch(() => ({ rows: [] as unknown[] }));
  const r = open24.rows.length
    ? await sendWhatsAppText({ to: OWNER_PHONE, body: text, fromStaff: true })
    : await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', '☀️ صباح الخير', text.split('\n').slice(2).filter(Boolean).join(' • ')], fromStaff: true });
  if (r.ok) {
    const { recordOutboundMessage } = await import('./whatsappLeads.js');
    await recordOutboundMessage({ phone: OWNER_PHONE, body: text, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
  } else console.error('[shamma-morning] send failed:', r.error);
}
