import { pool } from '../db/pool.js';

/**
 * Night sweep, 8 Dec: the owner's alerts (Shamma's good-morning, story watch, task results,
 * campaign/video approvals, the AI-credit alert, birthday reminders) go out from the Meta API
 * line (4077), not from 0777. WhatsApp only lets a plain text through when the owner wrote to
 * THAT line in the last 24 hours; otherwise Meta accepts the send (ok + message id) and fails it
 * a moment later with 131047, so the code thinks it was delivered and never tries the template.
 *
 * Most of these sends checked "did the owner write to us at all", which is true almost every day
 * because she chats on 0777 — so the 4077 text was chosen and silently dropped (Render logs,
 * 7–8 Dec: «[wa-delivery] FAILED … (#131047) Re-engagement message» on the 09:00 good-morning).
 *
 * The one rule, in one place: the window that matters is the 4077 line's (any message whose
 * `line` is not '0777'), and 23 hours leaves an hour of margin.
 */
export const OWNER_P9 = '566069616';

export const OWNER_WINDOW_SQL = `SELECT 1 FROM whatsapp_messages
   WHERE direction = 'in' AND right(phone, 9) = $1 AND COALESCE(line, '') <> '0777'
     AND created_at > now() - interval '23 hours' LIMIT 1`;

/** True when a plain WhatsApp text from the 4077 line can still reach this phone (default: the owner). */
export async function mainLineWindowOpen(phone: string = OWNER_P9): Promise<boolean> {
  const p9 = String(phone ?? '').replace(/\D/g, '').slice(-9);
  if (!p9) return false;
  const r = await pool.query(OWNER_WINDOW_SQL, [p9]).catch(() => ({ rows: [] as unknown[] }));
  return r.rows.length > 0;
}
