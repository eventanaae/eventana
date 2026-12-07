/**
 * Owner, 7 Dec: «نخلي مهمة الليد اوتو من حد يتواصل على طول شيخه تتواصل معاه واتساب لو في اغراض تعطيه اسعار».
 * Anyone who reaches us through the website (the "leave your number" form, a new account, or a checkout
 * that was not paid) gets one WhatsApp message from Sheikha on 0777 straight away. When they picked items,
 * the message carries the theme, date and the price they saw. Their reply opens the chat, and Sheikha's
 * customer mode answers from there.
 *
 * The first message to someone who never wrote to us must be an approved template (eventana_web_reply).
 * One contact per person per kind; nobody already talking to us in the last 24 hours; never in quiet hours;
 * never team, suppliers or test carts. Each contact is reported once to the owner digest.
 */
import { pool } from '../db/pool.js';

export const WEB_REPLY_TEMPLATE = 'eventana_web_reply';
export const WEB_REPLY_BODIES: Record<'en' | 'ar', { text: string; example: string[] }> = {
  ar: { text: 'هلا {{1}} 🌸 معاكم إيفنتانا، شكراً على تواصلج ويانا من موقعنا. {{2}} ردي علينا هني ونساعدج 🙏',
        example: ['فاطمة', 'حابين نساعدج في التحضير لمناسبتج، شو المناسبة ومتى التاريخ وكم عدد الأطفال؟'] },
  en: { text: 'Hi {{1}} 🌸 This is Eventana, thank you for reaching out through our website. {{2}} Just reply here and we will help 🙏',
        example: ['Sara', 'We would love to help you plan your celebration. What is the occasion, the date and how many kids?'] },
};

/** v2 (owner, 7 Dec): Sheikha introduces herself, no «reply here», no kids count (it may not be a kids party). */
export const WEB_REPLY_TEMPLATE_V2 = 'eventana_web_reply_v2';
export const WEB_REPLY_BODIES_V2: Record<'en' | 'ar', { text: string; example: string[] }> = {
  ar: { text: 'هلا {{1}} 🌸 أنا شيخة من إيفنتانا إيفنتس، شكراً على تواصلج ويانا من موقعنا 💕 {{2}} يسعدنا نرتب لج مناسبتج من الألف للياء، ونكون وياج خطوة بخطوة لين تطلع أحلى من ما تتخيلين 🎈',
        example: ['فاطمة', 'شو المناسبة ومتى التاريخ؟'] },
  en: { text: "Hi {{1}} 🌸 I'm Sheikha from Eventana Events, thank you for reaching out through our website 💕 {{2}} We'd love to plan it for you from A to Z and be with you every step of the way 🎈",
        example: ['Sara', "What's the occasion and the date?"] },
};

const AR = /[؀-ۿ]/;
const p9 = (p: string) => String(p ?? '').replace(/\D/g, '').slice(-9);
const TEST_NAMES = /^(x+|test.*|jsnsjsjs|asdf.*)$/i;
const START_KEY = 'web_lead_auto_since';

export function langFor(name: string, text = ''): 'ar' | 'en' {
  return AR.test(`${name} ${text}`) ? 'ar' : 'en';
}
export function firstName(name: string): string {
  return String(name ?? '').replace(/[‎‏]/g, '').trim().split(/\s+/)[0] ?? '';
}
// Owner, 7 Dec: the occasion and the date are enough (no kids count: it may not be a kids party).
const ASK: Record<'ar' | 'en', string> = {
  ar: 'شو المناسبة ومتى التاريخ؟',
  en: "What's the occasion and the date?",
};
/** The sentence that goes in {{2}}. Template parameters can't hold line breaks or long runs of spaces. */
export function leadLine(kind: 'form' | 'account' | 'cart', lang: 'ar' | 'en', cart?: { theme?: string | null; date?: string | null; price?: number | null }): string {
  if (kind === 'cart' && cart) {
    const date = cart.date ? new Date(`${cart.date}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-AE' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : '';
    const price = cart.price ? Math.round(cart.price).toLocaleString('en-US') : '';
    if (lang === 'ar') return [`شفنا إنج اخترتي${cart.theme ? ` ثيم ${cart.theme}` : ' حفلة'}${date ? ` بتاريخ ${date}` : ''}${price ? ` والمجموع ${price} درهم` : ''}.`, 'تبين نكمل لج الحجز أو عندج أي سؤال؟'].join(' ');
    return [`We saw you picked${cart.theme ? ` the ${cart.theme} theme` : ' a party'}${date ? ` for ${date}` : ''}${price ? `, total AED ${price}` : ''}.`, 'Shall we complete the booking for you, or do you have a question?'].join(' ');
  }
  if (kind === 'form') return lang === 'ar' ? `وصلنا طلبج. ${ASK.ar}` : `We got your request. ${ASK.en}`;
  return ASK[lang];
}
const clean = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 900);

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_web_lead_contacts (
    id BIGSERIAL PRIMARY KEY, ref TEXT UNIQUE NOT NULL, phone TEXT NOT NULL, kind TEXT NOT NULL, name TEXT, lang TEXT,
    line TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT, message_id TEXT, tries INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`);
  ready = true;
}

async function since(): Promise<string> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = $1`, [START_KEY]).catch(() => ({ rows: [] as { v: string }[] }));
  if (r.rows[0]?.v) return r.rows[0].v;
  // First run: start from now, so the old backlog is never blasted. Old leads are handled one by one by the owner's order.
  const now = new Date().toISOString();
  await pool.query(`INSERT INTO settings (key, value) VALUES ($1, to_jsonb($2::text)) ON CONFLICT (key) DO NOTHING`, [START_KEY, now]).catch(() => {});
  return now;
}

export async function autoOn(): Promise<boolean> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'web_lead_auto'`).catch(() => ({ rows: [] as { v: string }[] }));
  return (r.rows[0]?.v ?? 'on') !== 'off';
}

