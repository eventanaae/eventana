/**
 * Owner, 29 Nov: team members answer Sheikha on WhatsApp and she does the system part.
 *  • customer_msg   — a customer wrote in the app → the party's leader gets it; their reply
 *                     is posted back to the customer in the app.
 *  • missing_assign — a missing item is assigned → "if you're not buying it, tell me who";
 *                     a name in the reply moves it to that person (and tells them).
 *  • shopping       — Monday: "tomorrow (Tuesday) is shopping day, tell me what's missing";
 *                     the reply becomes missing items under their name.
 */
import { pool } from '../db/pool.js';
import { staffWhatsApp } from '../integrations/push.js';
import { sendWhatsAppText, type InboundMessage } from '../integrations/whatsapp.js';
import { recordOutboundMessage } from './whatsappLeads.js';
import { last9 } from '../util/phone.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_staff_relays (
    id BIGSERIAL PRIMARY KEY, member_id TEXT NOT NULL, phone9 TEXT NOT NULL, kind TEXT NOT NULL,
    ref TEXT, item_ids BIGINT[], sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), answered_at TIMESTAMPTZ, answer TEXT)`);
  ready = true;
}

async function member(id: string): Promise<{ id: string; name: string; phone: string } | null> {
  const r = await pool.query<{ id: string; name: string; phone: string }>(`SELECT id, name, COALESCE(phone,'') phone FROM team_members WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}
async function track(memberId: string, kind: string, ref: string | null, itemIds: string[] | null): Promise<void> {
  const m = await member(memberId);
  if (!m || last9(m.phone).length !== 9) return;
  await ensure();
  await pool.query(`INSERT INTO ai_staff_relays (member_id, phone9, kind, ref, item_ids) VALUES ($1,$2,$3,$4,$5::bigint[])`,
    [memberId, last9(m.phone), kind, ref, itemIds]);
}
async function say(phone: string, body: string, on0777 = false): Promise<void> {
  // Sweep 12 Dec (…6479: five «Thank you! I'll answer the supplier now» acks lost with 131047): she wrote to us on 0777,
  // so the ack goes back on 0777 inside its 24-hour window. The staff number is used only when 0777's window is closed,
  // and a failed send is never recorded as sent.
  const d360 = await import('../integrations/d360.js');
  if (on0777 && await d360.inWindow24h(phone).catch(() => false)) {
    const a = await d360.sendFrom0777(phone, body).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (a.ok) {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [phone.replace(/\D/g, ''), a.messageId ?? `relay-${last9(phone)}-${Date.now()}`, body]).catch(() => {});
      return;
    }
  }
  const r = await sendWhatsAppText({ to: phone, body, fromStaff: true });
  if (r.ok) await recordOutboundMessage({ phone, body, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
}

/** Sweep 12 Dec: «Of*», «Thanks mash», «Ya ya np»: chat with Marsha, never an answer to a supplier question. */
export function looksLikeSupplierAnswer(text: string, opts: { repliedToQuestion: boolean; staffTalking: boolean }): boolean {
  if (opts.repliedToQuestion) return true;
  const t = String(text ?? '').trim();
  if (opts.staffTalking) return false;
  if (t.split(/\s+/).filter(Boolean).length < 3) return false;
  if (/(^|\W)(mash|marsha|مارشا)(\W|$)/i.test(t)) return false;
  return true;
}

/**
 * Owner, 9 Dec («ما أشوف إنه في شيء وصل لجين»): Sheikha writes to the team on 0777, the company phone the owner
 * reads. WhatsApp allows it only within 24 hours of their last message there; otherwise it falls back to the
 * staff template on the other number. Every message is saved so the owner can see what went.
 */
export async function teamOn0777(memberId: string, headline: string, body: string): Promise<'0777' | 'template'> {
  const m = await member(memberId);
  // Owner's rule: staff messages only 10:00–23:00 Dubai; later ones wait for
  // the morning through the staff queue.
  const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
  // Audit 11 Dec: 360dialog accepts a text outside the 24-hour window and WhatsApp drops it later (131047; six
  // messages to Jane on 10 Dec were lost), so a closed 0777 window goes straight to the staff template.
  const d360 = await import('../integrations/d360.js');
  if (m && last9(m.phone).length === 9 && h >= 10 && h < 23 && await d360.inWindow24h(m.phone)) {
    const r = await d360.sendFrom0777(m.phone, body).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (r.ok) {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [m.phone.replace(/\D/g, ''), r.messageId ?? `team-${memberId}-${Date.now()}`, body]).catch(() => {});
      return '0777';
    }
  }
  await staffWhatsApp(headline, body, memberId, { force: true });
  return 'template';
}

