/**
 * Orders, payment records and the payment state machine.
 *
 * The invariant enforced here: an order's status only ever advances to
 * `paid` from a provider-confirmed payment transition. Nothing in the
 * customer-facing API can set it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { OrderStatus, PaymentStatus, ProviderName, Quote } from '@eventana/shared';
import { pool, type Db } from '../db/pool.js';
import { config } from '../config.js';
import { titleCaseName } from './maintenance.js';

/**
 * Return a shallow copy of the cart with the free-text people/theme names
 * title-cased (guest of honour + custom theme). Leaves everything else — and
 * Arabic text — untouched. Safe on any shape; no-op when the fields are absent.
 */
function normalizeCartNames(cart: unknown): unknown {
  if (!cart || typeof cart !== 'object') return cart;
  const c = { ...(cart as Record<string, unknown>) };
  if (typeof c.eventFor === 'string' && c.eventFor.trim()) c.eventFor = titleCaseName(c.eventFor);
  if (typeof c.customTheme === 'string' && c.customTheme.trim()) c.customTheme = titleCaseName(c.customTheme);
  return c;
}

/**
 * An unguessable, stateless token for reading an order's public status. Order
 * ids are a visible sequence, so the status endpoint requires this HMAC (in the
 * provider return URL) to stop anyone enumerating other people's orders.
 */
export function orderViewToken(orderId: string): string {
  return createHmac('sha256', config.staffToken).update(`order-view:${orderId}`).digest('base64url').slice(0, 16);
}

/** Constant-time check of a supplied order-view token. */
export function orderViewTokenValid(orderId: string, token: string | undefined): boolean {
  if (!token) return false;
  const expected = orderViewToken(orderId);
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function nextOrderId(db: Db): Promise<string> {
  const { rows } = await db.query<{ n: number }>(`SELECT nextval('order_ref_seq')::int AS n`);
  return `EVT-ORD-${String(rows[0].n).padStart(6, '0')}`;
}

// Dubai is a fixed UTC+4 (no DST): a booking confirmed 00:00–03:59 Dubai on
// 1 January belongs to the NEW year, not the UTC one.
export async function nextEventId(db: Db, year = new Date(Date.now() + 4 * 3_600_000).getUTCFullYear()): Promise<string> {
  const { rows } = await db.query<{ n: number }>(`SELECT nextval('event_ref_seq')::int AS n`);
  return `EV-${year}-${String(rows[0].n).padStart(4, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Payment state machine                                               */
/* ------------------------------------------------------------------ */

/**
 * Terminal statuses. Once a payment reaches one of these, a webhook
 * carrying a NON-terminal status is ignored — providers can and do
 * deliver out of order (spec §6.3).
 */
const TERMINAL: PaymentStatus[] = [
  'paid',
  'captured',
  'failed',
  'cancelled',
  'refunded',
  'partially_refunded',
];

/** Ranks a status so a later, weaker update cannot walk the state back. */
const RANK: Record<PaymentStatus, number> = {
  created: 0,
  processing: 1,
  needs_review: 2,
  failed: 3,
  cancelled: 3,
  paid: 4,
  captured: 5,
  partially_refunded: 6,
  refunded: 6,
};

export function isTerminal(status: PaymentStatus): boolean {
  return TERMINAL.includes(status);
}

/**
 * Whether `next` may be applied on top of `current`.
 *
 * `closed` arriving before `authorized` (test plan case 5) is handled by
 * rank: captured outranks paid, so the pair settles on captured whichever
 * order they land in, and a stale `processing` after either is dropped.
 */
export function canTransition(current: PaymentStatus, next: PaymentStatus): boolean {
  if (current === next) return false;
  // A confirmed payment can still move to a refund state; it can never go
  // back to processing or fail.
  if (isTerminal(current) && !isTerminal(next)) return false;
  if ((current === 'failed' || current === 'cancelled') && (next === 'paid' || next === 'captured')) {
    // A success after a recorded failure is real (a retry on the same
    // provider payment id) but must be seen by a human before it books.
    return false;
  }
  return RANK[next] > RANK[current] || (isTerminal(next) && next !== current && RANK[next] >= RANK[current]);
}

/** The order status implied by a payment status. */
export function orderStatusFor(payment: PaymentStatus): OrderStatus {
  switch (payment) {
    case 'created':
      return 'awaiting_payment';
    case 'processing':
      return 'processing';
    case 'paid':
    case 'captured':
      return 'paid';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'refunded':
      return 'refunded';
    case 'partially_refunded':
      return 'partially_refunded';
    case 'needs_review':
      return 'needs_review';
  }
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface CreateOrderInput {
  id: string;
  kind: 'booking' | 'addon' | 'tip' | 'shop' | 'invoice_pay';
  customerId: string;
  eventId?: string | null;
  totalFils: number;
  cart: unknown;
  quote: Quote | unknown;
  idempotencyKey?: string | null;
  /** Ad-click parameters the app captured on landing. Null when absent. */
  attribution?: unknown;
  /** 'app' (default/NULL) or 'manual' (Manager-created WhatsApp order). */
  source?: string | null;
}

export async function createOrder(db: PoolClient, input: CreateOrderInput) {
  // Title-case the free-text names carried inside the cart JSON at the single
  // write choke-point, so the guest-of-honour name and a custom theme render
  // properly EVERYWHERE (Events list, receipts, customer app) without every
  // read query needing its own initcap(). Arabic is left unchanged.
  const cart = normalizeCartNames(input.cart);
  const { rows } = await db.query(
    `INSERT INTO orders (id, kind, customer_id, event_id, status, total_fils, cart, quote, idempotency_key, attribution, source)
     VALUES ($1,$2,$3,$4,'awaiting_payment',$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      input.id,
      input.kind,
      input.customerId,
      input.eventId ?? null,
      input.totalFils,
      JSON.stringify(cart),
      JSON.stringify(input.quote),
      input.idempotencyKey ?? null,
      input.attribution ? JSON.stringify(input.attribution) : null,
      input.source ?? null,
    ],
  );
  return rows[0];
}

