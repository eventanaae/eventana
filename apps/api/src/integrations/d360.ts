/**
 * Sending FROM the main number 0777 through 360dialog (coexistence). Needs
 * D360_API_KEY in the API environment. Without it, sending is unavailable and
 * Sheikha stays in shadow mode (drafts only).
 */
let dbKey: string | null = null;
async function key(): Promise<string | null> {
  if (process.env.D360_API_KEY) return process.env.D360_API_KEY;
  if (!dbKey) { const { getSecret } = await import('../domain/appSecrets.js'); dbKey = await getSecret('d360_api_key'); }
  return dbKey;
}
export async function d360Ready(): Promise<boolean> { return Boolean(await key()); }
/** The 360dialog key, for media downloads. Never log it. */
export async function d360Key(): Promise<string | null> { return key(); }
/** Sync check kept for old callers: true only when the env var is set. Prefer d360Ready(). */
export function d360Enabled(): boolean { return Boolean(process.env.D360_API_KEY) || Boolean(dbKey); }

/**
 * True when the customer wrote to 0777 in the last 24 hours (WhatsApp's free-text window).
 * Audit 11 Dec: only a message on 0777 opens the 0777 window (a message to the Meta line does not; …3917 on 7 Dec
 * failed with 131047), and a database error counts as closed, never as open.
 */
export async function inWindow24h(phone: string): Promise<boolean> {
  const { pool } = await import('../db/pool.js');
  const r = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND line = '0777' AND right(regexp_replace(phone,'\\D','','g'), 9) = right($1, 9)
      AND created_at > now() - interval '23 hours 50 minutes' LIMIT 1`, [String(phone).replace(/\D/g, '')]).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}

/**
 * Owner, 11 Dec (review: queue row 137, «🌸 أنا شيخة ✅ Noted…» landed in the owner's own chat with Marsha): nothing
 * Sheikha sends from 0777 ever goes to the owner (her chat with Marsha), to 0777 itself or to the system number.
 * Notes for the owner go through Shamma on Shamma's number; notes for Marsha go to her Sheikha chat.
 */
export const BLOCKED_0777_RECIPIENTS: readonly string[] = ['566069616', '564500777', '564534077'];
export function blocked0777(to: string): boolean { return BLOCKED_0777_RECIPIENTS.includes(String(to ?? '').replace(/\D/g, '').slice(-9)); }

export async function sendFrom0777(to: string, body: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  // Sweep 12 Dec: an empty text is never sent (and never counted as sent).
  if (!String(body ?? '').trim()) return { ok: false, error: 'empty_body' };
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient' };
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing' };
  // Owner, 29 Nov: 2 of 3 offer messages failed with 429 "Too many requests for one number"
  // when sent back to back. Space sends and retry a 429 with backoff.
  for (let attempt = 0; ; attempt++) {
    const r = await sendOnce(k, to, body);
    if (r.ok || !r.error?.startsWith('429') || attempt >= 4) return r;
    await new Promise((ok) => setTimeout(ok, [3000, 8000, 15000, 30000][attempt]));
  }
}

async function sendOnce(k: string, to: string, body: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'text', text: { body: body.slice(0, 4000) } }),
    });
    if (!res.ok) return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    const j = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: j.messages?.[0]?.id };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}

/**
 * Owner, 29 Nov («تمام رسالة عرض جاهزه»): a WhatsApp-approved offer message on 0777, so an offer
 * reaches a customer even when they haven't written to us in the last 24 hours.
 */
export const OFFER_TEMPLATE = 'eventana_offer_short'; // owner, 30 Nov: short, so WhatsApp never hides it behind «Read more» // a deleted name can't be reused for weeks
export const OLD_OFFER_TEMPLATE = 'eventana_offer';
/** Owner, 29 Nov: for people who messaged us and didn't book. Min AED 3,000; always ends tomorrow 11 PM. */
const OFFER_BODIES: Record<'en' | 'ar', { text: string; example: [string, string, string]; buttons: [string, string] }> = {
  ar: { text: 'هلا {{1}} 💕 عرض خاص لحفلتكم الياية من إيفنتانا 🎈\n🎁 {{2}} على الحجوزات من 3,000 درهم وفوق\n⏳ العرض يخلص باجر {{3}} الساعة 11 المسا',
        example: ['فاطمة', 'توصيل مجاني + خصم 10%', 'الثلاثاء 1 ديسمبر'], buttons: ['ايه أبي أحجز', 'عندي سؤال'] },
  en: { text: "Hi {{1}} 💕 A special offer from Eventana for your upcoming party 🎈\n🎁 {{2}} on bookings of AED 3,000+\n⏳ Ends tomorrow {{3}} at 11 PM",
        example: ['Fatima', 'Free delivery + 10% off', 'Tue 1 Dec'], buttons: ['Yes, book it', 'I have a question'] },
};

/** Tomorrow's date in Dubai, written for the customer («الثلاثاء ١ ديسمبر» / «Tue 1 Dec»). */
export function tomorrowText(lang: 'en' | 'ar', now = new Date()): string {
  const d = new Date(now.getTime() + 4 * 3600 * 1000 + 24 * 3600 * 1000);
  if (lang === 'en') return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const n = String(d.getUTCDate()); // owner, 29 Nov: English digits
  return `${days[d.getUTCDay()]} ${n} ${months[d.getUTCMonth()]}`;
}

export async function deleteTemplate360(name: string): Promise<{ ok: boolean; status: number }> {
  const k = await key();
  if (!k) return { ok: false, status: 0 };
  const res = await fetch(`https://waba-v2.360dialog.io/v1/configs/templates/${encodeURIComponent(name)}`, { method: 'DELETE', headers: { 'D360-API-KEY': k }, signal: AbortSignal.timeout(20000) }).catch(() => null);
  return { ok: Boolean(res?.ok), status: res?.status ?? 0 };
}

