/**
 * Owner, 7 Dec: «سوي هاندل لكل كونفرزيشن وكلميهم أنت من نفسك بما إنك تعرفين الريكوايرمنت».
 * Marsha, 7 Dec 00:51: «handle the conversations till the end and let me know the final price without bothering me».
 *
 * When a supplier Sheikha contacted writes back, Sheikha answers on the same line from Marsha's brief
 * (machine details, parts, questions to ask), collects price / availability / lead time, and never
 * confirms an order or a payment. Anything she cannot answer from the brief goes into the 4 PM update
 * instead of interrupting Marsha. At 16:00 Dubai one update per day lists every supplier: quote or status.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';

const digits = (p: string) => String(p ?? '').replace(/\D/g, '');

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS brief TEXT`).catch(() => {});
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS line TEXT`).catch(() => {});
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_supplier_notes (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, name TEXT, kind TEXT NOT NULL, text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  ready = true;
}

export async function supplierAutoOn(): Promise<boolean> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'supplier_auto'`).catch(() => ({ rows: [] as { v: string }[] }));
  return (r.rows[0]?.v ?? 'on') !== 'off';
}

/** Store Marsha's full brief on every supplier whose request matches (by phone list or need text). */
export async function setBrief(brief: string, opts: { phones?: string[]; needLike?: string }): Promise<number> {
  await ensure();
  if (opts.phones?.length) {
    const r = await pool.query(`UPDATE ai_suppliers SET brief = $1 WHERE right(phone, 9) = ANY($2::text[])`, [brief, opts.phones.map((p) => digits(p).slice(-9))]);
    return r.rowCount ?? 0;
  }
  if (opts.needLike) {
    const r = await pool.query(`UPDATE ai_suppliers SET brief = $1 WHERE need ILIKE $2`, [brief, `%${opts.needLike}%`]);
    return r.rowCount ?? 0;
  }
  return 0;
}

async function thread(phone: string): Promise<string> {
  const r = await pool.query<{ direction: string; body: string | null; at: string }>(
    `SELECT direction, body, to_char(created_at AT TIME ZONE 'Asia/Dubai', 'DD Mon HH24:MI') AS at FROM whatsapp_messages
      WHERE right(phone, 9) = right($1, 9) AND created_at > now() - interval '21 days' ORDER BY created_at LIMIT 80`, [digits(phone)]);
  return r.rows.map((m) => `[${m.at}] ${m.direction === 'in' ? 'SUPPLIER' : 'EVENTANA'}: ${String(m.body ?? '').slice(0, 800)}`).join('\n');
}

export type SupplierTurn = { reply: string; ask_marsha: string; price: string; availability: string; lead_time: string; status: string };

