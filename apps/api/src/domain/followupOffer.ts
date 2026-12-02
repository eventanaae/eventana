import { pool } from '../db/pool.js';

/**
 * Owner, 29 Nov: «لازم يوصل هالمسج حق اي حد يكلمنا ومايحجز، يوصله بعد ثلاث ايام. دوم قول الخصم
 * يخلص باجر الساعه ١١ المسا. اقل مبلغ ٣٠٠٠ درهم». Anyone who wrote to 0777 and hasn't booked
 * gets the approved offer message 3 days after their last message, once. Marsha gets the list.
 */
const OFFER = { ar: 'توصيل مجاني + خصم 10%', en: 'Free delivery + 10% off' };

export async function followupCandidates(limit = 15): Promise<Array<{ phone: string; name: string | null; lang: 'en' | 'ar' }>> {
  const r = await pool.query<{ phone: string; name: string | null; sample: string | null }>(
    `WITH last_in AS (
       SELECT phone, max(created_at) AS last_at, min(created_at) AS first_at,
              string_agg(left(body, 80), ' ' ORDER BY created_at DESC) FILTER (WHERE body <> '') AS sample
         FROM whatsapp_messages WHERE line = '0777' AND direction = 'in' AND created_at > now() - interval '30 days'
        GROUP BY phone)
     SELECT l.phone, wl.name, l.sample FROM last_in l
       LEFT JOIN LATERAL (SELECT name, status FROM whatsapp_leads w WHERE right(w.phone, 9) = right(l.phone, 9) ORDER BY updated_at DESC NULLS LAST LIMIT 1) wl ON true
      WHERE l.last_at BETWEEN now() - interval '5 days' AND now() - interval '3 days'
        AND COALESCE(wl.status, 'new') NOT IN ('booked', 'confirmed')
        AND NOT EXISTS (SELECT 1 FROM ai_followup_offers f WHERE f.phone9 = right(l.phone, 9))
        -- Audit 30 Nov: the one-time offer's AI check already said "not a customer" (supplier, staff,
        -- cancelled, complained, not interested). The 3-day offer respects that and never re-offers.
        AND NOT EXISTS (SELECT 1 FROM ai_offer_blast b WHERE b.phone9 = right(l.phone, 9) AND b.status IN ('skipped', 'sent'))
        -- Sheikha already sent them the offer by hand (Marsha asked, since 29 Nov): the offer goes once, never twice.
        AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone, 9) = right(l.phone, 9)
                         AND o.direction = 'out' AND o.sent_by = 'agent' AND o.created_at > '2026-11-29'
                         AND o.body ~ '10 ?%')
        AND NOT EXISTS (SELECT 1 FROM events e JOIN customers c ON c.id = e.customer_id
                         WHERE right(regexp_replace(COALESCE(c.phone, ''), '\\D', '', 'g'), 9) = right(l.phone, 9)
                           AND e.created_at > now() - interval '120 days')
      ORDER BY l.last_at LIMIT $1`, [limit * 2]);
  const { isInternal } = await import('./sheikhaCustomer.js');
  const out: Array<{ phone: string; name: string | null; lang: 'en' | 'ar' }> = [];
  for (const x of r.rows) {
    if (await isInternal(x.phone).catch(() => true)) continue;
    const lang = /[؀-ۿ]/.test(x.sample ?? '') ? 'ar' : 'en';
    const first = String(x.name ?? '').trim().split(/\s+/)[0] ?? '';
    const name = /^[\p{L}]{2,20}$/u.test(first) ? first : null;
    out.push({ phone: x.phone, name, lang });
    if (out.length >= limit) break;
  }
  return out;
}

export async function sweepFollowupOffer(): Promise<void> {
  const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
  if (h < 11 || h >= 20) return;
  if (await (await import('./offerBlast.js')).offerPaused()) return;
  const { listTemplates360, OFFER_TEMPLATE, sendOffer0777 } = await import('../integrations/d360.js');
  const approved = new Set((await listTemplates360()).filter((t) => t.name === OFFER_TEMPLATE && /approved/i.test(t.status)).map((t) => t.language));
  if (!approved.size) return;
  const list = await followupCandidates();
  if (!list.length) return;
  const sent: string[] = [], failed: string[] = [];
  for (const c of list) {
    const lang = approved.has(c.lang) ? c.lang : (approved.has('en') ? 'en' : 'ar');
    const r = await sendOffer0777(c.phone, lang, c.name ?? (lang === 'ar' ? 'فيكم' : 'there'), OFFER[lang]);
    await pool.query(`INSERT INTO ai_followup_offers (phone9, phone, lang, ok, error) VALUES (right($1, 9), $1, $2, $3, $4) ON CONFLICT (phone9) DO NOTHING`,
      [c.phone, lang, r.ok, r.ok ? null : (r.error ?? '').slice(0, 300)]);
    const who = `• ${c.name ? c.name + ' ' : ''}${(await import('./sheikha.js')).tapNumber(c.phone)}`;
    if (r.ok) {
      sent.push(who);
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [c.phone, r.messageId ?? `followup-${Date.now()}`, r.text]).catch(() => {});
    } else failed.push(who);
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  const body = [
    sent.length ? `🎁 Offer sent to ${sent.length} who messaged 3 days ago and didn't book:\n${sent.join('\n')}` : '',
    failed.length ? `❌ Couldn't reach (${failed.length}):\n${failed.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const tuesday = (await (await import('./staffDays.js')).marshaOff()).off; // her day off, from the system
  if (body && !tuesday) {
    const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
    const { COMPANY } = await import('./sheikha.js');
    await sendWhatsAppText({ to: COMPANY, body, fromStaff: true, allowCompanyPhone: true }).catch(() => {});
  }
}
