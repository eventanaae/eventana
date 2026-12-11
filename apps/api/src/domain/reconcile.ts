/**
 * The reconciliation safety net (spec §6, boxed note).
 *
 * Webhooks get missed — providers retry, networks drop, deploys restart
 * processes mid-flight. Every 5 minutes this sweep asks the provider
 * directly about anything stuck in Processing for more than 10 minutes,
 * and alerts operations about anything still unresolved after 30.
 *
 * It resolves through the SAME code path as a webhook, so a booking
 * confirmed by reconciliation is indistinguishable from one confirmed by
 * a webhook — same audit trail, same idempotency, same Event ID rules.
 */
import { config } from '../config.js';
import { BUYER_SQL } from './buyer.js';
import { pool } from '../db/pool.js';
import { expireStaleHolds } from './inventory.js';
import { recordPaymentEvent } from './orders.js';
import { processDelivery } from './webhooks.js';
import { sweepScheduledCampaigns, sweepVoucherReminders, sweepWinbackReminders, sweepPostEventWinback, sweepWinbackCampaignAuto, sweepCustomerBirthdays } from './marketing.js';
import { sweepMarketingCalendar } from './marketingCalendar.js';
import { splitPendingPoolTips } from './confirm.js';
import { sweepCorporateCollect, sweepCorporateFirstTouch, sweepCorporateFollowups } from './corporateOutreach.js';
import { deliverPendingNotifications } from './notify.js';

export interface ReconcileReport {
  expiredHolds: number;
  chased: number;
  resolved: number;
  alerted: number;
}