export async function createOfferTemplates(): Promise<Array<{ lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ lang: '-', ok: false, body: 'd360_key_missing' }];
  const out = [];
  for (const lang of ['en', 'ar'] as const) {
    const b = OFFER_BODIES[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: OFFER_TEMPLATE, category: 'MARKETING', language: lang, allow_category_change: true,
        components: [{ type: 'BODY', text: b.text, example: { body_text: [b.example] } },
          { type: 'BUTTONS', buttons: b.buttons.map((t) => ({ type: 'QUICK_REPLY', text: t })) }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 1200) });
  }
  return out;
}

/**
 * Owner, 7 Dec: Sheikha asked 8 booked customers for missing details and WhatsApp blocked all of them
 * (no message from them in 24h). This approved UTILITY message carries the question and reaches them any time.
 */
export const BOOKING_Q_TEMPLATE = 'eventana_booking_question';
export const BOOKING_Q_BODIES: Record<'en' | 'ar', { text: string; example: string[] }> = {
  en: { text: 'Hi {{1}} 😊 This is Eventana about your party on {{2}}. To prepare everything we need one detail: {{3}}. Please reply here 🙏',
        example: ['Fatima', 'Sat 12 Dec', 'please send the location pin and the start time'] },
  ar: { text: 'هلا {{1}} 😊 معاكم إيفنتانا بخصوص حفلتكم يوم {{2}}. عشان نجهز كل شي نحتاج تفصيل بسيط: {{3}}. ردوا علينا هني 🙏',
        example: ['فاطمة', 'السبت 12 ديسمبر', 'طرشوا لنا لوكيشن البيت ووقت بداية الحفلة'] },
};
export async function createBookingQuestionTemplates(): Promise<Array<{ lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ lang: '-', ok: false, body: 'd360_key_missing' }];
  const out = [];
  for (const lang of ['en', 'ar'] as const) {
    const b = BOOKING_Q_BODIES[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: BOOKING_Q_TEMPLATE, category: 'UTILITY', language: lang, allow_category_change: false,
        components: [{ type: 'BODY', text: b.text, example: { body_text: [b.example] } }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 1200) });
  }
  return out;
}
let bqCache: { at: number; ok: Set<string> } | null = null;
/** Languages in which the booking-question template is approved (cached 10 min). */
export async function bookingQuestionLangs(): Promise<Set<string>> {
  if (bqCache && Date.now() - bqCache.at < 600000) return bqCache.ok;
  const t = await listTemplates360().catch(() => []);
  const ok = new Set(t.filter((x) => x.name === BOOKING_Q_TEMPLATE && x.status.toLowerCase() === 'approved').map((x) => x.language.slice(0, 2)));
  bqCache = { at: Date.now(), ok };
  return ok;
}
/**
 * Owner, 7 Dec: the template already says «Hi {{1}} … This is Eventana about your party on {{2}} … one detail: {{3}}. Please reply here».
 * Sheikha writes a whole message, so strip its own greeting, "this is Eventana", the party date and the thanks,
 * and keep only the question itself. The customer's name moves to {{1}} when it was only in the greeting.
 */
