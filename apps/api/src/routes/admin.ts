/**
 * Internal Operations Dashboard API.
 *
 * Guarded by a staff token. Refunds live here and only here — never in
 * the customer app, never in the assistant (spec §9).
 */
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { expenseNeedsItems, cleanExpenseItems, cleanExpenseCharges } from '@eventana/shared';
import { formatAed, isCancelled, celebrationLabel, computeRefund, eventDateYMD, packageItemNames } from '@eventana/shared';
import { refundOrderMoney } from '../domain/refund.js';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { getProvider, integrationStatus } from '../payments/index.js';
import { TabbyProvider } from '../payments/tabby.js';
import { invalidateConfigCache, loadConfig, savePricingRules } from '../domain/settings.js';
import { applyPaymentStatus, orderStatusFor, recordPaymentEvent } from '../domain/orders.js';
import { withTransaction } from '../db/pool.js';
import { reconcileOnce } from '../domain/reconcile.js';
import { syncEventToCalendar, calendarEnabled } from '../integrations/googleCalendar.js';
import { emailEnabled, renderCampaignHtml, sendEmail } from '../integrations/email.js';
import { renderEmail, renderShopEmail, type EmailRow, type ShopEmailRow } from '../domain/notify.js';
import { createManualOrder, createEventAddonLink, createInvoicePayLink, CheckoutError } from '../domain/checkout.js';
import { createOffer } from '../domain/offers.js';
import { assignStaffForEvent, getStaffingPlan } from '../domain/staffing.js';
import { issueImportTicket } from '../domain/importTicket.js';
import { importRows } from '../domain/importData.js';
import * as finance from '../domain/finance.js';
import { auditReport } from '../domain/audit.js';
import { normalizePhones, markUnknownPaymentMethods, backfillRefundEmails, toValidCustomerPhone, titleCaseName } from '../domain/maintenance.js';
import { listAchievements, loadIncentiveRules, saveIncentiveRules } from '../domain/incentives.js';
import { flooredStart, COUNTING_START } from '../domain/period.js';
import { staffUpdateEvent, EventEditError } from '../domain/eventEdit.js';
import { logAudit, listAudit } from '../domain/auditLog.js';
import { verifyStaffSession, issueStaffSession } from '../domain/staffAuth.js';
import * as aiStudio from '../domain/aiStudio.js';
const { designSchema } = aiStudio;
import { sendStaffSetupEmail, buildSetupLink } from './staffAuth.js';
import { issueStaffSetupToken } from '../domain/staffAuth.js';
import { audienceCounts, sendCampaign, campaignRecipients } from '../domain/marketing.js';
import { marketingCalendar, prepareOccasionNow, saveOccasionSettings, regenerateOneOccasion, regenerateCampaign, learnFromCampaign, classifyCampaignKind, OCCASIONS, nextOccasionDate } from '../domain/marketingCalendar.js';
import { corporateCounts, collectCorporateLeads, categorizeFromTypes, CORP_CATEGORY_LABELS, resetCorporateLeads, processCorporateReply, buildSuggestedReply } from '../domain/corporateOutreach.js';
import { sendReport } from '../domain/financeReport.js';
import { signUpload, uploadsEnabled } from '../integrations/cloudinary.js';
import { registerDevice, pushToOwner } from '../integrations/push.js';
import { listLeads, leadFunnel, importLeads, leadMessages, replyWindow, recordOutboundMessage } from '../domain/whatsappLeads.js';
import { agentMode, setAgentMode, whatsappEnabled, sendWhatsAppText, type AgentMode } from '../integrations/whatsapp.js';
import { previewReply } from '../domain/whatsappAgent.js';
import { isDeliveryVehicle, type DeliveryVehicle } from '../domain/staffPayReport.js';

/**
 * Moves an event to the terminal Cancelled phase and stands its
 * operation down: reservations released, scheduled messages stopped,
 * outstanding tasks closed, live tracking cleared.
 */
async function cancelEvent(eventId: string, reason: string) {
  return withTransaction(async (db) => {
    // Lock the event + its order so we can compute the refund and freeze it
    // atomically.
    const { rows } = await db.query(
      `SELECT e.*, o.id AS oid, o.status AS ostatus, o.total_fils, o.quote
         FROM events e JOIN orders o ON o.id = e.order_id
        WHERE e.id = $1 FOR UPDATE OF e`,
      [eventId],
    );
    const ev = rows[0];
    if (!ev) return null;
    // Already cancelled → do nothing more. Without this bail a second cancel would
    // re-fire the driver/ops rows and DOUBLE the loyalty reversal below.
    if (isCancelled(ev.phase)) return { ...ev, refundInfo: null };

    await db.query(
      `UPDATE events SET phase = 'Cancelled', eta = NULL, cancelled_at = now(), cancellation_reason = $2 WHERE id = $1`,
      [eventId, reason],
    );
    // Free the physical assets for other customers immediately.
    await db.query(
      `UPDATE inventory_holds SET status = 'released' WHERE event_id = $1 AND status IN ('held','reserved')`,
      [eventId],
    );
    // Stop anything scheduled for an event that is not happening (this also
    // suppresses an unsent driver_new_order — driver rows carry sent_at NULL).
    // Void a row still PENDING on ANY channel: a reminder whose email already
    // sent but whose whatsapp_sent_at is still NULL would otherwise fire a
    // WhatsApp for a cancelled event. (The driver / cancellation rows below are
    // inserted AFTER this, so they are untouched.)
    await db.query(
      `UPDATE notifications SET cancelled_at = now()
        WHERE event_id = $1 AND (sent_at IS NULL OR whatsapp_sent_at IS NULL) AND cancelled_at IS NULL`,
      [eventId],
    );
    // Tell the assigned driver the delivery is off (fresh row, not cancelled).
    await db.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       VALUES ($1,'driver','driver_order_cancelled', now(), $2)`,
      [eventId, JSON.stringify({ eventId })],
    );
    // Close outstanding preparation work.
    await db.query(`UPDATE event_tasks SET status = 'done' WHERE event_id = $1 AND status <> 'done'`, [eventId]);

    // Compute the refund the policy owes and record the cancellation, so the
    // auto-refund (after commit) can move the money via the payment provider
    // exactly like a customer-initiated cancellation.
    let refundInfo: { orderId: string; refundFils: number; refundStatus: string } | null = null;
    if (ev.ostatus === 'paid' || ev.ostatus === 'partially_refunded') {
      const startMs = Date.parse(`${eventDateYMD(ev.event_date)}T${ev.start_time}:00+04:00`);
      const hoursToEvent = (startMs - Date.now()) / 3_600_000;
      // A partially-refunded booking: the policy applies only to what is still held.
      const alreadyRefunded = Number((await db.query(
        `SELECT COALESCE(SUM(amount_fils),0)::bigint AS v FROM refunds WHERE order_id = $1`, [ev.oid],
      )).rows[0].v);
      const totalPaidFils = Math.max(0, Number(ev.total_fils) - alreadyRefunded);
      const b = computeRefund({ lines: (ev.quote as any)?.lines ?? [], totalPaidFils, hoursToEvent });
      const refundStatus = b.refundFils > 0 ? 'pending' : 'none';
      await db.query(
        `INSERT INTO cancellations
           (order_id, event_id, cancelled_by, reason, total_paid_fils, delivery_fils,
            non_refundable_fils, party_value_fils, refund_percent, refund_amount_fils, refund_status)
         VALUES ($1,$2,'staff',$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (order_id) DO NOTHING`,
        [ev.oid, eventId, reason, b.totalPaidFils, b.deliveryFils, b.nonRefundableExtrasFils, b.partyValueFils, b.percent, b.refundFils, refundStatus],
      );
      // Customer email: the cancellation + refund breakdown (auto-refund will
      // replace it with a "processed" email once the money moves).
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES ($1,'email','cancellation_refund', now(), $2)`,
        [eventId, JSON.stringify({ orderId: ev.oid })],
      );
      // (Loyalty: the earned-points reversal and the return of spent points /
      // store credit happen when this cancellation's refund is PROCESSED by
      // refundOrderMoney — one place, so it can't double-reverse.)
      refundInfo = { orderId: ev.oid, refundFils: b.refundFils, refundStatus };
    } else {
      // Nothing was paid — a plain cancellation note.
      await db.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES ($1,'email','event_cancelled', now(), $2)`,
        [eventId, JSON.stringify({ eventId, reason })],
      );
    }

    return { ...ev, phase: 'Cancelled', refundInfo };
  });
}

/** Today's date in Dubai (UTC+4, no DST) as YYYY-MM-DD. */
const dubaiTodayYmd = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
/** The current Dubai month as YYYY-MM. */
const dubaiMonthYm = () => dubaiTodayYmd().slice(0, 7);

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', async (request, reply) => {
    const token = request.headers['x-staff-token'];
    if (typeof token !== 'string' || !token) {
      return reply.status(401).send({ error: 'unauthorized' });
    }
    // Auth: email/password only (owner's security decision 2026-09-23). A signed
    // SESSION token — from /api/staff/login, or the owner's "view as" preview —
    // identifies the member. The old shared master token and the personal
    // access_tokens were retired: they were a standing backdoor, and every member
    // already signs in with email + password.
    const sessionMemberId = verifyStaffSession(token);
    if (!sessionMemberId) return reply.status(401).send({ error: 'unauthorized' });
    const { rows } = await pool.query(
      `SELECT id, name, access_level FROM team_members WHERE id = $1 AND active LIMIT 1`,
      [sessionMemberId],
    );
    if (!rows[0]) return reply.status(401).send({ error: 'unauthorized' });
    const staff: { id?: string; name: string; role: string } = {
      id: rows[0].id, name: rows[0].name, role: rows[0].access_level ?? 'employee',
    };
    (request as any).staff = staff;

    // ── Role-based authorization ─────────────────────────────────────────
    // Owner: unrestricted. Everyone else is gated by route below.
    if (staff.role === 'owner') return;

    // SECURITY (audit 2026-11-10): the router DECODES %xx before matching a route,
    // so checking the raw URL let "/api/admin/%6Frders/x/refund" reach the refund
    // handler while "/api/admin/orders/x/refund" was blocked. Every check below
    // now runs on the DECODED path, and the deny-rules also run on the matched
    // route pattern (e.g. /api/admin/orders/:orderId/refund) — a request is
    // gated if EITHER form says so.
    const rawPath = request.url.split('?')[0];
    let path = rawPath;
    try { path = decodeURIComponent(rawPath); } catch { return reply.status(400).send({ error: 'bad_path' }); }
    const routePath = String((request as any).routeOptions?.url ?? path);
    const method = request.method;
    const ownerOnlyPath = (p: string) =>
      /^\/api\/admin\/team\/[^/]+\/access$/.test(p) ||
      p.startsWith('/api/admin/ceo') ||
      p.startsWith('/api/admin/finance/accounting') ||
      p === '/api/admin/finance/qb-breakdown' ||
      // Daily System Audit results (company money + ops findings) — owner only.
      p === '/api/admin/audit' || p.startsWith('/api/admin/audit/') ||
      // Everything under /import is owner-only (historical revenue, product
      // totals/merge, P&L) except the ticket + row upload used by the migration.
      ((p === '/api/admin/import' || p.startsWith('/api/admin/import/')) &&
        p !== '/api/admin/import/ticket' && p !== '/api/admin/import/rows');
    if (ownerOnlyPath(path) || ownerOnlyPath(routePath)) {
      return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    }

    // Only the Owner may change team access levels / login tokens.
    if (/^\/api\/admin\/team\/[^/]+\/access$/.test(path)) {
      return reply.status(403).send({ error: 'forbidden', message: 'Only the owner can change team access.' });
    }

    // The full CEO dashboard, the Cash-on-hand accounting balance, and the
    // company revenue / profit / P&L history are the Owner's alone (income
    // totals). Managers run daily ops but never see company income — the /finance
    // summary itself nulls revenue/profit for managers inside the handler.
    if (
      path.startsWith('/api/admin/ceo') ||
      path.startsWith('/api/admin/finance/accounting') ||
      path === '/api/admin/finance/qb-breakdown' ||
      path === '/api/admin/import/revenue-by-year' ||
      path === '/api/admin/import/pnl-by-year' ||
      path === '/api/admin/import/expenses' ||
      path === '/api/admin/import/status'
    ) {
      return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    }

    // Money, configuration, review and refunds: Manager + Owner only.
    const managerOnlyPath = (path: string) =>
      path.startsWith('/api/admin/finance') ||
      path.startsWith('/api/admin/products') ||
      path.startsWith('/api/admin/suppliers') ||
      path.startsWith('/api/admin/catalog') ||
      path.startsWith('/api/admin/customers') ||
      path.startsWith('/api/admin/refunds') ||
      path.startsWith('/api/admin/reports') ||
      path.startsWith('/api/admin/staffing') ||
      // Prep: the whole-team "By person" board + generation are Manager+Owner.
      // The per-event progress, an event's plan, "my tasks" and task actions
      // stay open to employees (they act on their own work).
      path === '/api/admin/prep-board' ||
      path === '/api/admin/prep/generate-all' ||
      /^\/api\/admin\/prep\/[^/]+\/generate$/.test(path) ||
      path.startsWith('/api/admin/import') ||
      path.startsWith('/api/admin/orders') ||
      // 'expense' (not 'expenses') so /api/admin/expense-accounts — the company
      // spend-by-account/supplier breakdown — is gated too (it slipped the
      // 'expenses' prefix and leaked full financials to any employee).
      path.startsWith('/api/admin/expense') ||
      // Bank Inbox (#16): pending bank transactions → expenses. Manager + Owner
      // (ignore is further restricted to the owner inside the route).
      path.startsWith('/api/admin/bank-transactions') ||
      // NOTE: /api/admin/kpis is NOT gated here. The handler is role-aware — the
      // owner gets the full money leaderboard, while everyone else gets only the
      // points board (no money) + their OWN tips/earnings. Employees MUST reach it
      // for their Profile points and the Home competition board; gating it to
      // managers here silently zeroed every employee's points. (Money stays owner-only
      // via the handler, not this gate.)
      // Customer-facing messaging on any event (send/delete a message, open the
      // chat) is Manager + Owner — an employee must not message customers.
      (method !== 'GET' && /^\/api\/admin\/events\/[^/]+\/(messages|chat)(\/|$)/.test(path)) ||
      path.startsWith('/api/admin/settings') ||
      path.startsWith('/api/admin/delivery-zones') ||
      path.startsWith('/api/admin/needs-review') ||
      path.startsWith('/api/admin/reconcile') ||
      path.startsWith('/api/admin/notifications') ||
      // /api/admin/alerts is now role-scoped in the handler (employees get their
      // own "Latest updates" feed), so it is NOT gated to managers here.
      path.startsWith('/api/admin/marketing') ||
      path.startsWith('/api/admin/stories') ||
      path.startsWith('/api/admin/promo-codes') ||
      // B2B corporate leads (read/import/edit/delete/reset/reply) — Manager+Owner
      // only. Was ungated: an employee could wipe the whole lead directory.
      path.startsWith('/api/admin/corporate') ||
      // QuickBooks connection status/sync — no reason for employees/drivers to see it.
      path.startsWith('/api/admin/quickbooks') ||
      // (theme-backfill is open to employees too — the owner assigns the
      //  "fill in the themes" task to employees, so they must read + save it.)
      path.startsWith('/api/admin/focus') ||
      path.startsWith('/api/admin/google') ||
      path === '/api/admin/team' ||
      // Editing catalogue prices / availability / inventory is a money change:
      // only mutations (not reads) are Manager+Owner (#security-M1).
      (method !== 'GET' &&
        (/^\/api\/admin\/services\/[^/]+$/.test(path) ||
          /^\/api\/admin\/packages\/[^/]+$/.test(path) ||
          /^\/api\/admin\/themes\/[^/]+$/.test(path) ||
          /^\/api\/admin\/inventory\/[^/]+$/.test(path))) ||
      /^\/api\/admin\/orders\/[^/]+\/(refund|audit)$/.test(path) ||
      /^\/api\/admin\/events\/[^/]+\/(cancel|reinstate)$/.test(path);
    const managerOnly = managerOnlyPath(path) || managerOnlyPath(routePath);
    if (managerOnly && staff.role !== 'manager') {
      return reply.status(403).send({ error: 'forbidden', message: 'Managers and the owner only.' });
    }

    // Driver: a tight whitelist — the calendar/board, job locations, and
    // updating a job's status (on the way / arrived) from the road.
    if (staff.role === 'driver') {
      const allowed =
        (method === 'GET' &&
          (path === '/api/admin/me' ||
            path === '/api/admin/today' ||
            path === '/api/admin/events' ||
            path === '/api/admin/my-events' ||
            path === '/api/admin/bookings/latest' ||
            // The driver's shopping list (items assigned to him).
            path === '/api/admin/missing-items' ||
            // The notification bell is on every screen — a driver gets their own
            // (their tips / their events), so let them read the feed too.
            path === '/api/admin/notification-feed' ||
            path === '/api/admin/customer-feedback' ||
            // "The Eventana Week" days-off strip (name + rest day only).
            path === '/api/admin/team-dayoffs' ||
            // Web Push: read the VAPID key (subscribe/test are POSTs, allowed below).
            path === '/api/admin/push/vapid-key' ||
            /^\/api\/admin\/events\/[^/]+$/.test(path))) ||
        (method === 'POST' && /^\/api\/admin\/events\/[^/]+\/phase$/.test(path)) ||
        // Web Push subscribe / test — drivers get push too.
        (method === 'POST' && (path === '/api/admin/push/web-subscribe' || path === '/api/admin/push/test')) ||
        // Contact the supplier for a shopping item — the handler restricts it to
        // the person the item is assigned to (the buyer, often the driver).
        (method === 'POST' && /^\/api\/admin\/missing-items\/\d+\/contact-supplier$/.test(path)) ||
        // Mark a shopping item ordered/received, or attach a photo — the handlers
        // already restrict this to the person the item is assigned to.
        (method === 'PATCH' && (path === '/api/admin/missing-items' || /^\/api\/admin\/missing-items\/[^/]+\/(photo)$/.test(path) || /^\/api\/admin\/missing-items\/\d+$/.test(path)));
      if (!allowed) {
        return reply
          .status(403)
          .send({ error: 'forbidden', message: 'Drivers can access the calendar and job locations.' });
      }
    }
  });

  // Offline outbox de-duplication: the dashboard stamps each queueable action
  // with a one-off `_cid`. If the first send reached us but the phone lost the
  // answer, the replay carries the same `_cid` and is answered without running
  // twice. A failed attempt (4xx/5xx) releases the id so a real retry still works.
  app.addHook('preHandler', async (request, reply) => {
    const body = request.body as Record<string, unknown> | null | undefined;
    if (request.method === 'GET' || !body || typeof body !== 'object' || Array.isArray(body)) return;
    const cid = body._cid;
    if (cid === undefined) return;
    delete body._cid;
    if (typeof cid !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(cid)) return;
    try {
      const ins = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, ['cid:' + cid]);
      if (!ins.rows[0]) return reply.status(200).send({ ok: true, duplicate: true });
      (request as any).outboxCid = 'cid:' + cid;
      // Now and then drop week-old replay ids so the table never just grows.
      if (Math.random() < 0.02) void pool.query(`DELETE FROM app_kv WHERE k LIKE 'cid:%' AND v < now() - interval '7 days'`).catch(() => {});
    } catch { /* never block a real action on the dedupe store */ }
  });
  app.addHook('onResponse', async (request, reply) => {
    const k = (request as any).outboxCid as string | undefined;
    if (k && reply.statusCode >= 400) await pool.query(`DELETE FROM app_kv WHERE k = $1`, [k]).catch(() => {});
  });


  /** The signed-in staff member and their access level. */
  app.get('/api/admin/me', async (request) => {
    return (request as any).staff ?? { name: 'Staff', role: 'employee' };
  });

  // ── Web Push (browser/PWA notifications) ───────────────────────────────────
  // The VAPID public key the browser needs to subscribe.
  app.get('/api/admin/push/vapid-key', async () => {
    return { key: config.vapid.publicKey, enabled: Boolean(config.vapid.publicKey) };
  });
  // The signed-in member's id — or, for the master-token Owner (who has no id),
  // the single active owner row, so the owner's own device can subscribe too.
  const pushMemberId = async (request: any): Promise<string | null> => {
    if (request.staff?.id) return request.staff.id;
    if (request.staff?.role === 'owner') {
      const { rows } = await pool.query(`SELECT id FROM team_members WHERE access_level = 'owner' AND active`);
      return rows.length === 1 ? rows[0].id : null;
    }
    return null;
  };

  // Save this device's push subscription for the signed-in staff member.
  app.post('/api/admin/push/web-subscribe', async (request, reply) => {
    const memberId = await pushMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member' });
    const b = (request.body as any) ?? {};
    const sub = b.subscription ?? b;
    try {
      const { saveWebPushSubscription } = await import('../integrations/webpush.js');
      await saveWebPushSubscription('staff', memberId, sub);
      return { ok: true };
    } catch {
      return reply.status(400).send({ error: 'invalid_subscription' });
    }
  });
  // Send the signed-in member a test push (used by the "Enable notifications" flow).
  app.post('/api/admin/push/test', async (request, reply) => {
    const memberId = await pushMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member' });
    const { sendWebPush, webPushEnabled } = await import('../integrations/webpush.js');
    if (!webPushEnabled()) return reply.status(409).send({ error: 'not_configured' });
    await sendWebPush('staff', memberId, { title: 'Eventana Ops', body: 'Notifications are on 🎉 This is how alerts will look.', url: '/' });
    return { ok: true };
  });

  // ── Story Studio (daily Instagram/WhatsApp stories) ────────────────────────
  app.get('/api/admin/stories', async () => {
    const { rows } = await pool.query(
      `SELECT id, image_url, caption_en, caption_ar, link_url,
              to_char(scheduled_date,'YYYY-MM-DD') AS scheduled_date,
              posted_at, posted_to, created_at
         FROM marketing_stories
        ORDER BY (posted_at IS NOT NULL), scheduled_date NULLS LAST, id`,
    );
    return rows;
  });
  // Today's story: the one scheduled for today (Dubai) if any, else the oldest
  // unscheduled, still-unposted one in the queue.
  app.get('/api/admin/stories/today', async () => {
    const { rows } = await pool.query(
      `SELECT id, image_url, caption_en, caption_ar, link_url,
              to_char(scheduled_date,'YYYY-MM-DD') AS scheduled_date, posted_at
         FROM marketing_stories
        WHERE posted_at IS NULL
          AND (scheduled_date = (now() AT TIME ZONE 'Asia/Dubai')::date OR scheduled_date IS NULL)
        ORDER BY (scheduled_date IS NULL), scheduled_date, id
        LIMIT 1`,
    );
    return { story: rows[0] ?? null };
  });
  app.post('/api/admin/stories', async (request, reply) => {
    const schema = z.object({
      imageUrl: z.string().url(),
      captionEn: z.string().max(2200).optional(),
      captionAr: z.string().max(2200).optional(),
      linkUrl: z.string().url().optional().or(z.literal('')),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `INSERT INTO marketing_stories (image_url, caption_en, caption_ar, link_url, scheduled_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [p.data.imageUrl, p.data.captionEn ?? null, p.data.captionAr ?? null, p.data.linkUrl || null, p.data.scheduledDate ?? null, String((request as any).staff?.name ?? 'owner')],
    );
    return reply.status(201).send({ id: Number(rows[0].id) });
  });
  app.patch('/api/admin/stories/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({
      captionEn: z.string().max(2200).nullable().optional(),
      captionAr: z.string().max(2200).nullable().optional(),
      linkUrl: z.string().url().nullable().optional().or(z.literal('')),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      markPosted: z.enum(['instagram', 'whatsapp', 'both']).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = p.data;
    const { rows } = await pool.query(
      `UPDATE marketing_stories SET
         caption_en     = COALESCE($2, caption_en),
         caption_ar     = COALESCE($3, caption_ar),
         link_url       = CASE WHEN $4::text IS NULL THEN link_url ELSE NULLIF($4,'') END,
         scheduled_date = CASE WHEN $5::text IS NULL THEN scheduled_date ELSE NULLIF($5,'')::date END,
         posted_at      = CASE WHEN $6::text IS NULL THEN posted_at ELSE now() END,
         posted_to      = COALESCE($6, posted_to)
       WHERE id = $1 RETURNING id`,
      [id, d.captionEn ?? null, d.captionAr ?? null,
       d.linkUrl === undefined ? null : (d.linkUrl ?? ''),
       d.scheduledDate === undefined ? null : (d.scheduledDate ?? ''),
       d.markPosted ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return { ok: true };
  });
  app.delete('/api/admin/stories/:id', async (request) => {
    await pool.query(`DELETE FROM marketing_stories WHERE id = $1`, [Number((request.params as { id: string }).id)]);
    return { ok: true };
  });

  // ── QuickBooks Online connection (owner) ───────────────────────────────────
  app.get('/api/admin/quickbooks/status', async () => {
    const qb = await import('../domain/quickbooks.js');
    if (!qb.quickbooksConfigured()) return { configured: false, connected: false };
    return { configured: true, ...(await qb.status()) };
  });
  app.get('/api/admin/quickbooks/connect', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const qb = await import('../domain/quickbooks.js');
    if (!qb.quickbooksConfigured()) return reply.status(409).send({ error: 'not_configured', message: 'Set QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET on the server.' });
    return { url: qb.authorizeUrl(qb.makeState()) };
  });
  app.post('/api/admin/quickbooks/disconnect', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    const qb = await import('../domain/quickbooks.js');
    await qb.disconnect();
    return { ok: true };
  });
  // Pull expenses + their receipt images from QuickBooks (runs in the background).
  app.post('/api/admin/quickbooks/sync-expenses', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const qb = await import('../domain/quickbooks.js');
    if (!qb.quickbooksConfigured()) return reply.status(409).send({ error: 'not_configured' });
    return qb.startExpenseSync();
  });
  app.get('/api/admin/quickbooks/sync-status', async () => {
    const qb = await import('../domain/quickbooks.js');
    return qb.syncStatus();
  });
  // Read-only: what a sync would pull (counts + sample), writes nothing.
  app.get('/api/admin/quickbooks/preview', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const qb = await import('../domain/quickbooks.js');
    if (!qb.quickbooksConfigured()) return reply.status(409).send({ error: 'not_configured' });
    try {
      return await qb.previewExpenses();
    } catch (e: any) {
      return reply.status(502).send({ error: 'qb_error', message: e?.message ?? 'QuickBooks query failed' });
    }
  });

  // ── Google Business Profile — review auto-reply (owner/manager) ─────────────
  app.get('/api/admin/google/reviews/status', async () => {
    const gr = await import('../domain/googleReviews.js');
    if (!gr.googleConfigured()) return { configured: false, connected: false };
    return gr.status();
  });
  app.get('/api/admin/google/connect', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const gr = await import('../domain/googleReviews.js');
    if (!gr.googleConfigured()) return reply.status(409).send({ error: 'not_configured', message: 'Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET on the server.' });
    return { url: gr.authorizeUrl(gr.makeState()) };
  });
  app.post('/api/admin/google/disconnect', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    const gr = await import('../domain/googleReviews.js');
    await gr.disconnect();
    return { ok: true };
  });
  // The review list the dashboard shows (pending drafts first, then history).
  app.get('/api/admin/google/reviews', async () => {
    const gr = await import('../domain/googleReviews.js');
    if (!gr.googleConfigured()) return { configured: false, reviews: [] };
    return { configured: true, reviews: await gr.listReviews() };
  });
  // Owner/manager edits a pending draft's wording (does not post). The review id
  // contains slashes (accounts/…/reviews/…), so it travels in the body, never the path.
  app.patch('/api/admin/google/reviews', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const body = (request.body ?? {}) as { id?: string; text?: string };
    const id = String(body.id ?? '');
    const text = String(body.text ?? '').trim();
    if (!id || !text) return reply.status(400).send({ error: 'empty' });
    const ok = await (await import('../domain/googleReviews.js')).editDraft(id, text);
    return ok ? { ok: true } : reply.status(404).send({ error: 'not_a_draft' });
  });
  // Owner/manager approves a draft → publish the reply to Google.
  app.post('/api/admin/google/reviews/post', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const id = String(((request.body ?? {}) as { id?: string }).id ?? '');
    if (!id) return reply.status(400).send({ error: 'empty' });
    const res = await (await import('../domain/googleReviews.js')).postDraft(id);
    return res.ok ? { ok: true } : reply.status(502).send(res);
  });
  // Owner/manager dismisses a draft (no reply will be posted).
  app.post('/api/admin/google/reviews/skip', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const id = String(((request.body ?? {}) as { id?: string }).id ?? '');
    if (!id) return reply.status(400).send({ error: 'empty' });
    const ok = await (await import('../domain/googleReviews.js')).skipDraft(id);
    return ok ? { ok: true } : reply.status(404).send({ error: 'not_a_draft' });
  });

  /**
   * The customer-feedback wall — what customers said about our events, newest
   * first. Team-wide and visible to everyone (it's encouragement, no money).
   * `?limit=` caps it (default 5 for the Home teaser; the feedback page asks for
   * more). Only ratings that carry a written comment are returned.
   */
  app.get('/api/admin/customer-feedback', async (request, reply) => {
    // Customer names + written feedback (incl. complaints) are owner/manager only
    // — same rule as the ratings-report endpoint below.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const q = request.query as { limit?: string };
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 5));
    const { rows } = await pool.query(
      `SELECT r.id, r.stars, r.feedback, r.event_id,
              c.name AS customer, o.cart->>'eventFor' AS event_for,
              to_char(r.created_at,'YYYY-MM-DD') AS date, r.created_at
         FROM event_ratings r
         JOIN events e ON e.id = r.event_id
         JOIN customers c ON c.id = e.customer_id
         LEFT JOIN orders o ON o.id = e.order_id
        WHERE r.feedback IS NOT NULL AND btrim(r.feedback) <> ''
        ORDER BY r.created_at DESC
        LIMIT $1`,
      [limit],
    );
    return { rows, count: rows.length };
  });

  /** Full ratings REPORT — EVERY rating (with or without a comment), newest
   *  first, carrying the event (celebration + guest-of-honour + theme + ref),
   *  BOTH dates (event date and when it was rated), the crew, and the comment.
   *  Plus summary stats. Owner/manager view. */
  app.get('/api/admin/ratings-report', async (request, reply) => {
    // Owner/manager only — this report carries every customer's name, receipt
    // ref, and written feedback (incl. 1-star complaints), so a regular
    // employee token must not be able to read it.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const stats = (await pool.query(
      `SELECT count(*)::int AS total, count(DISTINCT e.customer_id)::int AS customers,
              count(*) FILTER (WHERE r.stars=5)::int AS s5, count(*) FILTER (WHERE r.stars=4)::int AS s4,
              count(*) FILTER (WHERE r.stars=3)::int AS s3, count(*) FILTER (WHERE r.stars=2)::int AS s2,
              count(*) FILTER (WHERE r.stars=1)::int AS s1,
              round(avg(r.stars)::numeric,2) AS avg_stars
         FROM event_ratings r JOIN events e ON e.id=r.event_id`,
    )).rows[0];
    const g = (await pool.query(`SELECT count(*)::int n FROM google_reviews`).catch(() => ({ rows: [{ n: 0 }] }))).rows[0];
    const gconn = (await pool.query(`SELECT count(*)::int n FROM google_oauth_connection`).catch(() => ({ rows: [{ n: 0 }] }))).rows[0];
    const { rows } = await pool.query(
      `SELECT r.id, r.stars, btrim(coalesce(r.feedback,'')) AS feedback, r.event_id,
              to_char(r.created_at,'YYYY-MM-DD') AS rated_on,
              to_char(e.event_date,'YYYY-MM-DD') AS event_date,
              c.name AS customer, e.celebration_type,
              COALESCE(th.name, initcap(o.cart->>'customTheme')) AS theme,
              initcap(o.cart->>'eventFor') AS baby,
              (SELECT fr.number FROM finance_receipts fr
                 WHERE fr.event_id=e.id OR (e.order_id IS NOT NULL AND fr.order_id=e.order_id)
                 ORDER BY (fr.event_id=e.id) DESC, fr.id LIMIT 1) AS receipt_number,
              COALESCE(
                (SELECT string_agg(DISTINCT COALESCE(tm.name, es.part_time_name), ', ')
                   FROM event_staff es LEFT JOIN team_members tm ON tm.id=es.assignee_id
                  WHERE es.event_id=e.id
                    AND (es.assignee_id IS NOT NULL OR (es.part_time_name IS NOT NULL AND es.status='confirmed'))),
                (SELECT string_agg(DISTINCT tm2.name, ', ')
                   FROM event_team et JOIN team_members tm2 ON tm2.id=et.member_id
                  WHERE et.event_id=e.id)
              ) AS team
         FROM event_ratings r
         JOIN events e ON e.id=r.event_id
         JOIN customers c ON c.id=e.customer_id
         LEFT JOIN orders o ON o.id=e.order_id
         LEFT JOIN themes th ON th.id=e.theme_id
        ORDER BY r.created_at DESC`,
    );
    return { stats, google: { reviews: g.n, connected: gconn.n > 0 }, rows };
  });

  /** Achievements: recorded staff rewards (good feedback, glam, incentives).
   *  An employee sees only their own; owner/manager see everyone's. */
  app.get('/api/admin/achievements', async (request) => {
    const staff = (request as any).staff as { id?: string; role?: string };
    const all = staff.role === 'owner' || staff.role === 'manager';
    return listAchievements({ memberId: staff.id, all });
  });

  /** Audit log of critical actions (owner only). */
  app.get('/api/admin/audit-log', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const action = (request.query as { action?: string }).action;
    return { rows: await listAudit({ action }) };
  });

  /** Latest Daily System Audit run (owner only). */
  app.get('/api/admin/audit/latest', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    const { latestAuditRun } = await import('../domain/dailyAudit.js');
    const run = await latestAuditRun();
    if (!run) return reply.status(404).send({ error: 'not_found', message: 'No audit has run yet.' });
    return run;
  });

  /** Incentive reward amounts (owner-editable, so nothing is hard-coded). */
  app.get('/api/admin/incentive-rules', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    return loadIncentiveRules();
  });
  app.patch('/api/admin/incentive-rules', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const schema = z.object({
      goodStars: z.number().int().min(1).max(5).optional(),
      goodFeedbackRewardFils: z.number().int().min(0).optional(),
      glamRewardFils: z.number().int().min(0).optional(),
      eventIncentiveFils: z.number().int().min(0).optional(),
      minEventValueFils: z.number().int().min(0).optional(),
      targetEvents: z.number().int().min(1).optional(),
      minEvents: z.number().int().min(1).optional(),
      commissionRate: z.number().min(0).max(1).optional(),
      commissionMinFils: z.number().int().min(0).optional(),
    }).safeParse(request.body);
    if (!schema.success) return reply.status(400).send({ error: 'invalid_request' });
    logAudit({ actor: String((request as any).staff?.name ?? 'owner'), role: 'owner', action: 'incentive_rules', detail: schema.data });
    return saveIncentiveRules(schema.data, String((request as any).staff?.name ?? 'owner'));
  });

  /**
   * Owner-only reconciliation report: a set of fixed, read-only diagnostics used
   * to audit QuickBooks ↔ orders ↔ payments ↔ customers (invoice 52K breakdown,
   * payment-method coverage, phone-format audit, duplicate customers, expenses).
   * Each section is a fixed query — no free-form SQL. Powers the Reports view.
   */
  app.get('/api/admin/reports/audit', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const section = String((request.query as any)?.section ?? 'summary');
    try {
      return await auditReport(section);
    } catch (e: any) {
      return reply.status(400).send({ error: 'report_failed', message: String(e?.message ?? e) });
    }
  });

  // Owner-only reconciliation ACTIONS (idempotent, conservative). Each returns a
  // summary of exactly what it changed vs. left for manual review.
  app.post('/api/admin/reports/normalize-phones', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    return normalizePhones();
  });
  app.post('/api/admin/reports/mark-unknown-payment', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    return markUnknownPaymentMethods();
  });
  app.post('/api/admin/reports/backfill-refund-emails', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const dry = String((request.query as any)?.dry ?? '') === '1';
    return backfillRefundEmails(dry);
  });

  /** Register this staff device for push notifications. */
  app.post('/api/admin/devices/register', async (request, reply) => {
    const schema = z.object({ token: z.string().min(10), platform: z.enum(['ios', 'android', 'web']).default('ios') });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const staff = (request as any).staff as { id?: string };
    await registerDevice('staff', staff.id ?? 'owner', parsed.data.token, parsed.data.platform);
    return { ok: true };
  });

  /** Newest confirmed booking — the dashboard polls this to chime on new
   *  bookings. Light by design (one row). */
  app.get('/api/admin/bookings/latest', async () => {
    const { rows } = await pool.query(
      `SELECT e.id, e.created_at, e.event_date, e.emirate, c.name AS customer,
              p.name AS package_name, e.celebration_type
         FROM events e
         JOIN customers c ON c.id = e.customer_id
         JOIN orders o ON o.id = e.order_id
         LEFT JOIN packages p ON p.id = e.package_id
        WHERE o.status = 'paid'
        ORDER BY e.created_at DESC LIMIT 1`,
    );
    return rows[0] ?? null;
  });

  /* ------------------------------ Today --------------------------- */

  app.get('/api/admin/today', async (request) => {
    // Night review 9 Dec: the all-time single-unit inventory count (criticalInventory) was computed on every
    // Home refresh (every 30 s per open screen) and never shown anywhere; it is gone.
    const [kpis, events, tasks, approvals, shopOrders] = await Promise.all([
      pool.query(
        `SELECT
           (SELECT count(*)::int FROM events WHERE event_date = (now() AT TIME ZONE 'Asia/Dubai')::date AND phase <> 'Cancelled') AS events_today,
           (SELECT count(*)::int FROM orders WHERE status = 'paid' AND source IS DISTINCT FROM 'converted'
              AND kind = 'booking'
              AND created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Dubai') AT TIME ZONE 'Asia/Dubai')) AS bookings_month,
           -- Owner's money rule: sales by BOOKING date in the Dubai month, minus
           -- refunds by the refund's Dubai date in the same month.
           -- Money by the day it entered (receipt_money_by_day: a merged add-on
           -- counts on its own day, not the original booking's).
           ((SELECT COALESCE(sum(amount_fils),0)::bigint FROM receipt_money_by_day
              WHERE money_day >= date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date
                AND money_day < (date_trunc('month', now() AT TIME ZONE 'Asia/Dubai') + interval '1 month')::date)
            - (SELECT COALESCE(sum(amount_fils),0)::bigint FROM refunds
              WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date
                AND (created_at AT TIME ZONE 'Asia/Dubai')::date < (date_trunc('month', now() AT TIME ZONE 'Asia/Dubai') + interval '1 month')::date)
           ) AS revenue_month,
           (SELECT count(*)::int FROM event_tasks WHERE status = 'open') AS open_tasks,
           (SELECT count(*)::int FROM orders WHERE status = 'needs_review') AS needs_review,
           (SELECT count(*)::int FROM orders WHERE status = 'processing') AS processing`,
      ),
      pool.query(
        // LEFT JOIN orders/customers so an event is NEVER dropped from Home just
        // because its order row is missing (manually-created / imported events);
        // undated events that are still "to be scheduled" (date_tbd) show too.
        `SELECT e.id, e.event_date, e.date_tbd, e.start_time, e.base_end_time, e.phase, e.eta,
                e.emirate, e.celebration_type, c.name AS customer, p.name AS package_name, o.total_fils,
                COALESCE(th.name, initcap(o.cart->>'customTheme')) AS theme_name, e.custom_theme,
                initcap(o.cart->>'eventFor') AS "eventFor", svc.names AS ordered_services
           FROM events e
           LEFT JOIN customers c ON c.id = e.customer_id
           LEFT JOIN orders o ON o.id = e.order_id
           LEFT JOIN packages p ON p.id = e.package_id
           LEFT JOIN themes th ON th.id = e.theme_id
           LEFT JOIN LATERAL (
             SELECT string_agg(es.label, ', ' ORDER BY es.id) AS names
               FROM event_services es
              WHERE es.event_id = e.id AND es.source <> 'package_item'
           ) svc ON TRUE
          WHERE e.phase <> 'Cancelled'
            AND (e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date OR (e.event_date IS NULL AND e.date_tbd))
          ORDER BY e.event_date NULLS FIRST, e.start_time
          LIMIT 25`,
      ),
      pool.query(
        `SELECT t.id, t.event_id, t.department, t.title, t.status, t.blocked_reason
           FROM event_tasks t
           JOIN events e ON e.id = t.event_id
          WHERE t.status <> 'done'
          ORDER BY e.event_date, t.department
          LIMIT 40`,
      ),
      pool.query(
        `SELECT d.id, d.event_id, d.version, d.status, d.created_at
           FROM designs d WHERE d.status = 'pending' ORDER BY d.created_at LIMIT 10`,
      ),
      // Paid shop orders (printed / digital goods) — they have no party date, so
      // they surface on Home as their own light-purple items with a delivery date.
      // Only the ones still to do: once the design has been SENT the order is
      // finished (it used to stay on everyone's Home "Upcoming" forever, sorted
      // first by its old ready-by date).
      pool.query(
        `SELECT o.id, o.total_fils, o.cart, o.created_at, c.name AS customer
           FROM orders o JOIN customers c ON c.id = o.customer_id
           LEFT JOIN shop_designs d ON d.order_id = o.id
          WHERE o.kind = 'shop' AND o.status = 'paid'
            AND COALESCE(d.status, 'awaiting_design') <> 'sent'
          ORDER BY o.created_at DESC LIMIT 20`,
      ),
    ]);

    const staffCtx = (request as any).staff as { id?: string; role?: string };
    const canSeeShopMoney = staffCtx?.role === 'owner' || staffCtx?.role === 'manager';
    // Shop orders are designed + sent by the office (the shop-order drawer is
    // Manager + Owner only), so the crew's Home doesn't list rows they can't open.
    const shopRows = canSeeShopMoney ? shopOrders.rows : [];
    // Resolve shop item names from the catalogue (cart stores serviceId only).
    const shopCfg = shopRows.length ? await loadConfig() : null;
    const k = kpis.rows[0];
    // "Open tasks" means different things by role: an employee/driver sees THEIR
    // own unfinished prep tasks, not the business-wide department-task count.
    let openTasksCount = k.open_tasks;
    // The signed-in person's OWN unfinished tasks — used for the Tasks tab badge
    // (everyone, incl. owner/manager, so the badge is "my open tasks", not the
    // business-wide department count).
    let myOpenTasks = 0;
    if (staffCtx?.id) {
      const mine = await pool.query(
        `SELECT count(DISTINCT pt.id)::int c FROM prep_tasks pt
           JOIN prep_task_staff ps ON ps.task_id = pt.id
          WHERE ps.member_id = $1 AND pt.status <> 'completed'`,
        [staffCtx.id],
      );
      myOpenTasks = mine.rows[0].c;
      if (staffCtx.role === 'employee' || staffCtx.role === 'driver') openTasksCount = myOpenTasks;
    }
    return {
      kpis: {
        eventsToday: k.events_today,
        bookingsThisMonth: k.bookings_month,
        // Revenue is the Owner's number only — managers and staff don't see money.
        revenueThisMonthDisplay: (request as any).staff?.role === 'owner' ? formatAed(Number(k.revenue_month)) : null,
        openTasks: openTasksCount,
        myOpenTasks,
        needsReview: k.needs_review,
        processing: k.processing,
      },
      // Employees & drivers don't see money — strip each event's total (was leaked).
      events: events.rows.map((e) => {
        const hideMoney = (request as any).staff?.role === 'employee' || (request as any).staff?.role === 'driver';
        return { ...e, total_fils: hideMoney ? null : e.total_fils, totalDisplay: hideMoney ? null : formatAed(Number(e.total_fils)) };
      }),
      tasks: tasks.rows,
      pendingDesignApprovals: approvals.rows,
      shopOrders: shopRows.map((o) => {
        const cart = (o.cart ?? {}) as { items?: Array<{ serviceId?: string; name?: string; title?: string; quantity?: number }>; readyBy?: string; emirate?: string };
        const items = Array.isArray(cart.items)
          ? cart.items.map((i) => (i.serviceId ? shopCfg?.services.get(i.serviceId)?.name : null) || i.name || i.title || i.serviceId).filter(Boolean)
          : [];
        // Delivery date: the customer's chosen ready-by, else 3 days from the
        // order date (digital / printed goods lead time).
        const created = new Date(o.created_at);
        const readyBy = cart.readyBy ?? new Date(created.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
        return {
          id: o.id,
          customer: o.customer,
          itemsLabel: items.join(', ') || 'Shop order',
          readyBy,
          emirate: cart.emirate ?? null,
          createdAt: o.created_at,
          totalDisplay: canSeeShopMoney ? formatAed(Number(o.total_fils)) : null,
        };
      }),
      integrations: integrationStatus(),
    };
  });

  /* --------------------------- Staff assignment ------------------- */
  // Auto-assign internal staff for one event (rebuilds the plan). Manager+Owner.
  app.post('/api/admin/staffing/assign/:eventId', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const plan = await assignStaffForEvent(eventId);
    if (!plan) return reply.status(404).send({ error: 'not_found' });
    return plan;
  });
  // The saved plan for an event.
  app.get('/api/admin/staffing/:eventId', async (request) =>
    getStaffingPlan((request.params as { eventId: string }).eventId));
  // One-time / bulk: assign staff for every upcoming, non-cancelled event.
  app.post('/api/admin/staffing/assign-all', async () => {
    const { rows } = await pool.query(
      `SELECT id FROM events WHERE phase <> 'Cancelled' AND event_date >= CURRENT_DATE ORDER BY event_date`,
    );
    const results: Array<{ eventId: string; shortages: number }> = [];
    for (const r of rows) {
      const plan = await assignStaffForEvent(r.id);
      if (plan) results.push({ eventId: r.id, shortages: plan.shortages });
    }
    return { assigned: results.length, results };
  });
  // Staffing mode: 'auto' (system picks the crew) vs 'manual' (owner/Marsha pick
  // every slot by hand). GET reads it; POST sets it AND re-plans every upcoming
  // event so the change takes effect immediately (auto→manual opens the slots,
  // manual→auto fills them). Owner/Manager only.
  app.get('/api/admin/staffing-mode', async () => {
    const { getStaffingMode } = await import('../domain/staffing.js');
    return { mode: await getStaffingMode() };
  });
  app.post('/api/admin/staffing-mode', async (request, reply) => {
    const actor = (request as any).staff as { name?: string; role?: string } | undefined;
    if (!actor || !['owner', 'manager'].includes(String(actor.role))) {
      return reply.status(403).send({ error: 'forbidden' });
    }
    const { mode } = (request.body ?? {}) as { mode?: string };
    if (mode !== 'auto' && mode !== 'manual') return reply.status(400).send({ error: 'invalid_mode' });
    const { setStaffingMode } = await import('../domain/staffing.js');
    const saved = await setStaffingMode(mode, actor.name || 'owner');
    // Re-plan every upcoming event under the new mode.
    const { rows } = await pool.query(
      `SELECT id FROM events WHERE phase <> 'Cancelled' AND event_date >= CURRENT_DATE ORDER BY event_date`,
    );
    let replanned = 0;
    for (const r of rows) { if (await assignStaffForEvent(r.id)) replanned++; }
    return { mode: saved, replanned };
  });
  // The drivers roster (Shan + freelance own-car / van drivers) — for the driver
  // slot's picker. Names feed the part-timer input; the number lets WhatsApp
  // reach whoever is assigned.
  app.get('/api/admin/drivers', async (request, reply) => {
    // Driver roster (staff PII) → owner/manager only (feeds the staffing UI).
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const { rows } = await pool.query(
      `SELECT id, name, kind, (phone IS NOT NULL) AS has_phone FROM drivers WHERE active ORDER BY (kind <> 'main'), name`,
    );
    return rows;
  });
  // The internal crew (for the manual-override picker). Pass ?eventId=… to get
  // each member flagged `busy` (unavailable for that event) so the picker can
  // hide anyone already booked at that time (drivers exempt), on leave, or off.
  app.get('/api/admin/staffing-crew', async (request) => {
    const { eventId } = (request.query ?? {}) as { eventId?: string };
    const { listInternalStaff } = await import('../domain/staffing.js');
    return listInternalStaff(eventId || undefined);
  });
  // Manual role requirements the team adds for an event the engine can't read
  // (e.g. a custom offer). Setting a role re-runs the plan; count 0 removes it.
  app.get('/api/admin/staffing/:eventId/requirements', async (request) => {
    const { getManualRequirements } = await import('../domain/staffing.js');
    return getManualRequirements((request.params as { eventId: string }).eventId);
  });
  app.post('/api/admin/staffing/:eventId/requirements', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const { role, count } = (request.body ?? {}) as { role?: string; count?: number };
    const ROLES = ['balloon_artist', 'clown', 'face_painting', 'helper', 'balloon_twisting', 'staff', 'driver', 'pt_driver', 'design', 'mascot', 'brides_corner'];
    if (!role || !ROLES.includes(role)) return reply.status(400).send({ error: 'invalid_role' });
    const { setManualRequirement } = await import('../domain/staffing.js');
    const plan = await setManualRequirement(eventId, role, Math.max(0, Math.min(10, Number(count) || 0)));
    if (!plan) return reply.status(404).send({ error: 'not_found' });
    return plan;
  });
  // Suppress an auto-planned role the owner doesn't want (e.g. an optional Helper).
  // Each call removes one more of that role; restore clears the suppression. Kept
  // under /staffing so the Manager+Owner gate above applies, like the other routes.
  app.get('/api/admin/staffing/:eventId/removed', async (request) => {
    const { getRemovedStaff } = await import('../domain/staffing.js');
    return getRemovedStaff((request.params as { eventId: string }).eventId);
  });
  app.post('/api/admin/staffing/:eventId/remove', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const { role } = (request.body ?? {}) as { role?: string };
    if (!role) return reply.status(400).send({ error: 'invalid_role' });
    const { getRemovedStaff, setRemovedStaff } = await import('../domain/staffing.js');
    const current = await getRemovedStaff(eventId);
    const currentN = Number(current.find((r: any) => r.role === role)?.n ?? 0);
    const plan = await setRemovedStaff(eventId, role, currentN + 1);
    if (!plan) return reply.status(404).send({ error: 'not_found' });
    return plan;
  });
  app.post('/api/admin/staffing/:eventId/restore', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const { role } = (request.body ?? {}) as { role?: string };
    if (!role) return reply.status(400).send({ error: 'invalid_role' });
    const { setRemovedStaff } = await import('../domain/staffing.js');
    const plan = await setRemovedStaff(eventId, role, 0);
    if (!plan) return reply.status(404).send({ error: 'not_found' });
    return plan;
  });
  // Confirm a part-timer's name for an open slot → status "Confirmed – [Name]".
  app.post('/api/admin/staffing/slot/:slotId/confirm', async (request, reply) => {
    const { slotId } = request.params as { slotId: string };
    const { name, eventId, role, slot } = (request.body ?? {}) as { name?: string; eventId?: string; role?: string; slot?: number };
    if (!name || !name.trim()) return reply.status(400).send({ error: 'name_required' });
    const { confirmPartTimeSlot } = await import('../domain/staffing.js');
    const res = await confirmPartTimeSlot(slotId, name, { eventId, role, slot });
    if (!res) return reply.status(404).send({ error: 'not_found' });
    return getStaffingPlan(res.eventId);
  });
  // Manually assign an internal staff member to a slot (owner/manager override).
  app.post('/api/admin/staffing/slot/:slotId/assign', async (request, reply) => {
    const { slotId } = request.params as { slotId: string };
    const { assigneeId, eventId, role, slot } = (request.body ?? {}) as { assigneeId?: string; eventId?: string; role?: string; slot?: number };
    if (!assigneeId) return reply.status(400).send({ error: 'assignee_required' });
    const { overrideSlotAssignee } = await import('../domain/staffing.js');
    const res = await overrideSlotAssignee(slotId, assigneeId, { eventId, role, slot });
    if (!res) return reply.status(404).send({ error: 'not_found' });
    return getStaffingPlan(res.eventId);
  });

  /* --------------------------- Pre-event prep --------------------- */
  // Internal only. The customer never sees any of this.
  app.get('/api/admin/prep/:eventId', async (request) => {
    const { getPrepPlan } = await import('../domain/prep.js');
    return getPrepPlan((request.params as { eventId: string }).eventId);
  });
  app.post('/api/admin/prep/:eventId/generate', async (request, reply) => {
    const { generatePrepTasks, getPrepPlan } = await import('../domain/prep.js');
    const r = await generatePrepTasks((request.params as { eventId: string }).eventId);
    if (!r) return reply.status(404).send({ error: 'not_found' });
    return getPrepPlan(r.eventId);
  });
  app.post('/api/admin/prep/generate-all', async () => {
    const { generatePrepTasks } = await import('../domain/prep.js');
    const { rows } = await pool.query(
      `SELECT id FROM events WHERE phase <> 'Cancelled' AND event_date >= CURRENT_DATE ORDER BY event_date`,
    );
    let created = 0; let events = 0;
    for (const r of rows) {
      const res = await generatePrepTasks(r.id);
      if (res) { created += res.created; events++; }
    }
    return { events, created };
  });
  app.get('/api/admin/prep-board', async () => {
    const { getPrepByPerson } = await import('../domain/prep.js');
    return getPrepByPerson();
  });
  app.get('/api/admin/prep-events', async () => {
    const { getPrepEvents } = await import('../domain/prep.js');
    return getPrepEvents();
  });
  app.get('/api/admin/prep-mine', async (request) => {
    const { getPrepTasksForMember } = await import('../domain/prep.js');
    const staff = (request as any).staff as { id?: string };
    return staff.id ? getPrepTasksForMember(staff.id) : [];
  });
  // Owner/Manager assigns a standalone manual task (no event) to staff members,
  // with an optional deadline + note. Shows in their "My tasks" + notifies them.
  app.post('/api/admin/prep/task/manual', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const b = (request.body ?? {}) as { title?: string; memberIds?: string[]; dueDate?: string; note?: string };
    const { createManualTask } = await import('../domain/prep.js');
    const r = await createManualTask({
      title: String(b.title ?? ''),
      memberIds: Array.isArray(b.memberIds) ? b.memberIds : [],
      dueDate: b.dueDate ?? null,
      note: b.note ?? null,
      actor: String(staff?.name ?? 'owner'),
      notify: true,
    });
    if (!r) return reply.status(400).send({ error: 'invalid', message: 'title and at least one assignee are required' });
    return { ok: true, id: r.id };
  });
    // Employees may act only on prep tasks ASSIGNED to them; owner/manager on any.
    const prepTaskIsMine = async (taskId: string, req: any): Promise<boolean> => {
      const role = req?.staff?.role;
      if (role === 'owner' || role === 'manager') return true;
      const { rows } = await pool.query(
        `SELECT 1 FROM prep_task_staff WHERE task_id = $1 AND member_id = $2`,
        [taskId, req?.staff?.id ?? '__none__'],
      );
      return !!rows[0];
    };
  app.post('/api/admin/prep/task/:taskId/complete', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    if (!(await prepTaskIsMine(taskId, request))) return reply.status(403).send({ error: 'forbidden', message: 'You can only update tasks assigned to you.' });
    const b = (request.body ?? {}) as { completedBy?: string; photoUrl?: string; completedAt?: string };
    const { completePrepTask } = await import('../domain/prep.js');
    const actor = String((request as any).staff?.name ?? 'staff');
    // A task ticked off while the phone was offline arrives later: keep the time
    // the employee actually did it (only within the last 7 days, never future).
    const at = b.completedAt ? new Date(b.completedAt) : null;
    const completedAt = at && !isNaN(at.getTime()) && at.getTime() <= Date.now() + 60_000 && at.getTime() >= Date.now() - 7 * 86400_000
      ? new Date(Math.min(at.getTime(), Date.now())) : undefined;
    const r = await completePrepTask(taskId, { completedBy: b.completedBy ?? actor, photoUrl: b.photoUrl, actor, completedAt });
    if (!r) return reply.status(404).send({ error: 'not_found' });
    const { getPrepPlan } = await import('../domain/prep.js');
    return getPrepPlan(r.eventId);
  });
  app.post('/api/admin/prep/task/:taskId/status', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    if (!(await prepTaskIsMine(taskId, request))) return reply.status(403).send({ error: 'forbidden', message: 'You can only update tasks assigned to you.' });
    const b = (request.body ?? {}) as { status?: string; note?: string };
    const { setPrepTaskStatus } = await import('../domain/prep.js');
    const r = await setPrepTaskStatus(taskId, String(b.status), b.note ?? null, String((request as any).staff?.name ?? 'staff'));
    if (!r) return reply.status(400).send({ error: 'invalid' });
    const { getPrepPlan } = await import('../domain/prep.js');
    return getPrepPlan(r.eventId);
  });
  app.post('/api/admin/prep/task/:taskId/checklist', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    if (!(await prepTaskIsMine(taskId, request))) return reply.status(403).send({ error: 'forbidden', message: 'You can only update tasks assigned to you.' });
    const b = (request.body ?? {}) as { index?: number; done?: boolean };
    const { togglePrepChecklist } = await import('../domain/prep.js');
    const r = await togglePrepChecklist(taskId, Number(b.index), !!b.done);
    if (!r) return reply.status(404).send({ error: 'not_found' });
    return r;
  });
  app.post('/api/admin/prep/task/:taskId/assignees', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    // Reassigning who does a task is a management action — not something one
    // employee may do to another's work.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Only the owner or a manager can reassign tasks.' });
    const b = (request.body ?? {}) as { memberIds?: string[] };
    const { setPrepAssignees } = await import('../domain/prep.js');
    const r = await setPrepAssignees(taskId, Array.isArray(b.memberIds) ? b.memberIds : [], String((request as any).staff?.name ?? 'staff'));
    if (!r) return reply.status(404).send({ error: 'not_found' });
    const { getPrepPlan } = await import('../domain/prep.js');
    return getPrepPlan(r.eventId);
  });

  /* --------------------------- WhatsApp leads --------------------- */

  /**
   * Every enquiry that came in on WhatsApp, newest first.
   *
   * This is the list the ad account cannot produce: it carries the party
   * date, the emirate, whether the customer confirmed, and the ad that
   * started the conversation.
   */
  app.get('/api/admin/whatsapp/leads', async (request, reply) => {
    // Every row is a customer phone number. Same rule as the shop orders and
    // the event list: drivers and employees never see the whole PII list.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const q = request.query as { status?: string; limit?: string };
    return {
      leads: await listLeads({
        status: q.status && q.status !== 'all' ? q.status : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
      agentMode: agentMode(),
      connected: whatsappEnabled(),
    };
  });

  /**
   * Conversation → confirmation → booking, plus the same split by emirate.
   *
   * The emirate split is the one that decides real money: Abu Dhabi takes
   * the largest share of ad spend, and until now nothing could say whether
   * those enquiries ever became parties.
   */
  app.get('/api/admin/whatsapp/funnel', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    return leadFunnel();
  });

  /**
   * One lead's conversation, plus whether a free-form reply is still allowed.
   *
   * A Cloud API number cannot be opened in the WhatsApp phone app, so without
   * this the team can read an enquiry on the Leads screen and have no way to
   * answer it. This is the other half of that screen.
   */
  app.get('/api/admin/whatsapp/leads/:phone/messages', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { phone } = request.params as { phone: string };
    const [messages, window] = await Promise.all([leadMessages(phone), replyWindow(phone)]);
    return { messages, window };
  });

  /** Send a reply as the team. Never blocked by the agent's off switch. */
  app.post('/api/admin/whatsapp/leads/:phone/reply', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    // Owner, 29 Nov: customers must get the reply from the company number 0777 (360dialog),
    // never from Sheikha's staff number 4077. No 0777 sending → refuse, never fall back to 4077.
    const { d360Ready, sendFrom0777 } = await import('../integrations/d360.js');
    if (!(await d360Ready())) return reply.status(409).send({ error: 'whatsapp_disabled', message: 'Replying from 0777 is not connected yet.' });
    const { phone } = request.params as { phone: string };
    const parsed = z.object({ body: z.string().trim().min(1).max(4000) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const window = await replyWindow(phone);
    if (!window.open) {
      return reply.status(409).send({
        error: 'window_closed',
        message:
          'More than 24 hours have passed since this customer last wrote. WhatsApp only allows an approved template after that.',
      });
    }

    const res = await sendFrom0777(phone.replace(/\D/g, ''), parsed.data.body);
    if (!res.ok) return reply.status(502).send({ error: 'send_failed', message: res.error });
    await recordOutboundMessage({
      phone,
      body: parsed.data.body,
      messageId: res.messageId ?? null,
      sentBy: 'staff',
    });
    if (res.messageId) await pool.query(`UPDATE whatsapp_messages SET line = '0777' WHERE wa_message_id = $1`, [res.messageId]).catch(() => {});
    return { ok: true, messages: await leadMessages(phone) };
  });

  // ── AI Studio (sales drafts, event designer, marketing). Drafts only: the
  // AI never sends anything — a person reviews the text and presses Send.
  const aiGuard = (request: any, reply: any) => {
    const role = request.staff?.role;
    if (role !== 'owner' && role !== 'manager') { reply.status(403).send({ error: 'forbidden' }); return false; }
    return true;
  };
  app.post('/api/admin/ai/sales/draft', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    const parsed = z.object({ phone: z.string().trim().min(6).max(20), mode: z.enum(['reply', 'followup']).default('reply') }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return aiStudio.salesDraft(parsed.data.phone, parsed.data.mode);
  });
  app.get('/api/admin/ai/sales/followups', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    return { leads: await aiStudio.salesFollowups() };
  });
  app.post('/api/admin/ai/design', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    const parsed = designSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return aiStudio.designParty(parsed.data);
  });
  app.get('/api/admin/ai/occasions', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    return { occasions: aiStudio.upcomingOccasions(14) };
  });
  app.post('/api/admin/ai/marketing/ideas', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    const parsed = z.object({
      occasion: z.string().max(60).nullable().optional(), topic: z.string().max(300).nullable().optional(),
      goal: z.string().max(300).nullable().optional(), lang: z.enum(['en', 'ar']).default('ar'),
    }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return aiStudio.marketingIdeas(parsed.data);
  });
  app.get('/api/admin/ai/marketing/ad-results', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    const days = Number((request.query as any)?.days) || 90;
    return aiStudio.adResults(days);
  });
  app.post('/api/admin/ai/marketing/verdict', async (request, reply) => {
    if (!aiGuard(request, reply)) return;
    const b = (request.body ?? {}) as any;
    return aiStudio.adVerdict(Number(b.days) || 90, b.lang === 'en' ? 'en' : 'ar');
  });

  /**
   * Owner turns the auto-reply assistant on or off from the dashboard — no
   * redeploy. 'off' = listen only (default), 'greet' = one welcome reply to a
   * brand-new enquiry, 'full' = also answer catalogue questions. Sensitive
   * asks (refunds, discounts, prices) always hand off to a human, in every mode.
   */
  app.post('/api/admin/whatsapp/agent-mode', async (request, reply) => {
    const staff = (request as any).staff;
    if (staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const parsed = z.object({ mode: z.enum(['off', 'greet', 'full']) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    await setAgentMode(parsed.data.mode as AgentMode, staff.name || staff.id || 'owner');
    return { ok: true, agentMode: parsed.data.mode };
  });

  /**
   * The owner "teaches" the assistant: free-text house knowledge (parking,
   * setup time, what's included, common questions, our tone) that gets injected
   * into the AI's prompt so it answers in our words. Prices always come from the
   * live catalogue, never from here.
   */
  app.get('/api/admin/whatsapp/knowledge', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const r = await pool.query<{ value: any }>(`SELECT value FROM settings WHERE key = 'whatsapp_agent_knowledge'`);
    return { knowledge: typeof r.rows[0]?.value === 'string' ? r.rows[0].value : '' };
  });

  app.post('/api/admin/whatsapp/knowledge', async (request, reply) => {
    const staff = (request as any).staff;
    if (staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const parsed = z.object({ knowledge: z.string().max(8000) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    await pool.query(
      `INSERT INTO settings (key, value, updated_by) VALUES ('whatsapp_agent_knowledge', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [JSON.stringify(parsed.data.knowledge), staff.name || staff.id || 'owner'],
    );
    return { ok: true };
  });

  /**
   * Preview what the assistant WOULD reply to a message — without sending
   * anything to a customer. Lets the owner read the bot's answers and judge
   * their quality before switching it live.
   */
  app.post('/api/admin/whatsapp/preview', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const parsed = z.object({ text: z.string().trim().min(1).max(1500) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return previewReply(parsed.data.text);
  });

  /**
   * Backfill leads from outside this system.
   *
   * The team labelled WhatsApp chats by hand for years — "Order complete",
   * "New order" — and named each contact after the party date. That record is
   * the only place the booking truth ever lived, so this pulls it in rather
   * than starting the history at zero.
   */
  app.post('/api/admin/whatsapp/leads/import', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const schema = z.object({
      leads: z
        .array(
          z.object({
            phone: z.string().trim().min(6).max(24),
            name: z.string().trim().max(160).nullish(),
            eventDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .nullish(),
            emirate: z.string().trim().max(40).nullish(),
            status: z.enum(['new', 'quoted', 'confirmed', 'booked', 'lost']).nullish(),
            notes: z.string().trim().max(500).nullish(),
          }),
        )
        .min(1)
        .max(1000),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return importLeads(parsed.data.leads);
  });

  /* ------------------------------ Events -------------------------- */

  app.get('/api/admin/events', async (request) => {
    const { status } = request.query as { status?: string };
    // A driver may only see the events they're assigned to — never the whole
    // customer/PII list. Everyone else (owner/manager/employee) sees all.
    const staff = (request as any).staff as { id?: string; role?: string };
    const driverOnly = staff?.role === 'driver';
    // Employees (and drivers) never see order money — that's owner/manager only.
    const hideMoney = staff?.role === 'employee' || staff?.role === 'driver';
    const { rows } = await pool.query(
      `SELECT e.id, e.event_date, e.date_tbd, e.start_time, e.base_end_time, e.phase, e.emirate,
              e.celebration_type, e.custom_theme, th.name AS theme_name, o.cart,
              c.name AS customer, c.phone, o.id AS order_id,
              o.status AS order_status, o.total_fils,
              p.name AS package_name, svc.names AS ordered_services,
              (SELECT fr.number FROM finance_receipts fr
                WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                ORDER BY (fr.event_id = e.id) DESC, fr.id LIMIT 1) AS receipt_number
         FROM events e
         JOIN customers c ON c.id = e.customer_id
         JOIN orders o ON o.id = e.order_id
         LEFT JOIN packages p ON p.id = e.package_id
         LEFT JOIN themes th ON th.id = e.theme_id
         LEFT JOIN LATERAL (
           SELECT string_agg(es.label, ', ' ORDER BY es.id) AS names
             FROM event_services es WHERE es.event_id = e.id AND es.source <> 'package_item'
         ) svc ON TRUE
        WHERE ($1::text IS NULL OR o.status = $1)
          AND ($2::text IS NULL OR EXISTS (
                SELECT 1 FROM event_team et WHERE et.event_id = e.id AND et.member_id = $2))
        -- Upcoming + TBD events first (soonest first), then past most-recent
        -- first. A plain ASC+LIMIT put the OLDEST history first and silently
        -- cut off real upcoming events once the table grew past the limit.
        ORDER BY (e.date_tbd OR e.event_date >= CURRENT_DATE) DESC,
                 e.event_date ASC, e.start_time ASC
        LIMIT 500`,
      [status ?? null, driverOnly ? (staff?.id ?? '__none__') : null],
    );
    return rows.map((r) => {
      const cart = (r.cart ?? {}) as { eventFor?: string; customTheme?: string };
      return {
        ...r,
        cart: undefined,
        eventFor: cart.eventFor ?? null,
        theme_name: r.theme_name ?? cart.customTheme ?? null,
        // Booking reference the team + customer see: matches the sales-receipt
        // number (which continues the QuickBooks series), prefixed EV-.
        reference: r.receipt_number ? `EV-${r.receipt_number}` : r.id,
        total_fils: hideMoney ? null : r.total_fils,
        totalDisplay: hideMoney ? null : formatAed(Number(r.total_fils)),
      };
    });
  });

  app.get('/api/admin/events/:eventId', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // Drivers can only open an event they're on.
    const staff = (request as any).staff as { id?: string; role?: string };
    if (staff?.role === 'driver') {
      const { rows: onCrew } = await pool.query(
        `SELECT 1 FROM event_team WHERE event_id = $1 AND member_id = $2`,
        [eventId, staff?.id ?? '__none__'],
      );
      if (!onCrew[0]) return reply.status(403).send({ error: 'forbidden' });
    }
    const { rows } = await pool.query(
      `SELECT e.*, c.name AS customer, c.phone, c.backup_phone, c.email, o.id AS order_id,
              o.status AS order_status, o.total_fils, o.quote, o.cart,
              th.name AS theme_name,
              (SELECT fr.number FROM finance_receipts fr
                WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                ORDER BY (fr.event_id = e.id) DESC, fr.id LIMIT 1) AS receipt_number,
              -- The guest-of-honour's age lives on the receipt but the team needs
              -- to see it on the event page too (for prep/theme sizing).
              (SELECT fr.age FROM finance_receipts fr
                WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                ORDER BY (fr.event_id = e.id) DESC, fr.id LIMIT 1) AS age,
              cx.cancelled_by, cx.reason AS cancellation_note, cx.total_paid_fils AS cx_total_paid,
              cx.delivery_fils AS cx_delivery, cx.non_refundable_fils AS cx_non_refundable,
              cx.party_value_fils AS cx_party_value, cx.refund_percent, cx.refund_amount_fils,
              cx.refund_status, cx.refund_reference, cx.processed_at AS refund_processed_at
         FROM events e
         JOIN customers c ON c.id = e.customer_id
         JOIN orders o ON o.id = e.order_id
         LEFT JOIN themes th ON th.id = e.theme_id
         LEFT JOIN cancellations cx ON cx.order_id = o.id
        WHERE e.id = $1`,
      [eventId],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });

    const [services, tasks, team, holds, messages, photos, orders, payments, rating, tips, designs, gallery] =
      await Promise.all([
      pool.query(`SELECT es.*, s.category_id FROM event_services es LEFT JOIN services s ON s.id = es.service_id WHERE es.event_id = $1 ORDER BY es.id`, [eventId]),
      pool.query(`SELECT * FROM event_tasks WHERE event_id = $1 ORDER BY department, id`, [eventId]),
      // The crew for THIS event, read live from the actual assignments
      // (event_staff) — internal assignees AND confirmed part-timer names — so
      // it always matches Team assignment above (event_team, member-only, could
      // drift after a manual override / part-timer swap).
      pool.query(
        `SELECT id, name, color, job_title, event_role, is_leader FROM (
           SELECT DISTINCT ON (grp) grp AS id, name, color, job_title, event_role, is_leader
             FROM (
               SELECT
                 -- One row per PERSON (by name): someone on two roles, or listed
                 -- both internally and as a part-timer, appears once.
                 lower(COALESCE(m.name, es.part_time_name)) AS grp,
                 COALESCE(m.name, es.part_time_name) AS name,
                 m.color AS color,
                 COALESCE(m.job_title, initcap(replace(es.role, '_', ' ')) ||
                   CASE WHEN es.assignee_id IS NULL THEN ' · part-timer' ELSE '' END) AS job_title,
                 es.role AS event_role,
                 es.is_leader AS is_leader,
                 (m.id IS NOT NULL) AS internal
               FROM event_staff es
               LEFT JOIN team_members m ON m.id = es.assignee_id
               WHERE es.event_id = $1
                 AND (es.assignee_id IS NOT NULL OR (es.part_time_name IS NOT NULL AND es.status = 'confirmed'))
             ) x
            ORDER BY grp, is_leader DESC, internal DESC
         ) y
         ORDER BY is_leader DESC, (event_role IN ('driver','pt_driver')) ASC, name`,
        [eventId],
      ),
      pool.query(
        `SELECT h.*, a.name, a.variant FROM inventory_holds h
           JOIN inventory_assets a ON a.code = h.asset_code
          WHERE h.event_id = $1 ORDER BY a.name`,
        [eventId],
      ),
      pool.query(`SELECT * FROM messages WHERE event_id = $1 ORDER BY created_at`, [eventId]),
      pool.query(`SELECT * FROM event_setup_photos WHERE event_id = $1`, [eventId]),
      pool.query(`SELECT * FROM orders WHERE event_id = $1 OR id = $2 ORDER BY created_at`, [
        eventId,
        rows[0].order_id,
      ]),
      pool.query(
        `SELECT p.* FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE o.event_id = $1 OR o.id = $2 ORDER BY p.created_at`,
        [eventId, rows[0].order_id],
      ),
      pool.query(`SELECT stars, feedback, created_at FROM event_ratings WHERE event_id = $1`, [
        eventId,
      ]),
      pool.query(
        `SELECT t.id, t.amount_fils, t.status, t.created_at, t.member_id, m.name AS member_name
           FROM tips t LEFT JOIN team_members m ON m.id = t.member_id
          WHERE t.event_id = $1 AND t.status = 'paid' ORDER BY t.created_at`,
        [eventId],
      ),
      pool.query(`SELECT * FROM designs WHERE event_id = $1 ORDER BY version DESC`, [eventId]),
      pool.query(`SELECT id, url, uploaded_by, to_char(created_at,'YYYY-MM-DD') AS created FROM event_photos WHERE event_id = $1 ORDER BY created_at DESC`, [eventId]),
    ]);

    const result: any = {
      event: {
        ...rows[0],
        // Booking reference matching the sales-receipt number (EV-<number>).
        reference: rows[0].receipt_number ? `EV-${rows[0].receipt_number}` : rows[0].id,
        totalDisplay: formatAed(Number(rows[0].total_fils)),
        // Theme name for display: the catalogue theme, or a free-typed custom one.
        theme_name: rows[0].theme_name ?? ((rows[0].cart as { customTheme?: string } | null)?.customTheme ?? null),
        // Who the party is for — distinct from the account holder (#23/#24).
        eventFor: (rows[0].cart as { eventFor?: string } | null)?.eventFor ?? null,
        // Reference images the team attached when they built a manual order —
        // shown on the job so the design team has them.
        referenceImages: (rows[0].cart as { referenceImages?: string[] } | null)?.referenceImages ?? [],
        // Exact location for driver routing (#driver / Google Maps link). Prefer
        // the event's own pin (which the team can set/edit) over the original
        // cart pin, so an edited or newly-added location wins.
        mapPin: (Number(rows[0].map_lat) !== 0 || Number(rows[0].map_lng) !== 0)
          ? { lat: Number(rows[0].map_lat), lng: Number(rows[0].map_lng) }
          : ((rows[0].cart as { mapPin?: { lat: number; lng: number } } | null)?.mapPin ?? null),
        // A free-text address / Maps link the team set for this event.
        locationNote: rows[0].location_note ?? null,
        addressDetails:
          (rows[0].cart as { address?: { details?: string } } | null)?.address?.details ?? null,
        // Full structured address (area / street / villa) so ops can find the
        // exact door, not just the free-text note (#M3).
        address:
          (rows[0].cart as { address?: Record<string, string> } | null)?.address ?? null,
        // Cancellation + refund (present only when the order was cancelled).
        cancellation: rows[0].refund_status
          ? {
              cancelledBy: rows[0].cancelled_by,
              reason: rows[0].cancellation_note,
              totalPaidFils: Number(rows[0].cx_total_paid ?? 0),
              totalPaidDisplay: formatAed(Number(rows[0].cx_total_paid ?? 0)),
              deliveryFils: Number(rows[0].cx_delivery ?? 0),
              nonRefundableFils: Number(rows[0].cx_non_refundable ?? 0),
              partyValueFils: Number(rows[0].cx_party_value ?? 0),
              refundPercent: Number(rows[0].refund_percent ?? 0),
              refundAmountFils: Number(rows[0].refund_amount_fils ?? 0),
              refundAmountDisplay: formatAed(Number(rows[0].refund_amount_fils ?? 0)),
              refundStatus: rows[0].refund_status,
              refundReference: rows[0].refund_reference,
              processedAt: rows[0].refund_processed_at,
            }
          : null,
      },
      services: services.rows,
      gallery: gallery.rows,
      tasks: tasks.rows,
      team: team.rows,
      // Who leads this event, and whether the person viewing IS that leader — only
      // the leader may advance the status or message the customer.
      leaderId: (team.rows.find((m: any) => m.is_leader)?.id) ?? null,
      leaderName: (team.rows.find((m: any) => m.is_leader)?.name) ?? null,
      isLeader: !!staff?.id && team.rows.some((m: any) => m.is_leader && m.id === staff.id),
      reservations: holds.rows,
      messages: messages.rows,
      setupPhotos: photos.rows,
      orders: orders.rows.map((o) => ({ ...o, totalDisplay: formatAed(Number(o.total_fils)) })),
      payments: payments.rows,
      rating: rating.rows[0] ?? null,
      tips: tips.rows.map((t) => ({ ...t, amountDisplay: formatAed(Number(t.amount_fils)) })),
      designs: designs.rows,
    };

    // Employees (and drivers) do their job without seeing any money — strip
    // every price, total, payment and refund figure. Owner/manager see it all.
    if (staff?.role === 'employee' || staff?.role === 'driver') {
      result.event.total_fils = null;
      result.event.totalDisplay = null;
      result.event.quote = null;
      result.event.cancellation = null;
      // The raw cancellation/refund columns ride along on the spread row too.
      for (const k of ['cx_total_paid', 'cx_delivery', 'cx_non_refundable', 'cx_party_value', 'refund_percent', 'refund_amount_fils', 'refund_reference']) {
        delete result.event[k];
      }
      result.services =result.services.map((s: any) => ({ ...s, amount_fils: null }));
      result.orders = result.orders.map((o: any) => ({ ...o, total_fils: null, totalDisplay: null, quote: null }));
      result.payments = [];
      result.tips = result.tips.map((t: any) => ({ ...t, amount_fils: null, amountDisplay: null }));
    }
    return result;
  });

  /** Upload/attach a design image for customer approval. Updates the latest
   *  pending version, or opens the next version pending. */
  app.post('/api/admin/events/:eventId/design', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // Only the event's own crew (or a manager/owner) may post/replace the
    // customer-facing design image — same guard as /phase. Was ungated.
    const dStaff = (request as any).staff as { id?: string; role?: string };
    if (dStaff?.role !== 'owner' && dStaff?.role !== 'manager') {
      const { rows: onCrew } = await pool.query(
        `SELECT 1 FROM event_team WHERE event_id = $1 AND member_id = $2`,
        [eventId, dStaff?.id ?? '__none__'],
      );
      if (!onCrew[0]) return reply.status(403).send({ error: 'forbidden', message: 'You can only update events you are assigned to.' });
    }
    const schema = z.object({ imageUrl: z.string().url() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const { rows: latest } = await pool.query<{ id: number; version: number; status: string }>(
      `SELECT id, version, status FROM designs WHERE event_id = $1 ORDER BY version DESC LIMIT 1`,
      [eventId],
    );
    if (latest[0] && latest[0].status === 'pending') {
      const { rows } = await pool.query(
        `UPDATE designs SET image_url = $2 WHERE id = $1 RETURNING *`,
        [latest[0].id, parsed.data.imageUrl],
      );
      return rows[0];
    }
    const nextVersion = latest[0] ? latest[0].version + 1 : 1;
    const { rows } = await pool.query(
      `INSERT INTO designs (event_id, version, image_url, status) VALUES ($1,$2,$3,'pending')
       ON CONFLICT (event_id, version) DO UPDATE
         SET image_url = EXCLUDED.image_url, status = 'pending', customer_note = NULL, decided_at = NULL
       RETURNING *`,
      [eventId, nextVersion, parsed.data.imageUrl],
    );
    return rows[0];
  });

  app.post('/api/admin/events/:eventId/phase', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // Advancing a phase fires customer-facing messages (on-the-way / arrived /
    // feedback), so it must be the owner/manager or someone actually ON this
    // event's crew — never any employee/driver against any event id.
    const staff = (request as any).staff as { id?: string; role?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') {
      const { rows: onCrew } = await pool.query(
        `SELECT 1 FROM event_team WHERE event_id = $1 AND member_id = $2`,
        [eventId, staff?.id ?? '__none__'],
      );
      if (!onCrew[0]) return reply.status(403).send({ error: 'forbidden', message: 'You can only update events you are assigned to.' });
    }
    const schema = z.object({
      phase: z.enum([
        'Booking Confirmed',
        'Preparing',
        'On The Way',
        'Arrived',
        'Setting Up',
        'Setup Ready',
        'Party Started',
        'Event Completed',
      ]),
      eta: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    // Cancelled is terminal. Advancing a cancelled event back onto the
    // normal timeline would re-open purchases and live tracking for an
    // event that is not happening; use the cancel/reinstate route.
    const { rows: current } = await pool.query(`SELECT phase, date_tbd, event_date FROM events WHERE id = $1`, [eventId]);
    if (!current[0]) return reply.status(404).send({ error: 'not_found' });
    if (isCancelled(current[0].phase)) {
      return reply.status(409).send({
        error: 'event_cancelled',
        message: 'This event is cancelled. Reinstate it before advancing its status.',
      });
    }
    // Ordering guard. A dateless / to-be-scheduled event has no day yet, so it
    // can't have "started" or "completed" — block advancing it there until a
    // date is set. And "Event Completed" is terminal for the live timeline:
    // regressing it re-opens tracking and the review ask, so forbid moving it
    // back to an earlier phase.
    const target = parsed.data.phase;
    const dateless = current[0].date_tbd === true || current[0].event_date == null;
    if (dateless && (target === 'Party Started' || target === 'Event Completed')) {
      return reply.status(409).send({
        error: 'event_undated',
        message: 'Set the event date before marking it started or completed.',
      });
    }
    if (current[0].phase === 'Event Completed' && target !== 'Event Completed') {
      return reply.status(409).send({
        error: 'event_completed',
        message: 'This event is completed and can no longer be moved to an earlier status.',
      });
    }

    const { rows } = await pool.query(
      `UPDATE events SET phase = $2, eta = COALESCE($3, eta) WHERE id = $1 RETURNING *`,
      [eventId, parsed.data.phase, parsed.data.eta ?? null],
    );
    void syncEventToCalendar(eventId);
    // Nudge the customer at the moments that matter most.
    const ev = rows[0];
    if (ev) {
      const line =
        ev.phase === 'On The Way'
          ? `Your Eventana team is on the way!${ev.eta ? ` ETA ${ev.eta}` : ''} 🚐`
          : ev.phase === 'Arrived'
            ? 'Your Eventana team has arrived! 🎉'
            : ev.phase === 'Setup Ready'
              ? 'Everything is set up and ready — enjoy your celebration! ✨'
              : null;
      // Push only on 'Setup Ready', NOT again on 'Party Started' — both used to
      // yield the same line, buzzing the customer twice with an identical message
      // minutes apart. (The email side is already deduped per template below.)
      if (line) void pushToOwner('customer', ev.customer_id, 'Eventana', line, { eventId });
      // Also send an email version so a customer without push still gets the
      // live update. Delivered by the same notification sweep. Idempotent per
      // (event, phase) so re-advancing the same phase doesn't double-send.
      const emailTemplate =
        ev.phase === 'On The Way' ? 'team_on_the_way'
          : ev.phase === 'Arrived' ? 'team_arrived'
            : (ev.phase === 'Setup Ready' || ev.phase === 'Party Started') ? 'setup_ready'
              : null;
      if (emailTemplate) {
        await pool.query(
          `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
           SELECT $1,'email',$2, now(), $3
            WHERE NOT EXISTS (
              SELECT 1 FROM notifications WHERE event_id = $1 AND template = $2)`,
          [eventId, emailTemplate, JSON.stringify({ eventId })],
        );
      }
      // When the party is marked COMPLETE, send the feedback ask right away —
      // both the email AND the WhatsApp — instead of waiting for the day-after
      // schedule. Pull any pending feedback rows to now; if none were scheduled
      // (e.g. an older booking), create both channels now. The delivery sweep
      // then sends them; WhatsApp goes only once its template is enabled.
      // Only pull/fire feedback for an event whose date is today or past — the
      // same guard the in-app popup uses. A future-dated event marked complete
      // early leaves its feedback_request scheduled (event date + 1 day) rather
      // than emailing the customer before the party has happened. A dateless /
      // TBD event is treated as not-yet-due.
      const feedbackDue = ev.phase === 'Event Completed' && (await pool.query(
        `SELECT (event_date IS NOT NULL AND NOT COALESCE(date_tbd, false)
                 AND event_date <= (now() AT TIME ZONE 'Asia/Dubai')::date) AS due
           FROM events WHERE id = $1`,
        [eventId],
      )).rows[0]?.due === true;
      if (feedbackDue) {
        try {
          const pulled = await pool.query(
            `UPDATE notifications SET scheduled_for = now()
              WHERE event_id = $1 AND template = 'feedback_request'
                AND sent_at IS NULL AND whatsapp_sent_at IS NULL AND cancelled_at IS NULL
              RETURNING id`,
            [eventId],
          );
          if (!pulled.rowCount) {
            await pool.query(
              `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
               SELECT $1, v.ch, 'feedback_request', now(), $2::jsonb
                 FROM (VALUES ('email')) v(ch)
                WHERE NOT EXISTS (
                  SELECT 1 FROM notifications n
                   WHERE n.event_id = $1 AND n.template = 'feedback_request' AND n.channel = v.ch AND n.cancelled_at IS NULL)`,
              [eventId, JSON.stringify({ eventId })],
            );
          }
          // Send it NOW instead of waiting for the next 5-minute sweep — the
          // owner wants the feedback ask to reach the customer the moment she
          // taps "Event Complete". Best-effort, in the background.
          void import('../domain/notify.js')
            .then(({ deliverPendingNotifications }) => deliverPendingNotifications())
            .then((r) => request.log.info(`feedback-on-complete: delivered ${r.emails} email(s), ${r.whatsapps} whatsapp(s)`))
            .catch((err) => request.log.error({ err }, 'feedback-on-complete deliver failed'));
        } catch (err) {
          request.log.error({ err }, 'feedback-on-complete failed');
        }
      }
    }
    return ev;
  });

  /**
   * Owner/Manager: send the real customer transactional email templates to a
   * chosen inbox, so the team can review exactly what customers receive. Uses
   * the SAME render + Resend path as production — only the data is a sample and
   * the subject is prefixed so it can't be mistaken for a real booking.
   * (Manager+Owner via the /api/admin/notifications gate.)
   */
  app.post('/api/admin/notifications/test', async (request, reply) => {
    const body = (request.body ?? {}) as { email?: string };
    const email = (body.email ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return reply.status(400).send({ error: 'invalid_email', message: 'Enter a valid email address.' });
    }
    if (!emailEnabled()) {
      return reply
        .status(503)
        .send({ error: 'email_disabled', message: 'Email is not configured on the server (RESEND_API_KEY).' });
    }
    const templates = ['booking_confirmation', 'three_day_reminder', 'event_day', 'team_on_the_way', 'team_arrived', 'setup_ready', 'feedback_request', 'event_cancelled'];
    // Realistic sample: a parent (the customer we greet) booking for their child
    // (the guest of honour). Real emails use the booking's own customer name.
    const sample: EmailRow = {
      id: 0,
      template: '',
      event_id: 'EV-2026-0123',
      event_date: '2026-09-15',
      start_time: '16:00:00',
      emirate: 'Dubai',
      eta: '3:30 PM',
      customer_name: 'Mariam',
      customer_email: email,
      celebration_type: 'kids', // stored as an id; email maps it to "Kids Birthday"
      custom_theme: false,
      package_name: 'Princess Castle',
      cart: { eventFor: 'Sara' },
      total_fils: 185000,
      quote: {
        lines: [
          { label: 'Princess Castle package', quantity: 1, amountFils: 150000 },
          { label: 'Balloon Garland add-on', quantity: 1, amountFils: 25000 },
          { label: 'Custom Theme Design', quantity: 1, amountFils: 20000 },
          { label: 'Delivery — Dubai', quantity: 1, amountFils: 5000 },
          { label: '15% Build Your Own discount', quantity: 1, amountFils: -15000 },
        ],
      },
    };
    // A standalone shop-order confirmation sample too.
    const shopSample: ShopEmailRow = {
      id: 0,
      order_id: 'EVT-ORD-000123',
      customer_name: 'Mariam',
      customer_email: email,
      cart: { emirate: 'Dubai', readyBy: '2026-09-29' },
      quote: {
        lines: [
          { name: 'Custom Name Banner', quantity: 1, amountFils: 12000 },
          { name: 'Themed Cupcake Toppers', quantity: 12, amountFils: 9000 },
        ],
        deliveryFils: 3000,
      },
      total_fils: 24000,
    };
    const total = templates.length + 1;
    let sent = 0;
    const failed: string[] = [];
    for (const template of templates) {
      const msg = renderEmail({ ...sample, template });
      if (!msg) continue;
      const res = await sendEmail({ to: email, subject: `[Sample] ${msg.subject}`, html: msg.html });
      if (res.ok) sent += 1;
      else failed.push(`${template}: ${res.error ?? 'failed'}`);
    }
    const shopMsg = renderShopEmail(shopSample);
    if (shopMsg) {
      const res = await sendEmail({ to: email, subject: `[Sample] ${shopMsg.subject}`, html: shopMsg.html });
      if (res.ok) sent += 1;
      else failed.push(`shop_confirmation: ${res.error ?? 'failed'}`);
    }
    return { sent, total, failed };
  });

  /**
   * Resend the booking-confirmation email to every active (non-cancelled) booking
   * that has a customer email. Two-step by design:
   *   { dryRun: true }  → returns the recipient list only (nothing is sent).
   *   { confirm: true } → actually sends. Requires confirm to avoid accidents.
   * This is a real, outward-facing bulk send, so it never sends without confirm.
   */
  app.post('/api/admin/notifications/resend-confirmations', async (request, reply) => {
    const body = (request.body ?? {}) as { dryRun?: boolean; confirm?: boolean };
    if (!emailEnabled()) {
      return reply
        .status(503)
        .send({ error: 'email_disabled', message: 'Email is not configured on the server (RESEND_API_KEY).' });
    }
    // Party bookings (events).
    const { rows: eventRows } = await pool.query<EmailRow & { customer_email: string | null }>(
      `SELECT e.id AS event_id, 'booking_confirmation'::text AS template,
              (SELECT fr.number FROM finance_receipts fr
                WHERE fr.event_id = e.id OR (e.order_id IS NOT NULL AND fr.order_id = e.order_id)
                ORDER BY (fr.event_id = e.id) DESC, fr.id LIMIT 1) AS receipt_number,
              e.event_date, e.start_time, e.emirate,
              e.celebration_type, e.custom_theme, o.cart, o.quote, o.total_fils, p.name AS package_name,
              c.name AS customer_name, c.email AS customer_email
         FROM events e
         JOIN customers c ON c.id = e.customer_id
         LEFT JOIN orders o   ON o.id = e.order_id
         LEFT JOIN packages p ON p.id = e.package_id
        WHERE e.phase <> 'Cancelled' AND c.email IS NOT NULL AND c.email <> ''
        ORDER BY e.event_date DESC
        LIMIT 500`,
    );
    // Standalone shop orders (printed/digital goods — no event).
    const { rows: shopRows } = await pool.query<ShopEmailRow & { customer_email: string | null }>(
      `SELECT o.id AS order_id, o.cart, o.quote, o.total_fils,
              c.name AS customer_name, c.email AS customer_email
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
        WHERE o.kind = 'shop' AND o.status = 'paid' AND c.email IS NOT NULL AND c.email <> ''
        ORDER BY o.created_at DESC
        LIMIT 500`,
    );
    const recipients = [
      ...eventRows.map((r) => ({ id: r.event_id, kind: 'Booking', name: r.customer_name, email: r.customer_email })),
      ...shopRows.map((r) => ({ id: r.order_id, kind: 'Shop', name: r.customer_name, email: r.customer_email })),
    ];
    if (!body.confirm || body.dryRun) {
      return { dryRun: true, count: recipients.length, recipients };
    }
    let sent = 0;
    const failed: string[] = [];
    for (const row of eventRows) {
      const msg = renderEmail(row);
      if (!msg || !row.customer_email) continue;
      const res = await sendEmail({ to: row.customer_email, subject: msg.subject, html: msg.html });
      if (res.ok) sent += 1;
      else failed.push(`${row.event_id}: ${res.error ?? 'failed'}`);
    }
    for (const row of shopRows) {
      const msg = renderShopEmail(row);
      if (!msg || !row.customer_email) continue;
      const res = await sendEmail({ to: row.customer_email, subject: msg.subject, html: msg.html });
      if (res.ok) sent += 1;
      else failed.push(`${row.order_id}: ${res.error ?? 'failed'}`);
    }
    return { sent, total: recipients.length, failed };
  });

  /**
   * Cancels an event. Terminal for the customer: live tracking stops, the
   * timeline collapses to Confirmed → Cancelled, and every self-service
   * purchase and location change is refused from this point.
   *
   * For a paid booking the policy refund is RECORDED here (ledger, receipt,
   * customer email, points) — record-only: the team returns the money by hand,
   * nothing is reversed at the payment provider. The response carries the
   * refund outcome (refundInfo.refundStatus: processed | failed | none).
   */
  app.post('/api/admin/events/:eventId/cancel', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // Why is it being cancelled? A customer request is normal; a quality issue is
    // OUR fault (money we lose on top of the work already done) — the category is
    // carried onto the refund so the refund report can separate the two.
    const schema = z.object({
      reason: z.string().min(1).max(500),
      reasonCategory: z.enum(['customer_cancellation', 'quality_issue', 'other']).default('customer_cancellation'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'reason_required', message: 'Give a cancellation reason.' });
    }

    const result = await cancelEvent(eventId, parsed.data.reason);
    if (!result) return reply.status(404).send({ error: 'not_found' });
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'cancel_event', target: eventId, detail: { reason: parsed.data.reason, reasonCategory: parsed.data.reasonCategory } });
    void syncEventToCalendar(eventId);

    // Owner's rule (2026-11-10): when the TEAM cancels, the team returns the money
    // by hand (bank transfer) — so this only RECORDS the refund (ledger, receipt,
    // customer email, points) and never reverses at the provider. Only a customer's
    // OWN cancellation (routes/events.ts) refunds automatically to Tabby/Tamara/Stripe.
    const rInfo = (result as any).refundInfo as { orderId: string; refundFils: number; refundStatus: string } | null;
    if (rInfo && rInfo.refundStatus === 'pending' && rInfo.refundFils > 0) {
      const refund = await refundOrderMoney({
        orderId: rInfo.orderId,
        amountFils: rInfo.refundFils,
        reason: `Cancelled by team — ${parsed.data.reason}`,
        reasonCategory: parsed.data.reasonCategory,
        cancelEvent: true, // this IS the cancel-event flow; tear the event down
        createdBy: String((request as any).staff?.name ?? 'staff'),
        source: 'admin_cancel',
        recordOnly: true,
      }).catch((err): { ok: false; error: string } => ({ ok: false, error: (err as Error)?.message ?? 'refund_failed' }));
      if (!refund.ok) {
        console.error(`[cancel] recording the refund for ${rInfo.orderId} failed:`, refund.error);
      }
      return {
        ...result,
        refundInfo: { ...rInfo, refundStatus: refund.ok ? 'processed' : 'failed', error: refund.ok ? undefined : refund.error },
        refund,
      };
    }
    return result;
  });

  /**
   * Log a customer request / extra on an event — anything the customer asks for
   * (e.g. extra tables & chairs). It's recorded as an event line (shows in the
   * items), a prep task is created so it can't be forgotten, and it's assigned —
   * or, if the system can't tell who should do it, left for the owner/managers
   * with an alert. Nothing a customer orders is ever silently dropped.
   */
  app.post('/api/admin/events/:eventId/extra', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // Only the event's own crew (or manager/owner) may add extra items/tasks to it.
    const xStaff = (request as any).staff as { id?: string; role?: string };
    if (xStaff?.role !== 'owner' && xStaff?.role !== 'manager') {
      const { rows: onCrew } = await pool.query(
        `SELECT 1 FROM event_team WHERE event_id = $1 AND member_id = $2`,
        [eventId, xStaff?.id ?? '__none__'],
      );
      if (!onCrew[0]) return reply.status(403).send({ error: 'forbidden', message: 'You can only update events you are assigned to.' });
    }
    const schema = z.object({
      label: z.string().trim().min(2).max(160),
      quantity: z.number().int().min(1).max(999).optional(),
      note: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', message: 'Describe the extra (2+ chars).' });
    const { addExtraPrepTask } = await import('../domain/prep.js');
    const res = await addExtraPrepTask(eventId, parsed.data.label, {
      quantity: parsed.data.quantity, note: parsed.data.note, actor: String((request as any).staff?.name ?? 'staff'),
    });
    if (!res.ok) return reply.status(404).send({ error: 'not_found', message: 'Event not found.' });
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'add_extra', target: eventId, detail: { label: parsed.data.label, assigned: res.assigned, assignedTo: res.assignedTo } });
    return { ok: true, assigned: res.assigned, assignedTo: res.assignedTo ?? null };
  });

  /** Undo an accidental cancellation, before anything was refunded. */
  app.post('/api/admin/events/:eventId/reinstate', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    // A refunded booking can't simply come back to life (the money is out, points
    // reversed) — refuse; the team re-books it instead (audit 2026-11-10).
    const refunded = await pool.query(
      `SELECT 1 FROM refunds r JOIN events e ON e.order_id = r.order_id WHERE e.id = $1 LIMIT 1`, [eventId]);
    if (refunded.rowCount) {
      return reply.status(409).send({ error: 'refunded', message: 'This booking was refunded — create a new booking instead of reinstating it.' });
    }
    const { rows } = await pool.query(
      `UPDATE events
          SET phase = 'Booking Confirmed', cancelled_at = NULL, cancellation_reason = NULL
        WHERE id = $1 AND phase = 'Cancelled'
        RETURNING *`,
      [eventId],
    );
    if (!rows[0]) {
      return reply.status(409).send({ error: 'not_cancelled', message: 'This event is not cancelled.' });
    }
    // Clear the (unrefunded) cancellation record so the booking is live again —
    // otherwise the event still reads as cancelled-with-refund and a later
    // cancel's ON CONFLICT DO NOTHING keeps the stale figures.
    if (rows[0].order_id) {
      await pool.query(`DELETE FROM cancellations WHERE order_id = $1`, [rows[0].order_id]);
    }
    // Re-enqueue the lifecycle notifications that cancel had voided — otherwise a
    // reinstated booking gets no confirmation / 3-day / event-day / feedback.
    // Reuses the same scheduling the booking/confirm path uses: fire the
    // confirmation (and re-tell the driver) now, and (re)schedule the
    // date-relative reminders only when their moment is still in the future. A
    // dateless / TBD event (eventStart NULL) gets only the confirmation + driver
    // order. The NOT EXISTS keeps it idempotent (a double-reinstate, or rows that
    // were never cancelled, won't create a second active copy); the previously
    // cancelled rows carry cancelled_at, so they don't block re-creation.
    {
      const rev = rows[0] as any;
      const eventStart = (!rev.date_tbd && rev.event_date)
        ? `${eventDateYMD(rev.event_date)}T${rev.start_time}:00+04:00`
        : null;
      await pool.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         SELECT $1, channel, template, sched, $2::jsonb FROM (VALUES
           ('email','booking_confirmation', now()),
           ('email','three_day_reminder', ($3::timestamptz - interval '3 days')),
           ('email','event_day', ($3::timestamptz - interval '4 hours')),
           ('email','feedback_request', ($3::timestamptz + interval '1 day')),
           ('driver','driver_new_order', now())
         ) v(channel,template,sched)
         WHERE (v.sched > now() OR v.template IN ('booking_confirmation','driver_new_order'))
           AND NOT EXISTS (
             SELECT 1 FROM notifications n
              WHERE n.event_id = $1 AND n.template = v.template
                AND n.cancelled_at IS NULL AND n.sent_at IS NULL)`,
        [eventId, JSON.stringify({ orderId: rev.order_id, eventId }), eventStart],
      );
    }
    // Re-reserve the inventory this event released on cancel — but only what's
    // still free at its window (another booking may have taken a slot meanwhile).
    const { rows: held } = await pool.query(
      `SELECT h.id, h.asset_code, h.starts_at, h.ends_at, a.units, a.name
         FROM inventory_holds h JOIN inventory_assets a ON a.code = h.asset_code
        WHERE h.event_id = $1 AND h.status = 'released'`,
      [eventId],
    );
    let reReserved = 0; const conflicts: string[] = [];
    for (const h of held) {
      const { rows: c } = await pool.query(
        `SELECT count(*)::int AS used FROM inventory_holds
          WHERE asset_code = $1 AND status IN ('held','reserved')
            AND (expires_at IS NULL OR expires_at > now())
            AND id <> $2 AND starts_at < $4 AND ends_at > $3`,
        [h.asset_code, h.id, h.starts_at, h.ends_at],
      );
      if ((c[0]?.used ?? 0) < Number(h.units)) {
        await pool.query(`UPDATE inventory_holds SET status = 'reserved' WHERE id = $1`, [h.id]);
        reReserved += 1;
      } else {
        conflicts.push(h.name || h.asset_code);
      }
    }
    const note = conflicts.length
      ? `Event reinstated — re-reserved ${reReserved} item(s). ⚠️ Not available (double-check): ${conflicts.join(', ')}`
      : `Event reinstated — re-reserved ${reReserved} item(s), all available.`;
    await pool.query(
      `INSERT INTO event_tasks (event_id, department, title) VALUES ($1,'operations',$2)`,
      [eventId, note],
    );
    // Cancel closed every prep task — rebuild the prep list so the team sees what
    // to prepare again (audit 2026-11-10).
    void import('../domain/prep.js').then(({ generatePrepTasks }) => generatePrepTasks(eventId))
      .catch((e) => console.error('[reinstate] prep regenerate failed:', (e as Error).message));
    void syncEventToCalendar(eventId);
    return { ...rows[0], reReserved, conflicts };
  });

  /**
   * Staff-side edit of a booked event: time, location (emirate), guest-of-honour
   * name and theme. Manager + owner only. Time changes move the reserved
   * inventory holds safely (see staffUpdateEvent).
   */
  app.patch('/api/admin/events/:eventId/details', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Managers and the owner only.' });
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({
      startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      emirate: z.string().min(1).max(40).optional(),
      eventFor: z.string().max(120).nullable().optional(),
      themeId: z.string().min(1).max(80).nullable().optional(),
      customThemeName: z.string().max(120).optional(),
      // Exact location: a free-text address / Google Maps link the team can set
      // (esp. for converted bookings with no captured pin), plus optional
      // coordinates parsed from that link so the map + driver directions work.
      locationNote: z.string().max(600).nullable().optional(),
      mapLat: z.number().min(-90).max(90).nullable().optional(),
      mapLng: z.number().min(-180).max(180).nullable().optional(),
      phone: z.string().max(40).nullable().optional(),
      backupPhone: z.string().max(40).nullable().optional(),
      email: z.string().max(160).nullable().optional(),
      referenceImages: z.array(z.string().url()).max(30).optional(),
      // A note for the team about this event (e.g. something the customer said).
      teamNote: z.string().max(2000).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.status(400).send({ error: 'nothing_to_update' });
    try {
      const r = await staffUpdateEvent(eventId, parsed.data);
      logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role, action: 'event_edit', target: eventId, detail: parsed.data });
      void syncEventToCalendar(eventId);
      return r;
    } catch (err) {
      if (err instanceof EventEditError) {
        const status = err.code === 'not_found' ? 404 : err.code === 'unavailable' ? 409 : 400;
        return reply.status(status).send({ error: err.code, message: err.message });
      }
      request.log.error({ err }, 'event edit failed');
      return reply.status(500).send({ error: 'edit_failed' });
    }
  });

  // Known part-timer names (for the staffing name picker) — so a part-timer is
  // picked with the exact roster name (keeps phone + payout matching reliable).
  app.get('/api/admin/part-timer-names', async (request, reply) => {
    // Part-timer roster (staff PII) → owner/manager only (feeds the staffing UI).
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const { rows } = await pool.query<{ name: string }>(`SELECT name FROM part_timers WHERE active ORDER BY name`);
    return { names: rows.map((r) => r.name) };
  });

  // Part-timer & driver tracker (owner/manager). Optional ?month=YYYY-MM-DD.
  app.get('/api/admin/staff-pay-report', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const month = (request.query as { month?: string })?.month;
    const { buildStaffPayReport } = await import('../domain/staffPayReport.js');
    return buildStaffPayReport(month && /^\d{4}-\d{2}-\d{2}$/.test(month) ? month : undefined);
  });

  // Unpaid dues carried over from previous months — so money owed never
  // disappears when the month rolls over (owner's rule, #14). Owner/manager.
  app.get('/api/admin/staff-pay-outstanding', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const before = (request.query as { before?: string })?.before;
    const { buildOutstandingStaffPay } = await import('../domain/staffPayReport.js');
    return buildOutstandingStaffPay(before && /^\d{4}-\d{2}$/.test(before) ? `${before}-01` : undefined);
  });

  // Who's booked in the FUTURE (part-timers + deliveries) with their phones, so
  // the owner can reach them before the event (owner/manager).
  app.get('/api/admin/staff-upcoming', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { buildUpcomingStaff } = await import('../domain/staffPayReport.js');
    return buildUpcomingStaff();
  });

  // Record a monthly payment to a part-timer/driver + (gated) WhatsApp them.
  app.post('/api/admin/staff-pay/mark', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const b = (request.body ?? {}) as { kind?: 'part_timer' | 'driver'; name?: string; amountFils?: number; receiptUrl?: string; month?: string };
    if ((b.kind !== 'part_timer' && b.kind !== 'driver') || !b.name?.trim()) return reply.status(400).send({ error: 'invalid' });
    const { markStaffPaid } = await import('../domain/staffPayReport.js');
    return markStaffPaid({ kind: b.kind, name: b.name, amountFils: Number(b.amountFils) || 0, receiptUrl: b.receiptUrl ?? null, month: b.month, actor: staff?.name ?? 'owner' });
  });

  // Set the vehicle (small/big truck or our van) / price for an EVENT's delivery (owner/manager).
  app.patch('/api/admin/deliveries/event/:eventId', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { eventId } = request.params as { eventId: string };
    const b = (request.body ?? {}) as { truck?: DeliveryVehicle; priceFils?: number | null };
    await pool.query(`INSERT INTO deliveries (event_id, created_by) VALUES ($1,$2) ON CONFLICT (event_id) DO NOTHING`, [eventId, staff?.name ?? 'staff']);
    if (isDeliveryVehicle(b.truck)) await pool.query(`UPDATE deliveries SET truck=$2 WHERE event_id=$1`, [eventId, b.truck]);
    if (b.priceFils !== undefined) {
      const manual = b.priceFils != null;
      await pool.query(`UPDATE deliveries SET price_fils=$2, price_manual=$3 WHERE event_id=$1`, [eventId, b.priceFils ?? null, manual]);
    }
    return { ok: true };
  });

  // Add a MANUAL delivery (external driver, no event) — owner/manager.
  app.post('/api/admin/deliveries', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const b = (request.body ?? {}) as { date?: string; driverName?: string; driverType?: string; emirate?: string; truck?: DeliveryVehicle; priceFils?: number; note?: string };
    if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return reply.status(400).send({ error: 'invalid_date' });
    const { rows } = await pool.query(
      `INSERT INTO deliveries (event_id, del_date, driver_name, driver_type, emirate, truck, price_fils, price_manual, note, created_by)
       VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [b.date, (b.driverName ?? '').trim() || 'External driver', b.driverType ?? 'external', b.emirate ?? null,
       isDeliveryVehicle(b.truck) ? b.truck : null, b.priceFils ?? null, b.priceFils != null, (b.note ?? '').trim() || null, staff?.name ?? 'staff'],
    );
    return { ok: true, id: rows[0].id };
  });

  // Edit or delete a MANUAL delivery (owner/manager).
  app.patch('/api/admin/deliveries/:id', async (request, reply) => {
    const staff = (request as any).staff as { role?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const b = (request.body ?? {}) as { truck?: DeliveryVehicle; priceFils?: number | null };
    if (isDeliveryVehicle(b.truck)) await pool.query(`UPDATE deliveries SET truck=$2 WHERE id=$1 AND event_id IS NULL`, [Number(id), b.truck]);
    if (b.priceFils !== undefined) await pool.query(`UPDATE deliveries SET price_fils=$2, price_manual=$3 WHERE id=$1 AND event_id IS NULL`, [Number(id), b.priceFils ?? null, b.priceFils != null]);
    return { ok: true };
  });
  app.delete('/api/admin/deliveries/:id', async (request, reply) => {
    const staff = (request as any).staff as { role?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    await pool.query(`DELETE FROM deliveries WHERE id=$1 AND event_id IS NULL`, [Number(id)]);
    return { ok: true };
  });

  // Post-event photo gallery — the owner/manager uploads photos of the finished
  // party; everyone working the event sees them.
  app.post('/api/admin/events/:eventId/photos', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { eventId } = request.params as { eventId: string };
    const b = (request.body ?? {}) as { url?: string };
    if (!b.url || !/^https?:\/\//i.test(b.url)) return reply.status(400).send({ error: 'invalid_url' });
    const { rows } = await pool.query(
      `INSERT INTO event_photos (event_id, url, uploaded_by) VALUES ($1,$2,$3)
       RETURNING id, url, uploaded_by, to_char(created_at,'YYYY-MM-DD') AS created`,
      [eventId, b.url, staff?.name ?? 'staff'],
    );
    return rows[0];
  });
  app.delete('/api/admin/events/:eventId/photos/:photoId', async (request, reply) => {
    const staff = (request as any).staff as { role?: string };
    if (staff?.role !== 'owner' && staff?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { eventId, photoId } = request.params as { eventId: string; photoId: string };
    await pool.query(`DELETE FROM event_photos WHERE id = $1 AND event_id = $2`, [Number(photoId), eventId]);
    return { ok: true };
  });

  /**
   * Backfill the shared Google Calendar with existing bookings — run once
   * after switching calendar sync on. Pushes every event from yesterday
   * onward; each upsert is idempotent, so it's safe to run again.
   */
  app.post('/api/admin/calendar/resync', async (request, reply) => {
    // Full calendar resync is heavy → owner/manager only (abuse/DoS guard).
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    if (!calendarEnabled()) {
      return reply
        .status(409)
        .send({ error: 'calendar_disabled', message: 'Google Calendar sync is not configured.' });
    }
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM events WHERE event_date >= current_date - interval '1 day' ORDER BY event_date`,
    );
    for (const r of rows) await syncEventToCalendar(r.id);
    return { synced: rows.length };
  });

  /**
   * Staff KPIs & tips leaderboard for a month (default: current). Each metric
   * is a correlated aggregate so joining ratings and tips can't inflate the
   * others. Points are a simple, transparent formula computed here.
   */
  app.get('/api/admin/kpis', async (request) => {
    const q = request.query as { month?: string };
    const monthStr = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month! : dubaiMonthYm();
    const end = new Date(`${monthStr}-01T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const endStr = end.toISOString().slice(0, 10);
    // The scoring system starts 1 Sep 2026 — floor the window so nothing before
    // that (setup/testing/migration) ever counts. Pre-launch months → empty range.
    const start = flooredStart(`${monthStr}-01`);

    // Credit only REAL participation. A completed event must have an actual
    // staffing roster (an event_staff assignee) — NOT just the "first 3 active
    // members" placeholder that checkout seeds into event_team — before it earns
    // anyone points. The real staffing path keeps event_team mirrored to the
    // event_staff assignees, so after rostering event_team already equals the
    // real crew; the only events this EXISTS excludes are the never-rostered,
    // placeholder-only ones (the "10/10/10" phantom credits). Kept on the
    // event_team basis (rather than switching to event_staff) because event_team
    // is one row per (event, member) — a raw event_staff join would double-count
    // the duplicate leader row against the duplicate-free glam query.
    const REAL_ROSTER = `EXISTS (SELECT 1 FROM event_staff es WHERE es.event_id = e.id AND es.assignee_id IS NOT NULL)`;
    // Never let migrated past parties or obvious test/demo bookings inflate
    // points (same basis as the repeat-rate metric).
    const REAL_EVENT = `e.source IS DISTINCT FROM 'quickbooks_import' AND COALESCE(c.name,'') !~* '(test|demo)'`;

    const { rows } = await pool.query(
      `SELECT tm.id, tm.name, tm.role, tm.color, tm.access_level,
         (SELECT COUNT(*) FROM event_team et JOIN events e ON e.id = et.event_id
            LEFT JOIN customers c ON c.id = e.customer_id
            WHERE et.member_id = tm.id AND e.phase = 'Event Completed'
              AND e.event_date >= $1 AND e.event_date < $2
              AND ${REAL_ROSTER} AND ${REAL_EVENT}) AS events_done,
         (SELECT COALESCE(SUM(t.amount_fils),0) FROM tips t JOIN events e ON e.id = t.event_id
            WHERE t.member_id = tm.id AND t.status = 'paid'
              AND e.event_date >= $1 AND e.event_date < $2) AS tips_fils,
         (SELECT COUNT(*) FROM tips t JOIN events e ON e.id = t.event_id
            WHERE t.member_id = tm.id AND t.status = 'paid'
              AND e.event_date >= $1 AND e.event_date < $2) AS tips_count,
         (SELECT COALESCE(ROUND(AVG(r.stars)::numeric,2),0) FROM event_ratings r
            JOIN event_team et ON et.event_id = r.event_id
            JOIN events e ON e.id = r.event_id
            LEFT JOIN customers c ON c.id = e.customer_id
            WHERE et.member_id = tm.id AND e.event_date >= $1 AND e.event_date < $2
              AND ${REAL_ROSTER} AND ${REAL_EVENT}) AS avg_rating,
         (SELECT COUNT(*) FROM event_ratings r
            JOIN event_team et ON et.event_id = r.event_id
            JOIN events e ON e.id = r.event_id
            LEFT JOIN customers c ON c.id = e.customer_id
            WHERE et.member_id = tm.id AND r.stars = 5
              AND e.event_date >= $1 AND e.event_date < $2
              AND ${REAL_ROSTER} AND ${REAL_EVENT}) AS five_stars,
         (SELECT COUNT(*) FROM event_ratings r
            JOIN event_team et ON et.event_id = r.event_id
            JOIN events e ON e.id = r.event_id
            LEFT JOIN customers c ON c.id = e.customer_id
            WHERE et.member_id = tm.id
              AND e.event_date >= $1 AND e.event_date < $2
              AND ${REAL_ROSTER} AND ${REAL_EVENT}) AS ratings_count
       FROM team_members tm
       WHERE tm.active AND lower(tm.name) NOT IN ('shan','sheem')
       ORDER BY tips_fils DESC, events_done DESC, tm.name`,
      [start, endStr],
    );

    // ── Points, target & bonus (owner spec 2026-09-01) ───────────────────────
    // Everything runs on POINTS: 10 per completed event, 20 per 5★ rating, 20
    // per Glam Doll. The monthly TARGET is 600 points. Below 600 there is no
    // money — only progress. Above 600, every extra 100 points earns AED 10.
    // Tips (100%) and referral commissions (5%) are separate money, added on
    // top. A warning wipes the month's points (the warnings system is a later
    // task, so nothing zeroes points yet).
    const TARGET_POINTS = 600;
    const POINTS_PER_STEP = 100;     // above target, every 100 points…
    const STEP_FILS = 1000;          // …earns AED 10 (10 fils per point)
    // Point values DOUBLED (owner 2026-10-08): the board felt small and the 600
    // target hard to reach, so every earning rate is ×2 — 20/event, 40 per 5★,
    // 40 per Glam Doll, and AED 1 = 1 point on referred value (see referralPoints
    // below). Points are computed live, so this also doubles every past month's
    // standings automatically. Target + the 100 pts = AED 10 conversion unchanged.
    const EVENT_POINTS = 20, FIVE_STAR_POINTS = 40, GLAM_POINTS = 40;
    // Glam Doll: +20 points for each completed event that INCLUDED a Glam Doll,
    // awarded to the internal crew who worked that event (owner decision
    // 2026-09-12). The Glam Doll itself is performed by external part-timers who
    // have no staff account, so the credit goes to the crew present. COUNT(DISTINCT
    // event) → one award per member per glam event (the duplicate leader row and
    // multiple glam slots can't inflate it).
    const glamRes = await pool.query(
      `SELECT crew.assignee_id AS member_id, COUNT(DISTINCT e.id)::int n
         FROM events e
         JOIN event_staff gs ON gs.event_id = e.id
              AND (gs.source ILIKE '%glam%' OR gs.role ILIKE '%glam%')
         JOIN event_staff crew ON crew.event_id = e.id AND crew.assignee_id IS NOT NULL
         LEFT JOIN customers c ON c.id = e.customer_id
        WHERE e.phase='Event Completed'
          AND e.event_date >= $1 AND e.event_date < $2
          AND ${REAL_EVENT}
        GROUP BY crew.assignee_id`,
      [start, endStr],
    );
    const glamCount = new Map<string, number>((glamRes.rows as any[]).map((r) => [r.member_id, Number(r.n)]));
    // Value-based points: an event a crew member BROUGHT in (their referral code
    // was used) earns them points on its value — AED 0.5 per AED, i.e. a
    // 4,000 AED event (excl delivery) = 2,000 points. Counted toward the target.
    const refRes = await pool.query(
      `SELECT member_id, COALESCE(SUM(event_value_fils),0)::bigint value_fils, COUNT(*)::int n
         FROM staff_referral_events
        WHERE created_at >= $1 AND created_at < $2
        GROUP BY member_id`,
      [start, endStr],
    );
    const referralByMember = new Map<string, { valueFils: number; n: number }>(
      (refRes.rows as any[]).map((r) => [r.member_id, { valueFils: Number(r.value_fils), n: Number(r.n) }]),
    );
    // A disciplinary warning is recorded per month. When affects_points it wipes
    // that month's competition points (and the points bonus); otherwise it is
    // documented on the file only (owner exception). Tips/commission unaffected.
    const warnRes = await pool.query(`SELECT member_id, reason, affects_points, COALESCE(salary_deduction_pct, 0) AS salary_deduction_pct FROM staff_warnings WHERE ym = $1`, [monthStr]);
    const warnMap = new Map<string, { reason: string | null; affectsPoints: boolean; deductionPct: number }>(
      // Only an EXPLICIT affects_points=true wipes the month's points. A false
      // (owner exception) or an unset/NULL must NOT wipe — otherwise a missing
      // flag silently zeroes someone's earnings. salary_deduction_pct is a separate
      // lever: a % cut off the earned bonus (applied below), independent of points.
      (warnRes.rows as any[]).map((r) => [r.member_id, { reason: r.reason ?? null, affectsPoints: r.affects_points === true, deductionPct: Math.min(100, Math.max(0, Number(r.salary_deduction_pct) || 0)) }]),
    );
    // AED 100 = 1 step; 100 points = AED 10 above the 600 target.
    const rules = { targetPoints: TARGET_POINTS, pointsToAed10: 100, eventPoints: EVENT_POINTS, fiveStarPoints: FIVE_STAR_POINTS, glamPoints: GLAM_POINTS, valuePointsPerAed: 1, commissionRate: 2, commissionMinAed: 20000 };
    // Marsha's incentive is different: a 2% commission on the corporate/events
    // invoices she brings in (via email), each worth ≥ AED 20,000. Tagged on the
    // invoice (commission_rep) and events-based only (the team tags qualifying ones).
    const COMMISSION_RATE = 0.02, COMMISSION_MIN = 2_000_000;
    // Marsha's corporate deals are MANUAL invoices OR sales the owner tagged to
    // her (never website orders). Count both, each worth ≥ AED 20,000, this month.
    const commRes = await pool.query(
      // De-dupe: one real deal must count once. A deal recorded as an invoice AND
      // its payment receipt (both tagged to Marsha) was counted twice — so drop
      // the invoice when a matching tagged receipt exists (same customer + amount,
      // this month); the receipt counts it. An invoice with no receipt yet (a
      // live receivable) still counts on its own.
      `SELECT COALESCE(SUM(gross),0)::bigint gross, COUNT(*)::int n FROM (
         SELECT i.total_fils AS gross FROM finance_invoices i
           WHERE lower(i.commission_rep)='marsha' AND i.total_fils >= $3
             AND i.issue_date >= $1 AND i.issue_date < $2
             AND NOT EXISTS (
               SELECT 1 FROM finance_receipts r
                WHERE lower(r.commission_rep)='marsha'
                  AND r.total_fils = i.total_fils
                  AND lower(r.customer_name) = lower(i.customer_name))
                  -- any month: an invoice issued in October and paid by a receipt in
                  -- November must not earn commission twice (audit 2026-11-10)
         UNION ALL
         SELECT r.total_fils AS gross FROM finance_receipts r
           WHERE lower(r.commission_rep)='marsha' AND r.total_fils >= $3
             AND COALESCE(r.booked_on, r.date) >= $1 AND COALESCE(r.booked_on, r.date) < $2
       ) x`,
      [start, endStr, COMMISSION_MIN],
    );
    const marshaCommissionFils = Math.round(Number(commRes.rows[0].gross) * COMMISSION_RATE);
    const marshaInvoices = Number(commRes.rows[0].n);
    const marshaGrossFils = Number(commRes.rows[0].gross);

    const staff = rows.map((r) => {
      const eventsDone = Number(r.events_done);
      const tipsFils = Number(r.tips_fils);
      const fiveStars = Number(r.five_stars);
      const glam = glamCount.get(r.id) ?? 0;
      const ref = referralByMember.get(r.id) ?? { valueFils: 0, n: 0 };
      // Points: activity (events worked, 5★, Glam Doll) + value of events brought
      // in (AED 1 per AED — see referralPoints). Money is earned only ABOVE the
      // 600 target: every 100 points past it = AED 10 (10 fils per point).
      const activityPoints = eventsDone * EVENT_POINTS + fiveStars * FIVE_STAR_POINTS + glam * GLAM_POINTS;
      // Referral value points DOUBLED: AED 1 = 1 point (fils / 100), was AED 2 = 1
      // point (fils / 200). So a 4,000 AED event brought in with your code ≈ 4,000 pts.
      const referralPoints = Math.round(ref.valueFils / 100);
      // A warning may zero this month's points, or just be on record (exception).
      const warn = warnMap.get(r.id) ?? null;
      const warned = !!warn;
      const warnReason = warn?.reason ?? null;
      const pointsWiped = !!warn && warn.affectsPoints;
      const points = pointsWiped ? 0 : activityPoints + referralPoints;
      const targetPct = Math.min(100, Math.round((points / TARGET_POINTS) * 100));
      // Marsha earns a 2% corporate commission INSTEAD of the field-crew points
      // bonus — so her points bonus is zeroed, not added on top of the commission.
      const isMarsha = String(r.name).toLowerCase() === 'marsha';
      const grossBonusFils = isMarsha ? 0 : Math.max(0, points - TARGET_POINTS) * (STEP_FILS / POINTS_PER_STEP);
      // A disciplinary warning's salary_deduction_pct reduces the earned bonus for
      // that month by its percentage (only when a warning exists). Applied to the
      // bonus the company pays — never to tips (the customer's money), commission,
      // or the raw points. No warning ⇒ deductionPct 0 ⇒ no change.
      const deductionPct = warn?.deductionPct ?? 0;
      const deductionFils = Math.round(grossBonusFils * (deductionPct / 100));
      const bonusFils = grossBonusFils - deductionFils;
      const commissionFils = isMarsha ? marshaCommissionFils : 0;
      const earningsFils = bonusFils + tipsFils + commissionFils;
      return {
        id: r.id,
        name: r.name,
        role: r.role,
        color: r.color,
        accessLevel: r.access_level,
        eventsDone,
        glamCount: glam,
        tipsFils,
        tipsDisplay: formatAed(tipsFils),
        tipsCount: Number(r.tips_count),
        avgRating: Number(r.avg_rating),
        fiveStars,
        ratingsCount: Number(r.ratings_count),
        points, activityPoints, referralPoints, referralCount: ref.n,
        warned, warnReason, pointsWiped,
        targetPct,
        bonusFils, bonusDisplay: formatAed(bonusFils),
        salaryDeductionPct: deductionPct, deductionFils, deductionDisplay: formatAed(deductionFils),
        isMarsha,
        commissionFils, commissionDisplay: formatAed(commissionFils),
        corporateInvoices: isMarsha ? marshaInvoices : 0,
        corporateGrossDisplay: isMarsha ? formatAed(marshaGrossFils) : formatAed(0),
        earningsFils, earningsDisplay: formatAed(earningsFils),
      };
    });

    const totals = await pool.query(
      `SELECT
         (SELECT COALESCE(SUM(amount_fils),0) FROM tips t JOIN events e ON e.id=t.event_id
            WHERE t.status='paid' AND e.event_date >= $1 AND e.event_date < $2) AS tips_fils,
         (SELECT COALESCE(SUM(amount_fils),0) FROM tips t JOIN events e ON e.id=t.event_id
            WHERE t.status='paid' AND t.member_id IS NULL
              AND e.event_date >= $1 AND e.event_date < $2) AS team_pool_fils,
         (SELECT COUNT(*) FROM events e WHERE e.phase='Event Completed'
            AND e.event_date >= $1 AND e.event_date < $2) AS events_done,
         (SELECT COALESCE(ROUND(AVG(r.stars)::numeric,2),0) FROM event_ratings r
            JOIN events e ON e.id=r.event_id
            WHERE e.event_date >= $1 AND e.event_date < $2) AS avg_rating,
         (SELECT COUNT(*) FROM event_ratings r JOIN events e ON e.id=r.event_id
            WHERE e.event_date >= $1 AND e.event_date < $2) AS ratings_count`,
      [start, endStr],
    );
    const t = totals.rows[0];

    // An employee (or driver) sees ONLY their own numbers — no leaderboard of
    // the team, no whole-team tip pool. The top tiles become their personal
    // stats; the "staff" list is just them.
    const reqRole = (request as any).staff?.role as string | undefined;
    const reqId = (request as any).staff?.id as string | undefined;
    // Visibility model (owner spec):
    //  • Everyone sees a POINTS-only competition board (all names, no money).
    //  • Each person sees their OWN points + their OWN money (personal card).
    //  • Only the OWNER sees everyone's money.
    // The board strips every money field — points/events/rating only. Marsha is
    // kept in `staff` (so she still sees her own commission) but excluded from the
    // field-crew competition board: she earns a sales commission, not event points.
    const board = staff.filter((s) => !s.isMarsha).map((s) => ({ id: s.id, name: s.name, color: s.color, role: s.role, points: s.points, eventsDone: s.eventsDone, targetPct: s.targetPct, avgRating: s.avgRating, fiveStars: s.fiveStars }));

    if (reqRole === 'owner') {
      // The owner sees the full money leaderboard + the competition board.
      return {
        month: monthStr,
        rules,
        moneyView: true,
        staff,
        board,
        overall: {
          tipsFils: Number(t.tips_fils),
          tipsDisplay: formatAed(Number(t.tips_fils)),
          teamPoolFils: Number(t.team_pool_fils),
          teamPoolDisplay: formatAed(Number(t.team_pool_fils)),
          eventsDone: Number(t.events_done),
          avgRating: Number(t.avg_rating),
          ratingsCount: Number(t.ratings_count),
        },
      };
    }

    // Everyone else: the points competition + only THEIR OWN money.
    const mine = staff.find((s) => s.id === reqId) ?? null;
    return {
      month: monthStr,
      personal: true,
      rules,
      board,
      staff: mine ? [mine] : [],
      overall: {
        tipsFils: mine?.tipsFils ?? 0,
        tipsDisplay: mine ? mine.tipsDisplay : formatAed(0),
        teamPoolFils: 0,
        teamPoolDisplay: null,
        eventsDone: mine?.eventsDone ?? 0,
        avgRating: mine?.avgRating ?? 0,
        ratingsCount: mine?.ratingsCount ?? 0,
        points: mine?.points ?? 0,
        activityPoints: mine?.activityPoints ?? 0,
        referralPoints: mine?.referralPoints ?? 0,
        referralCount: mine?.referralCount ?? 0,
        warned: mine?.warned ?? false,
        warnReason: mine?.warnReason ?? null,
        pointsWiped: mine?.pointsWiped ?? false,
        targetPoints: TARGET_POINTS,
        targetPct: mine?.targetPct ?? 0,
        glamCount: mine?.glamCount ?? 0,
        fiveStars: mine?.fiveStars ?? 0,
        bonusDisplay: mine?.bonusDisplay ?? formatAed(0),
        commissionDisplay: mine?.commissionDisplay ?? formatAed(0),
        corporateInvoices: mine?.corporateInvoices ?? 0,
        isMarsha: mine?.isMarsha ?? false,
        earningsDisplay: mine?.earningsDisplay ?? formatAed(0),
      },
    };
  });

  /* ---------------- Expenses & finance (#31) ---------------- */

  // Fallback account list — used ONLY when no expense has been recorded yet, so
  // the "Type of expense" dropdown is never empty on a fresh install. Once real
  // expenses exist, the dropdown is built purely from the accounts actually used
  // (the real QuickBooks accounts), never from this list.
  const EXPENSE_CATEGORIES_FALLBACK = [
    'transportation', 'materials', 'printing', 'staff',
    'entertainment', 'marketing', 'rent', 'other',
  ] as const;
  const PAYMENT_METHODS = ['cash', 'card', 'bank_transfer', 'cheque', 'other'] as const;

  /** List expenses. Default: current month. With ?search=, searches ACROSS all
   *  months by account name / supplier / memo, and by exact AED amount. */
  app.get('/api/admin/expenses', async (request) => {
    const q = request.query as { month?: string; search?: string };
    const search = (q.search ?? '').trim();
    // Salaries are sensitive — only the owner sees that account anywhere
    // (matches /api/admin/expense-accounts). Case-insensitive so a 'salaries'
    // variant can't slip through.
    const salFilter = (request as any).staff?.role !== 'owner' ? ` AND lower(btrim(category)) <> 'salaries'` : '';

    // The "Type of expense" list = ONLY the account names actually used on an
    // expense (the real QuickBooks accounts), most-used first so the owner's
    // common accounts sit at the top. No invented/preset accounts are mixed in;
    // the preset fallback is used only when there are no expenses at all yet.
    const catRows = await pool.query(
      `SELECT btrim(category) AS category, COUNT(*) AS n
         FROM expenses
        WHERE category IS NOT NULL AND btrim(category) <> ''${salFilter}
        GROUP BY btrim(category)
        ORDER BY n DESC, lower(btrim(category)) ASC`,
    );
    const seenCat = new Set<string>();
    const categories: string[] = [];
    for (const r of catRows.rows as Array<{ category: string }>) {
      const c = String(r.category);
      const k = c.toLowerCase();
      if (!seenCat.has(k)) { seenCat.add(k); categories.push(c); }
    }
    if (categories.length === 0) categories.push(...EXPENSE_CATEGORIES_FALLBACK);

    if (search) {
      // Finance review: "50%" or "_" must match literally, not everything.
      const like = `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      const num = Number(search.replace(/[,\s]/g, ''));
      const amountFils = Number.isFinite(num) && num > 0 ? Math.round(num * 100) : null;
      const { rows } = await pool.query(
        `SELECT e.*, ev.id AS event_ref
           FROM expenses e LEFT JOIN events ev ON ev.id = e.event_id
          WHERE (e.vendor ILIKE $1 OR e.category ILIKE $1 OR e.description ILIKE $1 OR e.ref_no ILIKE $1
             OR e.project ILIKE $1 OR e.note ILIKE $1 OR e.event_id ILIKE $1
             OR ($2::bigint IS NOT NULL AND e.amount_fils = $2))${salFilter.replace(/category/g, 'e.category')}
          ORDER BY e.spent_on DESC, e.id DESC
          LIMIT 300`,
        [like, amountFils],
      );
      // Finance review: the total covers EVERY match, not only the first 300 rows shown.
      const tot = await pool.query<{ n: number; t: string }>(
        `SELECT count(*)::int AS n, COALESCE(sum(e.amount_fils),0)::bigint AS t FROM expenses e
          WHERE (e.vendor ILIKE $1 OR e.category ILIKE $1 OR e.description ILIKE $1 OR e.ref_no ILIKE $1
             OR e.project ILIKE $1 OR e.note ILIKE $1 OR e.event_id ILIKE $1
             OR ($2::bigint IS NOT NULL AND e.amount_fils = $2))${salFilter.replace(/category/g, 'e.category')}`,
        [like, amountFils]).catch(() => ({ rows: [{ n: rows.length, t: '0' }] }));
      return {
        searchCount: Number(tot.rows[0]?.n ?? rows.length),
        searchTotalFils: Number(tot.rows[0]?.t ?? 0),
        search,
        categories,
        paymentMethods: PAYMENT_METHODS,
        expenses: rows.map((r) => ({ ...r, amountDisplay: formatAed(Number(r.amount_fils)) })),
      };
    }

    const monthStr = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month! : dubaiMonthYm();
    const start = `${monthStr}-01`;
    const end = new Date(`${start}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const { rows } = await pool.query(
      `SELECT e.*, ev.id AS event_ref
         FROM expenses e LEFT JOIN events ev ON ev.id = e.event_id
        WHERE e.spent_on >= $1 AND e.spent_on < $2${salFilter.replace(/category/g, 'e.category')}
        ORDER BY e.spent_on DESC, e.id DESC`,
      [start, end.toISOString().slice(0, 10)],
    );
    return {
      month: monthStr,
      categories,
      paymentMethods: PAYMENT_METHODS,
      expenses: rows.map((r) => ({ ...r, amountDisplay: formatAed(Number(r.amount_fils)) })),
    };
  });

  /** Review report: every expense account with the suppliers used under it,
   *  and the count + total spent for each — so the owner can review that each
   *  supplier sits under the right account. Read-only, across all time. */
  app.get('/api/admin/expense-accounts', async (request) => {
    const role = (request as any).staff?.role;
    const yr = String((request.query as { year?: string })?.year ?? '').trim();
    const yearNum = /^\d{4}$/.test(yr) ? Number(yr) : null;
    const params: any[] = [];
    // Finance review (owner, 4 Dec): expenses with a blank account are shown under "(uncategorised)" so the
    // chart adds up to the same money as Cash on hand; vendors are grouped case-insensitively ("Temu" = "TEMU").
    let where = `true`;
    if (yearNum) { params.push(yearNum); where += ` AND EXTRACT(YEAR FROM spent_on) = $${params.length}`; }
    // Salaries are sensitive — only the owner sees that account anywhere.
    if (role !== 'owner') where += ` AND lower(btrim(COALESCE(category,''))) <> 'salaries'`;
    const { rows } = await pool.query(
      `SELECT COALESCE(NULLIF(btrim(category), ''), '(uncategorised)') AS account,
              COALESCE(mode() WITHIN GROUP (ORDER BY NULLIF(btrim(vendor), '')), '') AS vendor,
              COUNT(*)::int AS n,
              COALESCE(SUM(amount_fils), 0)::bigint AS total_fils
         FROM expenses
        WHERE ${where}
        GROUP BY 1, lower(COALESCE(btrim(vendor), ''))`,
      params,
    );
    const yrs = await pool.query<{ y: number }>(`SELECT DISTINCT EXTRACT(YEAR FROM spent_on)::int AS y FROM expenses WHERE spent_on IS NOT NULL ORDER BY 1 DESC`).catch(() => ({ rows: [] as { y: number }[] }));
    // Group flat (account, vendor) rows into accounts -> suppliers.
    const byAccount = new Map<
      string,
      { account: string; count: number; totalFils: number; suppliers: Array<{ vendor: string; count: number; totalFils: number }> }
    >();
    for (const r of rows as Array<{ account: string; vendor: string; n: number; total_fils: string }>) {
      const acc = String(r.account);
      const total = Number(r.total_fils);
      let a = byAccount.get(acc);
      if (!a) { a = { account: acc, count: 0, totalFils: 0, suppliers: [] }; byAccount.set(acc, a); }
      a.count += r.n;
      a.totalFils += total;
      a.suppliers.push({ vendor: String(r.vendor) || '(no vendor)', count: r.n, totalFils: total });
    }
    const accounts = [...byAccount.values()]
      .map((a) => ({
        ...a,
        totalDisplay: formatAed(a.totalFils),
        suppliers: a.suppliers
          .sort((x, y) => y.totalFils - x.totalFils)
          .map((s) => ({ ...s, totalDisplay: formatAed(s.totalFils) })),
      }))
      // Biggest-spend accounts first — where a mis-filed supplier matters most.
      .sort((x, y) => y.totalFils - x.totalFils);
    // Finance review 2: say when an owner-only account is left out, so a manager's total isn't taken as the full one.
    return { years: yrs.rows.map((r) => String(r.y)), hiddenAccounts: role !== 'owner' ? ['Salaries'] : [], accounts };
  });

  // Individual transactions under one account + supplier (drill-down for the
  // Chart of Accounts screen). vendor '(no supplier)' matches blank vendors.
  app.get('/api/admin/expense-txns', async (req) => {
    const q = (req.query ?? {}) as { account?: string; vendor?: string; year?: string };
    const account = String(q.account ?? '').trim();
    const vendor = String(q.vendor ?? '').trim();
    if (!account) return { rows: [] };
    // Salaries are owner-only — don't let a non-owner drill into that account.
    if ((req as any).staff?.role !== 'owner' && account.toLowerCase() === 'salaries') return { rows: [] };
    const blank = vendor === '' || vendor === '(no vendor)' || vendor === '(no supplier)';
    const yr = String(q.year ?? '').trim();
    const yearNum = /^\d{4}$/.test(yr) ? Number(yr) : null;
    const params: any[] = blank ? [account] : [account, vendor];
    let yearClause = '';
    if (yearNum) { params.push(yearNum); yearClause = ` AND EXTRACT(YEAR FROM spent_on) = $${params.length}`; }
    const { rows } = await pool.query(
      `SELECT id, to_char(spent_on,'YYYY-MM-DD') AS spent_on, amount_fils,
              COALESCE(description,'') AS description, COALESCE(receipt_url,'') AS receipt_url,
              COALESCE(payment_method,'') AS payment_method, COALESCE(source,'') AS source
         FROM expenses
        WHERE btrim(category) = $1
          AND (${blank ? `COALESCE(btrim(vendor),'') = ''` : `lower(btrim(vendor)) = lower($2)`})${yearClause}
        ORDER BY spent_on DESC, id DESC`,
      params,
    );
    return {
      rows: (rows as any[]).map((r) => ({
        id: r.id, spentOn: r.spent_on, amountFils: Number(r.amount_fils),
        amountDisplay: formatAed(Number(r.amount_fils)), description: r.description,
        receiptUrl: r.receipt_url || null, paymentMethod: r.payment_method, source: r.source,
      })),
    };
  });

  // Owner edit of a vendor from the Chart of Accounts: rename it and/or move it
  // to another account, across ALL its expenses. Also keeps the suppliers
  // directory name in step. Owner/manager (finance-gated by the /finance prefix
  // is separate; this lives under /api/admin which the admin auth already gates).
  app.post('/api/admin/vendor-edit', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const b = (request.body ?? {}) as { oldVendor?: string; newVendor?: string; newAccount?: string };
    const oldV = String(b.oldVendor ?? '').trim();
    if (!oldV) return reply.status(400).send({ error: 'invalid', message: 'oldVendor required' });
    const newV = (b.newVendor ?? '').trim();
    const newA = (b.newAccount ?? '').trim();
    if (!newV && !newA) return reply.status(400).send({ error: 'invalid', message: 'nothing to change' });
    // Salaries are owner-only: a non-owner may neither file into nor move salary rows.
    if (role !== 'owner' && newA.toLowerCase() === 'salaries') {
      return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    }
    const salGuard = role !== 'owner' ? ` AND lower(btrim(COALESCE(category,''))) <> 'salaries'` : '';
    const sets: string[] = []; const vals: any[] = [oldV];
    if (newV) { vals.push(newV); sets.push(`vendor = $${vals.length}`); }
    if (newA) { vals.push(newA); sets.push(`category = $${vals.length}`); }
    const res = await pool.query(`UPDATE expenses SET ${sets.join(', ')} WHERE lower(btrim(vendor)) = lower($1)${salGuard}`, vals);
    // keep the suppliers directory name aligned on a rename
    if (newV) await pool.query(`UPDATE suppliers SET name = $2 WHERE lower(btrim(name)) = lower($1)`, [oldV, newV]).catch((e) => console.error('[vendor-edit] supplier rename failed:', (e as Error).message));
    // Finance review: the owner's vendor rules must follow her edit, or the next bank row brings the old name back.
    await pool.query(`UPDATE expense_vendor_rules SET vendor = COALESCE(NULLIF($2,''), vendor), category = COALESCE(NULLIF($3,''), category)
        WHERE lower(btrim(vendor)) = lower($1)`, [oldV, newV, newA]).catch(() => {});
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role, action: 'vendor_edit', target: oldV, detail: b });
    return { ok: true, updated: res.rowCount };
  });

  // Learned vendor → usual account map (most-common category per vendor), so the
  // expense form and bank inbox can auto-fill the account when a vendor is chosen.
  app.get('/api/admin/vendor-accounts', async (request) => {
    // Owner/manager only, and non-owners never see the Salaries mapping (the
    // vendor→account map would otherwise reveal who is paid a salary).
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return { map: {} };
    const salFilter = role !== 'owner' ? ` AND lower(btrim(category)) <> 'salaries'` : '';
    const { rows } = await pool.query<{ vendor: string; category: string }>(
      `SELECT lower(btrim(vendor)) AS vendor,
              mode() WITHIN GROUP (ORDER BY category) AS category
         FROM expenses
        WHERE COALESCE(btrim(vendor),'') <> '' AND COALESCE(btrim(category),'') <> ''${salFilter}
        GROUP BY 1`,
    );
    const map: Record<string, string> = {};
    for (const r of rows) map[r.vendor] = r.category;
    return { map };
  });

  /**
   * Suggested monthly budgets — rational, workload-based, not a flat average.
   *
   * The insight the owner pushed for: a budget must scale with how much work is
   * coming, not just what was spent before. So for each expense account we learn
   * a UNIT COST from the last 3 complete months and project it onto next month's
   * expected workload:
   *   • Petrol / fuel is driven by DELIVERIES and their DISTANCE. We weight every
   *     event by its delivery emirate (the delivery-zone fee is our distance
   *     proxy — farther emirate, more petrol), learn cost per weighted-delivery,
   *     and multiply by the weighted deliveries expected next month.
   *   • Consumables and everything else scale with the NUMBER OF BOOKINGS: cost
   *     per booking × bookings expected next month.
   *   • "Expected next month" = the higher of what's already booked on the
   *     calendar and the recent run-rate (bookings keep coming in, so booked is a
   *     floor, never the ceiling).
   * QuickBooks-imported rows are excluded (same as the live P&L) so nothing is
   * double-counted. Owner/manager (finance gate).
   */
  app.get('/api/admin/finance/budget-suggestions', async (request) => {
    const noSal = (request as any).staff?.role !== 'owner' ? ` AND lower(btrim(category)) <> 'salaries'` : '';
    // Month boundaries on the Dubai calendar (UTC+4, no DST). Learn from the last
    // 3 COMPLETE months; project onto next month.
    const dub = new Date(Date.now() + 4 * 3_600_000);
    const y = dub.getUTCFullYear(), mo = dub.getUTCMonth();
    const monthStart = (off: number) => new Date(Date.UTC(y, mo + off, 1)).toISOString().slice(0, 10);
    const winStart = monthStart(-3);   // start of the 3-month history window
    const curStart = monthStart(0);    // start of the current (partial) month
    const nextStart = monthStart(1);   // start of next month
    const nextEnd = monthStart(2);     // start of the month after next
    const currentYm = curStart.slice(0, 7);

    // Average delivery-zone fee — the distance weight for an event whose emirate
    // isn't in the zones table, and the unit petrol is scaled by.
    const avgFeeRow = await pool.query<{ avg: string }>(
      `SELECT COALESCE(ROUND(AVG(fee_fils)), 0)::bigint AS avg FROM delivery_zones WHERE fee_fils IS NOT NULL`,
    );
    const avgFee = Number(avgFeeRow.rows[0].avg);

    // Spend per account: history (complete months) vs this month so far. Exclude
    // QuickBooks-imported rows so this reconciles with the live P&L and never
    // double-counts an expense that was also entered manually.
    const spendRes = await pool.query<{ category: string; hist: string | null; this_month: string | null; months: number }>(
      `SELECT btrim(category) AS category,
              SUM(amount_fils) FILTER (WHERE spent_on >= $1 AND spent_on < $2)::bigint AS hist,
              SUM(amount_fils) FILTER (WHERE spent_on >= $2 AND spent_on < $3)::bigint AS this_month,
              COUNT(DISTINCT date_trunc('month', spent_on)) FILTER (WHERE spent_on >= $1 AND spent_on < $2)::int AS months
         FROM expenses
        WHERE COALESCE(source,'manual') <> 'quickbooks'
          AND category IS NOT NULL AND btrim(category) <> ''
          AND spent_on >= $1 AND spent_on < $3${noSal}
        GROUP BY 1`,
      [winStart, curStart, nextStart],
    );

    // Workload: events that happened in the history window, and what's already
    // booked for next month — each weighted by its delivery area. Plus the
    // part-timer entertainer engagements per period (we know the exact rates, so
    // this budget is computed from the rate card, not an expense average).
    const [evHist, evNext, ptRes] = await Promise.all([
      pool.query<{ n: number; weight: string; months: number }>(
        `SELECT COUNT(*)::int AS n,
                COALESCE(SUM(COALESCE(dz.fee_fils, $3)), 0)::bigint AS weight,
                COUNT(DISTINCT date_trunc('month', e.event_date))::int AS months
           FROM events e LEFT JOIN delivery_zones dz ON lower(dz.emirate) = lower(e.emirate)
          WHERE e.phase <> 'Cancelled' AND e.event_date >= $1 AND e.event_date < $2`,
        [winStart, curStart, avgFee],
      ),
      pool.query<{ n: number; weight: string }>(
        `SELECT COUNT(*)::int AS n, COALESCE(SUM(COALESCE(dz.fee_fils, $3)), 0)::bigint AS weight
           FROM events e LEFT JOIN delivery_zones dz ON lower(dz.emirate) = lower(e.emirate)
          WHERE e.phase <> 'Cancelled' AND e.event_date >= $1 AND e.event_date < $2`,
        [nextStart, nextEnd, avgFee],
      ),
      pool.query<{ clown_hist: number; face_hist: number; clown_cur: number; face_cur: number; clown_next: number; face_next: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE es.role IN ('clown','acrobat_clown') AND e.event_date >= $1 AND e.event_date < $2)::int AS clown_hist,
           COUNT(*) FILTER (WHERE es.role = 'face_painting'          AND e.event_date >= $1 AND e.event_date < $2)::int AS face_hist,
           COUNT(*) FILTER (WHERE es.role IN ('clown','acrobat_clown') AND e.event_date >= $2 AND e.event_date < $3)::int AS clown_cur,
           COUNT(*) FILTER (WHERE es.role = 'face_painting'          AND e.event_date >= $2 AND e.event_date < $3)::int AS face_cur,
           COUNT(*) FILTER (WHERE es.role IN ('clown','acrobat_clown') AND e.event_date >= $3 AND e.event_date < $4)::int AS clown_next,
           COUNT(*) FILTER (WHERE es.role = 'face_painting'          AND e.event_date >= $3 AND e.event_date < $4)::int AS face_next
           FROM event_staff es JOIN events e ON e.id = es.event_id
          WHERE es.role IN ('clown','acrobat_clown','face_painting')
            -- Only externally-staffed slots incur the AED 200/350 cost (matches
            -- the part-timer pay tracker); an internal cover costs nothing extra.
            AND es.part_time_name IS NOT NULL AND btrim(es.part_time_name) <> ''
            AND e.phase <> 'Cancelled'
            AND e.event_date >= $1 AND e.event_date < $4`,
        [winStart, curStart, nextStart, nextEnd],
      ),
    ]);

    const histEvents = evHist.rows[0].n;
    const histWeight = Number(evHist.rows[0].weight);
    const monthsWithEvents = Math.max(1, evHist.rows[0].months);
    const bookedNext = evNext.rows[0].n;
    const bookedNextWeight = Number(evNext.rows[0].weight);

    // Expected next-month workload: bookings are still filling in, so take the
    // higher of what's booked and the recent run-rate.
    const runRateEvents = histEvents / monthsWithEvents;
    const expectedEvents = Math.max(bookedNext, Math.round(runRateEvents));
    const avgWeightPerEvent = histEvents > 0 ? histWeight / histEvents : avgFee;
    const expectedWeight = bookedNext >= expectedEvents
      ? bookedNextWeight
      : bookedNextWeight + (expectedEvents - bookedNext) * avgWeightPerEvent;

    // Round UP to the nearest AED 25 — a tidy budget figure.
    const tidy = (fils: number) => Math.max(2500, Math.ceil(fils / 2500) * 2500);
    const FUEL_RE = /fuel|petrol|diesel|gasoline|salik|mileage|transport/i;

    const categories = spendRes.rows
      .map((r) => {
        const hist = Number(r.hist ?? 0);
        const thisMonthFils = Number(r.this_month ?? 0);
        const monthsUsed = Math.max(1, r.months);
        const category = r.category;

        let suggestedFils: number;
        let basis: 'deliveries' | 'bookings' | 'history';
        let perEventFils = histEvents > 0 ? Math.round(hist / histEvents) : 0;

        if (FUEL_RE.test(category) && histWeight > 0 && expectedWeight > 0) {
          // Petrol scales with distance driven: cost per weighted-delivery ×
          // the weighted deliveries expected next month.
          suggestedFils = (hist / histWeight) * expectedWeight;
          basis = 'deliveries';
        } else if (histEvents > 0 && perEventFils > 0) {
          // Everything else scales with the number of bookings.
          suggestedFils = perEventFils * expectedEvents;
          basis = 'bookings';
        } else {
          // No usable per-booking history (e.g. a brand-new account with only
          // this month's spend) — fall back to the monthly figure we do have.
          suggestedFils = Math.max(hist / monthsUsed, thisMonthFils);
          basis = 'history';
        }

        suggestedFils = tidy(Math.round(suggestedFils));
        const ratio = suggestedFils > 0 ? thisMonthFils / suggestedFils : 0;
        const status = thisMonthFils > suggestedFils ? 'over' : ratio >= 0.8 ? 'near' : 'under';
        return {
          category,
          basis,
          monthsUsed,
          expectedEvents,
          perEventFils,
          perEventDisplay: formatAed(perEventFils),
          histFils: hist,
          thisMonthFils,
          thisMonthDisplay: formatAed(thisMonthFils),
          suggestedFils,
          suggestedDisplay: formatAed(suggestedFils),
          status,
        };
      })
      // Show an account only once it has real spend to learn from.
      .filter((c) => c.histFils > 0 || c.thisMonthFils > 0)
      .sort((a, b) => b.suggestedFils - a.suggestedFils);

    // ── Part-timers (clown & face paint) — from the KNOWN rate card ───────────
    // We don't guess this from an expense average: we know each clown is AED 200
    // and each face painter AED 350, and we can count the engagements. Project
    // the per-booking rate onto next month's expected bookings (or use what's
    // already booked, whichever is higher).
    const CLOWN_FILS = 20000, FACEPAINT_FILS = 35000;
    const pt = ptRes.rows[0];
    const perBookClown = histEvents > 0 ? pt.clown_hist / histEvents : 0;
    const perBookFace = histEvents > 0 ? pt.face_hist / histEvents : 0;
    const expClown = Math.max(pt.clown_next, Math.round(perBookClown * expectedEvents));
    const expFace = Math.max(pt.face_next, Math.round(perBookFace * expectedEvents));
    const ptSuggested = tidy(expClown * CLOWN_FILS + expFace * FACEPAINT_FILS);
    const ptThisMonth = pt.clown_cur * CLOWN_FILS + pt.face_cur * FACEPAINT_FILS;
    // Only surface it once there's a track record OR something already booked.
    if (pt.clown_hist + pt.face_hist + pt.clown_next + pt.face_next > 0) {
      const ratio = ptSuggested > 0 ? ptThisMonth / ptSuggested : 0;
      categories.unshift({
        category: 'Part-timers (clown & face paint)',
        basis: 'ratecard' as any,
        monthsUsed: monthsWithEvents,
        expectedEvents,
        // Reuse perEvent fields to carry the expected head-counts for the UI note.
        perEventFils: 0,
        perEventDisplay: `${expClown} clown @ AED 200 · ${expFace} face @ AED 350`,
        histFils: pt.clown_hist * CLOWN_FILS + pt.face_hist * FACEPAINT_FILS,
        thisMonthFils: ptThisMonth,
        thisMonthDisplay: formatAed(ptThisMonth),
        suggestedFils: ptSuggested,
        suggestedDisplay: formatAed(ptSuggested),
        status: ptThisMonth > ptSuggested ? 'over' : ratio >= 0.8 ? 'near' : 'under',
      });
    }

    return {
      currentMonth: currentYm,
      monthsUsed: monthsWithEvents,
      expectedEvents,
      bookedNext,
      categories,
    };
  });


// Owner's rule (Nov 2026): purchase expenses list the items bought, one by one.
const ITEMS_RULE_START = '2026-11-08';
const lineItemSchema = z.array(z.object({
  name: z.string().max(160),
  qty: z.number().min(0).max(100000).optional(),
  unitFils: z.number().int().min(0).nullable().optional(),
})).max(200);
const chargesSchema = z.object({
  vatFils: z.number().int().min(0).optional(),
  deliveryFils: z.number().int().min(0).optional(),
  discountFils: z.number().int().min(0).optional(),
  otherFils: z.number().int().min(0).optional(),
});
const ITEMS_REQUIRED = {
  error: 'items_required',
  message: 'Add the items bought, one by one (name + quantity), before saving this expense.',
};
  /** Record an expense. */
  app.post('/api/admin/expenses', async (request, reply) => {
    const schema = z.object({
      // Any account name (the presets, or a real QuickBooks account the owner
      // picks/types) — not a fixed enum, so the dynamic account list works.
      category: z.string().min(1).max(80).default('other'),
      description: z.string().min(1).max(300),
      // Owner's rule: every expense has a vendor and a real amount (audit 2026-11-10).
      amountFils: z.number().int().positive(),
      vendor: z.string().trim().min(1).max(200),
      eventId: z.string().optional(),
      spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      receiptUrl: z.string().url().nullable().optional(),
      paymentMethod: z.enum(PAYMENT_METHODS).optional(),
      lineItems: lineItemSchema.optional(),
      charges: chargesSchema.optional(),
      // Owner, 11 Dec: the supplier's invoice number (QuickBooks «Ref no.»).
      refNo: z.string().trim().max(60).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    const d = parsed.data;
    const items = cleanExpenseItems(d.lineItems);
    if (expenseNeedsItems(d.category) && items.length === 0) return reply.status(400).send(ITEMS_REQUIRED);
    const { rows } = await pool.query(
      `INSERT INTO expenses (category, description, amount_fils, vendor, event_id, spent_on, receipt_url, payment_method, recorded_by, line_items, extra_charges, ref_no)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, (now() AT TIME ZONE 'Asia/Dubai')::date),$7,$8,$9,$10::jsonb,$11::jsonb,NULLIF($12,'')) RETURNING *`,
      [
        d.category, d.description, d.amountFils, d.vendor ?? null, d.eventId ?? null,
        d.spentOn ?? null, d.receiptUrl ?? null, d.paymentMethod ?? null,
        String((request as any).staff?.name ?? 'Staff'), JSON.stringify(items), JSON.stringify(cleanExpenseCharges(d.charges)), d.refNo ?? null,
      ],
    );
    return reply.status(201).send({ ...rows[0], amountDisplay: formatAed(Number(rows[0].amount_fils)) });
  });

  /** Edit or delete an expense. */
  app.patch('/api/admin/expenses/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({
      // Lenient string (not enum) so editing a historical expense with an older
      // category label never fails validation.
      category: z.string().min(1).max(80).optional(),
      description: z.string().min(1).max(300).optional(),
      // Same rule as POST: a real (positive) amount and a non-empty vendor.
      amountFils: z.number().int().positive().optional(),
      vendor: z.string().trim().min(1).max(200).nullable().optional(),
      spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
      // A receipt image URL, or null to remove the attached receipt. Absent =
      // leave the current receipt untouched.
      receiptUrl: z.string().url().nullable().optional(),
      lineItems: lineItemSchema.optional(),
      charges: chargesSchema.optional(),
      // Owner, 11 Dec: the invoice number can be corrected; '' or null clears it, absent leaves it.
      refNo: z.string().trim().max(60).nullable().optional(),
      // Review 3: the party (EV-…) / project Sheikha linked can be checked and fixed here; '' or null clears it.
      eventId: z.string().trim().max(40).nullable().optional(),
      project: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    if (parsed.data.eventId) {
      const ev = await pool.query(`SELECT 1 FROM events WHERE id = $1`, [parsed.data.eventId.toUpperCase()]);
      if (!ev.rowCount) return reply.status(400).send({ error: 'event_not_found', message: `No party ${parsed.data.eventId} in Ops.` });
    }
    const d = parsed.data;
    const items = d.lineItems !== undefined ? cleanExpenseItems(d.lineItems) : null;
    // New-rule expenses (created from ITEMS_RULE_START) can't be saved without items;
    // older history can be edited freely.
    {
      const cur = await pool.query(`SELECT category, line_items, (created_at AT TIME ZONE 'Asia/Dubai')::date >= $2::date AS is_new FROM expenses WHERE id = $1`, [id, ITEMS_RULE_START]);
      const row = cur.rows[0];
      // Salaries are owner-only: a non-owner can't see (404) or file into them.
      if ((request as any).staff?.role !== 'owner') {
        if (row && String(row.category ?? '').trim().toLowerCase() === 'salaries') return reply.status(404).send({ error: 'not_found' });
        if (d.category !== undefined && d.category.trim().toLowerCase() === 'salaries') {
          return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
        }
      }
      if (row?.is_new) {
        const cat = d.category ?? row.category;
        const finalItems = items ?? (Array.isArray(row.line_items) ? row.line_items : []);
        if (expenseNeedsItems(cat) && finalItems.length === 0) return reply.status(400).send(ITEMS_REQUIRED);
      }
    }
    const before = (await pool.query<{ category: string | null; vendor: string | null }>(`SELECT category, vendor FROM expenses WHERE id = $1`, [id])).rows[0];
    const { rows } = await pool.query(
      `UPDATE expenses SET
         category = COALESCE($2, category),
         description = COALESCE($3, description),
         amount_fils = COALESCE($4, amount_fils),
         vendor = COALESCE($5, vendor),
         spent_on = COALESCE($6, spent_on),
         payment_method = COALESCE($7, payment_method),
         receipt_url = CASE WHEN $8::boolean THEN $9::text ELSE receipt_url END,
         line_items = COALESCE($10::jsonb, line_items),
         extra_charges = COALESCE($11::jsonb, extra_charges),
         ref_no = CASE WHEN $12::boolean THEN NULLIF($13::text, '') ELSE ref_no END,
         event_id = CASE WHEN $14::boolean THEN NULLIF(upper($15::text), '') ELSE event_id END,
         project = CASE WHEN $16::boolean THEN NULLIF($17::text, '') ELSE project END
       WHERE id = $1 RETURNING *`,
      [id, d.category ?? null, d.description ?? null, d.amountFils ?? null, d.vendor ?? null, d.spentOn ?? null, d.paymentMethod ?? null,
       d.receiptUrl !== undefined, d.receiptUrl ?? null, items ? JSON.stringify(items) : null,
       d.charges ? JSON.stringify(cleanExpenseCharges(d.charges)) : null, d.refNo !== undefined, d.refNo ?? null,
       d.eventId !== undefined, d.eventId ?? null, d.project !== undefined, d.project ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Review 3: a category fixed here also fixes the supplier's default that Sheikha set, so the next receipt from
    // that supplier gets the right one (it used to come back wrong every time).
    if (d.category && before && d.category.trim().toLowerCase() !== String(before.category ?? '').trim().toLowerCase()) {
      await pool.query(`UPDATE suppliers SET default_category = $2 WHERE default_category IS NOT NULL AND lower(btrim(name)) = lower(btrim($1))`,
        [rows[0].vendor ?? before.vendor ?? '', d.category.trim()]).catch(() => {});
    }
    return { ...rows[0], amountDisplay: formatAed(Number(rows[0].amount_fils)) };
  });

  app.delete('/api/admin/expenses/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    // Salaries are owner-only: a non-owner gets 404 for a salary row.
    if ((request as any).staff?.role !== 'owner') {
      const cur = await pool.query(`SELECT lower(btrim(COALESCE(category,''))) = 'salaries' AS sal FROM expenses WHERE id = $1`, [id]);
      if (cur.rows[0]?.sal) return reply.status(404).send({ error: 'not_found' });
    }
    // EX5: if this expense was posted from a bank-feed row, return that row to the
    // Bank Inbox as pending BEFORE deleting. The FK ON DELETE SET NULL only nulls
    // expense_id and leaves status='approved' with its dedup key intact — so a
    // mistaken delete would otherwise lose the spend forever (never re-captured,
    // never re-reviewable). Purely manual expenses (no linked bank row) are
    // untouched: the WHERE matches nothing. Both writes run in ONE transaction so
    // a failure between them can't leave the expense deleted while its bank row is
    // stuck 'approved' (spend lost) — or vice-versa.
    const gone = await withTransaction(async (db) => {
      await db.query(`UPDATE bank_transactions SET status='pending', expense_id=NULL WHERE expense_id = $1`, [id]);
      return (await db.query(`DELETE FROM expenses WHERE id = $1`, [id])).rowCount ?? 0;
    });
    // Finance review: say so when nothing was deleted (wrong id / already gone).
    if (!gone) return reply.status(404).send({ error: 'not_found' });
    return { deleted: true };
  });

  /* ---------------- Bank Inbox (#16) ------------------------------- */

  /** List bank transactions (default: pending first). Manager + Owner. */
  app.get('/api/admin/bank-transactions', async (request) => {
    const status = String((request.query as any)?.status ?? 'all');
    const { listBankTransactions } = await import('../domain/bankInbox.js');
    const rows = await listBankTransactions(status);
    return rows.map((r) => ({ ...r, amountDisplay: formatAed(Number(r.amount_fils)) }));
  });

  /** Manually log a spend that didn't auto-capture (a Wio card, cash, etc.) → a
   *  PENDING row in the approval queue, exactly like an auto-captured alert. */
  app.post('/api/admin/bank-transactions/manual', async (request, reply) => {
    const schema = z.object({
      amountFils: z.number().int().positive(),
      merchant: z.string().max(120).optional(),
      source: z.string().max(30).optional(),
      spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      note: z.string().max(400).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const actor = String((request as any).staff?.name ?? 'Staff');
    const postedOn = p.data.spentOn ?? dubaiTodayYmd();
    // Dedupe a double-tap: the key is amount + merchant + date + minute, and any
    // same amount/merchant/date manual entry in the last 2 minutes is refused.
    const keyBase = `manual|${p.data.amountFils}|${(p.data.merchant ?? '').trim().toLowerCase()}|${postedOn}|`;
    const recent = await pool.query(
      `SELECT id FROM bank_transactions WHERE left(dedupe_key, $2) = $1 AND created_at > now() - interval '2 minutes' LIMIT 1`,
      [keyBase, keyBase.length],
    );
    if (recent.rows[0]) {
      return reply.status(409).send({ error: 'duplicate', message: 'This entry was just logged.', id: String(recent.rows[0].id) });
    }
    const { ingestExternalTxn } = await import('../domain/bankInbox.js');
    const res = await ingestExternalTxn({
      amountFils: p.data.amountFils, direction: 'debit', kind: 'purchase',
      merchant: p.data.merchant ?? null, postedOn,
      raw: p.data.note ?? `Manual entry by ${actor}: ${p.data.merchant ?? 'expense'} AED ${(p.data.amountFils / 100).toFixed(2)}`,
      source: p.data.source ?? 'manual',
      dedupeKey: `${keyBase}${Math.floor(Date.now() / 60_000)}`,
    });
    if (res.duplicate) return reply.status(409).send({ error: 'duplicate', message: 'This entry was just logged.', id: res.id });
    return { ok: true, id: res.id };
  });

  /**
   * Ad performance for the Leads page. EVERY Eventana booking comes from Instagram
   * ads (owner's standing fact), so revenue is fully ad-attributable: this ties the
   * month's ad spend to the real booking count → cost-per-booking and ROAS.
   * Manager + Owner. ?month=YYYY-MM (default current month).
   */
  app.get('/api/admin/ad-performance', async (request, reply) => {
    // Returns monthly booking REVENUE + ad spend → owner-only, same as
    // /finance and /today (revenue is never shown to managers/employees).
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden', message: 'Owner only.' });
    const q = request.query as { month?: string };
    const month = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month! : dubaiMonthYm();
    const start = `${month}-01`;
    const end = (() => { const [y, mo] = month.split('-').map(Number); const d = new Date(Date.UTC(y, mo, 1)); return d.toISOString().slice(0, 10); })();
    const [spendR, bookR] = await Promise.all([
      pool.query<{ v: string }>(
        `SELECT COALESCE(SUM(amount_fils),0)::bigint v FROM expenses
          WHERE spent_on >= $1 AND spent_on < $2
            AND COALESCE(source,'manual') <> 'quickbooks'
            AND (COALESCE(category,'') ~* '(advertis|marketing|meta|facebook|instagram|snapchat|tiktok|google ads|\\yads\\y)')`,
        [start, end],
      ).catch(() => ({ rows: [{ v: '0' }] })),
      // Bookings are counted by WHEN THE BOOKING WAS MADE (created_at = money-in /
      // booking date), NOT by the event date — this month's ad spend produces this
      // month's BOOKINGS (often for future parties), so ROAS and cost-per-booking
      // must match ad spend to bookings made in the same month. (finance_receipts.date
      // holds the EVENT date, which is the wrong basis for ad performance.)
      pool.query<{ n: number; v: string }>(
        // Bookings by the BOOKING date (booked_on) — the real booking day; fall back
        // to created_at only if it's somehow missing. Matches ad spend (by month) to
        // the bookings that month's ads produced.
        // Money from receipt_money_by_day (a merged add-on counts on its own day);
        // only base slices count as bookings — an add-on is never a new booking.
        `SELECT count(*) FILTER (WHERE m.slice = 'base')::int n, COALESCE(SUM(m.amount_fils),0)::bigint v
           FROM receipt_money_by_day m JOIN finance_receipts r ON r.id = m.receipt_id
          WHERE COALESCE(m.slice_booked_on, r.created_at::date) >= $1::date
            AND COALESCE(m.slice_booked_on, r.created_at::date) < $2::date`,
        [start, end],
      ).catch(() => ({ rows: [{ n: 0, v: '0' }] })),
    ]);
    const adSpendFils = Number(spendR.rows[0].v);
    const bookings = Number(bookR.rows[0].n);
    const revenueFils = Number(bookR.rows[0].v);
    // No ad spend recorded yet this month → no cost per booking ("—"), not AED 0.
    const costPerBookingFils = bookings > 0 && adSpendFils > 0 ? Math.round(adSpendFils / bookings) : null;
    const roas = adSpendFils > 0 ? Math.round((revenueFils / adSpendFils) * 10) / 10 : null;
    return {
      month,
      adSpendFils, adSpendDisplay: formatAed(adSpendFils),
      bookings,
      revenueFils, revenueDisplay: formatAed(revenueFils),
      costPerBookingFils, costPerBookingDisplay: costPerBookingFils != null ? formatAed(costPerBookingFils) : null,
      roas,
    };
  });

  /** Attach/replace a receipt on a pending bank transaction (before approval). */
  app.post('/api/admin/bank-transactions/:id/receipt', async (request, reply) => {
    const id = String((request.params as { id: string }).id);
    const schema = z.object({ receiptUrl: z.string().url().nullable() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { setBankTransactionReceipt } = await import('../domain/bankInbox.js');
    const ok = await setBankTransactionReceipt(id, parsed.data.receiptUrl);
    if (!ok) return reply.status(404).send({ error: 'not_found_or_decided' });
    return { ok: true };
  });

  /** Approve → post to expenses. Marsha + Owner/Manager. */
  app.post('/api/admin/bank-transactions/:id/approve', async (request, reply) => {
    const id = String((request.params as { id: string }).id);
    const schema = z.object({
      category: z.string().min(1).max(80).optional(),
      vendor: z.string().max(200).nullable().optional(),
      description: z.string().max(300).nullable().optional(),
      receiptUrl: z.string().url().nullable().optional(),
      spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      paymentMethod: z.enum(PAYMENT_METHODS).optional(),
      amountFils: z.number().int().positive().optional(),
      note: z.string().max(500).nullable().optional(),
      lineItems: lineItemSchema.optional(),
      charges: chargesSchema.optional(),
      // Audit 11 Dec: approve even though the same amount was entered by hand that day (a second purchase).
      allowDuplicate: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    const actor = String((request as any).staff?.name ?? 'Staff');
    const items = cleanExpenseItems(parsed.data.lineItems);
    // Only an explicitly chosen purchase account needs items (fee/settlement rows
    // approve with their automatic account, which is exempt).
    if (parsed.data.category && expenseNeedsItems(parsed.data.category) && items.length === 0) {
      return reply.status(400).send(ITEMS_REQUIRED);
    }
    const { approveBankTransaction } = await import('../domain/bankInbox.js');
    const res = await approveBankTransaction(id, { ...parsed.data, lineItems: items, charges: cleanExpenseCharges(parsed.data.charges) }, actor);
    if (!res.ok) return reply.status(res.reason === 'not_found' ? 404 : 409).send({ error: res.reason });
    return { ok: true, expenseId: res.expenseId };
  });

  /** Ignore a pending transaction. OWNER ONLY. */
  app.post('/api/admin/bank-transactions/:id/ignore', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') {
      return reply.status(403).send({ error: 'forbidden', message: 'Only the owner can ignore a transaction.' });
    }
    const id = String((request.params as { id: string }).id);
    const actor = String((request as any).staff?.name ?? 'Owner');
    const { ignoreBankTransaction } = await import('../domain/bankInbox.js');
    const res = await ignoreBankTransaction(id, actor);
    if (!res.ok) return reply.status(res.reason === 'not_found' ? 404 : 409).send({ error: res.reason });
    return { ok: true };
  });

  // ── Data migration from QuickBooks ─────────────────────────────────────────
  // Mint a short-lived ticket so the owner's QuickBooks browser tab can pipe
  // scraped rows (customers, invoices) straight into the PUBLIC /api/import
  // route without exposing the staff token to the qbo.intuit.com page.
  app.post('/api/admin/import/ticket', async () => issueImportTicket());

  // Dashboard file upload: the browser parses the exported QuickBooks sheet into
  // rows and posts them here (authenticated). Same idempotent upsert as the
  // public sink. This is the simplest path for the owner — export, then upload.
  app.post('/api/admin/import/rows', async (request, reply) => {
    const body = request.body as { kind?: string; rows?: any[] } | undefined;
    const rows = Array.isArray(body?.rows) ? body!.rows : [];
    if (rows.length > 5000) return reply.status(413).send({ error: 'too_many_rows' });
    try {
      return await importRows(String(body?.kind ?? ''), rows);
    } catch {
      return reply.status(400).send({ error: 'unknown_kind' });
    }
  });

  // Progress counters so the migration can be verified without reading any PII.
  // Distinct product/package names in the imported invoices, with line counts
  // and totals — so duplicate names (a package renamed in QuickBooks, e.g.
  // "Bronze" vs "New Silver Pakage") can be spotted and merged.
  app.get('/api/admin/import/products', async () => {
    const { rows } = await pool.query(
      `SELECT product, count(*)::int AS lines, coalesce(sum(total_fils),0)::bigint AS total_fils
         FROM historical_orders
        WHERE product IS NOT NULL AND product <> ''
        GROUP BY product
        ORDER BY lower(product)`,
    );
    return rows.map((r) => ({ ...r, totalDisplay: formatAed(Number(r.total_fils)) }));
  });

  // Merge product names: { map: { "old name": "canonical name", ... } }.
  app.post('/api/admin/import/products/merge', async (request, reply) => {
    const schema = z.object({ map: z.record(z.string().min(1).max(200)) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    let updated = 0;
    for (const [from, to] of Object.entries(parsed.data.map)) {
      if (from === to) continue;
      const { rowCount } = await pool.query(
        `UPDATE historical_orders SET product = $2 WHERE product = $1`,
        [from, to],
      );
      updated += rowCount ?? 0;
    }
    return { updated };
  });

  // Revenue per year, computed straight from the imported invoice lines — the
  // real income history, no manual entry needed. (Discount lines are negative,
  // so the sum is net revenue.)
  app.get('/api/admin/import/revenue-by-year', async () => {
    const { rows } = await pool.query(
      // Exclude 'Payment' rows: QuickBooks records a payment against an invoice as
      // its own historical_orders row carrying the amount, so summing both the
      // invoice line AND its payment double-counts the money. Every other revenue
      // path (CEO yearsPnl, byEmirate/byTheme, themeSheet) already excludes it.
      `SELECT extract(year FROM txn_date)::int AS year,
              count(DISTINCT doc_number)::int AS invoices,
              count(*)::int AS lines,
              coalesce(sum(total_fils),0)::bigint AS revenue_fils,
              coalesce(-sum(discount_fils),0)::bigint AS discount_fils
         FROM historical_orders
        WHERE txn_date IS NOT NULL AND COALESCE(txn_type,'') <> 'Payment'
        GROUP BY 1 ORDER BY 1`,
    );
    return rows.map((r) => ({
      year: r.year,
      invoices: r.invoices,
      lines: r.lines,
      revenueFils: Number(r.revenue_fils),
      revenueDisplay: formatAed(Number(r.revenue_fils)),
      discountFils: Number(r.discount_fils),
      discountDisplay: formatAed(Number(r.discount_fils)),
    }));
  });

  // Save total expenses per year (summed on the client from a QuickBooks
  // expense report). { byYear: { "2023": fils, ... } }.
  app.post('/api/admin/import/expenses', async (request, reply) => {
    const schema = z.object({ byYear: z.record(z.number().int().min(0)) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    let saved = 0;
    for (const [y, fils] of Object.entries(parsed.data.byYear)) {
      const year = Number(y);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) continue;
      await pool.query(
        `INSERT INTO expense_years (year, expenses_fils, updated_at) VALUES ($1,$2, now())
         ON CONFLICT (year) DO UPDATE SET expenses_fils = EXCLUDED.expenses_fils, updated_at = now()`,
        [year, fils],
      );
      saved += 1;
    }
    return { saved };
  });

  // Profit & loss per year: revenue from the imported invoices, expenses from
  // expense_years, and the derived profit + margin. This is the "no manual
  // entry" P&L the owner asked for.
  app.get('/api/admin/import/pnl-by-year', async () => {
    const { rows } = await pool.query(
      `SELECT y.year,
              coalesce(r.revenue_fils, 0)::bigint AS revenue_fils,
              coalesce(e.expenses_fils, 0)::bigint AS expenses_fils
         FROM (
                SELECT DISTINCT extract(year FROM txn_date)::int AS year FROM historical_orders WHERE txn_date IS NOT NULL
                UNION SELECT year FROM expense_years
              ) y
         LEFT JOIN (
                -- Exclude 'Payment' rows: a payment against an invoice is its own
                -- historical_orders row carrying the amount, so summing both the
                -- invoice line and its payment double-counts. Matches every other path.
                SELECT extract(year FROM txn_date)::int AS year, sum(total_fils) AS revenue_fils
                  FROM historical_orders WHERE txn_date IS NOT NULL AND COALESCE(txn_type,'') <> 'Payment' GROUP BY 1
              ) r ON r.year = y.year
         LEFT JOIN expense_years e ON e.year = y.year
        ORDER BY y.year`,
    );
    return rows.map((r) => {
      const revenue = Number(r.revenue_fils);
      const expenses = Number(r.expenses_fils);
      const profit = revenue - expenses;
      return {
        year: r.year,
        revenueFils: revenue, revenueDisplay: formatAed(revenue),
        expensesFils: expenses, expensesDisplay: formatAed(expenses),
        profitFils: profit, profitDisplay: formatAed(profit),
        marginPct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
        hasExpenses: expenses > 0,
      };
    });
  });

  // ── Finance module (QuickBooks-style: customers, items, invoices, receipts,
  //    accounting). All under /api/admin/finance/… so it inherits the manager gate.
  const lineItemsSchema = z.array(z.object({
    name: z.string().min(1).max(200),
    qty: z.number().min(0),
    priceFils: z.number().int(),
    description: z.string().max(1000).nullish(),
  }));
  const docSchema = z.object({
    customerId: z.number().int().nullable().optional(),
    customerName: z.string().min(1).max(200),
    items: lineItemsSchema.default([]),
    discountFils: z.number().int().min(0).default(0),
    shippingFils: z.number().int().min(0).default(0),
    message: z.string().max(1000).optional(),
    // Guest-of-honour / baby name + theme + age echoed on the receipt.
    eventFor: z.string().max(120).nullable().optional(),
    theme: z.string().max(120).nullable().optional(),
    age: z.string().max(40).nullable().optional(),
    // Party start time shown on the receipt, "HH:MM" 24h.
    eventTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    // Free-text delivery address (villa / building / place name) for the team.
    addressNote: z.string().max(300).nullable().optional(),
    // Customer hasn't fixed a date yet → show "TBD" and hold reminders.
    dateTbd: z.boolean().optional(),
    // Payment method shown on the receipt (Tabby / Tamara / Bank transfer / …).
    paidWith: z.string().max(40).optional(),
    // Celebration type id (CELEBRATION_TYPES) carried onto the converted event.
    celebrationType: z.string().max(40).nullable().optional(),
    // BOOKING date (money-in day) for a receipt entered later than the sale —
    // was silently dropped, so every manual receipt was booked "today" (audit).
    bookedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  });

  app.get('/api/admin/finance/customers', async (request) =>
    finance.listCustomers((request.query as { q?: string }).q));
  app.post('/api/admin/finance/customers', async (request, reply) => {
    const schema = z.object({
      fullName: z.string().min(1).max(200),
      email: z.string().max(200).optional(),
      phone: z.string().max(60).optional(),
      backupPhone: z.string().max(60).optional(),
      emirate: z.string().max(60).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    // A provided number must carry a dialling key (UAE 05X/5X is promoted to
    // +9715XXXXXXXX). Empty is allowed; a keyless number is rejected.
    const d = { ...p.data };
    if (d.phone && d.phone.trim()) {
      const v = toValidCustomerPhone(d.phone);
      if (!v) return reply.status(400).send({ error: 'invalid_phone', message: 'Enter the phone with its country code, e.g. +971 50 123 4567.' });
      d.phone = v;
    }
    if (d.backupPhone && d.backupPhone.trim()) {
      const v = toValidCustomerPhone(d.backupPhone);
      if (!v) return reply.status(400).send({ error: 'invalid_backup_phone', message: 'Enter the backup number with its country code, e.g. +971 50 123 4567.' });
      d.backupPhone = v;
    }
    return finance.addCustomer(d);
  });

  // ── Customers (CRM master) — manager/owner only (PII + spend) ──────────────
  app.get('/api/admin/customers', async (request) =>
    finance.customersMaster((request.query as { q?: string }).q));
  app.get('/api/admin/customers/:id', async (request, reply) => {
    const c = await finance.customerDetail(Number((request.params as { id: string }).id));
    return c ?? reply.status(404).send({ error: 'not_found' });
  });
  app.patch('/api/admin/customers/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({
      fullName: z.string().max(200).optional(),
      email: z.string().max(200).optional(),
      phone: z.string().max(60).optional(),
      backupPhone: z.string().max(60).optional(),
      emirate: z.string().max(60).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    // A provided number must carry a dialling key (UAE 05X/5X → +9715XXXXXXXX);
    // a keyless number is rejected so nothing keyless is saved on an edit either.
    const d = { ...p.data };
    if (d.phone != null && d.phone.trim()) {
      const v = toValidCustomerPhone(d.phone);
      if (!v) return reply.status(400).send({ error: 'invalid_phone', message: 'Enter the phone with its country code, e.g. +971 50 123 4567.' });
      d.phone = v;
    }
    if (d.backupPhone != null && d.backupPhone.trim()) {
      const v = toValidCustomerPhone(d.backupPhone);
      if (!v) return reply.status(400).send({ error: 'invalid_backup_phone', message: 'Enter the backup number with its country code, e.g. +971 50 123 4567.' });
      d.backupPhone = v;
    }
    const r = await finance.updateCustomer(id, d);
    if (r) logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'customer_update', target: String(id), detail: d });
    return r ?? reply.status(404).send({ error: 'not_found' });
  });

  app.get('/api/admin/finance/items', async () => finance.listItems());
  app.post('/api/admin/finance/items', async (request, reply) => {
    const p = z.object({ name: z.string().trim().min(1).max(200), priceFils: z.number().int().min(0), description: z.string().trim().max(1000).optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const by = String((request as any).staff?.name ?? 'staff');
    const item = await finance.createFinanceItem(p.data.name, p.data.priceFils, by, p.data.description ?? null);
    // Notify owner/manager that a new product/service was created.
    await pool.query(
      `INSERT INTO notifications (channel, template, scheduled_for, payload)
       VALUES ('push','new_product', now(), $1)`,
      [JSON.stringify({ name: item.name, priceFils: item.priceFils, by })],
    ).catch(() => {});
    void (async () => {
      const owners = await pool.query(`SELECT id, name, access_level FROM team_members WHERE access_level IN ('owner','manager') AND active`).catch(() => ({ rows: [] as any[] }));
      for (const o of owners.rows.filter((x: any) => x.access_level === 'owner' || x.role === 'owner')) void pushToOwner('staff', o.id, '🆕 New product added', `${item.name} — ${formatAed(item.priceFils)} (by ${by})`);
    })();
    logAudit({ actor: by, role: (request as any).staff?.role, action: 'new_product', detail: { name: item.name } });
    return item;
  });

  // Active themes (for the event-edit theme picker).
  app.get('/api/admin/themes-list', async () => {
    const { rows } = await pool.query(`SELECT id, name, celebration_type FROM themes WHERE active ORDER BY celebration_type, name`);
    return { rows };
  });

  // ── Products (custom finance items) — list / edit price+description / delete ─
  app.get('/api/admin/products', async () => {
    const { rows } = await pool.query(
      `SELECT id, name, price_fils, description FROM finance_items ORDER BY lower(name)`,
    );
    return { rows: rows.map((r) => ({ id: Number(r.id), name: r.name, priceFils: Number(r.price_fils), priceDisplay: formatAed(Number(r.price_fils)), description: r.description ?? null })) };
  });
  app.patch('/api/admin/products/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({
      name: z.string().trim().min(1).max(200).optional(),
      priceFils: z.number().int().min(0).optional(),
      description: z.string().trim().max(1000).nullable().optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const sets: string[] = []; const vals: any[] = [id]; let i = 2;
    if (p.data.name !== undefined) { sets.push(`name = $${i++}`); vals.push(p.data.name); }
    if (p.data.priceFils !== undefined) { sets.push(`price_fils = $${i++}`); vals.push(p.data.priceFils); }
    if (p.data.description !== undefined) { sets.push(`description = $${i++}`); vals.push(p.data.description); }
    if (sets.length === 0) return reply.status(400).send({ error: 'nothing_to_update' });
    const { rows } = await pool.query(`UPDATE finance_items SET ${sets.join(', ')} WHERE id = $1 RETURNING id, name, price_fils, description`, vals);
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'product_edit', target: String(id), detail: p.data });
    return { id: Number(rows[0].id), name: rows[0].name, priceFils: Number(rows[0].price_fils), description: rows[0].description ?? null };
  });
  app.delete('/api/admin/products/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    await pool.query(`DELETE FROM finance_items WHERE id = $1`, [id]);
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'product_delete', target: String(id) });
    return reply.status(204).send();
  });

  // Supplier NAMES only, ordered by how often we buy from them (most-used first),
  // for the "report a missing item" supplier picker. Names only — no money — so
  // it's safe for any staff member (not just owner/manager).
  app.get('/api/admin/supplier-names', async (request, reply) => {
    // Names only (no money) → owner, manager and employees (the inventory /
    // missing-item picker). Drivers are already kept out by the preHandler.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager' && role !== 'employee') return reply.status(403).send({ error: 'forbidden' });
    // Non-owners never see salary payees (vendors only ever paid as Salaries).
    const salFilter = role !== 'owner' ? ` AND lower(btrim(COALESCE(category,''))) <> 'salaries'` : '';
    // Distinct expense vendors ranked by how many times they appear (= how often
    // we buy from them), plus any saved-directory supplier not already there.
    const vend = await pool.query<{ name: string; n: string }>(
      `SELECT min(vendor) AS name, count(*) AS n
         FROM expenses
        WHERE vendor IS NOT NULL AND btrim(vendor) <> ''${salFilter}
        GROUP BY lower(vendor)
        ORDER BY count(*) DESC, min(vendor)
        LIMIT 300`,
    );
    const seen = new Set(vend.rows.map((r) => r.name.toLowerCase()));
    const saved = await pool.query<{ name: string }>(`SELECT name FROM suppliers WHERE active ORDER BY name`);
    const names = [...vend.rows.map((r) => r.name)];
    for (const s of saved.rows) if (!seen.has(s.name.toLowerCase())) names.push(s.name);
    return { names };
  });

  // ── Suppliers directory — who we buy from ──────────────────────────────────
  app.get('/api/admin/suppliers', async (request) => {
    // The saved suppliers list PLUS every distinct vendor already used on an
    // expense (e.g. the QuickBooks-imported ones), so the dropdown offers the
    // names the owner actually pays without having to re-add each one.
    // Non-owners never see salary payees (vendors only ever paid as Salaries).
    const salFilter = (request as any).staff?.role !== 'owner' ? ` AND lower(btrim(COALESCE(category,''))) <> 'salaries'` : '';
    const sup = await pool.query(`SELECT * FROM suppliers WHERE active`);
    const vend = await pool.query(
      `SELECT min(vendor) AS name FROM expenses
        WHERE vendor IS NOT NULL AND btrim(vendor) <> ''${salFilter}
        GROUP BY lower(vendor)`,
    );
    const existing = new Set(sup.rows.map((s: any) => String(s.name).toLowerCase()));
    const extra = vend.rows
      .filter((v: any) => !existing.has(String(v.name).toLowerCase()))
      .map((v: any) => ({ id: `v:${String(v.name).toLowerCase()}`, name: v.name, fromExpenses: true }));
    const rows = [...sup.rows, ...extra].sort((a: any, b: any) =>
      String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase()),
    );
    return { rows };
  });
  app.post('/api/admin/suppliers', async (request, reply) => {
    const p = z.object({
      name: z.string().trim().min(1).max(200),
      contact: z.string().trim().max(200).optional(),
      phone: z.string().trim().max(60).optional(),
      email: z.string().trim().max(200).optional(),
      supplies: z.string().trim().max(500).optional(),
      location: z.string().trim().max(120).optional(),
      note: z.string().trim().max(1000).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const by = String((request as any).staff?.name ?? 'staff');
    const { rows } = await pool.query(
      `INSERT INTO suppliers (name, contact, phone, email, supplies, location, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [p.data.name, p.data.contact ?? null, p.data.phone ?? null, p.data.email ?? null, p.data.supplies ?? null, p.data.location ?? null, p.data.note ?? null, by],
    );
    return rows[0];
  });
  app.patch('/api/admin/suppliers/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({
      name: z.string().trim().min(1).max(200).optional(),
      contact: z.string().trim().max(200).nullable().optional(),
      phone: z.string().trim().max(60).nullable().optional(),
      email: z.string().trim().max(200).nullable().optional(),
      supplies: z.string().trim().max(500).nullable().optional(),
      location: z.string().trim().max(120).nullable().optional(),
      note: z.string().trim().max(1000).nullable().optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const sets: string[] = []; const vals: any[] = [id]; let i = 2;
    for (const k of ['name', 'contact', 'phone', 'email', 'supplies', 'location', 'note'] as const) {
      if (p.data[k] !== undefined) { sets.push(`${k} = $${i++}`); vals.push(p.data[k]); }
    }
    if (sets.length === 0) return reply.status(400).send({ error: 'nothing_to_update' });
    const { rows } = await pool.query(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });
  app.delete('/api/admin/suppliers/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    await pool.query(`UPDATE suppliers SET active = FALSE WHERE id = $1`, [id]);
    return reply.status(204).send();
  });

  /** Read-only diagnostic: how the migrated QuickBooks docs break down by type &
   *  payment status, so a reclassification can be built safely. */
  app.get('/api/admin/finance/qb-breakdown', async () => {
    const byType = await pool.query(
      `SELECT COALESCE(txn_type,'(none)') AS txn_type, COALESCE(status,'(none)') AS status,
              count(DISTINCT doc_number)::int AS docs, count(*)::int AS lines,
              COALESCE(sum(total_fils),0)::bigint AS total
         FROM historical_orders GROUP BY 1,2 ORDER BY 1,2`);
    const ranges = await pool.query(
      `SELECT COALESCE(txn_type,'(none)') AS txn_type,
              min(doc_number) AS min_no, max(doc_number) AS max_no,
              count(DISTINCT doc_number)::int AS docs
         FROM historical_orders WHERE doc_number ~ '^[0-9]+$' GROUP BY 1 ORDER BY 1`);
    return {
      byType: byType.rows.map((r) => ({ ...r, total: Number(r.total), totalDisplay: formatAed(Number(r.total)) })),
      ranges: ranges.rows,
    };
  });

  app.get('/api/admin/finance/invoices', async (request) => {
    const r = await finance.listInvoices();
    // Invoice income totals are the owner's; managers still see each invoice.
    if ((request as any).staff?.role === 'owner') return r;
    return { ...r, paidFils: null, paidDisplay: null, unpaidFils: null, unpaidDisplay: null };
  });
  app.post('/api/admin/finance/invoices', async (request, reply) => {
    const schema = docSchema.extend({ dueDate: z.string().nullable().optional(), issueDate: z.string().nullable().optional(), status: z.enum(['draft', 'sent']).optional(), commissionRep: z.string().nullable().optional() });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request', details: p.error.flatten() });
    // Only the owner can approve a commission tag; anyone else creates it untagged.
    const owner = (request as any).staff?.role === 'owner';
    return reply.status(201).send(await finance.createInvoice({ ...p.data, commissionRep: owner ? p.data.commissionRep ?? null : null }));
  });
  app.patch('/api/admin/finance/invoices/:id/status', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({ status: z.enum(['draft', 'sent', 'viewed', 'paid']) }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const r = await finance.setInvoiceStatus(id, p.data.status);
    if (!r) return reply.status(404).send({ error: 'not_found' });
    return r;
  });

  // Record how much the customer has paid on an invoice (supports partial pay).
  app.patch('/api/admin/finance/invoices/:id/payment', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({ paidFils: z.number().int().min(0) }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const r = await finance.setInvoicePaidAmount(id, p.data.paidFils);
    return r ?? reply.status(404).send({ error: 'not_found' });
  });
  // Turn the daily balance reminder (email + WhatsApp + pay link) on/off.
  app.patch('/api/admin/finance/invoices/:id/reminder', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({ on: z.boolean() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const r = await finance.setInvoiceReminder(id, p.data.on);
    if (!r) return reply.status(404).send({ error: 'not_found' });
    // Turning reminders ON generates the reusable pay link up front, so the very
    // first reminder already carries it. Best-effort — a missing phone just means
    // no link (the reminder still sends without one).
    if (p.data.on) {
      try { const link = await createInvoicePayLink(id); if (link) (r as any).pay_url = link.payUrl; }
      catch (e) { request.log.warn({ e }, 'invoice pay link not generated'); }
    }
    return r;
  });

  app.patch('/api/admin/finance/invoices/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = docSchema.extend({ dueDate: z.string().nullable().optional(), issueDate: z.string().nullable().optional(), commissionRep: z.string().nullable().optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    // Non-owners never touch the commission tag (undefined = leave as approved/not).
    const owner = (request as any).staff?.role === 'owner';
    const r = await finance.updateInvoice(id, { ...p.data, commissionRep: owner ? p.data.commissionRep : undefined });
    return r ?? reply.status(404).send({ error: 'not_found' });
  });
  app.delete('/api/admin/finance/invoices/:id', async (request) => finance.deleteInvoice(Number((request.params as { id: string }).id)));
  app.post('/api/admin/finance/invoices/:id/email', async (request) => finance.emailDoc('invoice', Number((request.params as { id: string }).id)));

  app.get('/api/admin/finance/receipts', async (request) => finance.listReceipts((request as any).staff?.role));
  app.patch('/api/admin/finance/receipts/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = docSchema.extend({ date: z.string().nullable().optional(), paidWith: z.string().max(40).optional(), commissionRep: z.string().nullable().optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const owner = (request as any).staff?.role === 'owner';
    const r = await finance.updateReceipt(id, { ...p.data, commissionRep: owner ? p.data.commissionRep : undefined });
    return r ?? reply.status(404).send({ error: 'not_found' });
  });
  // Owner, 29 Nov: photos (payment screenshots etc.) attached to a sales receipt.
  app.post('/api/admin/finance/receipts/:id/attachments', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const p = z.object({ url: z.string().url().max(600), remove: z.boolean().optional() }).safeParse(request.body);
    if (!p.success || !/^https:\/\/res\.cloudinary\.com\//.test(p.data.url)) return reply.status(400).send({ error: 'invalid_request' });
    const r = await pool.query<{ attachments: string[] }>(
      p.data.remove
        ? `UPDATE finance_receipts SET attachments = attachments - $2::text WHERE id = $1 RETURNING attachments`
        : `UPDATE finance_receipts SET attachments = CASE WHEN attachments @> jsonb_build_array($2::text) THEN attachments ELSE attachments || jsonb_build_array($2::text) END WHERE id = $1 RETURNING attachments`,
      [id, p.data.url]);
    return r.rowCount ? { attachments: r.rows[0]!.attachments } : reply.status(404).send({ error: 'not_found' });
  });
  app.get('/api/admin/finance/:kind/:id/html', async (request, reply) => {
    const { kind, id } = request.params as { kind: string; id: string };
    if (kind !== 'receipts' && kind !== 'invoices') return reply.code(404).send({ error: 'not_found' });
    const r = await finance.financeDocHtml(kind === 'receipts' ? 'receipt' : 'invoice', Number(id));
    return r ? { html: r.html, subject: r.subject } : reply.code(404).send({ error: 'not_found' });
  });
  app.post('/api/admin/finance/receipts/:id/email', async (request) => finance.emailDoc('receipt', Number((request.params as { id: string }).id)));
  app.post('/api/admin/finance/receipts', async (request, reply) => {
    const schema = docSchema.extend({ date: z.string().nullable().optional(), paidWith: z.string().max(40).optional(), commissionRep: z.string().nullable().optional() });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request', details: p.error.flatten() });
    const owner = (request as any).staff?.role === 'owner';
    return reply.status(201).send(await finance.createReceipt({ ...p.data, commissionRep: owner ? p.data.commissionRep ?? null : null }));
  });
  app.delete('/api/admin/finance/receipts/:id', async (request, reply) => {
    // Deleting a sale removes revenue → owner or manager only (Marsha cleans
    // duplicates). deleteReceipt itself refuses refunded receipts and the only
    // receipt of a live booking.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const id = Number((request.params as { id: string }).id);
    return finance.deleteReceipt(id);
  });

  app.get('/api/admin/finance/accounting', async () => finance.accountingSummary());
  app.post('/api/admin/finance/import-history', async () => finance.importReceiptsFromHistory());
  // One-time (safe to re-run): turn every upcoming sale that has no event yet
  // into an operational event so it appears on the schedule/board.
  app.post('/api/admin/finance/convert-upcoming', async () => finance.convertUpcomingReceiptsToEvents());
  // One-time (safe to re-run): normalise every emirate value to a canonical zone
  // (Al Ain / Khor Fakkan / Kalba kept as their own zones) across the customer
  // book, live customers and events. Cleans the Sales page's "city" column.
  app.post('/api/admin/finance/normalize-emirates', async () => finance.normalizeAllEmirates());
  // One-time (safe to re-run): post any paid order missing from Sales — e.g. a
  // shop order paid before the auto-sale hook existed.
  app.post('/api/admin/finance/backfill-sales', async () => finance.backfillMissingSales());
  // Attribute customer names to receipts/orders from a { docNumber: name } map
  // (rebuilt in the browser from the Sales-by-Customer report). Fixes the sales
  // whose customer grouping was lost on the first import.
  app.post('/api/admin/finance/attribute', async (request, reply) => {
    const p = z.object({ map: z.record(z.string().max(200)) }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    let updated = 0;
    for (const [doc, name] of Object.entries(p.data.map)) {
      const nm = name.trim();
      if (!doc || !nm) continue;
      const r = await pool.query(`UPDATE finance_receipts SET customer_name = $2 WHERE number = $1`, [doc, nm]);
      await pool.query(`UPDATE historical_orders SET customer_name = $2 WHERE doc_number = $1`, [doc, nm]);
      updated += r.rowCount ?? 0;
    }
    return { updated };
  });

  app.get('/api/admin/import/status', async () => {
    const cust = await pool.query(
      `SELECT count(*)::int AS n, count(email)::int AS with_email, count(DISTINCT emirate)::int AS emirates FROM historical_customers`,
    );
    const ord = await pool.query(
      `SELECT count(*)::int AS n, count(txn_date)::int AS with_date, coalesce(sum(total_fils),0)::bigint AS total_fils FROM historical_orders`,
    );
    return { customers: cust.rows[0], orders: ord.rows[0] };
  });

  /**
   * Owner/CEO finance summary for a month: revenue (paid bookings + add-ons;
   * tips are pass-through to staff, never counted as revenue), expenses by
   * category, net profit and margin, plus a 6-month trend.
   */
  app.get('/api/admin/finance', async (request) => {
    const q = request.query as { month?: string };
    // Salaries are the owner's alone (same rule as /expenses) — audit 2026-11-10.
    const noSal = (request as any).staff?.role !== 'owner' ? ` AND lower(btrim(category)) <> 'salaries'` : '';
    const monthStr = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month! : dubaiMonthYm();
    const start = `${monthStr}-01`;
    const endD = new Date(`${start}T00:00:00Z`);
    endD.setUTCMonth(endD.getUTCMonth() + 1);
    const end = endD.toISOString().slice(0, 10);
    // Six-month window (this month back five).
    const sixD = new Date(`${start}T00:00:00Z`);
    sixD.setUTCMonth(sixD.getUTCMonth() - 5);
    const sixStart = sixD.toISOString().slice(0, 10);

    // Revenue (owner's money rule): sales receipts by BOOKING date minus refunds
    // by the refund's Dubai date, both in the month. Expenses count every source
    // (QuickBooks history included) — the same sources as revenue, like the CEO P&L.
    const [rev, exp, byCat, tipsRow, revTrend, expTrend] = await Promise.all([
      pool.query(
        `SELECT (SELECT COALESCE(SUM(amount_fils),0) FROM receipt_money_by_day
                  WHERE money_day >= $1::date AND money_day < $2::date)
              - (SELECT COALESCE(SUM(amount_fils),0) FROM refunds
                  WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
                    AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date) AS v`,
        [start, end],
      ),
      pool.query(`SELECT COALESCE(SUM(amount_fils),0) AS v FROM expenses WHERE spent_on >= $1 AND spent_on < $2${noSal}`, [start, end]),
      pool.query(
        `SELECT category, SUM(amount_fils) AS v FROM expenses
          WHERE spent_on >= $1 AND spent_on < $2${noSal} GROUP BY category ORDER BY v DESC`,
        [start, end],
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount_fils),0) AS v FROM tips t JOIN events e ON e.id=t.event_id
          WHERE t.status='paid' AND e.event_date >= $1 AND e.event_date < $2`,
        [start, end],
      ),
      pool.query(
        `SELECT m, SUM(v) AS v FROM (
           SELECT to_char(money_day,'YYYY-MM') AS m, amount_fils AS v
             FROM receipt_money_by_day
            WHERE money_day >= $1::date AND money_day < $2::date
           UNION ALL
           SELECT to_char((created_at AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM'), -amount_fils
             FROM refunds
            WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
              AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date
         ) x GROUP BY 1`,
        [sixStart, end],
      ),
      pool.query(
        `SELECT to_char(date_trunc('month', spent_on),'YYYY-MM') AS m, SUM(amount_fils) AS v
           FROM expenses WHERE spent_on >= $1 AND spent_on < $2${noSal} GROUP BY 1`,
        [sixStart, end],
      ),
    ]);

    const revenue = Number(rev.rows[0].v);
    const expenses = Number(exp.rows[0].v);
    const profit = revenue - expenses;

    const revMap = new Map(revTrend.rows.map((r) => [r.m, Number(r.v)]));
    const expMap = new Map(expTrend.rows.map((r) => [r.m, Number(r.v)]));
    const trend: Array<{ month: string; revenueFils: number; expenseFils: number; profitFils: number }> = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(`${sixStart}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + i);
      const m = d.toISOString().slice(0, 7);
      const r = revMap.get(m) ?? 0;
      const e = expMap.get(m) ?? 0;
      trend.push({ month: m, revenueFils: r, expenseFils: e, profitFils: r - e });
    }

    // Revenue / profit / margin / tips are the OWNER's numbers — managers run
    // expenses but never see company income (same rule as listReceipts + Today).
    // Managers still get expenses (by category + trend) so their Finance page works.
    const isOwner = (request as any).staff?.role === 'owner';
    return {
      month: monthStr,
      revenueFils: isOwner ? revenue : null,
      revenueDisplay: isOwner ? formatAed(revenue) : null,
      expensesFils: expenses,
      expensesDisplay: formatAed(expenses),
      profitFils: isOwner ? profit : null,
      profitDisplay: isOwner ? formatAed(Math.abs(profit)) : null,
      profitNegative: isOwner ? profit < 0 : null,
      marginPct: isOwner ? (revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0) : null,
      tipsCollectedFils: isOwner ? Number(tipsRow.rows[0].v) : null,
      tipsCollectedDisplay: isOwner ? formatAed(Number(tipsRow.rows[0].v)) : null,
      byCategory: byCat.rows.map((r) => ({
        category: r.category,
        amountFils: Number(r.v),
        amountDisplay: formatAed(Number(r.v)),
      })),
      trend: trend.map((t) => ({
        month: t.month,
        expenseFils: t.expenseFils,
        expenseDisplay: formatAed(t.expenseFils),
        revenueFils: isOwner ? t.revenueFils : null,
        revenueDisplay: isOwner ? formatAed(t.revenueFils) : null,
        profitFils: isOwner ? t.profitFils : null,
        // abs() — the client adds its own "−" sign for loss months, so returning
        // a signed value here rendered a double minus ("−-50").
        profitDisplay: isOwner ? formatAed(Math.abs(t.profitFils)) : null,
      })),
    };
  });

  /**
   * Create a manual (WhatsApp) order and return a secure payment link. The
   * manager picks the priced items + date/time/emirate; the customer completes
   * their own details and pays through the link. Not revenue until paid.
   */
  app.post('/api/admin/orders/manual', async (request, reply) => {
    const schema = z.object({
      customer: z.object({
        name: z.string().min(1).max(120),
        phone: z.string().min(3).max(40),
        email: z.string().email().optional(),
      }),
      cart: z.record(z.string(), z.any()),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    try {
      const result = await createManualOrder({
        customer: parsed.data.customer,
        cart: parsed.data.cart as any,
        createdBy: String((request as any).staff?.name ?? 'Manager'),
      });
      return reply.status(201).send({
        orderId: result.orderId,
        payUrl: result.payUrl,
        totalFils: result.totalFils,
        totalDisplay: result.totalDisplay,
      });
    } catch (err) {
      if (err instanceof CheckoutError) {
        return reply.status(422).send({ error: err.code, message: err.message, details: err.details ?? null });
      }
      request.log.error({ err }, 'manual order failed');
      return reply.status(500).send({ error: 'manual_order_failed' });
    }
  });

  /**
   * Manual-order offer link. The manager picks ONLY the products (celebration
   * type + package + add-on services + optional theme); the system prices them
   * and returns a unique link. The customer opens it, completes ALL their own
   * details on the normal checkout, and pays. No customer/date/location entered
   * here. One link → at most one booking (the offer is consumed on payment).
   */
  app.post('/api/admin/orders/offer', async (request, reply) => {
    const schema = z.object({
      celebrationType: z.string().min(1).max(40),
      packageId: z.string().max(60).nullable().optional(),
      services: z.array(z.object({ serviceId: z.string().min(1).max(60), quantity: z.number().int().min(1).max(500) })).default([]),
      themeId: z.string().max(80).nullable().optional(),
      customItems: z.array(z.object({ name: z.string().min(1).max(120), priceFils: z.number().int().min(0).max(100_000_000), qty: z.number().int().min(1).max(500).default(1) })).default([]),
      discountFils: z.number().int().min(0).max(100_000_000).default(0),
      deliveryFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
      customThemeFils: z.number().int().min(0).max(100_000_000).default(0),
      refImages: z.array(z.string().url().max(500)).max(8).default([]),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    if (!parsed.data.packageId && parsed.data.services.length === 0 && parsed.data.customItems.length === 0) {
      return reply.status(422).send({ error: 'empty_selection', message: 'Pick a package, an add-on, or add a product.' });
    }
    try {
      const offer = await createOffer({
        celebrationType: parsed.data.celebrationType,
        packageId: parsed.data.packageId ?? null,
        services: parsed.data.services,
        themeId: parsed.data.themeId ?? null,
        customItems: parsed.data.customItems,
        discountFils: parsed.data.discountFils,
        deliveryFils: parsed.data.deliveryFils ?? null,
        customThemeFils: parsed.data.customThemeFils,
        refImages: parsed.data.refImages,
        createdBy: String((request as any).staff?.name ?? 'Manager'),
      });
      const base = (config.publicAppUrl || '').replace(/\/$/, '');
      return reply.status(201).send({
        token: offer.token,
        link: `${base}/?offer=${offer.token}`,
        items: offer.items,
        productsDisplay: offer.productsDisplay,
        discountDisplay: offer.discountDisplay,
        deliveryDisplay: offer.deliveryDisplay,
        deliveryAuto: offer.deliveryAuto,
        totalFils: offer.totalFils,
        totalDisplay: offer.totalDisplay,
      });
    } catch (err) {
      request.log.error({ err }, 'offer create failed');
      return reply.status(500).send({ error: 'offer_failed' });
    }
  });

  /**
   * Add-on pay link for an EXISTING booking. The customer already has an order;
   * this prices the extra products and returns a pay link that, once paid,
   * attaches to the same event and posts to Sales — never a new booking.
   */
  app.post('/api/admin/orders/addon-link', async (request, reply) => {
    const schema = z.object({
      eventId: z.string().min(1).max(60),
      celebrationType: z.string().max(40).optional(),
      packageId: z.string().max(60).nullable().optional(),
      services: z.array(z.object({ serviceId: z.string().min(1).max(60), quantity: z.number().int().min(1).max(500) })).default([]),
      customItems: z.array(z.object({ name: z.string().min(1).max(120), priceFils: z.number().int().min(0).max(100_000_000), qty: z.number().int().min(1).max(500).default(1) })).default([]),
      discountFils: z.number().int().min(0).max(100_000_000).default(0),
      deliveryFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
      customThemeFils: z.number().int().min(0).max(100_000_000).default(0),
      refImages: z.array(z.string().url().max(500)).max(8).default([]),
      additionalHours: z.number().int().min(0).max(6).default(0),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    try {
      const r = await createEventAddonLink({
        eventId: parsed.data.eventId,
        selection: {
          celebrationType: parsed.data.celebrationType,
          packageId: parsed.data.packageId ?? null,
          services: parsed.data.services,
          customItems: parsed.data.customItems,
          discountFils: parsed.data.discountFils,
          deliveryFils: parsed.data.deliveryFils ?? null,
          customThemeFils: parsed.data.customThemeFils,
          refImages: parsed.data.refImages,
          additionalHours: parsed.data.additionalHours,
        },
        createdBy: String((request as any).staff?.name ?? 'Manager'),
      });
      return reply.status(201).send({ orderId: r.orderId, payUrl: r.payUrl, totalFils: r.totalFils, totalDisplay: r.totalDisplay });
    } catch (err) {
      if (err instanceof CheckoutError) return reply.status(err.code === 'not_found' ? 404 : 422).send({ error: err.code, message: err.message });
      request.log.error({ err }, 'addon link failed');
      return reply.status(500).send({ error: 'addon_link_failed' });
    }
  });

  /**
   * Enrichment read: every unpaid/pending manual order with the booking details
   * that live inside its cart (celebration type, theme, and the guest-of-honour
   * name the customer normally fills at pay time). Used to back-fill data we
   * already know from WhatsApp so notifications render the full template. Also
   * returns the theme list (id ↔ name) so a theme name can be mapped to its id.
   */
  app.get('/api/admin/orders/pending-details', async () => {
    const [orders, themes] = await Promise.all([
      pool.query(
        `SELECT o.id, o.status, o.created_at, c.name AS customer, c.phone,
                to_char((o.cart->>'eventDate')::date,'YYYY-MM-DD') AS event_date,
                o.cart->>'startTime'       AS start_time,
                o.cart->>'emirate'         AS emirate,
                o.cart->>'celebrationType' AS celebration_type,
                o.cart->>'themeId'         AS theme_id,
                initcap(o.cart->>'eventFor') AS event_for,
                o.cart->>'packageId'       AS package_id,
                (o.cart->>'customTheme')::boolean AS custom_theme
           FROM orders o JOIN customers c ON c.id = o.customer_id
          WHERE o.status IN ('awaiting_payment','processing','needs_review')
          ORDER BY (o.cart->>'eventDate')::date NULLS LAST`,
      ),
      pool.query(`SELECT id, name, celebration_type, active FROM themes ORDER BY name`),
    ]);
    return { orders: orders.rows, themes: themes.rows };
  });

  /**
   * Back-fill booking details onto an unpaid order's cart. Only three fields —
   * celebration type, theme, and guest-of-honour name — and only while the order
   * is still pending (never rewrite a paid booking here). Every change is audited.
   */
  app.patch('/api/admin/orders/:orderId/details', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const schema = z.object({
      celebrationType: z.string().min(1).max(40).optional(),
      themeId: z.string().min(1).max(80).nullable().optional(),
      eventFor: z.string().min(1).max(120).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.status(400).send({ error: 'nothing_to_update' });

    const { rows } = await pool.query(`SELECT cart, status FROM orders WHERE id = $1`, [orderId]);
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    if (!['awaiting_payment', 'processing', 'needs_review'].includes(rows[0].status)) {
      return reply.status(409).send({ error: 'not_editable', status: rows[0].status });
    }
    const before = (rows[0].cart ?? {}) as Record<string, unknown>;
    const cart = { ...before };
    const p = parsed.data;
    if (p.celebrationType !== undefined) cart.celebrationType = p.celebrationType;
    if (p.themeId !== undefined) cart.themeId = p.themeId;
    if (p.eventFor !== undefined) cart.eventFor = p.eventFor ? titleCaseName(p.eventFor) : p.eventFor;
    await pool.query(`UPDATE orders SET cart = $2 WHERE id = $1`, [orderId, cart]);
    await pool.query(
      `INSERT INTO payment_events (order_id, provider, new_status, source, note, payload)
       VALUES ($1,'system','details_enriched','admin',$2,$3)`,
      [
        orderId,
        `Booking details back-filled by ${String((request as any).staff?.name ?? 'Manager')}`,
        JSON.stringify({
          celebrationType: { from: before.celebrationType ?? null, to: cart.celebrationType ?? null },
          themeId: { from: before.themeId ?? null, to: cart.themeId ?? null },
          eventFor: { from: before.eventFor ?? null, to: cart.eventFor ?? null },
        }),
      ],
    ).catch(() => {});
    return {
      ok: true,
      id: orderId,
      celebrationType: cart.celebrationType ?? null,
      themeId: cart.themeId ?? null,
      eventFor: cart.eventFor ?? null,
    };
  });

  /**
   * CEO executive dashboard — decision-support analytics over an event-date
   * range with optional filters (emirate, event type, package). Revenue is
   * every paid booking/addon order tied to an event in range; expenses are by
   * spent_on; cancelled events are excluded from revenue but counted for the
   * cancellation rate. Returns actionable insights, not just numbers.
   */
  app.get('/api/admin/ceo', async (request) => {
    const q = request.query as {
      from?: string; to?: string; emirate?: string; eventType?: string; packageId?: string;
    };
    const now = new Date();
    const isoDate = (d: Date) => d.toISOString().slice(0, 10);
    // Default: trailing 12 months through end of next month (to include upcoming).
    const defFrom = isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)));
    const defTo = isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1)));
    const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '') ? q.from! : defFrom;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '') ? q.to! : defTo;

    // Optional event filters, parameterised after $1(from) and $2(to).
    const fVals: string[] = [];
    const fClause: string[] = [];
    if (q.emirate) { fVals.push(q.emirate); fClause.push(`e.emirate = $${2 + fVals.length}`); }
    if (q.eventType) { fVals.push(q.eventType); fClause.push(`e.celebration_type = $${2 + fVals.length}`); }
    if (q.packageId) { fVals.push(q.packageId); fClause.push(`e.package_id = $${2 + fVals.length}`); }
    const F = fClause.length ? ' AND ' + fClause.join(' AND ') : '';
    const params: any[] = [from, to, ...fVals];

    // Per-event revenue (booking order + its addons), with dimensions.
    // Owner task 12 (29 Nov): manual (WhatsApp) bookings were dropped here ('converted'
    // orders), so every hand-made party showed AED 0 by package/theme/emirate. Their
    // order carries the real receipt total (one order per sale), so they count now.
    const evRevSub = `(SELECT COALESCE(SUM(o.total_fils),0) FROM orders o
        WHERE o.status IN ('paid','partially_refunded') AND o.kind IN ('booking','addon')
          AND (o.id = e.order_id OR o.event_id = e.id))`;

    // Previous equal-length window for period comparison.
    const spanMs = new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime();
    const prevFrom = isoDate(new Date(new Date(`${from}T00:00:00Z`).getTime() - spanMs));
    const prevTo = from;

    const [evRows, repeatRow, outstandingRow, expRow, expByCat, refundRow, prevRow] = await Promise.all([
      pool.query(
        `SELECT e.id, e.emirate, e.celebration_type, e.package_id, e.theme_id,
                to_char(e.event_date,'YYYY-MM') AS ym, e.customer_id, e.phase,
                (e.phase = 'Cancelled' OR e.cancelled_at IS NOT NULL) AS cancelled,
                p.name AS package_name, th.name AS theme_name,
                ${evRevSub} AS revenue_fils
           FROM events e
           LEFT JOIN packages p ON p.id = e.package_id
           LEFT JOIN themes th  ON th.id = e.theme_id
          WHERE e.event_date >= $1 AND e.event_date < $2
            -- Exclude 'converted' events from the range analytics: evRevSub drops
            -- their order revenue (the money is on the receipt), so counting them
            -- here produced bookings with AED 0 that deflated AOV and padded the
            -- byEmirate/type/package/theme tables. byEmirateFull already excludes
            -- them; this keeps the range block on the same basis.
            AND e.source IS DISTINCT FROM 'converted' ${F}`,
        params,
      ),
      pool.query(
        // Repeat rate over REAL customers only. Three bugs fixed:
        //  · NULL customer_id used to collapse EVERY unattributed event into one
        //    bogus "customer" that (having many events) always counted as a repeat
        //    and skewed the whole ratio — excluded now.
        //  · quickbooks_import events are migrated past parties; counting them would
        //    inflate repeats for the historical book — excluded.
        //  · obvious test/demo accounts (by name) are dropped.
        `SELECT COUNT(*) FILTER (WHERE n > 1) AS repeats, COUNT(*) AS total
           FROM (SELECT e.customer_id, COUNT(*) n
                   FROM events e
                   LEFT JOIN customers c ON c.id = e.customer_id
                  WHERE e.phase <> 'Cancelled'
                    AND e.customer_id IS NOT NULL
                    AND e.source IS DISTINCT FROM 'quickbooks_import'
                    AND COALESCE(c.name,'') !~* '(test|demo)'
                  GROUP BY e.customer_id) s`,
      ),
      pool.query(
        // "Expected in" must be money that is genuinely likely to arrive — a
        // manual pay-link the team sent a customer, still fresh. An app checkout
        // left in awaiting_payment is an abandoned cart, NOT a receivable, and
        // must never inflate cash-available or the forecast. (#4 audit finding:
        // the old 53K was 15 abandoned test carts + 2 pay-links.)
        `SELECT COALESCE(SUM(total_fils),0) v, COUNT(*) c FROM orders
          WHERE status IN ('awaiting_payment','processing','needs_review')
            AND source = 'manual'
            AND created_at > now() - interval '10 days'`,
      ),
      // All-source expenses (INCLUDING quickbooks). Was source<>'quickbooks'; made
      // symmetric because the revenue side counts all-source receipts too, so Net
      // Profit = all receipts − all expenses over one window (owner's instruction).
      // This feeds the legacy profit scalar; the rendered period P&L already used
      // all-source expenses (periodExpRow).
      pool.query(`SELECT COALESCE(SUM(amount_fils),0) v FROM expenses WHERE spent_on >= $1 AND spent_on < $2`, [from, to]),
      // byCategory breakdown, kept on the same all-source basis so it sums to the
      // all-source expense total above.
      pool.query(
        `SELECT category, SUM(amount_fils) v FROM expenses WHERE spent_on >= $1 AND spent_on < $2 GROUP BY category ORDER BY v DESC`,
        [from, to],
      ),
      pool.query(
        // ACTUAL money refunded (the refunds ledger), not the policy figure frozen
        // at cancellation time — so "Total refunded" matches what really went out.
        // Counted by the REFUND's own date, and a LEFT JOIN to events so refunds on
        // imported / shop / converted orders (which carry NO event_id) are STILL
        // counted — the old INNER JOIN silently dropped every one of them, making
        // "Total refunded" read AED 0 even when real money was returned.
        // The window is the SAME [from,to] as the revenue it nets against (by the
        // refund's created_at), so Net Profit = receipts − these refunds − expenses
        // over one consistent window.
        `SELECT COALESCE(SUM(r.amount_fils),0) v, COUNT(*) c FROM refunds r
           LEFT JOIN events e ON e.id = r.event_id
          WHERE (r.created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
            AND (r.created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date ${F}`,
        params,
      ),
      pool.query(
        `SELECT COALESCE(SUM(${evRevSub}),0) revenue, COUNT(*) bookings
           FROM events e WHERE e.phase <> 'Cancelled' AND e.source IS DISTINCT FROM 'converted'
             AND e.event_date >= $1 AND e.event_date < $2 ${F}`,
        [prevFrom, prevTo, ...fVals],
      ),
    ]);

    const rows = evRows.rows as any[];
    const confirmed = rows.filter((r) => !r.cancelled);
    const cancelledRows = rows.filter((r) => r.cancelled);
    const revenue = confirmed.reduce((s, r) => s + Number(r.revenue_fils), 0);
    const bookings = confirmed.length;

    // Group helper → sorted [{key,label,bookings,revenueFils}].
    const groupBy = (keyFn: (r: any) => string, labelFn?: (r: any) => string) => {
      const m = new Map<string, { key: string; label: string; bookings: number; revenueFils: number }>();
      for (const r of confirmed) {
        const key = keyFn(r) || '—';
        const label = (labelFn ? labelFn(r) : key) || '—';
        const cur = m.get(key) ?? { key, label, bookings: 0, revenueFils: 0 };
        cur.bookings += 1;
        cur.revenueFils += Number(r.revenue_fils);
        m.set(key, cur);
      }
      return [...m.values()].sort((a, b) => b.revenueFils - a.revenueFils);
    };
    const withDisplay = <T extends { revenueFils: number }>(arr: T[]) =>
      arr.map((x) => ({ ...x, revenueDisplay: formatAed(x.revenueFils) }));

    const byEmirate = withDisplay(groupBy((r) => r.emirate));
    const byEventType = withDisplay(groupBy((r) => r.celebration_type, (r) => celebrationLabel(r.celebration_type)));
    const byPackage = withDisplay(groupBy((r) => r.package_id ?? 'none', (r) => r.package_name ?? 'Build Your Own / à la carte'));
    const byTheme = withDisplay(groupBy((r) => r.theme_id ?? 'none', (r) => r.theme_name ?? 'No theme / custom'));

    // Monthly revenue by BOOKING month (money-in) — owner's rule: the monthly
    // revenue trend is counted by booked_on (the day money came in), from the
    // receipts ledger, NOT by the event/party month. Bookings = receipts booked
    // that month. (The per-dimension breakdowns above stay event-based activity.)
    const trendRows = (await pool.query<{ m: string; v: string; n: string }>(
      // Money from receipt_money_by_day (a merged add-on lands on its own day);
      // bookings = base slices only (an add-on is not a new booking).
      `SELECT to_char(money_day,'YYYY-MM') m,
              COALESCE(SUM(amount_fils),0)::bigint v, (count(*) FILTER (WHERE slice = 'base'))::text n
         FROM receipt_money_by_day
        WHERE money_day >= $1 AND money_day < $2
        GROUP BY 1 ORDER BY 1`,
      [from, to],
    ).catch(() => ({ rows: [] as { m: string; v: string; n: string }[] }))).rows;
    const trend = trendRows.map((t) => ({
      month: t.m, bookings: Number(t.n), revenueFils: Number(t.v), revenueDisplay: formatAed(Number(t.v)),
    }));

    // Forward-looking pipeline (upcoming confirmed events + booked revenue) and
    // the WhatsApp sales funnel — global business health, not range-filtered.
    // Pipeline revenue must include 'converted' bookings (WhatsApp/QB sales turned
    // into upcoming events) — they ARE counted as pipeline events, so dropping
    // their money made the widget contradict itself ("many events, ~AED 0"). No
    // double-count risk here: this sums orders only, one booking order per event,
    // and never touches finance_receipts (the reason evRevSub excludes converted).
    const evRevSubPipeline = `(SELECT COALESCE(SUM(o.total_fils),0) FROM orders o
        WHERE o.status IN ('paid','partially_refunded') AND o.kind IN ('booking','addon')
          AND (o.id = e.order_id OR o.event_id = e.id))`;
    const [pipelineRow, funnelRow] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int c, COALESCE(SUM(${evRevSubPipeline}),0) v
           FROM events e WHERE e.phase <> 'Cancelled' AND e.event_date >= current_date`,
      ),
      pool.query(
        `SELECT COUNT(*)::int total,
                COUNT(*) FILTER (WHERE status IN ('quoted','confirmed','booked'))::int quoted,
                COUNT(*) FILTER (WHERE status = 'booked')::int booked
           FROM whatsapp_leads`,
      ),
    ]);
    const pipeline = {
      events: Number(pipelineRow.rows[0].c),
      revenueFils: Number(pipelineRow.rows[0].v),
      revenueDisplay: formatAed(Number(pipelineRow.rows[0].v)),
    };
    const funnel = {
      leads: Number(funnelRow.rows[0].total),
      quoted: Number(funnelRow.rows[0].quoted),
      booked: Number(funnelRow.rows[0].booked),
      conversionPct: Number(funnelRow.rows[0].total) > 0
        ? Math.round((Number(funnelRow.rows[0].booked) / Number(funnelRow.rows[0].total)) * 1000) / 10
        : 0,
    };

    const expenses = Number(expRow.rows[0].v);
    const profit = revenue - expenses;
    const refundFils = Number(refundRow.rows[0].v);
    // Split the period's refunds the way the owner reviews them: money we lost to
    // OUR quality (quality issue / missing item) vs refunds the customer asked for.
    // The refunds ledger only exists from the 1 Sep 2026 launch, so this is
    // naturally "since the system started".
    const refundSplitRow = await pool.query(
      `SELECT COALESCE(SUM(r.amount_fils) FILTER (WHERE r.reason_category IN ('quality_issue','missing_item')),0)::bigint quality,
              COALESCE(SUM(r.amount_fils) FILTER (WHERE r.reason_category NOT IN ('quality_issue','missing_item')),0)::bigint customer
         FROM refunds r LEFT JOIN events e ON e.id = r.event_id
        -- Same window + join as "Total refunded" (by the refund's Dubai date), so the
        -- quality / customer split always adds up to the total (audit 2026-11-10).
        WHERE (r.created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
          AND (r.created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date ${F}`,
      params,
    ).catch(() => ({ rows: [{ quality: '0', customer: '0' }] }));
    const refundQualityFils = Number(refundSplitRow.rows[0].quality);
    const refundCustomerFils = Number(refundSplitRow.rows[0].customer);
    const prevRevenue = Number(prevRow.rows[0].revenue);
    const prevBookings = Number(prevRow.rows[0].bookings);
    const pct = (curr: number, prev: number) => (prev > 0 ? Math.round(((curr - prev) / prev) * 1000) / 10 : null);
    // The "Revenue up/down X%" line + alert follow the owner's money rule (audit
    // 2026-11-10): sales by BOOKING date minus refunds by refund date — the same
    // basis as the Income card — instead of order totals by party date. With an
    // emirate/type/package filter the event-based figures are kept (receipts can't
    // be filtered that way).
    let revenueChangePct = pct(revenue, prevRevenue);
    let cmpCur = revenue, cmpPrev = prevRevenue;
    if (!F) {
      const netRev = async (a: string, b: string) => {
        const r = await pool.query<{ v: string }>(
          `SELECT (SELECT COALESCE(SUM(amount_fils),0) FROM receipt_money_by_day
                    WHERE money_day >= $1::date AND money_day < $2::date)
                - (SELECT COALESCE(SUM(amount_fils),0) FROM refunds
                    WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
                      AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date) AS v`,
          [a, b],
        );
        return Number(r.rows[0]?.v ?? 0);
      };
      const [cur, prev] = await Promise.all([netRev(from, to), netRev(prevFrom, prevTo)]).catch(() => [0, 0]);
      revenueChangePct = pct(cur, prev);
      cmpCur = cur; cmpPrev = prev;
    }
    const bookingsChangePct = pct(bookings, prevBookings);
    const repeats = Number(repeatRow.rows[0].repeats);
    const custTotal = Number(repeatRow.rows[0].total);
    const repeatRatePct = custTotal > 0 ? Math.round((repeats / custTotal) * 1000) / 10 : 0;
    const cancelledCount = cancelledRows.length;
    const cancelRatePct = rows.length > 0 ? Math.round((cancelledCount / rows.length) * 1000) / 10 : 0;

    // Actionable insights.
    const insights: Array<{ tone: 'good' | 'warn' | 'info'; text: string }> = [];
    if (revenueChangePct !== null) {
      insights.push({
        tone: revenueChangePct >= 0 ? 'good' : 'warn',
        text: `Revenue is ${revenueChangePct >= 0 ? 'up' : 'down'} ${Math.abs(revenueChangePct)}% vs the previous ${Math.round(spanMs / 86_400_000)} days (AED ${formatAed(cmpCur)} vs AED ${formatAed(cmpPrev)}).`,
      });
    }
    if (byEmirate[0]) insights.push({ tone: 'info', text: `${byEmirate[0].label} is your top emirate by revenue (AED ${byEmirate[0].revenueDisplay} from ${byEmirate[0].bookings} bookings).` });
    if (byPackage[0]) insights.push({ tone: 'info', text: `Best seller: ${byPackage[0].label} (AED ${byPackage[0].revenueDisplay}).` });
    if (cancelledCount > 0) insights.push({ tone: cancelRatePct > 15 ? 'warn' : 'info', text: `${cancelledCount} cancelled (${cancelRatePct}% of events); AED ${formatAed(refundFils)} refunded.` });
    if (Number(outstandingRow.rows[0].c) > 0) insights.push({ tone: 'warn', text: `${outstandingRow.rows[0].c} order(s) with payment not settled — AED ${formatAed(Number(outstandingRow.rows[0].v))} outstanding.` });
    // Net profit/loss insight: filled in below from the period P&L (receipts by
    // booking date net of refunds − all expenses), the same basis as the cards.
    const netInsight: { tone: 'good' | 'warn' | 'info'; text: string } = { tone: 'info', text: '' };
    insights.push(netInsight);
    if (custTotal > 0) insights.push({ tone: repeatRatePct >= 20 ? 'good' : 'info', text: `${repeatRatePct}% of customers have booked more than once (${repeats} of ${custTotal}).` });
    if (pipeline.events > 0) insights.push({ tone: 'good', text: `AED ${pipeline.revenueDisplay} in the pipeline — ${pipeline.events} upcoming confirmed event(s).` });
    if (funnel.leads > 0) insights.push({ tone: funnel.conversionPct >= 20 ? 'good' : 'info', text: `${funnel.booked} of ${funnel.leads} WhatsApp leads booked (${funnel.conversionPct}% conversion).` });

    // The REAL business, from the QuickBooks migration: the per-year P&L, the
    // lifetime totals, and the full customer book — so the CEO view reflects the
    // whole company (4 years, all WhatsApp sales), not just app-placed bookings.
    const [histFin, histCust] = await Promise.all([
      pool.query(`SELECT period, income_fils, net_income_fils, updated_at FROM historical_financials WHERE period_kind = 'year' ORDER BY period`),
      pool.query(`SELECT count(*)::int n, count(email)::int with_email FROM historical_customers`),
    ]);
    const histYears = histFin.rows.map((r) => {
      const rev = Number(r.income_fils);
      const net = Number(r.net_income_fils);
      return { year: r.period, revenueFils: rev, revenueDisplay: formatAed(rev), netFils: net, netDisplay: formatAed(net), marginPct: rev > 0 ? Math.round((net / rev) * 1000) / 10 : 0, asOf: r.updated_at as string | Date | null };
    });
    const lifetimeRevenue = histYears.reduce((s, y) => s + y.revenueFils, 0);
    const lifetimeNet = histYears.reduce((s, y) => s + y.netFils, 0);
    const latestYear = histYears[histYears.length - 1] ?? null;
    const business = histYears.length > 0 ? {
      years: histYears,
      lifetimeRevenueFils: lifetimeRevenue, lifetimeRevenueDisplay: formatAed(lifetimeRevenue),
      lifetimeNetFils: lifetimeNet, lifetimeNetDisplay: formatAed(lifetimeNet),
      lifetimeMarginPct: lifetimeRevenue > 0 ? Math.round((lifetimeNet / lifetimeRevenue) * 1000) / 10 : 0,
      customers: Number(histCust.rows[0].n), customersWithEmail: Number(histCust.rows[0].with_email),
      latestYear,
    } : null;

    // ── CEO brief extensions (all from REAL data; "Not enough data yet" where none) ──
    const todayS = dubaiTodayYmd();
    const nowY = Number(todayS.slice(0, 4)); // the current Dubai year
    const yearStartS = `${nowY}-01-01`;
    const yearEndS = `${nowY + 1}-01-01`;
    const [cashSum, cancelReasonsRes, prepEventsArr, understaffRes, latePrepRes, up7Res, bdayRes, topCustRes, ytdRes, bookedFutureRes] = await Promise.all([
      import('../domain/finance.js').then((m) => m.accountingSummary()).catch(() => null),
      pool.query(`SELECT COALESCE(NULLIF(TRIM(c.reason),''),'—') reason, COUNT(*)::int n
                    FROM cancellations c JOIN events e ON e.id=c.event_id
                   WHERE e.event_date >= $1 AND e.event_date < $2 ${F}
                   GROUP BY 1 ORDER BY n DESC LIMIT 6`, params),
      import('../domain/prep.js').then((m) => m.getPrepEvents()).catch(() => [] as any[]),
      pool.query(`SELECT COUNT(DISTINCT es.event_id)::int n FROM event_staff es JOIN events e ON e.id=es.event_id
                   WHERE es.status='part_time_required' AND e.phase<>'Cancelled' AND e.event_date>=current_date`),
      pool.query(`SELECT COUNT(*)::int n FROM prep_tasks pt JOIN events e ON e.id=pt.event_id
                   WHERE pt.status NOT IN ('completed') AND pt.due_date < current_date AND e.phase<>'Cancelled' AND e.event_date>=current_date`),
      pool.query(`SELECT COUNT(*)::int n FROM events WHERE phase<>'Cancelled' AND event_date>=current_date AND event_date<=current_date + interval '7 days'`),
      pool.query(`SELECT name FROM team_members WHERE active AND birthday IS NOT NULL AND to_char(birthday,'MM-DD')=to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'MM-DD')`),
      // Top customers by paid order value. 'converted' orders ARE included here on
      // purpose: unlike evRevSub, a converted booking order carries its real receipt
      // total (not AED 0) and there is exactly one order per sale (converted parties
      // have one booking order; app bookings have their own), so each sale is counted
      // once at its real value — bookings and revenue stay on the one orders basis.
      pool.query(`SELECT c.name, SUM(o.total_fils)::bigint v, COUNT(*)::int n
                    FROM orders o JOIN customers c ON c.id=o.customer_id
                   WHERE o.status IN ('paid','partially_refunded') AND o.kind IN ('booking','addon')
                   GROUP BY c.id,c.name ORDER BY v DESC LIMIT 5`),
      pool.query(`SELECT COALESCE(SUM(${evRevSub}),0) v FROM events e WHERE e.phase<>'Cancelled' AND e.event_date>=$1 AND e.event_date<=$2`, [yearStartS, todayS]),
      // Booked-future revenue for the year-end forecast = money already LOCKED IN
      // for parties happening between today and year-end. Count it from the
      // receipts ledger (by the event's party date), net of refunds, so it
      // INCLUDES converted/imported bookings — evRevSub deliberately drops
      // 'converted' orders (their money is on the receipt, AED 0 on the order), so
      // summing evRevSub here silently dropped every future converted party from
      // the forecast floor. finance_receipts by event_id already merges add-ons.
      pool.query(
        `SELECT COALESCE(SUM(fr.total_fils - COALESCE(fr.refunded_fils,0)),0) v
           FROM finance_receipts fr JOIN events e ON e.id = fr.event_id
          WHERE e.phase<>'Cancelled' AND e.event_date>$1 AND e.event_date<$2`,
        [todayS, yearEndS],
      ),
    ]);

    // ── Headline "This year" from ACTUAL data (owner's requirement) ──────────
    // The card must reflect real income & expenses, not a frozen QuickBooks
    // snapshot. Take the clean QuickBooks P&L for the period it covers and ADD
    // the live sales/expenses recorded SINCE (source<>'quickbooks', after the QB
    // coverage end — auto-detected from the data), so it updates daily and never
    // double-counts the migrated rows.
    // The cutoff is capped at today (Dubai): a future-dated QuickBooks invoice
    // must not push it forward and hide today's live sales. (CASE, not a bare
    // LEAST, so "no QB rows" stays NULL → the safe zero-add below.)
    const [qbRevCutR, qbExpCutR] = await Promise.all([
      pool.query<{ d: string | null }>(
        `SELECT CASE WHEN MAX(COALESCE(booked_on, date)) IS NULL THEN NULL
                     ELSE LEAST(MAX(COALESCE(booked_on, date)), (now() AT TIME ZONE 'Asia/Dubai')::date) END d
           FROM finance_receipts WHERE source = 'quickbooks'`,
      ).catch(() => ({ rows: [{ d: null }] })),
      pool.query<{ d: string | null }>(
        `SELECT CASE WHEN MAX(spent_on) IS NULL THEN NULL
                     ELSE LEAST(MAX(spent_on), (now() AT TIME ZONE 'Asia/Dubai')::date) END d
           FROM expenses WHERE source = 'quickbooks'`,
      ).catch(() => ({ rows: [{ d: null }] })),
    ]);
    const [liveRevR, liveExpR] = await Promise.all([
      // NOTE: strict `> $3` (no "IS NULL OR"). When the QB cutoff is NULL — no
      // migrated rows, or a transient error on the cutoff query — `date > NULL`
      // excludes every row and this sums to 0, so we add NOTHING on top of the
      // seed. Adding a whole year of live rows to a seed that already covers that
      // year would double-count; a zero add is the safe failure.
      // Live sales since the cutoff, NET of refunds over the same window (by the
      // refund's Dubai date) — owner's money rule.
      pool.query<{ v: string }>(
        `SELECT ((SELECT COALESCE(SUM(m.amount_fils),0)
                    FROM receipt_money_by_day m JOIN finance_receipts r ON r.id = m.receipt_id
                   WHERE r.source <> 'quickbooks'
                     AND m.money_day >= $1 AND m.money_day < $2
                     AND m.money_day > $3::date)
               - (SELECT COALESCE(SUM(amount_fils),0) FROM refunds
                   WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
                     AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date
                     AND (created_at AT TIME ZONE 'Asia/Dubai')::date > $3::date))::bigint v`,
        [yearStartS, yearEndS, qbRevCutR.rows[0].d],
      ).catch(() => ({ rows: [{ v: '0' }] })),
      pool.query<{ v: string }>(
        `SELECT COALESCE(SUM(amount_fils),0)::bigint v FROM expenses
          WHERE source <> 'quickbooks' AND spent_on >= $1 AND spent_on < $2 AND spent_on > $3::date`,
        [yearStartS, yearEndS, qbExpCutR.rows[0].d],
      ).catch(() => ({ rows: [{ v: '0' }] })),
    ]);
    const liveRevFils = Number(liveRevR.rows[0].v);
    const liveExpFils = Number(liveExpR.rows[0].v);
    if (business && latestYear && latestYear.year === String(nowY)) {
      const qbExpFils = latestYear.revenueFils - latestYear.netFils; // QB expenses = revenue − net
      const actRev = latestYear.revenueFils + liveRevFils;
      const actExp = qbExpFils + liveExpFils;
      const actNet = actRev - actExp;
      latestYear.revenueFils = actRev; latestYear.revenueDisplay = formatAed(actRev);
      latestYear.netFils = actNet; latestYear.netDisplay = formatAed(actNet);
      latestYear.marginPct = actRev > 0 ? Math.round((actNet / actRev) * 1000) / 10 : 0;
      latestYear.asOf = new Date();
      // Keep the lifetime totals consistent with the adjusted current year.
      business.lifetimeRevenueFils += liveRevFils;
      business.lifetimeRevenueDisplay = formatAed(business.lifetimeRevenueFils);
      business.lifetimeNetFils += (liveRevFils - liveExpFils);
      business.lifetimeNetDisplay = formatAed(business.lifetimeNetFils);
      business.lifetimeMarginPct = business.lifetimeRevenueFils > 0 ? Math.round((business.lifetimeNetFils / business.lifetimeRevenueFils) * 1000) / 10 : 0;
    }

    // ── Period P&L from the FULL ledgers (all years) so the filter genuinely
    // changes the numbers. Income = finance_receipts with the QB→live cutoff
    // Income = the whole receipts ledger; expenses = the whole expenses table —
    // both real data going back years, unlike the live-only event tables.
    const [periodRevRow, periodExpRow, periodExpVendorRows, yearsPnlRows] = await Promise.all([
      // Income & sales = the WHOLE receipts ledger in the period. The QuickBooks
      // rows are our reviewed, reconciled data (no dedup split needed — a cutoff
      // split broke on future-dated QB invoices), so we simply sum every receipt.
      pool.query<{ v: string; c: number }>(
        // Income is counted by the BOOKING date (money-in), not the event date —
        // owner's rule: booked_on drives all money calculations. COALESCE keeps any
        // row with no booking date from being dropped.
        // Money from receipt_money_by_day (a merged add-on counts on its own day);
        // the sales COUNT is base slices only — an add-on is not a new sale.
        `SELECT COALESCE(SUM(amount_fils),0)::bigint v, (COUNT(*) FILTER (WHERE slice = 'base'))::int c
           FROM receipt_money_by_day
          WHERE money_day >= $1 AND money_day < $2`,
        [from, to],
      ).catch(() => ({ rows: [{ v: '0', c: 0 }] })),
      pool.query<{ v: string }>(
        `SELECT COALESCE(SUM(amount_fils),0)::bigint v FROM expenses WHERE spent_on >= $1 AND spent_on < $2`,
        [from, to],
      ).catch(() => ({ rows: [{ v: '0' }] })),
      // Top expenses by SUPPLIER (vendor) — so a big month can be audited line by
      // line. Falls back to the account name when a row has no supplier. Staff /
      // part-timer / salary lines are NOT suppliers, so they're excluded here
      // (they still count in the total, and live in the Part-timers & Drivers view).
      pool.query<{ category: string; v: string }>(
        `SELECT COALESCE(NULLIF(btrim(vendor), ''), NULLIF(btrim(category), ''), '(no supplier)') AS category,
                COALESCE(SUM(amount_fils),0)::bigint v FROM expenses
          WHERE spent_on >= $1 AND spent_on < $2
            AND COALESCE(category,'') !~* '(part.?time|salar|wage|payroll|staff|employe)'
            AND COALESCE(vendor,'')   !~* '(part.?time|payroll)'
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        [from, to],
      ).catch(() => ({ rows: [] as any[] })),
      pool.query<{ year: number; revenue_fils: string; expenses_fils: string }>(
        `SELECT y.year, COALESCE(r.revenue_fils,0)::bigint revenue_fils, COALESCE(e.expenses_fils,0)::bigint expenses_fils
           FROM ( SELECT DISTINCT extract(year FROM txn_date)::int year FROM historical_orders WHERE txn_date IS NOT NULL
                  UNION SELECT year FROM expense_years ) y
           LEFT JOIN ( SELECT extract(year FROM txn_date)::int year, SUM(total_fils) revenue_fils FROM historical_orders WHERE txn_date IS NOT NULL AND COALESCE(txn_type,'') <> 'Payment' GROUP BY 1 ) r ON r.year = y.year
           LEFT JOIN expense_years e ON e.year = y.year
          ORDER BY y.year`,
      ).catch(() => ({ rows: [] as any[] })),
    ]);
    // ── Owner's Net Profit definition (the money cards the CEO view renders) ──
    // Revenue = ALL paid receipts in the period (every source: app, shop, manual,
    // converted AND quickbooks; past AND future), by the receipt's own `date`,
    // NET of refunds (the refunds ledger, by refund date, SAME [from,to] window —
    // `refundFils` above). Expenses = ALL expenses in the period (every source
    // incl. quickbooks — periodExpRow is already all-source), same window. This is
    // the symmetric all-source basis the owner asked for; unpaid invoices are
    // receivables, not money, so they stay excluded. Refunds are subtracted exactly
    // ONCE (here) — the Refunds panel below only re-displays the same figure.
    // NOTE: the period P&L is full-ledger and ignores the emirate/type/package
    // filters, while refundFils respects them; so ONLY under such a filter is the
    // refund subtraction filter-scoped against full-ledger income. The default
    // (unfiltered) view — what the owner reads — is exact.
    const periodGrossIncomeFils = Number(periodRevRow.rows[0].v);
    const periodSalesCount = Number(periodRevRow.rows[0].c);
    const periodIncomeFils = periodGrossIncomeFils - refundFils; // net paid revenue
    const periodExpenseFils = Number(periodExpRow.rows[0].v);
    const periodNetFils = periodIncomeFils - periodExpenseFils;  // net profit
    netInsight.tone = periodNetFils >= 0 ? 'good' : 'warn';
    netInsight.text = `Net ${periodNetFils >= 0 ? 'profit' : 'loss'} of AED ${formatAed(Math.abs(periodNetFils))} (margin ${periodIncomeFils > 0 ? Math.round((periodNetFils / periodIncomeFils) * 1000) / 10 : 0}%) after AED ${formatAed(periodExpenseFils)} expenses.`;
    // AOV on the paid-receipts basis (net revenue ÷ receipts), so the legacy
    // aov field stops mixing event-revenue with a receipt count.
    const periodAovFils = periodSalesCount > 0 ? Math.round(periodIncomeFils / periodSalesCount) : 0;
    const periodExpenseBySupplier = periodExpVendorRows.rows.map((r) => ({ category: r.category, amountFils: Number(r.v), amountDisplay: formatAed(Number(r.v)) }));
    const yearsPnl = yearsPnlRows.rows.map((r) => {
      const rev = Number(r.revenue_fils), exp = Number(r.expenses_fils), net = rev - exp;
      return { year: r.year, revenueFils: rev, revenueDisplay: formatAed(rev), expensesFils: exp, expensesDisplay: formatAed(exp), netFils: net, netDisplay: formatAed(net), marginPct: rev > 0 ? Math.round((net / rev) * 1000) / 10 : 0 };
    });

    // Top emirates across the FULL history: QuickBooks sales (emirate from the
    // reviewed customer book, matched by name) + genuine live app bookings.
    // Two guards so nothing double-counts:
    //  · the live side EXCLUDES 'quickbooks_import' events — those are the same
    //    sales already in historical_orders (converted to events), so counting
    //    both would double them.
    //  · the customer book is de-duplicated to ONE emirate per name before the
    //    join, so a repeated name can't fan out and inflate revenue.
    // (Themes were never recorded before, so byTheme stays live-only.)
    const [histEmiRes, liveEmiRes] = await Promise.all([
      pool.query<{ emirate: string; bookings: number; revenue: string }>(
        `SELECT COALESCE(NULLIF(initcap(btrim(hc.emirate)), ''), 'Other') AS emirate,
                COUNT(DISTINCT ho.doc_number)::int AS bookings,
                COALESCE(SUM(ho.total_fils), 0)::bigint AS revenue
           FROM historical_orders ho
           LEFT JOIN (
             SELECT DISTINCT ON (lower(btrim(full_name))) lower(btrim(full_name)) AS name_key, emirate
               FROM historical_customers
              ORDER BY lower(btrim(full_name)), (emirate IS NOT NULL) DESC, id
           ) hc ON hc.name_key = lower(btrim(ho.customer_name))
          WHERE ho.txn_date >= $1 AND ho.txn_date < $2 AND COALESCE(ho.txn_type, '') <> 'Payment'
          GROUP BY 1`,
        [from, to],
      ).catch(() => ({ rows: [] as any[] })),
      pool.query<{ emirate: string; bookings: number; revenue: string }>(
        `SELECT COALESCE(NULLIF(initcap(btrim(e.emirate)), ''), 'Other') AS emirate,
                COUNT(*)::int AS bookings,
                COALESCE(SUM(${evRevSub}), 0)::bigint AS revenue
           FROM events e
          WHERE e.phase <> 'Cancelled' AND e.source IS DISTINCT FROM 'quickbooks_import'
            -- Exclude 'converted' events too: evRevSub drops their order revenue
            -- (the money lives in the receipt), so counting them as bookings here
            -- produced a booking with AED 0 revenue. Dropping them keeps bookings
            -- and revenue on the same (converted-excluded) basis.
            AND e.source IS DISTINCT FROM 'converted'
            AND e.event_date >= $1 AND e.event_date < $2
          GROUP BY 1`,
        [from, to],
      ).catch(() => ({ rows: [] as any[] })),
    ]);
    const emiMap = new Map<string, { label: string; bookings: number; revenueFils: number }>();
    const addEmi = (label: string, bookings: number, revenueFils: number) => {
      const key = (label || 'Other').toString();
      const g = emiMap.get(key) ?? { label: key, bookings: 0, revenueFils: 0 };
      g.bookings += bookings; g.revenueFils += revenueFils;
      emiMap.set(key, g);
    };
    for (const r of liveEmiRes.rows) addEmi(r.emirate, Number(r.bookings) || 0, Number(r.revenue) || 0);
    for (const r of histEmiRes.rows) addEmi(r.emirate, Number(r.bookings) || 0, Number(r.revenue) || 0);
    const byEmirateFull = [...emiMap.values()]
      .map((g) => ({ label: g.label, bookings: g.bookings, revenueFils: g.revenueFils, revenueDisplay: formatAed(g.revenueFils) }))
      .sort((a, b) => b.bookings - a.bookings);

    // Top themes across the FULL year, read from the THEME CAPTURED ON EACH SALE:
    // every live app-sale and every manual receipt stores its theme on the receipt
    // (finance_receipts.theme, non-QB) — so a theme typed on a receipt counts here.
    // Plus the themes the team filled in for old QuickBooks sales (sale_themes).
    const [liveThemeRes, themeQbRes] = await Promise.all([
      pool.query<{ theme: string; bookings: number; revenue: string }>(
        // A theme the team filled in later for an app sale (sale_themes 'app:'||event)
        // wins over the receipt's own (often blank) theme.
        // Money by receipt_money_by_day (add-on on its own day); bookings = base slices.
        `SELECT btrim(COALESCE(NULLIF(btrim(st.theme),''), fr.theme)) AS theme,
                (COUNT(*) FILTER (WHERE m.slice = 'base'))::int AS bookings,
                COALESCE(SUM(m.amount_fils),0)::bigint AS revenue
           FROM receipt_money_by_day m
           JOIN finance_receipts fr ON fr.id = m.receipt_id
           LEFT JOIN sale_themes st ON fr.event_id IS NOT NULL AND st.sale_key = 'app:' || fr.event_id
          WHERE fr.source <> 'quickbooks' AND m.money_day >= $1 AND m.money_day < $2
            AND COALESCE(btrim(COALESCE(NULLIF(btrim(st.theme),''), fr.theme)),'') <> ''
          GROUP BY 1`,
        [from, to],
      ).catch(() => ({ rows: [] as any[] })),
      pool.query<{ theme: string; bookings: number; revenue: string }>(
        `SELECT btrim(st.theme) AS theme, COUNT(DISTINCT ho.doc_number)::int AS bookings,
                COALESCE(SUM(ho.total_fils),0)::bigint AS revenue
           FROM historical_orders ho
           JOIN sale_themes st ON st.sale_key = 'qb:' || ho.doc_number
          WHERE ho.txn_date >= $1 AND ho.txn_date < $2 AND COALESCE(ho.txn_type,'') <> 'Payment' AND btrim(st.theme) <> ''
          GROUP BY 1`,
        [from, to],
      ).catch(() => ({ rows: [] as any[] })),
    ]);
    const themeKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    // Generic, non-specific buckets that shouldn't rank as a "top theme".
    const GENERIC_THEME = new Set(['custom theme', 'custom', 'no theme', 'no theme / custom', 'none', 'other', 'n/a']);
    const themeMap = new Map<string, { label: string; bookings: number; revenueFils: number }>();
    const addTheme = (label: string, bookings: number, revenueFils: number) => {
      const raw = (label || '').trim();
      if (!raw) return;
      const k = themeKey(raw);
      if (GENERIC_THEME.has(k)) return;
      const g = themeMap.get(k) ?? { label: raw, bookings: 0, revenueFils: 0 };
      g.bookings += bookings; g.revenueFils += revenueFils;
      themeMap.set(k, g);
    };
    for (const r of liveThemeRes.rows) addTheme(r.theme, Number(r.bookings) || 0, Number(r.revenue) || 0);
    for (const r of themeQbRes.rows) addTheme(r.theme, Number(r.bookings) || 0, Number(r.revenue) || 0);
    const byThemeFull = [...themeMap.values()]
      .map((g) => ({ label: g.label, bookings: g.bookings, revenueFils: g.revenueFils, revenueDisplay: formatAed(g.revenueFils) }))
      .sort((a, b) => b.bookings - a.bookings);

    const cashOnHandFils = (cashSum as any)?.cashOnHandFils ?? null;
    const arFils = (cashSum as any)?.arFils ?? null;
    // "Available after commitments" = cash on hand + expected incoming (A/R and
    // unsettled orders) − upcoming refunds owed.
    const upcomingRefundsRes = await pool.query(
      `SELECT COALESCE(SUM(refund_amount_fils),0)::bigint v FROM cancellations WHERE refund_status IN ('pending','processing')`,
    ).catch(() => ({ rows: [{ v: 0 }] }));
    const upcomingRefunds = Number(upcomingRefundsRes.rows[0].v);
    const expectedIn = Number(outstandingRow.rows[0].v) + Number(arFils ?? 0);
    const cash = cashSum ? {
      cashOnHandFils, cashOnHandDisplay: cashOnHandFils != null ? formatAed(cashOnHandFils) : null,
      receivableFils: arFils, receivableDisplay: arFils != null ? formatAed(arFils) : null,
      expectedInFils: expectedIn, expectedInDisplay: formatAed(expectedIn),
      upcomingRefundsFils: upcomingRefunds, upcomingRefundsDisplay: formatAed(upcomingRefunds),
      availableFils: (cashOnHandFils ?? 0) + expectedIn - upcomingRefunds,
      availableDisplay: formatAed((cashOnHandFils ?? 0) + expectedIn - upcomingRefunds),
    } : null;

    const cancelReasons = cancelReasonsRes.rows.map((r: any) => ({ reason: r.reason, count: Number(r.n) }));

    // Operational health (next 7 days).
    const prepEvents = prepEventsArr as any[];
    const upcoming7 = Number(up7Res.rows[0].n);
    const readyNext7 = prepEvents.filter((e) => e.daysToEvent >= 0 && e.daysToEvent <= 7 && e.progressPct === 100).length;
    const opsHealth = {
      upcoming7,
      fullyReady: readyNext7,
      withMissingItems: prepEvents.filter((e) => e.issues > 0).length,
      understaffed: Number(understaffRes.rows[0].n),
      latePrep: Number(latePrepRes.rows[0].n),
      atRisk: prepEvents.filter((e) => e.atRisk).length,
      readinessPct: upcoming7 > 0 ? Math.round((readyNext7 / upcoming7) * 100) : (prepEvents.length ? 100 : null),
    };

    const birthdays = bdayRes.rows.map((r: any) => r.name);
    const topCustomers = topCustRes.rows.map((r: any) => ({ name: r.name, revenueFils: Number(r.v), revenueDisplay: formatAed(Number(r.v)), orders: Number(r.n) }));

    // Year-end forecast (estimate). Uses the REAL year-to-date revenue from the
    // QuickBooks 2026 P&L (the app itself only holds future-dated bookings, so
    // its event-date revenue understates YTD), blended with already-booked
    // future revenue; net applies the current company margin.
    // Only a P&L row for the CURRENT (Dubai) year is year-to-date — last year's
    // full-year total must never stand in for this year's YTD.
    const histYtd = business?.latestYear && String(business.latestYear.year) === String(nowY)
      ? business.latestYear.revenueFils : 0;
    const ytdRevenue = histYtd > 0 ? histYtd : Number(ytdRes.rows[0].v);
    const bookedFuture = Number(bookedFutureRes.rows[0].v);
    const dayOfYear = Math.max(1, Math.floor((now.getTime() - Date.UTC(nowY, 0, 1)) / 86_400_000) + 1);
    // ytdRevenue now spans Jan 1 → today (the QuickBooks base PLUS live receipts
    // recorded since), so its coverage end is today's asOf and the run-rate spreads
    // it over today's day-of-year — current, not a stale frozen snapshot.
    const usingHist = histYtd > 0 && String(business?.latestYear?.year) === String(nowY) && !!business?.latestYear?.asOf;
    const coverageEnd = usingHist ? new Date(business!.latestYear!.asOf as string | Date) : now;
    const coverageDays = Math.min(
      dayOfYear,
      Math.max(1, Math.floor((coverageEnd.getTime() - Date.UTC(nowY, 0, 1)) / 86_400_000) + 1),
    );
    const daysInYear = (Date.UTC(nowY + 1, 0, 1) - Date.UTC(nowY, 0, 1)) / 86_400_000; // 365 or 366
    const daysRemaining = Math.max(0, daysInYear - coverageDays);
    const runRateDaily = ytdRevenue / coverageDays;
    const runRateRemaining = Math.round(runRateDaily * daysRemaining);
    const marginRatio = (business?.latestYear?.marginPct ?? (revenue > 0 ? (profit / revenue) * 100 : 20)) / 100;
    // With the QuickBooks + live booking-day YTD, money booked for future parties is
    // already inside ytdRevenue. Without it, YTD falls back to parties already HELD
    // (event date), so the booked-future money must be added on top.
    const futureAdd = usingHist ? 0 : bookedFuture;
    const mkScenario = (remaining: number) => {
      const rev = ytdRevenue + futureAdd + remaining;
      const net = Math.round(rev * marginRatio);
      return { revenueFils: rev, revenueDisplay: formatAed(rev), netFils: net, netDisplay: formatAed(net) };
    };
    // ytdRevenue counts receipts by BOOKING date, so money already booked for
    // future parties (bookedFuture) is ALREADY inside it — adding it again would
    // double count. Scenarios are YTD + run-rate; bookedFuture is shown as info.
    const forecast = ytdRevenue > 0 ? {
      ytdRevenueFils: ytdRevenue, ytdRevenueDisplay: formatAed(ytdRevenue),
      bookedFutureFils: bookedFuture, bookedFutureDisplay: formatAed(bookedFuture),
      marginPct: Math.round(marginRatio * 1000) / 10,
      conservative: mkScenario(Math.round(runRateRemaining * 0.85)),
      expected: mkScenario(runRateRemaining),
      optimistic: mkScenario(Math.round(runRateRemaining * 1.15)),
    } : null;

    // Prioritised alerts (Critical → High → Medium → Low).
    type Alert = { level: 'critical' | 'high' | 'medium' | 'low'; icon: string; text: string; view?: string };
    const alerts: Alert[] = [];
    if (opsHealth.understaffed > 0) alerts.push({ level: 'critical', icon: '🚨', text: `${opsHealth.understaffed} upcoming event(s) understaffed — a part-timer still needs confirming.`, view: 'schedule' });
    if (opsHealth.withMissingItems > 0) alerts.push({ level: 'critical', icon: '⚠️', text: `${opsHealth.withMissingItems} event(s) have a missing item / preparation issue.`, view: 'tasks' });
    if (opsHealth.atRisk > 0) alerts.push({ level: 'high', icon: '🧰', text: `${opsHealth.atRisk} event(s) within 3 days aren't fully prepared yet.`, view: 'tasks' });
    if (opsHealth.latePrep > 0) alerts.push({ level: 'high', icon: '⏰', text: `${opsHealth.latePrep} preparation task(s) are past their due date.`, view: 'tasks' });
    if (Number(outstandingRow.rows[0].c) > 0) alerts.push({ level: 'high', icon: '💰', text: `AED ${formatAed(Number(outstandingRow.rows[0].v))} across ${outstandingRow.rows[0].c} order(s) not yet settled.`, view: 'finance' });
    if (cancelRatePct > 15) alerts.push({ level: 'medium', icon: '❌', text: `Cancellation rate is ${cancelRatePct}% — above the healthy range.` });
    if (revenueChangePct !== null && revenueChangePct < -10) alerts.push({ level: 'medium', icon: '📉', text: `Revenue is down ${Math.abs(revenueChangePct)}% vs the previous period.` });
    const order = { critical: 0, high: 1, medium: 2, low: 3 } as const;
    alerts.sort((a, b) => order[a.level] - order[b.level]);

    return {
      from, to,
      business,
      cash, cancelReasons, opsHealth, birthdays, topCustomers, forecast, alerts,
      pipeline, funnel,
      // Legacy money fields (not rendered by the CEO view, which reads the period*
      // block below). Repointed to the SAME paid-receipts net basis so the payload
      // never carries a second, event-basis "revenue"/"profit" that contradicts the
      // headline. `bookings`/`confirmed` stay the live confirmed-event count (a
      // separate operational metric, not a money figure).
      collectedFils: periodIncomeFils, collectedDisplay: formatAed(periodIncomeFils),
      filters: { emirate: q.emirate ?? null, eventType: q.eventType ?? null, packageId: q.packageId ?? null },
      revenueFils: periodIncomeFils, revenueDisplay: formatAed(periodIncomeFils),
      bookings, aovFils: periodAovFils, aovDisplay: formatAed(periodAovFils),
      confirmed: bookings, cancelled: cancelledCount, cancelRatePct,
      refundFils, refundDisplay: formatAed(refundFils),
      refundQualityFils, refundQualityDisplay: formatAed(refundQualityFils),
      refundCustomerFils, refundCustomerDisplay: formatAed(refundCustomerFils),
      // Period P&L from the full ledgers (all years) — the numbers that must move
      // with the period filter. Plus the multi-year P&L for the by-year chart.
      periodIncomeFils, periodIncomeDisplay: formatAed(periodIncomeFils),
      periodExpenseFils, periodExpenseDisplay: formatAed(periodExpenseFils),
      periodNetFils, periodNetDisplay: formatAed(Math.abs(periodNetFils)), periodNetNegative: periodNetFils < 0,
      periodMarginPct: periodIncomeFils > 0 ? Math.round((periodNetFils / periodIncomeFils) * 1000) / 10 : 0,
      periodSalesCount,
      periodExpenseBySupplier,
      yearsPnl,
      byEmirateFull,
      byThemeFull,
      // Legacy expense/profit/margin — repointed to the all-source period P&L (net
      // of refunds) so they agree with the rendered Net Profit card, not the old
      // event-basis figure.
      expensesFils: periodExpenseFils, expensesDisplay: formatAed(periodExpenseFils),
      profitFils: periodNetFils, profitDisplay: formatAed(Math.abs(periodNetFils)), profitNegative: periodNetFils < 0,
      marginPct: periodIncomeFils > 0 ? Math.round((periodNetFils / periodIncomeFils) * 1000) / 10 : 0,
      outstandingFils: Number(outstandingRow.rows[0].v), outstandingDisplay: formatAed(Number(outstandingRow.rows[0].v)), outstandingCount: Number(outstandingRow.rows[0].c),
      revenueChangePct, bookingsChangePct,
      prevRevenueFils: prevRevenue, prevBookings,
      repeatCustomers: repeats, totalCustomers: custTotal, repeatRatePct,
      byEmirate, byEventType, byPackage, byTheme,
      byCategory: expByCat.rows.map((r) => ({ category: r.category, amountFils: Number(r.v), amountDisplay: formatAed(Number(r.v)) })),
      trend,
      insights,
    };
  });

  /** Send the finance report for a month now (default: last month). */
  app.post('/api/admin/finance/report', async (request, reply) => {
    if (!emailEnabled()) {
      return reply.status(409).send({ error: 'email_disabled', message: 'Configure email to send reports.' });
    }
    const q = request.query as { month?: string };
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const monthStr = /^\d{4}-\d{2}$/.test(q.month ?? '')
      ? q.month!
      : `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const result = await sendReport(monthStr);
    return { month: monthStr, ...result };
  });

  /** Team reply in the event chat. The staff name shows; no phone number. */
  app.post('/api/admin/events/:eventId/messages', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({ body: z.string().min(1).max(2000), author: z.string().default('Eventana Team') });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `INSERT INTO messages (event_id, sender, author, body) VALUES ($1,'team',$2,$3) RETURNING *`,
      [eventId, parsed.data.author, parsed.data.body],
    );
    // Notify the customer so a reply isn't silent until they reopen the app.
    const ev = await pool.query(`SELECT customer_id FROM events WHERE id = $1`, [eventId]);
    if (ev.rows[0]) void pushToOwner('customer', ev.rows[0].customer_id, 'Eventana', parsed.data.body.slice(0, 90), { eventId });
    return rows[0];
  });

  // Delete a TEAM message sent in error (staff only; can't delete the customer's
  // own messages). It vanishes from both the dashboard chat and the customer app
  // (both read the same `messages` table).
  app.delete('/api/admin/events/:eventId/messages/:messageId', async (request, reply) => {
    const { eventId, messageId } = request.params as { eventId: string; messageId: string };
    const { rows } = await pool.query(
      `DELETE FROM messages WHERE id = $1 AND event_id = $2 AND sender = 'team' RETURNING id`,
      [messageId, eventId],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found', message: 'Only a team message can be deleted.' });
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'message_delete', target: eventId, detail: { messageId } });
    return { ok: true, id: rows[0].id };
  });

  app.post('/api/admin/events/:eventId/chat', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    const schema = z.object({ open: z.boolean() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    await pool.query(`UPDATE events SET chat_open = $2 WHERE id = $1`, [eventId, parsed.data.open]);
    return { eventId, chatOpen: parsed.data.open };
  });

  /* ------------------------------ Tasks --------------------------- */

  app.get('/api/admin/tasks', async () => {
    const { rows } = await pool.query(
      `SELECT t.*, e.event_date, e.start_time
         FROM event_tasks t JOIN events e ON e.id = t.event_id
        ORDER BY e.event_date, t.department, t.id
        LIMIT 300`,
    );
    return rows;
  });

  /**
   * Website funnel: how many people visited the site, how many created an
   * account, and how many of those went on to book. Visitors come from the
   * anonymous /api/track pings (they accrue from when tracking went live);
   * registered = accounts with a password; booked = accounts with a paid order
   * or a live event.
   */
  app.get('/api/admin/web-funnel', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    // Owner, 11 Dec: only real visitors count (stayed a few seconds; bots and
    // 1-second bounces left out, see /api/track). Rows from before that fix
    // cannot be told apart, so the funnel starts from the first real visit.
    const { ensureSiteAnalyticsTables } = await import('../domain/siteAnalytics.js');
    await ensureSiteAnalyticsTables().catch(() => {});
    const SINCE = `(SELECT MIN(day) FROM site_visits WHERE engaged)`;
    const [visitAll, visit30, reg, booked, trend, legacy] = await Promise.all([
      pool.query(`SELECT COUNT(DISTINCT visitor_hash)::int n, COALESCE(SUM(hits),0)::int hits,
                         to_char(MIN(day),'YYYY-MM-DD') since
                    FROM site_visits WHERE engaged`),
      pool.query(`SELECT COUNT(DISTINCT visitor_hash)::int n FROM site_visits WHERE engaged AND day >= current_date - 29`),
      // Align 'registered'/'booked' to the SAME window as 'visitors' (since
      // real-visitor counting went live). Counting all-time accounts against
      // since-tracking visitors let the conversion % exceed 100%.
      pool.query(`SELECT COUNT(*)::int n FROM customers
                   WHERE password_hash IS NOT NULL
                     AND registered_at >= ${SINCE}`),
      pool.query(
        `SELECT COUNT(*)::int n FROM customers c
          WHERE c.password_hash IS NOT NULL
            AND c.registered_at >= ${SINCE}
            AND (EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid')
                 OR EXISTS (SELECT 1 FROM events e WHERE e.customer_id = c.id AND e.phase <> 'Cancelled'))`,
      ),
      pool.query(
        `SELECT to_char(day,'YYYY-MM-DD') d, COUNT(DISTINCT visitor_hash)::int n
           FROM site_visits WHERE engaged AND day >= current_date - 13 GROUP BY day ORDER BY day`,
      ),
      // The old raw count (every page open, bots and bounces included), kept for reference only.
      pool.query(`SELECT COUNT(*)::int n FROM site_visits WHERE NOT engaged`),
    ]);
    const visitors = Number(visitAll.rows[0].n);
    const registered = Number(reg.rows[0].n);
    const bookedN = Number(booked.rows[0].n);
    const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
    return {
      visitors,
      visitorsLast30: Number(visit30.rows[0].n),
      totalVisits: Number(visitAll.rows[0].hits),
      registered,
      booked: bookedN,
      registeredPct: pct(registered, visitors),   // visitors → registered
      bookedPct: pct(bookedN, registered),         // registered → booked
      overallPct: pct(bookedN, visitors),          // visitors → booked
      trend: trend.rows.map((r) => ({ day: r.d, visitors: Number(r.n) })),
      realVisitorsSince: visitAll.rows[0].since ?? null,
      uncountedOpens: Number(legacy.rows[0].n),
      tracking: visitors > 0,
    };
  });

  app.patch('/api/admin/tasks/:taskId', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    const schema = z.object({
      status: z.enum(['open', 'done', 'blocked']),
      blockedReason: z.string().max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    // A non-manager may only change a task on an event they're on the crew of.
    const tStaff = (request as any).staff as { id?: string; role?: string };
    if (tStaff?.role !== 'owner' && tStaff?.role !== 'manager') {
      const { rows: ok } = await pool.query(
        `SELECT 1 FROM event_tasks t JOIN event_team te ON te.event_id = t.event_id
          WHERE t.id = $1 AND te.member_id = $2`,
        [Number(taskId), tStaff?.id ?? '__none__'],
      );
      if (!ok[0]) return reply.status(403).send({ error: 'forbidden', message: 'You can only update tasks on events you are assigned to.' });
    }
    const { rows } = await pool.query(
      `UPDATE event_tasks SET status = $2, blocked_reason = $3 WHERE id = $1 RETURNING *`,
      [Number(taskId), parsed.data.status, parsed.data.blockedReason ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  /* ---------------------------- Inventory ------------------------- */

  // ── Asset issue reports (any staff reports; manager/owner acts) ────────────
  app.post('/api/admin/inventory/:code/report', async (request, reply) => {
    const { code } = request.params as { code: string };
    const p = z.object({
      kind: z.enum(['broken', 'damaged', 'maintenance', 'other']),
      note: z.string().max(1000).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const staff = (request as any).staff as { name?: string };
    const asset = await pool.query(`SELECT name FROM inventory_assets WHERE code = $1 LIMIT 1`, [code]);
    const name = asset.rows[0]?.name ?? code;
    const { rows } = await pool.query(
      `INSERT INTO asset_issues (asset_code, asset_name, kind, note, reported_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [code, name, p.data.kind, p.data.note ?? null, staff?.name ?? 'staff'],
    );
    // Surface to the owner/manager: bell feed (ops_alert) + best-effort push.
    await pool.query(
      `INSERT INTO notifications (channel, template, scheduled_for, payload)
       VALUES ('push','asset_issue', now(), $1)`,
      [JSON.stringify({ id: rows[0].id, code, name, kind: p.data.kind, note: p.data.note ?? '', by: staff?.name ?? 'staff' })],
    ).catch(() => {});
    void (async () => {
      const owners = await pool.query(`SELECT id, name, access_level FROM team_members WHERE access_level IN ('owner','manager') AND active`).catch(() => ({ rows: [] as any[] }));
      const label = ({ broken: 'broken', damaged: 'damaged', maintenance: 'needs maintenance', other: 'has an issue' } as Record<string, string>)[p.data.kind];
      for (const o of owners.rows.filter((x: any) => /^marsha/i.test(String(x.name ?? '')))) void pushToOwner('staff', o.id, '🧰 Equipment issue reported', `${name} — ${label} (by ${staff?.name ?? 'staff'})`);
    })();
    logAudit({ actor: String(staff?.name ?? 'staff'), action: 'asset_issue_report', target: code, detail: { kind: p.data.kind } });
    return { ok: true, id: rows[0].id };
  });

  app.get('/api/admin/asset-issues', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const status = String((request.query as any)?.status ?? 'open');
    const { rows } = await pool.query(
      `SELECT id, asset_code, asset_name, kind, note, status, reported_by, resolved_by,
              to_char(created_at,'YYYY-MM-DD HH24:MI') AS created
         FROM asset_issues ${status === 'all' ? '' : `WHERE status <> 'resolved'`}
        ORDER BY created_at DESC LIMIT 200`,
    );
    return rows;
  });

  app.patch('/api/admin/asset-issues/:id', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const id = Number((request.params as { id: string }).id);
    const p = z.object({ status: z.enum(['open', 'in_progress', 'resolved']) }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const done = p.data.status === 'resolved';
    const { rows } = await pool.query(
      `UPDATE asset_issues SET status = $2,
              resolved_by = CASE WHEN $3 THEN $4 ELSE resolved_by END,
              resolved_at = CASE WHEN $3 THEN now() ELSE resolved_at END
        WHERE id = $1 RETURNING *`,
      [id, p.data.status, done, String((request as any).staff?.name ?? 'staff')],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    const by = String((request as any).staff?.name ?? 'manager');
    await pool.query(
      `INSERT INTO notifications (channel, template, scheduled_for, payload)
       VALUES ('push','asset_issue_action', now(), $1)`,
      [JSON.stringify({ id: rows[0].id, name: rows[0].asset_name, status: p.data.status, by })],
    ).catch(() => {});
    logAudit({ actor: by, role, action: 'asset_issue_action', target: String(id), detail: { status: p.data.status } });
    return rows[0];
  });

  app.get('/api/admin/inventory', async () => {
    const { rows } = await pool.query(
      `SELECT a.*,
              -- Bookings still ahead only: firm reservations never expire, so the
              -- lifetime count ("3 units · 18 reserved") mixed in every past party.
              count(h.id) FILTER (
                WHERE h.status = 'reserved' AND h.ends_at > now()
              )::int AS reserved,
              count(h.id) FILTER (
                WHERE h.status = 'held' AND h.expires_at > now()
              )::int AS held,
              (SELECT json_agg(json_build_object(
                 'eventId', h2.event_id, 'orderId', h2.order_id,
                 'startsAt', h2.starts_at, 'endsAt', h2.ends_at, 'status', h2.status))
                 FROM inventory_holds h2
                WHERE h2.asset_code = a.code AND h2.status IN ('held','reserved')
                  AND h2.ends_at > now()) AS upcoming
         FROM inventory_assets a
         LEFT JOIN inventory_holds h ON h.asset_code = a.code
        GROUP BY a.code
        ORDER BY a.name, a.variant`,
    );
    return rows;
  });

  app.patch('/api/admin/inventory/:code', async (request, reply) => {
    const { code } = request.params as { code: string };
    const schema = z.object({
      status: z.enum(['available', 'maintenance', 'retired']).optional(),
      units: z.number().int().min(0).max(50).optional(),
      notes: z.string().max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `UPDATE inventory_assets
          SET status = COALESCE($2, status),
              units = COALESCE($3, units),
              notes = COALESCE($4, notes)
        WHERE code = $1 RETURNING *`,
      [code, parsed.data.status ?? null, parsed.data.units ?? null, parsed.data.notes ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  /* ---------------------- Shop orders (owner/manager) --------------- */

  /** One shop order's fulfilment detail (customer, items, design status). */
  app.get('/api/admin/shop-orders/:id', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const cfg = await loadConfig();
    const { rows } = await pool.query(
      `SELECT o.id, o.total_fils, o.status, o.created_at, o.cart,
              c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
         FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.id = $1 AND o.kind = 'shop'`,
      [id],
    );
    const r = rows[0];
    if (!r) return reply.status(404).send({ error: 'not_found' });
    const cart = (r.cart ?? {}) as any;
    const design = (await pool.query(`SELECT * FROM shop_designs WHERE order_id = $1`, [id])).rows[0] ?? null;
    const created = new Date(r.created_at);
    const items = (cart.items ?? []).map((it: any) => ({ name: cfg.services.get(it.serviceId)?.name ?? it.serviceId, quantity: it.quantity ?? 1 }));
    const canSeeMoney = (request as any).staff?.role === 'owner' || (request as any).staff?.role === 'manager';
    return {
      id: r.id,
      customer: { name: r.customer_name, email: r.customer_email, phone: r.customer_phone },
      items,
      itemsLabel: items.map((i: any) => i.name).join(', ') || 'Shop order',
      readyBy: cart.readyBy ?? new Date(created.getTime() + 3 * 86_400_000).toISOString().slice(0, 10),
      customization: cart.customization ?? null,
      createdAt: r.created_at,
      totalFils: Number(r.total_fils),
      totalDisplay: canSeeMoney ? formatAed(Number(r.total_fils)) : null,
      orderStatus: r.status,
      design: design ? { imageUrl: design.image_url, status: design.status, uploadedBy: design.uploaded_by, uploadedAt: design.uploaded_at, sentAt: design.sent_at } : { status: 'awaiting_design' },
    };
  });

  /** Marsha uploads the finished design for a shop order. */
  app.post('/api/admin/shop-orders/:id/design', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const { imageUrl } = (request.body ?? {}) as { imageUrl?: string };
    if (!imageUrl) return reply.status(400).send({ error: 'image_required' });
    const by = String((request as any).staff?.name ?? 'Marsha');
    await pool.query(
      `INSERT INTO shop_designs (order_id, image_url, status, uploaded_by, uploaded_at)
       VALUES ($1,$2,'design_ready',$3, now())
       ON CONFLICT (order_id) DO UPDATE SET image_url = EXCLUDED.image_url, status = 'design_ready', uploaded_by = EXCLUDED.uploaded_by, uploaded_at = now(), sent_at = NULL`,
      [id, imageUrl, by],
    );
    return { ok: true };
  });

  /** Owner approves the design → email it to the customer (agreed template). */
  app.post('/api/admin/shop-orders/:id/send', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const d = (await pool.query(`SELECT image_url, status FROM shop_designs WHERE order_id = $1`, [id])).rows[0];
    if (!d || !d.image_url) return reply.status(400).send({ error: 'no_design', message: 'Upload the design first.' });
    await pool.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       VALUES (NULL,'email','shop_design_ready', now(), $1)`,
      [JSON.stringify({ orderId: id, imageUrl: d.image_url })],
    );
    await pool.query(`UPDATE shop_designs SET status = 'sent', sent_at = now() WHERE order_id = $1`, [id]);
    return { ok: true, sent: true };
  });

  /* ------------------------------ Team ---------------------------- */

  app.get('/api/admin/team', async (request) => {
    const isOwner = (request as any).staff?.role === 'owner';
    const { rows } = await pool.query(
      `SELECT m.*,
              w.ym            AS warning_ym,
              w.reason        AS warning_reason,
              w.affects_points AS warning_affects_points,
              w.wtype         AS warning_wtype,
              to_char(w.issued_date,'YYYY-MM-DD') AS warning_issued_date,
              to_char(w.valid_until,'YYYY-MM-DD') AS warning_valid_until,
              w.salary_deduction_pct AS warning_salary_deduction_pct,
              (SELECT json_agg(json_build_object('eventId', et.event_id, 'date', e.event_date))
                 FROM event_team et JOIN events e ON e.id = et.event_id
                WHERE et.member_id = m.id AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date) AS assignments
         FROM team_members m
         LEFT JOIN staff_warnings w
           ON w.member_id = m.id AND w.ym = to_char(now() AT TIME ZONE 'Asia/Dubai','YYYY-MM')
         ORDER BY m.name`,
    );
    // Never expose auth credentials over the wire. `SELECT m.*` includes the
    // login access_token (a valid credential — a manager could auth as anyone,
    // incl. an owner) and the password_hash. Strip both before returning.
    // Salary notes are the owner's alone.
    for (const r of rows) {
      delete (r as any).access_token; delete (r as any).password_hash;
      if (!isOwner) delete (r as any).salary_increment_note;
    }
    return rows;
  });

  /**
   * Everyone's weekly rest day — name + weekday index only. Unlike /team (which
   * carries salary, warnings, contacts and is manager/owner-only), this is safe
   * for ALL staff, so "The Eventana Week" days-off strip works for employees and
   * drivers too.
   */
  app.get('/api/admin/team-dayoffs', async () => {
    const { weeklyDayOffMap } = await import('../domain/dayOff.js');
    return weeklyDayOffMap();
  });

  /**
   * Owner-only: set a member's access level and issue/rotate their personal
   * login token. The token is what they enter in the dashboard to sign in as
   * themselves with the right scope. Returned here so the owner can share it.
   */
  app.patch('/api/admin/team/:id/access', async (request, reply) => {
    // Owner-only: changing access level / rotating a login token is a privilege
    // boundary. Without this guard any signed-in staff could make themselves owner.
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const schema = z.object({
      accessLevel: z.enum(['owner', 'manager', 'employee', 'driver']),
      rotateToken: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const newToken = `stf_${randomBytes(18).toString('hex')}`;
    const { rows } = await pool.query(
      `UPDATE team_members
          SET access_level = $2,
              access_token = CASE WHEN $3 OR access_token IS NULL THEN $4 ELSE access_token END
        WHERE id = $1
        RETURNING id, name, role, access_level, access_token`,
      [id, parsed.data.accessLevel, parsed.data.rotateToken ?? false, newToken],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  /**
   * Owner-only: invite a staff member by email. Creates (or updates) the member
   * and emails them a "set your password" link. They pick their own password —
   * the owner never sees or sets it.
   */
  app.post('/api/admin/team/invite', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const p = z.object({
      name: z.string().min(1).max(120),
      email: z.string().email(),
      accessLevel: z.enum(['owner', 'manager', 'employee', 'driver']),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const id = `tm-${p.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    // Reject a duplicate email on a DIFFERENT member.
    const clash = await pool.query(`SELECT id FROM team_members WHERE lower(email) = lower($1) AND lower(name) <> lower($2) LIMIT 1`, [p.data.email, p.data.name]);
    if (clash.rows[0]) return reply.status(409).send({ error: 'email_in_use', message: 'Another member already uses that email.' });
    const up = await pool.query(
      `INSERT INTO team_members (id, name, role, active, access_level, email, must_set_password)
       VALUES ($1,$2,'Crew',true,$3,$4,true)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, access_level = EXCLUDED.access_level, active = true, must_set_password = true
       RETURNING id, name, email, access_level, password_hash`,
      [id, p.data.name, p.data.accessLevel, p.data.email],
    );
    const m = up.rows[0];
    // Bind the link to the current password so it works once, even for a member
    // who already has a password.
    const token = issueStaffSetupToken(m.id, 'setup', m.password_hash ?? null);
    const sent = await sendStaffSetupEmail({ name: m.name, email: m.email, token, kind: 'setup' });
    logAudit({ actor: String((request as any).staff?.name ?? 'owner'), role: 'owner', action: 'staff_invite', target: m.id, detail: { email: m.email, accessLevel: m.access_level } });
    // The owner also gets the link back, to copy/share if email is slow.
    const { password_hash: _ph, ...pub } = m;
    return { ...pub, emailSent: sent, setupLink: buildSetupLink(token) };
  });

  /** Owner-only: resend a set-password link to an existing member. */
  app.post('/api/admin/team/:id/setup-link', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const { rows } = await pool.query(`SELECT id, name, email, password_hash FROM team_members WHERE id = $1 LIMIT 1`, [id]);
    const m = rows[0];
    if (!m || !m.email) return reply.status(404).send({ error: 'no_email', message: 'This member has no email on file.' });
    const token = issueStaffSetupToken(m.id, 'setup', m.password_hash ?? null);
    const sent = await sendStaffSetupEmail({ name: m.name, email: m.email, token, kind: 'setup' });
    return { ok: true, emailSent: sent, setupLink: buildSetupLink(token) };
  });

  /** Owner-only: enable or disable a member's access (disabled = can't sign in). */
  app.patch('/api/admin/team/:id/active', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const p = z.object({ active: z.boolean() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `UPDATE team_members SET active = $2 WHERE id = $1 RETURNING id, name, active`,
      [id, p.data.active],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    logAudit({ actor: String((request as any).staff?.name ?? 'owner'), role: 'owner', action: p.data.active ? 'staff_enable' : 'staff_disable', target: id });
    return rows[0];
  });

  /**
   * Owner-only "view as" (preview): issue a session token for a team member so the
   * owner can see exactly what that person's dashboard looks like. The owner's own
   * session is preserved client-side and restored on exit. Audited.
   */
  app.post('/api/admin/team/:id/impersonate', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const { rows } = await pool.query(`SELECT id, name, access_level, active FROM team_members WHERE id = $1 LIMIT 1`, [id]);
    const m = rows[0];
    if (!m) return reply.status(404).send({ error: 'not_found' });
    if (!m.active) return reply.status(409).send({ error: 'inactive', message: 'This member is disabled.' });
    logAudit({ actor: String((request as any).staff?.name ?? 'owner'), role: 'owner', action: 'impersonate', target: id });
    return { token: issueStaffSession(m.id), name: m.name, role: m.access_level ?? 'employee' };
  });

  /**
   * Events assigned to the signed-in member (their own crew list). Owner and
   * managers have no member id, so they get the upcoming board instead.
   */
  app.get('/api/admin/my-events', async (request) => {
    const staff = (request as any).staff as { id?: string };
    if (staff.id) {
      const { rows } = await pool.query(
        // Read from the REAL assignments (event_staff), so an employee sees every
        // event they were actually rostered onto — not the stale checkout crew.
        `SELECT DISTINCT e.id, e.event_date, e.start_time, e.base_end_time, e.phase, e.eta, e.emirate,
                e.celebration_type, e.custom_theme, COALESCE(th.name, initcap(o.cart->>'customTheme')) AS theme_name,
                initcap(o.cart->>'eventFor') AS "eventFor",
                c.name AS customer, e.map_lat, e.map_lng
           FROM events e
           JOIN event_staff es ON es.event_id = e.id AND es.assignee_id = $1
           JOIN customers c ON c.id = e.customer_id
           JOIN orders o ON o.id = e.order_id
           LEFT JOIN themes th ON th.id = e.theme_id
          WHERE e.event_date >= CURRENT_DATE - interval '1 day'
            AND e.phase <> 'Cancelled' AND e.cancelled_at IS NULL
          ORDER BY e.event_date, e.start_time`,
        [staff.id],
      );
      return rows;
    }
    const { rows } = await pool.query(
      `SELECT e.id, e.event_date, e.start_time, e.base_end_time, e.phase, e.eta, e.emirate,
              e.celebration_type, e.custom_theme, COALESCE(th.name, initcap(o.cart->>'customTheme')) AS theme_name,
              initcap(o.cart->>'eventFor') AS "eventFor",
              c.name AS customer, e.map_lat, e.map_lng
         FROM events e JOIN customers c ON c.id = e.customer_id
         JOIN orders o ON o.id = e.order_id
         LEFT JOIN themes th ON th.id = e.theme_id
        WHERE e.event_date >= CURRENT_DATE - interval '1 day'
          AND e.phase <> 'Cancelled' AND e.cancelled_at IS NULL
        ORDER BY e.event_date, e.start_time
        LIMIT 100`,
    );
    return rows;
  });

  /* ------------------------------ Staff profile --------------------------- */

  /** The signed-in staff member's own profile: details, events done, achievements. */
  app.get('/api/admin/my-profile', async (request, reply) => {
    const staff = (request as any).staff as { id?: string; name?: string; role?: string };
    if (!staff.id) return reply.status(404).send({ error: 'no_profile', message: 'No personal profile for this account.' });
    const [m, done, rewards] = await Promise.all([
      pool.query(`SELECT id, name, role, job_title,
                          to_char(birthday,'YYYY-MM-DD') AS birthday,
                          to_char(employment_start_date,'YYYY-MM-DD') AS employment_start_date,
                          weekly_day_off, salary_increment_note,
                          passport_name, passport_number, emirates_id,
                          performance_feedback, performance_by, to_char(performance_at,'YYYY-MM-DD') AS performance_at, email
                     FROM team_members WHERE id = $1`, [staff.id]),
      // Events they've run THIS calendar month — counted the SAME way as the
      // points engine (their crew roster `event_team`, event marked Completed),
      // so the "EVENTS" figure always matches the points they earned. (Was
      // event_staff before, which disagreed with points — e.g. 4 vs 5.)
      pool.query(`SELECT count(DISTINCT et.event_id)::int c FROM event_team et JOIN events e ON e.id = et.event_id
                   WHERE et.member_id = $1
                     AND e.phase = 'Event Completed'
                     AND e.event_date >= GREATEST(date_trunc('month', CURRENT_DATE), $2::date)
                     AND e.event_date <  date_trunc('month', CURRENT_DATE) + interval '1 month'`, [staff.id, COUNTING_START]),
      pool.query(`SELECT id, event_id, kind, amount_fils, note, to_char(created_at,'YYYY-MM-DD') AS date
                    FROM staff_rewards WHERE member_id = $1 ORDER BY created_at DESC LIMIT 50`, [staff.id]),
    ]);
    const p = m.rows[0];
    if (!p) return reply.status(404).send({ error: 'not_found' });
    const totalReward = rewards.rows.reduce((s, r) => s + Number(r.amount_fils), 0);
    // What personal info is still missing — the app nudges them to complete it.
    const missing = [
      !p.birthday && 'Date of birth',
      !p.passport_name && 'Full name (passport)',
      !p.passport_number && 'Passport number',
      !p.emirates_id && 'Emirates ID number',
    ].filter(Boolean);
    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayOffNum = p.weekly_day_off;
    const { memberPendingDayOffChange } = await import('../domain/dayOff.js');
    const pendingChange = await memberPendingDayOffChange(staff.id);
    return {
      id: p.id, name: p.name, jobTitle: p.job_title || p.role, email: p.email,
      birthday: p.birthday ?? null,
      joiningDate: p.employment_start_date ?? null,
      dayOff: (dayOffNum !== null && dayOffNum !== undefined) ? WEEKDAYS[Number(dayOffNum)] : null,
      dayOffNum: (dayOffNum !== null && dayOffNum !== undefined) ? Number(dayOffNum) : null,
      pendingDayOffChange: pendingChange
        ? { id: Number(pendingChange.id), requestedDay: Number(pendingChange.requested_day), requestedDayName: WEEKDAYS[Number(pendingChange.requested_day)], reason: pendingChange.reason ?? null }
        : null,
      salaryIncrement: p.salary_increment_note ?? null,
      passportName: p.passport_name, passportNumber: p.passport_number, emiratesId: p.emirates_id,
      eventsDone: done.rows[0].c,
      performance: p.performance_feedback ? { text: p.performance_feedback, by: p.performance_by, at: p.performance_at } : null,
      achievements: { totalFils: totalReward, totalDisplay: formatAed(totalReward), rows: rewards.rows.map((r) => ({ ...r, amountDisplay: formatAed(Number(r.amount_fils)) })) },
      missing,
    };
  });

  /** Staff update their OWN personal details (nudged when something is missing). */
  app.patch('/api/admin/my-profile', async (request, reply) => {
    const staff = (request as any).staff as { id?: string };
    if (!staff.id) return reply.status(404).send({ error: 'no_profile' });
    const p = z.object({
      birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      passportName: z.string().max(200).optional(),
      passportNumber: z.string().max(60).optional(),
      emiratesId: z.string().max(60).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = p.data;
    await pool.query(
      `UPDATE team_members SET
         birthday = COALESCE($2, birthday),
         passport_name = COALESCE($3, passport_name),
         passport_number = COALESCE($4, passport_number),
         emirates_id = COALESCE($5, emirates_id)
       WHERE id = $1`,
      [staff.id, d.birthday ?? null, d.passportName ?? null, d.passportNumber ?? null, d.emiratesId ?? null],
    );
    return { ok: true };
  });

  /** Owner/manager: set a member's job title + performance feedback. */
  app.patch('/api/admin/team/:id/performance', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const p = z.object({
      jobTitle: z.string().max(120).optional(),
      feedback: z.string().max(2000).optional(),
      feedbackType: z.enum(['praise', 'improvement', 'general']).optional(),
      eventId: z.string().max(40).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const by = String((request as any).staff?.name ?? 'manager');
    const { rows } = await pool.query(
      `UPDATE team_members SET
         job_title = COALESCE($2, job_title),
         performance_feedback = COALESCE($3, performance_feedback),
         performance_by = CASE WHEN $3 IS NOT NULL THEN $4 ELSE performance_by END,
         performance_at = CASE WHEN $3 IS NOT NULL THEN now() ELSE performance_at END
       WHERE id = $1 RETURNING id`,
      [id, p.data.jobTitle ?? null, p.data.feedback ?? null, by],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Keep a full history: every submitted feedback becomes its own row.
    const fb = (p.data.feedback ?? '').trim();
    if (fb) {
      await pool.query(
        `INSERT INTO staff_feedback (member_id, ftype, body, event_id, created_by) VALUES ($1,$2,$3,$4,$5)`,
        [id, p.data.feedbackType ?? 'general', fb, p.data.eventId?.trim() || null, by],
      );
    }
    logAudit({ actor: by, role, action: 'staff_performance', target: id });
    return { ok: true };
  });

  /* ------------------- Staff scheduling (days off & birthdays) ------------- */

  /** Owner/manager: set a member's birthday, phone or colour. */
  app.patch('/api/admin/team/:id/profile', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const dateOrNull = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
    const schema = z.object({
      name: z.string().min(1).max(120).optional(),
      birthday: dateOrNull,
      phone: z.string().max(40).nullable().optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      employmentStart: dateOrNull,   // drives annual-leave accrual
      employmentEnd: dateOrNull,     // contract end; caps accrual
      leaveOpeningUsed: z.number().min(0).max(1000).optional(), // leave taken before this system
      employmentNote: z.string().max(2000).nullable().optional(), // HR history note
      weeklyDayOff: z.number().int().min(0).max(6).nullable().optional(), // 0=Sun..6=Sat
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    // Audit 11 Dec: a manager can't change the HR fields (start/end date, prior
    // leave used, HR note) on her own record or the owner's.
    const hrTouched = d.employmentStart !== undefined || d.employmentEnd !== undefined ||
      d.leaveOpeningUsed !== undefined || d.employmentNote !== undefined;
    if (hrTouched && role !== 'owner') {
      const guard = await import('../domain/staffGuards.js');
      const t = await pool.query(`SELECT access_level FROM team_members WHERE id = $1`, [id]);
      if (!guard.canEditMemberHr((request as any).staff ?? {}, id, t.rows[0]?.access_level === 'owner')) {
        return reply.status(403).send({ error: 'owner_only', message: 'Only the owner can change this record.' });
      }
    }
    // Distinguish "leave unchanged" (undefined) from "clear it" (null) for the
    // employment dates, so setting a value or explicitly clearing both work.
    const empStartSet = d.employmentStart !== undefined;
    const empEndSet = d.employmentEnd !== undefined;
    const openingSet = d.leaveOpeningUsed !== undefined;
    const noteSet = d.employmentNote !== undefined;
    const dayOffSet = d.weeklyDayOff !== undefined;
    // birthday & phone are nullable: distinguish "unchanged" (undefined) from
    // "clear it" (null). COALESCE would silently keep the old value on null, so a
    // manager could never delete a wrongly-entered birthday (and its reminders).
    const birthdaySet = d.birthday !== undefined;
    const phoneSet = d.phone !== undefined;
    const { rows } = await pool.query(
      `UPDATE team_members SET
         name = COALESCE($5, name),
         birthday = CASE WHEN $16 THEN $2::date ELSE birthday END,
         phone = CASE WHEN $17 THEN $3::text ELSE phone END,
         color = COALESCE($4, color),
         employment_start_date = CASE WHEN $6 THEN $7::date ELSE employment_start_date END,
         employment_end_date   = CASE WHEN $8 THEN $9::date ELSE employment_end_date END,
         leave_opening_used_days = CASE WHEN $10 THEN $11::numeric ELSE leave_opening_used_days END,
         employment_note = CASE WHEN $12 THEN $13::text ELSE employment_note END,
         weekly_day_off = CASE WHEN $14 THEN $15::smallint ELSE weekly_day_off END
       WHERE id = $1 RETURNING *`,
      [id, d.birthday ?? null, d.phone ?? null, d.color ?? null, d.name ?? null,
       empStartSet, d.employmentStart ?? null, empEndSet, d.employmentEnd ?? null,
       openingSet, d.leaveOpeningUsed ?? null, noteSet, d.employmentNote ?? null,
       dayOffSet, d.weeklyDayOff ?? null, birthdaySet, phoneSet],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Never leak auth credentials or they'd ride back on a profile save: RETURNING *
    // includes the login access_token (a valid credential) and password_hash. Strip
    // both, mirroring the /team LIST response shape.
    const out = rows[0] as any;
    delete out.access_token;
    delete out.password_hash;
    return out;
  });

  /* ------------------- Disciplinary warnings ------------------------------ */
  // A warning (إنذار) wipes the member's competition points for that month —
  // and therefore the points bonus. Tips and commissions are unaffected.

  /** Owner/manager: issue (or update) a warning for a member for a month. */
  app.post('/api/admin/team/:id/warning', async (request, reply) => {
    const s = (request as any).staff;
    if (s?.role !== 'owner' && s?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    // Audit 11 Dec: a manager can't warn herself or the owner.
    if (s?.role !== 'owner') {
      const guard = await import('../domain/staffGuards.js');
      const t = await pool.query(`SELECT access_level FROM team_members WHERE id = $1`, [id]);
      if (!guard.canEditMemberHr(s ?? {}, id, t.rows[0]?.access_level === 'owner')) {
        return reply.status(403).send({ error: 'owner_only', message: 'Only the owner can do this.' });
      }
    }
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const p = z.object({
      ym: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      reason: z.string().max(1000).optional(),
      affectsPoints: z.boolean().optional(), // false = documented only, no points penalty
      wtype: z.enum(['documented', 'first', 'second', 'third', 'final']).optional(),
      issuedDate: z.string().regex(dateRe).optional(),
      validUntil: z.string().regex(dateRe).nullable().optional(),
      salaryDeductionPct: z.number().int().min(0).max(100).optional(),
    }).safeParse(request.body ?? {});
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const issued = p.data.issuedDate ?? null;
    // Default the points-month to the issue date's month (else the current month).
    const ym = p.data.ym ?? (issued ? issued.slice(0, 7) : dubaiMonthYm());
    const affectsPoints = p.data.affectsPoints !== false; // default true
    await pool.query(
      `INSERT INTO staff_warnings (member_id, ym, reason, affects_points, wtype, issued_date, valid_until, salary_deduction_pct, created_by)
       VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9)
       ON CONFLICT (member_id, ym) DO UPDATE SET
         reason = EXCLUDED.reason, affects_points = EXCLUDED.affects_points,
         wtype = EXCLUDED.wtype, issued_date = EXCLUDED.issued_date, valid_until = EXCLUDED.valid_until,
         salary_deduction_pct = EXCLUDED.salary_deduction_pct,
         created_by = EXCLUDED.created_by, created_at = now()`,
      [id, ym, p.data.reason ?? null, affectsPoints, p.data.wtype ?? null, issued, p.data.validUntil ?? null, p.data.salaryDeductionPct ?? 0, s?.name ?? null],
    );
    return { ok: true, ym, affectsPoints };
  });

  /** Owner/manager: clear a warning (restores that month's points). */
  app.delete('/api/admin/team/:id/warning', async (request, reply) => {
    const s = (request as any).staff;
    if (s?.role !== 'owner' && s?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const ym = ((request.query as any)?.ym as string) || dubaiMonthYm();
    // Audit 11 Dec: a manager can't clear a warning on her own record or the
    // owner's, and only the owner can clear a warning the owner gave.
    if (s?.role !== 'owner') {
      const guard = await import('../domain/staffGuards.js');
      const t = await pool.query(`SELECT access_level FROM team_members WHERE id = $1`, [id]);
      if (!guard.canEditMemberHr(s ?? {}, id, t.rows[0]?.access_level === 'owner')) {
        return reply.status(403).send({ error: 'owner_only', message: 'Only the owner can do this.' });
      }
      const w = await pool.query(`SELECT created_by FROM staff_warnings WHERE member_id = $1 AND ym = $2`, [id, ym]);
      const owners = await pool.query(`SELECT name FROM team_members WHERE access_level = 'owner'`);
      if (w.rows[0] && !guard.canClearWarning(s ?? {}, w.rows[0].created_by, owners.rows.map((r: any) => r.name))) {
        return reply.status(403).send({ error: 'owner_only', message: 'Only the owner can clear a warning she gave.' });
      }
    }
    await pool.query(`DELETE FROM staff_warnings WHERE member_id = $1 AND ym = $2`, [id, ym]);
    return { ok: true };
  });

  /** Owner/manager: a member's warning history. */
  app.get('/api/admin/team/:id/warnings', async (request, reply) => {
    const s = (request as any).staff;
    if (s?.role !== 'owner' && s?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const { rows } = await pool.query(
      `SELECT ym, reason, affects_points AS "affectsPoints", wtype,
              to_char(issued_date,'YYYY-MM-DD') AS "issuedDate",
              to_char(valid_until,'YYYY-MM-DD') AS "validUntil",
              salary_deduction_pct AS "salaryDeductionPct",
              created_by, to_char(created_at,'YYYY-MM-DD') AS created_at
         FROM staff_warnings WHERE member_id = $1 ORDER BY COALESCE(issued_date, (ym||'-01')::date) DESC`, [id]);
    return rows;
  });

  /** A staff member's OWN warnings (for their profile). */
  app.get('/api/admin/my-warnings', async (request, reply) => {
    const staff = (request as any).staff as { id?: string };
    if (!staff.id) return reply.status(404).send({ error: 'no_profile' });
    const { rows } = await pool.query(
      `SELECT ym, reason, affects_points AS "affectsPoints", wtype,
              to_char(issued_date,'YYYY-MM-DD') AS "issuedDate",
              to_char(valid_until,'YYYY-MM-DD') AS "validUntil",
              salary_deduction_pct AS "salaryDeductionPct"
         FROM staff_warnings WHERE member_id = $1 ORDER BY COALESCE(issued_date, (ym||'-01')::date) DESC`, [staff.id]);
    return rows;
  });

  const FEEDBACK_COLS = `id, ftype AS "type", body AS text, event_id AS "eventId", created_by AS "by",
                         to_char(created_at,'YYYY-MM-DD') AS "date"`;

  /** A staff member's OWN performance-feedback history (newest first). */
  app.get('/api/admin/my-feedback', async (request, reply) => {
    const staff = (request as any).staff as { id?: string };
    if (!staff.id) return reply.status(404).send({ error: 'no_profile' });
    const { rows } = await pool.query(
      `SELECT ${FEEDBACK_COLS} FROM staff_feedback WHERE member_id = $1 ORDER BY created_at DESC`, [staff.id]);
    return rows;
  });

  /** Owner/manager: a member's feedback history. */
  app.get('/api/admin/team/:id/feedback', async (request, reply) => {
    const s = (request as any).staff;
    if (s?.role !== 'owner' && s?.role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const { rows } = await pool.query(
      `SELECT ${FEEDBACK_COLS} FROM staff_feedback WHERE member_id = $1 ORDER BY created_at DESC`, [id]);
    return rows;
  });

  /* ------------------- Annual leave --------------------------------------- */

  const canManageLeave = (s: any) =>
    s?.role === 'owner' || s?.role === 'manager' || String(s?.name ?? '').toLowerCase() === 'marsha';

  /** A staff member's own leave: balance breakdown + full history. */
  app.get('/api/admin/leave/me', async (request, reply) => {
    const memberId = (request as any).staff?.id as string | undefined;
    if (!memberId) return reply.status(404).send({ error: 'no_member' });
    const leave = await import('../domain/leave.js');
    const [balance, requests] = await Promise.all([leave.leaveBalance(memberId), leave.listMemberLeave(memberId)]);
    return { balance, requests };
  });

  /** Submit a leave request (any staff member on the scheme). */
  app.post('/api/admin/leave/request', async (request, reply) => {
    const memberId = (request as any).staff?.id as string | undefined;
    if (!memberId) return reply.status(404).send({ error: 'no_member' });
    const p = z.object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().max(500).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const leave = await import('../domain/leave.js');
    const res = await leave.submitLeaveRequest(memberId, p.data.startDate, p.data.endDate, p.data.reason ?? null);
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    void (async () => {
      const staffName = String((request as any).staff?.name ?? 'A team member');
      const owners = await pool.query(`SELECT id, name, access_level FROM team_members WHERE access_level IN ('owner','manager') AND active`).catch(() => ({ rows: [] as any[] }));
      for (const o of owners.rows.filter((x: any) => x.access_level === 'owner' || x.role === 'owner')) void pushToOwner('staff', o.id, 'Leave request 🌴', `${staffName} requested ${res.days} day(s) off — review it in Leave.`);
    })();
    return { ok: true, id: res.id, days: res.days };
  });

  /** Cancel your own request (frees the reserved days). */
  app.post('/api/admin/leave/:id/cancel', async (request, reply) => {
    const memberId = (request as any).staff?.id as string | undefined;
    if (!memberId) return reply.status(404).send({ error: 'no_member' });
    const leave = await import('../domain/leave.js');
    const res = await leave.cancelLeaveRequest(Number((request.params as any).id), memberId);
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    return { ok: true };
  });

  /** Owner/manager (+ Marsha): every request, pending first. */
  app.get('/api/admin/leave/requests', async (request, reply) => {
    if (!canManageLeave((request as any).staff)) return reply.status(403).send({ error: 'forbidden' });
    const leave = await import('../domain/leave.js');
    return { requests: await leave.listAllLeave() };
  });

  /** Owner/manager (+ Marsha): approve or reject a request. */
  app.post('/api/admin/leave/:id/decide', async (request, reply) => {
    const s = (request as any).staff;
    if (!canManageLeave(s)) return reply.status(403).send({ error: 'forbidden' });
    const p = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    // Audit 11 Dec: a manager can't approve or reject her own leave.
    if (s?.role !== 'owner') {
      const guard = await import('../domain/staffGuards.js');
      const r = await pool.query(`SELECT member_id FROM leave_requests WHERE id = $1`, [Number((request.params as any).id)]);
      if (!guard.canDecideOwnLeave(s ?? {}, r.rows[0]?.member_id)) {
        return reply.status(403).send({ error: 'owner_only', message: 'Only the owner can decide your own leave.' });
      }
    }
    const leave = await import('../domain/leave.js');
    const res = await withTransaction((db) => leave.decideLeaveRequest(db, Number((request.params as any).id), p.data.decision, String(s?.name ?? 'Manager'), p.data.note ?? null));
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    void pushToOwner('staff', res.memberId, p.data.decision === 'approved' ? 'Leave approved ✅' : 'Leave request update', `Your leave request was ${p.data.decision}.`);
    logAudit({ actor: String(s?.name ?? 'manager'), role: s?.role, action: `leave_${p.data.decision}`, target: String((request.params as any).id) });
    return { ok: true };
  });

  /** Owner: read / change the annual entitlement + accrual rate. */
  app.get('/api/admin/leave/settings', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const leave = await import('../domain/leave.js');
    return leave.loadLeaveConfig();
  });
  app.patch('/api/admin/leave/settings', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const p = z.object({
      annualEntitlementDays: z.number().min(0).max(365).optional(),
      accrualPerMonth: z.number().min(0).max(31).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const leave = await import('../domain/leave.js');
    return leave.saveLeaveConfig(p.data, String((request as any).staff?.name ?? 'owner'));
  });

  /* --------- Weekly day-off CHANGE request (self-service → owner/Marsha) ---- */

  /** A staff member asks to move their recurring weekly rest day. */
  app.post('/api/admin/dayoff-change/request', async (request, reply) => {
    const memberId = (request as any).staff?.id as string | undefined;
    if (!memberId) return reply.status(404).send({ error: 'no_member' });
    const p = z.object({ requestedDay: z.number().int().min(0).max(6), reason: z.string().max(300).optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const dayoff = await import('../domain/dayOff.js');
    const res = await dayoff.submitDayOffChange(memberId, p.data.requestedDay, p.data.reason ?? null);
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    void (async () => {
      const staffName = String((request as any).staff?.name ?? 'A team member');
      const approvers = await pool.query(`SELECT id, name, access_level FROM team_members WHERE (access_level IN ('owner','manager') OR lower(name) = 'marsha') AND active`).catch(() => ({ rows: [] as any[] }));
      for (const o of approvers.rows.filter((x: any) => /^marsha/i.test(String(x.name ?? '')))) void pushToOwner('staff', o.id, 'Day-off change 🗓️', `${staffName} asked to move their weekly day off to ${dayoff.WEEKDAYS[p.data.requestedDay]} — review it in Leave.`);
    })();
    return { ok: true, id: res.id };
  });

  /** Cancel your own pending change. */
  app.post('/api/admin/dayoff-change/:id/cancel', async (request, reply) => {
    const memberId = (request as any).staff?.id as string | undefined;
    if (!memberId) return reply.status(404).send({ error: 'no_member' });
    const dayoff = await import('../domain/dayOff.js');
    const res = await dayoff.cancelDayOffChange(Number((request.params as any).id), memberId);
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    return { ok: true };
  });

  /** Owner/manager (+ Marsha): every day-off change request, pending first. */
  app.get('/api/admin/dayoff-change/requests', async (request, reply) => {
    if (!canManageLeave((request as any).staff)) return reply.status(403).send({ error: 'forbidden' });
    const dayoff = await import('../domain/dayOff.js');
    return { requests: await dayoff.listDayOffChanges() };
  });

  /** Owner/manager (+ Marsha): approve (applies the new day) or reject. */
  app.post('/api/admin/dayoff-change/:id/decide', async (request, reply) => {
    const s = (request as any).staff;
    if (!canManageLeave(s)) return reply.status(403).send({ error: 'forbidden' });
    const p = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(300).optional() }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const dayoff = await import('../domain/dayOff.js');
    const res = await withTransaction((db) => dayoff.decideDayOffChange(db, Number((request.params as any).id), p.data.decision, String(s?.name ?? 'Manager'), p.data.note ?? null));
    if (!res.ok) return reply.status(409).send({ error: 'rejected', message: res.reason });
    void pushToOwner('staff', res.memberId, p.data.decision === 'approved' ? 'Day off updated ✅' : 'Day-off change update', p.data.decision === 'approved' ? `Your weekly day off was changed to ${dayoff.WEEKDAYS[res.requestedDay]}.` : 'Your day-off change request was declined.');
    logAudit({ actor: String(s?.name ?? 'manager'), role: s?.role, action: `dayoff_change_${p.data.decision}`, target: String((request.params as any).id) });
    return { ok: true };
  });

  /** Roster overlay for a month: days off + birthdays, for the calendar. */
  app.get('/api/admin/team-schedule', async (request, reply) => {
    // Other staff's birthdays + leave reasons → owner/manager only.
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const q = request.query as { month?: string };
    const now = new Date();
    const monthStr = /^\d{4}-\d{2}$/.test(q.month ?? '')
      ? q.month!
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const start = `${monthStr}-01`;
    const endD = new Date(`${start}T00:00:00Z`);
    endD.setUTCMonth(endD.getUTCMonth() + 1);
    const end = endD.toISOString().slice(0, 10);
    const monthNum = Number(monthStr.split('-')[1]);

    const [off, birthdays] = await Promise.all([
      pool.query(
        `SELECT d.id, d.member_id, m.name AS member_name, m.color, d.start_date, d.end_date,
                d.reason, d.status
           FROM staff_days_off d JOIN team_members m ON m.id = d.member_id
          WHERE d.start_date < $2 AND d.end_date >= $1
          ORDER BY d.start_date`,
        [start, end],
      ),
      pool.query(
        `SELECT id, name, color, birthday,
                extract(day from birthday)::int AS day
           FROM team_members
          WHERE active AND birthday IS NOT NULL AND extract(month from birthday) = $1
          ORDER BY extract(day from birthday)`,
        [monthNum],
      ),
    ]);

    return {
      month: monthStr,
      daysOff: off.rows,
      birthdays: birthdays.rows.map((b) => ({
        ...b,
        date: `${monthStr}-${String(b.day).padStart(2, '0')}`,
      })),
    };
  });

  /** Record a day off. Crew can request their own; managers add approved. */
  app.post('/api/admin/days-off', async (request, reply) => {
    const staff = (request as any).staff as { id?: string; role: string };
    const schema = z.object({
      memberId: z.string().optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    if (parsed.data.endDate < parsed.data.startDate) {
      return reply.status(400).send({ error: 'invalid_range', message: 'End date is before start date.' });
    }

    const isManager = staff.role === 'owner' || staff.role === 'manager';
    // Employees may only request their own leave; managers set any member's.
    const memberId = isManager ? parsed.data.memberId : staff.id;
    if (!memberId) return reply.status(400).send({ error: 'member_required' });
    const status = isManager ? 'approved' : 'requested';

    const { rows } = await pool.query(
      `INSERT INTO staff_days_off (member_id, start_date, end_date, reason, status)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [memberId, parsed.data.startDate, parsed.data.endDate, parsed.data.reason ?? null, status],
    );
    // Let managers see a new leave request land.
    if (status === 'requested') {
      await pool.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         VALUES (NULL,'ops_alert','leave_requested', now(), $1)`,
        [JSON.stringify({ memberId, startDate: parsed.data.startDate, endDate: parsed.data.endDate })],
      );
    }
    return reply.status(201).send(rows[0]);
  });

  /** Owner/manager: approve/deny a leave request. */
  app.patch('/api/admin/days-off/:id', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({ status: z.enum(['requested', 'approved', 'denied']) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `UPDATE staff_days_off SET status = $2 WHERE id = $1 RETURNING *`,
      [id, parsed.data.status],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  app.delete('/api/admin/days-off/:id', async (request, reply) => {
    const staff = (request as any).staff as { id?: string; role: string };
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id)) return reply.status(400).send({ error: 'invalid_id' });
    // Managers delete any; a member may withdraw their own REQUEST — not a day
    // off that a manager has already approved (or denied).
    if (staff.role === 'owner' || staff.role === 'manager') {
      await pool.query(`DELETE FROM staff_days_off WHERE id = $1`, [id]);
    } else {
      const del = await pool.query(`DELETE FROM staff_days_off WHERE id = $1 AND member_id = $2 AND status = 'requested'`, [id, staff.id]);
      if (!del.rowCount) return reply.status(403).send({ error: 'forbidden', message: 'Only a request that is still waiting can be withdrawn.' });
    }
    return { deleted: true };
  });

  /* ---------------------------- Settings -------------------------- */

  app.get('/api/admin/settings', async () => {
    const cfg = await loadConfig(pool, { fresh: true });
    return {
      rules: cfg.rules,
      deliveryZones: cfg.zones,
      integrations: integrationStatus(),
      googleMaps: {
        configured: Boolean(config.googleMapsApiKey),
        note: config.googleMapsApiKey
          ? 'API key loaded from the server environment.'
          : 'Set GOOGLE_MAPS_API_KEY in the server environment to enable geocoding and live ETA.',
      },
    };
  });

  app.patch('/api/admin/settings/rules', async (request, reply) => {
    const schema = z.object({
      byoDiscountPercent: z.number().min(0).max(100).optional(),
      byoDiscountThresholdFils: z.number().int().min(0).optional(),
      customThemeFeeFils: z.number().int().min(0).optional(),
      additionalHourFils: z.number().int().min(0).optional(),
      socksPerPairFils: z.number().int().min(0).optional(),
      inventoryHoldMinutes: z.number().int().min(1).max(120).optional(),
      activityMinimumChildren: z.number().int().min(1).max(100).optional(),
      customTshirtMinimum: z.number().int().min(1).max(100).optional(),
      latestEndHour: z.number().int().min(12).max(30).optional(),
      standardEventHours: z.number().int().min(1).max(12).optional(),
      loyaltyPointsPerAed: z.number().min(0).max(100).optional(),
      allowDiscountStacking: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    }
    const staff = String((request as any).staff?.name ?? 'dashboard');
    return savePricingRules(parsed.data, staff);
  });

  app.patch('/api/admin/delivery-zones/:emirate', async (request, reply) => {
    const { emirate } = request.params as { emirate: string };
    const schema = z.object({
      feeFils: z.number().int().min(0).nullable().optional(),
      available: z.boolean().optional(),
      specialConditions: z.string().max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const { rows } = await pool.query(
      `UPDATE delivery_zones
          SET fee_fils = COALESCE($2, fee_fils),
              available = COALESCE($3, available),
              special_conditions = COALESCE($4, special_conditions)
        WHERE emirate = $1 RETURNING *`,
      [
        decodeURIComponent(emirate),
        parsed.data.feeFils ?? null,
        parsed.data.available ?? null,
        parsed.data.specialConditions ?? null,
      ],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    invalidateConfigCache();
    return rows[0];
  });

  /** Create a NEW product/service (was missing — the app could only edit/toggle
   *  existing ones, so items never migrated from QuickBooks couldn't be added). */
  app.post('/api/admin/services', async (request, reply) => {
    // Catalogue mutation → owner/manager only (the preHandler's `/services/:id`
    // rule gates PATCH but misses the collection-level create).
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden', message: 'Owner or manager only.' });
    const schema = z.object({
      name: z.string().min(1).max(120),
      priceFils: z.number().int().min(0),
      categoryId: z.string().min(1).max(80),
      celebrationTypes: z.array(z.string().max(40)).optional(),
      pricingKind: z.enum(['flat', 'per_piece', 'per_child']).optional(),
      active: z.boolean().optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request', details: p.error.flatten() });
    const catOk = await pool.query(`SELECT 1 FROM service_categories WHERE id = $1`, [p.data.categoryId]);
    if (!catOk.rowCount) return reply.status(400).send({ error: 'bad_category', message: 'Choose an existing category.' });
    const base = p.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
    const id = `${base}-${Math.random().toString(36).slice(2, 7)}`;
    const pricing = { kind: p.data.pricingKind ?? 'flat' };
    const cts = p.data.celebrationTypes ?? [];
    await pool.query(
      `INSERT INTO services (id, name, category_id, price_fils, pricing, celebration_types, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, p.data.name, p.data.categoryId, p.data.priceFils, JSON.stringify(pricing), cts, p.data.active ?? true],
    );
    invalidateConfigCache();
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'service_create', target: id, detail: { name: p.data.name, priceFils: p.data.priceFils } });
    return { id, name: p.data.name, priceFils: p.data.priceFils, active: p.data.active ?? true };
  });

  app.patch('/api/admin/services/:serviceId', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const schema = z.object({
      priceFils: z.number().int().min(0).optional(),
      extraServingFils: z.number().int().min(0).nullable().optional(),
      needsAdminReview: z.boolean().optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    const { rows } = await pool.query(
      `UPDATE services
          SET price_fils = COALESCE($2, price_fils),
              extra_serving_fils = COALESCE($3, extra_serving_fils),
              needs_admin_review = COALESCE($4, needs_admin_review),
              active = COALESCE($5, active)
        WHERE id = $1 RETURNING *`,
      [
        serviceId,
        parsed.data.priceFils ?? null,
        parsed.data.extraServingFils ?? null,
        parsed.data.needsAdminReview ?? null,
        parsed.data.active ?? null,
      ],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    invalidateConfigCache();
    return rows[0];
  });

  /**
   * The real customer-facing catalogue for the dashboard to manage: the packages
   * and services customers actually book, with their live prices. Editing a price
   * here (below) flows straight to the customer app.
   */
  app.get('/api/admin/catalog', async () => {
    const [pkgs, svcs, items] = await Promise.all([
      pool.query(`SELECT id, name, price_fils, active FROM packages ORDER BY price_fils DESC`),
      pool.query(`SELECT s.id, s.name, s.price_fils, s.active, s.category_id, c.name AS category
                    FROM services s LEFT JOIN service_categories c ON c.id = s.category_id
                   ORDER BY c.sort_order NULLS LAST, s.name`),
      pool.query(`SELECT package_id, name FROM package_items ORDER BY package_id, sort_order`),
    ]);
    // What's-included lists so the owner can see each package's contents here.
    const itemsByPkg = new Map<string, string[]>();
    for (const r of items.rows as Array<{ package_id: string; name: string }>) {
      const arr = itemsByPkg.get(r.package_id) ?? [];
      arr.push(r.name);
      itemsByPkg.set(r.package_id, arr);
    }
    const map = (r: any) => ({ id: r.id, name: r.name, priceFils: Number(r.price_fils), priceDisplay: formatAed(Number(r.price_fils)), active: r.active });
    return {
      packages: pkgs.rows.map((r) => ({ ...map(r), items: itemsByPkg.get(r.id) ?? [] })),
      // Most services have no sub-items; ad-hoc "packages" sold as a service
      // (e.g. Eventana Exclusive) resolve their contents by name.
      services: svcs.rows.map((r) => ({ ...map(r), category: r.category ?? null, items: packageItemNames(r.name) })),
    };
  });

  /** Turned-OFF services — so the manual New-Order builder can still list and sell
   *  them (they ride the custom-product path, so nothing touches the live catalogue
   *  or pricing engine). Junk payment-provider rows are excluded. */
  app.get('/api/admin/inactive-services', async () => {
    const { rows } = await pool.query(
      `SELECT id, name, price_fils, pricing, celebration_types FROM services
        WHERE NOT active AND lower(name) NOT IN ('stripe','tamara')
        ORDER BY name`,
    );
    return {
      services: rows.map((r) => ({
        id: r.id, name: r.name, priceFils: Number(r.price_fils),
        pricing: r.pricing, celebrationTypes: r.celebration_types ?? [], active: false,
      })),
    };
  });

  app.patch('/api/admin/packages/:packageId', async (request, reply) => {
    const { packageId } = request.params as { packageId: string };
    const p = z.object({
      priceFils: z.number().int().min(0).optional(),
      name: z.string().min(1).max(120).optional(),
      active: z.boolean().optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `UPDATE packages SET price_fils = COALESCE($2, price_fils), name = COALESCE($3, name), active = COALESCE($4, active)
        WHERE id = $1 RETURNING id, name, price_fils, active`,
      [packageId, p.data.priceFils ?? null, p.data.name ?? null, p.data.active ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    invalidateConfigCache();
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'package_edit', target: packageId, detail: p.data });
    return { id: rows[0].id, name: rows[0].name, priceFils: Number(rows[0].price_fils), active: rows[0].active };
  });

  /* ----------------------------- Themes --------------------------- */

  app.patch('/api/admin/themes/:themeId', async (request, reply) => {
    const { themeId } = request.params as { themeId: string };
    const schema = z.object({
      name: z.string().min(1).max(120).optional(),
      active: z.boolean().optional(),
      featured: z.boolean().optional(),
      popular: z.boolean().optional(),
      coverImageUrl: z.string().url().nullable().optional(),
      sortOrder: z.number().int().optional(),
      tags: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    const { rows } = await pool.query(
      `UPDATE themes SET
         name = COALESCE($2, name), active = COALESCE($3, active),
         featured = COALESCE($4, featured), popular = COALESCE($5, popular),
         cover_image_url = COALESCE($6, cover_image_url),
         sort_order = COALESCE($7, sort_order), tags = COALESCE($8, tags)
       WHERE id = $1 RETURNING *`,
      [
        themeId, d.name ?? null, d.active ?? null, d.featured ?? null, d.popular ?? null,
        d.coverImageUrl ?? null, d.sortOrder ?? null, d.tags ?? null,
      ],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  /* ----------------------------- Refunds -------------------------- */

  /**
   * Refunds are initiated only here, by a staff token. The resulting
   * status comes from the provider response — never set optimistically
   * (spec §9).
   */
  app.post('/api/admin/orders/:orderId/refund', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const schema = z.object({
      // 0 is allowed only for a whole-party cancellation with NO refund
      // (the cancellation charge is the full amount) — see below.
      amountFils: z.number().int().min(0),
      reason: z.string().min(1).max(500).optional(),
      // Structured reason so refunds are trackable (customer choice vs. our
      // service problems). A refund is NOT a cancellation unless cancelEvent.
      reasonCategory: z.enum(['customer_cancellation', 'quality_issue', 'missing_item', 'other']).default('other'),
      cancelEvent: z.boolean().default(false),
      // The specific ordered item the owner picked to refund (its label), so the
      // receipt shows that line as refunded. Optional (free-amount refund).
      itemLabel: z.string().min(1).max(200).optional(),
      // Whole-party cancellation: the charge Eventana keeps (refund + charge = paid).
      cancellationChargeFils: z.number().int().min(0).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });

    // Whole-party cancellation with NO refund: Eventana keeps everything as the
    // cancellation charge. Cancel the event (no money recorded), close its
    // cancellation as nothing owed, and put the charge on the receipt.
    if (parsed.data.amountFils === 0) {
      if (!parsed.data.cancelEvent) return reply.status(400).send({ error: 'invalid_request', message: 'Enter an amount to refund.' });
      const ev = (await pool.query<{ id: string }>(
        `SELECT id FROM events WHERE order_id = $1
         UNION SELECT event_id FROM orders WHERE id = $1 AND event_id IS NOT NULL LIMIT 1`, [orderId])).rows[0];
      if (!ev) return reply.status(404).send({ error: 'not_found' });
      const reasonText = parsed.data.reason?.trim() || 'Customer cancelled the whole party — no refund';
      const result = await cancelEvent(ev.id, reasonText);
      if (!result) return reply.status(404).send({ error: 'not_found' });
      await pool.query(
        `UPDATE cancellations SET refund_status = 'none', refund_amount_fils = 0, processed_at = now()
          WHERE order_id = $1 AND refund_status <> 'processed'`, [orderId]).catch(() => {});
      await pool.query(
        `UPDATE finance_receipts SET cancellation_charge_fils = GREATEST(0, total_fils - refunded_fils)
          WHERE order_id = $1 OR event_id = $2`, [orderId, ev.id]).catch(() => {});
      logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'cancel_event', target: ev.id, detail: { reason: reasonText, refundFils: 0 } });
      void syncEventToCalendar(ev.id);
      return { orderId, status: 'cancelled', refundedFils: 0, eventCancelled: true };
    }

    // One code path for every refund (customer-cancel, admin-cancel, and this
    // manual refund) — money-out, tracking, always-email, and an OPTIONAL event
    // cancellation all live in refundOrderMoney so there is a single source of truth.
    const label = ({
      customer_cancellation: 'Customer requested cancellation',
      quality_issue: 'Quality issue',
      missing_item: 'Missing item or service',
      other: 'Other',
    } as Record<string, string>)[parsed.data.reasonCategory];
    const itemLabel = parsed.data.itemLabel?.trim() || null;
    // Fold the picked item into the human reason text too, so the ledger + audit
    // read "…— <item>" without needing to join the item column.
    const reasonBase = itemLabel ? `${label} — ${itemLabel}` : label;
    const reasonText = parsed.data.reason?.trim() ? `${reasonBase} — ${parsed.data.reason.trim()}` : reasonBase;
    const r = await refundOrderMoney({
      orderId,
      amountFils: parsed.data.amountFils,
      reason: reasonText,
      reasonCategory: parsed.data.reasonCategory,
      cancelEvent: parsed.data.cancelEvent,
      itemLabel,
      cancellationChargeFils: parsed.data.cancellationChargeFils ?? null,
      createdBy: String((request as any).staff?.name ?? 'staff'),
      // The team returns the customer's money themselves (bank transfer) for every
      // booking — so record the refund + receipt + email only, never auto-reverse
      // at the provider (which would double-refund).
      recordOnly: true,
    });
    if (!r.ok) {
      const code = r.error === 'not_found' ? 404
        : r.error === 'nothing_to_refund' ? 422
        : r.error === 'provider_error' ? 502 : 409;
      return reply.status(code).send({ error: r.error });
    }
    logAudit({ actor: String((request as any).staff?.name ?? 'staff'), role: (request as any).staff?.role, action: 'refund', target: orderId, detail: { amountFils: parsed.data.amountFils, reasonCategory: parsed.data.reasonCategory, cancelEvent: parsed.data.cancelEvent } });
    return { orderId, status: r.status, refundedFils: r.refundedFils, eventCancelled: parsed.data.cancelEvent };
  });

  // Refund reasons breakdown (owner/manager) — how many refunds are the
  // customer's choice vs. quality/missing-item problems we caused.
  app.get('/api/admin/refunds', async (request) => {
    const staff = (request as any).staff as { role?: string };
    const money = staff?.role === 'owner' || staff?.role === 'manager';
    // Totals are a TRUE aggregate over ALL refunds (not the 200-row display list
    // below) — the owner acts on the loss figure, so it must never silently cap.
    const agg = await pool.query<{ reason_category: string; n: string; fils: string }>(
      `SELECT reason_category, COUNT(*)::int AS n, COALESCE(SUM(amount_fils),0)::bigint AS fils
         FROM refunds GROUP BY reason_category`,
    );
    // Split the money two ways the owner cares about: refunds the CUSTOMER asked
    // for (normal cost of business) vs refunds caused by OUR work quality or a
    // missing item — money we lose on top of the work already done.
    const OUR_FAULT = new Set(['quality_issue', 'missing_item']);
    let ourLossFils = 0, ourLossN = 0, customerFils = 0, customerN = 0;
    for (const a of agg.rows) {
      const fils = Number(a.fils), n = Number(a.n);
      if (OUR_FAULT.has(a.reason_category)) { ourLossFils += fils; ourLossN += n; }
      else { customerFils += fils; customerN += n; }
    }
    // Recent refunds for the detail list (capped for display only).
    const { rows } = await pool.query(
      `SELECT r.id, r.order_id, r.event_id, r.amount_fils, r.reason_category, r.reason_note,
              r.event_cancelled, r.created_by, to_char(r.created_at,'YYYY-MM-DD') AS created,
              c.name AS customer
         FROM refunds r LEFT JOIN customers c ON c.id = r.customer_id
        ORDER BY r.created_at DESC LIMIT 200`,
    );
    return {
      byReason: agg.rows
        .map((a) => ({ reason: a.reason_category, n: Number(a.n), fils: Number(a.fils), display: formatAed(Number(a.fils)) }))
        .sort((x, y) => y.fils - x.fils),
      summary: {
        ourLoss: { n: ourLossN, fils: ourLossFils, display: formatAed(ourLossFils) },
        customer: { n: customerN, fils: customerFils, display: formatAed(customerFils) },
      },
      rows: money ? rows.map((r) => ({ ...r, display: formatAed(Number(r.amount_fils)) })) : rows.map((r) => ({ reason_category: r.reason_category, created: r.created, event_cancelled: r.event_cancelled })),
    };
  });


  /* -------------------------- Audit + ops ------------------------- */

  app.get('/api/admin/orders/:orderId/audit', async (request) => {
    const { orderId } = request.params as { orderId: string };
    const { rows } = await pool.query(
      `SELECT * FROM payment_events WHERE order_id = $1 ORDER BY created_at, id`,
      [orderId],
    );
    return rows;
  });

  app.get('/api/admin/needs-review', async () => {
    const { rows } = await pool.query(
      `SELECT o.id, o.status, o.total_fils, o.created_at, o.event_id,
              (SELECT note FROM payment_events pe WHERE pe.order_id = o.id
                ORDER BY pe.created_at DESC LIMIT 1) AS last_note
         FROM orders o WHERE o.status = 'needs_review' ORDER BY o.created_at DESC`,
    );
    return rows.map((r) => ({ ...r, totalDisplay: formatAed(Number(r.total_fils)) }));
  });

  app.post('/api/admin/reconcile', async () => reconcileOnce());

  app.get('/api/admin/notifications', async () => {
    const { rows } = await pool.query(
      `SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100`,
    );
    return rows;
  });

  /**
   * Morning brief for Home: today's team birthdays, who's off today, and the
   * few things that need attention right now (events today, prep at risk within
   * 3 days, unsettled orders). Lightweight — safe to load on every Home open.
   */
  // Marsha's KPIs (owner, 1 Dec 2026): her home + the owner's. Not for the rest of the team.
  app.get('/api/admin/marsha-kpis', async (request, reply) => {
    const staff = (request as any).staff as { role?: string; name?: string };
    const isMarsha = String(staff?.name ?? '').trim().toLowerCase().split(/\s+/)[0] === 'marsha';
    if (staff?.role !== 'owner' && !isMarsha) return reply.code(403).send({ error: 'forbidden' });
    return (await import('../domain/marshaKpi.js')).marshaKpis();
  });
  app.get('/api/admin/morning-brief', async (request) => {
    const staff = (request as any).staff as { role?: string };
    const isMgr = staff.role === 'owner' || staff.role === 'manager';
    if (!isMgr) return { pulse: null, birthdays: [], alerts: [] };
    // ── CEO pulse: what the owner actually wants at a glance each morning —
    // today's occasion + countdown to the next one (marketing hooks), today's
    // leads, today's money in, and ad spend. (Replaces the old ops-noise brief:
    // who's-off / prep-assign / at-risk, per the owner 2026-10-06.)
    const [bdays, leads, money, ads, awaiting] = await Promise.all([
      pool.query(`SELECT name FROM team_members WHERE active AND birthday IS NOT NULL AND to_char(birthday,'MM-DD')=to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'MM-DD') ORDER BY name`),
      pool.query(`SELECT
          COUNT(*) FILTER (WHERE (first_message_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date)::int today,
          COUNT(*) FILTER (WHERE first_message_at > now() - interval '7 days')::int week
        FROM whatsapp_leads`),
      // Money in today by receipt_money_by_day (an add-on paid today counts today);
      // n = new bookings today (base slices only).
      pool.query(`SELECT (COUNT(*) FILTER (WHERE slice = 'base'))::int n, COALESCE(SUM(amount_fils),0)::bigint v
        FROM receipt_money_by_day
        WHERE money_day = (now() AT TIME ZONE 'Asia/Dubai')::date`),
      pool.query(`SELECT
          COALESCE(SUM(amount_fils) FILTER (WHERE spent_on = (now() AT TIME ZONE 'Asia/Dubai')::date),0)::bigint AS today,
          COALESCE(SUM(amount_fils) FILTER (WHERE spent_on >= date_trunc('month',(now() AT TIME ZONE 'Asia/Dubai')::date)),0)::bigint AS mtd
        FROM expenses
        WHERE category ILIKE '%market%' OR category ILIKE '%advert%' OR category ILIKE '%ads%'`),
      pool.query(`SELECT COUNT(*)::int n, COALESCE(SUM(total_fils),0)::bigint v FROM orders
                   WHERE status IN ('awaiting_payment','processing','needs_review') AND source='manual' AND created_at > now() - interval '30 days'`),
    ]);
    // Occasions — today's (any kind, incl. international/awareness days) + the
    // next real celebration milestone (skip corporate-only awareness days).
    const dubaiNow = new Date(Date.now() + 4 * 3600 * 1000); // UAE is UTC+4, no DST
    const todayISO = dubaiNow.toISOString().slice(0, 10);
    const dayDiff = (iso: string) =>
      Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(todayISO + 'T00:00:00Z')) / 86_400_000);
    let occasionToday: { name: string; nameAr: string | null } | null = null;
    const upcoming: Array<{ name: string; nameAr: string | null; dateISO: string; days: number }> = [];
    for (const o of OCCASIONS) {
      const nd = nextOccasionDate(o, dubaiNow);
      if (!nd) continue;
      const d = dayDiff(nd.dateISO);
      if (d === 0 && !occasionToday) occasionToday = { name: o.name, nameAr: (o as any).nameAr ?? null };
      else if (d > 0 && !(o as any).corporateOnly) upcoming.push({ name: o.name, nameAr: (o as any).nameAr ?? null, dateISO: nd.dateISO, days: d });
    }
    upcoming.sort((a, b) => a.days - b.days);
    const adsToday = Number(ads.rows[0].today);
    const adsMonth = Number(ads.rows[0].mtd);
    return {
      pulse: {
        occasionToday,
        nextOccasion: upcoming[0] ?? null,
        leadsToday: Number(leads.rows[0].today),
        leadsWeek: Number(leads.rows[0].week),
        bookingsToday: Number(money.rows[0].n),
        // Today's money in is company income → the owner only.
        bookingsTodayAed: staff.role === 'owner' ? formatAed(Number(money.rows[0].v)) : null,
        adsTodayAed: adsToday > 0 ? formatAed(adsToday) : null,
        adsMonthAed: formatAed(adsMonth),
        awaitingCount: Number(awaiting.rows[0].n),
        awaitingAed: staff.role === 'owner' ? formatAed(Number(awaiting.rows[0].v)) : null,
      },
      birthdays: bdays.rows.map((r) => r.name),
      alerts: [],
    };
  });

  /**
   * Home "needs staffing" list: upcoming, non-cancelled events that still have
   * nobody on the crew (no confirmed assignment) OR have open slots the owner
   * added but hasn't filled. Since staffing is MANUAL by default, an untouched
   * event has zero crew — those are exactly the ones the owner must fill, so we
   * surface them here. Manager/owner only. (Owner 2026-10-07, queue #12.)
   */
  app.get('/api/admin/needs-staffing', async (request) => {
    const staff = (request as any).staff as { role?: string };
    if (!(staff.role === 'owner' || staff.role === 'manager')) return [];
    const { rows } = await pool.query(
      `SELECT e.id AS event_id, to_char(e.event_date,'YYYY-MM-DD') AS date,
              e.start_time, e.emirate, e.celebration_type,
              c.name AS customer, p.name AS package,
              count(*) FILTER (WHERE es.status IN ('assigned','confirmed'))::int AS assigned,
              count(*) FILTER (WHERE es.status IN ('part_time_required','to_confirm'))::int AS open,
              array_agg(DISTINCT es.role) FILTER (WHERE es.status IN ('part_time_required','to_confirm')) AS open_roles
         FROM events e
         LEFT JOIN customers c ON c.id = e.customer_id
         LEFT JOIN packages p ON p.id = e.package_id
         LEFT JOIN event_staff es ON es.event_id = e.id
        WHERE e.phase <> 'Cancelled'
          AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
        GROUP BY e.id, e.event_date, e.start_time, e.emirate, e.celebration_type, c.name, p.name
       HAVING count(*) FILTER (WHERE es.status IN ('assigned','confirmed')) = 0
           OR count(*) FILTER (WHERE es.status IN ('part_time_required','to_confirm')) > 0
        ORDER BY e.event_date, e.start_time
        LIMIT 50`,
    );
    return rows.map((r: any) => ({
      eventId: r.event_id,
      date: r.date,
      startTime: r.start_time,
      emirate: r.emirate,
      celebrationType: r.celebration_type,
      customer: r.customer ?? '',
      package: r.package ?? null,
      assigned: Number(r.assigned),
      open: Number(r.open),
      openRoles: ((r.open_roles ?? []) as string[]).filter(Boolean),
    }));
  });

  /**
   * Notification bell feed: one unified, newest-first stream of things worth a
   * person's attention, each linking to the order/event it's about. Owner and
   * manager see the whole business; an employee sees only what touches them
   * (tips to them, feedback on their events). Read-state is tracked client-side
   * against a last-seen timestamp, so the bell needs no per-user table.
   */
  app.get('/api/admin/notification-feed', async (request) => {
    const staff = (request as any).staff as { id?: string; role?: string };
    const isMgr = staff.role === 'owner' || staff.role === 'manager';
    const items: Array<{ id: string; level: 'critical' | 'high' | 'info'; icon: string; title: string; text: string; eventId?: string | null; orderId?: string | null; at: string }> = [];

    if (isMgr) {
      const [alerts, bookings, refundRows, ratings, tips, cancels] = await Promise.all([
        pool.query(`SELECT id, template, event_id, payload, created_at FROM notifications
                     WHERE channel='ops_alert' AND cancelled_at IS NULL AND created_at > now() - interval '30 days'
                       -- exclude internal dedup markers mis-filed on this channel before the fix
                       AND template NOT IN ('shop_reminder_mon','shop_reminder_tue','driver_shopping_list','team_dayoff_wellbeing')
                     ORDER BY created_at DESC LIMIT 40`),
        pool.query(`SELECT e.id, e.created_at, e.event_date, c.name AS customer, p.name AS package
                      FROM events e JOIN customers c ON c.id=e.customer_id
                      LEFT JOIN packages p ON p.id=e.package_id
                     WHERE e.phase <> 'Cancelled' AND e.created_at > now() - interval '30 days'
                     ORDER BY e.created_at DESC LIMIT 20`),
        pool.query(`SELECT id, order_id, event_id, amount_fils, reason_category, created_at
                      FROM refunds WHERE created_at > now() - interval '30 days' ORDER BY created_at DESC LIMIT 20`),
        pool.query(`SELECT id, event_id, stars, feedback, created_at FROM event_ratings
                     WHERE created_at > now() - interval '30 days' ORDER BY created_at DESC LIMIT 20`),
        pool.query(`SELECT t.id, t.event_id, t.amount_fils, t.created_at, m.name AS member
                      FROM tips t LEFT JOIN team_members m ON m.id=t.member_id
                     WHERE t.status='paid' AND COALESCE(t.paid_at,t.created_at) > now() - interval '30 days'
                     ORDER BY COALESCE(t.paid_at,t.created_at) DESC LIMIT 20`),
        pool.query(`SELECT order_id, event_id, reason, refund_amount_fils, created_at FROM cancellations
                     WHERE created_at > now() - interval '30 days' ORDER BY created_at DESC LIMIT 20`),
      ]);
      for (const a of alerts.rows) {
        const t = a.template as string;
        const level: 'critical' | 'high' | 'info' = (t === 'prep_issue' || t === 'prep_unassigned' || t === 'sale_post_failed' || t === 'capture_failed') ? 'critical' : (t === 'staffing_required' || t === 'driver_conflict' || t === 'whatsapp_handoff') ? 'high' : 'info';
        const icon = t === 'order_cancelled' ? '❌' : t === 'staffing_required' ? '🧑‍🤝‍🧑' : t === 'driver_conflict' ? '🚚' : t === 'prep_issue' ? '⚠️' : t === 'prep_unassigned' ? '🙋' : t === 'extra_added' ? '➕' : t === 'whatsapp_handoff' ? '💬' : t === 'website_lead' ? '🌐' : t === 'sale_post_failed' ? '🧾' : t === 'capture_failed' ? '💳' : '🔔';
        const title = t === 'order_cancelled' ? 'Order cancelled' : t === 'staffing_required' ? 'Staffing needed' : t === 'driver_conflict' ? 'Delivery conflict' : t === 'prep_issue' ? 'Prep issue' : t === 'prep_unassigned' ? 'Prep needs assigning' : t === 'extra_added' ? 'Customer extra added' : t === 'whatsapp_handoff' ? 'WhatsApp — needs your reply' : t === 'website_lead' ? 'New website enquiry' : t === 'sale_post_failed' ? 'A paid sale did not post' : t === 'capture_failed' ? 'Payment not captured' : t.replace(/_/g, ' ');
        const text = t === 'driver_conflict' && a.payload?.driver
          ? `${a.payload.driver} has overlapping deliveries`
          : t === 'prep_unassigned'
            ? `${a.payload?.count ?? 1} task(s) for ${a.payload?.date || 'an event'} have no one — open the event and assign someone`
            : t === 'extra_added'
              ? `${a.payload?.label || 'A customer extra'}${a.payload?.date ? ` · ${a.payload.date}` : ''}`
              : t === 'whatsapp_handoff'
                ? `${a.payload?.name || a.payload?.phone || 'A customer'} · ${a.payload?.reason || 'needs a human'}`
                : t === 'website_lead'
                  ? `${a.payload?.name || a.payload?.phone || 'A visitor'} left their number${a.payload?.emirate ? ` · ${a.payload.emirate}` : ''}`
                  : (t === 'sale_post_failed' || t === 'capture_failed')
                    ? `Order ${a.payload?.orderId ?? '?'}${a.payload?.provider ? ` · ${a.payload.provider}` : ''} — money came in, needs finance to fix`
                    : a.event_id ? `Event ${a.event_id}` : '';
        items.push({ id: `al-${a.id}`, level, icon, title, text, eventId: a.event_id, orderId: (a.payload && a.payload.orderId) || null, at: a.created_at });
      }
      for (const b of bookings.rows) items.push({ id: `bk-${b.id}`, level: 'info', icon: '🎉', title: 'New booking', text: `${b.customer}${b.package ? ` · ${b.package}` : ''}`, eventId: b.id, at: b.created_at });
      for (const r of refundRows.rows) items.push({ id: `rf-${r.id}`, level: 'high', icon: '💸', title: 'Refund processed', text: `${formatAed(Number(r.amount_fils))} · ${String(r.reason_category).replace(/_/g, ' ')}`, eventId: r.event_id, orderId: r.order_id, at: r.created_at });
      for (const r of ratings.rows) items.push({ id: `rt-${r.id}`, level: r.stars <= 3 ? 'high' : 'info', icon: r.stars <= 3 ? '⭐' : '🌟', title: `${r.stars}★ feedback`, text: (r.feedback || '').slice(0, 80), eventId: r.event_id, at: r.created_at });
      for (const t of tips.rows) items.push({ id: `tp-${t.id}`, level: 'info', icon: '💐', title: 'Tip received', text: `${formatAed(Number(t.amount_fils))}${t.member ? ` · ${t.member}` : ' · team'}`, eventId: t.event_id, at: t.created_at });
      for (const c of cancels.rows) items.push({ id: `cx-${c.order_id}`, level: 'high', icon: '🚫', title: 'Cancellation', text: c.reason || '', eventId: c.event_id, orderId: c.order_id, at: c.created_at });
    } else if (staff.id) {
      // Employee: only what touches them — tips aimed at them, feedback on their events.
      const [tips, ratings] = await Promise.all([
        pool.query(`SELECT t.id, t.event_id, t.amount_fils, t.created_at FROM tips t
                     WHERE t.status='paid' AND t.member_id=$1 AND COALESCE(t.paid_at,t.created_at) > now() - interval '60 days'
                     ORDER BY COALESCE(t.paid_at,t.created_at) DESC LIMIT 20`, [staff.id]),
        pool.query(`SELECT r.id, r.event_id, r.stars, r.feedback, r.created_at FROM event_ratings r
                      JOIN event_team et ON et.event_id = r.event_id
                     WHERE et.member_id=$1 AND r.created_at > now() - interval '60 days'
                     ORDER BY r.created_at DESC LIMIT 20`, [staff.id]),
      ]);
      for (const t of tips.rows) items.push({ id: `tp-${t.id}`, level: 'info', icon: '💐', title: 'You received a tip!', text: formatAed(Number(t.amount_fils)), eventId: t.event_id, at: t.created_at });
      for (const r of ratings.rows) items.push({ id: `rt-${r.id}`, level: 'info', icon: '🌟', title: `${r.stars}★ on your event`, text: (r.feedback || '').slice(0, 80), eventId: r.event_id, at: r.created_at });
      // The employee's own recorded reward earnings (Achievements).
      const rewards = await pool.query(
        `SELECT id, event_id, amount_fils, note, created_at FROM staff_rewards
          WHERE member_id=$1 AND created_at > now() - interval '60 days' ORDER BY created_at DESC LIMIT 20`, [staff.id]);
      for (const r of rewards.rows) items.push({ id: `rw-${r.id}`, level: 'info', icon: '🏆', title: `You earned ${formatAed(Number(r.amount_fils))}!`, text: 'Positive customer feedback · view in Achievements', eventId: r.event_id, at: r.created_at });

      // New bookings on events this member is assigned to, upcoming at-risk events
      // (prep unfinished within 3 days), and missing-item reports on their events.
      const [newBookings, atRisk, missing] = await Promise.all([
        pool.query(`SELECT DISTINCT e.id, e.created_at, c.name AS customer, p.name AS package
                      FROM events e JOIN event_team et ON et.event_id=e.id
                      JOIN customers c ON c.id=e.customer_id LEFT JOIN packages p ON p.id=e.package_id
                     WHERE et.member_id=$1 AND e.phase<>'Cancelled' AND e.created_at > now() - interval '21 days'
                     ORDER BY e.created_at DESC LIMIT 15`, [staff.id]),
        pool.query(`SELECT DISTINCT e.id, to_char(e.event_date,'YYYY-MM-DD') AS d, e.event_date
                      FROM events e JOIN event_team et ON et.event_id=e.id
                     WHERE et.member_id=$1 AND e.phase<>'Cancelled'
                       AND e.event_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 3
                       AND EXISTS (SELECT 1 FROM prep_tasks pt WHERE pt.event_id=e.id AND pt.status <> 'completed')
                     ORDER BY e.event_date LIMIT 10`, [staff.id]),
        pool.query(`SELECT mi.id, mi.item, mi.quantity, mi.event_id, mi.created_at
                      FROM missing_items mi JOIN event_team et ON et.event_id=mi.event_id
                     WHERE et.member_id=$1 AND mi.status NOT IN ('cancelled','rejected') AND mi.created_at > now() - interval '21 days'
                     ORDER BY mi.created_at DESC LIMIT 15`, [staff.id]),
      ]);
      for (const b of newBookings.rows) items.push({ id: `nb-${b.id}`, level: 'info', icon: '🎉', title: 'New event assigned to you', text: `${b.customer}${b.package ? ` · ${b.package}` : ''}`, eventId: b.id, at: b.created_at });
      for (const e of atRisk.rows) items.push({ id: `ar-${e.id}`, level: 'high', icon: '🧰', title: 'Event coming up — prep not finished', text: `On ${e.d} · finish your tasks`, eventId: e.id, at: e.event_date });
      for (const m of missing.rows) items.push({ id: `mi-${m.id}`, level: 'high', icon: '📦', title: 'Missing item reported', text: `${m.quantity}× ${m.item}`, eventId: m.event_id, at: m.created_at });
    }

    // Every staff member sees the good-feedback celebration (who earned it).
    const broadcasts = await pool.query(
      `SELECT id, event_id, payload, created_at FROM notifications
        WHERE channel='push' AND template='good_feedback_broadcast' AND created_at > now() - interval '30 days'
        ORDER BY created_at DESC LIMIT 20`);
    for (const b of broadcasts.rows) {
      const p = b.payload || {};
      items.push({ id: `gf-${b.id}`, level: 'info', icon: '🌟', title: 'Great customer feedback!', text: `${p.names || 'The crew'} earned a reward${p.feedback ? ` · "${String(p.feedback).slice(0, 60)}"` : ''}`, eventId: b.event_id, at: b.created_at });
    }

    // Everyone sees today's team birthdays and who is off today (recurring weekly
    // rest day OR approved leave — see offTodayNames).
    const { offTodayNames } = await import('../domain/dayOff.js');
    const [birthdays, offNames] = await Promise.all([
      pool.query(`SELECT name FROM team_members
                   WHERE active AND birthday IS NOT NULL
                     AND to_char(birthday,'MM-DD') = to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'MM-DD') ORDER BY name`),
      offTodayNames(),
    ]);
    const todayIso = new Date().toISOString();
    for (const b of birthdays.rows) {
      items.push({ id: `bd-${b.name}-${todayIso.slice(0, 10)}`, level: 'info', icon: '🎂', title: `It's ${b.name}'s birthday today!`, text: 'Wish them a happy birthday from the Eventana family 💕', at: todayIso });
    }
    // "Off today" surfaces from 10:00 AM Dubai (not before), and is timestamped at
    // 10 AM so it reads as a morning notice instead of "just now".
    if (offNames.length) {
      const dubai = new Date(Date.now() + 4 * 3_600_000);
      const dubaiDate = dubai.toISOString().slice(0, 10);
      if (dubai.getUTCHours() >= 10) {
        const names = offNames.join(', ');
        items.push({ id: `off-${dubaiDate}`, level: 'info', icon: '🌴', title: 'Off today', text: `${names} ${offNames.length === 1 ? 'is' : 'are'} off today`, at: `${dubaiDate}T06:00:00.000Z` });
      }
    }

    // Owner/manager: a team member activated their login (set their password).
    // Only for members who are still active, so test/disabled accounts never show.
    if (isMgr) {
      const acts = await pool.query(
        `SELECT n.id, n.payload, n.created_at FROM notifications n
           JOIN team_members tm ON tm.id = (n.payload->>'memberId')
          WHERE n.channel='push' AND n.template='staff_activated'
            AND n.cancelled_at IS NULL AND tm.active
            AND n.created_at > now() - interval '30 days'
          ORDER BY n.created_at DESC LIMIT 20`);
      for (const x of acts.rows) {
        const p = x.payload || {};
        items.push({ id: `act-${x.id}`, level: 'info', icon: '✅', title: 'Team member activated', text: `${p.name || 'A team member'} set their password — they can sign in now`, at: x.created_at });
      }

      // Inventory: equipment issues + missing-item reports, and the actions taken.
      const inv = await pool.query(
        `SELECT id, template, payload, created_at FROM notifications
          WHERE channel='push' AND template IN ('asset_issue','missing_item_reported','missing_item_action','asset_issue_action','new_product')
            AND created_at > now() - interval '30 days'
          ORDER BY created_at DESC LIMIT 30`);
      for (const x of inv.rows) {
        const p = x.payload || {};
        const t = x.template as string;
        if (t === 'asset_issue') {
          const label = ({ broken: 'broken', damaged: 'damaged', maintenance: 'needs maintenance', other: 'issue' } as Record<string, string>)[p.kind] || 'issue';
          items.push({ id: `ai-${x.id}`, level: p.kind === 'broken' ? 'high' : 'info', icon: '🧰', title: 'Equipment issue reported', text: `${p.name} — ${label} (by ${p.by})`, at: x.created_at });
        } else if (t === 'missing_item_reported') {
          items.push({ id: `mi-${x.id}`, level: 'info', icon: '📦', title: 'Missing item reported', text: `${p.item} ×${p.quantity} — by ${p.by}`, at: x.created_at });
        } else if (t === 'missing_item_action') {
          items.push({ id: `mia-${x.id}`, level: 'info', icon: '📦', title: `Missing item ${p.status}`, text: `${p.item} — ${p.status} by ${p.by}`, at: x.created_at });
        } else if (t === 'asset_issue_action') {
          items.push({ id: `aia-${x.id}`, level: 'info', icon: '🧰', title: `Equipment issue ${p.status}`, text: `${p.name} — ${p.status} by ${p.by}`, at: x.created_at });
        } else if (t === 'new_product') {
          items.push({ id: `np-${x.id}`, level: 'info', icon: '🆕', title: 'New product added', text: `${p.name} — ${formatAed(Number(p.priceFils || 0))} (by ${p.by})`, at: x.created_at });
        }
      }
    }

    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return { items: items.slice(0, 50) };
  });

  /**
   * Unified ops alert centre: what needs a person's attention right now
   * (low stock, leave to approve, orders held for review) plus a recent feed
   * of tips and ratings. Manager/owner only (gated in the preHandler).
   */
  app.get('/api/admin/alerts', async (request) => {
    const staff = (request as any).staff as { id?: string; role?: string };
    // Who's off today — approved leave OR a recurring weekly rest day (see
    // offTodayDetailed). Shown to EVERYONE on Home so the team knows who to expect.
    const offToday = await import('../domain/dayOff.js')
      .then((m) => m.offTodayDetailed())
      .catch(() => [] as any[]);
    // Employees get a personal "Latest updates" feed: low stock (shared), their
    // OWN at-risk prep, their OWN tips, and ratings on their OWN events — no
    // business-wide counts or other people's data.
    if (staff.role === 'employee' && staff.id) {
      const [lowStock, myTips, myRatings] = await Promise.all([
        pool.query(
          `SELECT id, name, unit, on_hand, reorder_level FROM consumables
            WHERE active AND on_hand <= reorder_level ORDER BY (on_hand - reorder_level) ASC, name`),
        pool.query(
          `SELECT t.id, t.amount_fils, t.created_at, t.event_id FROM tips t
            WHERE t.status='paid' AND t.member_id=$1
            ORDER BY COALESCE(t.paid_at,t.created_at) DESC LIMIT 8`, [staff.id]),
        pool.query(
          `SELECT r.id, r.stars, r.feedback, r.created_at, r.event_id,
                  to_char(e.event_date,'YYYY-MM-DD') AS event_date,
                  COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom theme' ELSE NULL END) AS theme_name,
                  COALESCE(rc.customer_name, c.name) AS customer,
                  rc.event_for AS event_for,
                  COALESCE(rc.celebration_type, e.celebration_type) AS celebration_type,
                  rc.number AS receipt_number
             FROM event_ratings r
             JOIN event_team et ON et.event_id = r.event_id
             LEFT JOIN events e ON e.id = r.event_id
             LEFT JOIN themes th ON th.id = e.theme_id
             LEFT JOIN customers c ON c.id = e.customer_id
             LEFT JOIN LATERAL (SELECT number, event_for, celebration_type, customer_name
                                  FROM finance_receipts fr WHERE fr.event_id = e.id ORDER BY fr.id LIMIT 1) rc ON true
            WHERE et.member_id=$1 ORDER BY r.created_at DESC LIMIT 8`, [staff.id]),
      ]);
      const myEventIds = new Set(
        (await pool.query(`SELECT event_id FROM event_team WHERE member_id=$1`, [staff.id])).rows.map((r) => r.event_id),
      );
      const prepAtRisk = (await import('../domain/prep.js').then((m) => m.getPrepEvents()).catch(() => []))
        .filter((e: any) => (e.atRisk || e.issues > 0) && myEventIds.has(e.event_id ?? e.eventId ?? e.id));
      return {
        scoped: true,
        lowStock: lowStock.rows,
        recentTips: myTips.rows.map((t) => ({ ...t, amountDisplay: formatAed(Number(t.amount_fils)) })),
        recentRatings: myRatings.rows.map((r: any) => ({
          ...r,
          reference: r.receipt_number ? `EV-${r.receipt_number}` : r.event_id,
        })),
        prepAtRisk,
        offToday,
      };
    }

    const [lowStock, pendingLeave, needsReview, tips, ratings, staffingGaps, annualLeave] = await Promise.all([
      pool.query(
        `SELECT id, name, unit, on_hand, reorder_level FROM consumables
          WHERE active AND on_hand <= reorder_level
          ORDER BY (on_hand - reorder_level) ASC, name`,
      ),
      pool.query(
        `SELECT d.id, d.start_date, d.end_date, d.reason, m.name AS member_name, m.color
           FROM staff_days_off d JOIN team_members m ON m.id = d.member_id
          WHERE d.status = 'requested' ORDER BY d.start_date`,
      ),
      pool.query(`SELECT count(*)::int AS n FROM orders WHERE status = 'needs_review'`),
      pool.query(
        `SELECT t.id, t.amount_fils, t.created_at, t.event_id, m.name AS member_name
           FROM tips t LEFT JOIN team_members m ON m.id = t.member_id
          WHERE t.status = 'paid'
          ORDER BY COALESCE(t.paid_at, t.created_at) DESC LIMIT 8`,
      ),
      pool.query(
        `SELECT r.id, r.stars, r.feedback, r.created_at, r.event_id,
                to_char(e.event_date,'YYYY-MM-DD') AS event_date,
                COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom theme' ELSE NULL END) AS theme_name,
                (SELECT fr.number FROM finance_receipts fr WHERE fr.event_id = e.id ORDER BY fr.id LIMIT 1) AS receipt_number
           FROM event_ratings r
           LEFT JOIN events e ON e.id = r.event_id
           LEFT JOIN themes th ON th.id = e.theme_id
          ORDER BY r.created_at DESC LIMIT 8`,
      ),
      // Events the smart-staffing engine couldn't fully staff internally — a
      // part-timer (or internal prep) still needs confirming. Upcoming only.
      pool.query(
        `SELECT e.id AS event_id, to_char(e.event_date,'YYYY-MM-DD') AS event_date,
                e.start_time, e.emirate,
                count(*) FILTER (WHERE es.status IN ('part_time_required','to_confirm'))::int AS open,
                array_agg(DISTINCT es.role) FILTER (WHERE es.status IN ('part_time_required','to_confirm')) AS roles
           FROM events e JOIN event_staff es ON es.event_id = e.id
          WHERE e.phase <> 'Cancelled' AND e.event_date >= CURRENT_DATE
          GROUP BY e.id, e.event_date, e.start_time, e.emirate
         HAVING count(*) FILTER (WHERE es.status IN ('part_time_required','to_confirm')) > 0
          ORDER BY e.event_date LIMIT 30`,
      ),
      // Pending ANNUAL leave (separate system from staff_days_off) — so it shows
      // on Home/Alerts too, not only inside the Leave tab.
      pool.query(
        `SELECT lr.id, lr.start_date, lr.end_date, lr.days, lr.reason, m.name AS member_name
           FROM leave_requests lr JOIN team_members m ON m.id = lr.member_id
          WHERE lr.status = 'pending' ORDER BY lr.start_date`,
      ),
    ]);

    // Events whose pre-event preparation is behind and the day is near.
    const prepAtRisk = (await import('../domain/prep.js').then((m) => m.getPrepEvents()).catch(() => []))
      .filter((e: any) => e.atRisk || e.issues > 0);

    return {
      lowStock: lowStock.rows,
      pendingLeave: pendingLeave.rows,
      needsReview: needsReview.rows[0].n,
      recentTips: tips.rows.map((t) => ({ ...t, amountDisplay: formatAed(Number(t.amount_fils)) })),
      recentRatings: ratings.rows.map((r: any) => ({
        ...r,
        reference: r.receipt_number ? `EV-${r.receipt_number}` : r.event_id,
      })),
      staffingGaps: staffingGaps.rows,
      annualLeave: annualLeave.rows,
      offToday,
      prepAtRisk,
      counts: {
        lowStock: lowStock.rowCount,
        pendingLeave: pendingLeave.rowCount,
        annualLeave: annualLeave.rowCount,
        needsReview: needsReview.rows[0].n,
        staffingGaps: staffingGaps.rowCount,
        prepAtRisk: prepAtRisk.length,
      },
    };
  });

  /* ---------------------------- Email marketing --------------------------- */

  app.get('/api/admin/marketing', async () => {
    const [counts, campaigns, statusCountRows] = await Promise.all([
      audienceCounts(),
      pool.query(
        `SELECT id, subject, body_html, audience, status, scheduled_for, sent_at,
                recipient_count, sent_count, delivered_count, opened_count, clicked_count, bounced_count,
                created_at, created_by, approved_by, approved_at, rejection_reason, source, dedupe_key
           FROM email_campaigns ORDER BY created_at DESC LIMIT 50`,
      ),
      // Accurate counts across ALL campaigns — the list above is capped at 50, so
      // the dashboard must not derive "Sent" etc. by filtering it (older sent
      // campaigns fall off the list and get undercounted). #27.
      pool.query(`SELECT status, COUNT(*)::int c FROM email_campaigns GROUP BY status`),
    ]);
    const corp = await corporateCounts().catch(() => ({ byCategory: {}, total: 0, emailable: 0, optedOut: 0 }));
    const statusCounts: Record<string, number> = {};
    for (const r of statusCountRows.rows as Array<{ status: string; c: number }>) statusCounts[r.status] = Number(r.c);
    return {
      emailConfigured: emailEnabled(), audiences: counts,
      // `kind` lets the dashboard badge each campaign as a greeting vs an
      // offer/discount vs a general promo (read-only, derived — no schema change).
      campaigns: campaigns.rows.map((r) => ({ ...r, kind: classifyCampaignKind(r as any) })),
      statusCounts,
      corporate: corp, corporateLabels: CORP_CATEGORY_LABELS,
    };
  });

  app.post('/api/admin/marketing/campaigns', async (request, reply) => {
    const schema = z.object({
      subject: z.string().min(1).max(200),
      bodyHtml: z.string().min(1).max(50_000),
      // Consumer segments, a corporate segment ('corp:all' / 'corp:<category>'),
      // or a manual custom list.
      audience: z.string().max(4000).refine(
        (a) => ['all', 'past_customers', 'no_recent_booking', 'anniversary'].includes(a) || /^corp:[a-z_]+$/.test(a) || /^custom:.+@.+/.test(a),
        'invalid audience',
      ).default('all'),
      scheduledFor: z.string().datetime().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    const d = parsed.data;
    // New campaigns always start as a draft and must be approved before sending,
    // even if a send time is chosen. The schedule is stored for the approver.
    const { rows } = await pool.query(
      `INSERT INTO email_campaigns (subject, body_html, audience, status, scheduled_for, created_by, source)
       VALUES ($1,$2,$3,'draft',$4,$5,'manual') RETURNING *`,
      [d.subject, d.bodyHtml, d.audience, d.scheduledFor ?? null, (request as any).staff?.name ?? 'Staff'],
    );
    return reply.status(201).send(rows[0]);
  });

  /** Submit a draft for Manager/CEO approval. */
  app.post('/api/admin/marketing/campaigns/:id/submit', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const { rows } = await pool.query(
      `UPDATE email_campaigns SET status = 'pending_approval', rejection_reason = NULL
        WHERE id = $1 AND status IN ('draft','rejected') RETURNING *`,
      [id],
    );
    if (!rows[0]) return reply.status(409).send({ error: 'invalid_state', message: 'Only a draft can be submitted.' });
    // Owner, 29 Nov: the owner sees and approves every campaign on WhatsApp.
    void import('../domain/campaignApproval.js').then(({ notifyOwnerCampaign }) => notifyOwnerCampaign(id)).catch(() => {});
    return rows[0];
  });

  /** Approve a pending campaign and send it now (or schedule it). Manager/CEO. */
  app.post('/api/admin/marketing/campaigns/:id/approve', async (request, reply) => {
    if (!emailEnabled()) {
      return reply.status(409).send({ error: 'email_disabled', message: 'Set RESEND_API_KEY (and EMAIL_FROM) to send.' });
    }
    const id = Number((request.params as { id: string }).id);
    const approver = String((request as any).staff?.name ?? 'Manager');
    const { rows } = await pool.query(`SELECT * FROM email_campaigns WHERE id = $1`, [id]);
    const camp = rows[0];
    if (!camp) return reply.status(404).send({ error: 'not_found' });
    if (camp.status !== 'pending_approval' && camp.status !== 'draft') {
      return reply.status(409).send({ error: 'invalid_state', message: 'Only a pending campaign can be approved.' });
    }
    // Optional: the owner can pick the send date at approval time. A valid future
    // ISO date reschedules the campaign; anything else keeps its existing schedule.
    const picked = (request.body as any)?.scheduledFor;
    if (typeof picked === 'string' && !Number.isNaN(Date.parse(picked))) {
      await pool.query(`UPDATE email_campaigns SET scheduled_for = $2 WHERE id = $1`, [id, new Date(picked).toISOString()]);
      camp.scheduled_for = new Date(picked).toISOString();
    }
    const future = camp.scheduled_for && new Date(camp.scheduled_for).getTime() > Date.now();
    await pool.query(
      `UPDATE email_campaigns SET status = $2, approved_by = $3, approved_at = now(), rejection_reason = NULL WHERE id = $1`,
      [id, future ? 'scheduled' : 'approved', approver],
    );
    if (future) return { id, status: 'scheduled', approvedBy: approver };
    try {
      const result = await sendCampaign(id);
      // result.status reflects reality: 'sent' (delivered), 'skipped' (nobody
      // eligible — all recently emailed/suppressed), or 'failed'.
      return { id, approvedBy: approver, ...result };
    } catch (e) {
      return reply.status(400).send({ error: 'send_failed', message: (e as Error).message });
    }
  });

  /** Reject a pending campaign back to draft, with a reason. Manager/CEO. */
  app.post('/api/admin/marketing/campaigns/:id/reject', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const reason = String(((request.body as any)?.reason ?? '')).slice(0, 500);
    const { rows } = await pool.query(
      `UPDATE email_campaigns SET status = 'rejected', rejection_reason = $2
        WHERE id = $1 AND status = 'pending_approval' RETURNING *`,
      [id, reason || 'Not approved'],
    );
    if (!rows[0]) return reply.status(409).send({ error: 'invalid_state' });
    return rows[0];
  });

  app.post('/api/admin/marketing/campaigns/:id/send', async (request, reply) => {
    if (!emailEnabled()) {
      return reply.status(409).send({
        error: 'email_disabled',
        message: 'Set RESEND_API_KEY (and EMAIL_FROM) in the server environment to send.',
      });
    }
    const id = Number((request.params as { id: string }).id);
    try {
      const result = await sendCampaign(id);
      return { ...result };
    } catch (e) {
      return reply.status(400).send({ error: 'send_failed', message: (e as Error).message });
    }
  });

  /** Retry a campaign that got stuck 'sending' or 'failed' (e.g. after an error).
   *  Resets it to approved and sends again — the frequency cap + suppression list
   *  guarantee nobody already emailed is contacted twice. Owner/manager. */
  app.post('/api/admin/marketing/campaigns/:id/retry', async (request, reply) => {
    if (!emailEnabled()) return reply.status(409).send({ error: 'email_disabled' });
    const id = Number((request.params as { id: string }).id);
    const upd = await pool.query(
      `UPDATE email_campaigns SET status = 'approved', sent_at = NULL
        WHERE id = $1 AND status IN ('sending','failed','skipped') RETURNING id`,
      [id],
    );
    if (!upd.rows[0]) return reply.status(409).send({ error: 'invalid_state', message: 'Only a stuck, failed or skipped campaign can be retried.' });
    try {
      const result = await sendCampaign(id);
      return { id, ...result };
    } catch (e) {
      return reply.status(400).send({ error: 'send_failed', message: (e as Error).message });
    }
  });

  app.patch('/api/admin/marketing/campaigns/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({
      scheduledFor: z.string().datetime().nullable().optional(),
      // Only back to 'draft'. A PATCH can never schedule/approve a campaign —
      // marketing emails go out only after the owner approves (/approve).
      status: z.enum(['draft']).optional(),
      subject: z.string().min(1).max(300).optional(),
      bodyHtml: z.string().min(1).optional(),
      audience: z.string().max(4000).refine(
        (a) => ['all', 'past_customers', 'no_recent_booking', 'anniversary'].includes(a)
          || a === 'corp:all'
          || (/^corp:[a-z_]+$/.test(a) && a.slice('corp:'.length) in CORP_CATEGORY_LABELS)
          || /^custom:.+@.+/.test(a),
        'invalid audience',
      ).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    // Status is left unchanged unless explicitly reset to draft (a scheduledFor
    // change alone never promotes a draft/pending campaign to 'scheduled').
    const status = d.status;
    // Copy edits (subject / body / audience) only while the campaign is still a
    // draft or awaiting approval — never after the owner approved/scheduled it.
    const copyEdit = d.subject !== undefined || d.bodyHtml !== undefined || d.audience !== undefined;
    const allowed = copyEdit ? `('draft','pending_approval')` : `('draft','scheduled','pending_approval')`;
    const { rows } = await pool.query(
      `UPDATE email_campaigns
          SET scheduled_for = COALESCE($2, scheduled_for),
              status = COALESCE($3, status),
              subject = COALESCE($4, subject),
              body_html = COALESCE($5, body_html),
              audience = COALESCE($6, audience)
        WHERE id = $1 AND status IN ${allowed} RETURNING *`,
      [id, d.scheduledFor ?? null, status ?? null, d.subject ?? null, d.bodyHtml ?? null, d.audience ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Learn from the edit: if this is an auto occasion draft and the body was
    // changed, remember the new copy so future years reuse it automatically.
    if (d.bodyHtml) await learnFromCampaign(id).catch(() => {});
    return rows[0];
  });

  app.delete('/api/admin/marketing/campaigns/:id', async (request) => {
    const id = Number((request.params as { id: string }).id);
    await pool.query(`DELETE FROM email_campaigns WHERE id = $1 AND status IN ('draft','scheduled','failed')`, [id]);
    return { deleted: true };
  });

  /** Send a one-off test of a draft body to a single address. */
  app.post('/api/admin/marketing/test', async (request, reply) => {
    if (!emailEnabled()) return reply.status(409).send({ error: 'email_disabled' });
    const schema = z.object({ to: z.string().email(), subject: z.string().min(1), bodyHtml: z.string().min(1) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const html = renderCampaignHtml(parsed.data.bodyHtml, `${config.publicApiUrl}/api/unsubscribe?c=preview&t=preview`);
    const res = await sendEmail({ to: parsed.data.to, subject: `[TEST] ${parsed.data.subject}`, html });
    return res.ok ? { ok: true } : reply.status(502).send({ error: 'send_failed', message: res.error });
  });

  /* ---------------------- Marketing calendar (auto) ----------------------- */

  /** The year-round occasion calendar with each occasion's auto-campaign status. */
  app.get('/api/admin/marketing/calendar', async () => {
    return { occasions: await marketingCalendar() };
  });

  /** Prepare an occasion's draft campaign on demand (outside the auto window). */
  app.post('/api/admin/marketing/calendar/:slug/prepare', async (request, reply) => {
    const slug = String((request.params as { slug: string }).slug);
    const corporate = Boolean((request.body as any)?.corporate);
    const category = (request.body as any)?.category ? String((request.body as any).category) : undefined;
    const res = await prepareOccasionNow(slug, { corporate, category });
    if (!res) return reply.status(404).send({ error: 'unknown_occasion' });
    return res;
  });

  /** Save the owner's suggested services / intro / customer-offer for an occasion
   *  (reused every year) and rebuild its current drafts so it reflects at once. */
  app.put('/api/admin/marketing/calendar/:slug/settings', async (request, reply) => {
    const slug = String((request.params as { slug: string }).slug);
    const schema = z.object({
      services: z.string().max(4000).optional(),
      intro: z.string().max(2000).optional(),
      offer: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    try {
      await saveOccasionSettings(slug, { ...parsed.data, by: String((request as any).staff?.name ?? 'Staff') });
    } catch {
      return reply.status(404).send({ error: 'unknown_occasion' });
    }
    const regenerated = await regenerateOneOccasion(slug).catch(() => 0);
    return { ok: true, regenerated };
  });

  /** Who would receive a given audience right now (after suppression + freq cap). */
  app.get('/api/admin/marketing/recipients', async (request) => {
    const audience = String((request.query as { audience?: string }).audience ?? 'all');
    return campaignRecipients(audience);
  });

  /** Regenerate an occasion campaign's email from the template + saved services. */
  app.post('/api/admin/marketing/campaigns/:id/regenerate', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const ok = await regenerateCampaign(id).catch(() => false);
    if (!ok) return reply.status(409).send({ error: 'cannot_regenerate', message: 'Only an auto occasion draft can be regenerated.' });
    return { ok: true };
  });

  /** Rendered HTML preview of a campaign (as the customer will see it). */
  app.get('/api/admin/marketing/campaigns/:id/preview', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const { rows } = await pool.query<{ subject: string; body_html: string }>(
      `SELECT subject, body_html FROM email_campaigns WHERE id = $1`, [id],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Show it with a sample first name so {{name}} isn't left raw in the preview.
    const personalised = rows[0].body_html.replace(/\{\{\s*name\s*\}\}/gi, 'there');
    const html = renderCampaignHtml(personalised, `${config.publicApiUrl}/api/unsubscribe?c=preview&t=preview`);
    return reply.type('text/html').send(html);
  });

  /* ----------------------- Corporate / B2B leads ------------------------- */

  /** List corporate leads with optional category/status/search filters. */
  app.get('/api/admin/corporate/leads', async (request) => {
    const q = request.query as { category?: string; status?: string; search?: string; limit?: string };
    // Email is mandatory in the list — only businesses we can actually email show.
    const where: string[] = [`email IS NOT NULL AND email <> ''`];
    const params: unknown[] = [];
    if (q.category && q.category in CORP_CATEGORY_LABELS) { params.push(q.category); where.push(`category = $${params.length}`); }
    if (q.status) { params.push(q.status); where.push(`status = $${params.length}`); }
    if (q.search) { params.push(`%${q.search.toLowerCase()}%`); where.push(`(lower(name) LIKE $${params.length} OR lower(email) LIKE $${params.length})`); }
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));
    const { rows } = await pool.query(
      `SELECT id, name, category, email, contact_name, phone, emirate, website, status, email_opt_out, source, created_at,
              first_contacted_at, reminded_at, replied_at, reply_snippet
         FROM corporate_leads ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY (email IS NOT NULL AND email <> '') DESC, created_at DESC LIMIT ${limit}`,
      params,
    );
    return { leads: rows, counts: await corporateCounts() };
  });

  /** Add one corporate lead by hand (auto-categorised if no category given). */
  app.post('/api/admin/corporate/leads', async (request, reply) => {
    const schema = z.object({
      name: z.string().min(1).max(200),
      category: z.string().max(30).optional(),
      email: z.string().email().optional().or(z.literal('')),
      contactName: z.string().max(120).optional(),
      phone: z.string().max(40).optional(),
      emirate: z.string().max(40).optional(),
      website: z.string().max(300).optional(),
      notes: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    const category = (d.category && d.category in CORP_CATEGORY_LABELS)
      ? d.category
      : categorizeFromTypes([], d.name);
    const { rows } = await pool.query(
      `INSERT INTO corporate_leads (name, category, email, contact_name, phone, emirate, website, notes, source, added_by)
       VALUES ($1,$2,NULLIF($3,''),$4,$5,$6,$7,$8,'manual',$9)
       ON CONFLICT (lower(email)) WHERE email IS NOT NULL AND email <> '' DO NOTHING
       RETURNING *`,
      [d.name, category, d.email ?? '', d.contactName ?? null, d.phone ?? null, d.emirate ?? null, d.website ?? null, d.notes ?? null, (request as any).staff?.name ?? 'Staff'],
    );
    return reply.status(201).send(rows[0] ?? { duplicate: true });
  });

  /** Edit a lead (status, contact, opt-out, category…). */
  app.patch('/api/admin/corporate/leads/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({
      name: z.string().min(1).max(200).optional(),
      category: z.string().max(30).optional(),
      email: z.string().email().optional().or(z.literal('')),
      contactName: z.string().max(120).optional(),
      phone: z.string().max(40).optional(),
      emirate: z.string().max(40).optional(),
      status: z.enum(['new', 'contacted', 'interested', 'booked', 'not_interested']).optional(),
      emailOptOut: z.boolean().optional(),
      notes: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    const { rows } = await pool.query(
      `UPDATE corporate_leads SET
         name = COALESCE($2,name), category = COALESCE($3,category), email = COALESCE(NULLIF($4,''),email),
         contact_name = COALESCE($5,contact_name), phone = COALESCE($6,phone), emirate = COALESCE($7,emirate),
         status = COALESCE($8,status), email_opt_out = COALESCE($9,email_opt_out), notes = COALESCE($10,notes),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, d.name ?? null, d.category ?? null, d.email ?? null, d.contactName ?? null, d.phone ?? null, d.emirate ?? null, d.status ?? null, d.emailOptOut ?? null, d.notes ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  app.delete('/api/admin/corporate/leads/:id', async (request) => {
    const id = Number((request.params as { id: string }).id);
    await pool.query(`DELETE FROM corporate_leads WHERE id = $1`, [id]);
    return { deleted: true };
  });

  /** Bulk import: paste "name, email, phone, emirate" rows (auto-categorised). */
  app.post('/api/admin/corporate/import', async (request, reply) => {
    const schema = z.object({ text: z.string().min(1).max(200_000) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const lines = parsed.data.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let added = 0;
    for (const line of lines) {
      const cols = line.split(/[,\t;]/).map((c) => c.trim());
      const name = cols[0];
      if (!name) continue;
      const email = cols.find((c) => /@/.test(c)) ?? '';
      const phone = cols.find((c) => /^\+?\d[\d ]{6,}$/.test(c)) ?? '';
      const emirate = cols.find((c) => /dubai|abu dhabi|sharjah|ajman|ras al|fujairah|umm al|quwain/i.test(c)) ?? '';
      const category = categorizeFromTypes([], name);
      const ins = await pool.query(
        `INSERT INTO corporate_leads (name, category, email, phone, emirate, source, added_by)
         VALUES ($1,$2,NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),'import',$6)
         ON CONFLICT (lower(email)) WHERE email IS NOT NULL AND email <> '' DO NOTHING`,
        [name.slice(0, 200), category, email, phone, emirate, (request as any).staff?.name ?? 'Staff'],
      );
      if (ins.rowCount) added++;
    }
    return { added, seen: lines.length };
  });

  /** Wipe the directory and start fresh (owner "Reset & recollect"). */
  app.post('/api/admin/corporate/reset', async () => {
    const removed = await resetCorporateLeads();
    return { removed };
  });

  /** Trigger a Google Places collection run now (owner "Collect now"). */
  app.post('/api/admin/corporate/collect', async (request, reply) => {
    if (!config.googleMapsApiKey) {
      return reply.status(409).send({ error: 'no_google_key', message: 'Add a Google API key with Places API enabled to auto-collect.' });
    }
    // Deeper pull + big email pass; run in the background so the request returns
    // immediately (a full run reads hundreds of sites and takes minutes).
    void collectCorporateLeads({ maxPagesPerQuery: 3, maxEnrich: 250 }).catch((e) => console.error('[corp-collect] manual run failed:', e));
    return { started: true };
  });

  /** Log a company's reply → flag it interested, auto-update the department email
   *  if the reply gives a better one, and notify owner + Marsha with a suggested
   *  reply. The mailbox reader (once Google access to hello@ is on) posts here;
   *  the team can also paste a reply manually in the meantime. */
  app.post('/api/admin/corporate/reply', async (request, reply) => {
    const schema = z.object({
      fromEmail: z.string().email(),
      fromName: z.string().max(160).optional(),
      subject: z.string().max(300).optional(),
      text: z.string().max(20000).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid' });
    const res = await processCorporateReply(p.data);
    if (!res.matched) return reply.status(404).send({ error: 'no_lead', message: 'No company matches that sender.' });
    return { ...res, suggestedReply: buildSuggestedReply(res.company || '') };
  });

  /* --------------------------- Theme backfill ----------------------------- */
  // A live sheet: every sale this year (app events + QuickBooks history), so the
  // team fills the party theme that was never recorded. Saved straight to the
  // system (sale_themes) and fed into the CEO "top themes".

  app.get('/api/admin/theme-backfill', async (request) => {
    const q = request.query as { year?: string };
    const y = /^\d{4}$/.test(q.year ?? '') ? Number(q.year) : new Date(Date.now() + 4 * 3_600_000).getUTCFullYear();
    const from = `${y}-01-01`, to = `${y + 1}-01-01`;
    const [live, qb, saved] = await Promise.all([
      pool.query(
        `SELECT 'app:' || e.id AS sale_key, to_char(e.event_date,'YYYY-MM-DD') d, c.name, c.phone,
                e.celebration_type product,
                COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom theme' ELSE '' END) current_theme
           FROM events e JOIN customers c ON c.id = e.customer_id
           LEFT JOIN themes th ON th.id = e.theme_id
          WHERE e.phase <> 'Cancelled' AND e.source IS DISTINCT FROM 'quickbooks_import'
            AND e.event_date >= $1 AND e.event_date < $2`,
        [from, to],
      ),
      pool.query(
        `SELECT 'qb:' || ho.doc_number AS sale_key, to_char(min(ho.txn_date),'YYYY-MM-DD') d,
                max(ho.customer_name) name, max(hc.phone) phone,
                string_agg(DISTINCT NULLIF(btrim(ho.product),''), ', ') product, '' current_theme
           FROM historical_orders ho
           LEFT JOIN (
             SELECT DISTINCT ON (lower(btrim(full_name))) lower(btrim(full_name)) k, phone
               FROM historical_customers ORDER BY lower(btrim(full_name)), (phone IS NOT NULL) DESC, id
           ) hc ON hc.k = lower(btrim(ho.customer_name))
          WHERE ho.txn_date >= $1 AND ho.txn_date < $2 AND COALESCE(ho.txn_type,'') <> 'Payment'
            AND ho.doc_number IS NOT NULL
          GROUP BY ho.doc_number`,
        [from, to],
      ),
      pool.query(`SELECT sale_key, theme FROM sale_themes`),
    ]);
    const savedMap = new Map<string, string>((saved.rows as any[]).map((r) => [r.sale_key, r.theme]));
    // Staff need the customer's phone here — the theme-fill task means calling the
    // customer to ask which theme they had, so the number stays visible.
    const rows = [...live.rows, ...qb.rows]
      .map((r: any) => ({
        saleKey: r.sale_key, date: r.d, customer: r.name ?? '', phone: r.phone ?? '',
        product: r.product ?? '', currentTheme: r.current_theme ?? '', savedTheme: savedMap.get(r.sale_key) ?? '',
        source: String(r.sale_key).startsWith('qb:') ? 'quickbooks' : 'app',
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.customer).localeCompare(String(b.customer)));
    const filled = rows.filter((r) => r.savedTheme || r.currentTheme).length;
    return { year: y, total: rows.length, filled, rows };
  });

  app.post('/api/admin/theme-backfill', async (request, reply) => {
    const schema = z.object({ saleKey: z.string().min(1).max(200), theme: z.string().trim().max(120) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { saleKey, theme } = parsed.data;
    const by = String((request as any).staff?.name ?? 'staff');
    if (!theme) {
      await pool.query(`DELETE FROM sale_themes WHERE sale_key = $1`, [saleKey]);
      return { ok: true, theme: '' };
    }
    await pool.query(
      `INSERT INTO sale_themes (sale_key, theme, updated_by) VALUES ($1,$2,$3)
       ON CONFLICT (sale_key) DO UPDATE SET theme = EXCLUDED.theme, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [saleKey, theme, by],
    );
    return { ok: true, theme };
  });

  /* ---------------------------- Discount codes ---------------------------- */
  // Self-serve promo codes the owner/manager creates and manages. Only the
  // public marketing codes live here (customer_id IS NULL); personal vouchers
  // and staff referral codes are minted elsewhere and never hand-edited.

  app.get('/api/admin/promo-codes', async () => {
    const { rows } = await pool.query(
      `SELECT code, kind, value, min_spend_fils, max_uses, uses, active, campaign,
              to_char(expires_at, 'YYYY-MM-DD') AS expires_on,
              to_char(created_at, 'YYYY-MM-DD') AS created_on
         FROM promo_codes
        WHERE customer_id IS NULL
        ORDER BY active DESC, created_at DESC`,
    );
    return {
      codes: rows.map((r) => ({
        code: r.code,
        kind: r.kind,
        value: Number(r.value),
        minSpendFils: Number(r.min_spend_fils),
        maxUses: r.max_uses == null ? null : Number(r.max_uses),
        uses: Number(r.uses),
        active: r.active,
        campaign: r.campaign,
        expiresOn: r.expires_on,
        createdOn: r.created_on,
      })),
    };
  });

  app.post('/api/admin/promo-codes', async (request, reply) => {
    const schema = z
      .object({
        code: z
          .string()
          .trim()
          .min(3)
          .max(24)
          .regex(/^[A-Za-z0-9]+$/, 'Letters and numbers only.'),
        kind: z.enum(['percent', 'fixed']),
        // percent: 1–100; fixed: whole AED (converted to fils below). The 100k
        // AED ceiling keeps value*100 well inside INT4 so a stray big number is a
        // clean 400, not a Postgres overflow 500.
        value: z.number().int().positive().max(100_000),
        minSpendAed: z.number().int().min(0).max(1_000_000).default(0),
        maxUses: z.number().int().positive().max(1_000_000).nullable().optional(),
        expiresOn: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
      })
      .refine((d) => (d.kind === 'percent' ? d.value >= 1 && d.value <= 100 : d.value >= 1), {
        message: 'Percent must be 1–100; a fixed amount must be at least AED 1.',
        path: ['value'],
      });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const code = d.code.toUpperCase();
    // A fixed code stores its value in fils; a percent code stores the percent.
    const value = d.kind === 'fixed' ? d.value * 100 : d.value;
    const minSpendFils = d.minSpendAed * 100;
    // An expiry date means "usable through that whole day" → end of day Dubai (UTC+4).
    const expiresAt = d.expiresOn ? `${d.expiresOn}T23:59:59+04:00` : null;
    // A past expiry would create a dead code that can never be redeemed — reject it
    // with a clear message instead of silently storing a useless code.
    if (expiresAt && new Date(expiresAt).getTime() < Date.now()) {
      return reply.status(400).send({ error: 'invalid_request', message: 'The expiry date is in the past.' });
    }
    const { rows } = await pool.query(
      `INSERT INTO promo_codes (code, kind, value, min_spend_fils, max_uses, expires_at, campaign, active)
       VALUES ($1,$2,$3,$4,$5,$6,'dashboard',TRUE)
       ON CONFLICT (code) DO NOTHING
       RETURNING code`,
      [code, d.kind, value, minSpendFils, d.maxUses ?? null, expiresAt],
    );
    if (!rows[0]) {
      return reply.status(409).send({ error: 'code_exists', message: 'That code already exists.' });
    }
    return reply.status(201).send({ ok: true, code });
  });

  /** Enable or disable a code. Disabling keeps the audit trail; we never delete. */
  app.patch('/api/admin/promo-codes/:code', async (request, reply) => {
    const code = String((request.params as { code: string }).code).toUpperCase();
    const schema = z.object({ active: z.boolean() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      `UPDATE promo_codes SET active = $2 WHERE code = $1 AND customer_id IS NULL RETURNING code`,
      [code, parsed.data.active],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found', message: 'No such code.' });
    return { ok: true, code, active: parsed.data.active };
  });

  /* ------------------------- Personal focus tasks ------------------------- */
  // The owner's (or a manager's) own daily to-do — kept deliberately short so she
  // works to a handful of priorities a day. Every query is scoped to the caller's
  // member_id, so no one ever sees or edits another person's list.

  /**
   * The signed-in member's id. A session/token login already carries it; the
   * master-token Owner does not (she resolves to { role:'owner' } with no id), so
   * fall back to the owner's real team_members row — that keeps her focus list
   * stable whether she logs in with the master token or email/password.
   *
   * The fallback is used ONLY when exactly one active owner row exists. With more
   * than one owner we can't tell which is the master-token holder, so we return
   * null rather than risk attributing (and exposing) another owner's private list
   * — those owners simply log in with email/password to reach their own list.
   */
  const focusMemberId = async (request: any): Promise<string | null> => {
    if (request.staff?.id) return request.staff.id;
    if (request.staff?.role === 'owner') {
      const { rows } = await pool.query(
        `SELECT id FROM team_members WHERE access_level = 'owner' AND active`,
      );
      return rows.length === 1 ? rows[0].id : null;
    }
    return null;
  };

  app.get('/api/admin/focus', async (request) => {
    const memberId = await focusMemberId(request);
    if (!memberId) return { tasks: [], doneToday: 0 };
    // Open tasks in priority order, plus a count of what was ticked off TODAY
    // (Dubai) — the little "3 done ✓" sense of progress the home shows.
    const [openRes, doneRes] = await Promise.all([
      pool.query(
        `SELECT id, title, sort_order
           FROM focus_tasks
          WHERE member_id = $1 AND NOT done
          ORDER BY sort_order ASC, created_at ASC`,
        [memberId],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS n
           FROM focus_tasks
          WHERE member_id = $1 AND done
            AND (done_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date`,
        [memberId],
      ),
    ]);
    return {
      tasks: openRes.rows.map((r) => ({ id: Number(r.id), title: r.title, done: false, sortOrder: Number(r.sort_order) })),
      doneToday: Number(doneRes.rows[0].n),
    };
  });

  app.post('/api/admin/focus', async (request, reply) => {
    const memberId = await focusMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member', message: 'Your account has no team profile.' });
    const schema = z.object({ title: z.string().trim().min(1).max(200) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    // New task goes to the bottom of the open list.
    const { rows } = await pool.query(
      `INSERT INTO focus_tasks (member_id, title, sort_order)
       VALUES ($1, $2, COALESCE((SELECT MAX(sort_order) + 1 FROM focus_tasks WHERE member_id = $1 AND NOT done), 0))
       RETURNING id, title, done, sort_order`,
      [memberId, parsed.data.title],
    );
    return reply.status(201).send({ id: Number(rows[0].id), title: rows[0].title, done: rows[0].done, sortOrder: Number(rows[0].sort_order) });
  });

  app.patch('/api/admin/focus/:id', async (request, reply) => {
    const memberId = await focusMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member' });
    const id = Number((request.params as { id: string }).id);
    const schema = z.object({ done: z.boolean().optional(), title: z.string().trim().min(1).max(200).optional() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success || (parsed.data.done === undefined && parsed.data.title === undefined)) {
      return reply.status(400).send({ error: 'invalid_request' });
    }
    const d = parsed.data;
    const { rows } = await pool.query(
      `UPDATE focus_tasks
          SET title   = COALESCE($3, title),
              done    = COALESCE($4, done),
              done_at = CASE WHEN $4 IS NULL THEN done_at
                             WHEN $4 THEN now() ELSE NULL END
        WHERE id = $1 AND member_id = $2
        RETURNING id, title, done, link_key`,
      [id, memberId, d.title ?? null, d.done ?? null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // A paired task (same link_key, e.g. a marketing job for owner + Marsha):
    // completing/uncompleting one mirrors to the others so it clears for both.
    if (d.done !== undefined && rows[0].link_key) {
      await pool.query(
        `UPDATE focus_tasks
            SET done = $2, done_at = CASE WHEN $2 THEN now() ELSE NULL END
          WHERE link_key = $1 AND id <> $3`,
        [rows[0].link_key, d.done, id],
      ).catch(() => {});
    }
    return { id: Number(rows[0].id), title: rows[0].title, done: rows[0].done };
  });

  app.delete('/api/admin/focus/:id', async (request, reply) => {
    const memberId = await focusMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member' });
    const id = Number((request.params as { id: string }).id);
    await pool.query(`DELETE FROM focus_tasks WHERE id = $1 AND member_id = $2`, [id, memberId]);
    return { ok: true };
  });

  /** Reorder the open list by priority — ids in the desired order (own tasks only). */
  app.post('/api/admin/focus/reorder', async (request, reply) => {
    const memberId = await focusMemberId(request);
    if (!memberId) return reply.status(400).send({ error: 'no_member' });
    const schema = z.object({ ids: z.array(z.number().int()).max(100) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    // One statement: position each id by its index in the array; the member_id
    // guard means a foreign id in the list simply matches nothing.
    await pool.query(
      `UPDATE focus_tasks AS f
          SET sort_order = v.ord
         FROM (SELECT * FROM unnest($2::bigint[]) WITH ORDINALITY AS t(id, ord)) AS v
        WHERE f.id = v.id AND f.member_id = $1`,
      [memberId, parsed.data.ids],
    );
    return { ok: true };
  });

  /** Sign a direct-to-Cloudinary upload for a staff-side image. */
  app.post('/api/admin/uploads/sign', async (request, reply) => {
    if (!uploadsEnabled()) {
      return reply.status(409).send({
        error: 'uploads_disabled',
        message: 'Set CLOUDINARY_URL in the server environment to enable image uploads.',
      });
    }
    const schema = z.object({ folder: z.enum(['receipts', 'themes', 'designs', 'setup-photos', 'reference', 'event-photos']).default('receipts') });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return signUpload(`eventana/${parsed.data.folder}` as const);
  });

  /* ------------------------- consumables inventory ------------------------ */

  app.get('/api/admin/consumables', async () => {
    const { rows } = await pool.query(
      `SELECT *, (on_hand <= reorder_level) AS low_stock
         FROM consumables ORDER BY category, name`,
    );
    return rows;
  });

  app.post('/api/admin/consumables', async (request, reply) => {
    const schema = z.object({
      id: z.string().trim().min(1).optional(),
      name: z.string().trim().min(1).max(120),
      category: z.string().trim().max(40).default('general'),
      unit: z.string().trim().max(20).default('pcs'),
      onHand: z.number().int().min(0).default(0),
      reorderLevel: z.number().int().min(0).default(0),
      perGuest: z.boolean().default(false),
      perEventQty: z.number().int().min(0).default(0),
      supplier: z.string().trim().max(120).optional(),
      active: z.boolean().default(true),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request', details: p.error.flatten() });
    const d = p.data;
    const id = d.id ?? `CON-${Date.now().toString(36).toUpperCase()}`;
    const { rows } = await pool.query(
      `INSERT INTO consumables (id, name, category, unit, on_hand, reorder_level, per_guest, per_event_qty, supplier, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         name=EXCLUDED.name, category=EXCLUDED.category, unit=EXCLUDED.unit,
         reorder_level=EXCLUDED.reorder_level, per_guest=EXCLUDED.per_guest,
         per_event_qty=EXCLUDED.per_event_qty, supplier=EXCLUDED.supplier, active=EXCLUDED.active
       RETURNING *`,
      [id, d.name, d.category, d.unit, d.onHand, d.reorderLevel, d.perGuest, d.perEventQty, d.supplier ?? null, d.active],
    );
    return rows[0];
  });

  // Restock (positive delta) or manual draw-down (negative); records the
  // movement and updates on-hand stock.
  app.post('/api/admin/consumables/:id/adjust', async (request, reply) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      delta: z.number().int(),
      reason: z.string().max(40).optional(),
      eventId: z.string().optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    return withTransaction(async (db) => {
      const { rows } = await db.query(
        `UPDATE consumables SET on_hand = GREATEST(0, on_hand + $2) WHERE id = $1 RETURNING *`,
        [id, p.data.delta],
      );
      if (!rows[0]) {
        reply.status(404).send({ error: 'not_found' });
        return;
      }
      await db.query(
        `INSERT INTO consumable_usage (consumable_id, event_id, quantity, reason)
         VALUES ($1,$2,$3,$4)`,
        [id, p.data.eventId ?? null, -p.data.delta, p.data.reason ?? (p.data.delta >= 0 ? 'restock' : 'manual')],
      );
      return rows[0];
    });
  });

  /* --------------------------- missing items ----------------------------- */

  app.get('/api/admin/missing-items', async () => {
    // Resolve the free-text supplier name to its directory record so the card can
    // show WHERE to buy and WHO to call — the "know the supplier + location" bit.
    const { rows } = await pool.query(
      `SELECT m.*,
              s.id       AS supplier_id,
              s.phone    AS supplier_phone,
              s.email    AS supplier_email,
              s.location AS supplier_location
         FROM missing_items m
         LEFT JOIN LATERAL (
           SELECT id, phone, email, location FROM suppliers
            WHERE active AND m.supplier IS NOT NULL AND lower(name) = lower(btrim(m.supplier))
            LIMIT 1
         ) s ON true
        ORDER BY (m.status = 'requested') DESC, m.created_at DESC LIMIT 200`,
    );
    return rows;
  });

  app.post('/api/admin/missing-items', async (request, reply) => {
    const schema = z.object({
      item: z.string().trim().min(1).max(120),
      quantity: z.number().int().min(1).default(1),
      eventId: z.string().optional(),
      supplier: z.string().max(120).optional(),
      note: z.string().max(300).optional(),
      reportedBy: z.string().max(80).optional(),
      photoUrl: z.string().url().max(500).optional(),
      assignTo: z.string().optional(),
      location: z.string().max(120).optional(),
    });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request', details: p.error.flatten() });
    const d = p.data;
    const staff = (request as any).staff as { name?: string; role?: string };
    const by = d.reportedBy ?? staff?.name ?? 'staff';
    // Optionally assign at report time (owner/manager only, mirroring the /assign
    // route). Anyone can report; only a manager/owner may hand it to someone.
    let assignId: string | null = null;
    let assignName: string | null = null;
    if (d.assignTo && (staff?.role === 'owner' || staff?.role === 'manager')) {
      const m = await pool.query(`SELECT name FROM team_members WHERE id = $1 AND active`, [d.assignTo]);
      if (m.rows[0]) { assignId = d.assignTo; assignName = m.rows[0].name; }
    }
    // Auto-assign to the buyer when nobody was picked — an active driver (they run
    // the shopping trips), so a missing item always has an owner to sort it out.
    // Data-driven (access_level), not a hard-coded name; the owner can reassign.
    if (!assignId) {
      const { BUYER_SQL } = await import('../domain/buyer.js');
      const drv = await pool.query(BUYER_SQL);
      if (drv.rows[0]) { assignId = drv.rows[0].id; assignName = drv.rows[0].name; }
    }
    const { rows } = await pool.query(
      `INSERT INTO missing_items (item, quantity, event_id, supplier, note, reported_by, photo_url, assigned_to, assigned_name, location)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [d.item, d.quantity, d.eventId ?? null, d.supplier ?? null, d.note ?? null, by, d.photoUrl ?? null, assignId, assignName, d.location ?? null],
    );
    // If assigned at creation, tell the assignee it's theirs.
    if (assignId) void import('../domain/staffRelay.js').then(({ notifyMissingAssigned }) => notifyMissingAssigned(assignId!, [String(rows[0].id)])).catch(() => {});
    // Surface to owner/manager: bell feed + best-effort push (who + what).
    await pool.query(
      `INSERT INTO notifications (channel, template, scheduled_for, payload)
       VALUES ('push','missing_item_reported', now(), $1)`,
      [JSON.stringify({ id: rows[0].id, item: d.item, quantity: d.quantity, by })],
    ).catch(() => {});
    void (async () => {
      const owners = await pool.query(`SELECT id, name, access_level FROM team_members WHERE access_level IN ('owner','manager') AND active`).catch(() => ({ rows: [] as any[] }));
      void owners; // owner, 29 Nov: only the person buying it is told (Sheikha asks if it's really theirs)
    })();
    return rows[0];
  });

  // Contact the supplier for a missing item — owner/manager OR the person it's
  // assigned to (the buyer). Emails the supplier the order (once, on first
  // contact) and returns a ready-to-send WhatsApp link, so "order it from the
  // supplier" is one tap.
  app.post('/api/admin/missing-items/:id/contact-supplier', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { rows } = await pool.query(
      `SELECT m.item, m.quantity, m.supplier, m.status, m.assigned_to,
              s.name AS supplier_name, s.phone AS supplier_phone, s.email AS supplier_email
         FROM missing_items m
         LEFT JOIN LATERAL (
           SELECT name, phone, email FROM suppliers
            WHERE active AND m.supplier IS NOT NULL AND lower(name) = lower(btrim(m.supplier)) LIMIT 1
         ) s ON true
        WHERE m.id = $1`,
      [id],
    );
    const it = rows[0];
    if (!it) return reply.status(404).send({ error: 'not_found' });
    // Owner/manager, or the buyer this item is assigned to (mirrors the status route).
    const staff = (request as any).staff as { id?: string; role?: string };
    const isManager = staff?.role === 'owner' || staff?.role === 'manager';
    const isAssignee = it.assigned_to && String(it.assigned_to) === String(staff?.id ?? '');
    if (!isManager && !isAssignee) return reply.status(403).send({ error: 'forbidden' });

    const supplierName = it.supplier_name ?? it.supplier ?? null;
    if (!it.supplier_phone && !it.supplier_email) {
      return { ok: false, reason: 'no_supplier_contact', supplierName };
    }
    const msg = `Hello${supplierName ? ' ' + supplierName : ''}, this is Eventana Events. We'd like to order: ${it.item} ×${it.quantity}. Could you please confirm availability, price and when it'll be ready? Thank you! 🙏`;
    // Email the supplier only on the FIRST contact (status still 'requested'), so
    // re-opening WhatsApp later doesn't re-email them.
    let emailSent = false;
    if (it.supplier_email && it.status === 'requested' && emailEnabled()) {
      const res = await sendEmail({
        to: it.supplier_email,
        subject: `Eventana order request — ${it.item} ×${it.quantity}`,
        html: `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:520px;margin:0 auto;padding:22px;color:#3A2A33">
          <div style="font-size:20px;font-weight:800;color:#D6317F">Eventana Events</div>
          <p style="font-size:15px;line-height:1.6;margin:12px 0">${msg}</p>
          <p style="font-size:12.5px;color:#8b6c7a">Thank you — the Eventana team.</p>
        </div>`,
      }).catch(() => ({ ok: false }));
      emailSent = !!(res as { ok?: boolean }).ok;
    }
    const digits = String(it.supplier_phone ?? '').replace(/\D+/g, '');
    const waLink = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : null;
    // Move it forward to 'ordered' now that we've reached out (once), and log it
    // to the team feed for consistency with the manual "Ordered" action.
    const moved = await pool.query(`UPDATE missing_items SET status = 'ordered', actioned_at = now() WHERE id = $1 AND status = 'requested' RETURNING id`, [id]).catch(() => ({ rowCount: 0 }));
    if (moved.rowCount) {
      await pool.query(
        `INSERT INTO notifications (channel, template, scheduled_for, payload)
         VALUES ('push','missing_item_action', now(), $1)`,
        [JSON.stringify({ id: Number(id), item: it.item, status: 'ordered', by: staff?.role === 'driver' ? 'buyer' : (staff?.role ?? 'staff') })],
      ).catch(() => {});
    }
    return { ok: true, emailSent, waLink, supplierName, waOnly: !it.supplier_email };
  });

  // Assign (or unassign) a missing item to a team member — owner/manager only.
  // The assignee then gets the same action buttons on that item.
  app.patch('/api/admin/missing-items/:id/assign', async (request, reply) => {
    const role = (request as any).staff?.role;
    if (role !== 'owner' && role !== 'manager') return reply.status(403).send({ error: 'forbidden' });
    const { id } = request.params as { id: string };
    const schema = z.object({ memberId: z.string().nullable() });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    let name: string | null = null;
    if (p.data.memberId) {
      const m = await pool.query(`SELECT name FROM team_members WHERE id = $1 AND active`, [p.data.memberId]);
      if (!m.rows[0]) return reply.status(404).send({ error: 'member_not_found' });
      name = m.rows[0].name;
    }
    const { rows } = await pool.query(
      `UPDATE missing_items SET assigned_to = $2, assigned_name = $3 WHERE id = $1 RETURNING *`,
      [id, p.data.memberId, name],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Tell the assignee they've been handed a to-buy item.
    if (p.data.memberId) {
      void import('../domain/staffRelay.js').then(({ notifyMissingAssigned }) => notifyMissingAssigned(String(p.data.memberId), [String(rows[0].id)])).catch(() => {});
    }
    return rows[0];
  });

  // Attach / replace / clear an optional photo on a missing item. Allowed for the
  // owner, a manager, or the person it's assigned to (same as acting on it).
  app.patch('/api/admin/missing-items/:id/photo', async (request, reply) => {
    const staff = (request as any).staff as { id?: string; role?: string };
    const role = staff?.role;
    const { id } = request.params as { id: string };
    const schema = z.object({ photoUrl: z.string().url().max(500).nullable() });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    if (role !== 'owner' && role !== 'manager') {
      const cur = await pool.query(`SELECT assigned_to FROM missing_items WHERE id = $1`, [id]);
      if (!cur.rows[0]) return reply.status(404).send({ error: 'not_found' });
      if (!staff?.id || String(cur.rows[0].assigned_to ?? '') !== String(staff.id)) {
        return reply.status(403).send({ error: 'forbidden' });
      }
    }
    const { rows } = await pool.query(
      `UPDATE missing_items SET photo_url = $2 WHERE id = $1 RETURNING *`,
      [id, p.data.photoUrl],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    return rows[0];
  });

  app.patch('/api/admin/missing-items/:id', async (request, reply) => {
    const staff = (request as any).staff as { id?: string; name?: string; role?: string };
    const role = staff?.role;
    const { id } = request.params as { id: string };
    // 'rejected' = not actually missing (it's available / a false report); the
    // owner writes a short note saying so, kept on the item so everyone sees why.
    const schema = z.object({ status: z.enum(['requested', 'ordered', 'received', 'cancelled', 'rejected']), note: z.string().max(300).optional() });
    const p = schema.safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    // Owner/manager can act on any item; anyone else only on an item assigned to them.
    if (role !== 'owner' && role !== 'manager') {
      const cur = await pool.query(`SELECT assigned_to FROM missing_items WHERE id = $1`, [id]);
      if (!cur.rows[0]) return reply.status(404).send({ error: 'not_found' });
      if (!staff?.id || String(cur.rows[0].assigned_to ?? '') !== String(staff.id)) {
        return reply.status(403).send({ error: 'forbidden', message: 'Only the owner, a manager, or the person it is assigned to can update this.' });
      }
    }
    const { rows } = await pool.query(
      `UPDATE missing_items SET status = $2, actioned_at = now(), note = COALESCE($3, note) WHERE id = $1 RETURNING *`,
      [id, p.data.status, p.data.note?.trim() || null],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    // Close the loop: record the action so the team sees it was handled.
    const by = String((request as any).staff?.name ?? 'manager');
    await pool.query(
      `INSERT INTO notifications (channel, template, scheduled_for, payload)
       VALUES ('push','missing_item_action', now(), $1)`,
      [JSON.stringify({ id: rows[0].id, item: rows[0].item, status: p.data.status, by })],
    ).catch(() => {});
    logAudit({ actor: by, role, action: 'missing_item_action', target: String(id), detail: { status: p.data.status } });
    return rows[0];
  });

  /**
   * Tabby webhook health + one-click re-registration (owner only).
   *
   * Tabby verifies webhooks by echoing back the STATIC secret we registered in
   * the `X-Eventana-Signature` header — it does not HMAC the body. When the
   * secret Tabby holds drifts from our `TABBY_WEBHOOK_SECRET`, every delivery is
   * rejected 401 and orders only confirm ~10 min later via the polling sweep.
   * Re-registering makes Tabby store (and echo) our current secret, so live
   * webhooks match again and bookings confirm instantly.
   */
  app.get('/api/admin/payments/tabby/webhook-status', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const cfg = config.providers.tabby;
    return {
      mode: cfg.mode,
      secretConfigured: Boolean(cfg.webhookSecret),
      secretLength: cfg.webhookSecret ? cfg.webhookSecret.length : 0,
      webhookUrl: `${config.publicApiUrl}/api/webhooks/tabby`,
      canRegister: cfg.mode === 'live' || cfg.mode === 'sandbox',
    };
  });

  app.post('/api/admin/payments/tabby/register-webhook', async (request, reply) => {
    if ((request as any).staff?.role !== 'owner') return reply.status(403).send({ error: 'forbidden' });
    const cfg = config.providers.tabby;
    if (!cfg.webhookSecret) return reply.status(409).send({ error: 'no_secret', message: 'Set TABBY_WEBHOOK_SECRET first.' });
    const provider = getProvider('tabby');
    if (!(provider instanceof TabbyProvider)) {
      return reply.status(409).send({ error: 'not_live', message: 'Tabby is not connected with real keys in this environment.' });
    }
    const url = `${config.publicApiUrl}/api/webhooks/tabby`;
    const isTest = cfg.mode !== 'live';
    try {
      const result: any = await provider.registerWebhook(url, isTest);
      // Tabby's response echoes the header value (our secret): return only the id.
      return { ok: true, url, isTest, id: result?.id ?? null };
    } catch (err) {
      return reply.status(502).send({ error: 'register_failed', message: (err as Error).message });
    }
  });

  // The manual refund now delegates to refundOrderMoney, so these payment
  // primitives are no longer referenced directly here. Kept imported (other
  // refactors may reuse them); voided so an unused-locals build stays green.
  void recordPaymentEvent; void applyPaymentStatus; void orderStatusFor;
}