export async function createPayment(
  db: Db,
  input: {
    id: string;
    orderId: string;
    provider: ProviderName;
    amountFils: number;
    providerPaymentId?: string | null;
    checkoutUrl?: string | null;
    raw?: unknown;
  },
) {
  const { rows } = await db.query(
    `INSERT INTO payments (id, order_id, provider, provider_payment_id, status, amount_fils, checkout_url, raw)
     VALUES ($1,$2,$3,$4,'created',$5,$6,$7)
     RETURNING *`,
    [
      input.id,
      input.orderId,
      input.provider,
      input.providerPaymentId ?? null,
      input.amountFils,
      input.checkoutUrl ?? null,
      input.raw ? JSON.stringify(input.raw) : null,
    ],
  );
  return rows[0];
}

/** Appends to the audit log. Never updates; never deletes. */
export async function recordPaymentEvent(
  db: Db,
  input: {
    paymentId?: string | null;
    orderId?: string | null;
    provider: string;
    oldStatus?: string | null;
    newStatus: string;
    source: 'webhook' | 'poll' | 'api' | 'admin' | 'system';
    providerStatus?: string | null;
    amountFils?: number | null;
    payload?: unknown;
    note?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO payment_events
       (payment_id, order_id, provider, old_status, new_status, source, provider_status, amount_fils, payload, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.paymentId ?? null,
      input.orderId ?? null,
      input.provider,
      input.oldStatus ?? null,
      input.newStatus,
      input.source,
      input.providerStatus ?? null,
      input.amountFils ?? null,
      input.payload ? JSON.stringify(input.payload) : null,
      input.note ?? null,
    ],
  );
}

export async function getOrder(db: Db, orderId: string) {
  const { rows } = await db.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  return rows[0] ?? null;
}

export async function getPaymentByProviderRef(
  db: Db,
  provider: string,
  providerPaymentId: string,
) {
  const { rows } = await db.query(
    `SELECT * FROM payments WHERE provider = $1 AND provider_payment_id = $2`,
    [provider, providerPaymentId],
  );
  return rows[0] ?? null;
}

