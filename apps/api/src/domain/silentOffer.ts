import { pool } from '../db/pool.js';

/**
 * Owner, 7 Dec («اللي ماترد … بعد عشرين ساعه تزقرها باسمها وتقول احجزي حفله كامله بـ 3499 درهم»):
 * a customer who went quiet (didn't answer our last message, or ended with "thanks/ok") gets, 20 hours
 * after her last message, the full-party offer by name. It goes once per person, inside WhatsApp's
 * 24-hour window (so it is a normal message, not a template), only to kids-party enquiries, never to
 * companies, suppliers, the team or anyone who booked. Nothing goes until the owner switches it on.
 */
export const SILENT_OFFER_KEY = 'silent_offer_on';

/** Owner, 7 Dec: a customer who asked about one package gets that package discounted + free delivery to all emirates instead. */
export const PACKAGE_OFFER: Record<'bronze' | 'silver' | 'golden' | 'spa' | 'summer' | 'movie', { fils: number; was: number; ar: string; en: string }> = {
  bronze: { fils: 339_900, was: 359_900, ar: 'البرونزية', en: 'Bronze' },
  silver: { fils: 459_900, was: 479_900, ar: 'الفضية', en: 'Silver' },
  golden: { fils: 589_900, was: 599_900, ar: 'الذهبية', en: 'Golden' },
  spa: { fils: 549_900, was: 599_900, ar: 'السبا', en: 'Spa' },
  // Owner, 7 Dec: Summer and Movie Night keep their price; the offer is the free delivery.
  summer: { fils: 499_900, was: 499_900, ar: 'الصيفية', en: 'Summer' },
  movie: { fils: 219_900, was: 219_900, ar: 'الموفي نايت', en: 'Movie Night' },
};
const aedTxt = (f: number) => (f / 100).toLocaleString('en-US');

export function packageOfferText(lang: 'ar' | 'en', name: string, pkg: keyof typeof PACKAGE_OFFER): string {
  const p = PACKAGE_OFFER[pkg];
  if (lang === 'en') {
    return [
      `Hi ${name || 'dear'} 💕`,
      ...(p.fils < p.was
        ? [`We made you a special price on the ${p.en} package: AED ${aedTxt(p.fils)} instead of ${aedTxt(p.was)} 😍`, 'And delivery is free to all emirates, no problem at all 🚚']
        : [`Book the ${p.en} package (AED ${aedTxt(p.fils)}) and the delivery is on us, free to all emirates 😍🚚`]),
      '',
      '🚨 A booking is confirmed only after full payment, and the offer is not available with Tabby or Tamara',
      '⏳ The offer is valid for 24 hours only',
      '',
      'If you would like to book, just let me know 💕',
    ].join('\n');
  }
  return [
    `هلا ${name || 'يا قلبي'} 💕`,
    ...(p.fils < p.was
      ? [`عشانج سوينا لج سعر خاص على الباقة ${p.ar}: بـ ${aedTxt(p.fils)} درهم بدل ${aedTxt(p.was)} 😍`, 'والتوصيل مجاني لكل الإمارات، ما عندنا مشكلة 🚚']
      : [`احجزي باقة ${p.ar} (${aedTxt(p.fils)} درهم) والتوصيل علينا، مجاني لكل الإمارات 😍🚚`]),
    '',
    '🚨 الحجز يتأكد بعد الدفع الكامل، والعرض ما يشمل تابي أو تمارا',
    '⏳ العرض ساري 24 ساعة بس',
    '',
    'وإذا حابة تحجزين خبريني 💕',
  ].join('\n');
}

/** Which package she asked about, from her own messages (the last one she named). 'other' = Summer/Spa/Movie. */
export function askedPackage(texts: string[]): keyof typeof PACKAGE_OFFER | 'other' | null {
  let found: keyof typeof PACKAGE_OFFER | 'other' | null = null, at = -1;
  const pats: Array<[keyof typeof PACKAGE_OFFER, RegExp]> = [
    ['bronze', /برونز|bronze|bronz/i], ['silver', /(^|[^\p{L}])(ال)?فضي(ة|ه)?($|[^\p{L}])|silver/iu], ['golden', /(^|[^\p{L}])(ال)?ذهبي(ة|ه)?($|[^\p{L}])|golden|\bgold\b/iu],
    ['summer', /(^|[^\p{L}])(ال)?صيفي(ة|ه)?($|[^\p{L}])|summer/iu], ['spa', /(^|[^\p{L}])(ال)?سبا($|[^\p{L}])|\bspa\b/iu], ['movie', /موفي|movie|سينما/i],
  ];
  texts.forEach((t, i) => { for (const [k, re] of pats) if (re.test(t) && i >= at) { found = k; at = i; } });
  return found;
}