/** A customer wrote in the app: tell the party's leader (else any crew, else Marsha). */
export async function notifyCustomerMessage(eventId: string, body: string): Promise<void> {
  const r = await pool.query<{ id: string }>(
    `SELECT assignee_id AS id FROM event_staff WHERE event_id = $1 AND assignee_id IS NOT NULL ORDER BY is_leader DESC, id LIMIT 1`, [eventId]);
  const who = r.rows[0]?.id ?? (await pool.query<{ id: string }>(`SELECT id FROM team_members WHERE active AND lower(split_part(name,' ',1)) = 'marsha' LIMIT 1`)).rows[0]?.id;
  if (!who) return;
  const ev = await pool.query<{ ref: string | null; day: string | null }>(
    `SELECT (SELECT 'EV-' || number FROM finance_receipts fr WHERE fr.event_id = e.id ORDER BY fr.id DESC LIMIT 1) AS ref, to_char(e.event_date,'Dy DD Mon') AS day FROM events e WHERE e.id = $1`, [eventId]);
  const label = `${ev.rows[0]?.ref ?? eventId}${ev.rows[0]?.day ? ` (${ev.rows[0].day})` : ''}`;
  await staffWhatsApp('💬 New message from a customer', `${label}: «${body.slice(0, 400)}»\n\nReply to this message here and I'll send your answer to the customer in the app. — Sheikha`, who, { force: true });
  await track(who, 'customer_msg', eventId, null);
}

/** A missing item was assigned: tell them, and offer to move it if it's not theirs. */
export async function notifyMissingAssigned(memberId: string, itemIds: string[]): Promise<void> {
  const it = await pool.query<{ item: string; quantity: number }>(`SELECT item, quantity FROM missing_items WHERE id = ANY($1::bigint[])`, [itemIds]);
  if (!it.rows.length) return;
  const list = it.rows.map((x) => `• ${x.item}${x.quantity > 1 ? ` ×${x.quantity}` : ''}`).join('\n');
  await staffWhatsApp('📦 A missing item is yours to buy', `${list}\n\nIf you're not the one buying this, reply with the name of who is, and I'll update the system and let them know. — Sheikha`, memberId, { force: true });
  await track(memberId, 'missing_assign', null, itemIds);
}

/**
 * Owner, 9 Dec («خلها تتواصل مع جين… وتاخذ رايها في أي شيء يخص السبلاير أو أي شيء ناقص»): a supplier asks
 * something Sheikha can't answer (e.g. «we only have 2 pieces, can you fix it?») → Sheikha asks Jane, and
 * Jane's reply goes back into that supplier's chat.
 */
export async function askJaneAboutSupplier(supplierPhone: string, supplierName: string, need: string, question: string, photos: string[] = []): Promise<boolean> {
  const { BUYER_SQL } = await import('./buyer.js');
  const jane = (await pool.query<{ id: string; name: string }>(BUYER_SQL)).rows[0];
  if (!jane) return false;
  const nick = /^jane$/i.test(jane.name.split(/\s+/)[0] ?? '') ? 'Jenjen' : jane.name.split(/\s+/)[0];
  // Sweep 12 Dec (the same question went to Jane 4 times in 4 minutes): while a question about this supplier is still
  // open (30 minutes), or was asked in the last 2 minutes, it is not asked again.
  await ensure().catch(() => {});
  const open = await pool.query(`SELECT 1 FROM ai_staff_relays WHERE kind = 'supplier_q' AND ref = $1
      AND ((answered_at IS NULL AND sent_at > now() - interval '30 minutes') OR sent_at > now() - interval '2 minutes') LIMIT 1`,
    [String(supplierPhone).replace(/\D/g, '')]).catch(() => ({ rowCount: 0 }));
  if (open.rowCount) return true;
  const body = `Hi ${nick} 👋 I'm Sheikha, Marsha's virtual assistant. I need your help to answer a supplier.\n\n🔸 Supplier: ${supplierName}\n🔸 We asked for: ${need.slice(0, 200)}\n🔸 They said / asked:\n${question.slice(0, 600)}\n\nWhat should I tell them? Reply here and I'll answer the supplier. — Sheikha`;
  await teamOn0777(jane.id, '🛒 Supplier question for you', body);
  await track(jane.id, 'supplier_q', String(supplierPhone).replace(/\D/g, ''), null);
  // The supplier's photos, so she sees what they found (best effort: WhatsApp takes them only inside her 24-hour window).
  const m = await member(jane.id);
  for (const url of photos.slice(0, 3)) {
    if (m?.phone) await (await import('../integrations/d360.js')).sendImage0777(m.phone, url).catch(() => null);
  }
  return true;
}