export async function getPaymentForOrder(db: Db, orderId: string) {
  const { rows } = await db.query(
    `SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [orderId],
  );
  return rows[0] ?? null;
}

/**
 * Applies a new payment status, writing the audit row and moving the
 * order with it. Returns whether the transition was applied — callers use
 * `false` to skip the (expensive, side-effect-heavy) confirmation work on
 * a duplicate webhook.
 */
export async function applyPaymentStatus(
  db: PoolClient,
  args: {
    paymentId: string;
    nextStatus: PaymentStatus;
    source: 'webhook' | 'poll' | 'api' | 'admin' | 'system';
    providerStatus?: string | null;
    payload?: unknown;
    capturedFils?: number;
    refundedFils?: number;
    note?: string;
  },
): Promise<{ applied: boolean; payment: any }> {
  // Lock the payment row: two webhook deliveries racing for the same
  // payment serialise here, so exactly one performs the transition.
  const { rows } = await db.query(
    `SELECT * FROM payments WHERE id = $1 FOR UPDATE`,
    [args.paymentId],
  );
  const payment = rows[0];
  if (!payment) throw new Error(`Unknown payment ${args.paymentId}`);

  const current = payment.status as PaymentStatus;
  const isRefundStatus = (st: PaymentStatus) => st === 'refunded' || st === 'partially_refunded';
  // A SECOND partial refund keeps the status at partially_refunded: only the
  // refunded total grows. Record the new total (and catch the ledger up) instead
  // of dropping it as a repeat.
  if (current === args.nextStatus && isRefundStatus(current)
      && args.refundedFils != null && args.refundedFils > Number(payment.refunded_fils ?? 0)) {
    await catchUpRefundLedger(db, payment, args.refundedFils, args.providerStatus ?? null);
    const { rows: grown } = await db.query(
      `UPDATE payments SET refunded_fils = GREATEST(refunded_fils, $2),
              last_provider_status = COALESCE($3, last_provider_status),
              raw = COALESCE($4, raw), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [payment.id, args.refundedFils, args.providerStatus ?? null, args.payload ? JSON.stringify(args.payload) : null],
    );
    await recordPaymentEvent(db, {
      paymentId: payment.id, orderId: payment.order_id, provider: payment.provider,
      oldStatus: current, newStatus: current, source: args.source, providerStatus: args.providerStatus,
      amountFils: payment.amount_fils, payload: args.payload,
      note: `Refunded total rose from ${Number(payment.refunded_fils ?? 0)} to ${args.refundedFils} fils`,
    });
    return { applied: true, payment: grown[0] };
  }
  // The SAME status again is a no-op, not an anomaly worth an audit row: the
  // status poll (every ~2 s while a customer waits) and the reconcile sweep
  // re-verify open payments over and over. Logging each repeat wrote ~50,000
  // "Ignored processing" rows for two abandoned checkouts (94% of payment_events).
  if (current === args.nextStatus) return { applied: false, payment };
  if (!canTransition(current, args.nextStatus)) {
    await recordPaymentEvent(db, {
      paymentId: payment.id,
      orderId: payment.order_id,
      provider: payment.provider,
      oldStatus: current,
      newStatus: current,
      source: args.source,
      providerStatus: args.providerStatus,
      payload: args.payload,
      note: `Ignored ${args.nextStatus} — not a legal transition from ${current}`,
    });
    return { applied: false, payment };
  }

  // Decide whether THIS payment may move the ORDER's status. An order can have
  // several payment attempts (a re-opened pay link, a second Checkout tab); an
  // old abandoned session expiring must never walk a paid order back, and a
  // second success on an already-paid order is an extra charge for staff to
  // refund, not a second booking.
  const { rows: orderRows } = await db.query<{ status: string }>(
    `SELECT status FROM orders WHERE id = $1 FOR UPDATE`,
    [payment.order_id],
  );
  const orderStatus = orderRows[0]?.status ?? null;
  const orderSettled =
    orderStatus === 'paid' || orderStatus === 'refunded' || orderStatus === 'partially_refunded';
  const { rows: siblingRows } = await db.query<{ newer: boolean; other_paid: boolean }>(
    `SELECT
        EXISTS (SELECT 1 FROM payments
                 WHERE order_id = $1 AND id <> $2 AND created_at > $3) AS newer,
        EXISTS (SELECT 1 FROM payments
                 WHERE order_id = $1 AND id <> $2
                   AND status IN ('paid','captured','partially_refunded','refunded')) AS other_paid`,
    [payment.order_id, payment.id, payment.created_at],
  );
  const isLatest = !siblingRows[0]?.newer;
  const otherPaid = Boolean(siblingRows[0]?.other_paid);
  const nextIsSuccess = args.nextStatus === 'paid' || args.nextStatus === 'captured';
  const nextIsRefund = args.nextStatus === 'refunded' || args.nextStatus === 'partially_refunded';
  const currentIsSuccess = current === 'paid' || current === 'captured';

  let moveOrder: boolean;
  let doublePayment = false;
  let skipNote: string | null = null;
  if (nextIsSuccess) {
    if (!currentIsSuccess && (otherPaid || orderSettled)) {
      // A second, separate payment succeeded on an order that is already paid.
      doublePayment = true;
      moveOrder = false;
      skipNote = `Second successful payment on already-${orderStatus ?? 'paid'} order — order left unchanged, ops alerted (double_payment)`;
    } else {
      // Real money in: the order becomes paid even if this was an older session.
      // (paid -> captured on the same payment just keeps the order paid.)
      moveOrder = !(orderSettled && orderStatus !== 'paid');
    }
  } else if (nextIsRefund) {
    // A refund of this payment. If another payment still covers the order
    // (e.g. refunding a double payment), the order stays as it is.
    moveOrder = !otherPaid;
    if (!moveOrder) skipNote = `Refund on payment ${payment.id}; another payment still covers the order — order left unchanged`;
  } else {
    // failed / cancelled / processing / needs_review: only the order's latest
    // payment attempt may move it, and never once the order is paid/refunded.
    moveOrder = isLatest && !orderSettled;
    if (!moveOrder) {
      skipNote = orderSettled
        ? `Stale ${args.nextStatus} on payment ${payment.id} — order already ${orderStatus}, left unchanged`
        : `Stale ${args.nextStatus} on superseded payment ${payment.id} — a newer payment attempt exists, order left unchanged`;
    }
  }

  // A refund made outside the app (provider dashboard) reaches us only here: put
  // it in the refunds ledger and on the receipt, like an in-app refund. Not for a
  // refund of an extra payment while another one still covers the order.
  if (nextIsRefund && moveOrder && args.refundedFils != null) {
    await catchUpRefundLedger(db, payment, args.refundedFils, args.providerStatus ?? null);
  }

  const { rows: updated } = await db.query(
    `UPDATE payments
        SET status = $2,
            last_provider_status = COALESCE($3, last_provider_status),
            -- What was collected never shrinks because money went back.
            captured_fils = CASE WHEN $2 IN ('refunded','partially_refunded')
                                 THEN GREATEST(captured_fils, COALESCE($4, 0))
                                 ELSE COALESCE($4, captured_fils) END,
            refunded_fils = GREATEST(refunded_fils, COALESCE($5, refunded_fils)),
            raw = COALESCE($6, raw),
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [
      payment.id,
      args.nextStatus,
      args.providerStatus ?? null,
      args.capturedFils ?? null,
      args.refundedFils ?? null,
      args.payload ? JSON.stringify(args.payload) : null,
    ],
  );

  if (moveOrder) {
    await db.query(
      `UPDATE orders SET status = $2, updated_at = now() WHERE id = $1`,
      [payment.order_id, orderStatusFor(args.nextStatus)],
    );
  }

  if (doublePayment) {
    await db.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       SELECT NULL, 'ops_alert', 'double_payment', now(), $1
        WHERE NOT EXISTS (
          SELECT 1 FROM notifications
           WHERE template = 'double_payment' AND payload->>'orderId' = $2
             AND payload->>'paymentId' = $3)`,
      [
        JSON.stringify({ orderId: payment.order_id, paymentId: payment.id, amountFils: Number(payment.amount_fils) }),
        payment.order_id,
        String(payment.id),
      ],
    );
  }

  await recordPaymentEvent(db, {
    paymentId: payment.id,
    orderId: payment.order_id,
    provider: payment.provider,
    oldStatus: current,
    newStatus: args.nextStatus,
    source: args.source,
    providerStatus: args.providerStatus,
    amountFils: payment.amount_fils,
    payload: args.payload,
    note: [args.note, skipNote].filter(Boolean).join(' — ') || null,
  });

  // When the payment row moved but the ORDER did not (stale session expiring,
  // or a second success on a paid order), report `applied: false` so callers
  // skip order-level side effects: no hold release / failure push for a stale
  // attempt, and no second confirmation / sale / capture for a double payment.
  if (!moveOrder && !nextIsRefund) return { applied: false, payment: updated[0] };
  return { applied: true, payment: updated[0] };
}