export function cleanBookingQuestion(question: string, name = ''): { name: string; question: string } {
  let q = String(question ?? '').replace(/\s+/g, ' ').trim();
  let n = String(name ?? '').trim();
  const greet = /^(?:hi|hello|hey|dear|هلا|هلا والله|مرحبا|أهلاً|اهلا)\s*([^\s,،.!🎈🌿💕💖😊]*)?\s*[,،.!]?\s*(?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\s*)*/iu;
  const m = greet.exec(q);
  if (m) { if (!n && m[1] && !/^(dear|there|all)$/i.test(m[1])) n = m[1]; q = q.slice(m[0].length).trim(); }
  q = q.replace(/^(?:this is|it'?s|we are|معاكم|معج|معك)\s+(?:eventana|إيفنتانا|ايفنتانا)[^.!،,]*[.!،,]?\s*(?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\s*)*/iu, '').trim();
  q = q.replace(/^(?:for|about|regarding)\s+your\s+(?:party|event|celebration)[^,]*,\s*/i, '').trim();
  q = q.replace(/^(?:بخصوص|عشان)\s+حفلت(?:كم|ج|ك)[^،,]*[،,]\s*/u, '').trim();
  q = q.replace(/\s*(?:thank you|thanks|شكراً|شكرا)[^.!?]*[.!]*\s*(?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\s*)*$/iu, '').trim();
  q = q.replace(/[.!؟?\s]+$/u, '');
  if (q && /^[A-Z][a-z]/.test(q) && !/^I\b/.test(q)) q = q[0]!.toLowerCase() + q.slice(1);
  return { name: n, question: q.slice(0, 300) };
}

/** Owner, 7 Dec («المسج وايد طويل»): a short version — greeting, the party date, the question. Used once Meta approves it. */
export const BOOKING_Q_SHORT_TEMPLATE = 'eventana_booking_q_short';
export const BOOKING_Q_SHORT_BODIES: Record<'en' | 'ar', { text: string; example: string[] }> = {
  en: { text: 'Hi {{1}} 🌸 About your party on {{2}}: {{3}}? 🙏', example: ['Salama', 'Sat 12 Dec', 'could you share the location pin'] },
  ar: { text: 'هلا {{1}} 🌸 بخصوص حفلتكم يوم {{2}}: {{3}}؟ 🙏', example: ['سلامة', 'السبت ١٢ ديسمبر', 'ممكن ترسلين لوكيشن المكان'] },
};
export async function createBookingQShortTemplates(): Promise<Array<{ lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ lang: '-', ok: false, body: 'd360_key_missing' }];
  const existing = await listTemplates360().catch(() => []);
  const out = [];
  for (const lang of ['ar', 'en'] as const) {
    if (existing.some((e) => e.name === BOOKING_Q_SHORT_TEMPLATE && e.language.startsWith(lang))) { out.push({ lang, ok: true, body: 'exists' }); continue; }
    const b = BOOKING_Q_SHORT_BODIES[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: BOOKING_Q_SHORT_TEMPLATE, category: 'UTILITY', language: lang, allow_category_change: false,
        components: [{ type: 'BODY', text: b.text, example: { body_text: [b.example] } }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 400) });
  }
  return out;
}
let shortCache: { at: number; ok: Set<string> } | null = null;
async function bookingQShortLangs(): Promise<Set<string>> {
  if (shortCache && Date.now() - shortCache.at < 600000) return shortCache.ok;
  const t = await listTemplates360().catch(() => []);
  const ok = new Set(t.filter((x) => x.name === BOOKING_Q_SHORT_TEMPLATE && x.status.toLowerCase() === 'approved').map((x) => x.language.slice(0, 2)));
  shortCache = { at: Date.now(), ok };
  return ok;
}

