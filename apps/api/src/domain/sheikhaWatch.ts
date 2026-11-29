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
    + `Your pending task from Marsha: ${task}. Read that customer's chat and booking data (query_db), do the task now with your actions (for a booking: create_receipt with every field you have; anything only the customer can give, ask the CUSTOMER with message_customer plus a new watch_customer; ask Marsha only for company decisions), then tell Marsha in one or two lines what you did.`;
  await sheikhaReply({ phone: '971564500777', name: null, messageId: `wake-${Date.now()}`, text, timestamp: new Date() } as any);
}

/** Called for every customer message on 0777. */
export async function checkWatches(phone: string, customerText: string): Promise<void> {
  try {
    await ensure();
    // A watch stays open until the task is really done (receipt created closes it) or after 4 wake-ups,
    // so a customer who answers in several messages (age, then the pin) is not lost.
    await pool.query(`ALTER TABLE ai_customer_watch ADD COLUMN IF NOT EXISTS wakes INT NOT NULL DEFAULT 0`).catch(() => {});
    const r = await pool.query<{ id: string; task: string }>(
      `UPDATE ai_customer_watch SET wakes = wakes + 1, done_at = CASE WHEN wakes + 1 >= 4 THEN now() ELSE NULL END WHERE id IN (
         SELECT id FROM ai_customer_watch WHERE phone9 = $1 AND done_at IS NULL AND created_at > now() - interval '14 days' ORDER BY id DESC LIMIT 1)
       RETURNING id::text, task`, [p9(phone)]);
    for (const w of r.rows) await runFollowUp(phone, w.task, customerText);
  } catch (e) { console.error('[sheikha-watch] failed:', (e as Error).message); }
}

export async function closeWatches(phone: string): Promise<void> {
  await ensure();
  await pool.query(`UPDATE ai_customer_watch SET done_at = now(), result = 'receipt created' WHERE phone9 = $1 AND done_at IS NULL`, [p9(phone)]);
}
