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

export async function customerMode(): Promise<'off' | 'shadow' | 'live' | 'away'> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'sheikha_customer_mode'`).catch(() => ({ rows: [] as { v: string }[] }));
  const v = r.rows[0]?.v;
  return v === 'off' || v === 'live' || v === 'away' ? v : 'shadow';
}

/** Our WhatsApp Business auto-greeting is not a real reply from the team. */
export const AUTO_GREETING_SQL = `COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%'`;

/**
 * Owner, 7 Dec («شيخة لازم تجيب مبيعات… تشتغل في الأوقات اللي مارشا ما تكون فيها موجودة»): when Sheikha
 * answers customers herself. 'day_off' = Marsha's day off (from the schedule), 'night' = 22:00–09:00 Dubai.
 * Daytime chats that waited 30+ minutes are picked up by sweepLateCustomers().
 */
export async function marshaAway(now = new Date()): Promise<'day_off' | 'night' | null> {
  const { marshaOff, dubaiYmd } = await import('./staffDays.js');
  if ((await marshaOff(dubaiYmd(now)).catch(() => ({ off: false }))).off) return 'day_off';
  const h = new Date(now.getTime() + 4 * 3600 * 1000).getUTCHours();
  return h >= 22 || h < 9 ? 'night' : null;
}