/** Monday 10:00–11:59 Dubai: ask everyone what's missing for Tuesday's shopping. */
export async function sweepMondayShopping(): Promise<number> {
  const { rows: t } = await pool.query<{ dow: number; hr: number; day: string }>(
    `SELECT extract(dow from now() AT TIME ZONE 'Asia/Dubai')::int dow, extract(hour from now() AT TIME ZONE 'Asia/Dubai')::int hr,
            to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS day`);
  const { dow, hr, day } = t[0] ?? { dow: -1, hr: -1, day: '' };
  if (dow !== 1 || hr < 10 || hr >= 12) return 0;
  const mark = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`monday_shopping_${day}`]);
  if (!mark.rowCount) return 0;
  const first = await pool.query(`INSERT INTO app_kv (k) VALUES ('shopping_tuesday_announced') ON CONFLICT DO NOTHING RETURNING k`);
  const intro = first.rowCount ? "Quick update from Sheem: shopping day is now every TUESDAY (not Wednesday) 🛒\n\n" : '';
  const people = await pool.query<{ id: string }>(
    `SELECT id FROM team_members WHERE active AND phone IS NOT NULL AND phone <> ''
        AND COALESCE(access_level,'') NOT IN ('owner','driver') AND right(regexp_replace(phone,'\\D','','g'),9) <> '564500777'`);
  for (const p of people.rows) {
    await staffWhatsApp('🛒 Tomorrow is shopping day', `${intro}Tomorrow (Tuesday) we buy everything that's missing. Reply here with anything missing (item and quantity), and I'll add it to the system under your name. If nothing is missing, just reply "nothing". — Sheikha`, p.id, { force: true });
    await track(p.id, 'shopping', day, null);
  }
  console.log(`[monday-shopping] asked ${people.rows.length} member(s)`);
  return people.rows.length;
}

async function findMember(text: string, exceptId: string): Promise<{ id: string; name: string } | null> {
  const r = await pool.query<{ id: string; name: string }>(`SELECT id, name FROM team_members WHERE active AND id <> $1`, [exceptId]);
  const t = text.toLowerCase();
  return r.rows.find((m) => { const f = String(m.name).trim().split(/\s+/)[0]!.toLowerCase(); return f.length >= 3 && t.includes(f); }) ?? null;
}