export async function sendBookingQuestion0777(to: string, lang: 'en' | 'ar', name: string, date: string, question: string): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  const c = cleanBookingQuestion(question, name);
  const useShort = (await bookingQShortLangs()).has(lang);
  const tpl = useShort ? BOOKING_Q_SHORT_TEMPLATE : BOOKING_Q_TEMPLATE;
  const q3 = (c.question || question.replace(/\s+/g, ' ').trim().slice(0, 300)).replace(/[?؟]+$/u, '');
  const params = [c.name || (lang === 'ar' ? 'حبيبتي' : 'dear'), date, q3];
  const body = useShort ? BOOKING_Q_SHORT_BODIES[lang].text : BOOKING_Q_BODIES[lang].text;
  const text = body.replace('{{1}}', params[0]!).replace('{{2}}', params[1]!).replace('{{3}}', params[2]!);
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient', text };
  const k = await key();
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

/** Owner, 7 Dec: a follow-up to a customer who wrote to us more than 24 hours ago (an unanswered question, a complaint). */
/** v2 (owner, 7 Dec): no «reply here» line — of course they reply here. */
// Owner, 8 Dec: no «بخصوص رسالتج لنا» and no «مع حبنا، فريق إيفنتانا»: «أهلاً، معاج شيخة من إيفنتانا».
// v2 stays only as the fallback until Meta approves v3.
export const FOLLOW_UP_TEMPLATE = 'eventana_follow_up_v3';
export const FOLLOW_UP_BODIES: Record<'en' | 'ar', { text: string; example: string[] }> = {
  en: { text: 'Hi {{1}} 🌸 This is Sheikha from Eventana. {{2}} 💕',
        example: ['Sara', 'Yes, we take bookings for February too. What date is your event?'] },
  ar: { text: 'أهلاً {{1}} 🌸 معاج شيخة من إيفنتانا. {{2}} 💕',
        example: ['فاطمة', 'أكيد نستقبل حجوزات شهر فبراير، متى تاريخ الحفلة؟'] },
};
export const OLD_FOLLOW_UP_TEMPLATE = 'eventana_follow_up_v2';
const OLD_FOLLOW_UP_BODIES: Record<'en' | 'ar', string> = {
  en: 'Hi {{1}} 🌸 This is Eventana, following up on your message to us. {{2}} With love, the Eventana team 💕',
  ar: 'هلا {{1}} 🌸 معاكم إيفنتانا بخصوص رسالتج لنا. {{2}} مع حبنا، فريق إيفنتانا 💕',
};
export async function createFollowUpTemplates(): Promise<Array<{ lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ lang: '-', ok: false, body: 'd360_key_missing' }];
  const existing = await listTemplates360().catch(() => []);
  const out = [];
  for (const lang of ['ar', 'en'] as const) {
    if (existing.some((e) => e.name === FOLLOW_UP_TEMPLATE && e.language.startsWith(lang))) { out.push({ lang, ok: true, body: 'exists' }); continue; }
    const b = FOLLOW_UP_BODIES[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: FOLLOW_UP_TEMPLATE, category: 'UTILITY', language: lang, allow_category_change: false,
        components: [{ type: 'BODY', text: b.text, example: { body_text: [b.example] } }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 400) });
  }
  return out;
}
/**
 * Night review 9 Dec: the template already greets her by name, says who we are and ends with 💕, but the words
 * we put in {{2}} often start with their own greeting and end with a sign-off. 8 Dec: «هلا SamAlz 🌸 معاكم إيفنتانا
 * بخصوص رسالتج لنا. هلا شيخة 💕 …» and «Hi dear 🌸 This is Eventana, following up… Hello dear 💕 …». Keep only the message.
 */