/** The selling rules for when Marsha is away (added to the owner's master prompt). */
export const AWAY_SALES_RULES = [
  'YOU ARE COVERING FOR MARSHA RIGHT NOW (owner, 7 Dec): Marsha is away, so you handle this customer yourself and your goal is a booking. Answer fully and warmly, then move her one step closer to booking.',
  '- Prices, packages, themes, add-ons and delivery only from the database (packages, services, themes, delivery zones) or what our team already told her in this chat. Never a discount, a free item or a special deal: those are only the owner\'s (through Marsha). Never offer the «Eventana Exclusive» package.',
  '- Package photos/price list: if the team already sent them in this chat, refer to them; otherwise list the packages with their prices in short lines.',
  '- When she has chosen (package + theme, and any add-ons), make the official booking link with make_offer_link: the system prices it, she fills her details and date and pays on it, and paying is what reserves the date. Send the link with the total the tool returns, in one or two lines. Never say a date is reserved or confirmed before she has paid.',
  '- Availability: never promise a date is free; say the link shows the available times when she picks the date.',
  '- Anything you can\'t answer from the data (a new theme, unusual customisation, corporate/wedding, complaint, refund, a price that isn\'t in the system): tell her naturally you\'re checking with the team, and put the exact question in escalate.',
  '- If our team is in the middle of something with her (a quote, a custom design, a complaint), don\'t change it: answer only what is safe and escalate the rest.',
].join('\n');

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
export async function think(phone: string, text: string, opts: { cheap?: boolean; sell?: boolean } = {}): Promise<{ who: string; reply: string; escalate: string; links: string[] }> {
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
      ...(opts.sell ? ['', AWAY_SALES_RULES] : []),
    ].join('\n');
    const links: string[] = [];
    const out = await generateWithTools({
      priority: 'essential',
      system, prompt: `The latest message in this chat: ${text.slice(0, 1500)}`, maxTokens: 6000, maxSteps: 5,
      // Shadow drafts (nobody reads them live) stay on the cheap model; real sends use Sheikha's top model (owner, 7 Dec).
      model: opts.cheap ? config.anthropic.assistantModel : config.anthropic.sheikhaModel,
      tools: [{ name: 'query_db', description: 'Run ONE read-only PostgreSQL SELECT on the Eventana Ops database (max 200 rows, JSON).',
        input_schema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
        ...(opts.sell ? [{ name: 'make_offer_link', description: 'Make the official booking + payment link for what the customer chose. The system prices it (no discounts). Use ids from the packages, services and themes tables. Returns the link and the total.',
          input_schema: { type: 'object', properties: {
            celebrationType: { type: 'string', description: 'kids | birthday | baby_shower | gender_reveal | graduation | bride_to_be | corporate' },
            packageId: { type: 'string', description: 'packages.id, or empty for add-ons only' },
            themeId: { type: 'string', description: 'themes.id, or empty' },
            services: { type: 'array', items: { type: 'object', properties: { serviceId: { type: 'string' }, quantity: { type: 'number' } }, required: ['serviceId', 'quantity'] } },
          }, required: ['celebrationType'] } }] : [])],
      runTool: async (n, input) => {
        if (n !== 'make_offer_link') return runReadOnlySql(String(input?.sql ?? ''));
        const r = await offerLinkFor(input);
        if (r.link) links.push(r.link);
        return JSON.stringify(r);
      },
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
    // Never send a booking link the system didn't make in this answer.
    if (reply && /\?offer=/.test(reply) && !links.some((l) => reply.includes(l))) { escalate = escalate || 'Sheikha wrote a booking link that was not made by the system; please check this chat.'; reply = ''; }
    return { who, reply, escalate, links };
}

/** The official offer link (system prices, no discount, no custom items). */
export async function offerLinkFor(input: any): Promise<{ link?: string; total?: string; items?: unknown; error?: string }> {
  try {
    const { createOffer } = await import('./offers.js');
    const services = (Array.isArray(input?.services) ? input.services : [])
      .map((x: any) => ({ serviceId: String(x?.serviceId ?? ''), quantity: Math.max(1, Math.min(50, Math.round(Number(x?.quantity) || 1))) }))
      .filter((x: { serviceId: string }) => x.serviceId);
    const packageId = String(input?.packageId ?? '').trim() || null;
    if (!packageId && !services.length) return { error: 'pick a package or at least one add-on' };
    if (packageId) {
      const ok = await pool.query(`SELECT 1 FROM packages WHERE id = $1`, [packageId]);
      if (!ok.rowCount) return { error: `no package with id ${packageId}` };
    }
    const themeId = String(input?.themeId ?? '').trim() || null;
    if (themeId) {
      const ok = await pool.query(`SELECT 1 FROM themes WHERE id = $1`, [themeId]);
      if (!ok.rowCount) return { error: `no theme with id ${themeId}` };
    }
    const o = await createOffer({ celebrationType: String(input?.celebrationType || 'kids'), packageId, services, themeId,
      customItems: [], discountFils: 0, deliveryFils: null, customThemeFils: 0, refImages: [], createdBy: 'Sheikha (covering for Marsha)' } as any);
    const base = (config.publicAppUrl || '').replace(/\/$/, '');
    return { link: `${base}/?offer=${o.token}`, total: `${o.totalDisplay} (delivery ${o.deliveryAuto ? 'is added on the link from her address' : o.deliveryDisplay})`, items: o.items };
  } catch (e) { return { error: (e as Error).message }; }
}

/** Called for every customer message that reached 0777. Never throws. */
export async function sheikhaCustomerInbound(msg: InboundMessage, opts: { late?: boolean } = {}): Promise<void> {
  try {
    if (!msg.text?.trim()) return;
    const mode = await customerMode();
    if (mode === 'off') return;
    // Owner, 7 Dec: in 'away' mode Sheikha only acts while Marsha is away (day off / night); otherwise
    // nothing at all (no draft, no cost). Late daytime chats are picked up by sweepLateCustomers().
    const away = mode === 'away' ? await marshaAway() : null;
    if (mode === 'away' && !away && !opts.late) return;
    if (await isInternal(msg.phone)) return;
    await ensure();
    const claim = await pool.query(`INSERT INTO ai_customer_replies (phone, inbound_id, inbound, mode, status) VALUES ($1,$2,$3,$4,'thinking')
        ON CONFLICT (inbound_id) DO NOTHING RETURNING id`, [msg.phone, msg.messageId, msg.text.slice(0, 2000), mode]);
    const id = claim.rows[0]?.id;
    if (!id) return;
    // A person on the team replied to this customer from the phone in the last 6 hours: stay out.
    // Covering for Marsha: stay out only if she (or the team) is answering this chat right now (last 30 min).
    const human = await pool.query(`SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.sent_by = 'staff'
        AND ${AUTO_GREETING_SQL} AND o.created_at > now() - ($2 || ' minutes')::interval LIMIT 1`, [tail9(msg.phone), mode === 'away' ? '30' : '360']);
    if (human.rowCount && mode !== 'shadow') { await pool.query(`UPDATE ai_customer_replies SET status='paused_human' WHERE id=$1`, [id]); return; }
    if (mode === 'away' && !opts.late) {
      // Messages in a burst: wait a little and answer only the last one, seeing them all.
      await new Promise((ok) => setTimeout(ok, 20_000));
      const newer = await pool.query(`SELECT 1 FROM whatsapp_messages n, (SELECT created_at, id FROM whatsapp_messages WHERE wa_message_id = $1 LIMIT 1) m
          WHERE right(n.phone,9) = $2 AND n.direction = 'in' AND (n.created_at, n.id) > (m.created_at, m.id) LIMIT 1`, [msg.messageId, tail9(msg.phone)]).catch(() => ({ rowCount: 0 }));
      if (newer.rowCount) { await pool.query(`UPDATE ai_customer_replies SET status='merged_into_next' WHERE id=$1`, [id]); return; }
    }

    const { who, reply, escalate } = await think(msg.phone, msg.text, { cheap: mode === 'shadow', sell: mode === 'away' });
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
      const awayNow = mode === 'away' ? await marshaAway() : null;
      if (awayNow === 'night') {
        // Night: Marsha gets it at 09:00, not in the middle of the night.
        const { addReminder } = await import('./sheikha.js');
        const d = new Date(Date.now() + 4 * 3600 * 1000);
        if (d.getUTCHours() >= 22) d.setUTCDate(d.getUTCDate() + 1);
        await addReminder(`${d.toISOString().slice(0, 10)} 09:00`, `Customer ${(await import('./sheikha.js')).tapNumber(String(msg.phone))} (night chat): ${escalate}`.slice(0, 600)).catch(() => {});
      } else if ((await marshaOff().catch(() => ({ off: false }))).off) {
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

/**
 * Owner, 7 Dec («إجازة + الليل + التأخير»): in the day, a customer who has waited 30+ minutes with no
 * reply from the team gets Sheikha's answer. Only real customers, only their latest message, once.
 */
let lateBusy = false;
export async function sweepLateCustomers(): Promise<number> {
  if (lateBusy || (await customerMode()) !== 'away' || await marshaAway()) return 0;
  lateBusy = true;
  let n = 0;
  try {
    await ensure();
    const r = await pool.query<{ phone: string; wa_message_id: string; body: string }>(`
      SELECT DISTINCT ON (right(w.phone,9)) w.phone, w.wa_message_id, w.body
        FROM whatsapp_messages w
       WHERE w.direction = 'in' AND w.line = '0777' AND COALESCE(btrim(w.body),'') <> '' AND w.wa_message_id IS NOT NULL
         AND w.created_at < now() - interval '30 minutes' AND w.created_at > now() - interval '3 hours'
       ORDER BY right(w.phone,9), w.created_at DESC, w.id DESC`);
    for (const m of r.rows) {
      if (n >= 5) break; // a few per tick
      const replied = await pool.query(`SELECT 1 FROM whatsapp_messages o, (SELECT created_at FROM whatsapp_messages WHERE wa_message_id = $2) w
          WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.created_at > w.created_at AND ${AUTO_GREETING_SQL} LIMIT 1`, [tail9(m.phone), m.wa_message_id]);
      if (replied.rowCount) continue;
      const { isAckOnly } = await import('./sheikhaWatch.js');
      if (isAckOnly(m.body)) continue;
      if (await isInternal(m.phone)) continue;
      const seen = await pool.query(`SELECT 1 FROM ai_customer_replies WHERE inbound_id = $1`, [m.wa_message_id]);
      if (seen.rowCount) continue;
      n++;
      await sheikhaCustomerInbound({ phone: m.phone, name: null, messageId: m.wa_message_id, text: m.body, timestamp: new Date() } as any, { late: true });
    }
  } catch (e) { console.error('[sheikha-late] failed:', (e as Error).message); }
  finally { lateBusy = false; }
  return n;
}