export async function reconcileOnce(): Promise<ReconcileReport> {
  const report: ReconcileReport = { expiredHolds: 0, chased: 0, resolved: 0, alerted: 0 };

  // Lapsed holds are released first, so a chase that ends in a late
  // success sees the true availability picture.
  // Audit 11 Dec: guarded like every later step, so one failing query never stops the customer and staff sends below.
  report.expiredHolds = await expireStaleHolds(pool).catch((err) => { console.error('[reconcile] expire holds failed:', err); return 0; });

  // Free promo-code reservations left by ABANDONED checkouts (never paid), so a
  // single-use / win-back code a customer reserved but didn't pay for becomes
  // usable again. Paid orders keep their redemption; a 2h buffer clears any
  // still-'awaiting_payment' order well past the minutes-long payment window.
  await pool
    .query(
      `DELETE FROM promo_redemptions pr USING orders o
        WHERE pr.order_id = o.id
          AND o.status IN ('awaiting_payment','failed','cancelled','expired')
          AND pr.created_at < now() - interval '2 hours'`,
    )
    .catch((err) => console.error('[reconcile] promo-release failed:', (err as Error).message));

  // Refund loyalty points / store credit RESERVED (decremented) at checkout by an
  // abandoned order, back to the customer — exactly once. The data-modifying CTE
  // claims the orders (stamps discounts_reversed_at) and restores the balances in
  // ONE atomic statement, so a crash can't double-refund or half-refund.
  await pool
    .query(
      `WITH claimed AS (
         UPDATE orders SET discounts_reversed_at = now()
          WHERE status IN ('awaiting_payment','failed','cancelled','expired')
            AND discounts_reversed_at IS NULL
            AND created_at < now() - interval '2 hours'
            AND cart->'appliedDiscounts' IS NOT NULL
            AND (COALESCE((cart->'appliedDiscounts'->'points'->>'used')::int, 0) > 0
                 OR COALESCE((cart->'appliedDiscounts'->>'creditFils')::bigint, 0) > 0)
          RETURNING customer_id,
                    COALESCE((cart->'appliedDiscounts'->'points'->>'used')::int, 0) AS pts,
                    COALESCE((cart->'appliedDiscounts'->>'creditFils')::bigint, 0) AS cr
       ), agg AS (
         SELECT customer_id, SUM(pts)::int AS pts, SUM(cr)::bigint AS cr
           FROM claimed GROUP BY customer_id
       )
       UPDATE customers c
          SET loyalty_points = loyalty_points + agg.pts,
              referral_credit_fils = referral_credit_fils + agg.cr
         FROM agg WHERE c.id = agg.customer_id`,
    )
    .catch((err) => console.error('[reconcile] loyalty-refund failed:', (err as Error).message));

  // Auto-detect low stock → create a missing item so it's bought BEFORE it runs
  // out, instead of waiting for someone to notice. One row per low consumable,
  // deduped against any open (requested/ordered) item, auto-assigned to the buyer
  // (an active driver). Silent — it just appears in the Inventory list.
  await pool
    .query(
      `INSERT INTO missing_items (item, quantity, supplier, note, reported_by, assigned_to, assigned_name, status)
       SELECT c.name,
              GREATEST(1, (c.reorder_level * 2) - c.on_hand),
              c.supplier,
              'Auto: stock ' || c.on_hand || ' at/below reorder ' || c.reorder_level,
              'system (low stock)',
              b.id, b.name, 'requested'
         FROM consumables c
         LEFT JOIN LATERAL (
           ${BUYER_SQL}
         ) b ON true
        WHERE c.active AND c.reorder_level > 0 AND c.on_hand <= c.reorder_level
          AND NOT EXISTS (
            SELECT 1 FROM missing_items mi
             WHERE lower(mi.item) = lower(c.name)
               AND (mi.status IN ('requested','ordered')
                    -- and don't recreate for 3 days after it was RECEIVED (time to
                    -- key the restock), CANCELLED (owner chose to ignore it), or
                    -- REJECTED (owner says it's available / not missing) — anchored
                    -- to when it was actioned, not when it was created.
                    OR (mi.status IN ('received','cancelled','rejected')
                        AND COALESCE(mi.actioned_at, mi.created_at) > now() - interval '3 days')))`,
    )
    .catch((err) => console.error('[reconcile] low-stock failed:', (err as Error).message));

  // Safety net (owner, Nov 2026): an event can never be "Event Completed" while its
  // date is TBD or still in the future (Dubai) — re-open any that slipped through
  // (the events_reopen_on_redate trigger handles every date change; this catches
  // anything else, e.g. a row edited by hand). Manual early completion on the
  // event day itself is untouched (that date is today, not the future).
  try {
    const re = await pool.query<{ id: string }>(
      `UPDATE events SET phase = 'Booking Confirmed'
        WHERE phase = 'Event Completed' AND cancelled_at IS NULL
          AND (COALESCE(date_tbd, false) OR event_date > (now() AT TIME ZONE 'Asia/Dubai')::date)
        RETURNING id`,
    );
    if (re.rowCount) {
      console.log(`[events] re-opened ${re.rowCount} event(s) marked completed with a future/TBD date: ${re.rows.map((r) => r.id).join(', ')}`);
      const { reAlignPendingNotifications } = await import('./lifecycle.js');
      for (const r of re.rows) await reAlignPendingNotifications(r.id).catch(() => {});
    }
  } catch (err) {
    console.error('[events] re-open sweep failed:', err);
  }

  // Auto-complete events whose end time (in UAE) has passed. base_end_time
  // already reflects any extra hours the customer bought, so this respects a
  // longer party. Never touches cancelled or date-TBD (postponed) events. Non-fatal.
  try {
    const done = await pool.query<{ id: string }>(
      `UPDATE events SET phase = 'Event Completed'
        WHERE phase NOT IN ('Event Completed', 'Cancelled')
          AND cancelled_at IS NULL
          -- A postponed event (date TBD) keeps its old date until a new one is
          -- set: it has not happened, so it must never auto-complete.
          AND NOT COALESCE(date_tbd, false)
          AND base_end_time ~ '^[0-2][0-9]:[0-5][0-9]$'
          AND ((event_date + base_end_time::time) AT TIME ZONE 'Asia/Dubai') < now()
       RETURNING id`,
    );
    if (done.rowCount) {
      console.log(`[events] auto-completed ${done.rowCount} finished event(s)`);
      // Fire the feedback ask RIGHT AWAY for each just-finished party — exactly
      // like pressing "Event Complete" by hand — so a customer is asked the
      // moment their event ends, never a day later, even if nobody clicked it.
      const ids = done.rows.map((r) => r.id);
      // Pull any already-scheduled (event+1day) feedback_request forward to now.
      await pool.query(
        `UPDATE notifications SET scheduled_for = now()
          WHERE event_id = ANY($1::text[]) AND template = 'feedback_request'
            AND sent_at IS NULL AND whatsapp_sent_at IS NULL AND cancelled_at IS NULL`,
        [ids],
      );
      // Create ONE feedback row (channel='email') per event that had none. That
      // single row drives BOTH the email and the WhatsApp send (deliverPending
      // stamps sent_at / whatsapp_sent_at independently). A separate
      // channel='whatsapp' row would be an orphan — no sweep consumes it — so we
      // never insert one.
      await pool.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         SELECT e.id, 'email', 'feedback_request', now(), jsonb_build_object('eventId', e.id)
           FROM unnest($1::text[]) AS e(id)
          WHERE NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.event_id = e.id AND n.template = 'feedback_request'
               AND n.channel = 'email' AND n.cancelled_at IS NULL)`,
        [ids],
      );
    }
  } catch (err) {
    console.error('[events] auto-complete failed:', err);
  }

  const stuckSince = new Date(Date.now() - config.reconcileStuckAfterMs);
  const { rows } = await pool.query(
    // Chase orders that are stuck 'processing' OR 'awaiting_payment' but ALREADY
    // have a provider payment id — the latter catches a card payment whose
    // success webhook was lost (Stripe cards jump awaiting_payment→paid with no
    // 'processing' step, so without this a captured payment sits forever, the
    // customer gets nagged to "pay again", and their points get reclaimed).
    // processDelivery re-verifies with the provider (same path as the webhook):
    // if it's really paid it confirms the booking; if not, nothing changes.
    `SELECT p.id, p.provider, p.provider_payment_id, p.order_id, o.updated_at, o.status
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.status IN ('processing','awaiting_payment')
        AND p.provider_payment_id IS NOT NULL
        AND o.updated_at < $1
        -- An abandoned checkout the provider never closes (a Ziina intent stays
        -- 'requires_payment_instrument' forever) was re-chased every sweep for
        -- months, always first in this oldest-first LIMIT 100. Ops was alerted
        -- (payment_unresolved) long before 14 days; stop asking the provider.
        AND o.created_at > now() - interval '14 days'
      ORDER BY o.updated_at ASC
      LIMIT 100`,
    [stuckSince],
  ).catch((err) => { console.error('[reconcile] stuck-payment query failed:', err); return { rows: [] as any[] }; });

  for (const row of rows) {
    report.chased += 1;
    try {
      const { outcome } = await processDelivery(null, row.provider, row.provider_payment_id);
      if (outcome === 'accepted') report.resolved += 1;

      const age = Date.now() - new Date(row.updated_at).getTime();
      // A plain 'ignored' on an 'awaiting_payment' order is just a normal
      // abandoned cart (customer opened checkout, never paid — already handled by
      // the abandoned-cart recovery flow). Don't raise a payment_unresolved alert
      // for those, or every abandoned checkout would bury the genuine
      // lost-webhook cases. Still alert for stuck 'processing' orders (original
      // behaviour) and for any real anomaly (amount_mismatch / late_success / error).
      const abandonedCart = row.status === 'awaiting_payment' && outcome === 'ignored';
      if (outcome !== 'accepted' && !abandonedCart && age > config.reconcileAlertAfterMs) {
        report.alerted += 1;
        await pool.query(
          `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
           SELECT NULL, 'ops_alert', 'payment_unresolved', now(), $1
            WHERE NOT EXISTS (
              SELECT 1 FROM notifications
               WHERE template = 'payment_unresolved' AND payload->>'orderId' = $2)`,
          [
            JSON.stringify({
              orderId: row.order_id,
              provider: row.provider,
              minutesStuck: Math.round(age / 60_000),
              outcome,
            }),
            row.order_id,
          ],
        );
      }
    } catch (err) {
      await recordPaymentEvent(pool, {
        paymentId: row.id,
        orderId: row.order_id,
        provider: row.provider,
        newStatus: 'reconcile_error',
        source: 'poll',
        note: (err as Error).message,
      });
    }
  }

  // Deliver queued TRANSACTIONAL customer emails FIRST (booking confirmation,
  // reminders, cancellation) + staff tip pushes — before any marketing send, so a
  // customer who just paid always gets their confirmation even when the daily
  // email quota is tight. Marketing (win-back) uses whatever quota is left.
  await deliverPendingNotifications()
    .then((r) => {
      if (r.emails || r.pushes || r.whatsapps) console.log(`[notify] delivered ${r.emails} email(s), ${r.pushes} push(es), ${r.whatsapps} whatsapp(s)`);
    })
    .catch((err) => console.error('[notify] delivery failed:', err));

  // Credit any whole-team tip that was paid before its crew was assigned
  // (manual staffing) — idempotent, never double-credits.
  await splitPendingPoolTips().catch((err) => console.error('[tips] re-split failed:', err));

  // Send any marketing campaigns whose scheduled time has arrived. Non-fatal:
  // a mail hiccup must never disturb payment reconciliation.
  await sweepScheduledCampaigns().catch((err) => console.error('[marketing] sweep failed:', err));

  // Nudge customers about an unused 20%-off reward every ~6 months.
  await sweepVoucherReminders().catch((err) => console.error('[marketing] voucher reminders failed:', err));

  // Owner-approved one-off "your code works now" emails queued in app_secrets.
  await import('../db/resendCodeFixed.js')
    .then((m) => m.sweepCodeFixedQueue())
    .catch((err) => console.error('[code-fixed] queue failed:', err));

  // Continue the win-back campaign one daily batch at a time (gated WINBACK_AUTO=send).
  await sweepWinbackCampaignAuto()
    .then((n) => { if (n) console.log(`[marketing] winback auto-campaign sent ${n}`); })
    .catch((err) => console.error('[marketing] winback auto-campaign failed:', err));

  // Email the win-back code ~3 days after each event (gated WINBACK_POSTEVENT=send).
  await sweepPostEventWinback()
    .then((n) => { if (n) console.log(`[marketing] winback post-event sent ${n}`); })
    .catch((err) => console.error('[marketing] winback post-event failed:', err));

  // Re-send the win-back AED 600 code every ~2 weeks while it's unused (gated by
  // WINBACK_REMINDERS=send, and only after the initial campaign send).
  await sweepWinbackReminders()
    .then((n) => { if (n) console.log(`[marketing] winback reminders sent ${n}`); })
    .catch((err) => console.error('[marketing] winback reminders failed:', err));

  // Warm birthday greeting to any customer whose real birthday is today (replaces
  // the old event-anniversary campaign, at the owner's request). Dormant until
  // customer birthdays are collected; auto-sent, once per customer per year.
  await sweepCustomerBirthdays().catch((err) => console.error('[birthday] sweep failed:', err));
  await import('./ziinaRefundReminder.js').then((m) => m.sweepZiinaRefundReminder()).catch((err) => console.error('[ziina-refund] sweep failed:', err));
  await import('./sheikhaCustomer.js').then((m) => m.sweepPausedHuman()).catch((err) => console.error('[sheikha-customer] resume sweep failed:', err));
  // Audit 11 Dec: customer alerts held overnight reach Marsha when her hours start (10 AM).
  await import('./sheikhaCustomer.js').then((m) => m.sweepNightBriefs()).catch((err) => console.error('[sheikha-customer] night briefs sweep failed:', err));
  // Owner, 11 Dec: Instagram token: exchange a fresh login code once the secret is saved; refresh daily.
  await import('./instagramAuth.js').then((m) => m.sweepInstagram()).catch((err) => console.error('[instagram] sweep failed:', err));
  await import('./promiseFollowup.js').then((m) => m.sweepPromiseFollowups()).catch((err) => console.error('[promise-followup] sweep failed:', err));
  // Owner, 10 Dec: prices sent, customer went quiet → one short warm line 3 hours later.
  await import('./promiseFollowup.js').then((m) => m.sweepQuietQuotes()).catch((err) => console.error('[quiet-quote] sweep failed:', err));

  // Marketing calendar: auto-prepare a DRAFT campaign for each upcoming occasion
  // (National Day, Eid, Ramadan, Mother's Day, …) ~weeks ahead and alert the
  // owner/Marsha to review. Never sends — it lands in the approval queue.
  await sweepMarketingCalendar()
    .then((n) => { if (n) console.log(`[marketing] calendar prepared ${n} draft(s)`); })
    .catch((err) => console.error('[marketing] calendar sweep failed:', err));

  // Weekly B2B lead collection from Google Places (schools, hospitals, banks…),
  // auto-categorised. Gated by CORP_COLLECT + a Google key; ~once per 6 days.
  await sweepCorporateCollect()
    .then((n) => { if (n) console.log(`[corp] collected/updated ${n} lead(s)`); })
    .catch((err) => console.error('[corp] collect sweep failed:', err));

  // Auto first-touch: newly-collected companies get their tailored first email
  // automatically (paced to protect sending reputation), then move to 'contacted'.
  await sweepCorporateFirstTouch()
    .then((n) => { if (n) console.log(`[corp] sent ${n} first email(s)`); })
    .catch((err) => console.error('[corp] first-touch sweep failed:', err));

  // Auto follow-up: chase companies we contacted 14+ days ago that never replied
  // with ONE gentle reminder (asks again for the right department contact).
  await sweepCorporateFollowups()
    .then((n) => { if (n) console.log(`[corp] sent ${n} follow-up reminder(s)`); })
    .catch((err) => console.error('[corp] follow-up sweep failed:', err));

  // The monthly report is sent by sweepReconReport (below) as ONE email on the
  // last day of each month — the standalone finance-report sweep is retired.

  // Flag any event within 3 days whose preparation isn't finished, so the
  // Owner + Manager see "Event Preparation At Risk" in time to act. Also
  // self-heal any physical task left on "waiting for design" after its design
  // task was actually completed, so nothing stays blocked by a stale dependency.
  await import('./prep.js')
    .then(async ({ sweepPrepAtRisk, releaseSatisfiedWaitingDesign, clearStalePrepAssignAlerts }) => {
      const released = await releaseSatisfiedWaitingDesign();
      if (released) console.log(`[prep] released ${released} task(s) whose design is done`);
      // Audit 11 Dec: no "needs assigning" alert for a party that is over or cancelled.
      const stale = await clearStalePrepAssignAlerts();
      if (stale) console.log(`[prep] cleared ${stale} stale prep-assign alert(s)`);
      await sweepPrepAtRisk();
    })
    .catch((err) => console.error('[prep] at-risk sweep failed:', err));

  // Self-heal stale staff feedback rewards: drop any "5★ moment" whose event was
  // deleted or is dated before the counting start, so phantom points never linger.
  await import('./incentives.js')
    .then(({ sweepStaleFeedbackRewards }) => sweepStaleFeedbackRewards())
    .then((n) => { if (n) console.log(`[incentives] removed ${n} stale feedback reward(s)`); })
    .catch((err) => console.error('[incentives] stale-reward sweep failed:', err));

  // Daily invoice balance reminders (opt-in per invoice; once per day until paid).
  await import('./notify.js')
    .then(({ sendInvoiceBalanceReminders }) => sendInvoiceBalanceReminders())
    .then((r) => { if (r.sent) console.log(`[invoice-reminder] sent ${r.sent} balance reminder(s)`); })
    .catch((err) => console.error('[invoice-reminder] failed:', err));

  // Abandoned-cart recovery — nudge real customers who didn't finish paying,
  // every 3 days for up to two weeks. Only runs when CART_REMINDERS=send.
  await import('./abandonedCart.js')
    .then(({ sweepAbandonedCartReminders }) => sweepAbandonedCartReminders())
    .catch((err) => console.error('[cart-reminder] sweep failed:', err));

  // Feedback reminders — nudge a customer who didn't rate their finished party,
  // every 3 days for up to two weeks, and stop the moment they submit a rating.
  // Reuses the approved feedback_request template (email + WhatsApp). Only runs
  // when FEEDBACK_REMINDERS=send.
  await import('./feedbackReminders.js')
    .then(({ sweepFeedbackReminders }) => sweepFeedbackReminders())
    .catch((err) => console.error('[feedback-reminder] sweep failed:', err));

  // Once a day (10:00 Dubai), nudge owner + Marsha that today's story is ready to post.
  // Owner, 29 Nov: the daily story reminder is removed completely.

  // Wish every team member a happy birthday (once a year, on the day).
  await import('./staffBirthdays.js')
    .then(({ sendStaffBirthdayEmails }) => sendStaffBirthdayEmails())
    .catch((err) => console.error('[birthday] failed:', err));

  // Weekly team WhatsApps: the day before each person's day off, a "finalise the
  // missing-items list" reminder (Mon → Tue-off crew, Tue → Wed-off crew); and on
  // each person's day off, a warm "enjoy your day off" message. Gated by the staff
  // WhatsApp switch.
  await import('./shoppingReminder.js')
    .then(async ({ sweepDayOffMessage }) => {
      // Owner, 29 Nov: shopping is Tuesday. Monday: Sheikha asks everyone what's missing and
      // adds their answers; Tuesday: each responsible person gets their own list.
      const relay = await import('./staffRelay.js');
      await relay.sweepMondayShopping();
      await relay.sweepTuesdayShoppingLists();
      await sweepDayOffMessage();
    })
    .catch((err) => console.error('[team-reminder] failed:', err));

  // The owner's yearly reminders (birthdays): 3 days before and on the day.
  await import('./ownerReminders.js').then(async ({ addYearlyReminder, sweepOwnerReminders }) => {
    // Owner, 29 Nov (tasks 44 and 45): seed her two birthdays once.
    await addYearlyReminder(8, 31, 'عيد ميلاد (٣١ أغسطس)').catch(() => {});
    await addYearlyReminder(2, 12, 'عيد ميلاد سمير (١٢ فبراير)').catch(() => {});
    await sweepOwnerReminders();
  }).catch((err) => console.error('[owner-reminders] failed:', err));

  // Monday 12:00 Dubai: Sheikha asks each member which of their open missing items
  // they bought, and closes the ones they confirm (owner, 28 Nov).
  // Owner, 29 Nov: «شو اشتريتو؟» paused until she decides (she didn't recognise it).
  // await import('./missingCheck.js').then(({ sweepMissingItemsCheck }) => sweepMissingItemsCheck());

  // Deliver any staff WhatsApps deferred overnight (night guard 10:00–23:00 Dubai).
  await import('../integrations/push.js')
    .then(({ sweepStaffWaQueue }) => sweepStaffWaQueue())
    .catch((err) => console.error('[team-reminder] failed:', err));

  // Sheikha's reminders to Marsha (AI team), the customer queue and the offers.
  // Audit 30 Nov: each step runs on its own. They used to be one chain, so a single failing
  // brief (e.g. a WhatsApp error in the tomorrow brief) silently skipped the customer queue,
  // the 3-day follow-up offer and the offer blast for that whole sweep.
  await runSheikhaSweeps();

  // Owner task protocol (28 Nov): results, blocks and delays of the owner's tasks → Shamma → owner.
  await import('./ownerTasks.js')
    .then(({ sweepOwnerTasks }) => sweepOwnerTasks())
    .catch((err) => console.error('[owner-tasks] sweep failed:', err));

  // AI-team execution records: missed slots and stuck runs (recovery plan Phase 0).
  await import('./aiRuns.js')
    .then(({ sweepAiRuns }) => sweepAiRuns())
    .catch((err) => console.error('[ai-runs] sweep failed:', err));

  // Google Business Profile — reply to new reviews: 4–5★ get an automatic
  // thank-you (in the review's language); 1–3★ become a draft the owner
  // approves before it's posted. Throttled internally; runs only when
  // GOOGLE_REVIEWS=poll and the owner has connected.
  await import('./googleReviews.js')
    .then(({ sweepGoogleReviews }) => sweepGoogleReviews())
    .catch((err) => console.error('[google-reviews] sweep failed:', err));

  // Monthly reconciliation + audit email to the owner + Marsha (once a month),
  // and a weekly check-in of the same snapshot to the owner every Monday.
  await import('./reconReport.js')
    .then(async ({ sweepReconReport, sweepWeeklyReport }) => { await sweepReconReport(); await sweepWeeklyReport(); })
    .catch((err) => console.error('[recon-report] failed:', err));

  // Daily System Audit — once per Dubai day at/after 10:00, claimed in app_kv
  // before it runs (no double-send across instances). Not awaited: ~45 read-only
  // checks must never delay email/WhatsApp delivery in this sweep.
  void import('./dailyAudit.js')
    .then(({ sweepDailyAudit }) => sweepDailyAudit())
    .catch((err) => console.error('[daily-audit] failed:', err));

  // Monthly part-timer & driver report — emailed to owner + Marsha on the 1st.
  await import('./staffPayReport.js')
    .then(({ sweepStaffPayReport }) => sweepStaffPayReport())
    .catch((err) => console.error('[staff-pay-report] failed:', err));

  await import('./recurringExpenses.js')
    .then(({ sweepRecurringExpenses }) => sweepRecurringExpenses())
    .catch((err) => console.error('[recurring] failed:', err));

  // Auto-record Stripe processing fees from the Stripe API (throttled internally).
  await import('./syncStripeFees.js')
    .then(({ syncStripeFees }) => syncStripeFees())
    .catch((err) => console.error('[stripe-sync] failed:', err));

  // Auto-feed RAKBANK + Wio transactions from Zoho Books into the Bank Inbox for
  // approval (throttled internally; no-op until Zoho is configured).
  await import('./syncZohoBank.js')
    .then(({ syncZohoBank }) => syncZohoBank())
    .catch((err) => console.error('[zoho-sync] failed:', err));

  // Auto-heal missing sales: re-post any paid order whose finance receipt failed
  // to insert inline (recordSaleFromOrder rolls its savepoint back on error and
  // raises a 'sale_post_failed' ops alert, but the money must still reach the
  // books without waiting for a human to run the admin backfill). Idempotent
  // (ON CONFLICT on order_id) and a cheap no-op when nothing is missing.
  await import('./finance.js')
    .then(({ backfillMissingSales }) => backfillMissingSales())
    .catch((err) => console.error('[sale-backfill] failed:', err));

  // Customers still waiting for an answer get Sheikha's (away mode). LAST on purpose (night review 9 Dec):
  // each one is a full AI call, and up to 5 used to run in the middle of the Sheikha steps, ahead of the
  // invoice digest, web leads, supplier queue, offers, reports and the sales backfill. It is also capped
  // in time (LATE_SWEEP_BUDGET_MS) so the next sweep is not held back.
  await import('./sheikhaCustomer.js')
    .then(({ sweepLateCustomers }) => sweepLateCustomers())
    .catch((err) => console.error('[late-customers] sweep failed:', err));

  return report;
}

/**
 * The Sheikha / customer-message sweeps, in order, each isolated: one step failing is logged
 * and never stops the steps after it. Returns the labels of the steps that failed (for tests).
 */
export async function runSheikhaSweeps(
  steps?: Array<[string, () => Promise<unknown>]>,
): Promise<string[]> {
  const list: Array<[string, () => Promise<unknown>]> = steps ?? [
    ['sheikha-reminders', async () => (await import('./sheikha.js')).sweepSheikhaReminders()],
    ['designs-brief', async () => (await import('./sheikha.js')).sweepDesignsBrief()],
    ['tomorrow-brief', async () => (await import('./sheikha.js')).sweepTomorrowBrief()],
    ['two-day-check', async () => (await import('./sheikha.js')).sweepTwoDayCheck()],
    // Owner, 12 Dec: receipts not in the bank yet are matched when their bank row arrives (and the sender is told).
    ['expense-bank-match', async () => (await import('./sheikhaExpenses.js')).sweepExpenseDrafts()],
    // Owner, 30 Nov: «وقف هالمسجات من شيخه احسها ازعاج». The waiting-customers list to Marsha is off.
    ['ads-weekly', async () => (await import('./adsWeekly.js')).sweepAdsWeekly()],
    // Audit 7 Dec: no ad chats for 48 h → one digest line a day «الإعلانات واقفة».
    ['ads-down', async () => (await import('./adsWeekly.js')).sweepAdsDown()],
    // Owner, 8 Dec: a WhatsApp copy of the meeting (done, in progress, her questions, report links) at 6 PM.
    ['meeting-copy', async () => (await import('./meeting.js')).sweepMeetingCopy()],
    ['video-approvals', async () => (await import('./videoApproval.js')).sendPendingVideos()],
    ['customer-queue', async () => (await import('./customerQueue.js')).sweepCustomerQueue()],
    // (Customers still waiting for an answer: 'late-customers' runs at the very end of reconcileOnce, see there.)
    // Owner, 7 Dec: unpaid invoices to Marsha twice a week (Mon, Thu 10:30), she says which were paid.
    ['invoice-digest', async () => (await import('./invoiceDigest.js')).sweepInvoiceDigest()],
    // Owner, 7 Dec: every website lead gets a WhatsApp from Sheikha straight away (with prices when they picked items).
    ['web-leads', async () => (await import('./webLeadAuto.js')).sweepWebLeads()],
    // Owner, 7 Dec: supplier messages Marsha scheduled (or that waited for the morning / the daily limit).
    ['supplier-queue', async () => (await import('./suppliers.js')).sweepSupplierQueue()],
    // Owner, 7 Dec: one supplier update at 4 PM (prices, who replied, questions only Marsha can answer).
    // Owner, 9 Dec («أبديت السبلاير ما له داعي»): the 4 PM supplier update to Marsha is stopped; a supplier's price or
    // question goes to Jane (or to Sheem for her private requests) the moment it comes.
    ['supplier-followups', async () => (await import('./supplierAgent.js')).sweepSupplierFollowUps()],
    // Owner, 9 Dec («ما له داعي تطرش بعد شيء زيادة… الكلام يصير وايد»): the 2-hour follow-up to a customer who
    // didn't answer is stopped (was: owner, 8 Dec, one follow-up 2 hours later).
    // Owner, 8 Dec: Sheikha's questions to Sheem (the ones from the night go at 9 AM).
    ['sheem-questions', async () => (await import('./sheemQuestions.js')).sweepSheemQuestions()],
    // Audit 11 Dec: owner tasks nobody touched for 48 h move to blocked (shown once in the meeting).
    ['owner-tasks', async () => { await (await import('./ownerTasks.js')).sweepOwnerTasks(); }],
    // Owner, 8 Dec: a booked customer who didn't answer our question gets it again 2 hours later (once).
    ['question-nudge', async () => (await import('./questionNudge.js')).sweepQuestionNudges()],
    // Owner, 7 Dec: the 3,499 full-party offer, 20 hours after a customer went quiet (off until the owner switches it on).
    // (Owner, 7 Dec, «محد حجز منها خلاص نشيلها»: the old 3-day follow-up offer is stopped and has no step.)
    ['silent-offer', async () => (await import('./silentOffer.js')).sweepSilentOffer()],
    // Owner, 7 Dec: Sheikha's weekly self-learning (Sundays) from what customers booked, liked and answered.
    ['sheikha-learning', async () => (await import('./sheikhaLearning.js')).sweepLearning()],
    // Owner, 10 Dec: every night Sheikha reviews the day's chats and sends the owner 3 lessons to approve.
    ['sheikha-review', async () => (await import('./sheikhaReview.js')).sweepNightlyReview()],
    ['offer-blast', async () => (await import('./offerBlast.js')).sweepOfferBlast()],
    // Owner, 5 Dec: offer campaigns started by the owner through Shamma, and their unanswered replies.
    ['campaigns', async () => (await import('./campaigns.js')).sweepCampaigns()],
    ['campaign-replies', async () => (await import('./campaigns.js')).sweepCampaignReplies()],
    // Owner, 5 Dec: no stories by 11:00 → she hears it at once.
    ['story-watch', async () => (await import('./storyWatch.js')).sweepStoryWatch()],
    ['shamma-morning', async () => (await import('./shammaMorning.js')).sweepShammaMorning()],
    ['hr-retention', async () => (await import('./recruitment.js')).purgeOldCandidates()],
    ['crew-check', async () => (await import('./marshaKpi.js')).sweepCrewCheck()],
  ];
  const failed: string[] = [];
  for (const [label, run] of list) {
    try { await run(); } catch (err) { failed.push(label); console.error(`[${label}] sweep failed:`, err); }
  }
  return failed;
}

let timer: NodeJS.Timeout | null = null;
// Re-entrancy guard: a sweep sends up to 100 emails + 100 WhatsApps + campaigns
// and can run longer than the interval. Without this, the next tick would start
// while the first is mid-send, both SELECT the same un-stamped rows, and a
// customer gets the SAME email/WhatsApp twice. Skip a tick if one is in flight.
let sweeping = false;

/**
 * Night sweep, 8 Dec: the flag above only guards ONE process. Render runs a zero-downtime deploy
 * (old and new instance side by side) ~100 times a day right now, and each new instance runs a boot
 * sweep 15 s after start, so two sweeps regularly overlapped across instances. Every sweep that
 * selects un-stamped rows and then sends (notifications, campaigns, reminders) could send twice.
 * A Postgres session advisory lock makes the sweep one-at-a-time across ALL instances; it is freed
 * the moment the holder unlocks or its connection drops (a killed instance never keeps it).
 * Returns false (and runs nothing) when another sweep holds it.
 */
export const SWEEP_LOCK_KEY = 74_200_501;
export async function withSweepLock(fn: () => Promise<unknown>): Promise<boolean> {
  const client = await pool.connect();
  let locked = false;
  try {
    const got = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock($1) AS ok`, [SWEEP_LOCK_KEY]);
    locked = got.rows[0]?.ok === true;
    if (!locked) return false;
    await fn();
    return true;
  } finally {
    if (locked) await client.query(`SELECT pg_advisory_unlock($1)`, [SWEEP_LOCK_KEY]).catch(() => {});
    client.release();
  }
}

async function runSweepGuarded(label: string): Promise<void> {
  if (sweeping) {
    console.log(`[reconcile] ${label} skipped — previous sweep still running`);
    return;
  }
  sweeping = true;
  try {
    const ran = await withSweepLock(() => reconcileOnce());
    if (!ran) console.log(`[reconcile] ${label} skipped — another instance is sweeping`);
  } catch (err) {
    console.error(`[reconcile] ${label} failed:`, err);
  } finally {
    sweeping = false;
  }
}

export function startReconciliation(): void {
  if (timer) return;
  // Run once shortly after boot so a fresh/restarted instance doesn't wait a
  // full interval before delivering queued emails or chasing stuck payments.
  setTimeout(() => { void runSweepGuarded('boot sweep'); }, 15_000).unref();
  timer = setInterval(() => { void runSweepGuarded('sweep'); }, config.reconcileIntervalMs);
  void import('./replyGuard.js').then(({ startReplyGuard }) => startReplyGuard()).catch(() => {});
  // Never hold the process open just for the sweep.
  timer.unref();
}

export function stopReconciliation(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