export function cleanFollowUpMessage(message: string): string {
  const original = String(message ?? '').replace(/\s+/g, ' ').trim();
  let m = original;
  const EMO = '[\\p{Extended_Pictographic}\\u200d\\ufe0f]';
  // A greeting, up to a few words of name/endearment, then a comma, full stop or emoji (never cut mid-sentence).
  const greet = new RegExp(`^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|هلا(?: والله)?|أهلاً|أهلا|اهلا|مرحبا|صباح الخير|مساء الخير|مسا الخير)(?![\\p{L}])[^\\n.!?؟,،\\p{Extended_Pictographic}]{0,25}(?:[,،.!]|${EMO})(?:\\s|${EMO})*`, 'iu');
  const who = new RegExp(`^(?:this is|it'?s|we are|معاكم|معاج|معج|معك)\\s+(?:eventana|إيفنتانا|ايفنتانا|sheikha|شيخة)[^.!،,؟?]*[.!،,]?(?:\\s|${EMO})*`, 'iu');
  const about = new RegExp(`^(?:following up on (?:your|her) message(?: to us)?|بخصوص رسالتج(?: لنا)?)[.!،,]?(?:\\s|${EMO})*`, 'iu');
  for (let i = 0; i < 3; i++) {
    const next = m.replace(greet, '').replace(who, '').replace(about, '').trim();
    if (next === m) break;
    m = next;
  }
  m = m.replace(/\s*(?:with love,? (?:from )?the eventana team|مع حبنا،?\s*فريق إيفنتانا)[^\n]*$/iu, '')
    .replace(new RegExp(`(?:\\s|${EMO})+$`, 'u'), '').trim();
  return m || original;
}
/** A real first name for {{1}}: not initials or a fragment from her WhatsApp profile («KH», «ASK», «Um»). */
export function followUpName(name: string): string {
  const n = String(name ?? '').trim();
  return /^[\p{L}]{3,20}$/u.test(n) && !/^[A-Z]{2,4}$/.test(n) ? n : '';
}
let fuCache: { at: number; ok: Set<string> } | null = null;
async function followUpV3Langs(): Promise<Set<string>> {
  if (fuCache && Date.now() - fuCache.at < 600000) return fuCache.ok;
  const t = await listTemplates360().catch(() => []);
  const ok = new Set(t.filter((x) => x.name === FOLLOW_UP_TEMPLATE && /approved/i.test(String(x.status))).map((x) => x.language.slice(0, 2)));
  fuCache = { at: Date.now(), ok };
  return ok;
}
export async function sendFollowUp0777(to: string, lang: 'en' | 'ar', name: string, message: string): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  const params = [followUpName(name) || (lang === 'ar' ? 'حبيبتي' : 'dear'), cleanFollowUpMessage(message).slice(0, 900)];
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient', text: '' };
  const k = await key();
  const fill = (t: string) => t.replace('{{1}}', params[0]!).replace('{{2}}', params[1]!);
  if (!k) return { ok: false, error: 'd360_key_missing', text: fill(FOLLOW_UP_BODIES[lang].text) };
  const sendAs = async (tpl: string, body: string) => {
    const text = fill(body);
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
  };
  // Use the new wording once Meta approved it; until then the old one, so the message still reaches her.
  // Cached 10 minutes like the other template checks (it was one extra 360dialog call per follow-up).
  const approved = (await followUpV3Langs()).has(lang);
  return approved ? sendAs(FOLLOW_UP_TEMPLATE, FOLLOW_UP_BODIES[lang].text) : sendAs(OLD_FOLLOW_UP_TEMPLATE, OLD_FOLLOW_UP_BODIES[lang]);
}

