/**
 * Owner, 29 Nov: «خلاص خل شيخة هي مسؤولة عن الواتساب». Sheikha answers customers who
 * write to the main number 0777, following the owner's master prompt.
 *
 * Modes (settings.sheikha_customer_mode): 'shadow' (default) = she writes her reply and
 * stores it next to the chat so the team can compare it with what Marsha really sent;
 * nothing is sent. 'live' = she sends from 0777 (needs D360_API_KEY). 'off' = nothing.
 *
 * Safety: never replies to the owner, the company phone, team members or suppliers;
 * pauses when a human replied to that customer from the phone app in the last 6 hours;
 * escalates to Marsha (in live mode) instead of guessing; one reply per inbound message.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { generateWithTools } from '../integrations/anthropic.js';
import type { InboundMessage } from '../integrations/whatsapp.js';
import { SHEIKHA_CUSTOMER_PROMPT } from './prompts/sheikhaCustomer.js';
import { OPS_GUIDE } from './prompts/opsGuide.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_replies (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, inbound_id TEXT UNIQUE, inbound TEXT,
    mode TEXT NOT NULL, reply TEXT, escalation TEXT, status TEXT NOT NULL, error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  ready = true;
}

export async function customerMode(): Promise<'off' | 'shadow' | 'live'> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'sheikha_customer_mode'`).catch(() => ({ rows: [] as { v: string }[] }));
  const v = r.rows[0]?.v;
  return v === 'off' || v === 'live' ? v : 'shadow';
}

const tail9 = (p: string) => String(p ?? '').replace(/\D/g, '').slice(-9);

export async function isInternal(phone: string): Promise<boolean> {
  const p9 = tail9(phone);
  if (['564500777', '566069616', '564534077'].includes(p9)) return true; // 4077 = the system number (Sheikha's own sender)
  const tm = await pool.query(`SELECT 1 FROM team_members WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (tm.rowCount) return true;
  const { supplierName } = await import('./suppliers.js');
  if (await supplierName(phone).catch(() => null)) return true;
  // Part-timers, drivers and vendors are not customers either (owner, 29 Nov).
  const other = await pool.query(`SELECT 1 FROM (
      SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers UNION ALL SELECT phone FROM suppliers
    ) x WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (other.rowCount) return true;
  // A contact Sheikha already classified as not-a-customer.
  const k = await pool.query(`SELECT 1 FROM ai_contact_kind WHERE phone9 = $1 AND kind NOT IN ('customer','customer_no_kpi') LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  return Boolean(k.rowCount);
}

async function rememberKind(phone: string, kind: string): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  await pool.query(`INSERT INTO ai_contact_kind (phone9, kind) VALUES ($1,$2) ON CONFLICT (phone9) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`, [tail9(phone), kind]).catch(() => {});
}

async function chatHistory(phone: string): Promise<string> {
  const r = await pool.query<{ direction: string; body: string; sent_by: string | null; at: string }>(
    `SELECT direction, body, sent_by, to_char(created_at AT TIME ZONE 'Asia/Dubai','DD Mon HH24:MI') AS at FROM whatsapp_messages
      WHERE right(phone,9) = $1 AND COALESCE(body,'') <> '' ORDER BY created_at DESC LIMIT 400`, [tail9(phone)]);
  // Owner, 7 Dec: «قبل لا تجاوب اي شي تراجع المحادثه كامله». The WHOLE chat (voice notes are text,
  // photos show as [photo]), newest kept if it is very long.
  const lines = r.rows.reverse().map((m) => `[${m.at}] ${m.direction === 'in' ? 'Customer' : m.sent_by === 'agent' ? 'Sheikha' : 'Eventana team'}: ${m.body}`);
  let out = lines.join('\n');
  while (out.length > 60000 && lines.length > 1) { lines.shift(); out = '(older messages cut)\n' + lines.join('\n'); }
  return out;
}

/** Marsha's messages to Sheikha in the last 3 days that mention this customer (last digits or name). */
async function marshaAbout(phone: string): Promise<string> {
  const d = String(phone).replace(/\D/g, '');
  const last4 = d.slice(-4);
  const nm = await pool.query<{ name: string }>(`SELECT name FROM customers WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = right($1,9) LIMIT 1`, [d]).catch(() => ({ rows: [] as { name: string }[] }));
  const first = String(nm.rows[0]?.name ?? '').trim().split(/\s+/)[0] ?? '';
  const r = await pool.query<{ body: string; at: string }>(
    `SELECT body, to_char(created_at AT TIME ZONE 'Asia/Dubai','Dy HH24:MI') AS at FROM whatsapp_messages
      WHERE right(phone,9) = '564500777' AND direction = 'in' AND COALESCE(line,'') <> '0777' AND created_at > now() - interval '3 days'
        AND (body LIKE '%' || $1 || '%' OR ($2 <> '' AND body ILIKE '%' || $2 || '%'))
      ORDER BY created_at DESC LIMIT 12`, [last4, first.length >= 3 ? first : '']).catch(() => ({ rows: [] as { body: string; at: string }[] }));
  return r.rows.length ? r.rows.reverse().map((m) => `- ${m.at}: ${m.body.slice(0, 600)}`).join('\n') : '(none)';
}