export async function decideSupplierReply(name: string, need: string, brief: string, chat: string): Promise<SupplierTurn | null> {
  const { generateWithTools } = await import('../integrations/anthropic.js');
  const system = [
    'You are Sheikha from Eventana Events (a kids party company in the UAE), talking to a supplier on WhatsApp about a purchase request.',
    'Marsha (operations manager) gave you the brief below and asked you to handle the conversation to the end and only report the result. The owner confirmed this.',
    'RULES:',
    '- Answer the supplier\'s questions using ONLY facts in the brief (machine model, size, power, parts, photos already sent, what we want to know). Never invent a model, size, quantity, budget or address.',
    '- If they ask something the brief does not answer (our exact address, a budget, a quantity not given, a decision), say politely you will confirm and get back to them, and put the exact question in ask_marsha.',
    '- If they ask for our location: say we are in the UAE and ask whether they deliver or where their shop is; do not give an address unless the brief has one.',
    '- Your goal: price (incl. VAT), availability/stock, how soon (lead time), warranty if relevant. Ask for whatever is still missing, one short message.',
    '- Never confirm an order, never agree to pay, never send money details. If they push to order, say Marsha will confirm.',
    '- Do not reply to automatic greetings/bot messages with more than one short line; if their message needs no answer (just "ok", "thanks", a bot welcome that already got an answer), leave reply empty.',
    '- English unless they write Arabic. Short, polite, WhatsApp style, signed nothing. Never mention other suppliers or their prices.',
    '',
    `<<DYNAMIC>>`,
    `SUPPLIER: ${name}`,
    `REQUEST (short): ${need}`,
    'MARSHA\'S BRIEF:', brief || '(no full brief stored: answer only from the short request and ask Marsha for anything else)',
    '',
    'THE CHAT SO FAR (oldest first):', chat,
  ].join('\n');
  const out = await generateWithTools({
    priority: 'essential', system, prompt: 'Decide your next message to this supplier now.', maxTokens: 1200, maxSteps: 2,
    model: config.anthropic.assistantModel, tools: [], runTool: async () => '',
    finalTool: { name: 'supplier_turn', description: 'Your reply to the supplier and what you learned.',
      input_schema: { type: 'object', properties: {
        reply: { type: 'string', description: 'The WhatsApp message to send now, or empty if none is needed.' },
        ask_marsha: { type: 'string', description: 'A question only Marsha can answer, else empty.' },
        price: { type: 'string', description: 'Price they quoted so far (with currency, VAT note), else empty.' },
        availability: { type: 'string', description: 'In stock / not available / compatible alternative, else empty.' },
        lead_time: { type: 'string', description: 'How soon, else empty.' },
        status: { type: 'string', enum: ['waiting_reply', 'quoted', 'not_available', 'needs_marsha', 'no_answer_needed'] },
      }, required: ['reply', 'ask_marsha', 'price', 'availability', 'lead_time', 'status'] } },
  });
  if (!out) return null;
  try { const j = JSON.parse(out); return { reply: String(j.reply ?? '').trim(), ask_marsha: String(j.ask_marsha ?? '').trim(), price: String(j.price ?? '').trim(),
    availability: String(j.availability ?? '').trim(), lead_time: String(j.lead_time ?? '').trim(), status: String(j.status ?? 'waiting_reply') }; }
  catch { return null; }
}

const busy = new Set<string>();
/** A supplier wrote: answer them (same line), remember the quote. Never throws. Waits ~20 s for a burst. */
export async function handleSupplierMessage(phone: string, name: string): Promise<void> {
  const k = digits(phone).slice(-9);
  if (busy.has(k)) return;
  busy.add(k);
  try {
    if (!(await supplierAutoOn())) return;
    await ensure();
    await new Promise((ok) => setTimeout(ok, 20000));
    const s = await pool.query<{ phone: string; need: string; brief: string | null; line: string | null }>(
      `SELECT phone, need, brief, line FROM ai_suppliers WHERE right(phone, 9) = $1 LIMIT 1`, [k]);
    const row = s.rows[0];
    if (!row) return;
    // Suppliers sent later from the queue share the brief of the same request.
    const brief = row.brief ?? (await pool.query<{ brief: string }>(`SELECT brief FROM ai_suppliers WHERE need = $1 AND brief IS NOT NULL LIMIT 1`, [row.need])).rows[0]?.brief ?? '';
    // Owner, 7 Dec: «نحن أصلاً ما نستخدم رقم النوتيفيكيشن». A supplier who answered on the system number gets ONE
    // message asking them to continue on 0777, so the owner and Marsha see the chat on the company phone.
    if (row.line !== '0777') {
      const moved = await pool.query(`SELECT 1 FROM ai_supplier_notes WHERE right(phone, 9) = $1 AND kind = 'moved_to_0777' LIMIT 1`, [k]);
      if (moved.rowCount) return;
      const text = 'Thank you! To keep everything in one place, please continue with us on our main WhatsApp number +971 56 450 0777 (Eventana Events). Please send your questions and your price there and we will answer right away.';
      const r = await (await import('../integrations/whatsapp.js')).sendWhatsAppText({ to: digits(row.phone), body: text, fromStaff: true });
      if (r.ok) {
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by) VALUES ($1,$2,'out',$3,'agent') ON CONFLICT (wa_message_id) DO NOTHING`,
          [row.phone, r.messageId ?? `sup-move-${k}-${Date.now()}`, text]).catch(() => {});
        await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'moved_to_0777',$3)`, [row.phone, name, text]);
        await pool.query(`UPDATE ai_suppliers SET line = '0777' WHERE phone = $1`, [row.phone]);
      }
      return;
    }
    const turn = await decideSupplierReply(name, row.need, brief, await thread(row.phone));
    if (!turn) return;
    if (turn.reply) {
      let r: { ok: boolean; messageId?: string; error?: string };
      if (row.line === '0777') r = await (await import('../integrations/d360.js')).sendFrom0777(row.phone, turn.reply);
      else r = await (await import('../integrations/whatsapp.js')).sendWhatsAppText({ to: digits(row.phone), body: turn.reply, fromStaff: true });
      if (r.ok) {
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent',$4) ON CONFLICT (wa_message_id) DO NOTHING`,
          [row.phone, r.messageId ?? `sup-${k}-${Date.now()}`, turn.reply, row.line === '0777' ? '0777' : null]).catch(() => {});
      } else {
        await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'send_failed',$3)`, [row.phone, name, `${turn.reply} (${r.error ?? 'failed'})`]);
      }
    }
    const facts = [turn.price && `price ${turn.price}`, turn.availability, turn.lead_time && `lead time ${turn.lead_time}`].filter(Boolean).join(' · ');
    if (facts) await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'quote',$3)`, [row.phone, name, facts]);
    if (turn.ask_marsha) await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'question',$3)`, [row.phone, name, turn.ask_marsha]);
    await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'status',$3)`, [row.phone, name, turn.status]);
  } catch (err) {
    console.error('[supplier-agent] failed:', (err as Error).message);
  } finally { busy.delete(k); }
}

