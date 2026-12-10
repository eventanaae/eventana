import { pool } from '../db/pool.js';

/**
 * Owner, 8 Dec: «إذا نحن نسأل معلومات نحتاجها للكاستمر اللي حاجزين، ترجع تسألها السؤال بعد ساعتين».
 * A booked customer who didn't answer our question (location, a detail, a yes/no) gets one gentle
 * reminder 2 hours later, with the question again. Daytime only (9 AM to 9 PM Dubai), once per question,
 * inside the 24-hour WhatsApp window. Switch: app_kv 'question_nudge_off' turns it off.
 */
export const NUDGE_OFF_KEY = 'question_nudge_off';
// Audit 11 Dec: the owner's rule is booking info only («معلومات نحتاجها»), never a repeated sales/add-on question.
const SALES_Q = /\d[\d,]*\s*(درهم|AED)|نضيف|تبين(ه|ها)? ن?ضيف|\badd\b|upgrade|ترقية/i;
const CLOSING = /استفسار ثاني|أي شي ثاني|اي شي ثاني|anything else|خبريني|let me know|تبين أأكد|أأكد لج الحجز|confirm (the|your) booking\?/i;

/** The question sentences of our message, at most two. */
export function questionsOf(body: string): string[] {
  const parts = String(body ?? '').split(/(?<=[?؟])/).map((x) => x.trim()).filter((x) => /[?؟]$/.test(x));
  return parts.map((q) => q.split(/(?<=[.!\n]|💕|🤍|🌸)\s*/).pop()!.trim()).filter((q) => q.length > 3 && !CLOSING.test(q) && !SALES_Q.test(q)).slice(-2);
}

export function nudgeText(questions: string[], arabic: boolean): string {
  const q = questions.join('\n');
  return arabic ? `تذكير بسيط يا قلبي 🤍 نتريى ردج عشان نرتب كل شي:\n${q}` : `Just a gentle reminder dear 🤍 we are waiting for your reply so we can arrange everything:\n${q}`;
}

let busy = false;
export async function sweepQuestionNudges(): Promise<void> {
  const now = new Date(Date.now() + 4 * 3600 * 1000);
  const h = now.getUTCHours();
  // Audit 11 Dec: customer messages start at 9:30 AM (owner's rule), not 9:00.
  if (h * 60 + now.getUTCMinutes() < 9 * 60 + 30 || h >= 21 || busy) return;
  busy = true;
  try {
    const off = await pool.query(`SELECT 1 FROM app_kv WHERE k = $1`, [NUDGE_OFF_KEY]).catch(() => ({ rowCount: 0 }));
    if (off.rowCount) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_question_nudges (out_id BIGINT PRIMARY KEY, phone TEXT NOT NULL, ok BOOLEAN, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    // Our last message on 0777 to each booked customer, a question, 2 to 16 hours old, nothing from her since,
    // and she wrote to us in the last 24 hours (so a normal message can still go).
    const r = await pool.query<{ id: string; phone: string; body: string; ar: boolean }>(`
      WITH last_out AS (
        SELECT DISTINCT ON (right(regexp_replace(phone,'\\D','','g'),9)) id, phone, body, created_at, right(regexp_replace(phone,'\\D','','g'),9) p9
          FROM whatsapp_messages WHERE direction = 'out' AND COALESCE(line,'0777') = '0777' AND created_at > now() - interval '17 hours'
            AND COALESCE(body,'') NOT IN ('', '[photo]')
          ORDER BY right(regexp_replace(phone,'\\D','','g'),9), created_at DESC, id DESC)
      SELECT o.id, o.phone, o.body,
             EXISTS (SELECT 1 FROM whatsapp_messages a WHERE right(regexp_replace(a.phone,'\\D','','g'),9) = o.p9 AND a.direction = 'in' AND a.created_at > now() - interval '3 days' AND a.body ~ '[\\u0621-\\u064A]') ar
        FROM last_out o
       WHERE o.created_at < now() - interval '2 hours' AND o.body ~ '[?؟]'
         AND COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(o.body,'') NOT ILIKE '%welcome to eventana%'
         AND COALESCE(o.body,'') NOT LIKE 'تذكير بسيط يا قلبي%' AND COALESCE(o.body,'') NOT ILIKE 'Just a gentle reminder dear%'
         AND NOT EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(regexp_replace(i.phone,'\\D','','g'),9) = o.p9 AND i.direction = 'in' AND i.created_at > o.created_at)
         AND EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(regexp_replace(i.phone,'\\D','','g'),9) = o.p9 AND i.direction = 'in' AND i.created_at > now() - interval '23 hours')
         AND EXISTS (SELECT 1 FROM events e JOIN customers c ON c.id = e.customer_id
                      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = o.p9 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = o.p9)
                        AND e.cancelled_at IS NULL AND COALESCE(e.phase,'') NOT IN ('Cancelled','Event Completed')
                        AND e.event_date >= (now() at time zone 'Asia/Dubai')::date)
         AND NOT EXISTS (SELECT 1 FROM ai_question_nudges n WHERE n.out_id = o.id)
       LIMIT 20`);
    if (!r.rows.length) return;
    const { isInternal } = await import('./sheikhaCustomer.js');
    const { sendFrom0777 } = await import('../integrations/d360.js');
    for (const m of r.rows) {
      if (await isInternal(m.phone)) continue;
      const qs = questionsOf(m.body);
      const claim = await pool.query(`INSERT INTO ai_question_nudges (out_id, phone) VALUES ($1,$2) ON CONFLICT (out_id) DO NOTHING`, [m.id, m.phone]);
      if (!claim.rowCount || !qs.length) continue;
      const text = nudgeText(qs, m.ar || /[\u0621-\u064A]/.test(m.body));
      const wrong = await (await import('./weekdayGuard.js')).weekdayMismatch(m.phone, text);
      if (wrong) continue;
      const s = await sendFrom0777(m.phone, text).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
      await pool.query(`UPDATE ai_question_nudges SET ok = $2 WHERE out_id = $1`, [m.id, s.ok]);
      if (s.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [m.phone, s.messageId ?? `nudge-${m.id}`, text]).catch(() => {});
      await new Promise((ok) => setTimeout(ok, 2500));
    }
  } finally { busy = false; }
}