async function playbook(): Promise<string> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'sheikha_playbook'`).catch(() => ({ rows: [] as { v: string }[] }));
  return String(r.rows[0]?.v ?? '').slice(0, 12000);
}

/** Sheikha's decision for one message: who is writing and what to answer. No side effects. */
export async function think(phone: string, text: string, opts: { cheap?: boolean } = {}): Promise<{ who: string; reply: string; escalate: string }> {
    const { lookups, teamRules } = await import('./sheikha.js');
    const { dbSchema, runReadOnlySql } = await import('./dbTool.js');
    const system = [
      SHEIKHA_CUSTOMER_PROMPT, '',
      'HOW TO ANSWER HERE: decide who is writing, then answer by calling the answer tool. Many 0777 chats are suppliers, part-timers (clowns, face painters, drivers) or staff: for them set who accordingly and leave reply empty (Marsha handles them). For customers write the full reply; if you must escalate, the reply tells the customer naturally that you are checking with the team. Use the query_db tool for anything not below (bookings, customers, themes, packages, services, delivery zones, payments). Amounts in the database are fils (÷100). Dubai time.',
      `Today in Dubai: ${new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ')}.`, '',
      'PLAYBOOK FROM 6 MONTHS OF EVENTANA CHATS:', (await playbook()) || '(not built yet: rely on the master prompt and the data)', '',
      'EVENTANA OPS GUIDE:', OPS_GUIDE, '', await lookups(text), '',
      'DATABASE TABLES:', await dbSchema().catch(() => ''), '',
      'THIS CUSTOMER\'S CHAT (oldest first):', await chatHistory(phone), '',
      // Owner, 29 Nov: Marsha's own words about this customer (prices, decisions) win over anything else.
      'MARSHA\'S INSTRUCTIONS TO YOU ABOUT THIS CUSTOMER (last 3 days, newest last; her latest word wins):', await marshaAbout(phone), '',
      'BEFORE YOU ANSWER (owner, 7 Dec): read the WHOLE chat above first (what she asked, what we already told her, prices already quoted, what is still open) and answer in line with it; then use the PLAYBOOK (how we answered past customers) and the data. Prices only from the database or prices already sent in this chat; if they differ or you are not sure, do not guess: say you are confirming it and escalate.', '',
      'HOW LONG: answer ONLY the customer\'s new question in 1-2 short lines. Never resend the full quote or repeat prices already sent unless Marsha asked for a full quote. Never invent, scale or "correct" a price.', '',
      await teamRules(),
    ].join('\n');
    const out = await generateWithTools({
      priority: 'essential',
      system, prompt: `The latest message in this chat: ${text.slice(0, 1500)}`, maxTokens: 6000, maxSteps: 5,
      // Shadow drafts (nobody reads them live) stay on the cheap model; real sends use Sheikha's top model (owner, 7 Dec).
      model: opts.cheap ? config.anthropic.assistantModel : config.anthropic.sheikhaModel,
      tools: [{ name: 'query_db', description: 'Run ONE read-only PostgreSQL SELECT on the Eventana Ops database (max 200 rows, JSON).',
        input_schema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } }],
      runTool: async (_n, input) => runReadOnlySql(String(input?.sql ?? '')),
      finalTool: { name: 'answer', description: 'Your final decision for this message.',
        input_schema: { type: 'object', properties: {
          who: { type: 'string', enum: ['customer', 'supplier', 'part_timer', 'staff', 'other'], description: 'Who is writing: a customer (or someone asking about a party), a supplier/vendor, a part-timer/freelancer (clown, face painter, driver), Eventana staff, or other (spam, personal).' },
          reply: { type: 'string', description: 'The WhatsApp message to send if who=customer: ONLY the answer to their new question, 1-2 short lines; empty if no reply is needed (ok/thanks).' },
          escalate: { type: 'string', description: 'Exact question for Marsha if needed, else empty.' },
        }, required: ['who', 'reply', 'escalate'] } },
    });
    let reply = '', escalate = '', who = 'customer';
    if (out) {
      try { const j = JSON.parse(out); reply = String(j.reply ?? '').trim(); escalate = String(j.escalate ?? '').trim(); who = String(j.who ?? 'customer'); }
      catch { reply = ''; }
    }
    return { who, reply, escalate };
}

