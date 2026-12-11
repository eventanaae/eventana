/**
 * Ad attribution — joining a paid order back to the ad that produced it.
 *
 * The app stores where a visitor came from on `orders.attribution`; this
 * reads it once the money is confirmed and reports the Purchase to Meta.
 * Kept out of webhooks.ts so the payment path stays about payments, and so
 * the reconciliation sweep can reuse the exact same call.
 */
import { pool } from '../db/pool.js';
import { sendRegistrationEvent, metaCapiEnabled, type Attribution } from '../integrations/metaCapi.js';
import { recordPaymentEvent } from './orders.js';
import { reportBookingPurchase } from './whatsappPurchase.js';

/**
 * Reports a new customer account to Meta as CompleteRegistration — the middle
 * of the funnel, so the ad account can optimise for sign-ups, not only paid
 * bookings. Best-effort and never throws. `event_id` is de-duplicated with the
 * browser pixel's own CompleteRegistration.
 */
export async function reportRegistrationToMeta(
  customer: { id: string; name?: string | null; phone?: string | null; email?: string | null },
  attribution?: Attribution | null,
): Promise<void> {
  try {
    if (!metaCapiEnabled()) return;
    await sendRegistrationEvent({
      customerId: customer.id,
      customer: { name: customer.name, phone: customer.phone, email: customer.email },
      attribution: attribution ?? null,
    });
  } catch { /* analytics must never affect registration */ }
}

/**
 * Closes the loop on a paid order: links the customer's WhatsApp lead (a chat
 * that started within 28 days) and posts ONE Purchase to Meta, as a
 * business-messaging event when the chat came from a click-to-WhatsApp ad.
 * See whatsappPurchase.ts; `meta_purchase_reports` keeps it to one send per order.
 *
 * A lead outside the 28-day window is still marked booked (it is a customer
 * now), but is not credited to an ad.
 *
 * Never throws: this is bookkeeping, and nothing about a confirmed booking
 * may depend on it. Outcomes land in the payment_events audit log so a
 * silent failure is still visible.
 */
export async function reportPurchaseToMeta(orderId: string): Promise<void> {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.kind, o.status, o.total_fils, o.attribution, o.created_at,
              c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
        WHERE o.id = $1`,
      [orderId],
    );
    const order = rows[0];
    if (!order) return;
    // Only money the provider fully confirmed counts; a refunded or failed order is not a purchase.
    if (!PAID_ORDER_STATUSES.includes(String(order.status))) return;

    // A booked customer's older chat: mark it booked (no ad credit outside the window).
    if (order.customer_phone) {
      await markOlderLeadBooked(order.customer_phone).catch(() => {});
    }

    // A tip is money for the crew, not revenue from an ad — reporting it as
    // a Purchase would teach Meta to optimise for the wrong thing. An add-on or
    // an invoice instalment belongs to a booking already reported once.
    if (NOT_A_BOOKING.includes(String(order.kind))) return;

    // Sweep 12 Dec (EVT-ORD-000202 / 000203: one sale, two staff receipts 95 minutes apart, both reported as a
    // Purchase): a second booking order of the same customer, the same total and the same party date within 7 days
    // is the same sale; it is not reported again.
    const twin = await pool.query<{ id: string }>(
      `SELECT o2.id FROM orders o JOIN orders o2 ON o2.customer_id = o.customer_id AND o2.id <> o.id AND o2.kind = o.kind
          AND o2.total_fils = o.total_fils AND o2.created_at < o.created_at AND o2.created_at > o.created_at - interval '7 days'
          AND COALESCE(o2.cart->>'eventDate','') = COALESCE(o.cart->>'eventDate','')
          AND o2.status IN ('paid','completed','partially_refunded')
        WHERE o.id = $1 AND o.total_fils > 0 LIMIT 1`, [order.id]).catch(() => ({ rows: [] as { id: string }[] }));
    if (twin.rows[0]) {
      await recordPaymentEvent(pool, { orderId: order.id, provider: 'meta_capi', newStatus: 'report_skipped', source: 'system',
        note: `Purchase not reported to Meta: same sale as ${twin.rows[0].id} (same customer, total and party date)` }).catch(() => {});
      return;
    }

    const result = await reportBookingPurchase({
      bookingKey: order.id,
      orderId: order.id,
      valueFils: Number(order.total_fils),
      kind: order.kind,
      customer: { name: order.customer_name, phone: order.customer_phone, email: order.customer_email },
      attribution: (order.attribution ?? null) as Attribution | null,
    });
    if (result.status === 'skipped' || result.status === 'duplicate') return;

    await recordPaymentEvent(pool, {
      orderId: order.id,
      provider: 'meta_capi',
      newStatus: result.status === 'sent' ? 'reported' : 'report_failed',
      source: 'system',
      note: result.status === 'sent'
        ? `Purchase reported to Meta (${result.actionSource}${result.leadId ? `, WhatsApp lead ${result.leadId}` : ''})`
        : `Meta CAPI: ${result.error}`,
    });
  } catch (err) {
    // Last resort — never let this bubble into the payment path.
    await recordPaymentEvent(pool, {
      orderId,
      provider: 'meta_capi',
      newStatus: 'report_failed',
      source: 'system',
      note: `Meta CAPI threw: ${(err as Error).message.slice(0, 200)}`,
    }).catch(() => {});
  }
}

/** Order statuses that mean the provider confirmed the money. */
const PAID_ORDER_STATUSES = ['paid', 'completed', 'partially_refunded'];
/** Order kinds that are not a booking of their own. */
const NOT_A_BOOKING = ['tip', 'addon', 'invoice_pay'];

async function markOlderLeadBooked(phone: string): Promise<void> {
  const tail = String(phone).replace(/\D/g, '').slice(-9);
  if (tail.length < 9) return;
  await pool.query(
    `UPDATE whatsapp_leads SET status = 'booked', updated_at = now()
      WHERE right(phone, 9) = $1 AND status <> 'booked'`,
    [tail],
  );
  // A booked lead is resolved — clear any lingering "reply/enquiry" bell alert.
  await pool.query(
    `UPDATE notifications SET cancelled_at = now()
      WHERE template IN ('whatsapp_handoff','website_lead') AND cancelled_at IS NULL
        AND right(payload->>'phone', 9) = $1`,
    [tail],
  ).catch(() => {});
}
