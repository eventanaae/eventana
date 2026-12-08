/**
 * The owner's yearly reminders (owner, 28–29 Nov: «كل عيد ميلاد ذكريني قبلها بثلاث أيام ونفس اليوم»).
 * Every day after 10:00 Dubai, Shamma reminds her on WhatsApp 3 days before and on the day.
 * She asked for these herself, so they go on WhatsApp; if WhatsApp fails they go to the meeting.
 */
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_owner_reminders (
    id BIGSERIAL PRIMARY KEY, month INT NOT NULL, day INT NOT NULL, text TEXT NOT NULL,
    days_before INT[] NOT NULL DEFAULT '{3,0}', active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (month, day, text))`);
  ready = true;
}

export async function addYearlyReminder(month: number, day: number, text: string): Promise<void> {
  await ensure();
  await pool.query(`INSERT INTO ai_owner_reminders (month, day, text) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [month, day, text.slice(0, 300)]);
}

export async function listReminders(): Promise<Array<{ month: number; day: number; text: string }>> {
  await ensure();
  return (await pool.query(`SELECT month, day, text FROM ai_owner_reminders WHERE active ORDER BY month, day`)).rows as any;
}

export async function sweepOwnerReminders(): Promise<void> {
  try {
    await ensure();
    const { rows: t } = await pool.query<{ hr: number }>(`SELECT extract(hour from now() AT TIME ZONE 'Asia/Dubai')::int AS hr`);
    if ((t[0]?.hr ?? 0) < 10 || (t[0]?.hr ?? 0) >= 22) return;
    const due = await pool.query<{ id: string; text: string; before: number }>(
      `SELECT r.id::text, r.text, b AS before FROM ai_owner_reminders r, unnest(r.days_before) b
        WHERE r.active AND extract(month from ((now() AT TIME ZONE 'Asia/Dubai')::date + b)) = r.month
          AND extract(day from ((now() AT TIME ZONE 'Asia/Dubai')::date + b)) = r.day`);
    for (const r of due.rows) {
      const key = `owner_rem_${r.id}_${r.before}_${new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10)}`;
      const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [key]);
      if (!once.rowCount) continue;
      const body = r.before === 0 ? `تذكير: اليوم ${r.text} 🎂` : `تذكير: بعد ${r.before} أيام ${r.text} 🎂`;
      const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
      // Night sweep 8 Dec: outside the 4077 24-hour window a text is dropped (131047); the staff template gets through.
      const { mainLineWindowOpen } = await import('./ownerWindow.js');
      const res = (await mainLineWindowOpen('971566069616'))
        ? await sendWhatsAppText({ to: '971566069616', body, fromStaff: true })
        : await sendWhatsAppTemplate({ to: '971566069616', name: 'staff_notify', language: 'en', params: ['شيم', 'تذكير 🎂', body], fromStaff: true });
      if (res.ok) { const { recordOutboundMessage } = await import('./whatsappLeads.js'); await recordOutboundMessage({ phone: '971566069616', body, messageId: res.messageId ?? null, sentBy: 'agent' }).catch(() => {}); }
      else { const { queueOwnerDigest } = await import('./ownerTasks.js'); await queueOwnerDigest('تذكير', body).catch(() => {}); }
    }
  } catch (e) { console.error('[owner-reminders] failed:', (e as Error).message); }
}
