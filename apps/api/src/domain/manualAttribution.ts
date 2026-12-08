/**
 * Owner task 10: a booking made by hand (Ops wizard or Sheikha) is tied back to the customer's
 * WhatsApp chat and the click-to-WhatsApp ad that started it, so cost per booking per ad is
 * real, and the booking is reported to Meta as a Purchase.
 *
 * The chat must have started within 28 days of the booking (whatsappPurchase.ts); an older
 * chat is not credited to an ad.
 */
import { pool } from '../db/pool.js';
import { findLeadForBooking } from './whatsappPurchase.js';

export async function attributeManualBooking(eventId: string, opts: { reportToMeta?: boolean } = {}): Promise<{ linked: boolean; ad: string | null }> {
  const r = await pool.query<{ order_id: string; phone: string | null; attribution: any; created_at: Date }>(
    `SELECT e.order_id, c.phone, o.attribution, o.created_at FROM events e JOIN orders o ON o.id = e.order_id LEFT JOIN customers c ON c.id = e.customer_id WHERE e.id = $1`, [eventId]);
  const x = r.rows[0];
  if (!x?.order_id || !x.phone) return { linked: false, ad: null };
  const l = await findLeadForBooking(x.phone, x.created_at ? new Date(x.created_at) : new Date()).catch(() => null);
  if (l && (l.ctwaClid || l.sourceAdId)) {
    const attr = { ...(x.attribution ?? {}), ctwaClid: l.ctwaClid ?? null, sourceAdId: l.sourceAdId ?? null, utmSource: (x.attribution?.utmSource ?? 'whatsapp_ad'), utmContent: x.attribution?.utmContent ?? l.sourceHeadline ?? null };
    await pool.query(`UPDATE orders SET attribution = $2 WHERE id = $1`, [x.order_id, JSON.stringify(attr)]).catch(() => {});
  }
  if (opts.reportToMeta === false) {
    // Back-fill of older bookings: link the chat only (Meta only takes recent events).
    if (l) {
      await pool.query(`UPDATE whatsapp_leads SET status = 'booked', order_id = COALESCE(order_id, $2), updated_at = now() WHERE id = $1`, [l.id, x.order_id]).catch(() => {});
    }
  } else {
    // Links the lead + reports the Purchase to Meta once (same path as a web payment).
    const { reportPurchaseToMeta } = await import('./attribution.js');
    await reportPurchaseToMeta(x.order_id);
  }
  return { linked: Boolean(l), ad: l?.sourceAdId ?? null };
}
