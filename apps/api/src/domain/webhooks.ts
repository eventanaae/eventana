/**
 * Webhook handling — the only path by which a booking becomes paid.
 *
 * Requirements, in the order the spec states them (§6):
 *   1. validate the shared-secret header FIRST; 401 and log on mismatch
 *   2. respond 200 fast, process asynchronously
 *   3. be idempotent — keyed on provider payment id plus status
 *   4. re-verify against the provider's API; never trust body amounts
 *   5. handle late success after hold expiry without double-booking
 *   6. log every transition to the append-only audit table
 */
import { pool, withTransaction } from '../db/pool.js';
import { getProvider } from '../payments/index.js';
import { confirmBooking } from './confirm.js';
import { syncEventToCalendar } from '../integrations/googleCalendar.js';
import { pushToStaff } from '../integrations/push.js';
import { reportPurchaseToMeta } from './attribution.js';
import { ConflictError, holdsStillValid, reacquireLapsedHolds, releaseHolds } from './inventory.js';
import {
  applyPaymentStatus,
  flagForReview,
  getPaymentByProviderRef,
  recordPaymentEvent,
} from './orders.js';
import { loadConfig } from './settings.js';
import { config } from '../config.js';

export type WebhookOutcome =
  | 'accepted'
  | 'duplicate'
  | 'unsigned'
  | 'unparseable'
  | 'ignored'
  | 'unknown_payment'
  | 'amount_mismatch'
  | 'late_success'
  | 'ignored';

export interface WebhookResult {
  httpStatus: number;
  outcome: WebhookOutcome;
  detail?: string;
}

/** The header each provider authenticates its webhooks with (for the rejection log). */
const SIGNATURE_HEADERS: Record<string, string[]> = {
  tabby: ['x-eventana-signature'],
  tamara: ['tamara_token', 'tamaratoken', 'authorization'],
  ziina: ['x-hmac-signature', 'ziina-signature', 'x-ziina-signature', 'ziina-webhook-signature', 'webhook-signature'],
  stripe: ['stripe-signature'],
};

/**
 * `[webhook] rejected provider=tabby header_present=yes match=false` — never a
 * header value, never a secret. Header names are matched case-insensitively.
 */
export function rejectionLogLine(
  providerName: string,
  headers: Record<string, string | string[] | undefined>,
): string {
  const names = SIGNATURE_HEADERS[providerName] ?? [];
  const present = Object.entries(headers ?? {}).some(([k, v]) => {
    if (!names.includes(k.toLowerCase())) return false;
    const raw = Array.isArray(v) ? v[0] : v;
    return typeof raw === 'string' && raw.trim() !== '';
  });
  const safeName = /^[a-z0-9_-]{1,32}$/i.test(providerName) ? providerName : 'unknown';
  return `[webhook] rejected provider=${safeName} header_present=${present ? 'yes' : 'no'} match=false`;
}

/**
 * Our stored provider_payment_id for an event that names the payment by another id.
 * Stripe: the PaymentIntent is on the stored session (payments.raw), else ask Stripe.
 */
async function resolvePaymentRef(
  provider: ReturnType<typeof getProvider>,
  ref: string,
  kind: 'stripe_payment_intent',
): Promise<string | null> {
  const { rows } = await pool.query<{ provider_payment_id: string }>(
    `SELECT provider_payment_id FROM payments
      WHERE provider = $1 AND provider_payment_id IS NOT NULL
        AND (raw->'payment_intent'->>'id' = $2 OR raw->>'payment_intent' = $2)
      ORDER BY created_at DESC LIMIT 1`,
    [provider.name, ref],
  );
  if (rows[0]) return rows[0].provider_payment_id;
  if (!provider.resolvePaymentRef) return null;
  const id = await provider.resolvePaymentRef(ref, kind).catch(() => null);
  if (!id) return null;
  const known = await pool.query(`SELECT 1 FROM payments WHERE provider = $1 AND provider_payment_id = $2`, [provider.name, id]);
  return known.rows.length ? id : null;
}

/**
 * Step 1 and 2: verify, de-duplicate, acknowledge. The heavy work is
 * handed to `processDelivery` — the provider gets its 200 immediately.
 */
