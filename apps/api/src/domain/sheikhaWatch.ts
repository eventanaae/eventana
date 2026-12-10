/**
 * Sheikha's pending follow-ups (owner's master prompt §10–12: "monitor the conversation
 * and complete the document once they respond"). Marsha says "once she replies, do X";
 * Sheikha stores a watch; when that customer writes on 0777, Sheikha is woken with the
 * customer's message and her task, does it, and reports to Marsha.
 */
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_watch (
    id BIGSERIAL PRIMARY KEY, phone9 TEXT NOT NULL, task TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), done_at TIMESTAMPTZ, result TEXT)`);
  ready = true;
}
const p9 = (p: string) => String(p ?? '').replace(/\D/g, '').slice(-9);

export async function addWatch(phone: string, task: string): Promise<void> {
  await ensure();
  if (p9(phone).length !== 9) return;
  await pool.query(`INSERT INTO ai_customer_watch (phone9, task) VALUES ($1,$2)`, [p9(phone), task.slice(0, 1000)]);
}

/** Run Sheikha on a pending task now, with the customer's latest words. */
export async function runFollowUp(phone: string, task: string, customerText: string): Promise<void> {
  const { sheikhaReply } = await import('./sheikha.js');
  const text = `[SYSTEM WAKE-UP, not from Marsha] The customer +${String(phone).replace(/\D/g, '')} just wrote on 0777: «${customerText.slice(0, 800)}». `
    + `Your pending task from Marsha: ${task}. Read that customer's chat and booking data (query_db), do the task now with your actions (for a booking: create_receipt with every field you have; anything only the customer can give, ask the CUSTOMER with message_customer plus a new watch_customer; ask Marsha only for company decisions), then tell Marsha in one or two lines what you did. `
    + `Owner, 7 Dec: message Marsha ONLY when the customer gave what was asked (and you saved it) or said something important (a change, a complaint, a cancellation, a question only Marsha can answer). If she only acknowledged or did not send it yet, do nothing and send Marsha nothing.`;
  await sheikhaReply({ phone: '971564500777', name: null, messageId: `wake-${Date.now()}`, text, timestamp: new Date() } as any);
}

/** Phones whose wake-up is running right now: one wake at a time per customer. */
const running = new Set<string>();
const BURST_MS = 25_000;

/**
 * Called for every customer message on 0777.
 * Owner, 2 Dec («شيخة قاعد تكتب ردين للكاستمر»): a customer often answers in a burst
 * (a word, the pin, "Villa 17"). Each message used to wake Sheikha on its own, so two wakes
 * ran side by side and both messaged the customer. Now: wait for the burst to finish, only the
 * LAST message wakes her (with every message of the burst), one wake per customer at a time,
 * and none if Sheikha already wrote to the customer after that message.
 */
