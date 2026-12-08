/**
 * Bookings from click-to-WhatsApp ads → Meta (owner-approved 8 Dec 2026).
 *
 * Every paid booking, whichever path made it (online checkout, an Ops receipt, a pay
 * link staff sent from a chat), goes through `reportBookingPurchase`:
 *
 *  1. Find the customer's WhatsApp lead: same right-9 digits of the phone, and a FIRST
 *     message no more than 28 days before the booking (Meta's click-to-WhatsApp window).
 *  2. Link the lead to the booking (whatsapp_leads.order_id, or receipt_id for a receipt
 *     with no order).
 *  3. Send ONE Purchase to the Conversions API: value in AED, event_id = the booking key,
 *     and, when the lead has a ctwa_clid and the 0777 WABA id is known, as a
 *     business_messaging event so Meta credits the ad.
 *
 * `meta_purchase_reports` (primary key = booking key) records what was sent and makes a
 * second send for the same booking impossible, even when two paths race.
 */
import { pool } from '../db/pool.js';
import { metaCapiEnabled, sendPurchaseEvent, type Attribution } from '../integrations/metaCapi.js';
import { wabaId0777 } from './waba0777.js';

export const LEAD_WINDOW_DAYS = 28;
const DAY_MS = 86_400_000;
/** A failed send is retried by the next path that reaches the booking, a few times at most. */
const MAX_ATTEMPTS = 5;
/** A claim still at 'sending' after this long was abandoned (process crashed mid-send). */
export const STALE_SENDING_MINUTES = 10;

/** Right nine digits of a phone (0501234567, +971 50 123 4567 and 971501234567 are one number). */
export function phoneTail(phone: string | null | undefined): string | null {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : null;
}

/** True when the chat's first message came at most 28 days before the booking (and not after it). */
export function inLeadWindow(firstMessageAt: Date, bookedAt: Date, days = LEAD_WINDOW_DAYS): boolean {
  const gap = bookedAt.getTime() - firstMessageAt.getTime();
  return gap >= -60_000 && gap <= days * DAY_MS;
}

export interface MatchedLead {
  id: number;
  phone: string;
  ctwaClid: string | null;
  sourceAdId: string | null;
  sourceHeadline: string | null;
  firstMessageAt: Date;
  orderId: string | null;
}

/** The customer's WhatsApp lead whose first message is within 28 days before `at`, or null. */
export async function findLeadForBooking(phone: string | null | undefined, at: Date = new Date()): Promise<MatchedLead | null> {
  const tail = phoneTail(phone);
  if (!tail) return null;
  const { rows } = await pool.query(
    `SELECT id, phone, ctwa_clid, source_ad_id, source_headline, first_message_at, order_id
       FROM whatsapp_leads
      WHERE right(phone, 9) = $1
        AND first_message_at <= $2::timestamptz + interval '1 minute'
        AND first_message_at >= $2::timestamptz - make_interval(days => $3::int)
      ORDER BY (ctwa_clid IS NOT NULL) DESC, first_message_at DESC
      LIMIT 1`,
    [tail, at.toISOString(), LEAD_WINDOW_DAYS],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id), phone: r.phone, ctwaClid: r.ctwa_clid ?? null, sourceAdId: r.source_ad_id ?? null,
    sourceHeadline: r.source_headline ?? null, firstMessageAt: new Date(r.first_message_at), orderId: r.order_id ?? null,
  };
}

/**
 * The receipt's customer for phone/email. By id; by name only when exactly ONE
 * historical customer has that name — a name shared by two people must never send
 * one person's phone and email to Meta for another's purchase.
 */
const RECEIPT_CUSTOMER_JOIN = `LEFT JOIN LATERAL (
         SELECT x.phone, x.email FROM historical_customers x WHERE x.id = r.customer_id
         UNION ALL
         SELECT max(x.phone), max(x.email) FROM historical_customers x
          WHERE r.customer_id IS NULL AND lower(x.full_name) = lower(r.customer_name)
         HAVING count(*) = 1
         LIMIT 1
       ) hc ON TRUE`;

