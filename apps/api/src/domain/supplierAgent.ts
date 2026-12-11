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
  // Owner, 10 Dec (Amer Center was asked «best price for 380 AED», a price another centre gave): a brief written for
  // one supplier stays with that supplier; only a brief for the whole request is shared.
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS brief_private BOOLEAN NOT NULL DEFAULT false`).catch(() => {});
  await pool.query(`UPDATE ai_suppliers SET brief_private = true WHERE brief ILIKE '%quoted 380 AED%' AND NOT brief_private`).catch(() => {});
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS line TEXT`).catch(() => {});
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ`).catch(() => {});
  // Owner, 8 Dec («ما ابغى ال 3D… خلا تنسى هذا الموضوع»): the 3D printer request is closed.
  await pool.query(`UPDATE ai_suppliers SET closed_at = now() WHERE closed_at IS NULL AND need ILIKE '%Bambu Lab%' AND created_at < '2026-12-09'`).catch(() => {});
  // Owner, 8 Dec («اسم البراند… لاكجري»): the hot chocolate machine's brand, for suppliers who ask for the plate.
  await pool.query(`UPDATE ai_suppliers SET brief = concat_ws(E'\n\n', brief, 'MACHINE BRAND (owner, 8 Dec): Luxury (10 litre hot chocolate dispenser). If they ask for the machine plate or brand, say the brand is Luxury.')
    WHERE need ILIKE '%hot chocolate%' AND COALESCE(brief,'') NOT ILIKE '%brand (owner%'`).catch(() => {});
  // Owner, 8 Dec: WAF has no parts, only a new machine, which we don't want: thanked and closed.
  await pool.query(`UPDATE ai_suppliers SET closed_at = now() WHERE closed_at IS NULL AND right(phone, 9) = '527070036' AND created_at < '2026-12-09'`).catch(() => {});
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
    const r = await pool.query(`UPDATE ai_suppliers SET brief = $1, brief_private = true WHERE right(phone, 9) = ANY($2::text[])`, [brief, opts.phones.map((p) => digits(p).slice(-9))]);
    return r.rowCount ?? 0;
  }
  if (opts.needLike) {
    const r = await pool.query(`UPDATE ai_suppliers SET brief = $1, brief_private = false WHERE need ILIKE $2`, [brief, `%${opts.needLike}%`]);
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

export async function decideSupplierReply(name: string, need: string, brief: string, chat: string, ask = 'Decide your next message to this supplier now.'): Promise<SupplierTurn | null> {
  const { generateWithTools } = await import('../integrations/anthropic.js');
  const system = [
    'You are Sheikha from Eventana Events (a kids party company in the UAE), talking to a supplier on WhatsApp about a purchase request.',
    'Marsha (operations manager) gave you the brief below and asked you to handle the conversation to the end and only report the result. The owner confirmed this.',
    'RULES:',
    '- Answer the supplier\'s questions using ONLY facts in the brief (machine model, size, power, parts, photos already sent, what we want to know). Never invent a model, size, quantity, budget or address.',
    '- Owner, 9 Dec: if they cannot deliver, or we do not know where they are, ask politely for their location: «ما عليك أمر، ممكن اللوكيشن؟» / "No problem, could you please share your location?" (in their language). Never agree to buy: Jane decides.',
    '- Owner, 9 Dec («كل شوي تقول له to collect… خلاص اتفقوا، ما له داعي تعيد له»): never repeat what was already said or agreed in the chat (what we need, that we will collect, the items). Ask only for the one thing still missing, in one short line.',
    '- If they ask something the brief does not answer (our exact address, a budget, a quantity not given, a decision), say politely you will confirm and get back to them, and put the exact question in ask_marsha.',
    '- Delivery address (owner, 8 Dec): Eventana Events, Al Barsha 2, Street 9B, Dubai. Ask if they deliver there; if they ask our location, give this address.',
    '- Your goal: is it available, how much, and do they deliver to our address. Owner, 8 Dec: ask only «how much», never ask about VAT. Ask for whatever is still missing, one short message.',
    '- Owner, 9 Dec («تقول له كم آخر، عطنا برايس زين»): when THIS supplier writes a price in THE CHAT below, ask ONCE politely for their best final price (never name a price they did not write in this chat) ("What is your best final price?" / «كم آخر سعر؟ عطنا سعر زين»). If they already gave a best/final price, do not ask again.',
    '- Never confirm an order, never agree to pay, never send money details. If they push to order, say Marsha will confirm.',
    '- ONLY what the request asks for (owner, 8 Dec: «ما أبغي نيو ماشين»). For spare parts: never ask about, or for the price of, a new, compatible or replacement machine. If they say the parts are not available or offer a new machine instead, thank them warmly in one line, say we only need the spare parts, and set status not_available.',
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
    priority: 'essential', system, prompt: ask, maxTokens: 6000, maxSteps: 2,
    model: config.anthropic.sheikhaModel, tools: [], runTool: async () => '',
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
/**
 * Owner, 9 Dec («كيف تطرش لجين عن استرحام؟!»): Jane only gets questions about party supplies and equipment. The
 * owner's own requests (typing centres, visa, fines, government, bank, legal) go to Sheem herself, privately.
 */
export const PRIVATE_NEED_RE = /typing|visa|فيزا|تأشير|استرحام|غرام|fine|إقام|اقام|residen|محكم|court|lawyer|محامي|legal|قانون|حكوم|government|ministry|وزار|بنك|bank|loan|قرض|personal|شخصي/i;
export async function askAboutSupplier(phone: string, name: string, need: string, question: string, photos: string[] = []): Promise<void> {
  if (PRIVATE_NEED_RE.test(`${need} ${name}`)) {
    const { sendToSheem } = await import('./sheikhaCustomer.js');
    const { tapNumber } = await import('./sheikha.js');
    const t = `📩 ${name} ${tapNumber(phone)} ردوا على طلبج\n🔸 طلبنا: ${need.slice(0, 200)}\n🔸 قالوا:\n${question.slice(0, 600)}\n↩️ شو أرد عليهم؟`;
    // Review 12 Dec: to the owner through Shamma; at night it waits in her digest, never lost and never to Marsha.
    if (!(await sendToSheem(t).catch(() => false))) await (await import('./ownerTasks.js')).queueOwnerDigest('📩 رد على طلبج', t).catch(() => {});
    return;
  }
  await (await import('./staffRelay.js')).askJaneAboutSupplier(phone, name, need, question, photos).catch((e) => console.error('[supplier-agent] ask Jane failed:', (e as Error).message));
}

/** Jane answered: write to the supplier now with her answer (it is in the brief). */
export async function replySupplierNow(phone: string, name: string): Promise<void> {
  return handleSupplierMessage(phone, name, { afterTeam: true });
}

export async function handleSupplierMessage(phone: string, name: string, opts: { afterTeam?: boolean } = {}): Promise<void> {
  const k = digits(phone).slice(-9);
  if (busy.has(k)) return;
  busy.add(k);
  try {
    if (!(await supplierAutoOn())) return;
    await ensure();
    await new Promise((ok) => setTimeout(ok, 20000));
    const s = await pool.query<{ phone: string; need: string; brief: string | null; line: string | null }>(
      `SELECT phone, need, brief, line FROM ai_suppliers WHERE right(phone, 9) = $1 AND closed_at IS NULL LIMIT 1`, [k]);
    const row = s.rows[0];
    if (!row) return;
    // Owner, 8 Dec: Sheem or Marsha typing in this chat themselves → Sheikha stays out for 30 minutes.
    const staff = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone, 9) = $1 AND direction = 'out' AND sent_by = 'staff' AND created_at > now() - interval '30 minutes' LIMIT 1`, [k]);
    if (staff.rowCount) return;
    // Suppliers sent later from the queue share the brief of the same request.
    const brief = row.brief ?? (await pool.query<{ brief: string }>(`SELECT brief FROM ai_suppliers WHERE need = $1 AND brief IS NOT NULL AND NOT brief_private LIMIT 1`, [row.need])).rows[0]?.brief ?? '';
    // Owner, 7 Dec: «نحن أصلاً ما نستخدم رقم النوتيفيكيشن». A supplier who answered on the system number gets ONE
    // message asking them to continue on 0777, so the owner and Marsha see the chat on the company phone.
    // Audit 11 Dec (…8771, 10 Dec): a supplier who already writes on 0777 is on 0777, whatever the row says; never
    // send them the «please continue on 0777» text from the other number.
    if (row.line !== '0777') {
      const last = await pool.query<{ line: string | null }>(`SELECT line FROM whatsapp_messages WHERE right(regexp_replace(phone,'\\D','','g'), 9) = $1 AND direction = 'in'
          ORDER BY created_at DESC LIMIT 1`, [k]).catch(() => ({ rows: [] as { line: string | null }[] }));
      if (last.rows[0]?.line === '0777') { await pool.query(`UPDATE ai_suppliers SET line = '0777' WHERE phone = $1`, [row.phone]).catch(() => {}); row.line = '0777'; }
    }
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
    const turn = await decideSupplierReply(name, row.need, brief, await thread(row.phone),
      opts.afterTeam ? 'Our team just answered the open question (see the last line of the brief). Write your next message to this supplier with that answer now.' : undefined);
    if (!turn) return;
    // Owner, 8 Dec («قبل لا شيخة ترد… تشوف ردي إذا نحن ردينا»): a staff reply after their last message → stay out.
    const answered = await pool.query(`SELECT 1 FROM whatsapp_messages o WHERE right(o.phone, 9) = $1 AND o.direction = 'out' AND o.sent_by = 'staff'
        AND o.created_at > (SELECT max(created_at) FROM whatsapp_messages i WHERE right(i.phone, 9) = $1 AND i.direction = 'in') LIMIT 1`, [k]);
    if (answered.rowCount) return;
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
    // Owner, 9 Dec («تطرش لجين صورة… تقول لها حصلت هذا لج وهذا السعر، شرايج أقول له أوكي، ومنو اللي بيروح ياخذه، والإمارة»):
    // a price from a supplier goes to Jane right away, with their photo and where they are, for her OK.
    // A private request: wait for their answer to «best final price» before telling Sheem.
    const askingBest = PRIVATE_NEED_RE.test(`${row.need} ${name}`) && /best|final|آخر سعر|اخر سعر/i.test(turn.reply);
    if (turn.price && !turn.ask_marsha && !askingBest) {
      const loc = (await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND body LIKE '%Location pin%' ORDER BY created_at DESC LIMIT 1`, [k]).catch(() => ({ rows: [] as { b: string }[] }))).rows[0]?.b ?? '';
      const photos = (await pool.query<{ url: string }>(`SELECT url FROM wa_media WHERE right(phone,9) = $1 AND kind = 'image' AND url IS NOT NULL AND created_at > now() - interval '3 days' ORDER BY id DESC LIMIT 3`, [k]).catch(() => ({ rows: [] as { url: string }[] }))).rows.map((r) => r.url);
      const q = [`💰 Price: ${turn.price}`, turn.availability && `📦 ${turn.availability}`, turn.lead_time && `⏱️ ${turn.lead_time}`,
        loc ? `📍 ${loc.replace(/^.*?Location pin:\s*/, '')}` : '📍 Location: not known yet (I asked them)',
        'Shall I tell them OK? Who will go to collect it?'].filter(Boolean).join('\n');
      // Owner, 9 Dec: the owner's own requests (visa, typing…) are reported to Sheem in Arabic, without «collect».
      const privateQ = [`💰 السعر: ${turn.price}`, turn.lead_time && `⏱️ ${turn.lead_time}`, 'أقول لهم أوكي؟'].filter(Boolean).join('\n');
      await askAboutSupplier(row.phone, name, row.need, PRIVATE_NEED_RE.test(`${row.need} ${name}`) ? privateQ : q, photos);
    }
    if (turn.ask_marsha) {
      await pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,'question',$3)`, [row.phone, name, turn.ask_marsha]);
      // Owner, 9 Dec: Jane gives her opinion on supplier questions right away (not only in the 4 PM update).
      await askAboutSupplier(row.phone, name, row.need, turn.ask_marsha);
    }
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
       FROM ai_suppliers s WHERE s.last_sent_at > now() - interval '2 days' AND s.closed_at IS NULL ORDER BY s.need, s.name`);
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
    // Owner, 8 Dec: say plainly when a number isn't on WhatsApp, so nobody waits for a reply that can't come.
    const noWa = (await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'out' AND delivery_error LIKE '131026%' LIMIT 1`, [s.phone]).catch(() => ({ rowCount: 0 }))).rowCount;
    const line = `• ${s.name}: ${quote ? `💰 ${quote}` : s.replied ? 'talking, no price yet' : noWa ? '📵 this number isn\'t on WhatsApp, we need another number' : 'no reply yet'}${q ? `\n   ❓ ${q}` : ''}`;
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