/** Owner, 8 Dec: the approved wording, short and in parts. Owner, 9 Dec: no «shall I book the date?» at the end (no pushing). */
export function silentOfferText(lang: 'ar' | 'en', name: string): string {
  if (lang === 'en') {
    return [
      `Hi ${name || 'dear'} 💕`,
      'A special, amazing discount for your next party 🎉',
      'A complete party for just AED 3,499 😍',
      '',
      '🏰 Bouncy castle',
      '🎭 2 entertainers with dancing and games',
      '🎈 Main balloon backdrop',
      '🎊 Entrance stand on your party theme',
      '🍿 Popcorn and cotton candy for 40 kids',
      '🪑 Tables and chairs for 20 kids',
      '🔊 Music speaker',
      '',
      '🚚 Free delivery to Dubai, Sharjah and Ajman',
      '⏳ The offer is valid until tomorrow only',
      'If you would like to book, just let me know 💕',
    ].join('\n');
  }
  return [
    `هلا ${name || 'يا قلبي'} 💕`,
    'خصم خرافي وخاص لحفلتكم الياية 🎉',
    'حفلة كاملة بـ 3,499 درهم بس 😍',
    '',
    '🏰 نطاطية القلعة',
    '🎭 2 مهرجين مع رقص ومسابقات',
    '🎈 ستاند بالونات رئيسي',
    '🎊 ستاند مدخل على ثيم حفلتج',
    '🍿 بوب كورن وكوتن كاندي لـ 40 طفل',
    '🪑 طاولات وكراسي لـ 20 طفل',
    '🔊 سماعة أغاني',
    '',
    '🚚 التوصيل مجاني لدبي والشارقة وعجمان',
    '⏳ العرض لين باجر بس',
    'وإذا حابة تحجزين خبريني 💕',
  ].join('\n');
}

/** Her last word ended the chat («شكراً», «تمام», "ok", an emoji). */
const CLOSING = /^\s*(شكرا|شكراً|مشكور[ةه]?|مشكورين|تسلمين|تسلمون|يعطيج العافية|thanks|thank you|thx|[\s\p{Extended_Pictographic}]+)[\s!.\p{Extended_Pictographic}]*$/iu;
/** «تمام» / "ok" ends the chat only when it was not a yes to our question. */
const OK_WORD = /^\s*(تمام|اوك|أوك|اوكي|ok|okay|اوكيه)[\s!.\p{Extended_Pictographic}]*$/iu;
const PROMISE = /(بشيك|بنشيك|بتأكد|بتاكد|بأكد|باكد|بنأكد|بناكد|أتأكد|اتأكد|اتاكد|برد عليج|بنرد عليج|بخبرج|بنخبرج|برجع لج|بنرجع لج|أرجع لج|ارجع لج|أرجع أتأكد|بطرش لج|أطرش لج|بنطرش لج|بيتواصل|بيردون|let me check|will check|will confirm|will send|get back to you|let you know|confirm with the team|check with the team)/i;
const OUTSIDE_FREE_DELIVERY = /العين|al[\s-]?ain|ابوظبي|أبوظبي|ابو ظبي|أبو ظبي|abu[\s-]?dhabi|الغربية|رأس الخيمة|راس الخيمة|ras al[\s-]?khaimah|الفجيرة|fujairah|أم القيوين|ام القيوين|umm al[\s-]?quwain/i;
const COMPANY_NAME = /\b(llc|l\.l\.c|fzco|fze|fz-llc|trading|group|services|company|co\.|est\.?|establishment|hotel|mall|school|catering|events?|management|solutions|technical|contracting)\b|شركة|مؤسسة|مدرسة/i;

/**
 * Her language (night review 9 Dec): Arabic when she wrote Arabic letters. When she wrote no words at all
 * (only photos, a location, a hidden ad message), her WhatsApp name decides («Hi حمدالل…» went out in English, 8 Dec).
 */
export function offerLang(wroteArabic: boolean, ins: string[], profileName: string, ourLastArabic: boolean | null = null): 'ar' | 'en' {
  if (wroteArabic) return 'ar';
  const words = ins.map((b) => String(b ?? '').replace(/\[[^\]]*\]|🎤\s*Voice note:|📍\s*Location pin:?|https?:\/\/\S+/gi, ' ')).join(' ');
  if (/[a-z]{2,}/i.test(words)) return 'en';
  // Audit 11 Dec (…1117 «Hi Noni» in English after a whole chat of our Arabic): with no words from her, the language we
  // already talk to her in comes before her WhatsApp name.
  if (ourLastArabic !== null) return ourLastArabic ? 'ar' : 'en';
  return /[ء-ي]/.test(profileName) ? 'ar' : 'en';
}

