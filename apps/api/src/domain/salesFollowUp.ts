import { pool } from '../db/pool.js';

/**
 * Owner, 8 Dec («لازم تتابع معاهم بعد ساعتين»): a customer who was talking with us about a party (prices,
 * a link, «بحجز», «بأكد») and went quiet gets ONE follow-up from Sheikha 2 hours after our last message.
 * Inside WhatsApp's 24-hour window it is a normal message written from the chat; after it, the approved
 * follow-up template. 10 AM to 9 PM Dubai only. Never: booked customers, companies, the team, someone who
 * said no / too expensive / we'll think, someone waiting on an answer from Sheem, or right after an offer.
 * Switch: app_kv 'sales_followup_off'.
 */
export const SALES_FOLLOWUP_OFF = 'sales_followup_off';
export const FOLLOWUP_HINT = '(No new message from her: she went quiet after our last message. Owner, 8 Dec: write ONE short, warm follow-up in her language that helps her decide: remind her of what she was choosing (the package, theme or date from the chat) and ask one easy question to move on (e.g. which package she liked, or if she wants the booking confirmation link). No discount or offer, no new prices, no pressure, never ask how many kids, no greeting like «أهلاً وسهلاً».)';
/** Our last message was an offer, a follow-up, a reminder, or a holding line while we check: no follow-up on top of it. */
export const SKIP_AFTER_OUT = /3,499|خصم اليوم|one-time discount|عرض خاص|special offer|تذكير بسيط|gentle reminder|احجزي حفلة كاملة|Book a complete party|معاكم إيفنتانا بخصوص رسالتج|following up on your message|خليني أشوف|أشيك|اشيك|escalated|let me check|get back to you/i;
/** Her last words close the chat. */
export const CLOSED_IN = /الله يوفق|يعطيج العافية|يعطيك العافية|مشكور|شكرا|thank/i;
const COMPANY_RE = '(invoice|quotation|payment update|purchase order|\\mLPO\\M|national day|sent you a mail|sent you an email|trade licen|فاتورة|كوتيشن|عرض سعر|الرخصة التجارية)';

export function isFollowUpHours(now = new Date()): boolean {
  const h = new Date(now.getTime() + 4 * 3600 * 1000).getUTCHours();
  return h >= 10 && h < 21;
}