/** Owner, 7 Dec: two MARKETING templates to re-contact website leads (submitted for Meta review; used only when the owner says). */
export const WEB_LEAD_TEMPLATES: Array<{ name: string; lang: 'ar' | 'en'; header: string; body: string; footer: string; buttons: string[]; example: string[] }> = [
  { name: 'web_lead_followup', lang: 'ar', header: 'إيفنتانا', footer: 'إيفنتانا لتنظيم الحفلات', buttons: ['أبي الباقات', 'أكلمكم بعدين', 'إيقاف العروض'], example: ['ايمان', 'حفلتكم', 'WELCOME10'],
    body: 'هلا {{1}} 🌸\nشفنا إنج تواصلتي ويانا من موقع إيفنتانا، وحابين نساعدج في التحضير لـ {{2}}.\nعندنا ثيمات للأطفال والبنات والمواليد، والتوصيل لكل الإمارات.\nولأنج من زوار الموقع، لج خصم 10% على أول حجز بكود {{3}} ✨\nتبين نرسل لج الباقات والأسعار؟' },
  { name: 'web_lead_followup', lang: 'en', header: 'Eventana', footer: 'Eventana Events', buttons: ['Send packages', 'Maybe later', 'Stop promotions'], example: ['Lisa', 'your celebration', 'WELCOME10'],
    body: "Hi {{1}} 🌸\nYou reached out to us through the Eventana website, and we'd love to help you plan {{2}}.\nWe have themes for kids, girls and newborns, with delivery across the UAE.\nAs a website visitor, you get 10% off your first booking with code {{3}} ✨\nShall we send you our packages and prices?" },
  // Audit 11 Dec: Tabby is not live on the website (owner's rule), so the wording says Tamara or card, under a new name.
  { name: 'web_checkout_reminder_v2', lang: 'ar', header: 'حفلتج تنتظرج', footer: 'إيفنتانا لتنظيم الحفلات', buttons: ['أبي أكمل الحجز', 'عندي سؤال', 'إيقاف العروض'], example: ['بدريه', 'الأميرات', '27 ديسمبر'],
    body: 'هلا {{1}} 💕\nلاحظنا إنج بديتي حجز ثيم {{2}} بتاريخ {{3}} وما كمل الدفع.\nالتاريخ للحين متوفر، بس الويكند يتعبى بسرعة.\nإذا عندج أي سؤال عن الوقت أو الدفع (تمارا أو البطاقة)، ردي علينا هني ونساعدج.' },
  { name: 'web_checkout_reminder_v2', lang: 'en', header: 'Your party is waiting', footer: 'Eventana Events', buttons: ['Complete my booking', 'I have a question', 'Stop promotions'], example: ['Sara', 'Frozen', '27 December'],
    body: "Hi {{1}} 💕\nWe noticed you started booking the {{2}} theme for {{3}} but didn't finish the payment.\nThe date is still available, but weekends fill up fast.\nIf you have any question about timing or payment (Tamara or card), just reply here and we'll help." },
];
export async function createWebLeadTemplates(): Promise<Array<{ name: string; lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ name: '-', lang: '-', ok: false, body: 'd360_key_missing' }];
  const existing = await listTemplates360().catch(() => []);
  const out = [];
  for (const t of WEB_LEAD_TEMPLATES) {
    if (existing.some((e) => e.name === t.name && e.language.startsWith(t.lang))) { out.push({ name: t.name, lang: t.lang, ok: true, body: 'exists' }); continue; }
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: t.name, category: 'MARKETING', language: t.lang, allow_category_change: true,
        components: [{ type: 'HEADER', format: 'TEXT', text: t.header }, { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
          { type: 'FOOTER', text: t.footer }, { type: 'BUTTONS', buttons: t.buttons.map((x) => ({ type: 'QUICK_REPLY', text: x })) }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ name: t.name, lang: t.lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 600) });
  }
  return out;
}

export async function listTemplates360(): Promise<Array<{ name: string; language: string; status: string }>> {
  const k = await key();
  if (!k) return [];
  const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates?limit=100', { headers: { 'D360-API-KEY': k }, signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!res?.ok) return [];
  const j = (await res.json()) as { waba_templates?: Array<{ name: string; language: string; status: string }> };
  return (j.waba_templates ?? []).map((t) => ({ name: t.name, language: t.language, status: t.status }));
}