export async function checkWatches(phone: string, customerText: string, messageId?: string): Promise<void> {
  const key = p9(phone);
  try {
    await ensure();
    await pool.query(`ALTER TABLE ai_customer_watch ADD COLUMN IF NOT EXISTS wakes INT NOT NULL DEFAULT 0`).catch(() => {});
    const open = await pool.query(`SELECT 1 FROM ai_customer_watch WHERE phone9 = $1 AND done_at IS NULL AND created_at > now() - interval '14 days' LIMIT 1`, [key]);
    if (!open.rowCount) return;

    await new Promise((ok) => setTimeout(ok, BURST_MS));
    const me = messageId
      ? (await pool.query<{ at: Date }>(`SELECT created_at AS at FROM whatsapp_messages WHERE wa_message_id = $1`, [messageId])).rows[0]?.at
      : undefined;
    if (me) {
      // A newer message from this customer: that one wakes Sheikha (and sees this one too).
      const newer = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND created_at > $2 LIMIT 1`, [key, me]);
      if (newer.rowCount) return;
      // Someone already wrote to the customer after this message (Sheikha or the team): nothing to do.
      const answered = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > $2 LIMIT 1`, [key, me]);
      if (answered.rowCount) return;
    }
    // Owner, 10 Dec: Marsha or the team is in this chat right now (wrote in the last 15 minutes): Sheikha stays out.
    const teamNow = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND sent_by = 'staff' AND created_at > now() - interval '15 minutes' LIMIT 1`, [key]).catch(() => ({ rowCount: 0 }));
    if (teamNow.rowCount) return;
    if (running.has(key)) return;
    running.add(key);
    try {
      // Every customer message since our last message to them = the whole burst, oldest first.
      const burst = await pool.query<{ body: string }>(
        `SELECT body FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND COALESCE(body,'') <> ''
            AND created_at > COALESCE((SELECT max(created_at) FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out'), now() - interval '1 day')
          ORDER BY created_at LIMIT 10`, [key]);
      const words = burst.rows.length ? burst.rows.map((m) => m.body).join(' / ') : customerText;
      // Owner, 7 Dec: «ما له داعي تطرش لنا أبديت إلا لما تطرش الكاستمر اللوكيشن أو شي مهم». A plain
      // "hello ok sure" is not an answer: keep waiting, don't wake Sheikha, don't use up a wake-up.
      if (isAckOnly(words)) return;
      // A watch stays open until the task is really done (receipt created closes it) or after 4 wake-ups,
      // so a customer who answers in several messages (age, then the pin) is not lost.
      const r = await pool.query<{ id: string; task: string }>(
        `UPDATE ai_customer_watch SET wakes = wakes + 1, done_at = CASE WHEN wakes + 1 >= 4 THEN now() ELSE NULL END WHERE id IN (
           SELECT id FROM ai_customer_watch WHERE phone9 = $1 AND done_at IS NULL AND created_at > now() - interval '14 days' ORDER BY id DESC LIMIT 1)
         RETURNING id::text, task`, [key]);
      for (const w of r.rows) {
        // Review 3 Dec: if the wake-up fails, give the customer's turn back (the watch closes after 4 wakes).
        try { await runFollowUp(phone, w.task, words); }
        catch (e) {
          await pool.query(`UPDATE ai_customer_watch SET wakes = GREATEST(wakes - 1, 0), done_at = NULL WHERE id = $1`, [w.id]).catch(() => {});
          throw e;
        }
      }
    } finally { running.delete(key); }
  } catch (e) { console.error('[sheikha-watch] failed:', (e as Error).message); }
}

const ACK = new Set(['hello', 'hi', 'hey', 'ok', 'okay', 'k', 'sure', 'yes', 'yeah', 'yep', 'noted', 'thanks', 'thank', 'you', 'thx', 'will', 'do', 'fine', 'alright', 'dear', 'good', 'morning', 'evening',
  'هلا', 'هلا والله', 'مرحبا', 'اوكي', 'أوكي', 'اوك', 'تمام', 'زين', 'حاضر', 'اكيد', 'أكيد', 'ان', 'إن', 'شاء', 'الله', 'انشالله', 'إنشالله', 'شكرا', 'شكراً', 'مشكورة', 'مشكورين', 'يعطيج', 'العافية', 'ايه', 'إيه', 'اي', 'نعم', 'طيب', 'وعليكم', 'السلام']);
/** True when the customer's words are only a greeting / acknowledgement (no pin, photo, file or real content). */
export function isAckOnly(words: string): boolean {
  const t = String(words ?? '').toLowerCase();
  if (!t.trim() || /maps\.google|📍|location|\[photo\]|\[video\]|\[file|voice note|https?:\/\//i.test(t)) return false;
  const tokens = t.replace(/[\p{P}\p{S}\p{Emoji_Presentation}]/gu, ' ').split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.length <= 8 && tokens.every((w) => ACK.has(w));
}

export async function closeWatches(phone: string): Promise<void> {
  await ensure();
  await pool.query(`UPDATE ai_customer_watch SET done_at = now(), result = 'receipt created' WHERE phone9 = $1 AND done_at IS NULL`, [p9(phone)]);
}
