/**
 * Owner, 29 Nov: «هل تعلمت شيخة من المحادثات مال ست شهور؟». Build Sheikha's playbook from
 * every 0777/4077 customer chat since June: style of the owner and Marsha, FAQs, objections and
 * how they were handled, what led to bookings and what lost them. No names or numbers kept.
 * Runs in the background (POST /api/team/playbook/build); progress in settings.sheikha_playbook_status.
 */
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { generateText } from '../integrations/anthropic.js';

const INTERNAL = ['564500777', '566069616'];
let running = false;

async function setSetting(key: string, value: unknown): Promise<void> {
  await pool.query(`INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, 'ai-team')
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'ai-team'`, [key, JSON.stringify(value)]);
}

const scrub = (t: string) => t.replace(/(?:\+?971|0)?\s*5\d(?:[\s-]?\d){7}/g, '[phone]').replace(/\S+@\S+\.\S+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]');

export async function buildPlaybook(): Promise<void> {
  if (running) return; running = true;
  try {
    const chats = await pool.query<{ p9: string; booked: boolean; n: number }>(
      `SELECT x.p9, x.n, EXISTS (SELECT 1 FROM customers c JOIN orders o ON o.customer_id = c.id
                 WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = x.p9 AND o.status IN ('paid','confirmed')) AS booked
         FROM (SELECT right(phone,9) AS p9, count(*)::int AS n FROM whatsapp_messages
                WHERE COALESCE(body,'') <> '' AND right(phone,9) <> ALL($1)
                GROUP BY 1 HAVING count(*) FILTER (WHERE direction='in') >= 2 AND count(*) FILTER (WHERE direction='out') >= 2) x
        ORDER BY booked DESC, n DESC LIMIT 400`, [INTERNAL]);
    const notes: string[] = [];
    const batch: string[] = [];
    let done = 0;
    const flush = async () => {
      if (!batch.length) return;
      const out = await generateText({
      priority: 'low',
        system: 'You analyse real WhatsApp sales chats of Eventana (kids party company, UAE) to train its customer-service assistant. "Eventana" lines are the owner or Marsha. Extract ONLY reusable patterns, never names, phones or private details. Output concise bullet notes under these headings: STYLE (greetings, tone, emojis, Arabic/English phrasing actually used, with short example lines), FAQ (question → how Eventana answered), OBJECTIONS (objection → the answer that worked), INFO ASKED (what they ask and in which order), CLOSING (how bookings were closed, payment links, receipts), LOST (why chats did not book), MISTAKES TO AVOID.',
        prompt: batch.join('\n\n=====\n\n').slice(0, 60000), maxTokens: 2500, timeoutMs: 240000,
      }).catch(() => null);
      if (out) notes.push(out);
      batch.length = 0;
    };
    let size = 0;
    for (const c of chats.rows) {
      const m = await pool.query<{ direction: string; body: string }>(
        `SELECT direction, body FROM whatsapp_messages WHERE right(phone,9) = $1 AND COALESCE(body,'') <> '' ORDER BY created_at LIMIT 60`, [c.p9]);
      const t = `[${c.booked ? 'BOOKED' : 'NOT BOOKED'}]\n` + m.rows.map((x) => `${x.direction === 'in' ? 'Customer' : 'Eventana'}: ${scrub(x.body).slice(0, 500)}`).join('\n');
      batch.push(t); size += t.length; done++;
      if (size > 50000) { await flush(); size = 0; await setSetting('sheikha_playbook_status', { stage: 'reading', chats: done, of: chats.rows.length }); }
    }
    await flush();
    await setSetting('sheikha_playbook_status', { stage: 'merging', chats: done, notes: notes.length });
    const final = await generateText({
      priority: 'low',
      system: 'Merge these analysis notes into ONE practical playbook for Eventana\'s WhatsApp sales assistant Sheikha. Keep it under 2,500 words, in English with the real Arabic and English example phrases kept as they were used. Headings: 1 Style and voice (with example lines), 2 How a good chat flows (step by step), 3 FAQ with the right answers (mark prices as "check the system, may have changed"), 4 Objections and what works, 5 What to ask and when, 6 Closing the booking, 7 Why customers did not book, 8 Mistakes to avoid. No customer names or numbers.',
      prompt: notes.join('\n\n----\n\n').slice(0, 150000), maxTokens: 6000, timeoutMs: 300000,
    }).catch(() => null);
    if (final) {
      await setSetting('sheikha_playbook', final);
      await setSetting('sheikha_playbook_status', { stage: 'done', chats: done, notes: notes.length, at: new Date().toISOString() });
    } else await setSetting('sheikha_playbook_status', { stage: 'failed_merge', chats: done, notes: notes.length });
  } catch (e) {
    console.error('[playbook] failed:', (e as Error).message);
    await setSetting('sheikha_playbook_status', { stage: 'failed', error: (e as Error).message.slice(0, 200) }).catch(() => {});
  } finally { running = false; }
}
void config;
