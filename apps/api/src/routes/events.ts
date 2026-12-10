/**
 * "My Event" — everything a customer can do after their booking is
 * confirmed. Every route is scoped to the customer who owns the event.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  computeRefund,
  eventDateYMD,
  formatAed,
  formatHour,
  isCancelled,
  parseHour,
  purchasableExtraHours,
  extraHoursAllowed,
  quoteAddons,
  REFUND_TIERS,
  suggestedSocksPairs,
} from '@eventana/shared';

/** "17:00" -> "5:00 PM". Times are stored 24h and displayed 12h. */
const display = (time: string) => formatHour(parseHour(time));
import { pool, withTransaction } from '../db/pool.js';
import { loadConfig } from '../domain/settings.js';
import { CheckoutError, startAddonCheckout, startTipCheckout } from '../domain/checkout.js';
import { signUpload, uploadsEnabled } from '../integrations/cloudinary.js';
import { registerDevice, pushToStaff } from '../integrations/push.js';
import { generateEventPass, walletEnabled } from '../integrations/wallet.js';
import { customerFromRequest, verifyFeedbackToken, issueFeedbackToken } from '../domain/customerAuth.js';
import { rescheduleEvent, RescheduleError, RESCHEDULE_MIN_HOURS } from '../domain/reschedule.js';
import { refundOrderMoney } from '../domain/refund.js';
import { recordGoodFeedbackRewards } from '../domain/incentives.js';
import { cancelPendingFeedbackNotifications } from '../domain/feedbackReminders.js';
import { tabbySandboxBlocked } from './public.js';

const PROVIDER_UNAVAILABLE = { error: 'provider_unavailable', message: 'This payment method is not available right now. Please choose another.' };

/**
 * The customer is identified by their signed session token — never a raw
 * client-set id. Unauthenticated requests get an empty id, so scoped queries
 * return nothing instead of another customer's (or the demo customer's) data.
 */
function customerIdOf(request: any): string {
  return customerFromRequest(request);
}

/**
 * The single refusal a cancelled event gives to every self-service write:
 * add-ons, extra hours, socks, servings and location changes.
 */
const CANCELLED_ERROR = {
  error: 'event_cancelled',
  message:
    'This event has been cancelled. Additional purchases and location changes are no longer available — please contact the Eventana team.',
};