export async function silentOfferCandidates(): Promise<Array<{ phone: string; p9: string; name: string; lang: 'ar' | 'en'; lastIn: string; pkg: keyof typeof PACKAGE_OFFER | 'other' | null }>> {
  const { NON_KIDS_RE } = await import('./campaigns.js');
  await ensure();
  await (await import('./promiseFollowup.js')).ensurePromiseTable();
  const r = await pool.query<{ phone: string; p9: string; last_in_body: string | null; last_in_at: string; last_dir: string; last_body: string | null; ar_out: boolean | null; prev_out: string | null; lead_name: string | null; ar: boolean; ins: string[] | null }>(`
    WITH m AS (
      SELECT right(regexp_replace(phone,'\\D','','g'),9) p9, phone, direction, body, created_at
        FROM whatsapp_messages WHERE line = '0777' AND created_at > now() - interval '3 days'),
    li AS (SELECT DISTINCT ON (p9) p9, phone, body last_in_body, created_at last_in_at FROM m WHERE direction = 'in' ORDER BY p9, created_at DESC),
    la AS (SELECT DISTINCT ON (p9) p9, direction last_dir, body last_body FROM m
            WHERE COALESCE(body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(body,'') NOT ILIKE '%welcome to eventana%' ORDER BY p9, created_at DESC)
    SELECT li.phone, li.p9, li.last_in_body, li.last_in_at, la.last_dir, la.last_body,
           (SELECT o.body ~ '[\\u0621-\\u064A]' FROM m o WHERE o.p9 = li.p9 AND o.direction = 'out' AND COALESCE(o.body,'') NOT IN ('', '[photo]')
               AND COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(o.body,'') NOT ILIKE '%welcome to eventana%' ORDER BY o.created_at DESC LIMIT 1) ar_out,
           (SELECT body FROM m o WHERE o.p9 = li.p9 AND o.direction = 'out' AND o.created_at < li.last_in_at ORDER BY o.created_at DESC LIMIT 1) prev_out,
           (SELECT name FROM whatsapp_leads w WHERE right(w.phone,9) = li.p9 ORDER BY updated_at DESC NULLS LAST LIMIT 1) lead_name,
           EXISTS (SELECT 1 FROM m x WHERE x.p9 = li.p9 AND x.direction = 'in' AND x.body ~ '[\\u0621-\\u064A]') ar,
           (SELECT array_agg(COALESCE(body,'') ORDER BY created_at) FROM whatsapp_messages y WHERE right(regexp_replace(y.phone,'\\D','','g'),9) = li.p9 AND y.direction = 'in' AND y.created_at > now() - interval '30 days') ins
      FROM li JOIN la ON la.p9 = li.p9
     WHERE li.last_in_at BETWEEN now() - interval '23 hours 30 minutes' AND now() - interval '20 hours'
       -- Audit 11 Dec (…7889 «تمام بأكد عليج» got the offer next morning): never on top of HER open promise.
       AND NOT EXISTS (SELECT 1 FROM ai_promise_followups p WHERE right(regexp_replace(p.phone,'\\D','','g'),9) = li.p9
                         AND p.status IN ('pending','sent') AND p.said_at > now() - interval '7 days')
       AND li.phone ~ '^9715'
       AND NOT EXISTS (SELECT 1 FROM ai_silent_offers s WHERE s.phone9 = li.p9)
       -- Sheikha escalated her last message to the team: she is waiting for our answer.
       AND NOT EXISTS (SELECT 1 FROM ai_customer_replies r WHERE right(regexp_replace(COALESCE(r.phone,''),'\\D','','g'),9) = li.p9
                         AND r.mode <> 'shadow' AND COALESCE(r.escalation,'') <> '' AND r.created_at >= li.last_in_at - interval '5 minutes')
       -- anyone who booked or has an order, ever
       AND NOT EXISTS (SELECT 1 FROM customers c WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = li.p9 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = li.p9)
                         AND (EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id) OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)))
       AND NOT EXISTS (SELECT 1 FROM whatsapp_leads w WHERE right(w.phone,9) = li.p9 AND w.status IN ('booked','confirmed'))
       -- companies (owner: «لا تطرش للشركات»)
       AND NOT EXISTS (SELECT 1 FROM corporate_leads k WHERE right(regexp_replace(COALESCE(k.phone,''),'\\D','','g'),9) = li.p9)
       -- the team, suppliers, part-timers, drivers, and contacts already known not to be customers
       AND li.p9 NOT IN (SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) FROM (
             SELECT phone FROM team_members UNION ALL SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers UNION ALL SELECT phone FROM suppliers) x WHERE phone IS NOT NULL)
       AND li.p9 NOT IN (SELECT phone9 FROM ai_contact_kind WHERE kind NOT IN ('customer','customer_no_kpi'))
       AND li.p9 NOT IN ('564500777','566069616','564534077')
       -- kids parties only
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = li.p9 AND x.direction = 'in' AND x.body ~* '${NON_KIDS_RE}')
       -- Owner, 8 Dec (Rawdha, Emirates NBD): a company chat (invoices, payments, quotations, an email) never gets the offer.
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = li.p9 AND x.created_at > now() - interval '120 days'
                         AND x.body ~* '(invoice|quotation|payment update|purchase order|\\mLPO\\M|national day|sent you a mail|sent you an email|فاتورة|كوتيشن|عرض سعر)')`);
  const out: Array<{ phone: string; p9: string; name: string; lang: 'ar' | 'en'; lastIn: string; pkg: keyof typeof PACKAGE_OFFER | 'other' | null }> = [];
  for (const x of r.rows) {
    // She went quiet after our answer, or her last word ended the chat. An unanswered question is not "silent": that one is ours to answer.
    const lastIn = String(x.last_in_body ?? '');
    const okAfterStatement = OK_WORD.test(lastIn) && !/[?؟]/.test(String(x.prev_out ?? ''));
    if (x.last_dir !== 'out' && !CLOSING.test(lastIn) && !okAfterStatement) continue;
    // Our last word was a promise («بشيك وبرد عليج»): she is waiting for us, not silent. No offer on top of an open promise.
    if (x.last_dir === 'out' && PROMISE.test(String(x.last_body ?? ''))) continue;
    if (COMPANY_NAME.test(String(x.lead_name ?? ''))) continue;
    // Audit 11 Dec (…1640 «نحن العين» got «التوصيل مجاني لدبي والشارقة وعجمان»): the offer's free delivery is for those
    // three emirates only, so a customer who said she is elsewhere doesn't get it.
    if ((x.ins ?? []).some((b) => OUTSIDE_FREE_DELIVERY.test(String(b ?? '')))) continue;
    const name = (await import('../util/customerName.js')).customerFirstName(x.lead_name);
    out.push({ phone: x.phone.replace(/\D/g, ''), p9: x.p9, name, lang: offerLang(x.ar, x.ins ?? [], x.lead_name ?? '', x.ar_out), lastIn: x.last_in_at, pkg: askedPackage(x.ins ?? []) });
  }
  return out;
}

