/**
 * Email marketing: audience selection, campaign sending, scheduled sweep and
 * unsubscribe tokens. Sending goes through the Resend adapter, which is a
 * no-op until a key is configured.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { emailEnabled, renderCampaignHtml, sendEmail } from '../integrations/email.js';
import { corporateAudienceWhere, inCorpSendWindow } from './corporateOutreach.js';

/** Customer marketing emails go out only 16:00–22:30 Dubai time (UTC+4, no DST). */
export function inCustomerSendWindow(now: Date = new Date()): boolean {
  const dubai = new Date(now.getTime() + 4 * 3600 * 1000);
  const mins = dubai.getUTCHours() * 60 + dubai.getUTCMinutes();
  return mins >= 16 * 60 && mins <= 22 * 60 + 30;
}

export type Audience = 'all' | 'past_customers' | 'no_recent_booking' | 'anniversary';

/** Deterministic, verifiable unsubscribe token — no extra column needed.
 *  Accepts string OR numeric ids (company ids are integers): a number passed
 *  straight to hmac.update() throws "data must be string/Buffer… number", which
 *  crashed every company campaign — so coerce to string here. */
export function unsubToken(customerId: string | number): string {
  return createHmac('sha256', config.staffToken).update(String(customerId)).digest('hex').slice(0, 24);
}
export function verifyUnsub(customerId: string | number, token: string): boolean {
  const expected = unsubToken(customerId);
  // Length-guard first (timingSafeEqual throws on unequal-length buffers), then
  // compare in constant time so a forged token can't be refined byte-by-byte.
  if (token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

/** WHERE clause selecting an opted-in audience. */
function audienceWhere(audience: Audience): string {
  const base = `c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = FALSE`;
  if (audience === 'past_customers') {
    return `${base} AND EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.kind = 'booking')`;
  }
  if (audience === 'no_recent_booking') {
    return `${base} AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.created_at > now() - interval '90 days')`;
  }
  if (audience === 'anniversary') {
    // Customers whose confirmed event was ~11–12 months ago — their yearly
    // re-book window is now, so a timely, relevant offer makes sense.
    return `${base} AND EXISTS (
      SELECT 1 FROM events e
       WHERE e.customer_id = c.id AND e.phase <> 'Cancelled'
         AND e.event_date >= (current_date - interval '12 months')
         AND e.event_date <  (current_date - interval '11 months'))`;
  }
  return base;
}

export async function audienceCounts(): Promise<Record<Audience, number> & { optedOut: number }> {
  const q = async (a: Audience) => {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*)::int AS n FROM customers c WHERE ${audienceWhere(a)}`,
    );
    return Number(rows[0].n);
  };
  const [all, past, none, anniversary, optedOut] = await Promise.all([
    q('all'),
    q('past_customers'),
    q('no_recent_booking'),
    q('anniversary'),
    pool
      .query<{ n: string }>(`SELECT count(*)::int AS n FROM customers WHERE email_opt_out = TRUE`)
      .then((r) => Number(r.rows[0].n)),
  ]);
  return { all, past_customers: past, no_recent_booking: none, anniversary, optedOut };
}

/**
 * Sends a campaign to its audience now. Marks it sending → sent (partial
 * counts kept). Caller must ensure email is configured.
 */
/** Parse a "custom:a@b.com, c@d.com" audience into a de-duplicated recipient
 *  list of manually-entered addresses. Invalid entries are dropped. */
export function customRecipients(audience: string): Array<{ id: string; email: string; name: string }> {
  if (!String(audience || '').startsWith('custom:')) return [];
  const raw = String(audience).slice('custom:'.length);
  const seen = new Set<string>();
  const out: Array<{ id: string; email: string; name: string }> = [];
  // One recipient per line/semicolon, as "Name <email>" or plain "email"; a line
  // without a "<...>" may still be a comma-separated list of plain emails.
  const chunks = raw.split(/[\n;]+/).flatMap((line) => (line.includes('<') ? [line] : line.split(',')));
  for (const seg of chunks) {
    const m = seg.match(/[^\s<>,;]+@[^\s<>,;]+\.[^\s<>,;]+/);
    if (!m) continue;
    const email = m[0].toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    const name = seg.replace(m[0], '').replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim();
    out.push({ id: email, email, name });
  }
  return out;
}

/**
 * A campaign send runs IN-PROCESS (the loop in sendCampaign). A deploy or crash
 * kills it mid-flight, leaving the campaign stuck at status='sending' forever
 * (0 or partially sent) — it then shows as "in progress" and the Sent count looks
 * wrong. Called on boot: at startup no send can be running, so any 'sending' row
 * is orphaned → reset it to 'failed' so the owner can simply Retry it. (#27)
 */
export async function recoverStuckSends(): Promise<number> {
  // A row left 'sending' by a restart mid-send falls into two cases:
  //  • sent_count > 0 → it ALREADY emailed some/all recipients, so it really
  //    DID send. Mark it 'sent' (the per-recipient freq-cap stops a re-send on
  //    retry anyway). Previously these were demoted to 'failed' and dropped out
  //    of the "Sent" count — the owner saw e.g. "Sent 1" when 3 had gone out.
  //  • sent_count = 0 → nothing went out → 'failed' (retryable).
  const { rowCount } = await pool.query(
    `UPDATE email_campaigns
        SET status  = CASE WHEN sent_count > 0 THEN 'sent' ELSE 'failed' END,
            sent_at = CASE WHEN sent_count > 0 THEN COALESCE(sent_at, now()) ELSE sent_at END
      WHERE status = 'sending'`,
  ).catch(() => ({ rowCount: 0 }));
  if (rowCount) console.log(`[marketing] recovered ${rowCount} stuck 'sending' campaign(s) (partial→sent, none→failed)`);
  return rowCount ?? 0;
}

export async function sendCampaign(campaignId: number): Promise<{ recipients: number; sent: number; status?: string }> {
  // Atomic CLAIM: compare-and-set the status to 'sending' in a single statement,
  // and only from a sendable state ('approved'/'scheduled' — the retry route
  // resets 'failed'/'sending' back to 'approved' before calling us). Two
  // overlapping callers (scheduled sweep + owner clicking Send) can't both win —
  // exactly one claims the row; the other gets no row back and aborts, so the
  // whole audience is never emailed twice.
  const claim = await pool.query(
    `UPDATE email_campaigns SET status = 'sending'
      WHERE id = $1 AND status IN ('approved','scheduled')
      RETURNING *`,
    [campaignId],
  );
  const camp = claim.rows[0];
  if (!camp) {
    // We didn't claim it: it's missing, already sending/sent (another caller got
    // there first), or not approved. Report stored counts; never re-send.
    const { rows } = await pool.query(`SELECT * FROM email_campaigns WHERE id = $1`, [campaignId]);
    const existing = rows[0];
    if (!existing) throw new Error('campaign_not_found');
    if (existing.status === 'sending' || existing.status === 'sent') {
      return { recipients: existing.recipient_count, sent: existing.sent_count };
    }
    throw new Error('not_approved');
  }

  // A "custom:" audience is a manual list of email addresses the owner typed;
  // corporate (B2B) draws from corporate_leads; consumer draws from customers.
  const isCustom = String(camp.audience || '').startsWith('custom:');
  const isCorp = !isCustom && (String(camp.audience || '').startsWith('corp:') || camp.audience === 'corporate');
  let recips: Array<{ id: string; email: string; name: string }>;
  if (isCustom) {
    recips = customRecipients(String(camp.audience));
  } else if (isCorp) {
    // {{name}} = the company name (so the email greets the organisation).
    recips = (await pool.query<{ id: string; email: string; name: string }>(
      `SELECT id, email, name FROM corporate_leads WHERE ${corporateAudienceWhere(String(camp.audience))}`,
    )).rows;
  } else {
    recips = (await pool.query<{ id: string; email: string; name: string }>(
      `SELECT c.id, c.email, c.name FROM customers c WHERE ${audienceWhere(camp.audience as Audience)}`,
    )).rows;
  }

  // Deliverability guards: never send to a suppressed address (hard bounce /
  // spam complaint), and honour a frequency cap so we don't email the same
  // person again within EMAIL_FREQ_DAYS (default 7).
  const freqDays = Math.max(0, Number(process.env.EMAIL_FREQ_DAYS ?? 7) || 7);
  const emails = recips.map((r) => r.email.toLowerCase());
  const blocked = new Set<string>();
  if (emails.length) {
    const { rows: sup } = await pool.query<{ e: string }>(`SELECT lower(email) e FROM email_suppression WHERE lower(email) = ANY($1)`, [emails]);
    sup.forEach((x) => blocked.add(x.e));
    if (freqDays > 0) {
      const { rows: recent } = await pool.query<{ e: string }>(
        `SELECT DISTINCT lower(email) e FROM email_send_log WHERE lower(email) = ANY($1) AND sent_at > now() - ($2 || ' days')::interval`,
        [emails, String(freqDays)],
      );
      recent.forEach((x) => blocked.add(x.e));
    }
  }
  const finalRecips = recips.filter((r) => !blocked.has(r.email.toLowerCase()));

  await pool.query(`UPDATE email_campaigns SET status = 'sending', recipient_count = $2 WHERE id = $1`, [
    campaignId,
    finalRecips.length,
  ]);

  let sent = 0;
  for (const r of finalRecips) {
    const unsub = isCorp
      ? `${config.email.publicBaseUrl}/api/unsubscribe?k=corp&c=${encodeURIComponent(r.id)}&t=${unsubToken(r.id)}`
      : `${config.email.publicBaseUrl}/api/unsubscribe?c=${encodeURIComponent(r.id)}&t=${unsubToken(r.id)}`;
    // Light personalisation: {{name}} → the customer's first name (companies get the full name).
    const nameToken = isCorp ? (r.name || 'there') : (r.name || 'there').split(' ')[0];
    const personalised = camp.body_html.replace(/\{\{\s*name\s*\}\}/gi, nameToken);
    const html = renderCampaignHtml(personalised, unsub);
    // Bulk send: no manager BCC; a monitored Reply-To so replies reach us; tag
    // with the campaign id so opens/clicks/bounces attribute back to it.
    const res = await sendEmail({
      to: r.email, subject: camp.subject, html, skipMonitorBcc: true,
      replyTo: config.email.replyTo,
      tags: [{ name: 'campaign', value: String(campaignId) }],
    });
    if (res.ok) {
      sent++;
      await pool.query(`INSERT INTO email_send_log (campaign_id, email, kind) VALUES ($1,$2,$3)`,
        [campaignId, r.email.toLowerCase(), isCorp ? 'corporate' : 'customer']).catch(() => {});
      // B2B sequence: record the first contact so the 2-week auto follow-up can
      // chase companies that never reply. Only advances a brand-new lead.
      if (isCorp) {
        await pool.query(
          `UPDATE corporate_leads
              SET first_contacted_at = COALESCE(first_contacted_at, now()),
                  status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END,
                  updated_at = now()
            WHERE id = $1`,
          [r.id],
        ).catch(() => {});
      }
    }
    await new Promise((res) => setTimeout(res, 120));
  }
  // finalRecips empty = the frequency cap / suppression blocked the whole
  // audience (nobody was eligible) — that's NOT a successful send, so record it
  // as 'skipped' rather than falsely showing "Sent". sent>0 → sent; else failed.
  const finalStatus = finalRecips.length === 0 ? 'skipped' : sent > 0 ? 'sent' : 'failed';
  await pool.query(
    `UPDATE email_campaigns SET status = $2, sent_count = $3,
            sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END WHERE id = $1`,
    [campaignId, finalStatus, sent],
  );
  return { recipients: finalRecips.length, sent, status: finalStatus };
}

/**
 * Who WOULD receive a campaign to this audience right now — after suppression and
 * the frequency cap. Used by the dashboard "See recipients" preview.
 */
export async function campaignRecipients(audience: string): Promise<{ count: number; sample: Array<{ name: string; email: string }> }> {
  if (String(audience || '').startsWith('custom:')) {
    const list = customRecipients(String(audience));
    return { count: list.length, sample: list.slice(0, 50).map((r) => ({ name: r.name, email: r.email })) };
  }
  const isCorp = String(audience || '').startsWith('corp:') || audience === 'corporate';
  const { rows } = isCorp
    ? await pool.query<{ email: string; name: string }>(`SELECT email, name FROM corporate_leads WHERE ${corporateAudienceWhere(String(audience))}`)
    : await pool.query<{ email: string; name: string }>(`SELECT c.email, c.name FROM customers c WHERE ${audienceWhere(audience as Audience)}`);
  const emails = rows.map((r) => r.email.toLowerCase());
  const blocked = new Set<string>();
  if (emails.length) {
    const freqDays = Math.max(0, Number(process.env.EMAIL_FREQ_DAYS ?? 7) || 7);
    const { rows: sup } = await pool.query<{ e: string }>(`SELECT lower(email) e FROM email_suppression WHERE lower(email) = ANY($1)`, [emails]);
    sup.forEach((x) => blocked.add(x.e));
    if (freqDays > 0) {
      const { rows: recent } = await pool.query<{ e: string }>(
        `SELECT DISTINCT lower(email) e FROM email_send_log WHERE lower(email) = ANY($1) AND sent_at > now() - ($2 || ' days')::interval`,
        [emails, String(freqDays)],
      );
      recent.forEach((x) => blocked.add(x.e));
    }
  }
  const final = rows.filter((r) => !blocked.has(r.email.toLowerCase()));
  return { count: final.length, sample: final.slice(0, 50).map((r) => ({ name: r.name || '', email: r.email })) };
}

/**
 * Auto-continue the win-back campaign, one daily batch at a time, so the whole
 * audience is reached over a few days WITHOUT hitting the email provider's daily
 * send cap (which stopped the bulk blast after ~200). GATED by WINBACK_AUTO=send.
 * Sends at most WINBACK_AUTO_DAILY (default 120) un-sent codes, and only once per
 * ~20h (guarded by the most recent win-back send), so the 5-minute sweep can call
 * it freely. Stamps only on success, so a failed address simply waits for the
 * next day instead of being lost.
 */
export async function sweepWinbackCampaignAuto(): Promise<number> {
  if (!inCustomerSendWindow()) return 0;
  if (String(process.env.WINBACK_AUTO ?? '').toLowerCase() !== 'send') return 0;
  if (!emailEnabled()) return 0;
  // Already sent a batch in the last ~20h? Then hold until tomorrow.
  const recent = await pool.query(
    `SELECT 1 FROM promo_codes WHERE campaign = 'winback' AND last_reminded_at > now() - interval '20 hours' LIMIT 1`);
  if (recent.rowCount) return 0;

  const daily = Math.max(1, Math.min(400, Number(process.env.WINBACK_AUTO_DAILY ?? 120) || 120));
  const { sendWinbackEmail } = await import('./notify.js');
  const { rows } = await pool.query<{ id: string; name: string; email: string; code: string; expires_at: Date | null }>(
    `SELECT c.id, c.name, c.email, p.code, p.expires_at
       FROM promo_codes p JOIN customers c ON c.id = p.customer_id
      WHERE p.campaign = 'winback' AND p.active
        AND c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = FALSE
        AND NOT EXISTS (SELECT 1 FROM email_suppression es WHERE lower(es.email) = lower(c.email))
        AND (p.expires_at IS NULL OR p.expires_at > now())
        AND (p.max_uses IS NULL OR p.uses < p.max_uses)
        AND NOT EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.code = p.code)
        AND p.last_reminded_at IS NULL
      ORDER BY c.name LIMIT ${daily}`);
  if (!rows.length) return 0;
  let sent = 0;
  for (const r of rows) {
    const ok = await sendWinbackEmail({
      firstName: (r.name || '').split(' ')[0], email: r.email, code: r.code, expiresAt: r.expires_at, customerId: r.id,
    }).catch(() => false);
    if (ok) { await pool.query(`UPDATE promo_codes SET last_reminded_at = now() WHERE code = $1`, [r.code]); sent++; }
    await new Promise((res) => setTimeout(res, 120));
  }
  console.log(`[winback-auto] daily batch — sent ${sent}/${rows.length}`);
  return sent;
}

/**
 * Reminds customers about an unused personal reward (the 20%-off next-booking
 * voucher) every ~6 months until they use it or it expires. Runs from the same
 * periodic sweep; the 6-month WHERE clause keeps it from ever emailing twice in
 * a window, so it is safe to call as often as the sweep fires.
 */
export async function sweepVoucherReminders(): Promise<number> {
  if (!inCustomerSendWindow()) return 0;
  // Disabled at the owner's request (2026-09-08): the 20%-off voucher was an
  // older, separate reward and the business has standardised on the AED 600
  // win-back code, so this reminder was confusing. Re-enable with
  // VOUCHER_REMINDERS=send if the 20% reward is ever brought back.
  if (String(process.env.VOUCHER_REMINDERS ?? '').toLowerCase() !== 'send') return 0;
  if (!emailEnabled()) return 0;
  const { rows } = await pool.query<{
    code: string;
    value: number;
    expires_at: Date | null;
    id: string;
    email: string;
    name: string;
  }>(
    `SELECT p.code, p.value, p.expires_at, c.id, c.email, c.name
       FROM promo_codes p
       JOIN customers c ON c.id = p.customer_id
      WHERE p.auto_reminder AND p.active
        AND c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = FALSE
        AND NOT EXISTS (SELECT 1 FROM email_suppression es WHERE lower(es.email) = lower(c.email))
        AND (p.expires_at IS NULL OR p.expires_at > now())
        AND (p.max_uses IS NULL OR p.uses < p.max_uses)
        AND NOT EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.code = p.code)
        AND p.created_at <= now() - interval '6 months'
        AND (p.last_reminded_at IS NULL OR p.last_reminded_at <= now() - interval '6 months')
      ORDER BY p.created_at
      LIMIT 50`,
  );
  let sent = 0;
  for (const v of rows) {
    const unsub = `${config.email.publicBaseUrl}/api/unsubscribe?c=${encodeURIComponent(v.id)}&t=${unsubToken(v.id)}`;
    const expiry = v.expires_at
      ? new Date(v.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
      : null;
    const body = `
      <p style="font-size:18px;font-weight:800;margin:0 0 12px">You still have ${v.value}% off waiting 🎁</p>
      <p style="margin:0 0 14px">Hi ${v.name || 'there'}, your Eventana reward from a past party is ready to use on your next booking.</p>
      <div style="text-align:center;margin:18px 0">
        <div style="display:inline-block;border:2px dashed #E94F9C;border-radius:14px;padding:14px 26px">
          <div style="font-size:12px;color:#b3679a;font-weight:700;letter-spacing:.5px">YOUR CODE</div>
          <div style="font-size:24px;font-weight:800;color:#E94F9C;letter-spacing:1px">${v.code}</div>
        </div>
      </div>
      <p style="margin:0 0 6px">Enter it at checkout to take ${v.value}% off.${expiry ? ` Valid until <strong>${expiry}</strong>.` : ''}</p>
      <p style="margin:14px 0 0">See you soon,<br/>The Eventana Team 💕</p>`;
    const res = await sendEmail({
      to: v.email,
      subject: `Your ${v.value}% Eventana reward is waiting 🎁`,
      html: renderCampaignHtml(body, unsub),
      skipMonitorBcc: true, // bulk send — don't copy the manager per recipient
    });
    if (res.ok) sent++;
    // Stamp regardless of send outcome so a hard-bouncing address is not retried
    // every 5 minutes — it waits for the next 6-month window like everyone else.
    await pool.query(`UPDATE promo_codes SET last_reminded_at = now() WHERE code = $1`, [v.code]);
  }
  return sent;
}

/**
 * Win-back reminders: every ~2 weeks, re-send the AED 600 (+ free delivery)
 * win-back email to a customer who still hasn't used their code, until they use
 * it or it expires. Modelled on sweepVoucherReminders, but with the win-back
 * template and a fortnightly cadence. GATED by WINBACK_REMINDERS=send so it can
 * never fire before the owner turns it on (like abandoned-cart's CART_REMINDERS).
 * Safe to call as often as the sweep runs — the 14-day WHERE clause de-dupes.
 */
export async function sweepWinbackReminders(): Promise<number> {
  if (!inCustomerSendWindow()) return 0;
  if (String(process.env.WINBACK_REMINDERS ?? '').toLowerCase() !== 'send') return 0;
  if (!emailEnabled()) return 0;
  const { sendWinbackEmail } = await import('./notify.js');
  const { rows } = await pool.query<{
    code: string; expires_at: Date | null; id: string; email: string; name: string;
  }>(
    `SELECT p.code, p.expires_at, c.id, c.email, c.name
       FROM promo_codes p
       JOIN customers c ON c.id = p.customer_id
      WHERE p.campaign = 'winback' AND p.auto_reminder AND p.active
        AND c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = FALSE
        AND NOT EXISTS (SELECT 1 FROM email_suppression es WHERE lower(es.email) = lower(c.email))
        AND (p.expires_at IS NULL OR p.expires_at > now())
        AND (p.max_uses IS NULL OR p.uses < p.max_uses)
        AND NOT EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.code = p.code)
        AND p.last_reminded_at IS NOT NULL
        AND p.last_reminded_at <= now() - interval '14 days'
      ORDER BY p.last_reminded_at
      LIMIT 50`,
  );
  let sent = 0;
  for (const v of rows) {
    const ok = await sendWinbackEmail({
      firstName: (v.name || '').split(' ')[0],
      email: v.email,
      code: v.code,
      expiresAt: v.expires_at,
      customerId: v.id,
    }).catch(() => false);
    if (ok) sent++;
    // Stamp regardless so a hard-bouncing address waits for the next window.
    await pool.query(`UPDATE promo_codes SET last_reminded_at = now() WHERE code = $1`, [v.code]);
  }
  return sent;
}

/**
 * Post-event win-back: ~3 days after an event, email that customer their win-back
 * code (if they have one and it hasn't been sent yet). Sets last_reminded_at so
 * the fortnightly reminder takes over and no other path double-sends. GATED by
 * WINBACK_POSTEVENT=send. This is the ongoing flow for new bookings; the one-off
 * campaign task handles the existing backlog.
 */
export async function sweepPostEventWinback(): Promise<number> {
  if (!inCustomerSendWindow()) return 0;
  if (String(process.env.WINBACK_POSTEVENT ?? '').toLowerCase() !== 'send') return 0;
  if (!emailEnabled()) return 0;
  const { sendWinbackEmail } = await import('./notify.js');
  const { rows } = await pool.query<{
    code: string; expires_at: Date | null; email: string; name: string; id: string;
  }>(
    `SELECT DISTINCT ON (p.code) p.code, p.expires_at, c.email, c.name, c.id
       FROM events e
       JOIN customers c ON c.id = e.customer_id
       JOIN promo_codes p ON p.customer_id = c.id AND p.campaign = 'winback' AND p.active
      WHERE e.event_date >= (CURRENT_DATE - interval '4 days')
        AND e.event_date <= (CURRENT_DATE - interval '3 days')
        AND e.phase <> 'Cancelled'
        AND c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = FALSE
        AND NOT EXISTS (SELECT 1 FROM email_suppression es WHERE lower(es.email) = lower(c.email))
        AND (p.expires_at IS NULL OR p.expires_at > now())
        AND (p.max_uses IS NULL OR p.uses < p.max_uses)
        AND NOT EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.code = p.code)
        AND p.last_reminded_at IS NULL
      LIMIT 50`,
  );
  let sent = 0;
  for (const v of rows) {
    const ok = await sendWinbackEmail({
      firstName: (v.name || '').split(' ')[0], email: v.email, code: v.code, expiresAt: v.expires_at, customerId: v.id,
    }).catch(() => false);
    await pool.query(`UPDATE promo_codes SET last_reminded_at = now() WHERE code = $1`, [v.code]);
    if (ok) sent++;
  }
  return sent;
}


/**
 * Warm birthday greeting to a CUSTOMER on their real birthday (not the baby's
 * birthday from the order). Only fires for customers whose personal `birthday`
 * is on file — so it stays dormant until birthdays are collected. Auto-sent
 * (owner asked to just handle it), once per customer per year. Email only.
 */
export async function sweepCustomerBirthdays(): Promise<number> {
  if (!inCustomerSendWindow()) return 0;
  if (!emailEnabled()) return 0;
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT id, name, email FROM customers
      WHERE birthday IS NOT NULL
        -- Dubai calendar day (not UTC) so the greeting lands on the right day,
        -- matching the staff-birthday path.
        AND to_char(birthday,'MM-DD') = to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'MM-DD')
        AND email IS NOT NULL AND email <> '' AND email_opt_out = FALSE
        AND NOT EXISTS (SELECT 1 FROM email_suppression es WHERE lower(es.email) = lower(customers.email))
        AND (birthday_greeted_year IS NULL OR birthday_greeted_year < extract(year from (now() AT TIME ZONE 'Asia/Dubai')::date)::int)
      LIMIT 200`,
  );
  let sent = 0;
  for (const c of rows) {
    const first = (c.name || '').trim().split(/\s+/)[0] || '';
    const body = `
      <p style="font-size:20px;font-weight:800;margin:0 0 12px">كل عام وانتِ بخير ${first} 🎂🤍</p>
      <p style="margin:0 0 14px;font-size:15px">اليوم يومك، وحبينا نكون أول من يعايدك 🌸 من كل قلوبنا في ايفينتانا، نتمنى لك سنة مليانة فرح ولحظات حلوة تستاهلينها.</p>
      <p style="margin:0 0 14px;font-size:15px">وإذا في مناسبة قريبة تبين نزيّنها لك، احنا دايماً حاضرين نسوي لك يوم لا يُنسى 💕</p>
      <p style="margin:16px 0 0;font-size:15px">بكل الحب،<br/>فريق ايفينتانا 🎈</p>`;
    const unsub = `${config.email.publicBaseUrl}/api/unsubscribe?c=${encodeURIComponent(c.id)}&t=${unsubToken(c.id)}`;
    const res = await sendEmail({ to: c.email, subject: `كل عام وانتِ بخير ${first} 🎂`, html: renderCampaignHtml(body, unsub) });
    if (res.ok) {
      await pool.query(`UPDATE customers SET birthday_greeted_year = extract(year from (now() AT TIME ZONE 'Asia/Dubai')::date)::int WHERE id = $1`, [c.id]);
      sent++;
    }
    await new Promise((r) => setTimeout(r, 120)); // gentle pacing
  }
  if (sent) console.log(`[birthday] greeted ${sent} customer(s)`);
  return sent;
}