/** The sales receipt(s) of an order ($1): by order, by the event it created, or (an
 *  add-on) by its parent event. Shared with refund.ts. */
export const RECEIPT_FOR_ORDER_SQL = `(order_id = $1
   OR event_id IN (SELECT id FROM events WHERE order_id = $1)
   OR (NOT EXISTS (SELECT 1 FROM finance_receipts x WHERE x.order_id = $1)
       -- a tip is the crew's money, never part of the party's sales receipt
       AND (SELECT kind FROM orders WHERE id = $1) IS DISTINCT FROM 'tip'
       AND (event_id = (SELECT event_id FROM orders WHERE id = $1)
            OR order_id = (SELECT e.order_id FROM events e
                            WHERE e.id = (SELECT event_id FROM orders WHERE id = $1)))))`;

/**
 * The provider reports `providerRefundedFils` refunded on this payment. Whatever is
 * beyond what we already know of — the larger of the payment's refunded_fils and the
 * order's refunds ledger (an in-app or by-hand refund writes both / the ledger) — was
 * refunded OUTSIDE the app: record it in `refunds`, on the sales receipt, and tell ops.
 * Never moves money; never touches what was paid. Idempotent: a replay finds nothing new.
 */
export async function catchUpRefundLedger(
  db: PoolClient,
  payment: { id: string; order_id: string; provider: string; refunded_fils: number | string | null },
  providerRefundedFils: number,
  providerReference: string | null,
): Promise<number> {
  const ledger = Number((await db.query<{ s: string }>(
    `SELECT COALESCE(SUM(amount_fils),0)::bigint AS s FROM refunds WHERE order_id = $1`, [payment.order_id],
  )).rows[0]?.s ?? 0);
  const known = Math.max(Number(payment.refunded_fils ?? 0), ledger);
  const delta = Math.round(providerRefundedFils) - known;
  if (!(delta > 0)) return 0;
  const { rows: ord } = await db.query<{ event_id: string | null; customer_id: string | null }>(
    `SELECT event_id, customer_id FROM orders WHERE id = $1`, [payment.order_id]);
  const note = `Refunded outside the app (at ${payment.provider}); recorded from the provider's refunded total`;
  await db.query(
    `INSERT INTO refunds (order_id, event_id, customer_id, amount_fils, reason_category, reason_note, event_cancelled, provider_reference, created_by)
     VALUES ($1,$2,$3,$4,'other',$5,FALSE,$6,'provider')`,
    [payment.order_id, ord[0]?.event_id ?? null, ord[0]?.customer_id ?? null, delta, note, providerReference],
  );
  await db.query('SAVEPOINT external_refund_receipt');
  try {
    await db.query(
      `UPDATE finance_receipts
          SET refunded_fils = refunded_fils + $2,
              refunded_items = refunded_items || $3::jsonb
        WHERE ${RECEIPT_FOR_ORDER_SQL}`,
      [payment.order_id, delta, JSON.stringify([{ label: null, amountFils: delta, reasonCategory: 'other', at: new Date().toISOString(), source: 'provider' }])],
    );
    await db.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       VALUES (NULL, 'ops_alert', 'order_needs_review', now(), $1)`,
      [JSON.stringify({ orderId: payment.order_id, reason: `A refund of ${delta} fils was made outside the app (${payment.provider}). It is now on the refunds list and the receipt; check whether the event should change.` })],
    );
    await db.query('RELEASE SAVEPOINT external_refund_receipt');
  } catch (err) {
    await db.query('ROLLBACK TO SAVEPOINT external_refund_receipt');
    console.error('[refund] external refund receipt update failed:', (err as Error).message);
  }
  return delta;
}

/** Flags an order for a human. Used on amount mismatch and late success. */
export async function flagForReview(
  db: Db,
  orderId: string,
  reason: string,
  provider = 'system',
): Promise<void> {
  // A paid / refunded order is never downgraded to needs_review by a problem
  // on some OTHER (stale or extra) payment attempt — the alert below still
  // reaches staff.
  await db.query(
    `UPDATE orders SET status = 'needs_review', updated_at = now()
      WHERE id = $1 AND status NOT IN ('paid','refunded','partially_refunded')`,
    [orderId],
  );
  await recordPaymentEvent(db, {
    orderId,
    provider,
    newStatus: 'needs_review',
    source: 'system',
    note: reason,
  });
  await db.query(
    `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
     VALUES (NULL, 'ops_alert', 'order_needs_review', now(), $1)`,
    [JSON.stringify({ orderId, reason })],
  );
}

export { pool };