export async function eventRoutes(app: FastifyInstance) {
  app.get('/api/events', async (request) => {
    const customerId = customerIdOf(request);
    const { rows } = await pool.query(
      `SELECT e.id, e.event_date, e.start_time, e.base_end_time, e.phase,
              e.celebration_type, e.package_id, p.name AS package_name,
              e.emirate, o.total_fils,
              -- Has this event already been rated? (drives the auto feedback pop-up)
              NOT EXISTS (SELECT 1 FROM event_ratings er WHERE er.event_id = e.id) AS unrated
         FROM events e
         JOIN orders o ON o.id = e.order_id
         LEFT JOIN packages p ON p.id = e.package_id
        WHERE e.customer_id = $1
        ORDER BY e.event_date DESC`,
      [customerId],
    );
    // Dubai calendar days (UTC+4, no DST) — the UTC date lags by a day before 4am.
    const dubaiYMD = (ms: number) => new Date(ms + 4 * 3_600_000).toISOString().slice(0, 10);
    const today = dubaiYMD(Date.now());
    const thirtyAgo = dubaiYMD(Date.now() - 30 * 86400000);
    const live = rows.map((r) => {
      // event_date is a DATE: read its calendar day, not the UTC instant.
      const dateStr = r.event_date ? eventDateYMD(r.event_date) || null : null;
      // The party is over (or started) AND still un-rated AND finished within the
      // last 30 days → the app should pop the 3-step feedback for it. Carry a
      // signed token so the same GuestFeedback wizard works for a logged-in
      // customer without a separate authenticated path.
      const needsFeedback =
        ['Party Started', 'Event Completed'].includes(r.phase) &&
        r.unrated === true &&
        dateStr != null && dateStr <= today && dateStr >= thirtyAgo;
      return {
        id: r.id,
        date: r.event_date,
        startTime: r.start_time,
        endTime: r.base_end_time,
        startDisplay: display(r.start_time),
        endDisplay: display(r.base_end_time),
        phase: r.phase,
        celebrationType: r.celebration_type,
        packageName: r.package_name,
        emirate: r.emirate,
        totalDisplay: formatAed(Number(r.total_fils)),
        historical: false,
        needsFeedback,
        feedbackToken: needsFeedback ? issueFeedbackToken(r.id) : null,
      };
    });

    // Past QuickBooks celebrations (the WhatsApp-era sales) — shown read-only so a
    // returning customer sees their full history. Matched to this customer by
    // EMAIL only (never by name), so one customer can never see another's orders;
    // the historical_customers → historical_orders join stays within QuickBooks's
    // own consistent naming. Best-effort: never breaks the live list.
    let historical: Array<Record<string, unknown>> = [];
    try {
      const cust = await pool.query<{ email: string | null }>(`SELECT email FROM customers WHERE id = $1`, [customerId]);
      const email = cust.rows[0]?.email;
      if (email) {
        const h = await pool.query<{ id: string; txn_date: string | null; product: string | null; total_fils: string; emirate: string | null }>(
          `SELECT ho.id, to_char(ho.txn_date,'YYYY-MM-DD') AS txn_date, ho.product, ho.total_fils, hc.emirate
             FROM historical_customers hc
             JOIN historical_orders ho ON lower(btrim(ho.customer_name)) = lower(btrim(hc.full_name))
            WHERE lower(hc.email) = lower($1)
              AND ho.txn_type IN ('Invoice', 'Sales Receipt')
              AND ho.total_fils > 0
            ORDER BY ho.txn_date DESC NULLS LAST`,
          [email],
        );
        historical = h.rows.map((r) => ({
          id: `HIST-${r.id}`,
          date: r.txn_date,
          startTime: null, endTime: null, startDisplay: '', endDisplay: '',
          phase: null,
          celebrationType: null,
          packageName: r.product || 'Celebration',
          emirate: r.emirate || '',
          totalDisplay: formatAed(Number(r.total_fils)),
          historical: true,
        }));
      }
    } catch {
      /* history is a bonus; a failure here must never break My Events */
    }

    return [...live, ...historical];
  });

  /**
   * Real loyalty balance for the signed-in customer. Points are already
   * earned on every confirmed booking (see confirmBooking); this exposes the
   * true balance, tier and history so the app can stop showing invented
   * numbers. Redeemable value is shown once redemption ships.
   */
  app.get('/api/rewards', async (request) => {
    const customerId = customerIdOf(request);

    const { rows: cust } = await pool.query(
      `SELECT loyalty_points, referral_code, referral_credit_fils FROM customers WHERE id = $1`,
      [customerId],
    );
    const points = Number(cust[0]?.loyalty_points ?? 0);
    const referralCode = cust[0]?.referral_code ?? null;
    const creditFils = Number(cust[0]?.referral_credit_fils ?? 0);

    const { rows: earned } = await pool.query(
      `SELECT COALESCE(SUM(points),0) AS earned
         FROM loyalty_transactions WHERE customer_id = $1 AND points > 0`,
      [customerId],
    );
    const lifetimeEarned = Number(earned[0]?.earned ?? 0);

    // Personal, unused, unexpired vouchers — the AED 600 "come back" win-back code
    // (a fixed-amount code with a minimum spend). Any legacy percent vouchers are
    // deliberately excluded now that the win-back replaces them.
    const { rows: voucherRows } = await pool.query(
      `SELECT code, kind, value, min_spend_fils, expires_at
         FROM promo_codes p
        WHERE p.customer_id = $1 AND p.active AND p.kind = 'fixed'
          AND (p.expires_at IS NULL OR p.expires_at > now())
          AND (p.max_uses IS NULL OR p.uses < p.max_uses)
          AND NOT EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.code = p.code AND r.customer_id = $1)
        ORDER BY p.created_at DESC`,
      [customerId],
    );
    const vouchers = voucherRows.map((v) => ({
      code: v.code,
      amountFils: Number(v.value),
      minSpendFils: Number(v.min_spend_fils),
      expiresAt: v.expires_at?.toISOString?.() ?? null,
    }));

    const { rows: history } = await pool.query(
      `SELECT points, reason, created_at
         FROM loyalty_transactions WHERE customer_id = $1
        ORDER BY created_at DESC LIMIT 50`,
      [customerId],
    );

    // Tiers are earned by lifetime points, so a redemption never demotes a
    // customer. Thresholds are deliberately simple and easy to tune later.
    const TIERS = [
      { name: 'SILVER', min: 0 },
      { name: 'GOLD', min: 3000 },
      { name: 'PLATINUM', min: 8000 },
    ];
    let tierIndex = 0;
    for (let i = 0; i < TIERS.length; i++) if (lifetimeEarned >= TIERS[i].min) tierIndex = i;
    const next = TIERS[tierIndex + 1] ?? null;
    const floor = TIERS[tierIndex].min;
    const progressPct = next
      ? Math.min(100, Math.round(((lifetimeEarned - floor) / (next.min - floor)) * 100))
      : 100;

    return {
      points,
      redeemableFils: points * 2, // 100 points = AED 2
      referralCode,
      creditFils,
      vouchers,
      lifetimeEarned,
      tier: TIERS[tierIndex].name,
      nextTier: next?.name ?? null,
      pointsToNextTier: next ? Math.max(0, next.min - lifetimeEarned) : 0,
      progressPct,
      history: history.map((h) => ({
        points: h.points,
        reason: h.reason,
        at: h.created_at?.toISOString?.() ?? null,
      })),
    };
  });

  /**
   * Rebooking — reconstruct the exact selections from a past booking into a
   * fresh draft the app can drop the customer straight into (with a new date
   * and a re-pin). Reads the original cart, the faithful source of truth.
   */
  app.get('/api/events/:eventId/rebook', async (request, reply) => {
    const customerId = customerIdOf(request);
    const { eventId } = request.params as { eventId: string };
    const { rows } = await pool.query(
      `SELECT o.cart FROM events e JOIN orders o ON o.id = e.order_id
        WHERE e.id = $1 AND e.customer_id = $2`,
      [eventId, customerId],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    const cart = (rows[0].cart ?? {}) as any;

    const services: Record<string, number> = {};
    for (const s of cart.services ?? []) if (s?.serviceId && s.quantity > 0) services[s.serviceId] = s.quantity;

    return {
      celebrationType: cart.celebrationType ?? 'kids',
      ageBand: cart.ageBand ?? null,
      packageId: cart.packageId ?? null,
      services,
      themeId: cart.themeId ?? null,
      customTheme: Boolean(cart.customTheme),
      themeBrief: cart.themeBrief ?? null,
      castleVariant: cart.castleVariant ?? null,
      emirate: cart.emirate ?? 'Dubai',
      // 0 = not specified. Manual/offer bookings often don't collect a headcount;
      // don't fabricate "25" (it drove per-guest deductions and over-staffing).
      childrenCount: cart.childrenCount ?? 0,
      movie: cart.movie ?? null,
      eventFor: cart.eventFor ?? '',
      address: cart.address ?? { area: '', street: '', villa: '', details: '' },
      mapPin: cart.mapPin ?? null,
      // Option choices, so a rebook keeps what the customer picked last time.
      stationColors: cart.stationColors ?? null,
      mascotChoice: cart.mascotChoice ?? null,
      glamDolls: cart.glamDolls ?? null,
      customization: cart.customization ?? null,
      referenceImages: cart.referenceImages ?? null,
    };
  });

  /**
   * Self-service reschedule — move the date/time when the event is more than
   * 72h away and the assets are free in the new slot. Theme changes and
   * cancellations stay with the team.
   */
  app.post('/api/events/:eventId/reschedule', async (request, reply) => {
    const customerId = customerIdOf(request);
    if (!customerId) return reply.status(401).send({ error: 'auth_required' });
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    try {
      const r = await rescheduleEvent({
        eventId,
        customerId,
        newDate: parsed.data.date,
        newStartTime: parsed.data.startTime,
      });
      // The event window moved: re-run staffing (so crew/driver double-booking
      // conflicts are re-evaluated for the NEW time and stale ones clear) and
      // regenerate prep (so task due-dates track the new date). Both are
      // idempotent rebuilds that keep completed work; fire-and-forget so a slow
      // engine never blocks the customer's reschedule response.
      void import('../domain/staffing.js')
        .then(({ assignStaffForEvent }) => assignStaffForEvent(eventId))
        .catch((e) => console.error('[staffing] reschedule re-assign failed:', (e as Error).message));
      void import('../domain/prep.js')
        .then(({ generatePrepTasks }) => generatePrepTasks(eventId))
        .catch((e) => console.error('[prep] reschedule re-generate failed:', (e as Error).message));
      // rescheduleEvent re-aligns EXISTING active reminders, but a booking made
      // <3 days out never had a 3-day row, and a reminder briefly in the past was
      // cancelled — neither resurrects on a move to a far-future date. Idempotently
      // (re)create the lifecycle set so the customer still gets "3 days to go"
      // (NOT EXISTS skips any reminder already active, so no duplicate).
      void import('../domain/lifecycle.js')
        .then(({ enqueueBookingLifecycle }) => enqueueBookingLifecycle(eventId))
        .catch((e) => console.error('[lifecycle] reschedule re-enqueue failed:', (e as Error).message));
      return { ok: true, ...r };
    } catch (err) {
      if (err instanceof RescheduleError) {
        const status = err.code === 'not_found' ? 404 : err.code === 'unavailable' ? 409 : 422;
        return reply.status(status).send({ error: err.code, message: err.message });
      }
      request.log.error({ err }, 'reschedule failed');
      return reply.status(500).send({ error: 'reschedule_failed' });
    }
  });

  /**
   * Cancellation refund preview — server-authoritative, no changes made. The
   * app shows exactly this before the customer confirms, so the number they
   * see is the number that will be honoured. Refund policy lives in
   * packages/shared/src/refund.ts (Terms & Conditions §7).
   */
  const startMsOf = (ev: { event_date: unknown; start_time: string }): number =>
    Date.parse(
      `${eventDateYMD(ev.event_date)}T${ev.start_time}:00+04:00`,
    );

  /**
   * What the customer has actually paid (and not yet had back) for this event:
   * the main booking order net of refunds already recorded, plus every paid
   * add-on order bought for the same event (their own orders) net of theirs.
   * The cancellation policy applies to the whole of it.
   */
  type Q = (sql: string, params: unknown[]) => Promise<{ rows: any[] }>;
  const paidForCancel = async (q: Q, eventId: string, mainOrderId: string, mainTotalFils: number, lock = false) => {
    const mainRefunded = Number((await q(
      `SELECT COALESCE(SUM(amount_fils),0)::bigint s FROM refunds WHERE order_id = $1`, [mainOrderId],
    )).rows[0]?.s ?? 0);
    const addonRows = (await q(
      `SELECT o.id, o.total_fils,
              (SELECT COALESCE(SUM(r.amount_fils),0)::bigint FROM refunds r WHERE r.order_id = o.id) AS refunded
         FROM orders o
        WHERE o.event_id = $1 AND o.kind = 'addon' AND o.status IN ('paid','partially_refunded')
        ORDER BY o.id${lock ? ' FOR UPDATE OF o' : ''}`,
      [eventId],
    )).rows;
    const mainNet = Math.max(0, mainTotalFils - mainRefunded);
    const addons = addonRows
      .map((r) => ({ id: String(r.id), net: Math.max(0, Number(r.total_fils) - Number(r.refunded)) }))
      .filter((a) => a.net > 0);
    return { mainNet, addons, totalNet: mainNet + addons.reduce((s, a) => s + a.net, 0) };
  };
  const CANCELLABLE_ORDER_STATUSES = ['paid', 'partially_refunded'];

  const refundView = (ev: {
    event_date: unknown;
    start_time: string;
    total_fils: unknown;
    quote: any;
  }) => {
    const hoursToEvent = (startMsOf(ev) - Date.now()) / 3_600_000;
    const b = computeRefund({
      lines: ev.quote?.lines ?? [],
      totalPaidFils: Number(ev.total_fils),
      hoursToEvent,
    });
    return {
      ...b,
      totalPaidDisplay: formatAed(b.totalPaidFils),
      deliveryDisplay: formatAed(b.deliveryFils),
      nonRefundableExtrasDisplay: formatAed(b.nonRefundableExtrasFils),
      partyValueDisplay: formatAed(b.partyValueFils),
      refundDisplay: formatAed(b.refundFils),
      deductionDisplay: formatAed(b.deductionFils),
    };
  };

  app.get('/api/events/:eventId/cancellation-quote', async (request, reply) => {
    const customerId = customerIdOf(request);
    if (!customerId) return reply.status(401).send({ error: 'auth_required' });
    const { eventId } = request.params as { eventId: string };
    const { rows } = await pool.query(
      `SELECT e.phase, e.event_date, e.start_time, o.id AS order_id, o.status AS order_status, o.total_fils, o.quote
         FROM events e JOIN orders o ON o.id = e.order_id
        WHERE e.id = $1 AND e.customer_id = $2`,
      [eventId, customerId],
    );
    const ev = rows[0];
    if (!ev) return reply.status(404).send({ error: 'not_found' });

    const alreadyCancelled = isCancelled(ev.phase);
    const started = ['Party Started', 'Event Completed'].includes(ev.phase);
    const passed = startMsOf(ev) - Date.now() <= 0;
    const orderOk = CANCELLABLE_ORDER_STATUSES.includes(ev.order_status);
    const cancellable = !alreadyCancelled && orderOk && !started && !passed;
    const paid = await paidForCancel((s, p) => pool.query(s, p), eventId, ev.order_id, Number(ev.total_fils));

    return {
      cancellable,
      reason: alreadyCancelled
        ? 'already_cancelled'
        : !orderOk
          ? 'not_paid'
          : started || passed
            ? 'event_started'
            : null,
      refund: refundView({ ...ev, total_fils: paid.totalNet }),
      refundEta: 'approximately 7 business days',
      policy: REFUND_TIERS,
    };
  });

  /**
   * Customer-initiated cancellation. This cancels the event and records the
   * refund the policy owes — it does NOT move money. The actual refund is a
   * separate, staff-reviewed step (the existing admin refund route), which is
   * what flips the refund to "processed" and sends the refund email. Guarded
   * against double-clicks and stale clients by the phase check under a row lock.
   */
  app.post('/api/events/:eventId/cancel', async (request, reply) => {
    const customerId = customerIdOf(request);
    if (!customerId) return reply.status(401).send({ error: 'auth_required' });
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({ reason: z.string().max(500).optional() });
    const parsed = schema.safeParse(request.body ?? {});
    const reason =
      (parsed.success && parsed.data.reason?.trim()) || 'Customer cancelled from the app';

    const result = await withTransaction(async (db) => {
      const { rows } = await db.query(
        `SELECT e.*, o.id AS order_id, o.status AS order_status, o.total_fils, o.quote
           FROM events e JOIN orders o ON o.id = e.order_id
          WHERE e.id = $1 AND e.customer_id = $2
          FOR UPDATE OF e`,
        [eventId, customerId],
      );
      const ev = rows[0];
      if (!ev) return { code: 404 as const, error: 'not_found' };
      if (isCancelled(ev.phase)) return { code: 409 as const, error: 'already_cancelled' };
      if (!CANCELLABLE_ORDER_STATUSES.includes(ev.order_status)) return { code: 409 as const, error: 'not_paid' };
      if (['Party Started', 'Event Completed'].includes(ev.phase)) {
        return { code: 409 as const, error: 'event_started' };
      }
      if (startMsOf(ev) - Date.now() <= 0) return { code: 409 as const, error: 'event_passed' };

      // The policy covers everything still held for this event: the booking
      // (minus refunds already made) AND its paid add-on orders.
      const paid = await paidForCancel((s, p) => db.query(s, p), eventId, ev.order_id, Number(ev.total_fils), true);
      const hoursToEvent = (startMsOf(ev) - Date.now()) / 3_600_000;
      const b = computeRefund({
        lines: ev.quote?.lines ?? [],
        totalPaidFils: paid.totalNet,
        hoursToEvent,
      });
      // Split the policy refund across the orders pro rata to what each still
      // holds; the main booking takes the rounding remainder.
      const addonShares = paid.addons.map((a) => ({
        orderId: a.id,
        amountFils: paid.totalNet > 0 ? Math.min(a.net, Math.floor((b.refundFils * a.net) / paid.totalNet)) : 0,
      }));
      const mainShare = Math.min(paid.mainNet, b.refundFils - addonShares.reduce((s, a) => s + a.amountFils, 0));

      // Freeze the event.
      await db.query(
        `UPDATE events SET phase = 'Cancelled', eta = NULL, cancelled_at = now(),
                cancellation_reason = $2 WHERE id = $1`,
        [eventId, reason],
      );
      await db.query(
        `UPDATE inventory_holds SET status = 'released'
          WHERE event_id = $1 AND status IN ('held','reserved')`,
        [eventId],
      );
      // Void everything still PENDING on ANY channel for this event. A reminder
      // whose email already sent but whose whatsapp_sent_at is still NULL would
      // otherwise fire a WhatsApp for a cancelled event — so cancel on either
      // channel pending, not just sent_at IS NULL. (The cancellation_refund /
      // driver rows are inserted AFTER this, so they are untouched.)
      await db.query(
        `UPDATE notifications SET cancelled_at = now()
          WHERE event_id = $1 AND (sent_at IS NULL OR whatsapp_sent_at IS NULL) AND cancelled_at IS NULL`,
        [eventId],
      );
      // (Loyalty points EARNED are reversed, and points / store credit SPENT are
      // returned, when the refund is PROCESSED — see refundOrderMoney. Doing it
      // here too would double-reverse the earned points.)
      // Tell the assigned driver the delivery is off (fresh row, not cancelled).
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES ($1,'driver','driver_order_cancelled', now(), $2)`,
        [eventId, JSON.stringify({ eventId })],
      );
      await db.query(
        `UPDATE event_tasks SET status = 'done' WHERE event_id = $1 AND status <> 'done'`,
        [eventId],
      );

      // Record the cancellation + the refund we owe. A 0% refund is recorded
      // as 'none' so the team isn't asked to process a zero payout.
      const refundStatus = b.refundFils > 0 ? 'pending' : 'none';
      await db.query(
        `INSERT INTO cancellations
           (order_id, event_id, cancelled_by, reason, total_paid_fils, delivery_fils,
            non_refundable_fils, party_value_fils, refund_percent, refund_amount_fils, refund_status)
         VALUES ($1,$2,'customer',$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (order_id) DO NOTHING`,
        [
          ev.order_id,
          eventId,
          reason,
          b.totalPaidFils,
          b.deliveryFils,
          b.nonRefundableExtrasFils,
          b.partyValueFils,
          b.percent,
          b.refundFils,
          refundStatus,
        ],
      );

      // Ops: a finance task to action the refund, plus a dashboard alert.
      await db.query(
        `INSERT INTO event_tasks (event_id, department, title)
         VALUES ($1,'finance',$2)`,
        [
          eventId,
          b.refundFils > 0
            ? `Customer cancelled — process ${b.percent}% refund (${formatAed(b.refundFils)})`
            : `Customer cancelled — no refund due per policy`,
        ],
      );
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES ($1,'ops_alert','order_cancelled', now(), $2)`,
        [
          eventId,
          JSON.stringify({
            orderId: ev.order_id,
            refundFils: b.refundFils,
            percent: b.percent,
          }),
        ],
      );

      // Customer: the cancellation email (with the refund breakdown).
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES ($1,'email','cancellation_refund', now(), $2)`,
        [eventId, JSON.stringify({ orderId: ev.order_id })],
      );

      return { code: 200 as const, breakdown: b, refundStatus, orderId: ev.order_id, mainShare, addonShares };
    });

    if (result.code !== 200) {
      return reply.status(result.code).send({ error: result.error });
    }

    // Auto-refund the money straight away through the payment provider (Stripe
    // etc.) and email the customer. Runs after the cancellation is committed so
    // a slow/failed provider call never rolls back the cancellation; on failure
    // the refund stays 'pending'/'failed' for the team to complete by hand.
    let refundStatus: string = result.refundStatus;
    if (result.refundStatus === 'pending' && result.breakdown.refundFils > 0) {
      const reasonText = `Customer cancellation — ${result.breakdown.percent}% per policy`;
      let allOk = true;
      if (result.mainShare > 0) {
        const r = await refundOrderMoney({
          orderId: result.orderId,
          amountFils: result.mainShare,
          reason: reasonText,
          reasonCategory: 'customer_cancellation',
          cancelEvent: true, // the customer is cancelling; the event is already frozen above
          createdBy: 'customer',
          source: 'customer_cancel',
        }).catch(() => ({ ok: false as const }));
        if (!r.ok) allOk = false;
      }
      // Each paid add-on order is its own provider payment — refund its share
      // through the provider too (not record-only).
      const failedAddons: string[] = [];
      for (const a of result.addonShares) {
        if (a.amountFils <= 0) continue;
        const r = await refundOrderMoney({
          orderId: a.orderId,
          amountFils: a.amountFils,
          reason: `${reasonText} (add-on)`,
          reasonCategory: 'customer_cancellation',
          cancelEvent: false,
          createdBy: 'customer',
          source: 'customer_cancel',
        }).catch(() => ({ ok: false as const }));
        if (!r.ok) { allOk = false; failedAddons.push(a.orderId); }
      }
      if (failedAddons.length) {
        await pool.query(
          `INSERT INTO event_tasks (event_id, department, title) VALUES ($1,'finance',$2)`,
          [eventId, `Customer cancelled — add-on refund failed for ${failedAddons.join(', ')}; refund by hand`],
        ).catch(() => {});
      }
      if (allOk && result.mainShare <= 0) {
        // Nothing left on the booking itself (refunded earlier) — the add-on
        // refunds settled the whole policy amount.
        await pool.query(
          `UPDATE cancellations SET refund_status = 'processed', processed_at = now() WHERE order_id = $1 AND refund_status = 'pending'`,
          [result.orderId],
        ).catch(() => {});
      }
      // Report the REAL state, not an optimistic guess: what the cancellation
      // row now says, downgraded if any add-on refund did not go through.
      const cx = await pool.query<{ refund_status: string }>(
        `SELECT refund_status FROM cancellations WHERE order_id = $1`, [result.orderId],
      ).catch(() => ({ rows: [] as Array<{ refund_status: string }> }));
      const dbStatus = cx.rows[0]?.refund_status ?? (allOk ? 'processed' : 'pending');
      refundStatus = dbStatus === 'processed' && !allOk ? 'partially_processed' : dbStatus;
    }

    return {
      ok: true,
      refundStatus,
      refund: {
        percent: result.breakdown.percent,
        refundFils: result.breakdown.refundFils,
        refundDisplay: formatAed(result.breakdown.refundFils),
        totalPaidDisplay: formatAed(result.breakdown.totalPaidFils),
      },
      refundEta: 'approximately 7 business days',
    };
  });

  app.get('/api/events/:eventId', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const customerId = customerIdOf(request);
    // A customer WITHOUT an account can open their own booking from the signed
    // link in our emails: the event-scoped feedback token grants read-only
    // access to THAT event only. A logged-in owner still sees it the normal way.
    const tokenOk = verifyFeedbackToken((request.query as { fb?: string })?.fb) === eventId;
    const cfg = await loadConfig();

    const { rows } = await pool.query(
      `SELECT e.*, o.total_fils, o.status AS order_status, o.cart, o.quote, p.name AS package_name,
              th.name AS theme_name,
              -- Booking reference the customer sees: the linked sales-receipt
              -- number (EV-<number>), matching the dashboard; event_id fallback.
              (SELECT fr.number FROM finance_receipts fr
                WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                ORDER BY (fr.event_id = e.id) DESC NULLS LAST, fr.id LIMIT 1) AS receipt_number,
              c.name AS contact_name, c.phone AS contact_phone, c.email AS contact_email,
              cx.cancelled_by, cx.refund_percent, cx.refund_amount_fils,
              cx.total_paid_fils AS cx_total_paid, cx.refund_status, cx.refund_reference,
              cx.processed_at AS refund_processed_at
         FROM events e
         JOIN orders o ON o.id = e.order_id
         JOIN customers c ON c.id = e.customer_id
         LEFT JOIN packages p ON p.id = e.package_id
         LEFT JOIN themes th ON th.id = e.theme_id
         LEFT JOIN cancellations cx ON cx.order_id = e.order_id
        WHERE e.id = $1 AND (e.customer_id = $2 OR $3 = true)`,
      [eventId, customerId, tokenOk],
    );
    const event = rows[0];
    if (!event) return reply.status(404).send({ error: 'not_found' });
    // The signed-in OWNER of this booking sees everything; a guest who opened it
    // via the forwardable feedback link (token only) gets rating context without
    // the private contact/address/card details.
    const fullView = !!customerId && customerId === event.customer_id;

    const [services, team, staffing, messages, designs, tasks, rating, payment, addonPaid] = await Promise.all([
      pool.query(`SELECT * FROM event_services WHERE event_id = $1 ORDER BY id`, [eventId]),
      pool.query(
        `SELECT m.id, m.name, m.role, m.color FROM event_team et
           JOIN team_members m ON m.id = et.member_id
          WHERE et.event_id = $1`,
        [eventId],
      ),
      pool.query(
        `SELECT es.role, es.status, es.part_time_name, es.is_leader, es.assignee_id, tm.name AS assignee_name
           FROM event_staff es LEFT JOIN team_members tm ON tm.id = es.assignee_id
          WHERE es.event_id = $1 ORDER BY es.is_leader DESC, es.role, es.slot`,
        [eventId],
      ),
      pool.query(
        `SELECT id, sender, author, body, created_at FROM messages
          WHERE event_id = $1 ORDER BY created_at`,
        [eventId],
      ),
      pool.query(`SELECT * FROM designs WHERE event_id = $1 ORDER BY version DESC`, [eventId]),
      pool.query(
        `SELECT count(*) FILTER (WHERE status = 'done')::int AS done, count(*)::int AS total
           FROM event_tasks WHERE event_id = $1`,
        [eventId],
      ),
      pool.query(`SELECT stars, feedback FROM event_ratings WHERE event_id = $1`, [eventId]),
      pool.query(
        `SELECT provider, captured_fils, amount_fils, created_at, raw FROM payments
          WHERE order_id = $1 AND status IN ('captured','paid','confirmed','succeeded')
          ORDER BY created_at DESC LIMIT 1`,
        [event.order_id],
      ),
      // Paid add-ons bought AFTER the original booking (their own orders, tied to
      // this event). They grow the sales receipt but NOT events.total_fils, so the
      // customer's booking view must fold them in or the total reads short.
      pool.query(
        `SELECT COALESCE(SUM(total_fils),0)::bigint v FROM orders
          WHERE event_id = $1 AND kind = 'addon' AND status IN ('paid','partially_refunded')`,
        [eventId],
      ),
    ]);
    const addonPaidFils = Number((addonPaid.rows[0] as any)?.v ?? 0);

    const serviceIds = services.rows.map((s) => s.service_id).filter(Boolean) as string[];
    const bookedServices = serviceIds
      .map((id) => cfg.services.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    // Extra servings are offered only for stations actually booked, and
    // package items count too (Popcorn, Cotton Candy, Ice Cream…).
    const stationLabels = services.rows.map((s) => String(s.label).toLowerCase());
    const extraServingOptions = [...cfg.services.values()]
      .filter((s) => s.extraServingFils !== null)
      .filter(
        (s) =>
          bookedServices.some((b) => b.id === s.id) ||
          stationLabels.some((l) => l.includes(s.name.replace(' Station', '').toLowerCase())),
      )
      .map((s) => ({
        serviceId: s.id,
        name: s.name,
        blockSize: cfg.rules.extraServingBlock,
        priceFils: s.extraServingFils!,
        priceDisplay: formatAed(s.extraServingFils!),
      }));

    const hasInflatable =
      bookedServices.some((s) => s.isInflatable) ||
      stationLabels.some((l) => /castle|bubble|slide|inflatable|football/.test(l));

    // A cancelled event sells nothing further and tracks nothing further.
    const cancelled = isCancelled(event.phase);

    const maxExtraHours = cancelled || !extraHoursAllowed(event)
      ? 0
      : purchasableExtraHours(event.start_time, cfg.rules, event.extra_hours);

    // Self-service reschedule is offered only while the event is comfortably
    // ahead (more than 72h) and not cancelled.
    const startMs = Date.parse(
      `${eventDateYMD(event.event_date)}T${event.start_time}:00+04:00`,
    );
    const canReschedule = !cancelled && startMs - Date.now() > RESCHEDULE_MIN_HOURS * 3_600_000;

    // Setup-spot photos the customer added ("put the main backdrop here"), so the
    // app can show each photo with its note and offer a delete.
    const setupPhotoRows = await pool.query(
      `SELECT id, photo_url AS url, description AS note
         FROM event_setup_photos WHERE event_id = $1 ORDER BY id`,
      [eventId],
    );

    return {
      id: event.id,
      // Private booking content (setup photos, chat, design proofs, contact) is
      // for the signed-in owner only — never the forwardable feedback link.
      setupPhotos: fullView ? setupPhotoRows.rows : [],
      // Customer-facing booking reference: EV-<sales-receipt number>, matching the
      // dashboard and all customer emails/WhatsApp; falls back to the event id.
      reference: event.receipt_number ? `EV-${event.receipt_number}` : event.id,
      orderId: event.order_id,
      phase: event.phase,
      cancelled,
      canReschedule,
      // Only offer "Add to Apple Wallet" when the pass certificates are actually
      // configured — otherwise the button just errors "Pass not available yet".
      walletEnabled: !cancelled && walletEnabled(),
      cancelledAt: event.cancelled_at,
      cancellationReason: event.cancellation_reason,
      // Whether the customer may cancel from the app right now, and (once
      // cancelled) the refund the server computed and its progress.
      canCancel:
        !cancelled &&
        CANCELLABLE_ORDER_STATUSES.includes(event.order_status) &&
        !['Party Started', 'Event Completed'].includes(event.phase) &&
        startMs - Date.now() > 0,
      cancellation: event.refund_status
        ? {
            cancelledBy: event.cancelled_by,
            refundPercent: Number(event.refund_percent ?? 0),
            refundAmountFils: Number(event.refund_amount_fils ?? 0),
            refundAmountDisplay: formatAed(Number(event.refund_amount_fils ?? 0)),
            totalPaidDisplay: formatAed(Number(event.cx_total_paid ?? 0)),
            refundStatus: event.refund_status,
            refundReference: event.refund_reference,
            processedAt: event.refund_processed_at,
          }
        : null,
      // Live tracking is suppressed outright rather than left to the app
      // to hide — a cancelled event has no team on the way.
      eta: cancelled ? null : event.eta,
      date: event.event_date,
      startTime: event.start_time,
      endTime: event.base_end_time,
      startDisplay: display(event.start_time),
      endDisplay: display(event.base_end_time),
      extraHours: event.extra_hours,
      celebrationType: event.celebration_type,
      packageName: event.package_name,
      themeId: event.theme_id,
      themeName: event.theme_name ?? null,
      customTheme: event.custom_theme,
      // Custom-theme brief (concept / colours / notes) the customer submitted —
      // a JSONB blob, surfaced so the receipt can echo what was requested.
      customThemeBrief: event.custom_theme_brief ?? null,
      movie: event.movie_id ?? null,
      // Guest of honour ("who it's for") + age band live only in the order cart.
      eventFor: (event.cart as any)?.eventFor ?? null,
      ageBand: (event.cart as any)?.ageBand ?? null,
      childrenCount: event.children_count,
      emirate: event.emirate,
      // Privacy: a booking opened via the forwardable feedback LINK (no login)
      // gets only rating context — the full address, map pin, phone/email and
      // card details are shown ONLY to the signed-in owner of the booking.
      address: fullView ? event.address : null,
      mapPin: fullView ? { lat: event.map_lat, lng: event.map_lng } : null,
      castleVariant: event.castle_variant,
      // The customer's own contact on file (backup phone only if it was captured
      // into the cart — the customers table has no column for it).
      contact: fullView ? {
        name: event.contact_name ?? null,
        phone: fullView ? (event.contact_phone ?? null) : null,
        backupPhone: fullView
          ? ((event.cart as any)?.guest?.backupPhone ?? (event.cart as any)?.backupPhone ?? null)
          : null,
        email: fullView ? (event.contact_email ?? null) : null,
      } : null,
      // Full price breakdown straight from the stored quote, so the receipt
      // mirrors exactly what was charged at checkout (items, discount, delivery).
      pricing: (() => {
        const q = (event.quote as any) || {};
        const delivery = Number(q.deliveryFils ?? 0);
        const discount = Number(q.discountFils ?? 0);
        // Grand total = original booking + everything paid for as add-ons since.
        const total = Number(event.total_fils) + addonPaidFils;
        const baseItems = Array.isArray(q.lines)
          ? q.lines
              .filter((l: any) => l.kind !== 'discount' && l.kind !== 'delivery')
              .map((l: any) => ({
                label: l.label,
                quantity: l.quantity,
                amountFils: Number(l.amountFils),
                amountDisplay: formatAed(Number(l.amountFils)),
              }))
          : [];
        // Add-on lines bought after booking (event_services source='addon'), so the
        // customer sees WHAT the extra charge was for, not just a bigger number.
        const addonItems = services.rows
          .filter((s: any) => s.source === 'addon' && Number(s.amount_fils) > 0)
          .map((s: any) => ({
            label: s.label,
            quantity: s.quantity,
            amountFils: Number(s.amount_fils),
            amountDisplay: formatAed(Number(s.amount_fils)),
          }));
        const items = [...baseItems, ...addonItems];
        const subtotal = items.reduce((s: number, l: any) => s + l.amountFils, 0);
        return {
          items,
          subtotalFils: subtotal,
          subtotalDisplay: formatAed(subtotal),
          discountFils: discount,
          discountDisplay: formatAed(discount),
          deliveryFils: delivery,
          deliveryDisplay: formatAed(delivery),
          totalFils: total,
          totalDisplay: formatAed(total),
        };
      })(),
      // Card brand/last-4 are shown only to the signed-in owner — never in the
      // forwardable feedback link.
      payment: (payment.rows[0] && fullView)
        ? (() => {
            const p = payment.rows[0] as any;
            const raw = (p.raw as any) || {};
            const card = raw?.card ?? raw?.payment_method_details?.card ?? {};
            const providerLabel: Record<string, string> = {
              stripe: 'Card', tabby: 'Tabby', tamara: 'Tamara', cash: 'Cash', link: 'Payment link',
            };
            const paid = Number(p.captured_fils || p.amount_fils || 0);
            return {
              method: providerLabel[p.provider] ?? p.provider,
              brand: card?.brand ?? null,
              last4: card?.last4 ?? null,
              paidFils: paid,
              paidDisplay: formatAed(paid),
              paidAt: p.created_at,
            };
          })()
        : null,
      totalDisplay: formatAed(Number(event.total_fils) + addonPaidFils),
      orderStatus: event.order_status,
      services: services.rows.map((s) => ({
        id: s.id,
        serviceId: s.service_id,
        label: s.label,
        quantity: s.quantity,
        amountDisplay: formatAed(Number(s.amount_fils)),
        source: s.source,
      })),
      // Customer-safe team (tip targets + fallback). NEVER expose the driver or
      // the remote designer/leader (internal-only) to the customer — hide any
      // member whose only role on the event is driver / design / remote-leader.
      team: (() => {
        const INTERNAL = new Set(['driver', 'pt_driver', 'design']);
        const onsite = new Set(
          staffing.rows.filter((r) => r.assignee_id && !INTERNAL.has(r.role) && !r.is_leader).map((r) => r.assignee_id),
        );
        const hidden = new Set(
          staffing.rows
            .filter((r) => r.assignee_id && (INTERNAL.has(r.role) || r.is_leader) && !onsite.has(r.assignee_id))
            .map((r) => r.assignee_id),
        );
        return team.rows.filter((t: any) => !hidden.has(t.id));
      })(),
      // Customer-safe crew from the smart staffing plan. On-site roles only —
      // never the driver or the remote designer — and NEVER the word "part-time":
      // an unfilled or part-timer slot simply reads "To be confirmed" / the real
      // name once entered. A cancelled event shows no crew.
      crew: cancelled
        ? []
        : (() => {
            const LABEL: Record<string, string> = {
              leader: 'Event Leader', balloon_artist: 'Balloon Décor Artist', clown: 'Entertainer',
              face_painting: 'Face Painter', helper: 'Party Star', balloon_twisting: 'Balloon Magician',
              staff: 'Party Crew', acrobat_clown: 'Acrobat Entertainer', performer: 'Glam Doll',
            };
            // The event leader, designer and driver are internal roles — never
            // surfaced to the customer.
            const HIDE = new Set(['design', 'driver', 'pt_driver', 'leader']);
            return staffing.rows
              .filter((r) => !HIDE.has(r.role) && !r.is_leader)
              .map((r) => {
                const name =
                  r.status === 'assigned' ? r.assignee_name
                  : r.status === 'confirmed' ? r.part_time_name
                  : null;
                return {
                  role: LABEL[r.role] ?? 'Party Crew',
                  isLeader: r.is_leader,
                  name: name ?? null,
                  confirmed: !!name,
                };
              });
          })(),
      // Ratings & tips open once the party is under way / done, and never on a
      // cancelled event. The crew list above is who a tip can be aimed at.
      review: {
        canReview: !cancelled && ['Party Started', 'Event Completed'].includes(event.phase),
        rating: rating.rows[0] ?? null,
        tipPresetsFils: [5000, 10000, 15000],
      },
      messages: fullView ? messages.rows : [],
      chatOpen: event.chat_open,
      designs: fullView ? designs.rows : [],
      taskProgress: tasks.rows[0],
      // Everything purchasable is emptied for a cancelled event, so a
      // stale client cannot render a buy button at all.
      addOns: {
        maxExtraHours,
        additionalHourFils: cfg.rules.additionalHourFils,
        additionalHourDisplay: formatAed(cfg.rules.additionalHourFils),
        socks: hasInflatable && !cancelled
          ? {
              perPairFils: cfg.rules.socksPerPairFils,
              perPairDisplay: formatAed(cfg.rules.socksPerPairFils),
              suggestedPairs: suggestedSocksPairs(event.children_count),
              suggestedDisplay: formatAed(
                cfg.rules.socksPerPairFils * suggestedSocksPairs(event.children_count),
              ),
            }
          : null,
        extraServings: cancelled ? [] : extraServingOptions,
      },
      notices: {
        inflatable: hasInflatable,
      },
    };
  });

  /**
   * Claim a booking to a logged-in account. The customer opened it from the
   * signed email link (proving they own THAT event via the feedback token) and
   * has just signed in or registered — link the event + its order to their
   * account so it lives under "My Events" for good.
   */
  app.post('/api/events/:eventId/claim', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const accountId = customerFromRequest(request);
    if (!accountId) return reply.status(401).send({ error: 'login_required' });
    const fb = (request.body as { fb?: string })?.fb ?? (request.query as { fb?: string })?.fb;
    if (verifyFeedbackToken(fb) !== eventId) return reply.status(403).send({ error: 'invalid_token' });
    const { rows } = await pool.query<{ order_id: string | null; customer_id: string }>(
      `SELECT order_id, customer_id FROM events WHERE id = $1`, [eventId]);
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (rows[0].customer_id === accountId) return { ok: true, already: true };
    // Security: the feedback token ships in a forwardable email link. Only a
    // GUEST-owned booking (passwordless row) may be claimed onto an account.
    // Once it belongs to a REGISTERED account it must never be reassigned by a
    // forwarded link — that would let a stranger move someone's event onto
    // their own account. Such cases must go through sign-in, not claim.
    const owner = await pool.query<{ password_hash: string | null; email: string | null; phone: string | null }>(
      `SELECT password_hash, email, phone FROM customers WHERE id = $1`, [rows[0].customer_id]);
    if (owner.rows[0]?.password_hash) return reply.status(409).send({ error: 'already_claimed' });
    // The link alone is forwardable, so it is not proof of ownership: the
    // signed-in account must also match the guest booking's contact — same email,
    // or the same mobile (last 9 digits).
    const acct = await pool.query<{ email: string | null; phone: string | null }>(
      `SELECT email, phone FROM customers WHERE id = $1`, [accountId]);
    const norm = (e: string | null | undefined) => String(e ?? '').trim().toLowerCase();
    const last9 = (p: string | null | undefined) => String(p ?? '').replace(/\D/g, '').slice(-9);
    const g = owner.rows[0];
    const a = acct.rows[0];
    const emailMatch = !!g && !!a && norm(g.email) !== '' && norm(g.email) === norm(a.email);
    const phoneMatch = !!g && !!a && last9(g.phone).length === 9 && last9(g.phone) === last9(a.phone);
    if (!emailMatch && !phoneMatch) {
      return reply.status(403).send({ error: 'contact_mismatch', message: 'This booking was made with a different email or phone number. Please sign in with the account that matches the booking, or contact the Eventana team.' });
    }
    await withTransaction(async (db) => {
      await db.query(`UPDATE events SET customer_id = $2 WHERE id = $1`, [eventId, accountId]);
      if (rows[0].order_id) await db.query(`UPDATE orders SET customer_id = $2 WHERE id = $1`, [rows[0].order_id, accountId]);
    });
    return { ok: true };
  });

  /** Price an "Add More to My Event" basket without charging anything. */
  app.post('/api/events/:eventId/addons/quote', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      additionalHours: z.number().int().min(0).max(6).default(0),
      socksPairs: z.number().int().min(0).max(500).default(0),
      extraServings: z.record(z.string(), z.number().int().min(0).max(50)).default({}),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const cfg = await loadConfig();
    const { rows } = await pool.query(
      `SELECT * FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (isCancelled(rows[0].phase)) return reply.status(409).send(CANCELLED_ERROR);

    const result = quoteAddons(parsed.data, {
      rules: cfg.rules,
      services: cfg.services,
      startTime: rows[0].start_time,
      hoursAlreadyPurchased: rows[0].extra_hours,
      baseEndTime: rows[0].base_end_time,
    });
    return { ...result, totalDisplay: formatAed(result.totalFils) };
  });

  /** Add-ons are a NEW order on the same Event ID (spec §8). */
  app.post('/api/events/:eventId/addons/checkout', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      provider: z.enum(['tabby', 'tamara', 'stripe', 'ziina']).default('stripe'),
      additionalHours: z.number().int().min(0).max(6).default(0),
      socksPairs: z.number().int().min(0).max(500).default(0),
      extraServings: z.record(z.string(), z.number().int().min(0).max(50)).default({}),
      lang: z.enum(['en', 'ar']).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    if (tabbySandboxBlocked(request, parsed.data.provider)) return reply.status(400).send(PROVIDER_UNAVAILABLE);

    try {
      return await startAddonCheckout({
        eventId,
        customerId: customerIdOf(request),
        provider: parsed.data.provider,
        lang: parsed.data.lang,
        request: {
          additionalHours: parsed.data.additionalHours,
          socksPairs: parsed.data.socksPairs,
          extraServings: parsed.data.extraServings,
        },
      });
    } catch (err) {
      if (err instanceof CheckoutError) {
        return reply
          .status(err.code === 'not_found' ? 404 : 422)
          .send({ error: err.code, message: err.message, details: err.details });
      }
      throw err;
    }
  });

  /** Apple Wallet pass (.pkpass) for the customer's event ticket. */
  app.get('/api/events/:eventId/pass', async (request, reply) => {
    if (!walletEnabled()) return reply.status(409).send({ error: 'wallet_disabled' });
    const { eventId } = request.params as { eventId: string };
    const { rows } = await pool.query(
      `SELECT e.*, p.name AS package_name, o.cart
         FROM events e
         LEFT JOIN packages p ON p.id = e.package_id
         LEFT JOIN orders o ON o.id = e.order_id
        WHERE e.id = $1 AND e.customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    const ev = rows[0];
    if (!ev) return reply.status(404).send({ error: 'not_found' });

    const cart = (ev.cart ?? {}) as { eventFor?: string };
    try {
      const buffer = await generateEventPass({
        id: ev.id,
        title: ev.package_name ?? String(ev.celebration_type ?? 'Celebration'),
        dateLabel: new Date(ev.event_date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }),
        timeLabel: `${display(ev.start_time)} – ${display(ev.base_end_time)}`,
        guest: cart.eventFor ?? null,
        emirate: ev.emirate,
      });
      return reply
        .header('Content-Type', 'application/vnd.apple.pkpass')
        .header('Content-Disposition', `attachment; filename="${ev.id}.pkpass"`)
        .send(buffer);
    } catch (err) {
      request.log.error({ err }, 'pass generation failed');
      return reply.status(500).send({ error: 'pass_failed' });
    }
  });

  /** Register this customer's device for push notifications. */
  app.post('/api/devices/register', async (request, reply) => {
    const schema = z.object({ token: z.string().min(10), platform: z.enum(['ios', 'android', 'web']).default('ios') });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    await registerDevice('customer', customerIdOf(request), parsed.data.token, parsed.data.platform);
    return { ok: true };
  });

  /** Rate the event (1–5 + optional feedback). One rating per event; a
   *  re-submit updates it. No payment — this is separate from tipping. */
  app.post('/api/events/:eventId/rating', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      stars: z.number().int().min(1).max(5),
      feedback: z.string().max(2000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    // 1–3 stars: the customer must tell us why (internal only — no Google prompt).
    if (parsed.data.stars < 4 && !(parsed.data.feedback ?? '').trim()) {
      return reply.status(400).send({ error: 'feedback_required', message: 'Please tell us what could have been better so we can improve.' });
    }

    const customerId = customerIdOf(request);
    const { rows } = await pool.query(
      `SELECT phase FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerId],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (isCancelled(rows[0].phase)) return reply.status(409).send(CANCELLED_ERROR);
    // A party can only be rated once it has actually started/finished — mirror
    // the display rule (canReview). Otherwise a customer could 5-star a party
    // that hasn't happened and trigger the crew's good-feedback reward early.
    if (!['Party Started', 'Event Completed'].includes(rows[0].phase)) {
      return reply.status(409).send({ error: 'event_not_started', message: 'You can rate your celebration once it has taken place.' });
    }

    const inserted = await pool.query(
      `INSERT INTO event_ratings (event_id, customer_id, stars, feedback)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id) DO UPDATE
         SET stars = EXCLUDED.stars, feedback = EXCLUDED.feedback, created_at = now()
       RETURNING id, stars, feedback`,
      [eventId, customerId, parsed.data.stars, parsed.data.feedback ?? null],
    );
    // Let the crew see the rating land — surfaced in the dashboard's alerts.
    await pool.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       VALUES ($1,'push','rating_received', now(), $2)`,
      [eventId, JSON.stringify({ eventId, stars: parsed.data.stars })],
    );
    void import('../domain/eventContext.js')
      .then(({ staffEventBrief }) => staffEventBrief(eventId))
      .then(async (b) => (await import('../integrations/push.js')).pushToEventCrew(eventId, 'New rating ⭐', `${parsed.data.stars}/5 · ${b.line}`, { eventId: eventId }))
      .catch(() => {});
    // Positive feedback earns the crew the "good feedback" reward (amount from
    // settings), recorded to their Achievements with a double-pay guard, and
    // announced to the whole team. Best-effort — never blocks the rating.
    void recordGoodFeedbackRewards({ eventId, ratingId: inserted.rows[0].id, stars: parsed.data.stars, feedback: parsed.data.feedback ?? null }).catch(() => {});
    // They gave feedback — stop any pending feedback reminder (email + WhatsApp).
    void cancelPendingFeedbackNotifications(eventId);
    return { stars: inserted.rows[0].stars, feedback: inserted.rows[0].feedback };
  });

  /** Tip the crew — a real Ziina payment on the same Event ID. Optionally
   *  aimed at one team member; otherwise it's for the whole crew. */
  app.post('/api/events/:eventId/tip/checkout', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      amountFils: z.number().int().min(500).max(5_000_00),
      memberId: z.string().nullable().optional(),
      provider: z.enum(['tabby', 'tamara', 'stripe', 'ziina']).default('stripe'),
      lang: z.enum(['en', 'ar']).optional(),
      // Signed feedback/booking token — lets an account-less customer (who rated
      // from the post-party link) tip the crew. Resolves to the booking's own
      // customer so the tip attaches to the right event.
      t: z.string().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    if (tabbySandboxBlocked(request, parsed.data.provider)) return reply.status(400).send(PROVIDER_UNAVAILABLE);

    // Effective customer: the signed-in account, or — for a guest with a valid
    // feedback token for THIS event — the event's own customer.
    let tipCustomerId = customerIdOf(request);
    if (!tipCustomerId && parsed.data.t && verifyFeedbackToken(parsed.data.t) === eventId) {
      const ev = await pool.query<{ customer_id: string }>(`SELECT customer_id FROM events WHERE id = $1`, [eventId]);
      tipCustomerId = ev.rows[0]?.customer_id ?? '';
    }

    try {
      return await startTipCheckout({
        eventId,
        customerId: tipCustomerId,
        amountFils: parsed.data.amountFils,
        memberId: parsed.data.memberId ?? null,
        provider: parsed.data.provider,
        lang: parsed.data.lang,
      });
    } catch (err) {
      if (err instanceof CheckoutError) {
        return reply
          .status(err.code === 'not_found' ? 404 : 422)
          .send({ error: err.code, message: err.message, details: err.details });
      }
      throw err;
    }
  });

  /** Event-day chat. No employee phone numbers ever leave the system. */
  app.post('/api/events/:eventId/messages', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({ body: z.string().min(1).max(2000) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const { rows } = await pool.query(
      `SELECT chat_open FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (!rows[0].chat_open) {
      return reply.status(423).send({ error: 'chat_closed', message: 'This event chat is closed.' });
    }

    const inserted = await pool.query(
      `INSERT INTO messages (event_id, sender, body) VALUES ($1,'customer',$2) RETURNING *`,
      [eventId, parsed.data.body],
    );
    // Ping the crew so a customer message isn't invisible until someone opens
    // the event — the Event Leader is the one who should reply.
    // Owner, 29 Nov: to the party's leader on WhatsApp; their reply goes back to the customer in the app.
    void import('../domain/staffRelay.js').then(({ notifyCustomerMessage }) => notifyCustomerMessage(eventId, parsed.data.body)).catch(() => {});
    return inserted.rows[0];
  });

  /** Sign a direct-to-Cloudinary upload for this customer's own event photo. */
  app.post('/api/events/:eventId/uploads/sign', async (request, reply) => {
    if (!uploadsEnabled()) return reply.status(409).send({ error: 'uploads_disabled' });
    const { eventId } = request.params as { eventId: string };
    const { rows } = await pool.query(
      `SELECT phase FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (isCancelled(rows[0].phase)) return reply.status(409).send(CANCELLED_ERROR);
    return signUpload('eventana/setup-photos', { imagesOnly: true }); // audit 11 Dec: photos only
  });

  /** Optional setup-placement photos. Never blocks checkout. */
  app.post('/api/events/:eventId/setup-photos', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      itemKey: z.string().min(1),
      // Only our own Cloudinary uploads — never an arbitrary URL the team opens.
      photoUrl: z.string().url().max(500).startsWith('https://res.cloudinary.com/').nullable().optional(),
      description: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const { rows } = await pool.query(
      `SELECT phase FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Placement details describe where the team should set up. On a
    // cancelled event nobody is setting anything up, so this is closed
    // along with every other self-service change.
    if (isCancelled(rows[0].phase)) return reply.status(409).send(CANCELLED_ERROR);

    const inserted = await pool.query(
      `INSERT INTO event_setup_photos (event_id, item_key, photo_url, description)
       VALUES ($1,$2,$3,$4) RETURNING id, photo_url AS url, description AS note`,
      [eventId, parsed.data.itemKey, parsed.data.photoUrl ?? null, parsed.data.description ?? null],
    );
    return inserted.rows[0];
  });

  /** Remove one setup-placement photo (the customer can delete what they added). */
  app.delete('/api/events/:eventId/setup-photos/:id', async (request, reply) => {
    const { eventId, id } = request.params as { eventId: string; id: string };
    const del = await pool.query(
      `DELETE FROM event_setup_photos
        WHERE id = $1 AND event_id = $2
          AND event_id IN (SELECT id FROM events WHERE customer_id = $3)`,
      [id, eventId, customerIdOf(request)],
    );
    if (!del.rowCount) return reply.status(404).send({ error: 'not_found' });
    return { ok: true };
  });

  /** Design approval. Approving locks the version and clears the task. */
  app.post('/api/events/:eventId/designs/:version/decision', async (request, reply) => {
    const { eventId, version } = request.params as { eventId: string; version: string };
    const schema = z.object({
      decision: z.enum(['approve', 'request_changes']),
      note: z.string().max(2000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    if (parsed.data.decision === 'request_changes' && !parsed.data.note?.trim()) {
      return reply
        .status(400)
        .send({ error: 'note_required', message: 'Tell us what to change.' });
    }

    const { rows: owned } = await pool.query(
      `SELECT 1 FROM events WHERE id = $1 AND customer_id = $2`,
      [eventId, customerIdOf(request)],
    );
    if (!owned[0]) return reply.status(404).send({ error: 'not_found' });

    const status = parsed.data.decision === 'approve' ? 'approved' : 'changes_requested';
    const { rows } = await pool.query(
      `UPDATE designs
          SET status = $3, customer_note = $4, decided_at = now()
        WHERE event_id = $1 AND version = $2 AND status = 'pending'
        RETURNING *`,
      [eventId, Number(version), status, parsed.data.note ?? null],
    );
    if (!rows[0]) {
      return reply
        .status(409)
        .send({ error: 'already_decided', message: 'This version has already been decided.' });
    }

    if (status === 'approved') {
      await pool.query(
        `UPDATE event_tasks SET status = 'done'
          WHERE event_id = $1 AND department = 'design' AND title ILIKE '%approval%'`,
        [eventId],
      );
    } else {
      await pool.query(
        `INSERT INTO event_tasks (event_id, department, title)
         VALUES ($1,'design',$2)`,
        [eventId, `Revise design — customer requested changes (v${Number(version) + 1})`],
      );
    }

    return rows[0];
  });
}