/** Sends any scheduled campaigns whose time has come. Called from the sweep. */
export async function sweepScheduledCampaigns(): Promise<number> {
  if (!emailEnabled()) return 0;
  const { rows } = await pool.query<{ id: number; audience: string }>(
    `SELECT id, audience FROM email_campaigns WHERE status = 'scheduled' AND scheduled_for <= now() ORDER BY scheduled_for LIMIT 20`,
  );
  let sent = 0;
  for (const r of rows) {
    // Corporate campaigns respect the B2B window (Mon–Fri 10–14); customer
    // campaigns the consumer window (16:00–22:30). Out of window → wait; it stays
    // 'scheduled' and a later sweep sends it once the window opens.
    const isCorp = String(r.audience || '').startsWith('corp:') || r.audience === 'corporate';
    // A scheduled COMPANY campaign must NOT auto-fire on its date — company sends
    // are owner-approved only (unless CORP_AUTOSEND is explicitly turned on). It
    // stays 'scheduled'; the owner sends it herself from the Marketing page.
    if (isCorp && String(process.env.CORP_AUTOSEND ?? 'off').toLowerCase() !== 'on') continue;
    if (isCorp ? !inCorpSendWindow() : !inCustomerSendWindow()) continue;
    const out = await sendCampaign(r.id).catch((e) => { console.error('[marketing] scheduled send failed', e); return { recipients: 0, sent: 0, status: 'failed' as string }; });
    if (out.sent > 0) { sent++; continue; } // count only campaigns that actually delivered
    if (out.status === 'failed') {
      // A scheduled blast FAILED — never let it fail silently; alert owner+Marsha
      // once (it's now 'failed', the sweep won't re-pick it, so no repeat spam).
      try {
        const { pushToOwner } = await import('../integrations/push.js');
        const targets = (await pool.query<{ id: string }>(
          `SELECT id FROM team_members WHERE active AND (lower(name) = 'marsha' OR access_level = 'owner')`,
        )).rows;
        for (const t of (false as boolean) ? targets : []) { // owner, 29 Nov: removed
          await pushToOwner('staff', t.id, '⚠️ A scheduled campaign failed to send',
            `A campaign didn't go out as scheduled. Open Marketing → Performance and tap Retry.`, {}).catch(() => {});
        }
      } catch { /* alert is best-effort */ }
    }
  }
  return sent;
}