/** Send the approved offer message. Works even outside the 24-hour window. */
export async function sendOffer0777(to: string, lang: 'en' | 'ar', name: string, offer: string, until = tomorrowText(lang)): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  const text = OFFER_BODIES[lang].text.replace('{{1}}', name).replace('{{2}}', offer).replace('{{3}}', until);
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient', text };
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing', text };
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch('https://waba-v2.360dialog.io/messages', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'template',
          template: { name: OFFER_TEMPLATE, language: { code: lang }, components: [{ type: 'body', parameters: [name, offer, until].map((t) => ({ type: 'text', text: t.slice(0, 200) })) }] } }),
      });
      if (res.ok) { const j = (await res.json()) as { messages?: Array<{ id?: string }> }; return { ok: true, messageId: j.messages?.[0]?.id, text }; }
      const err = `${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (res.status !== 429 || attempt >= 4) return { ok: false, error: err, text };
    } catch (e) {
      // Audit 11 Dec (as sendImage0777, audit 8 Dec): a timeout may mean WhatsApp already took the offer; retrying sent
      // it up to 5 times. Only a 429 is retried.
      return { ok: false, error: (e as Error).message.slice(0, 300), text };
    }
    await new Promise((ok) => setTimeout(ok, [3000, 8000, 15000, 30000][attempt]));
  }
}

/** Send a photo (public URL) from 0777, with an optional caption. Retries a 429 like text sends. */
export async function sendImage0777(to: string, link: string, caption = ''): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient' };
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing' };
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch('https://waba-v2.360dialog.io/messages', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'image',
          image: { link, ...(caption ? { caption: caption.slice(0, 1000) } : {}) } }),
      });
      if (res.ok) {
        const j = (await res.json()) as { messages?: Array<{ id?: string }> };
        const id = j.messages?.[0]?.id;
        // Owner, 9 Dec: remember which picture each sent photo was, so a reply to it («what is the price after
        // discount?» on the Golden card) can be understood.
        if (id) {
          const { pool } = await import('../db/pool.js');
          await pool.query(`CREATE TABLE IF NOT EXISTS wa_out_media (wa_message_id TEXT PRIMARY KEY, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
          await pool.query(`INSERT INTO wa_out_media (wa_message_id, url) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [id, link]).catch(() => {});
        }
        return { ok: true, messageId: id };
      }
      const err = `${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (res.status !== 429 || attempt >= 4) return { ok: false, error: err };
    // Audit 8 Dec: a timeout may mean WhatsApp already took the photo; retrying sent it up to 5 times. Only a 429 is retried.
    } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
    await new Promise((ok) => setTimeout(ok, [3000, 8000, 15000, 30000][attempt]));
  }
}

/** Send a document (public URL, e.g. a PDF catalogue) from 0777. Owner, 7 Dec: the food-kiosk catalogue. */
export async function sendDocument0777(to: string, link: string, filename: string, caption = ''): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient' };
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing' };
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'document',
        document: { link, filename, ...(caption ? { caption: caption.slice(0, 1000) } : {}) } }),
    });
    if (res.ok) { const j = (await res.json()) as { messages?: Array<{ id?: string }> }; return { ok: true, messageId: j.messages?.[0]?.id }; }
    return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}

/** Owner, 7 Dec: the first WhatsApp to a website lead (UTILITY; see domain/webLeadAuto.ts). */
export async function createWebReplyTemplates(): Promise<Array<{ lang: string; ok: boolean; status?: number; body: string }>> {
  const k = await key();
  if (!k) return [{ lang: '-', ok: false, body: 'd360_key_missing' }];
  // Owner, 7 Dec: the v2 wording (Sheikha introduces herself, no «reply here»).
  const { WEB_REPLY_TEMPLATE_V2: WEB_REPLY_TEMPLATE, WEB_REPLY_BODIES_V2: WEB_REPLY_BODIES } = await import('../domain/webLeadAuto.js');
  const existing = await listTemplates360().catch(() => []);
  const out = [];
  for (const lang of ['ar', 'en'] as const) {
    if (existing.some((e) => e.name === WEB_REPLY_TEMPLATE && e.language.startsWith(lang))) { out.push({ lang, ok: true, body: 'exists' }); continue; }
    const b = WEB_REPLY_BODIES[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: WEB_REPLY_TEMPLATE, category: 'UTILITY', language: lang, allow_category_change: false,
        components: [{ type: 'BODY', text: b.text, example: { body_text: [b.example] } }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 600) });
  }
  return out;
}

/**
 * Owner, 7 Dec («المفروض تتم على ٠٧٧٧ عشان أتابع وأكلمهم»): supplier messages go from 0777, so the
 * owner and Marsha see the chat and the replies on the company phone.
 */
