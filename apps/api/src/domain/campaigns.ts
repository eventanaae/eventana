/**
 * Owner, 5 Dec («علم شيخه هالمهاره»): the offer-campaign skill, done end to end by the assistants.
 *
 * 1. The owner writes the offer to Shamma (her words, exactly) → a campaign is created: the Arabic text is
 *    hers, the English one a faithful translation, both submitted to WhatsApp as approved templates
 *    (customers outside the 24-hour window can only get a template).
 * 2. Once WhatsApp approves, it goes to every real customer who wrote to us FIRST and didn't book —
 *    never the team, part-timers, drivers, suppliers or any contact labelled not-a-customer — once per
 *    number, in the customer's language, about one every 2 seconds, stopping 30 min before the offer ends.
 * 3. Sheikha watches the replies: anyone who answered and got no reply within 15 minutes is sent to
 *    Marsha (one short list), and the results are ready for Shamma (sent / delivered / read / failed / replied).
 * Only the owner starts a campaign (discounts are her decision).
 */
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_campaigns (id BIGSERIAL PRIMARY KEY, template TEXT UNIQUE, text_ar TEXT NOT NULL, text_en TEXT NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL DEFAULT 'pending_approval', created_by TEXT, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_campaign_sends (campaign TEXT NOT NULL, phone9 TEXT NOT NULL, phone TEXT NOT NULL,
      lang TEXT, status TEXT NOT NULL, error TEXT, message_id TEXT, sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (campaign, phone9))`);
  ready = true;
}

const BUTTONS = { ar: ['ايه أبي أحجز', 'عندي سؤال'], en: ['Yes, book it', 'I have a question'] } as const;

/** Messages that show a party that is not a kids birthday (owner, 7 Dec: no kids offers for them). */
export const NON_KIDS_RE = '(baby ?shower|bridal|bride|wedding|graduat|gender ?reveal|corporate|company event|engagement|بيبي ?شاور|استقبال مولود|مواليد|عروس|عرس|زواج|خطوب|حنة|تخرج|جندر|مستشفى|مدرسة)';

/** Real customers who wrote to us first and didn't book, minus anyone already sent this campaign. */
export async function campaignAudience(template: string): Promise<Array<{ phone: string; p9: string; lang: 'ar' | 'en' }>> {
  await ensure();
  const r = await pool.query<{ phone: string; p9: string; ar: boolean }>(`
    WITH m AS (
      SELECT right(regexp_replace(phone,'\\D','','g'),9) p9, max(phone) phone,
             (array_agg(direction ORDER BY created_at))[1] first_dir,
             bool_or(direction = 'in') has_in,
             bool_or(direction = 'in' AND body ~ '[\\u0621-\\u064A]') ar
        FROM whatsapp_messages
       WHERE COALESCE(body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%'
       GROUP BY 1),
    booked AS (
      SELECT right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) p9 FROM customers c
       WHERE EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id)
          OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status IN ('paid','partially_refunded','processing'))
      -- Audit 11 Dec (…3007, confirmed 2 Dec, got the 5 Dec offer): booked/confirmed WhatsApp leads and booked
      -- customers' backup phones are booked too, as in silentOffer and offerBlast.
      UNION SELECT right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) FROM customers c
       WHERE COALESCE(c.backup_phone,'') <> '' AND EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id)
      UNION SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) FROM whatsapp_leads WHERE status IN ('booked','confirmed')),
    internal AS (
      SELECT right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) p9 FROM (
        SELECT phone FROM team_members UNION ALL SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers UNION ALL SELECT phone FROM suppliers) x
      UNION SELECT phone9 FROM ai_contact_kind WHERE kind NOT IN ('customer', 'customer_no_kpi')
      UNION SELECT unnest(array['564500777','566069616','564534077']))
    SELECT m.phone, m.p9, m.ar FROM m
     WHERE m.phone ~ '^9715' AND m.has_in AND m.first_dir = 'in'
       AND m.p9 NOT IN (SELECT p9 FROM booked WHERE p9 IS NOT NULL)
       AND m.p9 NOT IN (SELECT p9 FROM internal WHERE p9 IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM ai_campaign_sends s WHERE s.campaign = $1 AND s.phone9 = m.p9)
       -- Owner, 7 Dec: kids offers never go to someone who asked about another kind of party.
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = m.p9 AND x.direction = 'in'
                        AND x.body ~* '${NON_KIDS_RE}')`, [template]);
  return r.rows.map((x) => ({ phone: x.phone.replace(/\D/g, ''), p9: x.p9, lang: x.ar ? 'ar' : 'en' }));
}

/** Start a campaign from the owner's exact Arabic text. Returns what happened, in Gulf Arabic. */
export async function createCampaign(textAr: string, endsAtDubai: string, by: string): Promise<{ ok: boolean; message: string; id?: number }> {
  await ensure();
  const text = String(textAr ?? '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})$/.exec(String(endsAtDubai ?? '').trim());
  if (text.length < 20) return { ok: false, message: 'نص العرض قصير، طرشيه كامل.' };
  if (!m) return { ok: false, message: 'متى يخلص العرض؟ (اليوم والساعة)' };
  const endsAt = new Date(`${m[1]}T${m[2]}:${m[3]}:00+04:00`);
  if (endsAt.getTime() < Date.now() + 60 * 60 * 1000) return { ok: false, message: 'العرض يخلص بعد أقل من ساعة، ما يمدينا نطرشه.' };
  // A faithful English version for customers who write in English.
  const { generateText } = await import('../integrations/anthropic.js');
  const { config } = await import('../config.js');
  const en = String(await generateText({ model: config.anthropic.assistantModel, priority: 'essential', maxTokens: 900,
    system: 'Translate this WhatsApp offer from Gulf Arabic to natural, short English for UAE parents. Keep every price, number, date, time, emoji and line break exactly. Do not add or remove anything. Reply with the translation only.',
    prompt: text }) ?? '').trim();
  if (!en) return { ok: false, message: 'ما قدرت أجهز النسخة الإنجليزي الحين، جربي بعد شوي.' };
  const ins = await pool.query<{ id: number }>(`INSERT INTO ai_campaigns (text_ar, text_en, ends_at, created_by) VALUES ($1,$2,$3,$4) RETURNING id`, [text, en, endsAt, by]);
  const id = ins.rows[0]!.id;
  const template = `eventana_offer_c${id}_${m[1].replace(/-/g, '')}`;
  await pool.query(`UPDATE ai_campaigns SET template = $2 WHERE id = $1`, [id, template]);
  const { d360Key } = await import('../integrations/d360.js');
  const k = await d360Key();
  if (!k) return { ok: false, message: 'واتساب 0777 مب مربوط الحين.' };
  const fails: string[] = [];
  for (const lang of ['ar', 'en'] as const) {
    const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ name: template, category: 'MARKETING', language: lang,
        components: [{ type: 'BODY', text: lang === 'ar' ? text : en }, { type: 'BUTTONS', buttons: BUTTONS[lang].map((t) => ({ type: 'QUICK_REPLY', text: t })) }] }),
    }).catch(() => null);
    if (!res?.ok) fails.push(`${lang}: ${res ? `${res.status} ${(await res.text()).slice(0, 160)}` : 'no answer'}`);
  }
  if (fails.length === 2) {
    await pool.query(`UPDATE ai_campaigns SET status = 'failed', note = $2 WHERE id = $1`, [id, fails.join(' | ')]);
    return { ok: false, message: 'واتساب ما قبل الرسالة، الفريق بيشوف السبب.', id };
  }
  const n = (await campaignAudience(template)).length;
  return { ok: true, id, message: `✅ العرض انطرش لواتساب للموافقة، وأول ما يوافق ينطرش لـ${n} عميل (اللي كلمونا وما حجزوا). أبلغج بالنتيجة.` };
}

let sending = false;
async function sendBatch(c: { template: string; text_ar: string; text_en: string; ends_at: Date }, langs: string[]): Promise<void> {
  const aud = await campaignAudience(c.template);
  const { d360Key } = await import('../integrations/d360.js');
  const k = await d360Key();
  for (const r of aud) {
    // Stop 30 minutes before the offer ends, and never from 22:00 Dubai (audit 11 Dec: the customer limit is 10 PM, not 10:30).
    const d = new Date(Date.now() + 4 * 3600 * 1000);
    if (Date.now() > c.ends_at.getTime() - 30 * 60 * 1000 || d.getUTCHours() * 60 + d.getUTCMinutes() >= 22 * 60 || d.getUTCHours() < 10) break;
    const lang = (langs.includes(r.lang) ? r.lang : langs.includes('ar') ? 'ar' : 'en') as 'ar' | 'en';
    const claim = await pool.query(`INSERT INTO ai_campaign_sends (campaign, phone9, phone, lang, status) VALUES ($1,$2,$3,$4,'sending') ON CONFLICT DO NOTHING RETURNING phone9`, [c.template, r.p9, r.phone, lang]);
    if (!claim.rowCount) continue;
    let ok = false, err: string | null = null, id: string | null = null;
    try {
      const res = await fetch('https://waba-v2.360dialog.io/messages', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'D360-API-KEY': String(k), 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: r.phone, type: 'template', template: { name: c.template, language: { code: lang } } }),
      });
      if (res.ok) { ok = true; id = ((await res.json()) as { messages?: Array<{ id?: string }> }).messages?.[0]?.id ?? null; }
      else err = `${res.status}: ${(await res.text()).slice(0, 200)}`;
    } catch (e) { err = (e as Error).message.slice(0, 200); }
    await pool.query(`UPDATE ai_campaign_sends SET status = $3, error = $4, message_id = $5, sent_at = now() WHERE campaign = $1 AND phone9 = $2`, [c.template, r.p9, ok ? 'sent' : 'failed', err, id]);
    if (ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [r.phone, id ?? `${c.template}-${r.p9}`, lang === 'ar' ? c.text_ar : c.text_en]).catch(() => {});
    await new Promise((ok2) => setTimeout(ok2, 2000));
  }
}

/** Sweep: start campaigns WhatsApp has approved; finish ones that ended. */
export async function sweepCampaigns(): Promise<void> {
  if (sending) return;
  await ensure();
  const rows = (await pool.query<{ id: number; template: string; text_ar: string; text_en: string; ends_at: Date; status: string }>(
    `SELECT id, template, text_ar, text_en, ends_at, status FROM ai_campaigns WHERE status IN ('pending_approval','sending') AND template IS NOT NULL ORDER BY id`)).rows;
  for (const c of rows) {
    if (Date.now() > c.ends_at.getTime()) { await pool.query(`UPDATE ai_campaigns SET status = 'done' WHERE id = $1`, [c.id]); continue; }
    const { listTemplates360 } = await import('../integrations/d360.js');
    const st = (await listTemplates360()).filter((t) => t.name === c.template);
    if (st.length && st.every((t) => /rejected/i.test(t.status))) {
      await pool.query(`UPDATE ai_campaigns SET status = 'rejected' WHERE id = $1`, [c.id]);
      const { queueOwnerDigest } = await import('./ownerTasks.js');
      await queueOwnerDigest('واتساب رفض رسالة العرض', `العرض رقم ${c.id} ما انطرش لأن واتساب رفض الرسالة. نعدل الكلام ونرسله مرة ثانية؟`).catch(() => {});
      continue;
    }
    const langs = st.filter((t) => /approved/i.test(t.status)).map((t) => t.language);
    if (!langs.length) continue;
    if (c.status === 'pending_approval') await pool.query(`UPDATE ai_campaigns SET status = 'sending' WHERE id = $1`, [c.id]);
    // Runs in the background (a full send takes ~15 minutes); the next sweep skips while it runs.
    sending = true;
    void sendBatch(c, langs).catch((e) => console.error('[campaigns] send failed:', (e as Error).message)).finally(() => { sending = false; });
    return;
  }
}

/** Sweep: campaign replies nobody answered within 15 minutes → one short list to Marsha (each reply once). */
export async function sweepCampaignReplies(): Promise<void> {
  // Audit 11 Dec (briefs to Marsha at 11:40 PM–1:35 AM, …8884 reported 4 times): only 10:00–22:59 Dubai, never on
  // her day off, both checked BEFORE anything is marked as reported; one report per customer per campaign.
  const d = new Date(Date.now() + 4 * 3600 * 1000);
  if (d.getUTCHours() < 10 || d.getUTCHours() >= 23) return;
  if ((await (await import('./staffDays.js')).marshaOff()).off) return;
  await ensure();
  const r = await pool.query<{ phone: string; p9: string; last: string; msg_id: string; campaign: string }>(`
    SELECT DISTINCT ON (right(w.phone,9)) w.phone, right(w.phone,9) p9, left(regexp_replace(COALESCE(w.body,''),'\\s+',' ','g'), 60) last, w.wa_message_id msg_id, s.campaign
      FROM whatsapp_messages w JOIN ai_campaign_sends s ON s.phone9 = right(w.phone,9) AND s.status = 'sent' AND w.created_at > s.sent_at
     WHERE w.direction = 'in' AND w.line = '0777' AND s.sent_at > now() - interval '3 days'
       AND w.created_at < now() - interval '15 minutes' AND w.created_at > now() - interval '1 day'
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = right(w.phone,9) AND o.direction = 'out' AND o.created_at > w.created_at
                         AND COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%')
     ORDER BY right(w.phone,9), w.created_at DESC`);
  const fresh = [];
  for (const x of r.rows) {
    const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`campaign_reply_${x.campaign}_${x.p9}`]);
    if (once.rowCount) fresh.push(x);
  }
  if (!fresh.length) return;
  const { tapNumber, sendBrief } = await import('./sheikha.js');
  const lines = fresh.slice(0, 8).map((x) => `• ${tapNumber(x.phone)}: "${x.last || 'photo / voice'}"`);
  // Audit 11 Dec: the text said «The offer ends tonight» whatever ends_at was; the line is dropped.
  await sendBrief(`🎁 ${fresh.length} replied to the offer and are still waiting:\n${lines.join('\n')}\nPlease answer them 🙏`, 'Offer replies waiting');
}

/** Results for Shamma / the owner. */
export async function campaignReportText(): Promise<string> {
  await ensure();
  const c = (await pool.query<{ id: number; template: string; status: string; ends: string }>(
    `SELECT id, template, status, to_char(ends_at AT TIME ZONE 'Asia/Dubai','DD Mon HH24:MI') ends FROM ai_campaigns ORDER BY id DESC LIMIT 1`)).rows[0];
  if (!c) return 'ما في عروض انطرشت من خلال شمّا للحين.';
  const s = (await pool.query<{ k: string; n: number }>(`SELECT COALESCE(w.delivery_status, s.status) k, count(*)::int n FROM ai_campaign_sends s
      LEFT JOIN whatsapp_messages w ON w.wa_message_id = s.message_id WHERE s.campaign = $1 GROUP BY 1`, [c.template])).rows;
  const g = (k: string) => s.filter((x) => x.k === k).reduce((a, x) => a + x.n, 0);
  const replied = (await pool.query<{ n: number }>(`SELECT count(DISTINCT right(w.phone,9))::int n FROM whatsapp_messages w JOIN ai_campaign_sends s ON s.phone9 = right(w.phone,9) AND w.created_at > s.sent_at
      WHERE s.campaign = $1 AND w.direction = 'in' AND w.line = '0777'`, [c.template])).rows[0]?.n ?? 0;
  return `العرض رقم ${c.id} (يخلص ${c.ends}): وصل ${g('delivered') + g('read')}، قروه ${g('read')}، ما وصل ${g('failed')}، ردوا ${replied}. الحالة: ${c.status}.`;
}
