/**
 * Owner, 5 Dec («ليش واقف النشر اصلا ؟!»): the daily stories stopped for 4 days and nobody told her.
 * If no stories went up by 11:00 Dubai, she hears it at once on WhatsApp (not the 5:30 meeting), once a day.
 */
import { pool } from '../db/pool.js';

export async function sweepStoryWatch(): Promise<void> {
  const d = new Date(Date.now() + 4 * 3600 * 1000);
  if (d.getUTCHours() < 11 || d.getUTCHours() >= 21) return;
  const day = d.toISOString().slice(0, 10);
  if (day > '2026-12-31') return;
  const posted = await pool.query(`SELECT 1 FROM ai_runs WHERE job_key = 'mahra_stories_post' AND status = 'succeeded'
      AND (started_at AT TIME ZONE 'Asia/Dubai')::date = $1::date LIMIT 1`, [day]);
  if (posted.rows.length) return;
  const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`story_watch_${day}`]);
  if (!once.rowCount) return;
  const body = 'شمّا 🌸\n\nستوريات اليوم ما نزلت للحين ❗ قاعدين نشيك عليها ونرجعها.';
  try {
    const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
    const { OWNER_PHONE } = await import('./owner.js');
    const open24 = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = right($1, 9)
        AND created_at > now() - interval '23 hours' LIMIT 1`, [OWNER_PHONE]).catch(() => ({ rows: [] }));
    const r = open24.rows.length
      ? await sendWhatsAppText({ to: OWNER_PHONE, body, fromStaff: true })
      : await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', 'شمّا 🌸', 'ستوريات اليوم ما نزلت للحين ❗ قاعدين نشيك عليها ونرجعها.'], fromStaff: true });
    if (!r.ok) await pool.query(`DELETE FROM app_kv WHERE k = $1`, [`story_watch_${day}`]);
  } catch (e) {
    await pool.query(`DELETE FROM app_kv WHERE k = $1`, [`story_watch_${day}`]).catch(() => {});
    throw e;
  }
}