export const SUPPLIER_0777_TEMPLATE = 'eventana_supplier_inquiry';
export const SUPPLIER_0777_BODY = 'Hello, this is Eventana Events, a kids party company in the UAE. We are looking for {{1}}. Could you please share your price and how long it would take? Thank you!';
export async function createSupplier0777Template(): Promise<{ ok: boolean; status?: number; body: string }> {
  const k = await key();
  if (!k) return { ok: false, body: 'd360_key_missing' };
  const existing = await listTemplates360().catch(() => []);
  if (existing.some((e) => e.name === SUPPLIER_0777_TEMPLATE)) return { ok: true, body: 'exists' };
  const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
    body: JSON.stringify({ name: SUPPLIER_0777_TEMPLATE, category: 'UTILITY', language: 'en', allow_category_change: false,
      components: [{ type: 'BODY', text: SUPPLIER_0777_BODY, example: { body_text: [['spare parts for a hot chocolate machine']] } }] }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
  return { ok: res.ok, status: res.status, body: (await res.text()).slice(0, 600) };
}
let supCache: { at: number; ok: boolean } | null = null;
export async function supplier0777Ready(): Promise<boolean> {
  if (supCache && Date.now() - supCache.at < 600000) return supCache.ok;
  const t = await listTemplates360().catch(() => []);
  const ok = t.some((x) => x.name === SUPPLIER_0777_TEMPLATE && x.status.toLowerCase() === 'approved');
  supCache = { at: Date.now(), ok };
  return ok;
}
/**
 * The request as the supplier reads it inside «We are looking for {{1}}. Could you…» (night review 9 Dec; 8 Dec
 * three suppliers got «…No order, no payment.. Could you…» and «looking for Spare parts…»): Marsha's internal note
 * stays out, no double full stop, and a capital first word becomes lower case.
 */
export function supplierNeedText(need: string): string {
  let n = String(need ?? '').replace(/\s*No order,?\s*no payment\.?/gi, '').replace(/\s+/g, ' ').trim().replace(/[\s.,;:!]+$/u, '');
  // Only ordinary first words («Spare parts», «Quote for…»), never a brand name.
  if (/^(?:A|An|The|Quote|Quotes|Spare|Price|Prices|Parts|New|Used|Some)\b/.test(n)) n = n[0]!.toLowerCase() + n.slice(1);
  return n || String(need ?? '').trim();
}
/**
 * Owner, 10 Dec («ليش قاعد تكتب له بالعربي؟ ما قاعد يفهم الريال»): the template is English, so an Arabic request
 * is put into short plain English first. Never sends Arabic inside the English sentence.
 */
const needEn = new Map<string, string>();
export async function supplierNeedEnglish(need: string): Promise<string> {
  if (!/[\u0600-\u06FF]/.test(need)) return need;
  const hit = needEn.get(need);
  if (hit) return hit;
  const { generateText } = await import('./anthropic.js');
  const out = (await generateText({ priority: 'essential', maxTokens: 200, timeoutMs: 30000,
    system: 'Translate the request into short, plain English that completes the sentence «We are looking for ___.» Lower-case first word unless a name, no full stop at the end, no quotes, nothing else. Keep it a request for a quote: what is needed, the documents needed, the price, how long it takes, whether it can be done on WhatsApp or email, as the request says.',
    prompt: need }).catch(() => null))?.replace(/^["«']+|["»'.]+$/g, '').replace(/\s+/g, ' ').trim() ?? '';
  if (!out || /[\u0600-\u06FF]/.test(out)) throw new Error('could not put the request in English');
  needEn.set(need, out);
  return out;
}
export async function sendSupplier0777(to: string, rawNeed: string): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  let need = supplierNeedText(rawNeed);
  try { need = await supplierNeedEnglish(need); } catch (e) { return { ok: false, error: (e as Error).message, text: '' }; }
  const text = SUPPLIER_0777_BODY.replace('{{1}}', need);
  if (blocked0777(to)) return { ok: false, error: 'blocked_recipient', text };
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing', text };
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'template',
        template: { name: SUPPLIER_0777_TEMPLATE, language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: need }] }] } }),
    });
    if (res.ok) { const j = (await res.json()) as { messages?: Array<{ id?: string }> }; return { ok: true, messageId: j.messages?.[0]?.id, text }; }
    return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}`, text };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300), text }; }
}
