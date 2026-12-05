/**
 * Owner, 5 Dec: «طرش هالخصم لكل العملاء اللي كلمونا من الاعلانات وماحجزو او عملاء محتملين… لا تطرش لحد
 * مب كستمر او سبلاير او بارت تايمر او نحن تواصلنا معاه قبل لا يتواصل معانا». A one-day offer that ends
 * today 11 PM. It goes as an approved WhatsApp template (customers outside the 24-hour window can only get
 * a template), the owner's words exactly. Each number gets it once; nothing goes after 22:30 Dubai.
 */
import { pool } from '../db/pool.js';

export const TODAY_OFFER_TEMPLATE = 'eventana_kids_offer_5dec';

export const TODAY_OFFER_BODY: Record<'ar' | 'en', { text: string; buttons: [string, string] }> = {
  ar: {
    text: [
      'خصم اليوم ما يتكرر على كل باقات أعياد ميلاد الأطفال + توصيل مجاني + بطاقة دعوة مجانية 🥳✨🌙🎈',
      '',
      '✨ الباقة البرونزية 3199 درهم',
      '✨ الباقة الفضية 4199 درهم',
      '✨ الباقة الذهبية 5199 درهم',
      '',
      '- التوصيل مجاني للمناطق القريبة',
      '- 280 درهم إضافية للمناطق اللي تبعد عن الشركة ساعة',
      '- ما نستقبل أي حجز بدون دفع مسبق',
      '- ينتهي الخصم اليوم الساعة 11 المسا',
    ].join('\n'),
    buttons: ['ايه أبي أحجز', 'عندي سؤال'],
  },
  en: {
    text: [
      "Today's one-time discount on all kids' birthday packages + free delivery + a free invitation card 🥳✨🌙🎈",
      '',
      '✨ Bronze package AED 3,199',
      '✨ Silver package AED 4,199',
      '✨ Gold package AED 5,199',
      '',
      '- Free delivery to nearby areas',
      '- AED 280 extra for areas about an hour away from us',
      '- No booking without advance payment',
      '- The offer ends today at 11 PM',
    ].join('\n'),
    buttons: ['Yes, book it', 'I have a question'],
  },
};

/**
 * Owner, 5 Dec (second text, «عدله شوي حط ايموجي وجيه»): the 3-day follow-up offer with the new prices
 * (Bronze 3,299 / Silver 4,499 / Gold 5,699). Its own template, so today's sent offer stays as it was.
 */
export const FOLLOWUP_OFFER_TEMPLATE = 'eventana_kids_offer_v2';

export const FOLLOWUP_OFFER_BODY: Record<'ar' | 'en', { text: string; buttons: [string, string] }> = {
  ar: {
    text: [
      'خصم اليوم ما يتكرر 🤩 على كل باقات أعياد ميلاد الأطفال 🎂 + توصيل مجاني 🚚 + بطاقة دعوة مجانية 💌 🥳✨🌙🎈',
      '',
      '🥉 الباقة البرونزية 3299 درهم',
      '🥈 الباقة الفضية 4499 درهم',
      '🥇 الباقة الذهبية 5699 درهم',
      '',
      '😍 التوصيل مجاني للمناطق القريبة',
      '🚗 280 درهم إضافية للمناطق اللي تبعد عن الشركة ساعة',
      '💳 ما نستقبل أي حجز بدون دفع مسبق',
      '⏰ ينتهي الخصم اليوم الساعة 11 المسا 😱',
      '',
      'احجزوا الحين قبل لا يخلص 😉💕',
    ].join('\n'),
    buttons: ['ايه أبي أحجز', 'عندي سؤال'],
  },
  en: {
    text: [
      "Today's one-time discount 🤩 on all kids' birthday packages 🎂 + free delivery 🚚 + a free invitation card 💌 🥳✨🌙🎈",
      '',
      '🥉 Bronze package AED 3,299',
      '🥈 Silver package AED 4,499',
      '🥇 Gold package AED 5,699',
      '',
      '😍 Free delivery to nearby areas',
      '🚗 AED 280 extra for areas about an hour away from us',
      '💳 No booking without advance payment',
      '⏰ The offer ends today at 11 PM 😱',
      '',
      'Book now before it ends 😉💕',
    ].join('\n'),
    buttons: ['Yes, book it', 'I have a question'],
  },
};

