/**
 * Owner, 11 Dec («ليش النوت شي وايد طويل؟ ليش تحط نوت على نوت بدال ما تقرأ النوت اللي طاف تمسح وتعدل؟»):
 * a new note never goes on top of the old one. The old note and the new information are rewritten into ONE
 * short, current note: the newest information wins, anything it replaces is dropped (old times, cancelled items).
 */
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { generateText } from '../integrations/anthropic.js';

export function joinNote(old: string, add: string): string {
  return [old.trim(), add.trim()].filter(Boolean).join(' · ');
}

export async function rewriteNote(old: string, add: string): Promise<string> {
  const o = old.trim(), a = add.trim();
  if (!o) return a.slice(0, 300);
  if (!a || o.toLowerCase().includes(a.toLowerCase())) return o;
  const out = await generateText({
    priority: 'normal', model: config.anthropic.shammaModel, maxTokens: 300, timeoutMs: 30000,
    system: 'You keep the setup team\'s note on one party booking. Rewrite the CURRENT NOTE and the NEW INFORMATION into ONE short, up-to-date note in plain English: only what the team must do or know on the day. The new information wins: drop anything it replaces (an old time, a cancelled item, a changed request). No history words («updated», «moved», dates of changes), no repeats. Short items joined with « · ». Max 220 characters. Answer with the note only.',
    prompt: `CURRENT NOTE: ${o}\nNEW INFORMATION: ${a}`,
  }).catch(() => null);
  const n = String(out ?? '').trim().replace(/^["«]|["»]$/g, '');
  return (n && n.length <= 400 ? n : joinNote(o, a)).slice(0, 400);
}

/** Merge new information into an event's team note (rewritten, not appended). */
export async function mergeTeamNote(eventId: string, add: string): Promise<string> {
  const r = await pool.query<{ team_note: string | null }>(`SELECT team_note FROM events WHERE id = $1`, [eventId]);
  const note = await rewriteNote(String(r.rows[0]?.team_note ?? ''), add);
  await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1`, [eventId, note || null]);
  return note;
}