export async function receiveWebhook(args: {
  providerName: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  /** Tests pass false to run the work inline and assert on the result. */
  async?: boolean;
}): Promise<WebhookResult> {
  let provider;
  try {
    provider = getProvider(args.providerName);
  } catch {
    return { httpStatus: 404, outcome: 'unknown_payment', detail: 'Unknown provider' };
  }

  // (1) Signature first — before the body is trusted for anything.
  let signatureOk = provider.verifyWebhook(args.headers, args.rawBody);
  if (!signatureOk) {
    const providerCfg = (config.providers as Record<string, { webhookSecret: string | null } | undefined>)[
      args.providerName
    ];
    // The simulator ALWAYS has a shared secret (a stable dev default when none
    // is configured), so a mismatch there is a genuine bad signature — it must
    // never fall through to the "provider issues no secret" path below.
    const hasSecret = Boolean(providerCfg?.webhookSecret) || provider.mode === 'simulated';
    if (hasSecret) {
      // A shared secret IS configured but the signature didn't match — reject.
      // One log line, no values: provider, whether the signature header was
      // there at all, and that it did not match.
      console.warn(rejectionLogLine(args.providerName, args.headers));
      await recordPaymentEvent(pool, {
        provider: args.providerName,
        newStatus: 'rejected_signature',
        source: 'webhook',
        note: 'Webhook rejected: shared-secret header did not match',
        payload: { headersPresent: Object.keys(args.headers) },
      });
      return { httpStatus: 401, outcome: 'unsigned' };
    }
    // No shared webhook secret exists for this provider (e.g. Ziina does not
    // issue one), so signature verification is impossible. This is still safe:
    // processDelivery re-verifies EVERY delivery against the provider's
    // authenticated API (real status + amount) before confirming, so a forged
    // webhook cannot confirm an unpaid order. Proceed, recording that this
    // delivery is API-verified rather than signature-verified.
    await recordPaymentEvent(pool, {
      provider: args.providerName,
      newStatus: 'unsigned_api_verified',
      source: 'webhook',
      note: 'No webhook signing secret configured; verifying via provider API instead.',
    });
  }

  let body: unknown;
  try {
    body = JSON.parse(args.rawBody);
  } catch {
    return { httpStatus: 400, outcome: 'unparseable' };
  }

  const parsed = provider.parseWebhook(body);
  // A signed event we don't act on (e.g. Stripe payment_intent.* / charge.*):
  // acknowledge it, or the provider retries it and may disable the endpoint.
  if (!parsed) return { httpStatus: 200, outcome: 'ignored' };

  // An event naming the payment by another id (a Stripe charge.refunded carries the
  // PaymentIntent, we store the Checkout Session): map it to our id first. Not one
  // of ours (e.g. a charge from a Stripe payment link) → acknowledge and ignore.
  if (parsed.refKind) {
    const ours = await resolvePaymentRef(provider, parsed.providerPaymentId, parsed.refKind);
    if (!ours) return { httpStatus: 200, outcome: 'ignored', detail: 'payment not ours' };
    parsed.providerPaymentId = ours;
  }

  // (3) Idempotency at the door: the unique index means a replayed
  // delivery inserts nothing and is acknowledged without reprocessing.
  const inserted = await pool.query<{ id: number }>(
    `INSERT INTO webhook_deliveries
       (provider, provider_payment_id, provider_status, signature_ok, payload)
     VALUES ($1,$2,$3,$5,$4)
     ON CONFLICT (provider, provider_payment_id, provider_status) DO NOTHING
     RETURNING id`,
    [provider.name, parsed.providerPaymentId, parsed.providerStatus, args.rawBody, signatureOk],
  );

  if (inserted.rowCount === 0) {
    return { httpStatus: 200, outcome: 'duplicate' };
  }

  const deliveryId = inserted.rows[0].id;

  if (args.async === false) {
    const result = await processDelivery(deliveryId, provider.name, parsed.providerPaymentId);
    return { httpStatus: 200, ...result };
  }

  // (2) Acknowledge now, work after. A real deployment swaps this for a
  // durable queue; the contract of processDelivery does not change.
  setImmediate(() => {
    processDelivery(deliveryId, provider.name, parsed.providerPaymentId).catch(async (err) => {
      await recordPaymentEvent(pool, {
        provider: provider.name,
        newStatus: 'error',
        source: 'webhook',
        note: `Processing failed: ${(err as Error).message}`,
      });
    });
  });

  return { httpStatus: 200, outcome: 'accepted' };
}

