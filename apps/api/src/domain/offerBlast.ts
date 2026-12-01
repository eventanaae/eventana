import { pool } from '../db/pool.js';

/**
 * Owner, 29 Nov: «تشوف كل المحادثات اللي موجوده في الواتساب وكل العملاء اللي كلمونا وماحجزو وتطرش لهم،
 * حرصا يكون بس للعملاء مب للشخص اللي الغى او موظفين او سبلاير». One time, once the offer message
 * is approved. Each chat is read and classified first; only real party enquiries get it.
 * Sent in daily batches (newest chats first) so the main number keeps its good standing.
 */
const DAILY_CAP = 100;
const OFFER = { ar: 'توصيل مجاني + خصم 10%', en: 'Free delivery + 10% off' };

/** Everyone who wrote to us, minus anyone with a booking/order (incl. cancelled) and the team, suppliers, drivers. */
async function rawCandidates(): Promise<Array<{ phone: string; p9: string; last_at: string }>> {
  const r = await pool.query<{ phone: string; p9: string; last_at: string }>(`
    WITH ins AS (
      SELECT right(regexp_replace(phone,'\\D','','g'),9) p9, max(phone) phone, max(created_at) last_at
        FROM whatsapp_messages WHERE direction='in' GROUP BY 1),
    cust AS (
      SELECT right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) p9 FROM customers c
       WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id=c.id) OR EXISTS (SELECT 1 FROM events e WHERE e.customer_id=c.id)
      UNION SELECT right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) FROM customers c WHERE EXISTS (SELECT 1 FROM events e WHERE e.customer_id=c.id)
      UNION SELECT right(phone,9) FROM whatsapp_leads WHERE status IN ('booked','confirmed')),
    internal AS (
      SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) p9 FROM team_members
      UNION SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) FROM part_timers
      UNION SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) FROM drivers
      UNION SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) FROM suppliers
      UNION SELECT unnest(array['564500777','566069616','564534077']))
    SELECT i.phone, i.p9, i.last_at FROM ins i
     WHERE i.phone ~ '^9715' AND i.p9 NOT IN (SELECT p9 FROM cust WHERE p9 IS NOT NULL) AND i.p9 NOT IN (SELECT p9 FROM internal WHERE p9 IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM ai_offer_blast b WHERE b.phone9 = i.p9)
       AND NOT EXISTS (SELECT 1 FROM ai_followup_offers f WHERE f.phone9 = i.p9)
     ORDER BY i.last_at DESC`);
  return r.rows;
}

async function chatText(phone: string): Promise<string> {
  const r = await pool.query<{ direction: string; body: string }>(
    `(SELECT direction, body, created_at FROM whatsapp_messages WHERE phone = $1 AND body <> '' ORDER BY created_at ASC LIMIT 6)
     UNION (SELECT direction, body, created_at FROM whatsapp_messages WHERE phone = $1 AND body <> '' ORDER BY created_at DESC LIMIT 6)
     ORDER BY created_at`, [phone]);
  // Audit 30 Nov: slicing could cut an emoji in half (a lone surrogate), which made the whole
  // AI request invalid JSON and stopped the sorting after 60 chats. Slice by code points.
  const cut = (s: string, n: number) => Array.from(s).slice(0, n).join('');
  return cut(r.rows.map((m) => `${m.direction === 'in' ? 'C' : 'US'}: ${cut(m.body.replace(/\s+/g, ' '), 160)}`).join('\n'), 1800)
    .replace(/[\uD800-\uDFFF]/g, '');
}

