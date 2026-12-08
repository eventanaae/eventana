/**
 * WhatsApp customer-notify go-live helpers.
 *
 * The WhatsApp sweep (domain/notify.ts) delivers every eligible `notifications`
 * row whose `whatsapp_sent_at` is still NULL. That column has been NULL for the
 * whole life of the queue (the feature was dormant), so flipping
 * WHATSAPP_CUSTOMER_NOTIFY on without care would fire WhatsApp for every past
 * booking — reminders for parties that already happened.
 *
 * `sealWhatsAppBacklog` closes that hole: it stamps every currently-DUE eligible
 * row as already-sent, so only NEW activity (and future-scheduled reminders for
 * upcoming events, which stay NULL until their time) ever reaches WhatsApp.
 * Runs as a boot task BEFORE the reconcile loop starts — race-free — and only
 * when WHATSAPP_BACKLOG_SEAL=true. Idempotent (a second run seals nothing).
 */
import { pool } from '../db/pool.js';

// The customer-facing templates the WhatsApp sweep sends (mirror of the IN list
// in domain/notify.ts). event_cancelled has no WhatsApp template but is sealed
// too so it never lingers.
const ELIGIBLE = [
  'booking_confirmation', 'three_day_reminder', 'event_day', 'team_on_the_way',
  'team_arrived', 'setup_ready', 'feedback_request', 'event_cancelled', 'cancellation_refund',
];

export async function sealWhatsAppBacklogFromEnv(): Promise<void> {
  if (process.env.WHATSAPP_BACKLOG_SEAL !== 'true') return;
  const res = await pool.query(
    `UPDATE notifications
        SET whatsapp_sent_at = now()
      WHERE channel = 'email'
        AND whatsapp_sent_at IS NULL
        AND cancelled_at IS NULL
        AND template = ANY($1)
        AND (scheduled_for IS NULL OR scheduled_for <= now())`,
    [ELIGIBLE],
  );
  console.log(`[wa-seal] sealed ${res.rowCount} past/due notification(s) — only new + future-scheduled WhatsApp will send`);
}
