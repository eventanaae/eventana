/**
 * Owner task 10: a booking made by hand (Ops wizard or Sheikha) is tied back to the customer's
 * WhatsApp chat and the click-to-WhatsApp ad that started it, so cost per booking per ad is
 * real, and the booking is reported to Meta as a Purchase.
 */
import { pool } from '../db/pool.js';

export async function attributeManualBooking(eventId: string, opts: { reportToMeta?: boolean } = {}): Promise<{ linked: boolean; ad: string | null }> {
  const r = await pool.query<{ order_id: string; phone: string | null; attribution: any }>(
    `SELECT e.order_id, c.phone, o.attribution FROM events e JOIN orders o ON o.id = e.order_id LEFT JOIN customers c ON c.id = e.customer_id WHERE e.id = $1`, [eventId]);
  const x = r.rows[0];
  if (!x?.order_id || !x.phone) return { linked: false, ad: null };
  const tail = String(x.phone).replace(/\D/g, '').slice(-9);
  if (tail.length < 9) return { linked: false, ad: null };
  const lead = await pool.query<{ ctwa_clid: string | null; source_ad_id: string | null; source_headline: string | null }>(
    `SELECT ctwa_clid, source_ad_id, source_headline FROM whatsapp_leads WHERE right(phone,9) = $1 ORDER BY (ctwa_clid IS NOT NULL) DESC, updated_at DESC NULLS LAST LIMIT 1`, [tail]).catch(() => ({ rows: [] as any[] }));
  const l = lead.rows[0];
  if (l && (l.ctwa_clid || l.source_ad_id)) {
    const attr = { ...(x.attribution ?? {}), ctwaClid: l.ctwa_clid ?? null, sourceAdId: l.source_ad_id ?? null, utmSource: (x.attribution?.utmSource ?? 'whatsapp_ad'), utmContent: x.attribution?.utmContent ?? l.source_headline ?? null };
    await pool.query(`UPDATE orders SET attribution = $2 WHERE id = $1`, [x.order_id, JSON.stringify(attr)]).catch(() => {});
  }
  if (opts.reportToMeta === false) {
    // Back-fill of older bookings: link the chat only (Meta only takes recent events).
    const { linkOrderToLead } = await import('./whatsappLeads.js');
    await linkOrderToLead(x.order_id, x.phone).catch(() => {});
  } else {
    // Marks the lead booked + reports the Purchase to Meta (same path as a web payment).
    const { reportPurchaseToMeta } = await import('./attribution.js');
    await reportPurchaseToMeta(x.order_id);
  }
  return { linked: true, ad: l?.source_ad_id ?? null };
}