/** Owner, 8 Dec: «ترجع تكلمهم من رقم 777… وتسوي فولو أب معاهم لو ما ردوا». */
export const SUPPLIER_FOLLOWUP_ASK = 'They have not answered our last message for more than 12 hours. Write ONE short, polite follow-up that reminds them what we need and asks only for what is still missing (did they find it, how much, do they deliver to our address). Never ask about VAT. Never repeat a question they already answered. Never write internal notes such as "no order, no payment".';
const FOLLOWUP_MAX = 2;
/** The request as the supplier may read it: Marsha's internal notes stay out. */
export const outwardNeed = (need: string) => String(need ?? '').replace(/\s*No order,? no payment\.?/gi, '').trim();

/**
 * Every tick, 10 AM–11 PM Dubai: suppliers asked in the last 7 days who have no price yet.
 * Never reached on 0777 (only the old notification number) → the 0777 inquiry (daily limit and queue apply).
 * Our message unanswered for 12 hours → one follow-up (at most 2): a smart free message while their 0777 chat
 * is open, else the 0777 inquiry template again.
 */
/**
 * Night sweep, 8 Dec: WhatsApp answered «131026 Message undeliverable» / «130472 number is part of an
 * experiment» for some supplier numbers, and 12 hours later the follow-up sent the same template to the
 * same number again (and failed again). Every failed business message counts against the 0777 quality
 * rating. A number whose last message failed for one of these reasons, and who hasn't written to us since,
 * is skipped until they write (they show up in Marsha's list as «couldn't reach»).
 */