async function ensure(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_replies (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, inbound_id TEXT UNIQUE, inbound TEXT,
    mode TEXT NOT NULL, reply TEXT, escalation TEXT, status TEXT NOT NULL, error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_silent_offers (phone9 TEXT PRIMARY KEY, phone TEXT NOT NULL, lang TEXT, ok BOOLEAN, error TEXT, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`ALTER TABLE ai_silent_offers ADD COLUMN IF NOT EXISTS package TEXT`);
}

export async function silentOfferOn(): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM app_kv WHERE k = $1`, [SILENT_OFFER_KEY]).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}

/** Every few minutes, 10 AM to 9:30 PM Dubai: send the offer to whoever reached 20 hours of silence. */
let busy = false;
export async function sweepSilentOffer(): Promise<void> {
  const now = new Date(Date.now() + 4 * 3600 * 1000);
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (mins < 10 * 60 || mins > 21 * 60 + 30 || busy) return;
  if (!(await silentOfferOn())) return;
  busy = true;
  try {
    await ensure();
    const list = await silentOfferCandidates();
    if (!list.length) return;
    const { sendFrom0777 } = await import('../integrations/d360.js');
    const sent: string[] = [];
    for (const c of list.slice(0, 20)) {
      // Asked about Summer / Spa / Movie Night: no offer for those (owner gave none).
      if (c.pkg === 'other') continue;
      const text = c.pkg ? packageOfferText(c.lang, c.name, c.pkg) : silentOfferText(c.lang, c.name);
      const claim = await pool.query(`INSERT INTO ai_silent_offers (phone9, phone, lang, package) VALUES ($1,$2,$3,$4) ON CONFLICT (phone9) DO NOTHING`, [c.p9, c.phone, c.lang, c.pkg ?? 'party3499']);
      if (!claim.rowCount) continue;
      const r = await sendFrom0777(c.phone, text).catch((e) => ({ ok: false, error: (e as Error).message } as { ok: boolean; messageId?: string; error?: string }));
      await pool.query(`UPDATE ai_silent_offers SET ok = $2, error = $3 WHERE phone9 = $1`, [c.p9, r.ok, r.ok ? null : (r.error ?? 'failed')]);
      if (r.ok) {
        sent.push(`• ${c.name || '…' + c.p9.slice(-4)}`);
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [c.phone, r.messageId ?? `silent-offer-${c.p9}-${Date.now()}`, text]).catch(() => {});
      }
      await new Promise((ok) => setTimeout(ok, 2500));
    }
    if (sent.length) console.log(`[silent-offer] sent ${sent.length}: ${sent.join(' ')}`);
  } finally { busy = false; }
}