/** A team member replying to one of Sheikha's asks above. True when handled here. */
export async function staffRelayInbound(msg: InboundMessage, kinds?: string[], opts: { line?: '0777' } = {}): Promise<boolean> {
  const p9 = last9(msg.phone);
  if (p9.length !== 9 || !msg.text.trim()) return false;
  await ensure().catch(() => {});
  const r = await pool.query<{ id: string; member_id: string; kind: string; ref: string | null; item_ids: string[] | null }>(
    `SELECT id::text, member_id, kind, ref, item_ids::text[] AS item_ids FROM ai_staff_relays
      WHERE phone9 = $1 AND answered_at IS NULL AND sent_at > now() - interval '30 hours' AND ($2::text[] IS NULL OR kind = ANY($2::text[]))
      ORDER BY sent_at DESC LIMIT 1`, [p9, kinds ?? null]).catch(() => ({ rows: [] as any[] }));
  const x = r.rows[0];
  if (!x) return false;
  const me = await member(x.member_id);
  const first = String(me?.name ?? '').split(/\s+/)[0] || 'Team';
  const reply = (b: string) => say(msg.phone, b, opts.line === '0777');
  const done = (answer: string) => pool.query(`UPDATE ai_staff_relays SET answered_at = now(), answer = $2 WHERE id = $1`, [x.id, answer.slice(0, 500)]).catch(() => {});

  if (x.kind === 'customer_msg' && x.ref) {
    await pool.query(`INSERT INTO messages (event_id, sender, author, body) VALUES ($1,'team',$2,$3)`, [x.ref, `${first} · Eventana`, msg.text.slice(0, 2000)]);
    const ev = await pool.query<{ customer_id: string }>(`SELECT customer_id FROM events WHERE id = $1`, [x.ref]);
    if (ev.rows[0]) { const { pushToOwner } = await import('../integrations/push.js'); void pushToOwner('customer', ev.rows[0].customer_id, 'Eventana', msg.text.slice(0, 90), { eventId: x.ref }); }
    await done(msg.text);
    await reply('Sent ✅ The customer can see your reply in the app.');
    return true;
  }

  if (x.kind === 'supplier_q' && x.ref) {
    // Sweep 12 Dec: her chat with Marsha on 0777 is not an answer: only a swipe-reply to our question, or a real
    // sentence while nobody on the team is talking with her.
    const repliedToQuestion = msg.replyToId ? Boolean((await pool.query(`SELECT 1 FROM whatsapp_messages WHERE wa_message_id = $1 AND direction = 'out' AND body LIKE '%answer a supplier%'`, [msg.replyToId])
      .catch(() => ({ rowCount: 0 }))).rowCount) : false;
    const staffTalking = Boolean((await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(regexp_replace(phone,'\\D','','g'),9) = $1 AND direction = 'out' AND sent_by = 'staff'
        AND created_at > now() - interval '15 minutes' LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }))).rowCount);
    if (!looksLikeSupplierAnswer(msg.text, { repliedToQuestion, staffTalking })) return false;
    await pool.query(`UPDATE ai_suppliers SET brief = concat_ws(E'\n', NULLIF(brief, ''), $2::text) WHERE right(phone, 9) = right($1, 9) AND closed_at IS NULL`,
      [x.ref, `Jane (our team) answered your question: «${msg.text.slice(0, 600)}». Use it in your next message to the supplier.`]);
    await done(msg.text);
    // Review 12 Dec (finding 16): her answer closes every open question about this supplier, so an older one can't eat her next message.
    await pool.query(`UPDATE ai_staff_relays SET answered_at = now(), answer = COALESCE(answer, '(answered with a later question)') WHERE kind = 'supplier_q' AND ref = $1 AND answered_at IS NULL`, [x.ref]).catch(() => {});
    await reply('Thank you! I\'ll answer the supplier now ✅');
    const sup = await pool.query<{ name: string }>(`SELECT name FROM ai_suppliers WHERE right(phone, 9) = right($1, 9) LIMIT 1`, [x.ref]).catch(() => ({ rows: [] as { name: string }[] }));
    const { replySupplierNow } = await import('./supplierAgent.js');
    void replySupplierNow(x.ref, sup.rows[0]?.name ?? 'Supplier');
    return true;
  }

  if (x.kind === 'missing_assign' && x.item_ids?.length) {
    if (/^(ok|okay|yes|yeah|sure|me|mine|i will|will do|done|تمام|اوك|انا|أنا)\b/i.test(msg.text.trim())) {
      await done(msg.text); await reply('Great, it stays with you 👍'); return true;
    }
    const to = await findMember(msg.text, x.member_id);
    if (!to) { await reply("Sorry, I didn't catch the name 🙏 Who is buying it? (e.g. Gloria)"); return true; }
    await pool.query(`UPDATE missing_items SET assigned_to = $2, assigned_name = $3 WHERE id = ANY($1::bigint[])`, [x.item_ids, to.id, to.name]);
    await done(msg.text);
    await reply(`Updated ✅ It's now on ${to.name.split(/\s+/)[0]}, and I've let them know.`);
    await notifyMissingAssigned(to.id, x.item_ids);
    return true;
  }

  if (x.kind === 'shopping') {
    if (/^(nothing|none|no|nope|لا شي|لاشي|ولا شي|ماشي|لا)\b/i.test(msg.text.trim())) {
      await done(msg.text); await reply('Noted 👍 Nothing added.'); return true;
    }
    const { generateStructured } = await import('../integrations/anthropic.js');
    const out = await generateStructured({
      system: 'Extract the missing items a party-company team member listed for the shopping run. Item names in English, short, as they wrote them. Quantity defaults to 1.',
      prompt: msg.text.slice(0, 1500),
      tool: { name: 'items', description: 'The missing items', input_schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, quantity: { type: 'number' } }, required: ['item'] } } }, required: ['items'] } },
      maxTokens: 500,
    });
    const items = Array.isArray(out?.items) ? (out!.items as Array<{ item: string; quantity?: number }>).filter((i) => String(i.item ?? '').trim()).slice(0, 25) : [];
    if (!items.length) { await reply(`Sorry ${first}, I didn't catch the items 🙏 Please write them like: balloons gold ×20, water ×10`); return true; }
    const { BUYER_SQL } = await import('./buyer.js');
    const b = (await pool.query<{ id: string; name: string }>(BUYER_SQL)).rows[0];
    const added: string[] = []; const ids: string[] = [];
    for (const i of items) {
      const name = String(i.item).trim().slice(0, 120);
      const dup = await pool.query(`SELECT 1 FROM missing_items WHERE status IN ('requested','ordered') AND lower(item) = lower($1) LIMIT 1`, [name]);
      if (dup.rowCount) continue;
      const qty = Math.max(1, Math.min(999, Number(i.quantity) || 1));
      const ins = await pool.query<{ id: string }>(
        `INSERT INTO missing_items (item, quantity, reported_by, assigned_to, assigned_name, status) VALUES ($1,$2,$3,$4,$5,'requested') RETURNING id::text`,
        [name, qty, me?.name ?? first, b?.id ?? null, b?.name ?? null]);
      added.push(`• ${name}${qty > 1 ? ` ×${qty}` : ''}`); ids.push(ins.rows[0]!.id);
    }
    // Keep the ask open so they can send more today.
    await reply(added.length ? `Added under your name ✅\n${added.join('\n')}\n\nAnything else, just send it.` : 'Those are already on the list 👍');
    if (ids.length && b?.id && b.id !== x.member_id) await notifyMissingAssigned(b.id, ids);
    return true;
  }
  return false;
}