/** The 4 PM update (Dubai), once a day, only when suppliers were contacted in the last 2 days. */
export async function sweepSupplierUpdate(now = new Date()): Promise<boolean> {
  const d = new Date(now.getTime() + 4 * 3600 * 1000);
  if (d.getUTCHours() !== 16) return false;
  await ensure();
  const day = d.toISOString().slice(0, 10);
  const done = await pool.query(`SELECT 1 FROM settings WHERE key = 'supplier_update_day' AND value #>> '{}' = $1`, [day]).catch(() => ({ rowCount: 0 }));
  if (done.rowCount) return false;
  const sup = await pool.query<{ phone: string; name: string; need: string; replied: boolean }>(
    `SELECT s.phone, s.name, s.need, EXISTS (SELECT 1 FROM whatsapp_messages w WHERE right(w.phone, 9) = right(s.phone, 9) AND w.direction = 'in' AND w.created_at > s.last_sent_at) AS replied
       FROM ai_suppliers s WHERE s.last_sent_at > now() - interval '2 days' ORDER BY s.need, s.name`);
  if (!sup.rowCount) return false;
  const notes = await pool.query<{ phone: string; kind: string; text: string }>(
    `SELECT DISTINCT ON (right(phone, 9), kind) phone, kind, text FROM ai_supplier_notes WHERE created_at > now() - interval '2 days'
      ORDER BY right(phone, 9), kind, created_at DESC`);
  const by = (p: string, kind: string) => notes.rows.find((n) => digits(n.phone).slice(-9) === digits(p).slice(-9) && n.kind === kind)?.text ?? '';
  const queued = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM ai_supplier_queue WHERE status = 'pending'`).catch(() => ({ rows: [{ n: 0 }] }));
  const groups = new Map<string, string[]>();
  for (const s of sup.rows) {
    const key = s.need.slice(0, 70);
    const quote = by(s.phone, 'quote'), q = by(s.phone, 'question');
    const line = `• ${s.name}: ${quote ? `💰 ${quote}` : s.replied ? 'talking, no price yet' : 'no reply yet'}${q ? `\n   ❓ ${q}` : ''}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  const body = [`🛒 Supplier update (4 PM)`, ...[...groups.entries()].map(([k, v]) => `*${k}*\n${v.join('\n')}`),
    queued.rows[0]!.n ? `⏰ ${queued.rows[0]!.n} more suppliers go out tomorrow at 10 AM.` : ''].filter(Boolean).join('\n\n');
  const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
  const { COMPANY } = await import('./sheikha.js');
  const r = await sendWhatsAppText({ to: COMPANY, body: body.slice(0, 3800), fromStaff: true, allowCompanyPhone: true }).catch(() => ({ ok: false }));
  await pool.query(`INSERT INTO settings (key, value) VALUES ('supplier_update_day', to_jsonb($1::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [day]);
  return r.ok;
}