let busy = false, lastRun = 0;
export async function sweepSalesFollowUps(now = new Date()): Promise<number> {
  if (!isFollowUpHours(now) || busy || Date.now() - lastRun < 10 * 60 * 1000) return 0;
  busy = true; lastRun = Date.now();
  try {
    // Owner, 8 Dec («ماحبيت الرد ابدا»): paused until the owner approves the new wording; on only with app_kv 'sales_followup_on'.
    const on = await pool.query(`SELECT 1 FROM app_kv WHERE k = 'sales_followup_on'`).catch(() => ({ rowCount: 0 }));
    if (!on.rowCount) return 0;
    const off = await pool.query(`SELECT 1 FROM app_kv WHERE k = $1`, [SALES_FOLLOWUP_OFF]).catch(() => ({ rowCount: 0 }));
    if (off.rowCount) return 0;
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_sales_followups (phone9 TEXT NOT NULL, after_in TIMESTAMPTZ NOT NULL, phone TEXT, ok BOOLEAN, text TEXT,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (phone9, after_in))`);
    // Cheap first pass (7 days of 0777 messages), then the company / booked / Sheem checks on the few left.
    const r = await pool.query<{ p9: string; phone: string; last_in: Date; last_in_body: string; last_out_body: string; ar: boolean; name: string | null; intent: boolean }>(`
      WITH m AS MATERIALIZED (SELECT right(phone,9) p9, phone, direction, body, created_at FROM whatsapp_messages
                  WHERE COALESCE(line,'0777') = '0777' AND created_at > now() - interval '7 days'),
      li AS (SELECT DISTINCT ON (p9) p9, phone, body, created_at FROM m WHERE direction = 'in' AND COALESCE(body,'') <> '' ORDER BY p9, created_at DESC),
      lo AS (SELECT DISTINCT ON (p9) p9, body, created_at FROM m WHERE direction = 'out' AND COALESCE(body,'') NOT IN ('', '[photo]') ORDER BY p9, created_at DESC),
      lastany AS (SELECT p9, max(created_at) t FROM m GROUP BY p9),
      c AS MATERIALIZED (SELECT li.p9, li.phone, li.created_at last_in, li.body last_in_body, lo.body last_out_body FROM li JOIN lo ON lo.p9 = li.p9 JOIN lastany a ON a.p9 = li.p9
        WHERE lo.created_at > li.created_at AND lo.created_at < now() - interval '2 hours' AND a.t <= lo.created_at)
      SELECT c.*,
        EXISTS (SELECT 1 FROM m x WHERE x.p9 = c.p9 AND x.direction = 'in' AND x.body ~ '[\u0600-\u06FF]') ar,
        EXISTS (SELECT 1 FROM m x WHERE x.p9 = c.p9 AND ((x.direction = 'out' AND (x.body LIKE '%?offer=%' OR x.body LIKE '%درهم%' OR x.body LIKE '%AED%'))
              OR (x.direction = 'in' AND x.body ~* '(احجز|أحجز|بأكد|باكد|نأكد|book|confirm)'))) intent,
        (SELECT name FROM whatsapp_leads w WHERE right(w.phone,9) = c.p9 ORDER BY updated_at DESC NULLS LAST LIMIT 1) name
      FROM c WHERE NOT EXISTS (SELECT 1 FROM ai_sales_followups f WHERE f.phone9 = c.p9 AND f.after_in = c.last_in)
      ORDER BY c.last_in DESC LIMIT 60`);
    const rows = r.rows.filter((c) => c.intent && !SKIP_AFTER_OUT.test(c.last_out_body ?? ''));
    if (!rows.length) return 0;
    const p9s = rows.map((c) => c.p9);
    const corp = new Set((await pool.query<{ p9: string }>(`SELECT DISTINCT right(phone,9) p9 FROM whatsapp_messages WHERE created_at > now() - interval '45 days' AND right(phone,9) = ANY($1) AND body ~* '${COMPANY_RE}'`, [p9s])).rows.map((x) => x.p9));
    const booked = new Set((await pool.query<{ p9: string }>(`SELECT DISTINCT right(regexp_replace(x,'\\D','','g'),9) p9 FROM customers cu JOIN events e ON e.customer_id = cu.id, unnest(array[cu.phone, cu.backup_phone]) x
        WHERE x IS NOT NULL AND e.cancelled_at IS NULL AND e.event_date >= (now() at time zone 'Asia/Dubai')::date`)).rows.map((x) => x.p9));
    const waiting = new Set((await pool.query<{ p9: string }>(`SELECT right(phone,9) p9 FROM ai_sheem_questions WHERE answered_at IS NULL
        UNION SELECT right(regexp_replace(phone,'\\D','','g'),9) FROM corporate_leads WHERE phone IS NOT NULL`)).rows.map((x) => x.p9));
    r.rows = rows.filter((c) => !corp.has(c.p9) && !booked.has(c.p9) && !waiting.has(c.p9)).slice(0, 10);
    if (!r.rows.length) return 0;
    const sc = await import('./sheikhaCustomer.js');
    const d360 = await import('../integrations/d360.js');
    let n = 0;
    for (const c of r.rows) {
      if (await sc.isInternal(c.phone)) continue;
      if (sc.DECLINE_RE.test(c.last_in_body) || sc.GOODBYE_RE.test(c.last_in_body) || (CLOSED_IN.test(c.last_in_body) && c.last_in_body.length < 60)) continue;
      const claim = await pool.query(`INSERT INTO ai_sales_followups (phone9, after_in, phone) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [c.p9, c.last_in, c.phone]);
      if (!claim.rowCount) continue;
      const t = await sc.think(c.phone, FOLLOWUP_HINT).catch(() => null);
      let text = t && t.who === 'customer' ? sc.noKidsCount(sc.noTeamCheck(sc.arabicOnly(t.reply))) : '';
      if (!text) { await pool.query(`UPDATE ai_sales_followups SET ok = false, text = 'no reply written' WHERE phone9 = $1 AND after_in = $2`, [c.p9, c.last_in]); continue; }
      const open = Date.now() - new Date(c.last_in).getTime() < 23 * 3600 * 1000;
      let s: { ok: boolean; messageId?: string; error?: string };
      if (open) s = await d360.sendFrom0777(c.phone, text);
      else {
        const lang = c.ar ? 'ar' : 'en';
        const first = (c.name ?? '').trim().split(/\s+/)[0] ?? '';
        const f = await d360.sendFollowUp0777(c.phone, lang, /^\p{L}{2,20}$/u.test(first) ? first : '', text);
        s = f; text = f.text;
      }
      await pool.query(`UPDATE ai_sales_followups SET ok = $3, text = $4 WHERE phone9 = $1 AND after_in = $2`, [c.p9, c.last_in, s.ok, (s.ok ? text : `${s.error ?? 'failed'}`).slice(0, 1000)]);
      if (s.ok) {
        await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [c.phone, s.messageId ?? `salesfup-${c.p9}-${Date.now()}`, text]).catch(() => {});
        n++;
      }
      await new Promise((ok) => setTimeout(ok, 3000));
    }
    return n;
  } finally { busy = false; }
}