/**
 * Steps 4-6. Kept separate so the reconciliation job can run the exact
 * same resolution path for a webhook that never arrived.
 */
export async function processDelivery(
  deliveryId: number | null,
  providerName: string,
  providerPaymentId: string,
): Promise<{ outcome: WebhookOutcome; detail?: string }> {
  const provider = getProvider(providerName);
  const cfg = await loadConfig();

  const payment = await getPaymentByProviderRef(pool, provider.name, providerPaymentId);
  if (!payment) {
    await finish(deliveryId, 'unknown_payment');
    return { outcome: 'unknown_payment' };
  }

  // (4) Never trust the webhook body. Ask the provider directly and
  // compare BOTH status and amount against the stored order total.
  const verified = await provider.retrievePayment(providerPaymentId);

  if (verified.amountFils !== Number(payment.amount_fils)) {
    await flagForReview(
      pool,
      payment.order_id,
      `Amount mismatch: provider reports ${verified.amountFils} fils, order is ${payment.amount_fils} fils`,
      provider.name,
    );
    await finish(deliveryId, 'amount_mismatch');
    return { outcome: 'amount_mismatch' };
  }

  const isSuccess = verified.status === 'paid' || verified.status === 'captured';

  // (5) A success that arrives after the hold lapsed must never silently
  // double-book. Try to re-take the same assets under lock first: if they are
  // still free, confirm normally. Only when one is now taken does a human take
  // it from here.
  const flagLate = async () => {
    await flagForReview(
      pool,
      payment.order_id,
      'Payment succeeded after the inventory hold expired and the asset has gone to another booking. Refund or date change needed.',
      provider.name,
    );
    await finish(deliveryId, 'late_success');
    return { outcome: 'late_success' as const };
  };
  // Not for an order that is already settled or cancelled — a replayed success
  // there is a double payment / stale event and must not grab holds. A failed or
  // expired order whose money lands late DOES become paid, so it re-takes holds.
  const orderNow = isSuccess ? (await pool.query<{ status: string }>(
    `SELECT status FROM orders WHERE id = $1`, [payment.order_id],
  )).rows[0]?.status : undefined;
  const settledOrCancelled = ['paid', 'refunded', 'partially_refunded', 'cancelled'].includes(String(orderNow));
  if (isSuccess && !settledOrCancelled && !(await holdsStillValid(pool, payment.order_id))) {
    const reacquired = await withTransaction((db) => reacquireLapsedHolds(db, payment.order_id)).then(
      () => true,
      (err) => {
        if (err instanceof ConflictError) return false;
        throw err;
      },
    );
    if (!reacquired) return flagLate();
  }

  let confirmedEventId: string | null = null;
  let newBooking = false;
  let addonBooking = false;
  let paidNow = false;
  let needsCapture = false;
  let lateConflict = false;
  const outcome = await withTransaction(async (db) => {
    const { applied } = await applyPaymentStatus(db, {
      paymentId: payment.id,
      nextStatus: verified.status,
      source: 'webhook',
      providerStatus: verified.providerStatus,
      payload: verified.raw,
      capturedFils: verified.capturedFils,
      refundedFils: verified.refundedFils,
    });

    if (!applied) return 'ignored' as const;

    if (verified.status === 'paid' || verified.status === 'captured') {
      // (6) Confirmation is idempotent: a second delivery that somehow
      // gets here still yields one Event ID.
      const confirmed = await confirmBooking(db, {
        orderId: payment.order_id,
        rules: cfg.rules,
        serviceIsInflatable: (id) => cfg.services.get(id)?.isInflatable ?? false,
        serviceIsFoodStation: (id) => cfg.services.get(id)?.isFoodStation ?? false,
        services: cfg.services,
      });
      confirmedEventId = confirmed.eventId;
      newBooking = confirmed.created;
      addonBooking = confirmed.addon === true;
      paidNow = true;
      // BNPL (Tabby/Tamara) only AUTHORISE at 'paid'; the funds aren't collected
      // until an explicit CAPTURE. An uncaptured authorisation expires and the
      // money is never received. Flag it to capture after commit (network call).
      // 'captured' means it's already collected, so only 'paid' needs capturing.
      if (verified.status === 'paid' && typeof (provider as any).capture === 'function'
          && (provider.name === 'tabby' || provider.name === 'tamara')) {
        needsCapture = true;
      }
    }

    if (verified.status === 'failed' || verified.status === 'cancelled') {
      await releaseHolds(db, payment.order_id, verified.status);
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES (NULL, 'push', 'payment_failed', now(), $1)`,
        [JSON.stringify({ orderId: payment.order_id, provider: provider.name })],
      );
    }

    return 'accepted' as const;
  }).catch((err) => {
    // confirmHolds found a hold that lapsed between the check above and the
    // confirm, and its asset is now taken: the whole confirmation rolled back.
    if (err instanceof ConflictError) {
      lateConflict = true;
      return 'ignored' as const;
    }
    throw err;
  });
  if (lateConflict) return flagLate();

  // (5b) A success that applyPaymentStatus REJECTED (outcome 'ignored') for an
  // order already in a terminal failed/cancelled state is a real late success on
  // the same provider payment id (a provider retry). For orders that HELD
  // inventory, the holds guard (5) above already flagged it — their released
  // hold rows make holdsStillValid false. But a HOLD-LESS order (tip / shop /
  // invoice payment) has no holds, so it passes guard (5) and would otherwise be
  // charged at the provider with NO sale posted and nobody told. Surface it.
  // Fires at most once: an identical repeat delivery is deduped at the webhook
  // door (ON CONFLICT on provider+payment_id+status), so it never re-enters here.
  if (outcome === 'ignored' && isSuccess) {
    const { rows } = await pool
      .query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [payment.order_id])
      .catch(() => ({ rows: [] as { status: string }[] }));
    if (rows[0] && (rows[0].status === 'failed' || rows[0].status === 'cancelled')) {
      await flagForReview(
        pool,
        payment.order_id,
        'Payment succeeded at the provider AFTER the order was marked failed/cancelled (a late retry on the same payment id). The customer was charged but the sale did not post — refund the customer or re-book manually.',
        provider.name,
      );
      await finish(deliveryId, 'late_success');
      return { outcome: 'late_success' };
    }
  }

  // Mirror the confirmed booking into the shared team Google Calendar. Done
  // after the transaction commits so a slow/failed network call can never
  // roll back a paid booking; it's a silent no-op when calendar sync is off.
  if (outcome === 'accepted' && confirmedEventId) {
    await syncEventToCalendar(confirmedEventId);
    // Smart staff assignment: analyse the booked services, assign internal crew
    // first, and raise a part-time alert if we can't fully staff it. Runs after
    // commit (reads the freshly-committed event) and never blocks the booking.
    // Run on a NEW booking, and also after an ADD-ON (it can add services that
    // need crew/prep). Both engines are idempotent rebuilds that preserve
    // already-completed work, so re-running on an add-on is safe.
    if (newBooking || addonBooking) {
      void import('./staffing.js')
        .then(({ assignStaffForEvent }) => assignStaffForEvent(confirmedEventId!))
        .catch((err) => console.error('[staffing] auto-assign failed:', err));
      // Generate the pre-event preparation tasks and fair-assign them (internal).
      void import('./prep.js')
        .then(({ generatePrepTasks }) => generatePrepTasks(confirmedEventId!))
        .catch((err) => console.error('[prep] auto-generate failed:', err));
    }
    // Buzz the team's phones (and WhatsApp) the moment a real new booking lands —
    // with the booking ref + the party details, not just the internal id.
    if (newBooking) {
      const evId: string = confirmedEventId!;
      void (async () => {
        let ref: string = evId;
        let bits = '';
        try {
          const { rows } = await pool.query<{ num: string | null; d: string | null; emirate: string | null; baby: string | null; customer: string | null }>(
            `SELECT (SELECT fr.number FROM finance_receipts fr
                       WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                       ORDER BY (fr.event_id = e.id) DESC, fr.id LIMIT 1) AS num,
                    to_char(e.event_date,'Dy DD Mon') AS d, e.emirate,
                    initcap(o.cart->>'eventFor') AS baby, c.name AS customer
               FROM events e LEFT JOIN orders o ON o.id = e.order_id
               JOIN customers c ON c.id = e.customer_id WHERE e.id = $1`,
            [evId],
          );
          const r = rows[0];
          if (r?.num) ref = `EV-${r.num}`;
          bits = [r?.customer, r?.baby ? `for ${r.baby}` : null, r?.d, r?.emirate].filter(Boolean).join(' · ');
        } catch { /* fall back to the id */ }
        /* owner, 29 Nov: a new booking no longer pings the team */ void 0;
      })();
    }
  }

  // Tell the ad account a booking actually happened, and what it was worth.
  // Deliberately outside the transaction and un-awaited for the same reason
  // as the calendar sync: Meta being slow or down must never affect a paid
  // booking. `applyPaymentStatus` only returns applied once per transition,
  // so this fires once — and Meta de-duplicates on the order id regardless.
  if (outcome === 'accepted' && paidNow) {
    void reportPurchaseToMeta(payment.order_id);
    // Owner, 8 Dec: Sheikha thanks the customer she sent the link to (receipt by email, WhatsApp confirmation).
    if (newBooking || addonBooking) {
      const orderId = payment.order_id, addon = addonBooking;
      void import('./paidThanks.js').then(({ sendPaidThanks }) => sendPaidThanks(orderId, addon)).catch(() => {});
    }
  }

  // Collect the BNPL funds: capture the authorisation now that the booking is
  // confirmed. Outside the transaction so a slow/failed capture can never roll
  // back the paid booking; idempotent at the provider (keyed by payment id +
  // amount). If it fails, the money is authorised but NOT collected — alert so
  // finance can capture before the authorisation expires.
  if (outcome === 'accepted' && needsCapture && provider.capture) {
    try {
      const cap = await provider.capture(payment.provider_payment_id, Number(payment.amount_fils));
      // Record what the provider says was collected, so finance (and the daily
      // audit) can see the money was actually captured, not just authorised.
      // When the provider now reports the payment captured, move it paid → captured
      // through the state machine (audited; the order stays paid). Otherwise just
      // note the collected amount.
      if (cap && cap.status === 'captured') {
        await withTransaction((db) => applyPaymentStatus(db, {
          paymentId: payment.id,
          nextStatus: 'captured',
          source: 'system',
          providerStatus: cap.providerStatus,
          payload: cap.raw,
          capturedFils: Number(cap.capturedFils) > 0 ? Number(cap.capturedFils) : undefined,
          refundedFils: cap.refundedFils,
          note: 'Captured after booking confirmation',
        })).catch((err) => console.error(`[webhook] ${provider.name} capture status update failed for order ${payment.order_id}:`, (err as Error).message));
      } else if (cap && Number(cap.capturedFils) > 0) {
        await pool.query(`UPDATE payments SET captured_fils = $2, updated_at = now() WHERE id = $1`,
          [payment.id, Number(cap.capturedFils)]).catch(() => {});
      }
    } catch (err) {
      console.error(`[webhook] ${provider.name} capture failed for order ${payment.order_id}:`, (err as Error).message);
      await pool.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         SELECT NULL, 'ops_alert', 'capture_failed', now(), $1
          WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE template = 'capture_failed' AND payload->>'orderId' = $2)`,
        [JSON.stringify({ orderId: payment.order_id, provider: provider.name }), payment.order_id],
      ).catch(() => {});
    }
  }

  await finish(deliveryId, outcome);
  return { outcome };
}

async function finish(deliveryId: number | null, outcome: string) {
  if (deliveryId === null) return;
  await pool.query(
    `UPDATE webhook_deliveries SET processed_at = now(), outcome = $2 WHERE id = $1`,
    [deliveryId, outcome],
  );
}