let langCache: { at: number; ok: Set<string> } | null = null;
export async function webReplyLangs(): Promise<Set<string>> {
  if (langCache && Date.now() - langCache.at < 600000) return langCache.ok;
  const { listTemplates360 } = await import('../integrations/d360.js');
  const t = await listTemplates360().catch(() => []);
  const ok = new Set(t.filter((x) => (x.name === WEB_REPLY_TEMPLATE || x.name === WEB_REPLY_TEMPLATE_V2) && x.status.toLowerCase() === 'approved').map((x) => x.language.slice(0, 2)));
  const v2 = new Set(t.filter((x) => x.name === WEB_REPLY_TEMPLATE_V2 && x.status.toLowerCase() === 'approved').map((x) => x.language.slice(0, 2)));
  langCache = { at: Date.now(), ok }; v2Cache = v2;
  return ok;
}
let v2Cache: Set<string> = new Set();

/** Add a contact to send (idempotent by ref). Returns false when that ref was already added. */
export async function addWebLead(ref: string, phone: string, kind: string, name: string, lang: 'ar' | 'en', line: string): Promise<boolean> {
  await ensure();
  const r = await pool.query(`INSERT INTO ai_web_lead_contacts (ref, phone, kind, name, lang, line) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (ref) DO NOTHING`,
    [ref, String(phone).replace(/\D/g, ''), kind, name || null, lang, clean(line)]);
  return (r.rowCount ?? 0) > 0;
}

/** Find new website leads since the switch-on time and add them. */
export async function collectWebLeads(): Promise<number> {
  await ensure();
  const from = await since();
  let n = 0;
  const forms = await pool.query<{ id: string; phone: string; name: string | null; notes: string | null }>(
    `SELECT id::text, phone, name, notes FROM whatsapp_leads WHERE source_headline = 'Website enquiry' AND created_at > $1::timestamptz`, [from]).catch(() => ({ rows: [] as any[] }));
  for (const f of forms.rows) {
    const lang = langFor(f.name ?? '', f.notes ?? '');
    if (await addWebLead(`form:${f.id}`, f.phone, 'form', firstName(f.name ?? ''), lang, leadLine('form', lang))) n++;
  }
  // A new account with no booking after 30 minutes.
  const acc = await pool.query<{ id: string; phone: string; name: string | null }>(
    `SELECT c.id::text, c.phone, c.name FROM customers c WHERE c.origin IS NULL AND c.registered_at > $1::timestamptz
        AND c.registered_at < now() - interval '30 minutes' AND c.phone IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id)`, [from]).catch(() => ({ rows: [] as any[] }));
  for (const a of acc.rows) {
    const lang = langFor(a.name ?? '');
    if (await addWebLead(`account:${a.id}`, a.phone, 'account', firstName(a.name ?? ''), lang, leadLine('account', lang))) n++;
  }
  // A checkout not paid within 45 minutes, and no paid booking from that customer since. One per customer per 3 days.
  const carts = await pool.query<{ cid: string; phone: string; name: string | null; theme: string | null; date: string | null; price: number; day: string }>(
    `SELECT DISTINCT ON (o.customer_id) o.customer_id::text cid, c.phone, c.name, t.name theme, o.cart->>'eventDate' date, o.total_fils / 100.0 price,
            to_char(o.created_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') day
       FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN themes t ON t.id = o.cart->>'themeId'
      WHERE COALESCE(o.source, 'app') = 'app' AND o.kind = 'booking' AND o.status IN ('awaiting_payment', 'cancelled')
        AND o.created_at > $1::timestamptz AND o.created_at < now() - interval '45 minutes' AND c.phone IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM orders p WHERE p.customer_id = o.customer_id AND p.kind = 'booking'
                         AND p.status IN ('paid', 'confirmed', 'completed', 'processing') AND p.created_at >= o.created_at)
      ORDER BY o.customer_id, o.created_at DESC`, [from]).catch(() => ({ rows: [] as any[] }));
  for (const c of carts.rows) {
    const recent = await pool.query(`SELECT 1 FROM ai_web_lead_contacts WHERE kind = 'cart' AND right(phone, 9) = $1 AND created_at > now() - interval '3 days' LIMIT 1`, [p9(c.phone)]);
    if (recent.rowCount) continue;
    const lang = langFor(c.name ?? '');
    if (await addWebLead(`cart:${c.cid}:${c.day}`, c.phone, 'cart', firstName(c.name ?? ''), lang, leadLine('cart', lang, { theme: c.theme, date: c.date, price: Number(c.price) }))) n++;
  }
  return n;
}