/** Tuesday 10:00–11:59 Dubai: each person gets THEIR OWN list (whoever is responsible), by shop. */
export async function sweepTuesdayShoppingLists(): Promise<number> {
  const { rows: t } = await pool.query<{ dow: number; hr: number; day: string }>(
    `SELECT extract(dow from now() AT TIME ZONE 'Asia/Dubai')::int dow, extract(hour from now() AT TIME ZONE 'Asia/Dubai')::int hr,
            to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS day`);
  const { dow, hr, day } = t[0] ?? { dow: -1, hr: -1, day: '' };
  if (dow !== 2 || hr < 10 || hr >= 12) return 0;
  const mark = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`tuesday_lists_${day}`]);
  if (!mark.rowCount) return 0;
  const { BUYER_SQL } = await import('./buyer.js');
  const buyer = (await pool.query<{ id: string }>(BUYER_SQL)).rows[0]?.id ?? null;
  const items = await pool.query<{ assigned_to: string | null; item: string; quantity: number; supplier: string | null; location: string | null }>(
    `SELECT assigned_to, item, quantity, supplier, location FROM missing_items WHERE status IN ('requested','ordered') ORDER BY supplier NULLS LAST, location NULLS LAST, created_at`);
  const per = new Map<string, typeof items.rows>();
  for (const it of items.rows) { const k = it.assigned_to ?? buyer; if (!k) continue; (per.get(k) ?? per.set(k, []).get(k)!).push(it); }
  for (const [who, list] of per) {
    const groups = new Map<string, string[]>();
    for (const it of list) { const g = `${it.supplier?.trim() || 'Supplier not set'}${it.location ? ` (📍 ${it.location})` : ''}`; (groups.get(g) ?? groups.set(g, []).get(g)!).push(`• ${it.item}${it.quantity > 1 ? ` ×${it.quantity}` : ''}`); }
    const body = [...groups.entries()].map(([g, l]) => `🏬 ${g}\n${l.join('\n')}`).join('\n\n');
    await staffWhatsApp(`🛒 Your shopping list today: ${list.length} item(s)`, body, who, { force: true });
  }
  return per.size;
}
