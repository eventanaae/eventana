import { pool } from '../db/pool.js';

/**
 * Owner, 29 Nov: «لازم يوصل هالمسج حق اي حد يكلمنا ومايحجز، يوصله بعد ثلاث ايام. دوم قول الخصم
 * يخلص باجر الساعه ١١ المسا. اقل مبلغ ٣٠٠٠ درهم». Anyone who wrote to 0777 and hasn't booked
 * gets the approved offer message 3 days after their last message, once. Marsha gets the list.
 */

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
        -- Owner, 5 Dec: never on top of a campaign offer they got in the last week.
        AND NOT EXISTS (SELECT 1 FROM ai_campaign_sends cs WHERE cs.phone9 = right(l.phone, 9) AND cs.sent_at > now() - interval '7 days')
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
  // Owner, 5 Dec («بدل الخصم القديم… شيله وطرش هذا»): the 3-day follow-up now sends the kids-packages offer
  // Second text the same day: new prices (3,299 / 4,499 / 5,699) and more emojis, its own template.
  // Nothing goes until WhatsApp approves it; the old prices are never sent as a follow-up.
  const { listTemplates360 } = await import('../integrations/d360.js');
  const { FOLLOWUP_OFFER_TEMPLATE: TPL, FOLLOWUP_OFFER_BODY: BODY } = await import('./todayOffer.js');
  const approved = new Set((await listTemplates360()).filter((t) => t.name === TPL && /approved/i.test(t.status)).map((t) => t.language));
  if (!approved.size) return;
  const list = await followupCandidates();
  if (!list.length) return;
  const sent: string[] = [], failed: string[] = [];
  for (const c of list) {
    const lang = (approved.has(c.lang) ? c.lang : (approved.has('ar') ? 'ar' : 'en')) as 'ar' | 'en';
    const { sendTemplateOnce } = await import('./todayOffer.js');
    const r = await sendTemplateOnce(c.phone, TPL, lang, BODY[lang].text);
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
  // Owner, 3 Dec («يعدها تطرش رسايل ماله داعي»): no notice to Marsha for automatic offers. The customers'
  // replies still reach her as normal chats; the numbers are in the owner's update.
  void tuesday;
  void body;
}