async function ensure(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_campaign_sends (campaign TEXT NOT NULL, phone9 TEXT NOT NULL, phone TEXT NOT NULL,
      lang TEXT, status TEXT NOT NULL, error TEXT, message_id TEXT, sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (campaign, phone9))`);
}

export async function createTodayOfferTemplates(name = TODAY_OFFER_TEMPLATE, body = TODAY_OFFER_BODY): Promise<Array<{ lang: string; ok: boolean; status: number; body: string }>> {
  const { d360Key } = await import('../integrations/d360.js');
  const k = await d360Key();
  if (!k) return [{ lang: '-', ok: false, status: 0, body: 'd360_key_missing' }];
  const out = [];
  for (const lang of ['ar', 'en'] as const) {
    const b = body[lang];
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name, category: 'MARKETING', language: lang,
        components: [{ type: 'BODY', text: b.text }, { type: 'BUTTONS', buttons: b.buttons.map((t) => ({ type: 'QUICK_REPLY', text: t })) }] }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
    out.push({ lang, ok: res.ok, status: res.status, body: (await res.text()).slice(0, 600) });
  }
  return out;
}

export async function todayOfferApproved(): Promise<string[]> {
  const { listTemplates360 } = await import('../integrations/d360.js');
  return (await listTemplates360()).filter((t) => t.name === TODAY_OFFER_TEMPLATE).map((t) => `${t.language}:${t.status}`);
}

/**
 * Who gets it: people who wrote to us FIRST (not workers we contacted), with a UAE mobile, no booking or paid
 * order, not team / part-timer / driver / supplier / any contact labelled not-a-customer, not already sent.
 */
export async function todayOfferAudience(): Promise<Array<{ phone: string; p9: string; lang: 'ar' | 'en' }>> {
  await ensure();
  const r = await pool.query<{ phone: string; p9: string; ar: boolean }>(`
    WITH m AS (
      SELECT right(regexp_replace(phone,'\\D','','g'),9) p9, max(phone) phone,
             (array_agg(direction ORDER BY created_at))[1] first_dir,
             bool_or(direction = 'in') has_in,
             bool_or(direction = 'in' AND body ~ '[\\u0600-\\u06FF]') ar
        FROM whatsapp_messages
       WHERE COALESCE(body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%'
       GROUP BY 1),
    booked AS (
      SELECT right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) p9 FROM customers c
       WHERE EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id)
          OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status IN ('paid','partially_refunded','processing'))),
    internal AS (
      SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) p9 FROM (
        SELECT phone FROM team_members UNION ALL SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers UNION ALL SELECT phone FROM suppliers) x
      UNION SELECT phone9 FROM ai_contact_kind WHERE kind NOT IN ('customer')
      UNION SELECT unnest(array['564500777','566069616','564534077']))
    SELECT m.phone, m.p9, m.ar FROM m
     WHERE m.phone ~ '^9715' AND m.has_in AND m.first_dir = 'in'
       AND m.p9 NOT IN (SELECT p9 FROM booked WHERE p9 IS NOT NULL)
       AND m.p9 NOT IN (SELECT p9 FROM internal WHERE p9 IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM ai_campaign_sends s WHERE s.campaign = $1 AND s.phone9 = m.p9)`, [TODAY_OFFER_TEMPLATE]);
  return r.rows.map((x) => ({ phone: x.phone.replace(/\D/g, ''), p9: x.p9, lang: x.ar ? 'ar' : 'en' }));
}

let running = false;
/** Send to the whole audience in the background, about one every 2 seconds, until 22:30 Dubai. */
export async function sendTodayOffer(limit = 1000): Promise<{ started: boolean; audience: number }> {
  const aud = await todayOfferAudience();
  if (running) return { started: false, audience: aud.length };
  running = true;
  void (async () => {
    const { d360Key } = await import('../integrations/d360.js');
    const k = await d360Key();
    // Only send a language WhatsApp has approved; otherwise use the approved one.
    const okLangs = (await todayOfferApproved()).filter((x) => /approved/i.test(x)).map((x) => x.split(':')[0]);
    try {
      for (const c0 of aud.slice(0, limit)) {
        const c = { ...c0, lang: (okLangs.includes(c0.lang) ? c0.lang : okLangs.includes("ar") ? "ar" : "en") as 'ar' | 'en' };
        const h = new Date(Date.now() + 4 * 3600 * 1000);
        if (h.getUTCHours() * 60 + h.getUTCMinutes() >= 22 * 60 + 30) break;
        const claim = await pool.query(`INSERT INTO ai_campaign_sends (campaign, phone9, phone, lang, status) VALUES ($1,$2,$3,$4,'sending') ON CONFLICT DO NOTHING RETURNING phone9`,
          [TODAY_OFFER_TEMPLATE, c.p9, c.phone, c.lang]);
        if (!claim.rowCount) continue;
        let ok = false, err: string | null = null, id: string | null = null;
        try {
          const res = await fetch('https://waba-v2.360dialog.io/messages', {
            method: 'POST', signal: AbortSignal.timeout(15000),
            headers: { 'D360-API-KEY': String(k), 'content-type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: c.phone, type: 'template',
              template: { name: TODAY_OFFER_TEMPLATE, language: { code: c.lang } } }),
          });
          if (res.ok) { ok = true; id = ((await res.json()) as { messages?: Array<{ id?: string }> }).messages?.[0]?.id ?? null; }
          else err = `${res.status}: ${(await res.text()).slice(0, 200)}`;
        } catch (e) { err = (e as Error).message.slice(0, 200); }
        await pool.query(`UPDATE ai_campaign_sends SET status = $3, error = $4, message_id = $5, sent_at = now() WHERE campaign = $1 AND phone9 = $2`,
          [TODAY_OFFER_TEMPLATE, c.p9, ok ? 'sent' : 'failed', err, id]);
        if (ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [c.phone, id ?? `offer5dec-${c.p9}`, TODAY_OFFER_BODY[c.lang].text]).catch(() => {});
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally { running = false; }
  })();
  return { started: true, audience: aud.length };
}

export async function todayOfferStats(): Promise<Record<string, number>> {
  await ensure();
  const r = await pool.query<{ k: string; n: number }>(`
    SELECT s.status || COALESCE(':' || w.delivery_status, '') k, count(*)::int n FROM ai_campaign_sends s
      LEFT JOIN whatsapp_messages w ON w.wa_message_id = s.message_id
     WHERE s.campaign = $1 GROUP BY 1`, [TODAY_OFFER_TEMPLATE]);
  return Object.fromEntries(r.rows.map((x) => [x.k, x.n]));
}

/** Send one approved template (no variables) to one customer. */
export async function sendTemplateOnce(phone: string, template: string, lang: 'ar' | 'en', text: string): Promise<{ ok: boolean; messageId?: string; error?: string; text: string }> {
  const { d360Key } = await import('../integrations/d360.js');
  const k = await d360Key();
  if (!k) return { ok: false, error: 'd360_key_missing', text };
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(phone).replace(/\D/g, ''), type: 'template', template: { name: template, language: { code: lang } } }),
    });
    if (res.ok) return { ok: true, messageId: ((await res.json()) as { messages?: Array<{ id?: string }> }).messages?.[0]?.id, text };
    return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 200)}`, text };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 200), text }; }
}
