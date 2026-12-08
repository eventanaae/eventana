import './maskLogs.js';
import { assertProductionReady, config } from './config.js';
import { buildServer } from './server.js';
import { startReconciliation, stopReconciliation } from './domain/reconcile.js';
import { claimOneShot, closePool, pool } from './db/pool.js';
import { integrationStatus } from './payments/index.js';

async function main() {
  // A provider without secrets must never quietly take real money.
  assertProductionReady();

  /**
   * Managed hosting without a pre-deploy hook needs the schema applied
   * at boot. Both steps are safe to repeat: the migration is CREATE …
   * IF NOT EXISTS throughout, and the seed only runs against an empty
   * catalogue so it can never overwrite Eventana's own price edits.
   */
  if ((process.env.RUN_MIGRATIONS_ON_BOOT ?? '').toLowerCase() === 'true') {
    const { migrate } = await import('./db/migrate.js');
    const { seedIfEmpty } = await import('./db/seed.js');
    const { seedTeamFromEnv } = await import('./db/seedTeam.js');
    const { inviteStaffFromEnv } = await import('./db/inviteStaff.js');
    const { productionReconcile } = await import('./db/productionReconcile.js');
    const { applyThemeGallery } = await import('./db/themeGallery.js');
    const { applyPackageAssets } = await import('./db/packageAssets.js');
    const { syncCatalogueContent } = await import('./db/syncCatalogue.js');
    await migrate();
    // Housekeeping: name (never the value) any leftover one-off fix flags that
    // are still set in the environment, so they can be cleared.
    {
      const legacy = /^(FIX_FEEDBACK_|FULL_RESET_|DELETE_REFUND_|UNDO_REFUND_|REDO_REFUND_|DINDO_FIX|APPLY_SEPT_|APPLY_OWNER_|SET_BOOKED|AUG_FIX|FIX_MARYAM|RESEND_GHAYA|RESEND_MAHIRA|WA_TEST|SEND_TEAM_SCHEDULE|SEND_USER_MANUAL|SEND_BNPL_REQUEST|EMAIL_GLORIA|EMAIL_MARSHA|NOTIFY_GLORIA|ADD_MARSHA_|ADD_WWB_|CANCEL_WWB_|MOVE_THEMES_|RECON_SEND_NOW|SEND_FINANCE_REPORT|ADD_OWNER_WWB|SET_SHAN_LEADER|RUN_DAILY_AUDIT)/;
      const set = Object.keys(process.env).filter((k) => legacy.test(k) && String(process.env[k] ?? '') !== '');
      console.log(`[env-housekeeping] leftover one-off flags set: ${set.length ? set.join(',') : 'none'}`);
    }
    await seedIfEmpty();
    // Re-sync catalogue content (categories, services, package items) from the
    // shared catalogue so in-code edits go live without wiping the database.
    await syncCatalogueContent();
    // Load real staff + birthdays from TEAM_SEED (kept in the environment,
    // never the repo). No-op when the variable is unset.
    await seedTeamFromEnv();
    // Provision staff testers from STAFF_INVITES: mint a personal token and
    // email it with links to both apps. No-op when the variable is unset.
    await inviteStaffFromEnv().catch((err) => console.error('[invite] failed:', err));
    // Issue staff referral codes (name + "SALE") from STAFF_REFERRAL_CODES and
    // email each crew member their code the first time. No-op when unset.
    const { issueReferralCodesFromEnv } = await import('./db/issueReferralCodes.js');
    await issueReferralCodesFromEnv().catch((err) => console.error('[referral] failed:', err));
    // Set employment start/end dates (for annual-leave accrual) from
    // STAFF_EMPLOYMENT. No-op when unset.
    const { setEmploymentDatesFromEnv } = await import('./db/setEmploymentDates.js');
    await setEmploymentDatesFromEnv().catch((err) => console.error('[employment] failed:', err));
    // Seed/adjust disciplinary warnings (points-wipe or on-record) from
    // STAFF_WARNINGS. No-op when unset.
    const { applyWarningsFromEnv } = await import('./db/applyWarnings.js');
    await applyWarningsFromEnv().catch((err) => console.error('[warnings] failed:', err));
    // Backfill past leave as visible history rows from STAFF_LEAVE_HISTORY.
    const { applyLeaveHistoryFromEnv } = await import('./db/applyLeaveHistory.js');
    await applyLeaveHistoryFromEnv().catch((err) => console.error('[leave-history] failed:', err));
    // Create the customer WhatsApp message templates in Meta (WHATSAPP_WABA_ID).
    const { seedWhatsAppTemplatesFromEnv } = await import('./db/seedWhatsAppTemplates.js');
    await seedWhatsAppTemplatesFromEnv().catch((err) => console.error('[wa-templates] failed:', err));
    // Log template approval status (read-only) and — when WHATSAPP_BACKLOG_SEAL
    // is set — seal the past notification backlog so enabling customer WhatsApp
    // never fires messages about parties that already happened. Both no-op unless
    // their env is set; the seal runs BEFORE startReconciliation() below.
    // Template-status logging is handled by WA_STATUS (db/waTemplateStatus.ts).
    const { sealWhatsAppBacklogFromEnv } = await import('./db/whatsappGoLive.js');
    await sealWhatsAppBacklogFromEnv().catch((err) => console.error('[wa-seal] failed:', err));
    // Drivers roster (Shan + freelance own-car / van drivers) from DRIVERS_SEED.
    const { seedDriversFromEnv } = await import('./db/seedDrivers.js');
    await seedDriversFromEnv().catch((err) => console.error('[drivers] failed:', err));
    // Shan has left (owner, 28 Nov): deactivate once, keep the drivers roster in step.
    const { applyShanLeft, assignOpenItemsToBuyer } = await import('./db/memberLeft.js');
    await applyShanLeft().catch((err) => console.error('[member-left] failed:', err));
    await assignOpenItemsToBuyer().catch((err) => console.error('[buyer] failed:', err));
    // Part-timer contacts (clowns / face-painters) from PARTTIMERS_SEED.
    const { seedPartTimersFromEnv } = await import('./db/seedPartTimers.js');
    await seedPartTimersFromEnv().catch((err) => console.error('[part-timers] failed:', err));
    // Read-only MONTHLY REPORT audit (REPORT_AUDIT=true) — logs old vs new
    // revenue/expenses/events per month so the finance-report fix can be verified.
    const { reportAuditFromEnv } = await import('./db/reportAudit.js');
    await reportAuditFromEnv().catch((err) => console.error('[report-audit] failed:', err));
    // Read-only TASK-PROBLEM audit (TASK_AUDIT=true) — finds stale problem rows
    // (orphaned prep_issue alerts, event_tasks that kept a blocked_reason).
    const { taskAuditFromEnv } = await import('./db/taskAudit.js');
    await taskAuditFromEnv().catch((err) => console.error('[task-audit] failed:', err));
    // Phone maintenance (PHONE_MAINTENANCE=clean|clean+email) — safe normalise +
    // email Marsha the numbers that still need a human check. Owner-approved.
    const { phoneMaintenanceFromEnv } = await import('./db/phoneMaintenance.js');
    await phoneMaintenanceFromEnv().catch((err) => console.error('[phone-fix] failed:', err));
    // Title-case every name across the system (NORMALIZE_NAMES=true). Idempotent.
    const { normalizeNamesFromEnv } = await import('./db/normalizeNames.js');
    await normalizeNamesFromEnv().catch((err) => console.error('[names] failed:', err));
    // Re-run crew auto-assignment for all upcoming events with the corrected
    // engine (REASSIGN_ALL=true) — fixes teams assigned by the older logic.
    const { reassignAllFromEnv } = await import('./db/reassignAll.js');
    await reassignAllFromEnv().catch((err) => console.error('[reassign] failed:', err));
    // Re-pick the Event Leader for upcoming events from their current roster
    // (LEADER_FIX=true) — preserves manual crew, only fixes a stale leader badge.
    const { leaderFixFromEnv } = await import('./db/leaderFix.js');
    await leaderFixFromEnv().catch((err) => console.error('[leader-fix] failed:', err));
    // Staff any upcoming event that has an EMPTY team (STAFF_EMPTY_FIX=true) —
    // fixes converted/imported bookings; never overwrites a manual roster.
    const { staffEmptyFixFromEnv } = await import('./db/staffEmptyFix.js');
    await staffEmptyFixFromEnv().catch((err) => console.error('[staff-empty] failed:', err));
    // Owner-approved corrected receipt re-send to Ghaya (RESEND_GHAYA=true) —
    // verifies the live data (12 Sep, 5 PM) BEFORE sending; aborts if anything
    // is off. Marsha is BCC'd automatically.
    const { resendGhayaFromEnv } = await import('./db/resendGhaya.js');
    await resendGhayaFromEnv().catch((err) => console.error('[resend-ghaya] failed:', err));
    const { resendCodeFixedFromEnv } = await import('./db/resendCodeFixed.js');
    await resendCodeFixedFromEnv().catch((err) => console.error('[code-fixed] failed:', err));
    // One-off integrity repairs (INTEGRITY_FIX=true) — align carts to events,
    // suppress pending sends for unreachable customers. Changes data, sends nothing.
    const { integrityFixFromEnv } = await import('./db/integrityFix.js');
    await integrityFixFromEnv().catch((err) => console.error('[integrity-fix] failed:', err));
    // Owner-approved: schedule the notification lifecycle for existing event(s)
    // that never got it (ENQUEUE_LIFECYCLE=<id>[,<id>...]).
    const { enqueueLifecycleFromEnv } = await import('./db/enqueueLifecycle.js');
    await enqueueLifecycleFromEnv().catch((err) => console.error('[enqueue-lifecycle] failed:', err));
    // Log the signed My-Event/feedback link for an event (FEEDBACK_LINK=<id>[,..]).
    const { feedbackLinkFromEnv } = await import('./db/feedbackLink.js');
    await feedbackLinkFromEnv().catch((err) => console.error('[feedback-link] failed:', err));
    // WhatsApp token validity/expiry + template approval status (WA_TOKEN_CHECK=true).
    const { waTokenCheckFromEnv } = await import('./db/waCheck.js');
    await waTokenCheckFromEnv().catch((err) => console.error('[wa-check] failed:', err));
    const { waEditFeedbackFromEnv } = await import('./db/waEditTemplate.js');
    await waEditFeedbackFromEnv().catch((err) => console.error('[wa-edit] failed:', err));
    // Owner-only: create ONE test booking to trial the customer flow (MAKE_TEST_EVENT=true).
    const { makeTestEventFromEnv } = await import('./db/makeTestEvent.js');
    await makeTestEventFromEnv().catch((err) => console.error('[test-event] failed:', err));
    const { setEventPhaseFromEnv } = await import('./db/setPhase.js');
    await setEventPhaseFromEnv().catch((err) => console.error('[set-phase] failed:', err));
    const { receiptSyncFromEnv } = await import('./db/receiptSync.js');
    await receiptSyncFromEnv().catch((err) => console.error('[receipt-sync] failed:', err));
    const { integritySweepFromEnv } = await import('./db/integritySweep.js');
    await integritySweepFromEnv().catch((err) => console.error('[integrity] failed:', err));
    const { refundWaGuardOnBoot } = await import('./db/refundWaGuard.js');
    await refundWaGuardOnBoot().catch((err) => console.error('[refund-wa-guard] failed:', err));
    const { sendUserManualFromEnv } = await import('./db/sendUserManual.js');
    await sendUserManualFromEnv().catch((err) => console.error('[user-manual] failed:', err));
    const { sendBnplRequestFromEnv } = await import('./db/sendBnplRequest.js');
    await sendBnplRequestFromEnv().catch((err) => console.error('[bnpl-request] failed:', err));
    const { addMarshaTaskFromEnv } = await import('./db/addMarshaTask.js');
    await addMarshaTaskFromEnv().catch((err) => console.error('[add-marsha-task] failed:', err));
    const { addMarshaThemesTaskFromEnv } = await import('./db/addMarshaThemesTask.js');
    await addMarshaThemesTaskFromEnv().catch((err) => console.error('[marsha-themes] failed:', err));
    const { addMarshaTransfersTaskFromEnv } = await import('./db/addMarshaTransfersTask.js');
    await addMarshaTransfersTaskFromEnv().catch((err) => console.error('[marsha-transfers] failed:', err));
    const { addWhereWeBuyTaskFromEnv } = await import('./db/addWhereWeBuyTask.js');
    await addWhereWeBuyTaskFromEnv().catch((err) => console.error('[wwb-task] failed:', err));
    const { cancelWhereWeBuyTaskFromEnv } = await import('./db/cancelWhereWeBuyTask.js');
    await cancelWhereWeBuyTaskFromEnv().catch((err) => console.error('[wwb-cancel] failed:', err));
    const { addOwnerWwbTaskFromEnv } = await import('./db/addOwnerWwbTask.js');
    await addOwnerWwbTaskFromEnv().catch((err) => console.error('[owner-wwb] failed:', err));
    const { moveThemesTaskFromEnv } = await import('./db/moveThemesTask.js');
    await moveThemesTaskFromEnv().catch((err) => console.error('[themes-move] failed:', err));
    const { seedOwnerTasksFromEnv } = await import('./db/seedOwnerTasks.js');
    await seedOwnerTasksFromEnv().catch((err) => console.error('[seed-owner-tasks] failed:', err));
    const { diagMemberPointsFromEnv, diagAllPointsFromEnv, diagAuthFromEnv } = await import('./db/diagMemberPoints.js');
    await diagMemberPointsFromEnv().catch((err) => console.error('[diag-points] failed:', err));
    await diagAllPointsFromEnv().catch((err) => console.error('[diag-all] failed:', err));
    await diagAuthFromEnv().catch((err) => console.error('[diag-auth] failed:', err));
    const { diagFeedbackFromEnv, diagFeedbackLinkFromEnv } = await import('./db/diagMemberPoints.js');
    await diagFeedbackFromEnv().catch((err) => console.error('[diag-fb] failed:', err));
    await diagFeedbackLinkFromEnv().catch((err) => console.error('[diag-fblink] failed:', err));
    const { diagDeleteRatingFromEnv, diagGoogleFromEnv } = await import('./db/diagMemberPoints.js');
    await diagDeleteRatingFromEnv().catch((err) => console.error('[diag-del-rating] failed:', err));
    await diagGoogleFromEnv().catch((err) => console.error('[diag-google] failed:', err));
    const { diagStaffWaFromEnv } = await import('./db/diagStaffWa.js');
    await diagStaffWaFromEnv().catch((err) => console.error('[diag-wa] failed:', err));
    const { notifyGloriaFixFromEnv } = await import('./db/notifyGloriaFix.js');
    await notifyGloriaFixFromEnv().catch((err) => console.error('[gloria-fix] failed:', err));
    const { diagDayOffFromEnv } = await import('./db/diagDayOff.js');
    await diagDayOffFromEnv().catch((err) => console.error('[diag-dayoff] failed:', err));
    const { diagTamaraFromEnv } = await import('./db/diagTamara.js');
    await diagTamaraFromEnv().catch((err) => console.error('[diag-tamara] failed:', err));
    const { applyTrelloThemesFromEnv } = await import('./db/applyTrelloThemes.js');
    await applyTrelloThemesFromEnv().catch((err) => console.error('[trello-themes] failed:', err));
    const { setThemesManualFromEnv } = await import('./db/setThemesManual.js');
    await setThemesManualFromEnv().catch((err) => console.error('[manual-themes] failed:', err));
    const { copyThemeTwinsFromEnv } = await import('./db/copyThemeTwins.js');
    await copyThemeTwinsFromEnv().catch((err) => console.error('[theme-twins] failed:', err));
    const { cleanThemeNamesFromEnv } = await import('./db/cleanThemeNames.js');
    await cleanThemeNamesFromEnv().catch((err) => console.error('[clean-themes] failed:', err));
    const { addSuppliersFromEnv } = await import('./db/addSuppliers.js');
    await addSuppliersFromEnv().catch((err) => console.error('[add-suppliers] failed:', err));
    const { receiptOcrFromEnv } = await import('./db/receiptOcr.js');
    await receiptOcrFromEnv().catch((err) => console.error('[receipt-ocr] failed:', err));
    const { buildSupplierMemoryFromEnv } = await import('./db/buildSupplierMemory.js');
    await buildSupplierMemoryFromEnv().catch((err) => console.error('[sup-memory] failed:', err));
    const { applySupplierCleanupFromEnv } = await import('./db/applySupplierCleanup.js');
    await applySupplierCleanupFromEnv().catch((err) => console.error('[sup-clean] failed:', err));
    const { recategorizeExpensesFromEnv } = await import('./db/recategorizeExpenses.js');
    await recategorizeExpensesFromEnv().catch((err) => console.error('[recat] failed:', err));
    const { cleanVendorDirectoryFromEnv } = await import('./db/cleanVendorDirectory.js');
    await cleanVendorDirectoryFromEnv().catch((err) => console.error('[clean-vendors] failed:', err));
    const { reReadBankRowsFromEnv } = await import('./db/reReadBankRows.js');
    await reReadBankRowsFromEnv().catch((err) => console.error('[reread-bank] failed:', err));
    const { addWioManualFromEnv } = await import('./db/addWioManual.js');
    await addWioManualFromEnv().catch((err) => console.error('[add-wio-manual] failed:', err));
    const { stripeFeesFromEnv } = await import('./db/stripeFees.js');
    await stripeFeesFromEnv().catch((err) => console.error('[stripe-fees] failed:', err));
    const { qbSubAuditFromEnv } = await import('./db/qbSubAudit.js');
    await qbSubAuditFromEnv().catch((err) => console.error('[qb-sub] failed:', err));
    const { cashNowFromEnv } = await import('./db/cashNow.js');
    await cashNowFromEnv().catch((err) => console.error('[cash-now] failed:', err));
    const { placesEnrichFromEnv } = await import('./db/placesEnrich.js');
    await placesEnrichFromEnv().catch((err) => console.error('[places] failed:', err));
    const { generatePrepMissingFromEnv } = await import('./db/generatePrepMissing.js');
    await generatePrepMissingFromEnv().catch((err) => console.error('[prep-gen] failed:', err));
    const { lineItemsAuditFromEnv } = await import('./db/lineItemsAudit.js');
    await lineItemsAuditFromEnv().catch((err) => console.error('[line-items] failed:', err));
    const { winbackTestFromEnv } = await import('./db/winbackTest.js');
    await winbackTestFromEnv().catch((err) => console.error('[winback-test] failed:', err));
    const { winbackRolloutFromEnv } = await import('./db/winbackRollout.js');
    await winbackRolloutFromEnv().catch((err) => console.error('[winback-rollout] failed:', err));
    const { winbackRegenFromEnv } = await import('./db/winbackRegen.js');
    await winbackRegenFromEnv().catch((err) => console.error('[winback-regen] failed:', err));
    const { qbMigrateFromEnv } = await import('./db/winbackMigrateQb.js');
    await qbMigrateFromEnv().catch((err) => console.error('[qb-migrate] failed:', err));
    const { winbackCampaignFromEnv } = await import('./db/winbackCampaign.js');
    await winbackCampaignFromEnv().catch((err) => console.error('[winback-campaign] failed:', err));
    const { cleanupTestEventFromEnv } = await import('./db/cleanupTestEvent.js');
    await cleanupTestEventFromEnv().catch((err) => console.error('[del-event] failed:', err));
    const { receiptEventAuditFromEnv } = await import('./db/receiptEventAudit.js');
    await receiptEventAuditFromEnv().catch((err) => console.error('[rcpt-event] failed:', err));
    const { restoreEv1724FromEnv, restoreCrew1724FromEnv, setReview1724FromEnv } = await import('./db/restoreEv1724.js');
    await restoreEv1724FromEnv().catch((err) => console.error('[restore-1724] failed:', err));
    await restoreCrew1724FromEnv().catch((err) => console.error('[restore-1724] crew failed:', err));
    await setReview1724FromEnv().catch((err) => console.error('[restore-1724] review failed:', err));
    const { winbackEnsureFromEnv } = await import('./db/winbackEnsure.js');
    await winbackEnsureFromEnv().catch((err) => console.error('[winback-ensure] failed:', err));
    // One-time bulk send of the held win-back code emails (WINBACK_SEND_ALL=
    // list|send) now the Resend daily cap is gone. list previews the count;
    // send delivers every never-emailed code once.
    const { winbackSendAllFromEnv } = await import('./db/winbackSendAll.js');
    await winbackSendAllFromEnv().catch((err) => console.error('[winback-all] failed:', err));
    const { deliverNowFromEnv } = await import('./db/deliverNow.js');
    await deliverNowFromEnv().catch((err) => console.error('[deliver-now] failed:', err));
    // On-demand reconciliation & audit email for the CURRENT month (RECON_SEND_NOW
    // =true) — a live snapshot to the owner + Marsha on request.
    // One-time (app_kv marker) so a flag left set doesn't re-email on every boot.
    // Any value works and each NEW value sends once (e.g. RECON_SEND_NOW=2026-11-10b),
    // so the on-demand snapshot can be requested again.
    if (String(process.env.RECON_SEND_NOW ?? '').trim() !== '' && String(process.env.RECON_SEND_NOW).toLowerCase() !== 'false'
        && await claimOneShot(`oneshot:RECON_SEND_NOW:${String(process.env.RECON_SEND_NOW).trim()}`)) {
      const now = new Date();
      const m = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const { sendReconReport } = await import('./domain/reconReport.js');
      // record=false — a preview send must not consume the real end-of-month slot.
      await sendReconReport(m, false).then((r) => console.log(`[recon-report] on-demand sent to ${r.sent} recipient(s)`)).catch((err) => console.error('[recon-report] on-demand failed:', err));
    }
    // Self-heal: clear any prep_issue alert whose task is no longer an issue, so a
    // resolved/completed task never keeps showing as an open problem. Idempotent.
    const { clearResolvedPrepIssueAlerts } = await import('./domain/prep.js');
    await clearResolvedPrepIssueAlerts()
      .then((n) => n && console.log(`[prep] cleared ${n} resolved prep_issue alert(s)`))
      .catch((err) => console.error('[prep] clear alerts failed:', err));
    // Abandoned-cart recovery (CART_REMINDERS=list|send) — list shows who WOULD be
    // emailed (sends nothing) for owner approval; send delivers once. Off by default.
    const { abandonedCartFromEnv } = await import('./domain/abandonedCart.js');
    await abandonedCartFromEnv().catch((err) => console.error('[cart-reminder] failed:', err));
    // Feedback reminders (FEEDBACK_REMINDERS=list|send) — list shows which
    // recent unrated parties WOULD be reminded (sends nothing) for owner
    // approval; send queues them + activates the recurring 3-day sweep.
    const { feedbackRemindersFromEnv } = await import('./domain/feedbackReminders.js');
    await feedbackRemindersFromEnv().catch((err) => console.error('[feedback-reminder] failed:', err));
    // Convert the QuickBooks party backlog (Jul–Aug 2026) into first-class
    // events so those WhatsApp customers are reachable for feedback. QB_TO_EVENTS
    // =list previews the parties (creates nothing); =apply creates the events
    // (sends nothing — feedback still waits behind FEEDBACK_REMINDERS=send).
    const { qbBacklogToEventsFromEnv } = await import('./db/qbBacklogToEvents.js');
    await qbBacklogToEventsFromEnv().catch((err) => console.error('[qb-to-events] failed:', err));
    // One-time scheduled feedback backlog send (FEEDBACK_SCHEDULE=HH:MM, Dubai
    // today). Runs AFTER the QB conversion so the new events are already there.
    // Sends nothing itself — it queues rows timed for HH:MM; delivery fires then.
    const { scheduleFeedbackBacklogFromEnv, rescheduleFeedbackFromEnv } = await import('./domain/feedbackReminders.js');
    await scheduleFeedbackBacklogFromEnv().catch((err) => console.error('[feedback-reminder] schedule failed:', err));
    // Repair mistimed batches (FEEDBACK_RESCHEDULE=HH:MM) — runs before the
    // reconcile/delivery loop starts, so nothing goes out at the wrong time.
    await rescheduleFeedbackFromEnv().catch((err) => console.error('[feedback-reminder] reschedule failed:', err));
    // One-off WhatsApp test send (WA_TEST=<phone>) to confirm customer WhatsApp
    // works + surface Meta's exact error. Owner's own number; no customer send.
    const { waTestFromEnv, waPhoneStatusFromEnv, waRegisterFromEnv } = await import('./db/waTest.js');
    await waPhoneStatusFromEnv().catch((err) => console.error('[wa-phone] failed:', err));
    await waRegisterFromEnv().catch((err) => console.error('[wa-register] failed:', err));
    await waTestFromEnv().catch((err) => console.error('[wa-test] failed:', err));
    // Owner-approved one-time booking-data corrections (FIX_BOOKINGS=true).
    // Guarded + idempotent; sends nothing to customers.
    const { fixBookingDataFromEnv } = await import('./db/fixBookingData.js');
    await fixBookingDataFromEnv().catch((err) => console.error('[fix-bookings] failed:', err));
    // Backfill real payment method onto older order-linked receipts (BACKFILL_PAID_WITH=true).
    const { backfillPaidWithFromEnv } = await import('./db/backfillPaidWith.js');
    await backfillPaidWithFromEnv().catch((err) => console.error('[paid-with] failed:', err));
    // Owner-approved backfill of the standard notification set for upcoming
    // events that never got one (QuickBooks-converted bookings). Gated by
    // BACKFILL_EVENT_NOTIFS=true; idempotent and skips past-dated reminders.
    const { backfillEventNotificationsFromEnv } = await import('./db/backfillEventNotifs.js');
    await backfillEventNotificationsFromEnv().catch((err) => console.error('[backfill-notif] failed:', err));
    // Owner-approved: finish importing QuickBooks receipt images. The sync is
    // resumable (skips receipts already downloaded), so it continues across
    // restarts until every image is re-hosted. Gated by SYNC_QB_RECEIPTS=true;
    // fire-and-forget so a slow image download never blocks boot / health checks.
    if (String(process.env.SYNC_QB_RECEIPTS ?? '').toLowerCase() === 'true') {
      const { startExpenseSync } = await import('./domain/quickbooks.js');
      console.log('[qb-sync] boot trigger:', startExpenseSync());
    }
    // Regenerate existing auto occasion drafts from the current email templates
    // after a template change (REGEN_OCCASION_DRAFTS=on). One-shot; safe to leave
    // off afterwards. Skips sent campaigns; only rewrites editable drafts.
    {
      // Always refresh STALE drafts at boot so a template change takes effect
      // immediately (stale-only ⇒ never clobbers a manual edit).
      const { regenerateOccasionDrafts } = await import('./domain/marketingCalendar.js');
      await regenerateOccasionDrafts().catch((err) => console.error('[marketing] boot regen failed:', err));
      // Recover campaigns left stuck 'sending' by a prior restart mid-send (#27).
      const { recoverStuckSends } = await import('./domain/marketing.js');
      await recoverStuckSends().catch((err) => console.error('[marketing] stuck-send recovery failed:', err));
      // (Removed 2026-11-10: a boot-time DELETE of zero-amount pending bank rows —
      // the owner's rule is every mailbox receipt shows in the inbox, and the
      // amount can be typed in at approval.)
      // Remove junk payment-provider rows that leaked into the services catalogue
      // ("stripe" / "tamara" are payment methods, not sellable services). Delete if
      // unreferenced; otherwise just deactivate so they leave the customer catalogue.
      await pool.query(`DELETE FROM services WHERE lower(name) IN ('stripe','tamara')`).catch(async () => {
        await pool.query(`UPDATE services SET active = false WHERE lower(name) IN ('stripe','tamara')`).catch(() => {});
      });
      // Zero-price imported items must NOT be bookable at AED 0 on the customer
      // site — hide them (they still show in the internal New-Order builder as
      // "OFF", where the owner types the price on selection). Idempotent.
      await pool.query(
        `UPDATE services SET active = false
          WHERE active = true AND price_fils = 0
            AND lower(name) IN ('balloon services','sheshah','new born set up','character cut out','customize gender reveal box','graduation silver pakage','main stand service')`,
      ).catch(() => {});
      // One-time seed: an ADNOC AED 200 spend on the Wio card the owner forwarded
      // manually → PENDING in the approval queue. Idempotent (dedupe_key), safe to
      // leave; can be removed after it's approved.
      try {
        const { ingestExternalTxn } = await import('./domain/bankInbox.js');
        await ingestExternalTxn({
          amountFils: 20000, direction: 'debit', kind: 'purchase', merchant: 'ADNOC',
          postedOn: '2026-09-20', raw: 'Payment of 200 AED at ADNOC using your Wio card 6295 with Own AED funds.',
          source: 'wio', dedupeKey: 'manual|wio6295|adnoc|200|2026-09-20',
        });
      } catch (e) { console.error('[seed] adnoc wio expense failed:', (e as Error).message); }
      if (String(process.env.REGEN_OCCASION_DRAFTS ?? '').toLowerCase() === 'on') {
        await regenerateOccasionDrafts({ all: true }).catch((err) => console.error('[marketing] regen failed:', err));
      }
    }
    // Read the REAL payment method for QuickBooks receipts from QuickBooks itself
    // (QB_METHODS=preview logs what it finds; =apply writes finance_receipts.paid_with).
    const { qbMethodsFromEnv } = await import('./domain/quickbooks.js');
    await qbMethodsFromEnv().catch((err) => console.error('[qb-methods] failed:', err));
    // Set the BOOKING date (booked_on) on QuickBooks receipts from each document's
    // real entry date (QB_BOOKDATE=preview logs; =apply writes). Event date kept.
    const { qbBookingDatesFromEnv } = await import('./domain/quickbooks.js');
    await qbBookingDatesFromEnv().catch((err) => console.error('[qb-bookdate] failed:', err));
    const { qbLateEntriesFromEnv } = await import('./domain/quickbooks.js');
    await qbLateEntriesFromEnv().catch((err) => console.error('[qb-late] failed:', err));
    // Store the team's WhatsApp numbers so the staff WhatsApp mirror can reach
    // them (SET_STAFF_PHONES=true). Idempotent; sends nothing.
    const { setStaffPhonesFromEnv } = await import('./db/setStaffPhones.js');
    await setStaffPhonesFromEnv().catch((err) => console.error('[staff-phones] failed:', err));
    // Owner decision: the whole team's weekly day off is Tuesday (SET_TEAM_DAYOFF=true).
    const { setTeamDayOffFromEnv } = await import('./db/setTeamDayOff.js');
    await setTeamDayOffFromEnv().catch((err) => console.error('[team-dayoff] failed:', err));
    // Re-submit the staff_alert WhatsApp template with a name variable (WA_RESEED_STAFF=true).
    const { reseedStaffAlertFromEnv } = await import('./db/reseedStaffAlert.js');
    await reseedStaffAlertFromEnv().catch((err) => console.error('[wa-reseed] failed:', err));
    // Edit staff_notify to drop the "please let us know" closing (WA_EDIT_STAFF=true).
    const { waEditStaffNotifyFromEnv } = await import('./db/waEditStaffNotify.js');
    await waEditStaffNotifyFromEnv().catch((err) => console.error('[wa-edit-staff] failed:', err));
    // Push reworded customer templates (links removed, typo fixed, etc.) to Meta (WA_EDIT_BATCH=true).
    const { waEditBatchFromEnv } = await import('./db/waEditBatch.js');
    await waEditBatchFromEnv().catch((err) => console.error('[wa-edit-batch] failed:', err));
    // Submit the warm staff birthday WhatsApp template (WA_SEED_BIRTHDAY=true).
    const { seedStaffBirthdayFromEnv } = await import('./db/seedStaffBirthday.js');
    await seedStaffBirthdayFromEnv().catch((err) => console.error('[wa-birthday] failed:', err));
    // Submit the warm staff day-off WhatsApp template (WA_SEED_DAYOFF=true).
    const { seedStaffDayoffFromEnv } = await import('./db/seedStaffDayoff.js');
    await seedStaffDayoffFromEnv().catch((err) => console.error('[wa-dayoff] failed:', err));
    // Email "The Eventana Week" schedule to the team (SEND_TEAM_SCHEDULE=true).
    const { sendTeamScheduleFromEnv } = await import('./db/sendTeamSchedule.js');
    await sendTeamScheduleFromEnv().catch((err) => console.error('[team-schedule] failed:', err));
    // Owner-approved cleanup: soft-cancel test orders + delete the empty duplicate (CLEANUP_APPLY=true).
    const { cleanupApplyFromEnv } = await import('./db/cleanupApply.js');
    await cleanupApplyFromEnv().catch((err) => console.error('[cleanup-apply] failed:', err));
    // Create day_off_change_requests table + remove Razan/Noon completely (DAYOFF_MIGRATE=true).
    const { applyDayOffMigrateFromEnv } = await import('./db/dayOffMigrate.js');
    await applyDayOffMigrateFromEnv().catch((err) => console.error('[dayoff-migrate] failed:', err));
    // One-shot: email Marsha (cc Sheem) about the prep-task/design-upload fix (EMAIL_MARSHA_TASKFIX=true).
    const { sendTaskFixEmailFromEnv } = await import('./db/sendTaskFixEmail.js');
    await sendTaskFixEmailFromEnv().catch((err) => console.error('[taskfix-email] failed:', err));
    // One-shot: email Gloria explaining points count from 1 Sep + per-month + can see ratings (EMAIL_GLORIA_POINTS=true).
    const { sendGloriaPointsEmailFromEnv } = await import('./db/sendGloriaPointsEmail.js');
    await sendGloriaPointsEmailFromEnv().catch((err) => console.error('[gloria-email] failed:', err));
    // READ-ONLY prep diagnostic for one event (PREP_DEBUG=<receipt number or event id>).
    const { prepDebugFromEnv, prepRegenFromEnv } = await import('./db/prepDebug.js');
    await prepDebugFromEnv().catch((err) => console.error('[prep-debug] failed:', err));
    await prepRegenFromEnv().catch((err) => console.error('[prep-regen] failed:', err));
    // One-shot: add the Cricut design task to upcoming backdrop events that predate the rule (PREP_CRICUT_BACKFILL=true).
    const { prepBackfillCricutFromEnv } = await import('./db/prepBackfillCricut.js');
    await prepBackfillCricutFromEnv().catch((err) => console.error('[cricut-backfill] failed:', err));
    // One-shot: drop the remote designer from the day-of team on custom-theme-only events (STAFF_DESIGN_CLEANUP=true).
    const { staffDesignCleanupFromEnv } = await import('./db/staffDesignCleanup.js');
    await staffDesignCleanupFromEnv().catch((err) => console.error('[design-cleanup] failed:', err));
    // READ-ONLY: list the 5★ good-feedback rewards with their real event + dates (REWARDS_DEBUG=true).
    const { rewardsDebugFromEnv, rewardsCleanupFromEnv } = await import('./db/rewardsDebug.js');
    await rewardsDebugFromEnv().catch((err) => console.error('[rewards-debug] failed:', err));
    await rewardsCleanupFromEnv().catch((err) => console.error('[rewards-cleanup] failed:', err));
    // Owner-approved recon actions: backfill 12 phones + add 2 customers + email/task Marsha (RECON_APPLY=true).
    const { reconApplyFromEnv } = await import('./db/reconApply.js');
    await reconApplyFromEnv().catch((err) => console.error('[recon-apply] failed:', err));
    // Round 2: sync phones into historical_customers (profile source) + add Sara + clean test accounts (RECON_APPLY2=true).
    const { reconApply2FromEnv } = await import('./db/reconApply2.js');
    await reconApply2FromEnv().catch((err) => console.error('[recon-apply2] failed:', err));
    // Targeted English booking-confirmation WhatsApp re-send to the "مهيره"/K-Pop
    // customer whose receipt-created event had the wrong (placeholder) time, now
    // corrected. RESEND_MAHIRA=find (read-only list) or =send (verify + send one).
    const { resendMahiraFromEnv } = await import('./db/resendMahira.js');
    await resendMahiraFromEnv().catch((err) => console.error('[resend-mahira] failed:', err));
    // Make Shan the leader of every upcoming event he's on (SET_SHAN_LEADER=true).
    const { setShanLeaderFromEnv } = await import('./db/setShanLeader.js');
    await setShanLeaderFromEnv().catch((err) => console.error('[shan-leader] failed:', err));
    // One-shot: email the field crew the "points doubled" announcement, CC Marsha
    // (reuses the obsolete SET_SHAN_LEADER key = 'send' due to the 300 env cap →
    // then blank it; idempotent via a settings marker regardless).
    const { emailPointsUpdateFromEnv } = await import('./db/emailPointsUpdate.js');
    await emailPointsUpdateFromEnv().catch((err) => console.error('[points-email] failed:', err));
    // One-shot: hide QuickBooks/internal services that leaked onto the public site
    // (SET_SHAN_LEADER='hideqb' → then blank it). Reversible (active=false).
    const { hideImportedServicesFromEnv } = await import('./db/hideImportedServices.js');
    await hideImportedServicesFromEnv().catch((err) => console.error('[hide-imported] failed:', err));
    // One-shot: set WELCOME10 terms (min AED 2,000 + first-booking) (SET_SHAN_LEADER='welcome10').
    const { setWelcome10TermsFromEnv } = await import('./db/setWelcome10Terms.js');
    await setWelcome10TermsFromEnv().catch((err) => console.error('[welcome10] failed:', err));
    // One-shot: force an immediate Zoho bank sync after a feed reconnect
    // (SET_SHAN_LEADER='zohosync' → then blank it). Idempotent (dedupes by txn id).
    const { forceZohoSyncFromEnv } = await import('./db/forceZohoSync.js');
    await forceZohoSyncFromEnv().catch((err) => console.error('[zoho-force] failed:', err));
    // One-shot: owner-approved feedback reply to the EV-1757 customer, CC Marsha
    // (SET_SHAN_LEADER='ev1757mail' → then blank it). Dedup-guarded via app_kv.
    const { sendComplaintEv1757FromEnv } = await import('./db/sendComplaintEv1757.js');
    await sendComplaintEv1757FromEnv().catch((err) => console.error('[ev1757-reply] failed:', err));
    const { dumpMonthCheckFromEnv } = await import('./db/dumpMonthCheck.js');
    await dumpMonthCheckFromEnv().catch((err) => console.error('[monthchk] failed:', err));
    const { reopenRedatedFromEnv } = await import('./db/reopenRedated.js');
    await reopenRedatedFromEnv().catch((err) => console.error('[reopenfix] failed:', err));
    const { linkImportedReceiptsFromEnv } = await import('./db/linkImportedReceipts.js');
    await linkImportedReceiptsFromEnv().catch((err) => console.error('[linkqb] failed:', err));
    // Seed the owner's first manual tasks for Marsha (SEED_MARSHA_TASKS=true).
    const { seedMarshaTasksFromEnv } = await import('./db/seedMarshaTasks.js');
    await seedMarshaTasksFromEnv().catch((err) => console.error('[seed-marsha-tasks] failed:', err));
    // READ-ONLY: log every WhatsApp template's Meta approval status (WA_STATUS=true).
    const { waTemplateStatusFromEnv } = await import('./db/waTemplateStatus.js');
    await waTemplateStatusFromEnv().catch((err) => console.error('[wa-status] failed:', err));
    // Google Business Profile reviews: GOOGLE_REVIEWS=discover logs the
    // accounts/locations so we can pin GOOGLE_BUSINESS_LOCATION; =list previews
    // current reviews (posts nothing). =poll is handled by the reconcile sweep.
    const { googleReviewsFromEnv } = await import('./domain/googleReviews.js');
    await googleReviewsFromEnv().catch((err) => console.error('[google-reviews] failed:', err));
    // Reconcile the live roster to the real team and purge demo/QA data so the
    // apps never show mock data. Runs last; idempotent and non-fatal.
    await productionReconcile();
    // Remove duplicate/test staff rows (smoke-test login, second Sheem owner,
    // duplicate Shan). Guarded + idempotent — see purgeOrphanStaff.
    const { purgeOrphanStaff } = await import('./db/purgeOrphanStaff.js');
    await purgeOrphanStaff().catch((err) => console.error('[cleanup] failed:', err));
    // Owner-approved one-off data corrections (dedupe auto receipts, fix seeded
    // event times). Idempotent — see runOneTimeFixes.
    const { runOneTimeFixes } = await import('./db/oneTimeFixes.js');
    await runOneTimeFixes().catch((err) => console.error('[fix] failed:', err));
    // Ensure the internal crew + their skills exist for the smart staff-assignment
    // engine (Jane, Dindo, Gloria, Diana, Marsha). Idempotent.
    const { seedStaffSkills, syncAllEventTeams } = await import('./domain/staffing.js');
    await seedStaffSkills().catch((err) => console.error('[staff-skills] failed:', err));
    // Make event_team mirror the real roster (event_staff) for all events, so
    // "My jobs", incentive KPIs, alerts, notifications and feedback rewards read
    // the correct crew instead of the stale checkout placeholder. Idempotent.
    await syncAllEventTeams().then((r) => console.log(`[event-team] synced ${r.synced} membership(s)`)).catch((err) => console.error('[event-team] sync failed:', err));
    // Attach real theme cover photos + inspiration galleries. No-op if the
    // generated data file is empty.
    await applyThemeGallery();
    await applyPackageAssets();
    // One-time: exchange a Zoho grant code (set in the env) for a permanent
    // refresh token so the bank feed (RAKBANK + Wio) can sync. Idempotent.
    const { zohoBootstrapFromEnv } = await import('./db/zohoBootstrap.js');
    await zohoBootstrapFromEnv().catch((err) => console.error('[zoho-bootstrap] failed:', err));
  }

  const app = await buildServer();
  await app.listen({ port: config.port, host: config.host });

  // On-demand Daily System Audit: RUN_DAILY_AUDIT=<any value> runs the full audit
  // once per value (claimOneShot marker), stores it and LOGS every result as
  // "[daily-audit] …" lines. No email / push. Fire-and-forget.
  // Render caps a service at 300 env vars, so the reused diagnostic key works too:
  // SET_SHAN_LEADER=audit:<tag>.
  const shanKey = String(process.env.SET_SHAN_LEADER ?? '').trim();
  const auditVal = String(process.env.RUN_DAILY_AUDIT ?? '').trim()
    || (shanKey.startsWith('audit:') ? shanKey.slice(6) : '');
  // Subscribing the app to the WABA is idempotent; do it on every boot when the
  // WABA id is known so customers' messages keep reaching the webhook.
  if (shanKey === 'wahook' || shanKey.startsWith('wahook:') || process.env.WHATSAPP_WABA_ID) {
    void import('./db/waWebhookSetup.js').then(({ waWebhookSetupFromEnv }) => waWebhookSetupFromEnv())
      .catch((e) => console.error('[wahook] failed:', (e as Error).message));
  }
  if (shanKey === 'applepay') {
    void import('./db/stripeApplePay.js').then(({ stripeApplePayFromEnv }) => stripeApplePayFromEnv())
      .catch((e) => console.error('[applepay] failed:', (e as Error).message));
  }
  // Read-only provider check of one order's payment(s): SET_SHAN_LEADER=paychk:<orderId>.
  // Logs the provider's own status / captured / refunded amounts. Changes nothing.
  if (shanKey.startsWith('paychk:')) {
    const oid = shanKey.slice(7).trim();
    void (async () => {
      const { getProvider } = await import('./payments/index.js');
      const ord = await pool.query(
        `SELECT o.id, o.kind, o.status, o.source, o.total_fils, o.event_id,
                to_char(o.created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS created_dubai,
                o.cart->>'eventDate' AS event_date, c.name AS customer,
                (SELECT string_agg(e.id || ' ' || to_char(e.event_date,'YYYY-MM-DD') || ' ' || COALESCE(e.phase,''), '; ') FROM events e WHERE e.order_id = o.id) AS events
           FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [oid]).catch(() => ({ rows: [] as any[] }));
      for (const r of ord.rows) console.log(`[paychk] ORDER ${JSON.stringify(r)}`);
      const rc = await pool.query(
        `SELECT number, customer_name, to_char(date,'YYYY-MM-DD') AS event_date, to_char(booked_on,'YYYY-MM-DD') AS booked_on,
                total_fils, refunded_fils, paid_with, source,
                to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS created_dubai
           FROM finance_receipts WHERE order_id = $1 OR event_id IN (SELECT id FROM events WHERE order_id = $1)`, [oid]).catch(() => ({ rows: [] as any[] }));
      for (const r of rc.rows) console.log(`[paychk] RECEIPT ${JSON.stringify(r)}`);
      const rf = await pool.query(
        `SELECT id, amount_fils, item_label, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at_dubai
           FROM refunds WHERE order_id = $1 ORDER BY created_at`, [oid]).catch(() => ({ rows: [] as any[] }));
      for (const r of rf.rows) console.log(`[paychk] REFUND ${JSON.stringify(r)}`);
      const pl = await pool.query(
        `SELECT kind, status, total_fils, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS created_dubai
           FROM orders WHERE event_id IN (SELECT id FROM events WHERE order_id = $1) ORDER BY created_at`, [oid]).catch(() => ({ rows: [] as any[] }));
      for (const r of pl.rows) console.log(`[paychk] LINKED_ORDER ${JSON.stringify(r)}`);
      const { rows } = await pool.query<{ id: string; provider: string; provider_payment_id: string | null; status: string; captured_fils: string; amount_fils: string; created_dubai: string; updated_dubai: string }>(
        `SELECT id, provider, provider_payment_id, status, captured_fils, amount_fils,
                to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS created_dubai,
                to_char(updated_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS updated_dubai
           FROM payments WHERE order_id = $1 ORDER BY created_at`, [oid]);
      for (const p of rows) {
        let remote = 'n/a';
        if (p.provider_payment_id) {
          try {
            const r = await getProvider(p.provider).retrievePayment(p.provider_payment_id);
            remote = `providerStatus=${r.providerStatus} mapped=${r.status} amount=${r.amountFils} captured=${r.capturedFils ?? 'n/a'} refunded=${r.refundedFils ?? 'n/a'}`;
          } catch (e) { remote = `error: ${(e as Error).message}`; }
        }
        console.log(`[paychk] PAYMENT ${oid} ${p.provider} db_status=${p.status} db_amount=${p.amount_fils} db_captured=${p.captured_fils} created=${p.created_dubai} updated=${p.updated_dubai} | ${remote}`);
      }
      // Stripe: card brand / country / funding and the exact fee (read-only).
      for (const p of rows) {
        if (p.provider !== 'stripe' || !p.provider_payment_id || !config.providers.stripe.secretKey) continue;
        try {
          const qs = new URLSearchParams();
          qs.append('expand[]', 'payment_intent.latest_charge.balance_transaction');
          const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(p.provider_payment_id)}?${qs}`, {
            signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${config.providers.stripe.secretKey}` } });
          const j: any = await res.json();
          const ch = j?.payment_intent?.latest_charge;
          const card = ch?.payment_method_details?.card ?? {};
          const bt = ch?.balance_transaction ?? {};
          console.log(`[paychk] STRIPE ${oid} status=${res.status} brand=${card.brand} funding=${card.funding} country=${card.country} wallet=${card.wallet?.type ?? 'none'} `
            + `amount=${bt.amount} fee=${bt.fee} net=${bt.net} currency=${bt.currency} fee_details=${JSON.stringify((bt.fee_details ?? []).map((f: any) => ({ type: f.type, amount: f.amount, desc: f.description })))} `
            + `refunded=${ch?.amount_refunded}`);
        } catch (e) { console.log(`[paychk] STRIPE ${oid} error: ${(e as Error).message}`); }
      }
      if (!rows.length) console.log(`[paychk] ${oid} no payments`);
    })().catch((e) => console.error('[paychk] failed:', (e as Error).message));
  }
  if (auditVal) {
    const val = auditVal;
    void import('./domain/dailyAudit.js')
      .then(({ runDailyAuditOneShot }) => runDailyAuditOneShot(val))
      .catch((e) => console.error('[daily-audit] on-demand run failed:', (e as Error).message));
  }

  startReconciliation();

  // One-shot: set the two entry-date-less 2023 receipts' booking day = event day
  // (owner's call), then log how booking vs event dates line up across ALL receipts.
  // Set QB_BOOKDATE_STATS=true for one deploy, then unset.
  if (String(process.env.QB_BOOKDATE_STATS ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        await pool.query(`UPDATE finance_receipts SET booked_on = date WHERE number IN ('1100','1101')`);
        const { rows } = await pool.query<{ total: string; with_booked: string; same_day: string; before_ev: string; after_ev: string; blank: string }>(
          `SELECT count(*)::text total,
                  count(*) FILTER (WHERE booked_on IS NOT NULL)::text with_booked,
                  count(*) FILTER (WHERE booked_on = date)::text same_day,
                  count(*) FILTER (WHERE booked_on < date)::text before_ev,
                  count(*) FILTER (WHERE booked_on > date)::text after_ev,
                  count(*) FILTER (WHERE booked_on IS NULL)::text blank
             FROM finance_receipts`);
        const r = rows[0];
        console.log(`[bookdate-stats] total=${r.total} | withBookingDate=${r.with_booked} | SAME day (booking=event)=${r.same_day} | booked BEFORE event=${r.before_ev} | booked AFTER event=${r.after_ev} | blank=${r.blank}`);
      } catch (e) { console.error('[bookdate-stats] failed:', (e as Error).message); }
    })();
  }

  // One-shot: a booking can't happen AFTER its event — cap every such receipt's
  // booking date at the event date (owner's choice). QB_CAP_AFTER=true, then unset.
  if (String(process.env.QB_CAP_AFTER ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        const res = await pool.query(`UPDATE finance_receipts SET booked_on = date WHERE booked_on IS NOT NULL AND booked_on > date`);
        const { rows } = await pool.query<{ same: string; before: string; after: string; blank: string; total: string }>(
          `SELECT count(*) FILTER (WHERE booked_on = date)::text same,
                  count(*) FILTER (WHERE booked_on < date)::text before,
                  count(*) FILTER (WHERE booked_on > date)::text after,
                  count(*) FILTER (WHERE booked_on IS NULL)::text blank,
                  count(*)::text total FROM finance_receipts`);
        const r = rows[0];
        console.log(`[cap-after] capped ${res.rowCount} receipt(s) to event date. Now: total=${r.total} same=${r.same} before=${r.before} after=${r.after} blank=${r.blank}`);
      } catch (e) { console.error('[cap-after] failed:', (e as Error).message); }
    })();
  }

  // One-shot: email a month's finance report NOW with the current (booking-date)
  // calculation. Set SEND_FINANCE_REPORT=YYYY-MM for one deploy, then unset.
  if (/^\d{4}-\d{2}$/.test(String(process.env.SEND_FINANCE_REPORT ?? ''))) {
    (async () => {
      try {
        const month = String(process.env.SEND_FINANCE_REPORT);
        if (!(await claimOneShot(`oneshot:SEND_FINANCE_REPORT:${month}`))) return;
        const { sendReport } = await import('./domain/financeReport.js');
        const r = await sendReport(month);
        console.log(`[finance-report] ${month} → recipients=${r.recipients} sent=${r.sent}`);
      } catch (e) { console.error('[finance-report] send failed:', (e as Error).message); }
    })();
  }

  // One-shot: owner's final call (2026-10-05) — revert EVERY existing receipt's
  // booking date back to its event date, so the historical accounts match the
  // old baseline exactly and nothing crosses a month. The "new method" (stamp the
  // real booking day) then only applies going FORWARD, to bookings captured from
  // now on for the new 2026 financial year. FULL_RESET_EVENTDATE=true for one
  // deploy, then unset.
  if (String(process.env.FULL_RESET_EVENTDATE ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        if (!(await claimOneShot('oneshot:FULL_RESET_EVENTDATE:true'))) return;
        const { pool } = await import('./db/pool.js');
        const r = await pool.query(
          `UPDATE finance_receipts SET booked_on = date
            WHERE booked_on IS DISTINCT FROM date`);
        console.log(`[full-reset] reset ${r.rowCount} receipt(s): booked_on = event date (all receipts)`);
        const chk = await pool.query<{ mismatch: string; total: string }>(
          `SELECT COUNT(*) FILTER (WHERE booked_on IS DISTINCT FROM date)::text mismatch,
                  COUNT(*)::text total FROM finance_receipts`);
        console.log(`[full-reset] verify: ${chk.rows[0]?.mismatch} still differ out of ${chk.rows[0]?.total} total`);
        console.log('[full-reset] END');
      } catch (e) { console.error('[full-reset] failed:', (e as Error).message); }
    })();
  }

  // One-shot: apply the owner's confirmed September 2026 booking dates (returned
  // 2026-10-07; EV-2026-0215 left blank — still unknown). Also dumps that blank
  // one's customer email so she can identify her. APPLY_SEPT_BOOKDATES=true.
  if (String(process.env.APPLY_SEPT_BOOKDATES ?? '').toLowerCase() === 'true') {
    (async () => {
      const PAIRS: Array<[string, string]> = [
        ['1746', '2026-09-24'], ['EV-2026-0203', '2026-08-27'], ['EV-2026-0206', '2026-09-04'],
        ['EV-2026-0210', '2026-09-05'], ['EV-2026-0211', '2026-09-06'], ['EV-2026-0254', '2026-09-07'],
        ['EV-2026-0257', '2026-09-09'], ['EV-2026-0260', '2026-09-16'], ['EV-2026-0263', '2026-09-20'],
        ['EV-2026-0269', '2026-09-24'],
      ];
      try {
        if (!(await claimOneShot('oneshot:APPLY_SEPT_BOOKDATES:true'))) return;
        const { pool } = await import('./db/pool.js');
        let ok = 0; const misses: string[] = [];
        for (const [ref, d] of PAIRS) {
          const q = ref.startsWith('EV-')
            ? { sql: `UPDATE finance_receipts SET booked_on = $2::date WHERE event_id = $1 OR order_id = (SELECT order_id FROM events WHERE id = $1)`, p: [ref, d] }
            : { sql: `UPDATE finance_receipts SET booked_on = $2::date WHERE number = $1`, p: [ref, d] };
          const r = await pool.query(q.sql, q.p);
          if (r.rowCount) ok++; else misses.push(ref);
          console.log(`[sept-bookdates] ${ref} → ${d} (${r.rowCount} row)`);
        }
        console.log(`[sept-bookdates] done: ${ok}/${PAIRS.length} applied${misses.length ? `; NO MATCH: ${misses.join(', ')}` : ''}`);
        // The still-blank one — show her email/phone so the owner can identify her.
        const m = await pool.query<{ name: string; email: string | null; phone: string | null; ev: string }>(
          `SELECT c.name, c.email, c.phone, to_char(e.event_date,'YYYY-MM-DD') ev
             FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.id = 'EV-2026-0215'`);
        const row = m.rows[0];
        if (row) console.log(`[sept-bookdates] EV-2026-0215 = ${row.name} | email=${row.email ?? '—'} | phone=${row.phone ?? '—'} | event ${row.ev}`);
        else console.log('[sept-bookdates] EV-2026-0215 not found');
        console.log('[sept-bookdates] END');
      } catch (e) { console.error('[sept-bookdates] failed:', (e as Error).message); }
    })();
  }

  // One-shot: fix EV-2026-0215 — rename the customer to "Maryam Albloshi" (shows
  // on the event's "Booked by" + the receipt) and set her booking date to 1 Sep
  // (owner 2026-10-07). FIX_MARYAM_0215=true.
  if (String(process.env.FIX_MARYAM_0215 ?? '').toLowerCase() === 'true') {
    (async () => {
      const EVID = 'EV-2026-0215', NAME = 'Maryam Albloshi', BOOKED = '2026-09-01';
      try {
        if (!(await claimOneShot('oneshot:FIX_MARYAM_0215:true'))) return;
        const { pool } = await import('./db/pool.js');
        const ev = await pool.query<{ cid: string; oid: string }>(
          `SELECT customer_id cid, order_id oid FROM events WHERE id = $1`, [EVID]);
        const row = ev.rows[0];
        if (!row) { console.log(`[fix-maryam] ${EVID} not found`); console.log('[fix-maryam] END'); return; }
        const u1 = await pool.query(`UPDATE customers SET name = $2 WHERE id = $1`, [row.cid, NAME]);
        const u2 = await pool.query(
          `UPDATE finance_receipts SET customer_name = $2, booked_on = $3::date
            WHERE event_id = $1 OR order_id = $4`, [EVID, NAME, BOOKED, row.oid]);
        console.log(`[fix-maryam] ${EVID} → "${NAME}", booked ${BOOKED}; customers=${u1.rowCount}, receipts=${u2.rowCount}`);
        console.log('[fix-maryam] END');
      } catch (e) { console.error('[fix-maryam] failed:', (e as Error).message); }
    })();
  }

  // One-shot: set Aisha Ali Alqubaisi (EV-2026-0204) booking date = 28 Aug, and
  // dump Salama (#1721) email/phone so the owner can identify her. AUG_FIX=true.
  if (String(process.env.AUG_FIX ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        if (!(await claimOneShot('oneshot:AUG_FIX:true'))) return;
        const { pool } = await import('./db/pool.js');
        const a = await pool.query(
          `UPDATE finance_receipts SET booked_on = '2026-08-28'::date
            WHERE event_id = 'EV-2026-0204' OR order_id = (SELECT order_id FROM events WHERE id = 'EV-2026-0204')`);
        console.log(`[aug-fix] Aisha EV-2026-0204 → 2026-08-28 (${a.rowCount} row)`);
        const s = await pool.query<{ nm: string; cid: string | null; email: string | null; phone: string | null; alt: string | null }>(
          `SELECT r.customer_name nm, r.customer_id::text cid, hc.email, hc.phone, hc.phone_alt alt
             FROM finance_receipts r LEFT JOIN historical_customers hc ON hc.id = r.customer_id
            WHERE r.number = '1721'`);
        const row = s.rows[0];
        if (row) console.log(`[aug-fix] #1721 = ${row.nm} | cid=${row.cid ?? '—'} | email=${row.email ?? '—'} | phone=${row.phone ?? row.alt ?? '—'}`);
        else console.log('[aug-fix] #1721 not found');
        console.log('[aug-fix] END');
      } catch (e) { console.error('[aug-fix] failed:', (e as Error).message); }
    })();
  }

  // One-shot (reusable, idempotent): reserve equipment for upcoming parties that hold
  // none (e.g. manual receipts for the Eventana Exclusive Package, which reserved
  // nothing before). RESERVE_BACKFILL=true; same as POST /api/team/reserve-backfill.
  if (process.env.RESERVE_BACKFILL === 'true') {
    (async () => {
      try {
        const { backfillUpcomingReservations } = await import('./domain/manualReserve.js');
        const r = await backfillUpcomingReservations();
        console.log(`[reserve-backfill] checked ${r.checked} upcoming event(s) with no equipment held`);
        for (const x of r.results) console.log(`[reserve-backfill] ${x.event}: reserved ${x.reserved.length}${x.clashes.length ? `, clashes: ${x.clashes.join(', ')}` : ''}${x.error ? `, error: ${x.error}` : ''}`);
      } catch (e) { console.error('[reserve-backfill] failed:', (e as Error).message); }
    })();
  }

  // One-shot (reusable): rename exact label(s) to "Eventana Exclusive Package"
  // everywhere — finance_receipts line_items (key 'name'), event_services.label,
  // services.name, historical_orders.product. UNIFY_EXCL="label1;label2;…".
  if (process.env.UNIFY_EXCL) {
    (async () => {
      const raw = String(process.env.UNIFY_EXCL).trim();
      // Full owner-confirmed package-name unification map (2026-10-07). Each old
      // label → the canonical package name, across receipts/events/services/history.
      const MAP: Array<[string, string]> = raw.toUpperCase() === 'MAP' ? [
        ['New Golden Package', 'Golden Birthday Package'],
        ['Golden Kids Package', 'Golden Birthday Package'],
        ['New Silver Package', 'Silver Birthday Package'],
        ['Silver Kids Package', 'Silver Birthday Package'],
        ['New Bronze Package', 'Bronze Birthday Package'],
        ['Bronze Kids Package', 'Bronze Birthday Package'],
        ['New  Bronze Pakage', 'Bronze Birthday Package'],
        ['Summer Package', 'Summer Birthday Package'],
        ['Summer Party', 'Summer Birthday Package'],
        ['3500 Offer', 'Eventana Exclusive Package'],
        ['3499 Offer', 'Eventana Exclusive Package'],
        ['Carnival Offer', 'Eventana Exclusive Package'],
        ['Carnaval Offer', 'Eventana Exclusive Package'],
        ['Marwa Rateb Package', 'Eventana Exclusive Package'],
        ['Marwa Rateb Pakage', 'Eventana Exclusive Package'],
      ] : raw.split(';').map((s) => s.trim()).filter(Boolean).map((from) => [from, 'Eventana Exclusive Package'] as [string, string]);
      try {
        const { pool } = await import('./db/pool.js');
        for (const [from, N] of MAP) {
          const u1 = await pool.query(`UPDATE services SET name=$2 WHERE name ILIKE $1`, [from, N]);
          const u2 = await pool.query(
            `UPDATE finance_receipts SET line_items = (
                SELECT jsonb_agg(CASE WHEN li->>'name' ILIKE $1 THEN jsonb_set(li,'{name}',to_jsonb($2::text)) ELSE li END)
                  FROM jsonb_array_elements(line_items) li)
              WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(line_items) li WHERE li->>'name' ILIKE $1)`, [from, N]);
          const u3 = await pool.query(`UPDATE event_services SET label=$2 WHERE label ILIKE $1`, [from, N]);
          const u4 = await pool.query(`UPDATE historical_orders SET product=$2 WHERE product ILIKE $1`, [from, N]);
          console.log(`[unify-excl] "${from}" → "${N}": services=${u1.rowCount}, receipts=${u2.rowCount}, event_services=${u3.rowCount}, historical=${u4.rowCount}`);
        }
        if (raw.toUpperCase() === 'MAP') {
          const p = await pool.query(`UPDATE packages SET name='Summer Birthday Package' WHERE id='summer'`);
          console.log(`[unify-excl] packages row summer → Summer Birthday Package (${p.rowCount})`);
        }
        // After unifying, list ALL remaining offer/package-ish labels so the owner
        // can spot any other Exclusive variant still to merge.
        const rc = (await pool.query<{ nm: string; n: string }>(
          `SELECT li->>'name' nm, count(*)::text n FROM finance_receipts, jsonb_array_elements(line_items) li
            WHERE li->>'name' ILIKE '%offer%' OR li->>'name' ILIKE '%package%'
            GROUP BY 1 ORDER BY 2 DESC`)).rows;
        console.log(`[unify-excl] remaining receipt offer/package labels: ${rc.length}`);
        for (const r of rc) console.log(`[unify-excl] RCPT "${r.nm}" ×${r.n}`);
        const ho = (await pool.query<{ p: string; n: string }>(
          `SELECT product p, count(*)::text n FROM historical_orders
            WHERE product ILIKE '%offer%' OR product ILIKE '%package%' GROUP BY 1 ORDER BY 2 DESC`)).rows;
        console.log(`[unify-excl] remaining historical offer/package products: ${ho.length}`);
        for (const r of ho) console.log(`[unify-excl] HIST "${r.p}" ×${r.n}`);
        console.log('[unify-excl] END');
      } catch (e) { console.error('[unify-excl] failed:', (e as Error).message); }
    })();
  }

  // One-shot: scan EVERYWHERE the "3499 Offer" / "Carnival/Carnaval Offer" package
  // appears — services.name, receipt line_items (key is 'name'), event_services.label
  // — so we rename them all to "Eventana Exclusive Package". SCAN_EXCL=true (list);
  // SCAN_EXCL=apply also renames all matches.
  if (process.env.SCAN_EXCL) {
    (async () => {
      const apply = String(process.env.SCAN_EXCL).toLowerCase() === 'apply';
      try {
        const { pool } = await import('./db/pool.js');
        const sv = (await pool.query<{ id: string; name: string; price: string }>(
          `SELECT id, name, (price_fils/100)::text price FROM services
            WHERE name ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%'])`)).rows;
        console.log(`[scan-excl] services: ${sv.length}`);
        for (const s of sv) console.log(`[scan-excl] SVC ${s.id} | "${s.name}" | AED ${s.price}`);
        const rc = (await pool.query<{ nm: string; n: string }>(
          `SELECT li->>'name' nm, count(*)::text n
             FROM finance_receipts, jsonb_array_elements(line_items) li
            WHERE li->>'name' ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%'])
            GROUP BY 1 ORDER BY 2 DESC`)).rows;
        console.log(`[scan-excl] receipt line-item names: ${rc.length}`);
        for (const r of rc) console.log(`[scan-excl] RCPT "${r.nm}" ×${r.n}`);
        const es = (await pool.query<{ label: string; n: string }>(
          `SELECT label, count(*)::text n FROM event_services
            WHERE label ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%']) GROUP BY 1 ORDER BY 2 DESC`)).rows;
        console.log(`[scan-excl] event_services labels: ${es.length}`);
        for (const r of es) console.log(`[scan-excl] EVSVC "${r.label}" ×${r.n}`);
        if (apply) {
          const N = 'Eventana Exclusive Package';
          const u1 = await pool.query(`UPDATE services SET name=$1 WHERE name ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%'])`, [N]);
          const u2 = await pool.query(
            `UPDATE finance_receipts SET line_items = (
                SELECT jsonb_agg(CASE WHEN li->>'name' ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%'])
                                      THEN jsonb_set(li,'{name}',to_jsonb($1::text)) ELSE li END)
                  FROM jsonb_array_elements(line_items) li)
              WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(line_items) li
                             WHERE li->>'name' ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%']))`, [N]);
          const u3 = await pool.query(`UPDATE event_services SET label=$1 WHERE label ILIKE ANY (ARRAY['%3499%','%carnaval%','%carnival%'])`, [N]);
          console.log(`[scan-excl] APPLIED: services=${u1.rowCount}, receipts=${u2.rowCount}, event_services=${u3.rowCount}`);
        }
        console.log('[scan-excl] END');
      } catch (e) { console.error('[scan-excl] failed:', (e as Error).message); }
    })();
  }

  // One-shot: rename the existing "Carnival Offer" service (= 3499 Offer / Carnaval
  // Package, AED 3500) to "Eventana Exclusive Package", and remove the duplicate
  // 'exclusive' packages row I mistakenly created. EXCLUSIVE_RENAME=true.
  if (String(process.env.EXCLUSIVE_RENAME ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        await pool.query(`DELETE FROM package_items WHERE package_id='exclusive'`);
        const d = await pool.query(`DELETE FROM packages WHERE id='exclusive'`);
        console.log(`[excl-rename] removed duplicate 'exclusive' package row (${d.rowCount})`);
        const u = await pool.query(
          `UPDATE services SET name='Eventana Exclusive Package' WHERE id='carnival-offer-c6p1'`);
        console.log(`[excl-rename] "Carnival Offer" → "Eventana Exclusive Package" (${u.rowCount} row)`);
        console.log('[excl-rename] END');
      } catch (e) { console.error('[excl-rename] failed:', (e as Error).message); }
    })();
  }

  // One-shot: find the EXISTING ~3500 package (Marsha's "Carnaval"/Exclusive) so we
  // can RENAME it rather than add a duplicate, and remove the duplicate 'exclusive'
  // row I mistakenly created. FIND_PKG=true (lists only); FIND_PKG=delete-dup also
  // removes the 'exclusive' id I added.
  if (process.env.FIND_PKG) {
    (async () => {
      const mode = String(process.env.FIND_PKG).toLowerCase();
      try {
        const { pool } = await import('./db/pool.js');
        const pk = (await pool.query<{ id: string; name: string; price: string; active: boolean }>(
          `SELECT id, name, (price_fils/100)::text price, active FROM packages ORDER BY price_fils DESC`)).rows;
        console.log(`[find-pkg] packages table: ${pk.length}`);
        for (const p of pk) console.log(`[find-pkg] PKG id=${p.id} | "${p.name}" | AED ${p.price} | active=${p.active}`);
        const sv = (await pool.query<{ id: string; name: string; price: string; active: boolean }>(
          `SELECT id, name, (price_fils/100)::text price, active FROM services
            WHERE name ILIKE ANY (ARRAY['%carnaval%','%carnival%','%exclusive%','%ultra%','%package%','%باقة%'])
               OR price_fils BETWEEN 340000 AND 360000
            ORDER BY price_fils DESC`)).rows;
        console.log(`[find-pkg] candidate services: ${sv.length}`);
        for (const s of sv) console.log(`[find-pkg] SVC id=${s.id} | "${s.name}" | AED ${s.price} | active=${s.active}`);
        if (mode === 'delete-dup') {
          await pool.query(`DELETE FROM package_items WHERE package_id='exclusive'`);
          const d = await pool.query(`DELETE FROM packages WHERE id='exclusive'`);
          console.log(`[find-pkg] removed duplicate 'exclusive' packages row (${d.rowCount})`);
        }
        console.log('[find-pkg] END');
      } catch (e) { console.error('[find-pkg] failed:', (e as Error).message); }
    })();
  }

  // One-shot: rename the 5 packages in the packages table (catalogue.ts holds the
  // same names for the item sync) + dump the distinct package-ish labels used in
  // old receipts' line_items, so we can plan the old-receipt name unification.
  // RENAME_PACKAGES=true.
  if (String(process.env.RENAME_PACKAGES ?? '').toLowerCase() === 'true') {
    (async () => {
      const MAP: Array<[string, string]> = [
        ['golden', 'Golden Birthday Package'], ['silver', 'Silver Birthday Package'],
        ['bronze', 'Bronze Birthday Package'], ['spa', 'Spa Birthday Package'],
        ['movie', 'Movie Night Package'],
      ];
      try {
        const { pool } = await import('./db/pool.js');
        for (const [id, name] of MAP) {
          const r = await pool.query(`UPDATE packages SET name = $2 WHERE id = $1`, [id, name]);
          console.log(`[rename-pkg] ${id} → "${name}" (${r.rowCount} row)`);
        }
        const labels = (await pool.query<{ label: string; n: string }>(
          `SELECT li->>'label' label, count(*)::text n
             FROM finance_receipts, jsonb_array_elements(line_items) li
            WHERE li->>'label' ILIKE ANY (ARRAY['%birthday%','%spa%','%movie%','%summer%','%carnaval%','%carnival%','%exclusive%','%package%'])
            GROUP BY 1 ORDER BY 2 DESC`)).rows;
        console.log(`[rename-pkg] package-ish labels in old receipts: ${labels.length}`);
        for (const l of labels) console.log(`[rename-pkg] "${l.label}" ×${l.n}`);
        console.log('[rename-pkg] END');
      } catch (e) { console.error('[rename-pkg] failed:', (e as Error).message); }
    })();
  }

  // One-shot: Dindo's leave (4–30 Sep + 2–6 Oct 2026) + pay him as a PART-TIME
  // balloon artist (AED 350) for the 3 events he worked during that leave
  // (4/12/26 Sep). DINDO_FIX=true.
  if (String(process.env.DINDO_FIX ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        if (!(await claimOneShot('oneshot:DINDO_FIX:true'))) return;
        const { pool } = await import('./db/pool.js');
        await pool.query(
          `DELETE FROM staff_days_off WHERE member_id='tm-dindo'
             AND ((start_date='2026-09-04' AND end_date='2026-09-30')
               OR (start_date='2026-10-02' AND end_date='2026-10-06'))`);
        await pool.query(
          `INSERT INTO staff_days_off (member_id, start_date, end_date, reason, status) VALUES
             ('tm-dindo','2026-09-04','2026-09-30','Annual leave','approved'),
             ('tm-dindo','2026-10-02','2026-10-06','Annual leave','approved')`);
        console.log('[dindo-fix] leave set: 4–30 Sep + 2–6 Oct');
        for (const ev of ['EV-2026-0205', 'EV-2026-0203', 'EV-2026-0211']) {
          const r = await pool.query(
            `UPDATE event_staff SET part_time_name='Dindo', assignee_id=NULL, status='confirmed'
              WHERE event_id=$1 AND role='balloon_artist'`, [ev]);
          console.log(`[dindo-fix] ${ev} balloon_artist → part-time Dindo (${r.rowCount} row)`);
        }
        console.log('[dindo-fix] END');
      } catch (e) { console.error('[dindo-fix] failed:', (e as Error).message); }
    })();
  }

  // One-shot (reusable): set booking date(s) for specific receipts. Format:
  // SET_BOOKED="<ref>=<YYYY-MM-DD>;<ref>=<YYYY-MM-DD>" where ref is an EV id or a
  // receipt number. Matches by event_id/order_id for EV ids, by number otherwise.
  if (process.env.SET_BOOKED) {
    (async () => {
      try {
        if (!(await claimOneShot(`oneshot:SET_BOOKED:${String(process.env.SET_BOOKED).trim()}`))) return;
        const { pool } = await import('./db/pool.js');
        const pairs = String(process.env.SET_BOOKED).split(';').map((s) => s.trim()).filter(Boolean);
        for (const p of pairs) {
          const [ref, date] = p.split('=').map((x) => x.trim());
          if (!ref || !date) { console.log(`[set-booked] skip "${p}"`); continue; }
          const q = ref.startsWith('EV-')
            ? { sql: `UPDATE finance_receipts SET booked_on = $2::date WHERE event_id = $1 OR order_id = (SELECT order_id FROM events WHERE id = $1)`, v: [ref, date] }
            : { sql: `UPDATE finance_receipts SET booked_on = $2::date WHERE number = $1`, v: [ref, date] };
          const r = await pool.query(q.sql, q.v);
          console.log(`[set-booked] ${ref} → ${date} (${r.rowCount} row)`);
        }
        console.log('[set-booked] END');
      } catch (e) { console.error('[set-booked] failed:', (e as Error).message); }
    })();
  }

  // One-shot: apply the owner's confirmed real booking dates for the 21 manually-
  // entered Oct–Dec 2026 events (she returned these 2026-10-06). Matches the
  // receipt by event_id OR the event's order_id. APPLY_OWNER_BOOKDATES=true.
  if (String(process.env.APPLY_OWNER_BOOKDATES ?? '').toLowerCase() === 'true') {
    (async () => {
      const PAIRS: Array<[string, string]> = [
        ['EV-2026-0274', '2026-10-03'], ['EV-2026-0282', '2026-10-05'], ['EV-2026-0278', '2026-10-05'],
        ['EV-2026-0275', '2026-10-05'], ['EV-2026-0277', '2026-10-03'], ['EV-2026-0281', '2026-10-05'],
        ['EV-2026-0279', '2026-10-05'], ['EV-2026-0280', '2026-10-05'], ['EV-2026-0276', '2026-10-05'],
        ['EV-2026-0255', '2026-09-07'], ['EV-2026-0256', '2026-09-08'], ['EV-2026-0258', '2026-09-10'],
        ['EV-2026-0259', '2026-09-15'], ['EV-2026-0262', '2026-09-16'], ['EV-2026-0261', '2026-09-16'],
        ['EV-2026-0264', '2026-09-21'], ['EV-2026-0265', '2026-09-21'], ['EV-2026-0272', '2026-09-28'],
        ['EV-2026-0271', '2026-09-28'], ['EV-2026-0273', '2026-10-02'], ['EV-2026-0207', '2026-09-04'],
      ];
      try {
        if (!(await claimOneShot('oneshot:APPLY_OWNER_BOOKDATES:true'))) return;
        const { pool } = await import('./db/pool.js');
        let ok = 0; const misses: string[] = [];
        for (const [evid, d] of PAIRS) {
          const r = await pool.query(
            `UPDATE finance_receipts SET booked_on = $2::date
              WHERE event_id = $1 OR order_id = (SELECT order_id FROM events WHERE id = $1)`,
            [evid, d]);
          if (r.rowCount) ok++; else misses.push(evid);
          console.log(`[owner-bookdates] ${evid} → ${d} (${r.rowCount} row)`);
        }
        console.log(`[owner-bookdates] done: ${ok}/${PAIRS.length} applied${misses.length ? `; NO MATCH: ${misses.join(', ')}` : ''}`);
        console.log('[owner-bookdates] END');
      } catch (e) { console.error('[owner-bookdates] failed:', (e as Error).message); }
    })();
  }

  // One-shot: review (and optionally apply) the REAL booking date for every
  // Oct–Dec 2026 event — owner's plan (2026-10-06) to switch financial reports to
  // booking date from 1 Oct. Best source per row: QuickBooks entry date (QB), the
  // online-checkout timestamp (app/shop), or the typed date (dashboard/manual =
  // needs owner confirmation). REVIEW_SEASON_BOOKDATES=preview|apply.
  if (process.env.REVIEW_SEASON_BOOKDATES) {
    (async () => {
      const apply = String(process.env.REVIEW_SEASON_BOOKDATES).toLowerCase() === 'apply';
      // Default range = Oct–Dec 2026; override with REVIEW_FROM / REVIEW_TO (ISO).
      const from = String(process.env.REVIEW_FROM ?? '2026-10-01');
      const to = String(process.env.REVIEW_TO ?? '2027-01-01');
      try {
        const { pool } = await import('./db/pool.js');
        let qbMap = new Map<string, string>();
        try {
          const { fetchDocEntryDates } = await import('./domain/quickbooks.js');
          qbMap = await fetchDocEntryDates((m) => console.log(`[season-bk] ${m}`));
        } catch (e) { console.log(`[season-bk] QB entry dates unavailable: ${(e as Error).message}`); }
        const rows = (await pool.query<{ number: string; name: string; src: string | null; ev: string; booked: string | null; made: string | null; evid: string | null }>(
          `SELECT r.number, r.customer_name name, r.source src,
                  to_char(r.date,'YYYY-MM-DD') ev,
                  to_char(r.booked_on,'YYYY-MM-DD') booked,
                  to_char(r.created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD') made,
                  e.id evid
             FROM finance_receipts r
             LEFT JOIN events e ON e.id = r.event_id
            WHERE r.date >= $1::date AND r.date < $2::date
            ORDER BY r.date`, [from, to])).rows;
        console.log(`[season-bk] ${apply ? 'APPLY' : 'PREVIEW'} — ${rows.length} receipt(s) in [${from}, ${to})`);
        const online = new Set(['app', 'shop', 'webhook', 'online', 'customer', 'checkout']);
        let applied = 0; const confirm: string[] = [];
        for (const r of rows) {
          const src = String(r.src ?? '').toLowerCase();
          let computed: string | null = null; let how = '';
          if (src === 'quickbooks') {
            computed = qbMap.get(String(r.number).trim()) ?? null;
            how = computed ? 'QB-entry' : 'UNKNOWN(needs owner)';
          } else if (online.has(src)) {
            computed = r.made; how = 'online-checkout';
          } else {
            computed = r.made; how = 'TYPED(confirm?)';
          }
          const reliable = how === 'QB-entry' || how === 'online-checkout';
          console.log(`[season-bk] ${r.evid ?? ('#'+r.number)} | ${r.name} | event ${r.ev} | src=${src || '—'} | nowBooked=${r.booked ?? '—'} | computed=${computed ?? '—'} | ${how}`);
          if (!reliable) confirm.push(`${r.evid ?? ('#'+r.number)} (${r.name}): event ${r.ev}, best-guess ${computed ?? '—'}`);
          // Only auto-write RELIABLE dates (QuickBooks entry / online checkout).
          // Typed dashboard/manual guesses wait for the owner's real dates.
          if (apply && computed && reliable) {
            await pool.query(`UPDATE finance_receipts SET booked_on = $2::date WHERE number = $1`, [r.number, computed]);
            applied++;
          }
        }
        console.log(`[season-bk] ${apply ? `applied booked_on to ${applied} receipt(s)` : 'preview only, no writes'}`);
        console.log(`[season-bk] NEEDS OWNER CONFIRMATION (${confirm.length}): typed/unknown booking dates`);
        for (const c of confirm) console.log(`[season-bk] CONFIRM ${c}`);
        console.log('[season-bk] END');
      } catch (e) { console.error('[season-bk] failed:', (e as Error).message); }
    })();
  }

  // One-shot: correct an event booked under the wrong customer. Renames that
  // event's customer row (name + phone) and updates the matching receipt's
  // denormalised name, so the event, its title and the WhatsApp/feedback number
  // all point to the real person. SAFE ONLY for a one-off customer row (confirm
  // with DIAG_EVENT first that it owns just this one event). The event title
  // (e.g. "<name>'s Adult Birthday") derives from the customer, so it follows.
  // FIX_EVENT_ID=<EV-id> FIX_EVENT_NAME=<correct name> FIX_EVENT_PHONE=<+9715…>.
  if (process.env.FIX_EVENT_ID && process.env.FIX_EVENT_NAME) {
    (async () => {
      const evId = String(process.env.FIX_EVENT_ID).trim();
      const name = String(process.env.FIX_EVENT_NAME).trim();
      const phone = String(process.env.FIX_EVENT_PHONE ?? '').replace(/[^\d+]/g, '');
      // Explicit OLD name for the receipt fallback — needed because the customer
      // row may already be renamed from a previous run, so reading its current
      // name wouldn't match the still-old receipt. FIX_EVENT_OLD=<old name>.
      const oldName = String(process.env.FIX_EVENT_OLD ?? '').trim();
      try {
        const { pool } = await import('./db/pool.js');
        const ev = await pool.query<{ customer_id: string; order_id: string; old: string }>(
          `SELECT e.customer_id, e.order_id, c.name old
             FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.id = $1`, [evId]);
        const row = ev.rows[0];
        if (!row) { console.log(`[fix-event] ${evId} not found`); console.log('[fix-event] END'); return; }
        // Guard: refuse if this customer row owns more than this one event (a
        // rename would then corrupt someone else's booking) — repoint by hand.
        const n = await pool.query<{ c: string }>(`SELECT count(*)::text c FROM events WHERE customer_id = $1`, [row.customer_id]);
        if (Number(n.rows[0]?.c ?? 0) > 1) {
          console.log(`[fix-event] ABORT: customer ${row.customer_id} owns ${n.rows[0]?.c} events — not a one-off, repoint manually`);
          console.log('[fix-event] END'); return;
        }
        const u1 = await pool.query(
          `UPDATE customers SET name = $2${phone ? ', phone = $3' : ''} WHERE id = $1`,
          phone ? [row.customer_id, name, phone] : [row.customer_id, name]);
        let u2 = await pool.query(`UPDATE finance_receipts SET customer_name = $2 WHERE order_id = $1`, [row.order_id, name]);
        // Some receipts aren't keyed by this event's order_id (imported/converted
        // rows carry no/other order_id). Fall back to the OLD name — safe here only
        // because DIAG confirmed exactly one receipt under it.
        const fallbackName = oldName || row.old;
        if (!u2.rowCount && fallbackName) {
          u2 = await pool.query(`UPDATE finance_receipts SET customer_name = $2 WHERE customer_name ILIKE $1`, [fallbackName, name]);
          console.log(`[fix-event] receipt not linked by order_id — matched by old name "${fallbackName}" instead`);
        }
        console.log(`[fix-event] ${evId}: customer "${row.old}" → "${name}"${phone ? ` (phone ${phone})` : ''}; customers updated=${u1.rowCount}, receipts updated=${u2.rowCount}`);
        console.log('[fix-event] END');
      } catch (e) { console.error('[fix-event] failed:', (e as Error).message); }
    })();
  }

  // One-shot: re-plan every upcoming, non-cancelled event under the CURRENT
  // staffing mode. With the mode defaulting to 'manual', this opens the slots on
  // events that were auto-staffed before, so the whole upcoming calendar switches
  // to owner/Marsha hand-picking. Confirmed part-timers are preserved.
  // REPLAN_UPCOMING=true for one deploy, then unset.
  if (String(process.env.REPLAN_UPCOMING ?? '').toLowerCase() === 'true') {
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        const { assignStaffForEvent, getStaffingMode } = await import('./domain/staffing.js');
        const mode = await getStaffingMode();
        const { rows } = await pool.query<{ id: string }>(
          `SELECT id FROM events WHERE phase <> 'Cancelled' AND event_date >= CURRENT_DATE ORDER BY event_date`);
        let ok = 0;
        for (const r of rows) { try { await assignStaffForEvent(r.id); ok++; } catch { /* skip one */ } }
        console.log(`[replan-upcoming] mode=${mode} — re-planned ${ok}/${rows.length} upcoming event(s)`);
        console.log('[replan-upcoming] END');
      } catch (e) { console.error('[replan-upcoming] failed:', (e as Error).message); }
    })();
  }

  // One-shot: save a customer's phone (by email) and RE-ARM a specific
  // feedback_request WhatsApp that was marked handled only because there was no
  // number on file — so it re-sends on the next sweep, like every other
  // customer. FIX_FEEDBACK_EMAIL=<email> FIX_FEEDBACK_PHONE=<+9715…>
  // FIX_FEEDBACK_EVENT=<EV-id>. All three for one deploy, then unset.
  if (process.env.FIX_FEEDBACK_EMAIL && process.env.FIX_FEEDBACK_PHONE) {
    (async () => {
      const email = String(process.env.FIX_FEEDBACK_EMAIL).trim().toLowerCase();
      const phone = String(process.env.FIX_FEEDBACK_PHONE).replace(/[^\d+]/g, '');
      const evId = String(process.env.FIX_FEEDBACK_EVENT ?? '').trim();
      try {
        if (!(await claimOneShot(`oneshot:FIX_FEEDBACK:${email}:${phone}:${evId}`))) return;
        const { pool } = await import('./db/pool.js');
        const c = await pool.query(`UPDATE customers SET phone = $2 WHERE lower(email) = $1 RETURNING id, name`, [email, phone]);
        console.log(`[fix-feedback] set phone on ${c.rowCount} customer(s) for ${email} → ${phone}`);
        const h = await pool.query(`UPDATE historical_customers SET phone = $2 WHERE lower(email) = $1 AND (phone IS NULL OR phone = '')`, [email, phone]).catch(() => ({ rowCount: 0 }));
        if (h.rowCount) console.log(`[fix-feedback] also set phone on ${h.rowCount} historical_customers row(s)`);
        if (evId) {
          // Re-arm the WhatsApp ONLY (email already went out: sent_at stays set, so
          // the email sweep won't re-send). The WhatsApp sweep picks whatsapp_sent_at
          // IS NULL and now has a valid number to send to.
          const n = await pool.query(
            `UPDATE notifications SET whatsapp_sent_at = NULL
              WHERE event_id = $1 AND template = 'feedback_request' AND cancelled_at IS NULL
              RETURNING id`, [evId]);
          console.log(`[fix-feedback] re-armed feedback WhatsApp on ${n.rowCount} row(s) for ${evId} (sends next sweep, 10:00–20:00 Dubai)`);
        }
        console.log('[fix-feedback] END');
      } catch (e) { console.error('[fix-feedback] failed:', (e as Error).message); }
    })();
  }

  // One-shot (env-gated) UNDO of a mistaken manual refund: cancel the unsent
  // customer email/WhatsApp for that order AND reverse the recorded refund
  // (receipt, points, order status). Set UNDO_REFUND_ORDER=<order id> for one
  // deploy, then unset it.
  if (process.env.UNDO_REFUND_ORDER) {
    (async () => {
      const oid = String(process.env.UNDO_REFUND_ORDER);
      try {
        if (!(await claimOneShot(`oneshot:UNDO_REFUND_ORDER:${oid}`))) return;
        const { pool } = await import('./db/pool.js');
        const canc = await pool.query(
          `UPDATE notifications SET cancelled_at = now()
            WHERE template = 'refund_processed' AND sent_at IS NULL AND cancelled_at IS NULL
              AND payload->>'orderId' = $1 RETURNING id`, [oid]);
        // Give back the loyalty points the refund had deducted, then drop those rows.
        const pts = await pool.query<{ customer_id: string; add_back: number }>(
          `SELECT customer_id, COALESCE(SUM(-points),0)::int AS add_back
             FROM loyalty_transactions
            WHERE order_id = $1 AND reason = 'Refund reversal' AND created_at > now() - interval '6 hours'
            GROUP BY customer_id`, [oid]);
        for (const r of pts.rows) {
          if (r.customer_id && r.add_back > 0) {
            await pool.query(`UPDATE customers SET loyalty_points = loyalty_points + $2 WHERE id = $1`, [r.customer_id, r.add_back]);
          }
        }
        await pool.query(`DELETE FROM loyalty_transactions WHERE order_id = $1 AND reason = 'Refund reversal' AND created_at > now() - interval '6 hours'`, [oid]);
        const del = await pool.query(`DELETE FROM refunds WHERE order_id = $1 AND created_at > now() - interval '6 hours' RETURNING id`, [oid]);
        // Rebuild the receipt's refund totals from whatever refunds remain.
        await pool.query(
          `UPDATE finance_receipts SET
              refunded_fils = COALESCE((SELECT SUM(amount_fils) FROM refunds WHERE order_id = $1), 0),
              refunded_items = COALESCE((SELECT jsonb_agg(jsonb_build_object('label', item_label, 'amountFils', amount_fils, 'reasonCategory', reason_category)) FROM refunds WHERE order_id = $1), '[]'::jsonb)
            WHERE order_id = $1`, [oid]);
        await pool.query(`UPDATE orders SET status = 'paid' WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM refunds WHERE order_id = $1)`, [oid]);
        console.log(`[undo-refund] ${oid}: cancelled ${canc.rowCount} pending emails, deleted ${del.rowCount} refund rows`);
      } catch (e) {
        console.error('[undo-refund] failed:', (e as Error).message);
      }
    })();
  }

  // One-shot (env-gated) RE-RECORD of a corrected partial refund, reusing the
  // tested record-only refund path (books + points + status), but WITHOUT the
  // customer email — the owner sends one clarification herself so the customer
  // isn't double-emailed. Set REDO_REFUND_ORDER=<id>, REDO_REFUND_FILS=<fils>,
  // optional REDO_REFUND_LABEL, for one deploy, then unset.
  if (process.env.REDO_REFUND_ORDER && process.env.REDO_REFUND_FILS) {
    (async () => {
      const oid = String(process.env.REDO_REFUND_ORDER);
      const fils = Math.round(Number(process.env.REDO_REFUND_FILS));
      const label = (process.env.REDO_REFUND_LABEL || 'Tables & Chairs').trim();
      try {
        if (!(await claimOneShot(`oneshot:REDO_REFUND_ORDER:${oid}:${fils}:${label}`))) return;
        const { pool } = await import('./db/pool.js');
        // Idempotency guard: skip if this exact refund was already recorded recently.
        const dup = await pool.query(
          `SELECT 1 FROM refunds WHERE order_id = $1 AND amount_fils = $2 AND created_at > now() - interval '45 minutes' LIMIT 1`,
          [oid, fils]);
        if ((dup.rowCount ?? 0) > 0) { console.log(`[redo-refund] ${oid}: ${fils} fils already recorded — skip`); return; }
        const { refundOrderMoney } = await import('./domain/refund.js');
        const r = await refundOrderMoney({
          orderId: oid, amountFils: fils, recordOnly: true,
          reasonCategory: 'other', itemLabel: label, createdBy: 'owner',
          reason: `Partial refund — ${label}`,
        });
        // Suppress the auto refund email this just queued; the owner messages the customer.
        const supp = await pool.query(
          `UPDATE notifications SET cancelled_at = now()
            WHERE template = 'refund_processed' AND sent_at IS NULL AND cancelled_at IS NULL
              AND payload->>'orderId' = $1 AND created_at > now() - interval '5 minutes' RETURNING id`, [oid]);
        console.log(`[redo-refund] ${oid}: ${JSON.stringify(r)}; suppressed ${supp.rowCount} auto email(s)`);
      } catch (e) {
        console.error('[redo-refund] failed:', (e as Error).message);
      }
    })();
  }

  // One-shot: reflect an already-recorded refund onto an IMPORTED sales receipt
  // that isn't linked to the refunded order (so the refund never attached to it).
  // Set REFLECT_RECEIPT=<number>:<fils>:<label>:<reason> for one deploy, then unset.
  // Display-only (net total + refunded item) — the money is already in the refunds
  // ledger, so this never double-counts cash. Self-guards: only acts if the receipt
  // currently shows no refund.
  if (process.env.REFLECT_RECEIPT && String(process.env.REFLECT_RECEIPT).toLowerCase() === 'all') {
    // RECONCILE ALL (owner 2026-10-07): set EVERY sales receipt's refunded total +
    // items to match the refunds ledger, resolving the receipt by order_id OR via
    // the event the order created (converted/imported orders have no receipt linked
    // by order_id). Idempotent SET (not +=): safe to run repeatedly, never double
    // counts, and only touches rows that are actually out of sync. This repairs
    // past refunds that reduced Cash on hand but never showed on the receipt.
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        const aed = (f: number) => (Number(f) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
        const res = await pool.query(
          `WITH agg AS (
             SELECT order_id, SUM(amount_fils)::bigint AS total,
                    jsonb_agg(jsonb_build_object(
                      'label', item_label, 'amountFils', amount_fils,
                      'reasonCategory', reason_category,
                      'at', to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ) ORDER BY created_at) AS items
               FROM refunds GROUP BY order_id
           )
           UPDATE finance_receipts fr
              SET refunded_fils = agg.total, refunded_items = agg.items
             FROM agg
            WHERE (fr.order_id = agg.order_id
                   OR fr.event_id IN (SELECT id FROM events WHERE order_id = agg.order_id))
              AND (COALESCE(fr.refunded_fils,0) <> agg.total
                   OR COALESCE(jsonb_array_length(fr.refunded_items),0) <> jsonb_array_length(agg.items))
            RETURNING fr.number, fr.refunded_fils, fr.total_fils`);
        console.log(`[reflect-all] reconciled ${res.rowCount} receipt(s) to the refunds ledger`);
        for (const r of res.rows as any[]) console.log(`[reflect-all]   EV-${r.number}: refunded ${aed(r.refunded_fils)}, net ${aed(Number(r.total_fils) - Number(r.refunded_fils))}`);
        const orphan = await pool.query(
          `SELECT DISTINCT rf.order_id, COALESCE(SUM(rf.amount_fils) OVER (PARTITION BY rf.order_id),0)::bigint AS amt
             FROM refunds rf
            WHERE NOT EXISTS (
              SELECT 1 FROM finance_receipts fr
               WHERE fr.order_id = rf.order_id
                  OR fr.event_id IN (SELECT id FROM events WHERE order_id = rf.order_id))`);
        console.log(`[reflect-all] orders with refunds but NO receipt at all: ${orphan.rowCount}`);
        for (const o of orphan.rows as any[]) console.log(`[reflect-all]   orphan order=${o.order_id} (${aed(o.amt)})`);
      } catch (e) {
        console.error('[reflect-all] failed:', (e as Error).message);
      }
    })();
  } else if (process.env.REFLECT_RECEIPT) {
    (async () => {
      try {
        const { pool } = await import('./db/pool.js');
        const [num, filsS, label, reason] = String(process.env.REFLECT_RECEIPT).split(':');
        const fils = Math.round(Number(filsS));
        const item = JSON.stringify([{ label: label || 'Refunded item', amountFils: fils, reasonCategory: reason || 'missing_item' }]);
        const r = await pool.query(
          `UPDATE finance_receipts
              SET refunded_fils = $2, refunded_items = $3::jsonb
            WHERE number = $1 AND COALESCE(refunded_fils,0) = 0
            RETURNING id, total_fils`,
          [num, fils, item]);
        console.log(`[reflect-receipt] EV-${num}: updated ${r.rowCount} row(s) (refunded ${fils}, net=${r.rows[0] ? Number(r.rows[0].total_fils) - fils : '?'})`);
      } catch (e) {
        console.error('[reflect-receipt] failed:', (e as Error).message);
      }
    })();
  }

  // One-shot: remove ALL refunds on one order (no time window) — e.g. a test
  // refund the owner wants un-counted. Reverses points, recomputes the receipt,
  // restores order status to paid. Set DELETE_REFUND_FOR_ORDER=<orderId>, unset after.
  if (process.env.DELETE_REFUND_FOR_ORDER) {
    (async () => {
      const oid = String(process.env.DELETE_REFUND_FOR_ORDER);
      try {
        if (!(await claimOneShot(`oneshot:DELETE_REFUND_FOR_ORDER:${oid}`))) return;
        const { pool } = await import('./db/pool.js');
        const pts = await pool.query<{ customer_id: string; add_back: number }>(
          `SELECT customer_id, COALESCE(SUM(-points),0)::int AS add_back FROM loyalty_transactions
            WHERE order_id = $1 AND reason = 'Refund reversal' GROUP BY customer_id`, [oid]);
        for (const r of pts.rows) if (r.customer_id && r.add_back > 0)
          await pool.query(`UPDATE customers SET loyalty_points = loyalty_points + $2 WHERE id = $1`, [r.customer_id, r.add_back]);
        await pool.query(`DELETE FROM loyalty_transactions WHERE order_id = $1 AND reason = 'Refund reversal'`, [oid]);
        const del = await pool.query(`DELETE FROM refunds WHERE order_id = $1 RETURNING id`, [oid]);
        await pool.query(
          `UPDATE finance_receipts SET refunded_fils = COALESCE((SELECT SUM(amount_fils) FROM refunds WHERE order_id=$1),0),
              refunded_items = COALESCE((SELECT jsonb_agg(jsonb_build_object('label',item_label,'amountFils',amount_fils,'reasonCategory',reason_category)) FROM refunds WHERE order_id=$1),'[]'::jsonb)
            WHERE order_id = $1`, [oid]);
        await pool.query(`UPDATE orders SET status='paid' WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM refunds WHERE order_id=$1)`, [oid]);
        console.log(`[del-refund] ${oid}: deleted ${del.rowCount} refund row(s), restored`);
      } catch (e) { console.error('[del-refund] failed:', (e as Error).message); }
    })();
  }

  // One-shot: HARD-DELETE one order and everything attached to it (refund, payment,
  // sales receipt, event + its crew/tasks/services, loyalty, promo/cancellation
  // rows). Owner-requested removal of a defunct order. Snapshots the full rows to
  // the logs FIRST (so it can be recreated if needed), then deletes in ONE
  // transaction; each table delete is savepoint-guarded so an absent table/column
  // is skipped, not fatal. Set DELETE_ORDER_FULL=<orderId> for one deploy, unset.
  if (process.env.DELETE_ORDER_FULL) {
    (async () => {
      const oid = String(process.env.DELETE_ORDER_FULL);
      try {
        const { pool, withTransaction } = await import('./db/pool.js');
        // Recovery snapshot — the whole rows, so nothing is lost beyond recovery.
        for (const [label, sql] of [
          ['order', `SELECT * FROM orders WHERE id = $1`],
          ['receipt', `SELECT * FROM finance_receipts WHERE order_id = $1`],
          ['refunds', `SELECT * FROM refunds WHERE order_id = $1`],
          ['payments', `SELECT * FROM payments WHERE order_id = $1`],
        ] as const) {
          const r = await pool.query(sql, [oid]).catch(() => ({ rows: ['(read failed)'] }));
          console.log(`[del-order] SNAPSHOT ${oid} ${label}: ${JSON.stringify(r.rows)}`);
        }
        await withTransaction(async (db) => {
          const evIds = (await db.query<{ id: string }>(`SELECT id FROM events WHERE order_id = $1`, [oid])).rows.map((r) => r.id);
          const counts: Record<string, number> = {};
          const del = async (t: string, sql: string, p: any[]) => {
            await db.query('SAVEPOINT s');
            try { const r = await db.query(sql, p); counts[t] = r.rowCount ?? 0; await db.query('RELEASE SAVEPOINT s'); }
            catch { await db.query('ROLLBACK TO SAVEPOINT s'); counts[t] = -1; } // table/column absent → skip
          };
          await del('payment_events', `DELETE FROM payment_events WHERE order_id = $1`, [oid]);
          await del('payments', `DELETE FROM payments WHERE order_id = $1`, [oid]);
          await del('refunds', `DELETE FROM refunds WHERE order_id = $1`, [oid]);
          await del('loyalty_transactions', `DELETE FROM loyalty_transactions WHERE order_id = $1`, [oid]);
          await del('promo_redemptions', `DELETE FROM promo_redemptions WHERE order_id = $1`, [oid]);
          await del('cancellations', `DELETE FROM cancellations WHERE order_id = $1`, [oid]);
          await del('inventory_holds', `DELETE FROM inventory_holds WHERE order_id = $1`, [oid]);
          await del('event_services_by_order', `DELETE FROM event_services WHERE order_id = $1`, [oid]);
          for (const ev of evIds) {
            await del(`event_staff:${ev}`, `DELETE FROM event_staff WHERE event_id = $1`, [ev]);
            await del(`event_tasks:${ev}`, `DELETE FROM event_tasks WHERE event_id = $1`, [ev]);
            await del(`event_team:${ev}`, `DELETE FROM event_team WHERE event_id = $1`, [ev]);
            await del(`event_services:${ev}`, `DELETE FROM event_services WHERE event_id = $1`, [ev]);
            // prep_tasks.event_id has no FK/cascade, so delete prep rows too or they orphan.
            await del(`prep_task_staff:${ev}`, `DELETE FROM prep_task_staff WHERE task_id IN (SELECT id FROM prep_tasks WHERE event_id = $1)`, [ev]);
            await del(`prep_tasks:${ev}`, `DELETE FROM prep_tasks WHERE event_id = $1`, [ev]);
            // Manual-staffing overlay + event-keyed ops alerts (also no FK cascade).
            await del(`event_manual_staff:${ev}`, `DELETE FROM event_manual_staff WHERE event_id = $1`, [ev]);
            await del(`event_removed_staff:${ev}`, `DELETE FROM event_removed_staff WHERE event_id = $1`, [ev]);
            await del(`notif_ev:${ev}`, `UPDATE notifications SET cancelled_at = now() WHERE (event_id = $1 OR payload->>'eventId' = $1) AND sent_at IS NULL AND cancelled_at IS NULL`, [ev]);
          }
          await del('events', `DELETE FROM events WHERE order_id = $1`, [oid]);
          await del('notifications', `UPDATE notifications SET cancelled_at = now() WHERE payload->>'orderId' = $1 AND sent_at IS NULL AND cancelled_at IS NULL`, [oid]);
          await del('finance_receipts', `DELETE FROM finance_receipts WHERE order_id = $1`, [oid]);
          await del('orders', `DELETE FROM orders WHERE id = $1`, [oid]);
          console.log(`[del-order] ${oid} DELETED: ${JSON.stringify(counts)}`);
        });
      } catch (e) { console.error('[del-order] failed:', (e as Error).message); }
    })();
  }

  // One-shot: link imported sales receipts to their order so EVERYTHING attaches
  // (refund, add-on, edit, receipt reflection), not just refunds. Matches a
  // receipt that has no valid order_id to EXACTLY ONE order with the same customer
  // + same total (any ambiguity → skipped). LINK_RECEIPTS=dry logs proposals;
  // LINK_RECEIPTS=apply performs the UPDATE. Read-only in dry mode.
  if (process.env.LINK_RECEIPTS === 'dry' || process.env.LINK_RECEIPTS === 'apply') {
    (async () => {
      const apply = process.env.LINK_RECEIPTS === 'apply';
      try {
        const { pool } = await import('./db/pool.js');
        const cand = await pool.query<{ id: string; number: string; customer_id: string; total_fils: string }>(
          `SELECT r.id, r.number, r.customer_id, r.total_fils FROM finance_receipts r
            WHERE r.customer_id IS NOT NULL
              AND (r.order_id IS NULL OR r.order_id = '' OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = r.order_id))`);
        let linked = 0, ambiguous = 0, none = 0;
        for (const r of cand.rows) {
          const m = await pool.query<{ id: string }>(
            `SELECT o.id FROM orders o WHERE o.customer_id = $1 AND o.total_fils::bigint = $2::bigint`,
            [r.customer_id, r.total_fils]);
          if (m.rowCount === 1) {
            linked++;
            if (apply) await pool.query(`UPDATE finance_receipts SET order_id = $2 WHERE id = $1`, [r.id, m.rows[0].id]);
            else if (linked <= 20) console.log(`[link-receipts] EV-${r.number} → ${m.rows[0].id} (cust=${r.customer_id}, total=${r.total_fils})`);
          } else if ((m.rowCount ?? 0) > 1) ambiguous++;
          else none++;
        }
        console.log(`[link-receipts] ${apply ? 'APPLIED' : 'DRY'}: ${cand.rowCount} unlinked receipts → ${linked} ${apply ? 'linked' : 'matchable'}, ${ambiguous} ambiguous (skipped), ${none} no-match`);
      } catch (e) { console.error('[link-receipts] failed:', (e as Error).message); }
    })();
  }

  // One-shot customer de-dup: merge historical_customers that share the SAME
  // email (the safe dupe class — a shared email is almost certainly one person;
  // phone-only dupes are left alone because a family can share a number). For
  // each email group we keep the lowest id as canonical, repoint its receipts +
  // invoices onto it, backfill any blank contact field on the canonical from the
  // dupes, then delete the dupe rows. MERGE_CUSTOMERS=dry logs the plan only;
  // MERGE_CUSTOMERS=apply performs it in one transaction. Unset after.
  {
    const mcMode = String(process.env.MERGE_CUSTOMERS ?? '').toLowerCase();
    if (mcMode === 'dry' || mcMode === 'apply') {
      (async () => {
        const { pool } = await import('./db/pool.js');
        const client = await pool.connect();
        try {
          type HC = { id: string; full_name: string; phone: string | null; phone_alt: string | null; email: string | null; emirate: string | null; bill_address: string | null; ship_address: string | null };
          // All historical customers that share a (case-insensitive, trimmed)
          // non-empty email with at least one other row.
          const dupes = await client.query<HC>(
            `SELECT id::text, full_name, phone, phone_alt, email, emirate, bill_address, ship_address
               FROM historical_customers
              WHERE lower(btrim(email)) IN (
                      SELECT lower(btrim(email)) FROM historical_customers
                       WHERE COALESCE(btrim(email),'') <> ''
                       GROUP BY 1 HAVING count(*) > 1)
              ORDER BY lower(btrim(email)), id`);
          // Emails whose two rows are NOT the same person (different orgs, or
          // different first names likely sharing one inbox) — never auto-merge
          // these; the owner decides them by hand.
          const SKIP_EMAILS = new Set([
            'rea63@georgetown.edu',            // Georgetown University vs هيئة تنمية المجتمع (two orgs)
            'zakiya.hassan.1988@gmail.com',    // Reem Allanjawi vs Zakiya Hassan (different people)
            'aishadxb440@gmail.com',           // Aysha Ayoub vs Alia Ayoob (different first names)
          ]);
          const groups = new Map<string, HC[]>();
          for (const r of dupes.rows) {
            const k = (r.email || '').trim().toLowerCase();
            if (SKIP_EMAILS.has(k)) continue;
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k)!.push(r);
          }
          console.log(`[merge-customers] mode=${mcMode} email-dupe groups=${groups.size} rows=${dupes.rows.length}`);
          const firstNonEmpty = (vals: (string | null)[]) => { for (const v of vals) if (v && String(v).trim() !== '') return String(v).trim(); return null; };
          if (mcMode === 'apply') await client.query('BEGIN');
          let mergedGroups = 0, movedRcpt = 0, movedInv = 0, deleted = 0;
          for (const [k, rows] of groups) {
            const canonical = rows[0];               // lowest id (earliest import)
            const dupeIds = rows.slice(1).map((r) => r.id);
            if (dupeIds.length === 0) continue;
            // What would move, for the log.
            const rc = await client.query<{ c: string }>(`SELECT count(*)::text c FROM finance_receipts WHERE customer_id = ANY($1::bigint[])`, [dupeIds]);
            const iv = await client.query<{ c: string }>(`SELECT count(*)::text c FROM finance_invoices WHERE customer_id = ANY($1::bigint[])`, [dupeIds]);
            console.log(`[merge-customers] email=${k} keep id=${canonical.id} "${canonical.full_name}"; merge ids=[${dupeIds.join(',')}] names=${JSON.stringify(rows.slice(1).map((r) => r.full_name))} receipts=${rc.rows[0].c} invoices=${iv.rows[0].c}`);
            if (mcMode !== 'apply') continue;
            // Repoint finance docs onto the canonical, then backfill blanks.
            const rU = await client.query(`UPDATE finance_receipts SET customer_id=$1 WHERE customer_id = ANY($2::bigint[])`, [canonical.id, dupeIds]);
            const iU = await client.query(`UPDATE finance_invoices SET customer_id=$1 WHERE customer_id = ANY($2::bigint[])`, [canonical.id, dupeIds]);
            movedRcpt += rU.rowCount ?? 0; movedInv += iU.rowCount ?? 0;
            await client.query(
              `UPDATE historical_customers SET phone=$2, phone_alt=$3, emirate=$4, bill_address=$5, ship_address=$6 WHERE id=$1`,
              [canonical.id,
               firstNonEmpty(rows.map((r) => r.phone)),
               firstNonEmpty(rows.map((r) => r.phone_alt)),
               firstNonEmpty(rows.map((r) => r.emirate)),
               firstNonEmpty(rows.map((r) => r.bill_address)),
               firstNonEmpty(rows.map((r) => r.ship_address))]);
            const dU = await client.query(`DELETE FROM historical_customers WHERE id = ANY($1::bigint[])`, [dupeIds]);
            deleted += dU.rowCount ?? 0; mergedGroups++;
          }
          if (mcMode === 'apply') {
            await client.query('COMMIT');
            console.log(`[merge-customers] DONE groups=${mergedGroups} receiptsMoved=${movedRcpt} invoicesMoved=${movedInv} rowsDeleted=${deleted}`);
          } else {
            console.log('[merge-customers] DRY RUN — nothing written. Set MERGE_CUSTOMERS=apply to perform.');
          }
        } catch (e) {
          try { if (mcMode === 'apply') await client.query('ROLLBACK'); } catch {}
          console.error('[merge-customers] failed:', (e as Error).message);
        } finally { client.release(); }
      })();
    }
  }

  // Warm the WhatsApp auto-reply mode from the settings table so the very first
  // inbound message after a deploy honours the owner's dashboard choice rather
  // than the env default. Best-effort — agentMode() self-refreshes anyway.
  import('./integrations/whatsapp.js')
    .then((m) => m.refreshAgentMode())
    .catch(() => {});

  // One-time (env-gated) Tabby webhook re-registration: makes Tabby store & echo
  // our current TABBY_WEBHOOK_SECRET so live confirmations stop returning 401 and
  // bookings confirm instantly. Also logs the private QA link. Set
  // TABBY_REREGISTER_WEBHOOK=true for one deploy, then unset it.
  if (String(process.env.TABBY_REREGISTER_WEBHOOK ?? '').toLowerCase() === 'true') {
    (async () => {
      const base = String(config.publicAppUrl).replace(/\/$/, '');
      console.log('[tabby] QA link:', config.tabbyQaToken ? `${base}/?qa=${config.tabbyQaToken}` : '(TABBY_QA_TOKEN not set)');
      try {
        const { getProvider } = await import('./payments/index.js');
        const { TabbyProvider } = await import('./payments/tabby.js');
        const p = getProvider('tabby');
        const cfg = config.providers.tabby;
        if (!(p instanceof TabbyProvider) || !cfg.webhookSecret) {
          console.log('[tabby] skipped', JSON.stringify({ mode: cfg.mode, hasSecret: Boolean(cfg.webhookSecret) }));
          return;
        }
        // 1) See what Tabby already has (its stored header = the secret it echoes).
        const { redactTabbyWebhook } = await import('./payments/tabbyWebhookCheck.js');
        const existing = await p.listWebhooks().catch((e) => ({ error: (e as Error).message }));
        // Never log the stored header value (it IS the shared secret).
        console.log('[tabby] existing webhooks:', JSON.stringify(redactTabbyWebhook(existing)));
        // 2) Reset: delete any webhook pointing at our URL, then register fresh
        //    with OUR current secret so Tabby echoes it and deliveries verify 200.
        const ourUrl = `${config.publicApiUrl}/api/webhooks/tabby`;
        const list: any[] = Array.isArray(existing) ? existing : Array.isArray((existing as any)?.webhooks) ? (existing as any).webhooks : [];
        for (const w of list) {
          if (w?.id && (w.url === ourUrl || String(w.url || '').includes('/api/webhooks/tabby'))) {
            const del = await p.deleteWebhook(String(w.id)).catch((e) => ({ error: (e as Error).message }));
            console.log('[tabby] deleted webhook', w.id, JSON.stringify(del));
          }
        }
        const isTest = cfg.mode !== 'live';
        const res = await p.registerWebhook(ourUrl, isTest).catch((e) => ({ error: (e as Error).message }));
        console.log('[tabby] re-registered', JSON.stringify({ ourUrl, isTest, res: redactTabbyWebhook(res) }));
      } catch (e) {
        console.error('[tabby] reset failed:', (e as Error).message);
      }
    })();
  }

  // Read bank@eventanauae.com over IMAP and turn each new bank-alert email into
  // a PENDING bank_transactions row for the owner to approve. No-op unless
  // BANK_IMAP_POLL=true with a mailbox password set in the environment.
  const { startBankImapPolling, rereadRecentInboxFromEnv, startCorporateReplyPolling } = await import('./domain/bankImapPoll.js');
  startBankImapPolling();
  // Read the hello@ inbox for company REPLIES to our B2B outreach and record them
  // (replied/interested + notify owner). No-op unless CORP_REPLY_IMAP_POLL=true.
  startCorporateReplyPolling();
  // One-time re-read of recent mail (env BANK_IMAP_REREAD=true) so receipts the
  // poller dropped before the parser learned their format get a second chance.
  rereadRecentInboxFromEnv().catch((err) => console.error('[bank-imap] reread failed:', err));

  // Pull the Wio bank feed from Wafeq into the pending-expenses queue. No-op
  // unless WAFEQ_API_KEY is set.
  const { startWafeqPolling } = await import('./domain/wafeqPoll.js');
  startWafeqPolling();

  app.log.info(
    { integrations: integrationStatus().map((i) => `${i.name}:${i.mode}`) },
    'Eventana engine ready',
  );

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    stopReconciliation();
    (await import('./domain/bankImapPoll.js')).stopBankImapPolling();
    (await import('./domain/wafeqPoll.js')).stopWafeqPolling();
    await app.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start Eventana engine:', err);
  process.exit(1);
});