/** Read each chat and decide: a real party enquiry that didn't book, or not. Idempotent. */
export async function prepareOfferBlast(max = 700): Promise<{ checked: number; leads: number; skipped: number }> {
  const { generateStructured } = await import('../integrations/anthropic.js');
  const { isInternal } = await import('./sheikhaCustomer.js');
  const all = (await rawCandidates()).slice(0, max);
  let leads = 0, skipped = 0, failedBatches = 0;
  for (let i = 0; i < all.length; i += 20) {
    const batch = [];
    for (const c of all.slice(i, i + 20)) {
      if (await isInternal(c.phone).catch(() => true)) {
        await pool.query(`INSERT INTO ai_offer_blast (phone9, phone, status, reason) VALUES ($1,$2,'skipped','internal') ON CONFLICT DO NOTHING`, [c.p9, c.phone]); skipped++; continue;
      }
      batch.push({ ...c, chat: await chatText(c.phone) });
    }
    if (!batch.length) continue;
    const out = await generateStructured({
      priority: 'normal', maxTokens: 3000,
      system: [
        'You sort WhatsApp chats of Eventana, a UAE kids-party and event decoration company.',
        'For each chat decide if the person is a CUSTOMER who asked about a party/event/decoration and did NOT book.',
        'Say lead=false for: suppliers, shops, vendors, job seekers, recruiters, staff, drivers, partners, other businesses, spam, wrong numbers,',
        'anyone who booked or paid, anyone who cancelled, anyone who said they are not interested or booked elsewhere, angry or complaining customers, and empty chats with no party question.',
        'lang = "ar" if the customer wrote mostly in Arabic, else "en". name = the customer\'s first name if they said it or signed it, else "".',
      ].join('\n'),
      prompt: batch.map((b, k) => `#${k}\n${b.chat || '(no text)'}`).join('\n\n'),
      tool: { name: 'sort', description: 'One entry per chat number.', input_schema: { type: 'object', properties: { chats: { type: 'array', items: { type: 'object', properties: {
        n: { type: 'integer' }, lead: { type: 'boolean' }, lang: { type: 'string', enum: ['ar', 'en'] }, name: { type: 'string' }, reason: { type: 'string', description: 'a few words' },
      }, required: ['n', 'lead', 'lang'] } } }, required: ['chats'] } },
    });
    const rows = (out?.chats as Array<{ n: number; lead: boolean; lang: string; name?: string; reason?: string }> | undefined) ?? [];
    if (!rows.length) { failedBatches++; if (failedBatches >= 3) break; continue; } // skip a bad batch; stop only if the AI keeps failing
    for (const x of rows) {
      const b = batch[x.n]; if (!b) continue;
      const nm = /^[\p{L}]{2,20}$/u.test(String(x.name ?? '').trim()) ? String(x.name).trim() : null;
      await pool.query(`INSERT INTO ai_offer_blast (phone9, phone, name, lang, status, reason) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [b.p9, b.phone, nm, x.lang === 'ar' ? 'ar' : 'en', x.lead ? 'pending' : 'skipped', String(x.reason ?? '').slice(0, 120)]);
      if (x.lead) leads++; else skipped++;
    }
  }
  return { checked: all.length, leads, skipped };
}

export async function offerBlastStatus(): Promise<Record<string, number>> {
  const r = await pool.query<{ status: string; n: string }>(`SELECT status, count(*) n FROM ai_offer_blast GROUP BY 1`);
  return Object.fromEntries(r.rows.map((x) => [x.status, Number(x.n)]));
}

/** Daily batches between 11:00 and 20:00 Dubai, once the offer message is approved. */
export async function sweepOfferBlast(): Promise<void> {
  const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
  if (h < 11 || h >= 20) return;
  if (await offerPaused()) return;
  const today = await pool.query<{ n: string }>(`SELECT count(*) n FROM ai_offer_blast WHERE status IN ('sent','failed') AND sent_at > now() - interval '20 hours'`);
  const room = DAILY_CAP - Number(today.rows[0]?.n ?? 0);
  if (room <= 0) return;
  const { listTemplates360, OFFER_TEMPLATE, sendOffer0777 } = await import('../integrations/d360.js');
  const approved = new Set((await listTemplates360()).filter((t) => t.name === OFFER_TEMPLATE && /approved/i.test(t.status)).map((t) => t.language));
  if (!approved.size) return;
  const due = await pool.query<{ phone9: string; phone: string; name: string | null; lang: 'en' | 'ar' }>(
    `SELECT b.phone9, b.phone, b.name, b.lang FROM ai_offer_blast b
      WHERE b.status = 'pending'
        AND NOT EXISTS (SELECT 1 FROM customers c JOIN events e ON e.customer_id = c.id WHERE right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = b.phone9)
        -- Audit 30 Nov: never in the middle of a live chat (Marsha may be negotiating right now), and never
        -- on top of the offer Sheikha already sent by hand (the offer goes once). Live chats stay pending for a later batch.
        AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE right(m.phone, 9) = b.phone9 AND m.created_at > now() - interval '24 hours')
        AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone, 9) = b.phone9
                         AND o.direction = 'out' AND o.sent_by = 'agent' AND o.created_at > '2026-11-29'
                         AND o.body ~ '10 ?%')
      ORDER BY b.created_at LIMIT $1`, [Math.min(room, 25)]);
  if (!due.rowCount) return;
  let sent = 0, failed = 0;
  for (const c of due.rows) {
    const lang = approved.has(c.lang) ? c.lang : (approved.has('en') ? 'en' : 'ar');
    const r = await sendOffer0777(c.phone, lang, c.name ?? (lang === 'ar' ? 'فيكم' : 'there'), OFFER[lang]);
    await pool.query(`UPDATE ai_offer_blast SET status = $2, error = $3, sent_at = now() WHERE phone9 = $1`, [c.phone9, r.ok ? 'sent' : 'failed', r.ok ? null : (r.error ?? '').slice(0, 300)]);
    if (r.ok) {
      sent++;
      await pool.query(`INSERT INTO ai_followup_offers (phone9, phone, lang, ok) VALUES ($1,$2,$3,true) ON CONFLICT (phone9) DO NOTHING`, [c.phone9, c.phone, lang]).catch(() => {});
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [c.phone, r.messageId ?? `blast-${Date.now()}`, r.text]).catch(() => {});
    } else failed++;
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  const left = await pool.query<{ n: string }>(`SELECT count(*) n FROM ai_offer_blast WHERE status = 'pending'`);
  const tuesday = (await (await import('./staffDays.js')).marshaOff()).off; // her day off, from the system
  if (!tuesday && (sent || failed)) {
    const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
    const { COMPANY } = await import('./sheikha.js');
    await sendWhatsAppText({ to: COMPANY, fromStaff: true, allowCompanyPhone: true,
      body: `🎁 Sheem's offer: sent to ${sent} more people who messaged us and didn't book${failed ? ` (${failed} couldn't be reached)` : ''}. ${Number(left.rows[0]?.n ?? 0)} left, they go in the next batches. Their replies come to you as usual 💕` }).catch(() => {});
  }
}

/** Owner, 30 Nov: pause/resume all offer sends (one-time and 3-day) while the wording is reviewed. */
export async function offerPaused(): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM app_kv WHERE k = 'offer_sends_paused'`).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}
export async function setOfferPaused(paused: boolean): Promise<void> {
  if (paused) await pool.query(`INSERT INTO app_kv (k) VALUES ('offer_sends_paused') ON CONFLICT DO NOTHING`);
  else await pool.query(`DELETE FROM app_kv WHERE k = 'offer_sends_paused'`);
}