export async function sendWebReply0777(to: string, lang: 'ar' | 'en', name: string, line: string): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  await webReplyLangs();
  const v2 = v2Cache.has(lang);
  const tpl = v2 ? WEB_REPLY_TEMPLATE_V2 : WEB_REPLY_TEMPLATE;
  const params = [name || (lang === 'ar' ? 'يا قلبي' : 'there'), clean(line)];
  const text = (v2 ? WEB_REPLY_BODIES_V2 : WEB_REPLY_BODIES)[lang].text.replace('{{1}}', params[0]!).replace('{{2}}', params[1]!);
  const { d360Key } = await import('../integrations/d360.js');
  const k = await d360Key();
  if (!k) return { ok: false, error: 'd360_key_missing', text };
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'template',
        template: { name: tpl, language: { code: lang }, components: [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: t })) }] } }),
    });
    if (res.ok) { const j = (await res.json()) as { messages?: Array<{ id?: string }> }; return { ok: true, messageId: j.messages?.[0]?.id, text }; }
    return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}`, text };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300), text }; }
}

/** Why a pending contact should be dropped instead of sent (null = send it). */
async function skipReason(phone: string, name: string | null): Promise<string | null> {
  if (TEST_NAMES.test(String(name ?? '').trim())) return 'test';
  const { isInternal } = await import('./sheikhaCustomer.js');
  if (await isInternal(phone)) return 'internal';
  // Already talking to us (either side) in the last 24 hours: Sheikha or Marsha answers in that chat.
  const live = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone, 9) = $1 AND created_at > now() - interval '24 hours' LIMIT 1`, [p9(phone)]);
  if (live.rowCount) return 'in_chat';
  const opted = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone, 9) = $1 AND direction = 'in' AND body ILIKE ANY (ARRAY['%إيقاف العروض%','%stop promotions%']) LIMIT 1`, [p9(phone)]);
  if (opted.rowCount) return 'opted_out';
  return null;
}

let busy = false;
/** Every 5 minutes (reconcile): find new website leads, then send what is due. */
export async function sweepWebLeads(): Promise<{ added: number; sent: number }> {
  if (busy || !(await autoOn())) return { added: 0, sent: 0 };
  busy = true;
  try {
    const added = await collectWebLeads();
    const { quietHours } = await import('./customerQueue.js');
    if (quietHours()) return { added, sent: 0 };
    const langs = await webReplyLangs();
    const due = await pool.query<{ id: string; phone: string; name: string | null; lang: 'ar' | 'en'; line: string; kind: string; tries: number }>(
      `UPDATE ai_web_lead_contacts SET tries = tries + 1 WHERE id IN (
         SELECT id FROM ai_web_lead_contacts WHERE status = 'pending' ORDER BY id LIMIT 5 FOR UPDATE SKIP LOCKED)
       RETURNING id::text, phone, name, lang, line, kind, tries`);
    let sent = 0;
    for (const m of due.rows) {
      const why = await skipReason(m.phone, m.name);
      if (why) { await pool.query(`UPDATE ai_web_lead_contacts SET status = 'skipped', error = $2 WHERE id = $1`, [m.id, why]); continue; }
      const lang: 'ar' | 'en' = langs.has(m.lang) ? m.lang : langs.has('ar') ? 'ar' : 'en';
      if (!langs.has(lang)) { await pool.query(`UPDATE ai_web_lead_contacts SET tries = tries - 1 WHERE id = $1`, [m.id]); continue; } // template not approved yet: wait
      const r = await sendWebReply0777(m.phone, lang, m.name ?? '', lang === m.lang ? m.line : leadLine(m.kind === 'cart' ? 'account' : (m.kind as 'form' | 'account'), lang));
      if (r.ok) {
        sent++;
        await pool.query(`UPDATE ai_web_lead_contacts SET status = 'sent', sent_at = now(), message_id = $2, error = NULL WHERE id = $1`, [m.id, r.messageId ?? null]);
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [m.phone, r.messageId ?? `weblead-${m.id}`, r.text]).catch(() => {});
        const { queueOwnerDigest } = await import('./ownerTasks.js');
        const what = m.kind === 'cart' ? 'ما كملت الدفع' : m.kind === 'form' ? 'عبت نموذج الموقع' : m.kind === 'manual' ? 'ليد قديم من الموقع' : 'سوت حساب في الموقع';
        await queueOwnerDigest('🌐 ليد من الموقع', `${m.name || 'زبونة'} (${what}): شيخة تواصلت معاها في الواتساب. ${m.line}`).catch(() => {});
      } else {
        await pool.query(`UPDATE ai_web_lead_contacts SET error = $2, status = CASE WHEN $3 >= 3 THEN 'failed' ELSE 'pending' END WHERE id = $1`, [m.id, r.error ?? 'failed', m.tries]);
      }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
    return { added, sent };
  } finally { busy = false; }
}