/** True when the order was already reported to Meta (old path: a 'reported' audit row). */
async function alreadyReportedByOrder(orderId: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM payment_events WHERE order_id = $1 AND provider = 'meta_capi' AND new_status = 'reported' LIMIT 1`,
    [orderId],
  );
  return rows.length > 0;
}

export type PurchaseOutcome =
  | { status: 'sent'; leadId: number | null; actionSource: string }
  | { status: 'failed'; leadId: number | null; error: string }
  | { status: 'duplicate'; leadId: number | null }
  | { status: 'skipped'; leadId: number | null; reason: string };

export async function reportBookingPurchase(args: {
  /** The order id, or `receipt-<id>` for a receipt with no order. */
  bookingKey: string;
  orderId?: string | null;
  receiptId?: number | null;
  valueFils: number;
  customer: { name?: string | null; phone?: string | null; email?: string | null };
  attribution?: Attribution | null;
  kind?: string;
  /** When the booking happened (the 28-day window ends here). Default now. */
  bookedAt?: Date;
  /** Only report when a WhatsApp lead matched (a bare receipt with no chat is not reported). */
  requireLead?: boolean;
}): Promise<PurchaseOutcome> {
  const bookedAt = args.bookedAt ?? new Date();
  const lead = await findLeadForBooking(args.customer.phone, bookedAt);
  const leadId = lead?.id ?? null;

  // 1. Link the chat to the booking. A lead already tied to another booking keeps it
  //    (the report row below still records which lead this booking came from).
  if (lead) {
    if (args.orderId) {
      await pool.query(
        `UPDATE whatsapp_leads SET status = 'booked', order_id = COALESCE(order_id, $2), updated_at = now() WHERE id = $1`,
        [lead.id, args.orderId],
      );
    } else if (args.receiptId) {
      await pool.query(
        `UPDATE whatsapp_leads SET status = 'booked', receipt_id = COALESCE(receipt_id, $2), updated_at = now() WHERE id = $1`,
        [lead.id, args.receiptId],
      );
    }
  }

  if (args.requireLead && !lead) return { status: 'skipped', leadId, reason: 'no_whatsapp_lead' };
  if (!metaCapiEnabled()) return { status: 'skipped', leadId, reason: 'meta_capi_disabled' };
  if (!(args.valueFils > 0)) return { status: 'skipped', leadId, reason: 'no_value' };

  // The click id only counts from a chat inside the window; anything older on the
  // order's stored attribution is dropped.
  const ctwaClid = lead?.ctwaClid ?? null;
  const wabaId = ctwaClid ? await wabaId0777() : null;

  // Orders reported by the earlier Meta path (before meta_purchase_reports existed)
  // carry a 'reported' audit row. Meta only de-duplicates the same event_id for
  // 48 hours, so a later send (a backfill, a paid->captured transition, a manual
  // re-attribution) would count the booking twice.
  if (args.orderId && (await alreadyReportedByOrder(args.orderId))) return { status: 'duplicate', leadId };

  // 2. Claim the booking. A row already 'sent' (or being sent) means another path
  //    reported it: never twice. A 'failed' row is retried a few times, and so is a
  //    'sending' row abandoned by a crash (see STALE_SENDING_MINUTES).
  const claim = await pool.query(
    `INSERT INTO meta_purchase_reports
       (booking_key, order_id, receipt_id, lead_id, ctwa_clid, source_ad_id, waba_id, value_fils, currency, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'AED','sending')
     ON CONFLICT (booking_key) DO UPDATE
        SET status = 'sending', attempts = meta_purchase_reports.attempts + 1, updated_at = now(),
            lead_id = EXCLUDED.lead_id, ctwa_clid = EXCLUDED.ctwa_clid, source_ad_id = EXCLUDED.source_ad_id,
            waba_id = EXCLUDED.waba_id, value_fils = EXCLUDED.value_fils
      WHERE meta_purchase_reports.attempts < $9
        AND (meta_purchase_reports.status = 'failed'
             -- A row left at 'sending' by a crash mid-send. Retried only once it is
             -- clearly abandoned, and only while Meta still de-duplicates the same
             -- event_id (48 h), in case the first send did reach Meta.
             OR (meta_purchase_reports.status = 'sending'
                 AND meta_purchase_reports.updated_at < now() - make_interval(mins => ${STALE_SENDING_MINUTES})
                 AND meta_purchase_reports.created_at > now() - interval '47 hours'))
     RETURNING booking_key`,
    [args.bookingKey, args.orderId ?? null, args.receiptId ?? null, leadId, ctwaClid, lead?.sourceAdId ?? null, wabaId, args.valueFils, MAX_ATTEMPTS],
  );
  if (!claim.rows[0]) return { status: 'duplicate', leadId };

  const attribution: Attribution = { ...(args.attribution ?? {}), ctwaClid, sourceAdId: lead?.sourceAdId ?? args.attribution?.sourceAdId ?? null };
  const actionSource = ctwaClid && wabaId ? 'business_messaging' : (!attribution.userAgent && !attribution.landingUrl ? 'chat' : 'website');
  let result: { ok: boolean; eventsReceived?: number; error?: string };
  try {
    result = await sendPurchaseEvent({
      orderId: args.bookingKey,
      valueFils: args.valueFils,
      currency: 'AED',
      kind: args.kind,
      customer: args.customer,
      attribution,
      wabaId,
      occurredAt: args.bookedAt,
    });
  } catch (err) {
    result = { ok: false, error: (err as Error).message.slice(0, 300) };
  }

  await pool.query(
    `UPDATE meta_purchase_reports
        SET status = $2, action_source = $3, events_received = $4, error = $5,
            sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END, updated_at = now()
      WHERE booking_key = $1`,
    [args.bookingKey, result.ok ? 'sent' : 'failed', actionSource, result.eventsReceived ?? null, result.ok ? null : (result.error ?? 'unknown error')],
  );
  return result.ok
    ? { status: 'sent', leadId, actionSource }
    : { status: 'failed', leadId, error: result.error ?? 'unknown error' };
}

/**
 * A sales receipt staff made in Ops (money already received). Receipts tied to an order
 * or an event are reported through that order; this covers a receipt that stands alone
 * (a past-dated sale, say), and only when it came from a WhatsApp chat.
 */
export async function reportReceiptPurchase(receiptId: number): Promise<PurchaseOutcome | null> {
  const { rows } = await pool.query(
    `SELECT r.id, r.order_id, r.event_id, r.source, r.total_fils, r.refunded_fils, r.customer_name, r.created_at,
            hc.phone, hc.email
       FROM finance_receipts r
       ${RECEIPT_CUSTOMER_JOIN}
      WHERE r.id = $1
      LIMIT 1`,
    [receiptId],
  );
  const r = rows[0];
  if (!r) return null;
  if (r.order_id || r.event_id) return null;            // reported through its order
  if (String(r.source ?? '') === 'quickbooks') return null; // migrated history
  const value = Number(r.total_fils) - Number(r.refunded_fils ?? 0);
  if (!(value > 0)) return null;                         // refunded: no purchase
  return reportBookingPurchase({
    bookingKey: `receipt-${r.id}`,
    receiptId: Number(r.id),
    valueFils: value,
    customer: { name: r.customer_name, phone: r.phone, email: r.email },
    kind: 'booking',
    bookedAt: new Date(r.created_at),
    requireLead: true,
  });
}

/**
 * Owner, 8 Dec: send the bookings that are still young enough (Meta takes events up to
 * 7 days old) so the account reaches 10 purchases sooner. Only bookings whose customer
 * came from a WhatsApp chat; each one once (meta_purchase_reports).
 */
export async function backfillRecentPurchases(days = 7): Promise<Array<{ key: string; outcome: PurchaseOutcome }>> {
  const d = Math.min(Math.max(1, Math.floor(days)), 7);
  const { rows } = await pool.query(
    `SELECT r.id, COALESCE(r.order_id, e.order_id) AS order_id, r.event_id, r.total_fils, r.refunded_fils, r.customer_name, r.created_at, hc.phone, hc.email
       FROM finance_receipts r
       -- An Ops receipt's booking order hangs off its EVENT (receipt.order_id stays
       -- NULL); that order is what the payment / manual-attribution paths report,
       -- so the backfill must use the same key or Meta counts the booking twice.
       LEFT JOIN events e ON e.id = r.event_id
       ${RECEIPT_CUSTOMER_JOIN}
      WHERE r.created_at > now() - ($1 || ' days')::interval + interval '1 hour'
        AND COALESCE(r.source,'') <> 'quickbooks'
        AND r.total_fils - COALESCE(r.refunded_fils,0) > 0
      ORDER BY r.created_at`, [String(d)]);
  const seen = new Set<string>();
  const out: Array<{ key: string; outcome: PurchaseOutcome }> = [];
  for (const r of rows) {
    const key = r.order_id ? String(r.order_id) : `receipt-${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const outcome = await reportBookingPurchase({
      bookingKey: key, orderId: r.order_id ? String(r.order_id) : null, receiptId: r.order_id ? null : Number(r.id),
      valueFils: Number(r.total_fils) - Number(r.refunded_fils ?? 0),
      customer: { name: r.customer_name, phone: r.phone, email: r.email },
      kind: 'booking', bookedAt: new Date(r.created_at), requireLead: true,
    });
    out.push({ key, outcome });
  }
  return out;
}