/** Called for every customer message that reached 0777. Never throws. */
export async function sheikhaCustomerInbound(msg: InboundMessage): Promise<void> {
  try {
    if (!msg.text?.trim()) return;
    const mode = await customerMode();
    if (mode === 'off' || await isInternal(msg.phone)) return;
    await ensure();
    const claim = await pool.query(`INSERT INTO ai_customer_replies (phone, inbound_id, inbound, mode, status) VALUES ($1,$2,$3,$4,'thinking')
        ON CONFLICT (inbound_id) DO NOTHING RETURNING id`, [msg.phone, msg.messageId, msg.text.slice(0, 2000), mode]);
    const id = claim.rows[0]?.id;
    if (!id) return;
    // A person on the team replied to this customer from the phone in the last 6 hours: stay out.
    const human = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND sent_by = 'staff'
        AND created_at > now() - interval '6 hours' LIMIT 1`, [tail9(msg.phone)]);
    if (human.rowCount && mode === 'live') { await pool.query(`UPDATE ai_customer_replies SET status='paused_human' WHERE id=$1`, [id]); return; }

    const { who, reply, escalate } = await think(msg.phone, msg.text, { cheap: mode === 'shadow' });
    if (who !== 'customer') {
      await rememberKind(msg.phone, who);
      await pool.query(`UPDATE ai_customer_replies SET status='not_customer', error=$2 WHERE id=$1`, [id, who]);
      return;
    }
    if (!reply && !escalate) { await pool.query(`UPDATE ai_customer_replies SET status='no_reply_needed' WHERE id=$1`, [id]); return; }
    if (mode === 'shadow') {
      await pool.query(`UPDATE ai_customer_replies SET reply=$2, escalation=$3, status='draft' WHERE id=$1`, [id, reply, escalate || null]);
      return;
    }
    // live
    const { sendFrom0777 } = await import('../integrations/d360.js');
    let status = 'sent', error: string | null = null;
    if (reply) {
      const r = await sendFrom0777(msg.phone, reply);
      if (r.ok) {
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [msg.phone, r.messageId ?? `sheikha-${id}`, reply]).catch(() => {});
      } else { status = 'send_failed'; error = r.error ?? 'failed'; }
    }
    if (escalate) {
      // Owner, 7 Dec: on Marsha's day off her questions go to Sheem (owner digest via Shamma), not to Marsha.
      const { marshaOff } = await import('./staffDays.js');
      if ((await marshaOff().catch(() => ({ off: false }))).off) {
        const { queueOwnerDigest } = await import('./ownerTasks.js');
        await queueOwnerDigest('📨 زبونة تحتاج رد (مارشا إجازة)', `${(await import('./sheikha.js')).tapNumber(String(msg.phone))}: ${escalate}`).catch(() => {});
      } else {
        const { sendBrief } = await import('./sheikha.js');
        await sendBrief(`Customer question for you (from 0777, ${(await import('./sheikha.js')).tapNumber(String(msg.phone))}):\n${escalate}`, 'Customer needs you').catch(() => {});
      }
    }
    await pool.query(`UPDATE ai_customer_replies SET reply=$2, escalation=$3, status=$4, error=$5 WHERE id=$1`, [id, reply, escalate || null, status, error]);
  } catch (err) {
    console.error('[sheikha-customer] failed:', (err as Error).message);
  }
}

/**
 * Owner, 29 Nov: «شيخة بس ترد لما مارشا تقول لها ترد». Marsha names a chat; Sheikha replies
 * to that customer's latest message from 0777 and reports exactly what she sent.
 */
export async function replyOnRequest(phone: string, hint = ''): Promise<{ ok: boolean; sent?: string; error?: string }> {
  const p9 = tail9(phone);
  const last = await pool.query<{ phone: string; body: string }>(
    `SELECT phone, body FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND COALESCE(body,'') <> ''
      ORDER BY created_at DESC LIMIT 1`, [p9]);
  const m = last.rows[0];
  if (!m) return { ok: false, error: `no customer message found for the number ending ${p9.slice(-4)}` };
  const r = await think(m.phone, hint ? `${m.body}\n\n(Marsha's instruction for this reply: ${hint})` : m.body);
  if (r.who !== 'customer') return { ok: false, error: `this chat looks like a ${r.who}, not a customer, so I did not reply` };
  if (!r.reply) return { ok: false, error: r.escalate ? `I need you first: ${r.escalate}` : 'nothing to reply right now' };
  const { sendFrom0777 } = await import('../integrations/d360.js');
  const s = await sendFrom0777(m.phone, r.reply);
  if (!s.ok) return { ok: false, error: `sending failed: ${s.error}` };
  await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [m.phone, s.messageId ?? `sheikha-${Date.now()}`, r.reply]).catch(() => {});
  return { ok: true, sent: r.reply };
}