export const UNDELIVERABLE_CODES = ['131026', '130472'];
export async function supplierUndeliverable(phone: string): Promise<boolean> {
  const r = await pool.query(
    `SELECT 1 FROM whatsapp_messages w
      WHERE right(w.phone, 9) = right($1, 9) AND w.direction = 'out'
        AND split_part(COALESCE(w.delivery_error, ''), ' ', 1) = ANY($2::text[])
        AND w.created_at > COALESCE((SELECT max(i.created_at) FROM whatsapp_messages i
                                      WHERE right(i.phone, 9) = right($1, 9) AND i.direction = 'in'), '-infinity'::timestamptz)
      LIMIT 1`,
    [digits(phone), UNDELIVERABLE_CODES],
  ).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}

export async function sweepSupplierFollowUps(now = new Date()): Promise<number> {
  const { quietHours } = await import('./suppliers.js');
  if (quietHours(now)) return 0;
  if (!(await supplierAutoOn())) return 0;
  await ensure();
  const d360 = await import('../integrations/d360.js');
  if (!(await d360.supplier0777Ready().catch(() => false))) return 0;
  const rows = await pool.query<{ phone: string; name: string; need: string; brief: string | null; photos: string[]; out777: Date | null; lastOut: Date | null; lastIn: Date | null; in777: Date | null; fups: number; lastFup: Date | null; status: string | null }>(`
    SELECT s.phone, s.name, s.need, COALESCE(s.brief, (SELECT b.brief FROM ai_suppliers b WHERE b.need = s.need AND b.brief IS NOT NULL AND NOT b.brief_private LIMIT 1)) AS brief,
      COALESCE((SELECT array_agg(DISTINCT x) FROM ai_suppliers b, jsonb_array_elements_text(b.pending_photos) x WHERE b.need = s.need), '{}') AS photos,
      (SELECT max(created_at) FROM whatsapp_messages w WHERE right(w.phone,9) = right(s.phone,9) AND w.direction = 'out' AND w.line = '0777') AS "out777",
      (SELECT max(created_at) FROM whatsapp_messages w WHERE right(w.phone,9) = right(s.phone,9) AND w.direction = 'out') AS "lastOut",
      (SELECT max(created_at) FROM whatsapp_messages w WHERE right(w.phone,9) = right(s.phone,9) AND w.direction = 'in') AS "lastIn",
      (SELECT max(created_at) FROM whatsapp_messages w WHERE right(w.phone,9) = right(s.phone,9) AND w.direction = 'in' AND w.line = '0777') AS "in777",
      (SELECT count(*)::int FROM ai_supplier_notes n WHERE right(n.phone,9) = right(s.phone,9) AND n.kind = 'followup' AND n.created_at > now() - interval '7 days') AS fups,
      (SELECT max(created_at) FROM ai_supplier_notes n WHERE right(n.phone,9) = right(s.phone,9) AND n.kind = 'followup') AS "lastFup",
      (SELECT n.text FROM ai_supplier_notes n WHERE right(n.phone,9) = right(s.phone,9) AND n.kind = 'status' ORDER BY n.created_at DESC LIMIT 1) AS status
    FROM ai_suppliers s WHERE s.last_sent_at > now() - interval '7 days' AND s.closed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM ai_supplier_notes n WHERE right(n.phone,9) = right(s.phone,9) AND n.kind = 'quote' AND n.created_at > s.last_sent_at - interval '1 day')
    ORDER BY s.last_sent_at LIMIT 40`);
  const { messageSupplier } = await import('./suppliers.js');
  const WAIT = 12 * 3600 * 1000; // owner, 8 Dec: follow up after 12 hours
  let n = 0, templates = 0;
  for (const s of rows.rows) {
    if (n >= 10) break;
    if (['quoted', 'not_available', 'needs_marsha'].includes(String(s.status ?? ''))) continue;
    if (await supplierUndeliverable(s.phone)) continue;
    const note = (kind: string, text: string) => pool.query(`INSERT INTO ai_supplier_notes (phone, name, kind, text) VALUES ($1,$2,$3,$4)`, [s.phone, s.name, kind, text]).catch(() => {});
    // Never reached from 0777: start the chat there (photos go once they reply).
    if (!s.out777) {
      if (s.fups > 0) continue; // already sent or waiting in the queue
      // Owner, 8 Dec («خلي أطرش لهم الحين»): they were already asked once, so the daily new-chat limit doesn't hold them back.
      const r = await messageSupplier(s.phone, s.name, outwardNeed(s.need), s.photos ?? [], true);
      if (r.ok) { await note('followup', '0777 inquiry sent'); n++; }
      else await note('send_failed', `0777 inquiry: ${r.error ?? 'failed'}`);
      continue;
    }
    const last = s.lastOut ? new Date(s.lastOut).getTime() : 0;
    if (s.lastIn && new Date(s.lastIn).getTime() > last) continue; // they wrote last: the agent answers them
    // A message to them is already waiting in the queue (e.g. the owner's 10 AM follow-up).
    const queued = await pool.query(`SELECT 1 FROM ai_customer_queue WHERE status = 'pending' AND right(phone, 9) = right($1, 9) LIMIT 1`, [s.phone]).catch(() => ({ rowCount: 0 }));
    if (queued.rowCount) continue;
    if (now.getTime() - last < WAIT || s.fups >= FOLLOWUP_MAX) continue;
    if (s.lastFup && now.getTime() - new Date(s.lastFup).getTime() < WAIT) continue;
    const open = s.in777 && now.getTime() - new Date(s.in777).getTime() < 23 * 3600 * 1000;
    let r: { ok: boolean; messageId?: string; error?: string }, body = '';
    if (open) {
      const turn = await decideSupplierReply(s.name, s.need, s.brief ?? '', await thread(s.phone), SUPPLIER_FOLLOWUP_ASK);
      body = turn?.reply ?? '';
      if (!body) continue;
      r = await d360.sendFrom0777(s.phone, body);
    } else {
      if (templates >= 5) continue;
      const t = await d360.sendSupplier0777(s.phone, outwardNeed(s.need));
      body = t.text; r = t; templates++;
    }
    if (r.ok) {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [s.phone, r.messageId ?? `sup-fup-${digits(s.phone)}-${Date.now()}`, body]).catch(() => {});
      await note('followup', body.slice(0, 300));
      n++;
    } else await note('send_failed', `follow-up: ${r.error ?? 'failed'}`);
  }
  return n;
}
