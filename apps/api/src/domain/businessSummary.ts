/**
 * Business summary for management (GET /api/team/business-summary?months=12).
 *
 * READ-ONLY: every statement here is a SELECT. Aggregates only — no customer
 * names, phones, emails, addresses or per-customer rows ever leave this module
 * (customer names are used inside one SQL filter to drop test/demo accounts,
 * exactly like the CEO dashboard, and are never selected out).
 *
 * Definitions follow the existing dashboards so the numbers agree:
 *  - Money in = the receipt_money_by_day view (schema.sql) by money_day =
 *    COALESCE(finance_receipts.booked_on, date), the owner's "money on the day it
 *    entered" rule used by /api/admin/finance and the CEO P&L. Refunds = the
 *    refunds ledger by the refund's Dubai date. Net revenue = money in − refunds.
 *  - Booking value = finance_receipts.total_fils (the receipt), NOT orders.total_fils.
 *    Manual bookings (staff receipts turned into events) get a synthetic order with
 *    orders.source = 'converted', which the CEO per-event revenue (evRevSub) drops
 *    on purpose — so those bookings show AED 0 in the CEO package/emirate tables.
 *    The receipt is the one place every booking's real value lives.
 *  - Expenses = every row of `expenses` (all sources, QuickBooks included) by
 *    spent_on — the same all-source basis as the CEO P&L and /api/admin/finance.
 *
 * Each section runs in its own try/catch: a failing query sets that section to
 * null and adds a note to `errors` instead of failing the whole route.
 */
import { pool } from '../db/pool.js';

type Q = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

const aed = (fils: unknown): number => Math.round(Number(fils ?? 0)) / 100;
const num = (v: unknown): number => Number(v ?? 0) || 0;

/** Dubai calendar month window: [from, to) covering the last `months` months incl. the current one. */
export function monthWindow(months: number, now = new Date()): { from: string; to: string; list: string[] } {
  const dubai = new Date(now.getTime() + 4 * 3600 * 1000); // Dubai is UTC+4, no DST
  const y = dubai.getUTCFullYear(), m = dubai.getUTCMonth();
  const list: string[] = [];
  for (let i = months - 1; i >= 0; i--) list.push(new Date(Date.UTC(y, m - i, 1)).toISOString().slice(0, 7));
  return { from: `${list[0]}-01`, to: new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 10), list };
}

// Same matchers the existing routes use (admin.ts ad-performance + CEO supplier list).
const AD_RE = `(advertis|marketing|meta|facebook|instagram|snapchat|tiktok|google ads|\\yads\\y)`;
const STAFF_RE = `(part.?time|salar|wage|payroll|staff|employe)`;

// A receipt's event: linked directly (receipts.event_id) or through its order.
const RECEIPT_EVENT = `LEFT JOIN LATERAL (
    SELECT e.id, e.emirate, e.package_id, e.phase, e.cancelled_at
      FROM events e
     WHERE e.id = r.event_id OR (r.order_id IS NOT NULL AND e.order_id = r.order_id)
     ORDER BY (e.id = r.event_id) DESC LIMIT 1) ev ON true`;

export async function buildBusinessSummary(monthsIn: number, db: Q = pool) {
  const months = Math.min(36, Math.max(1, Math.floor(monthsIn) || 12));
  const { from, to, list } = monthWindow(months);
  const P = [from, to];
  const errors: Array<{ section: string; error: string }> = [];
  const dataQuality: string[] = [];

  async function section<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
    try { return await fn(); } catch (err) {
      errors.push({ section: name, error: (err as Error).message?.slice(0, 300) ?? String(err) });
      return null;
    }
  }

  // ── Revenue: money in (receipts) − refunds, per Dubai month ─────────────────
  const revenue = await section('revenue', async () => {
    const r = await db.query(
      `SELECT m, SUM(gross)::bigint gross, SUM(refunds)::bigint refunds, SUM(refund_n)::int refund_n FROM (
         SELECT to_char(money_day,'YYYY-MM') m, amount_fils gross, 0 refunds, 0 refund_n
           FROM receipt_money_by_day WHERE money_day >= $1::date AND money_day < $2::date
         UNION ALL
         SELECT to_char((created_at AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM'), 0, amount_fils, 1
           FROM refunds
          WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
            AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date
       ) x GROUP BY 1`, P);
    const bySrc = await db.query(
      `SELECT to_char(m.money_day,'YYYY-MM') mo, COALESCE(r.source,'dashboard') src, SUM(m.amount_fils)::bigint v
         FROM receipt_money_by_day m JOIN finance_receipts r ON r.id = m.receipt_id
        WHERE m.money_day >= $1::date AND m.money_day < $2::date GROUP BY 1,2`, P);
    return { rows: r.rows, bySrc: bySrc.rows };
  });

  // ── Bookings: one receipt = one booking (base/cancelled slice), valued by the receipt ──
  const bookings = await section('bookings', async () => {
    const r = await db.query(
      `SELECT to_char(m.money_day,'YYYY-MM') mo,
              m.slice,
              COALESCE(r.source,'dashboard') AS channel,
              CASE WHEN ev.id IS NULL THEN '(no event linked)'
                   WHEN ev.package_id IS NULL THEN 'Build Your Own / à la carte'
                   ELSE COALESCE(p.name, ev.package_id) END AS package,
              CASE WHEN ev.id IS NULL THEN '(no event linked)'
                   ELSE COALESCE(NULLIF(initcap(btrim(ev.emirate)),''),'(blank)') END AS emirate,
              COUNT(*)::int n,
              SUM(r.total_fils)::bigint value_fils,
              SUM(COALESCE(r.refunded_fils,0))::bigint refunded_fils
         FROM receipt_money_by_day m
         JOIN finance_receipts r ON r.id = m.receipt_id
         ${RECEIPT_EVENT}
         LEFT JOIN packages p ON p.id = ev.package_id
        WHERE m.slice IN ('base','cancelled')
          AND m.money_day >= $1::date AND m.money_day < $2::date
        GROUP BY 1,2,3,4,5`, P);
    return r.rows;
  });

  // ── Expenses: by category / linked-to-event / source, per month ─────────────
  const expenses = await section('expenses', async () => {
    const r = await db.query(
      `SELECT to_char(spent_on,'YYYY-MM') mo,
              COALESCE(NULLIF(btrim(category),''),'(uncategorised)') category,
              COALESCE(source,'manual') src,
              (event_id IS NOT NULL) linked,
              (COALESCE(category,'') ~* '${AD_RE}') is_ad,
              (COALESCE(category,'') ~* '${STAFF_RE}' OR COALESCE(vendor,'') ~* '(part.?time|payroll)') is_staff,
              COUNT(*)::int n, SUM(amount_fils)::bigint v
         FROM expenses WHERE spent_on >= $1::date AND spent_on < $2::date
        GROUP BY 1,2,3,4,5,6`, P);
    return r.rows;
  });

  // ── Staff / part-timer / driver payouts recorded in staff_payments ──────────
  const staffPay = await section('staffPay', async () => {
    const r = await db.query(
      `SELECT month mo, person_kind kind, COUNT(DISTINCT person_name)::int people, SUM(amount_fils)::bigint v
         FROM staff_payments WHERE month >= $1 AND month <= $2 GROUP BY 1,2`,
      [list[0], list[list.length - 1]]);
    return r.rows;
  });

  // ── WhatsApp leads (first contact month) and how many of them are now booked ──
  const leads = await section('leads', async () => {
    const r = await db.query(
      `SELECT to_char((first_message_at AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM') mo,
              COUNT(*)::int n,
              COUNT(*) FILTER (WHERE status = 'booked')::int booked,
              COUNT(*) FILTER (WHERE order_id IS NOT NULL)::int with_order,
              COUNT(*) FILTER (WHERE ctwa_clid IS NOT NULL OR source_ad_id IS NOT NULL)::int from_ads
         FROM whatsapp_leads
        WHERE right(phone, 9) NOT IN ('564500777','566069616')   -- company phone + owner
          AND (first_message_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date
          AND (first_message_at AT TIME ZONE 'Asia/Dubai')::date < $2::date
        GROUP BY 1`, P);
    return r.rows;
  });

  // ── Outstanding / unpaid: current snapshot ──────────────────────────────────
  const outstanding = await section('outstanding', async () => {
    const r = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM finance_invoices WHERE total_fils > amount_paid_fils)::int inv_n,
         (SELECT COALESCE(SUM(total_fils - amount_paid_fils),0) FROM finance_invoices WHERE total_fils > amount_paid_fils)::bigint inv_v,
         (SELECT COUNT(*) FROM finance_invoices WHERE total_fils > amount_paid_fils AND due_date < (now() AT TIME ZONE 'Asia/Dubai')::date)::int inv_overdue_n,
         (SELECT COALESCE(SUM(total_fils - amount_paid_fils),0) FROM finance_invoices WHERE total_fils > amount_paid_fils AND due_date < (now() AT TIME ZONE 'Asia/Dubai')::date)::bigint inv_overdue_v,
         (SELECT COUNT(*) FROM orders WHERE status IN ('awaiting_payment','processing','needs_review') AND source = 'manual' AND created_at > now() - interval '10 days')::int link_n,
         (SELECT COALESCE(SUM(total_fils),0) FROM orders WHERE status IN ('awaiting_payment','processing','needs_review') AND source = 'manual' AND created_at > now() - interval '10 days')::bigint link_v,
         (SELECT COUNT(*) FROM orders WHERE kind = 'booking' AND status = 'awaiting_payment' AND COALESCE(source,'app') = 'app' AND created_at > now() - interval '7 days')::int carts_n,
         (SELECT COALESCE(SUM(total_fils),0) FROM orders WHERE kind = 'booking' AND status = 'awaiting_payment' AND COALESCE(source,'app') = 'app' AND created_at > now() - interval '7 days')::bigint carts_v,
         (SELECT COUNT(*) FROM cancellations WHERE refund_status IN ('pending','processing'))::int refunds_owed_n,
         (SELECT COALESCE(SUM(refund_amount_fils),0) FROM cancellations WHERE refund_status IN ('pending','processing'))::bigint refunds_owed_v`);
    const x = r.rows[0] ?? {};
    return {
      invoicesUnpaid: { count: num(x.inv_n), balanceAed: aed(x.inv_v), overdueCount: num(x.inv_overdue_n), overdueAed: aed(x.inv_overdue_v) },
      manualPayLinksPending10d: { count: num(x.link_n), amountAed: aed(x.link_v) },
      abandonedWebsiteCheckouts7d: { count: num(x.carts_n), amountAed: aed(x.carts_v), note: 'Not a receivable — unpaid carts; shown for context only.' },
      refundsOwed: { count: num(x.refunds_owed_n), amountAed: aed(x.refunds_owed_v) },
      expectedInAed: aed(num(x.inv_v) + num(x.link_v)),
    };
  });

  // ── Repeat customers (aggregate counts only) ────────────────────────────────
  const repeatCustomers = await section('repeatCustomers', async () => {
    const r = await db.query(
      `SELECT
         (SELECT COUNT(*) FILTER (WHERE n > 1) FROM (
            SELECT e.customer_id, COUNT(*) n FROM events e LEFT JOIN customers c ON c.id = e.customer_id
             WHERE e.phase <> 'Cancelled' AND e.customer_id IS NOT NULL
               AND e.source IS DISTINCT FROM 'quickbooks_import'
               AND COALESCE(c.name,'') !~* '(test|demo)'
             GROUP BY e.customer_id) s)::int ev_repeat,
         (SELECT COUNT(*) FROM (
            SELECT e.customer_id FROM events e LEFT JOIN customers c ON c.id = e.customer_id
             WHERE e.phase <> 'Cancelled' AND e.customer_id IS NOT NULL
               AND e.source IS DISTINCT FROM 'quickbooks_import'
               AND COALESCE(c.name,'') !~* '(test|demo)'
             GROUP BY e.customer_id) s)::int ev_total,
         (SELECT COUNT(*) FILTER (WHERE n > 1) FROM (
            SELECT customer_id, COUNT(*) n FROM finance_receipts
             WHERE customer_id IS NOT NULL AND source <> 'shop' AND total_fils > 0 GROUP BY customer_id) s)::int rc_repeat,
         (SELECT COUNT(DISTINCT customer_id) FROM finance_receipts
           WHERE customer_id IS NOT NULL AND source <> 'shop' AND total_fils > 0)::int rc_total,
         (SELECT COUNT(*) FROM finance_receipts WHERE customer_id IS NULL AND source <> 'shop' AND total_fils > 0)::int rc_unlinked`);
    const x = r.rows[0] ?? {};
    const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
    return {
      allTime: true,
      events: { customersWithMoreThanOneBooking: num(x.ev_repeat), customersTotal: num(x.ev_total), repeatRatePct: pct(num(x.ev_repeat), num(x.ev_total)) },
      receiptsCustomerBook: { customersWithMoreThanOneReceipt: num(x.rc_repeat), customersTotal: num(x.rc_total), repeatRatePct: pct(num(x.rc_repeat), num(x.rc_total)), receiptsWithNoCustomerLink: num(x.rc_unlinked) },
    };
  });

  // ── Data-quality probes (counts only) ───────────────────────────────────────
  await section('dataQuality', async () => {
    const r = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM finance_receipts r WHERE COALESCE(r.booked_on, r.date) >= $1::date AND COALESCE(r.booked_on, r.date) < $2::date)::int rc_n,
         (SELECT COUNT(*) FROM finance_receipts r WHERE r.booked_on IS NULL AND r.date >= $1::date AND r.date < $2::date)::int rc_no_booked_on,
         (SELECT COUNT(*) FROM finance_receipts r ${RECEIPT_EVENT}
           WHERE ev.id IS NULL AND r.source NOT IN ('shop','quickbooks')
             AND COALESCE(r.booked_on, r.date) >= $1::date AND COALESCE(r.booked_on, r.date) < $2::date)::int rc_live_no_event,
         (SELECT COUNT(*) FROM finance_receipts r ${RECEIPT_EVENT}
           WHERE ev.id IS NOT NULL AND ev.package_id IS NULL
             AND COALESCE(r.booked_on, r.date) >= $1::date AND COALESCE(r.booked_on, r.date) < $2::date)::int rc_event_no_pkg,
         (SELECT COUNT(*) FROM finance_receipts r WHERE r.total_fils <= 0
             AND COALESCE(r.booked_on, r.date) >= $1::date AND COALESCE(r.booked_on, r.date) < $2::date)::int rc_zero,
         (SELECT COUNT(*) FROM events e JOIN orders o ON o.id = e.order_id
           WHERE o.source = 'converted' AND e.created_at >= $1::date AND e.created_at < $2::date)::int conv_events,
         (SELECT COUNT(*) FROM events e JOIN orders o ON o.id = e.order_id
           WHERE o.source = 'converted' AND e.address = '{}'::jsonb AND e.created_at >= $1::date AND e.created_at < $2::date)::int conv_placeholder_addr,
         (SELECT COUNT(*) FROM events e JOIN orders o ON o.id = e.order_id JOIN finance_receipts r ON r.event_id = e.id
           WHERE o.source = 'converted' AND o.total_fils <> r.total_fils)::int conv_order_mismatch,
         (SELECT COALESCE(SUM(refunded_fils),0) FROM finance_receipts r
           WHERE COALESCE(r.booked_on, r.date) >= $1::date AND COALESCE(r.booked_on, r.date) < $2::date)::bigint rc_refunded,
         (SELECT COALESCE(SUM(amount_fils),0) FROM refunds
           WHERE (created_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date AND (created_at AT TIME ZONE 'Asia/Dubai')::date < $2::date)::bigint refunds_ledger,
         (SELECT to_char(MIN(created_at) AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD') FROM refunds) refunds_since,
         (SELECT COUNT(*) FROM expenses WHERE spent_on >= $1::date AND spent_on < $2::date)::int ex_n,
         (SELECT COUNT(*) FROM expenses WHERE event_id IS NOT NULL AND spent_on >= $1::date AND spent_on < $2::date)::int ex_linked,
         (SELECT COUNT(*) FROM expenses WHERE COALESCE(btrim(category),'') = '' AND spent_on >= $1::date AND spent_on < $2::date)::int ex_nocat,
         (SELECT COUNT(*) FROM expenses WHERE source = 'quickbooks' AND spent_on >= $1::date AND spent_on < $2::date)::int ex_qb,
         (SELECT to_char(MAX(spent_on),'YYYY-MM-DD') FROM expenses WHERE source = 'quickbooks') ex_qb_last,
         (SELECT COUNT(*) FROM whatsapp_leads WHERE status = 'booked' AND order_id IS NULL)::int leads_booked_no_order,
         (SELECT COUNT(*) FROM finance_invoices WHERE status = 'paid' AND amount_paid_fils < total_fils)::int inv_status_mismatch`, P);
    const x = r.rows[0] ?? {};
    const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 1000) / 10}%` : 'n/a');
    if (num(x.rc_no_booked_on) > 0) dataQuality.push(`${num(x.rc_no_booked_on)} receipt(s) in the window have no booked_on date; they are counted on their \`date\` (the PARTY date), so their money may sit in the wrong month.`);
    if (num(x.rc_live_no_event) > 0) dataQuality.push(`${num(x.rc_live_no_event)} non-QuickBooks, non-shop receipt(s) in the window are not linked to any event (no event_id and no event on their order_id) — they appear under package/emirate "(no event linked)".`);
    if (num(x.rc_event_no_pkg) > 0) dataQuality.push(`${num(x.rc_event_no_pkg)} receipt(s) are linked to an event with no package_id ("Build Your Own / à la carte"). For manual bookings the package is only guessed by matching a receipt line name to a package name exactly, so many manual package sales land here.`);
    if (num(x.rc_zero) > 0) dataQuality.push(`${num(x.rc_zero)} receipt(s) in the window have a total of AED 0 or less; they still count as bookings and pull the average booking value down.`);
    if (num(x.conv_events) > 0) dataQuality.push(`${num(x.conv_events)} manual booking(s) (staff receipts turned into events, orders.source='converted') created in the window. Their emirate defaults to 'Dubai' when the receipt had no city, and ${num(x.conv_placeholder_addr)} still carry a placeholder address — emirate counts for manual bookings are less reliable than for website bookings.`);
    if (num(x.conv_order_mismatch) > 0) dataQuality.push(`${num(x.conv_order_mismatch)} converted (manual) booking order(s) have orders.total_fils different from their receipt total (the order is frozen at conversion; later receipt edits don't reach it). This summary values bookings from the receipt.`);
    dataQuality.push(`CEO dashboard (/api/admin/ceo) excludes manual bookings' money via orders.source='converted' in evRevSub, but filters the EVENTS with e.source IS DISTINCT FROM 'converted' — no code path ever sets events.source='converted' (that value is only written to orders.source), so manual bookings stay in its byPackage/byEmirate/byEventType tables with AED 0. That is the "manual bookings show 0 AED" audit finding; this summary avoids it by valuing bookings from finance_receipts.`);
    dataQuality.push(`Refunds ledger (refunds table) starts ${x.refunds_since ?? 'with no rows yet'}; refunds before that (incl. QuickBooks history) are not in it. Receipts in the window carry AED ${aed(x.rc_refunded)} in finance_receipts.refunded_fils vs AED ${aed(x.refunds_ledger)} in the refunds ledger by refund date — the two are dated differently (receipt booking day vs refund day) and a gap can also mean a refund recorded on only one side.`);
    if (num(x.ex_n) > 0) dataQuality.push(`Only ${num(x.ex_linked)} of ${num(x.ex_n)} expenses in the window (${pct(num(x.ex_linked), num(x.ex_n))}) are linked to an event (expenses.event_id), so true cost-per-event is ${num(x.ex_linked) / Math.max(1, num(x.ex_n)) >= 0.5 ? 'only partly' : 'not yet'} possible.`);
    if (num(x.ex_nocat) > 0) dataQuality.push(`${num(x.ex_nocat)} expense(s) in the window have no category.`);
    if (num(x.ex_qb) > 0) dataQuality.push(`${num(x.ex_qb)} expense(s) in the window come from the QuickBooks sync (source='quickbooks', last dated ${x.ex_qb_last ?? '?'}); they are included (all-source basis, same as the CEO P&L). See expenses.bySource to separate them.`);
    dataQuality.push('Expense categories are free text (the QuickBooks account names actually used), so the same kind of cost can sit under several spellings; ad spend and staff pay are found by keyword match on the category, the same regexes the existing ad-performance and CEO supplier views use.');
    dataQuality.push('Part-timer/driver payouts live in staff_payments (by the YYYY-MM month they cover) and are NOT automatically posted to expenses; if the same transfer was also entered as an expense (or came in through the bank inbox) it appears in both staffPay.payoutsAed and staffPay.staffExpenseCategoriesAed.');
    if (num(x.leads_booked_no_order) > 0) dataQuality.push(`${num(x.leads_booked_no_order)} WhatsApp lead(s) are marked 'booked' with no order_id, so lead→booking attribution can't be traced for them.`);
    if (num(x.inv_status_mismatch) > 0) dataQuality.push(`${num(x.inv_status_mismatch)} invoice(s) have status 'paid' but amount_paid_fils < total_fils; outstanding uses the balance (total − paid), like Accounts Receivable.`);
    dataQuality.push('No fixed-vs-variable flag exists on expenses (or anywhere in the schema), so fixedVsVariable is null.');
    dataQuality.push('Invoice collections (finance_invoices.amount_paid_fils) are NOT in revenue, matching the CEO P&L and /api/admin/finance (they count receipts only); collected invoices do count in Cash on hand.');
    return true;
  });

  // ── Assemble per month ──────────────────────────────────────────────────────
  const blankRevenue = () => ({ grossAed: 0, refundsAed: 0, refundsCount: 0, netAed: 0, byChannel: {} as Record<string, number> });
  type Group = { count: number; valueAed: number };
  const addG = (m: Record<string, Group>, k: string, n: number, f: number) => {
    const g = (m[k] ??= { count: 0, valueAed: 0 }); g.count += n; g.valueAed = Math.round((g.valueAed + aed(f)) * 100) / 100;
  };
  const sortG = (m: Record<string, Group>, key: string) =>
    Object.entries(m).map(([k, g]) => ({ [key]: k, ...g })).sort((a, b) => b.count - a.count || b.valueAed - a.valueAed);

  const monthly = list.map((mo) => {
    let rev: ReturnType<typeof blankRevenue> | null = null;
    if (revenue) {
      rev = blankRevenue();
      for (const r of revenue.rows.filter((x) => x.m === mo)) {
        rev.grossAed += aed(r.gross); rev.refundsAed += aed(r.refunds); rev.refundsCount += num(r.refund_n);
      }
      for (const r of revenue.bySrc.filter((x) => x.mo === mo)) rev.byChannel[r.src] = aed(r.v);
      rev.netAed = Math.round((rev.grossAed - rev.refundsAed) * 100) / 100;
    }

    let bk: any = null;
    if (bookings) {
      const rows = bookings.filter((x) => x.mo === mo);
      const live = rows.filter((x) => x.slice === 'base' && x.channel !== 'shop');
      const confirmed = live.reduce((s, x) => s + num(x.n), 0);
      const valueFils = live.reduce((s, x) => s + num(x.value_fils), 0);
      const refundedFils = live.reduce((s, x) => s + num(x.refunded_fils), 0);
      const byPackage: Record<string, Group> = {}, byEmirate: Record<string, Group> = {}, byChannel: Record<string, Group> = {};
      for (const x of live) { addG(byPackage, x.package, num(x.n), num(x.value_fils)); addG(byEmirate, x.emirate, num(x.n), num(x.value_fils)); }
      for (const x of rows.filter((y) => y.slice === 'base')) addG(byChannel, x.channel, num(x.n), num(x.value_fils));
      bk = {
        confirmed,
        cancelled: rows.filter((x) => x.slice === 'cancelled' && x.channel !== 'shop').reduce((s, x) => s + num(x.n), 0),
        valueAed: aed(valueFils),
        avgBookingValueAed: confirmed > 0 ? aed(Math.round(valueFils / confirmed)) : null,
        avgBookingValueNetOfRefundsAed: confirmed > 0 ? aed(Math.round((valueFils - refundedFils) / confirmed)) : null,
        shopSales: (byChannel.shop?.count ?? 0),
        byPackage: sortG(byPackage, 'package'),
        byEmirate: sortG(byEmirate, 'emirate').map(({ valueAed: _v, ...g }) => g),
        byChannel: sortG(byChannel, 'channel'),
      };
    }

    let ex: any = null;
    let mk: any = null;
    let staffExp = 0;
    if (expenses) {
      const rows = expenses.filter((x) => x.mo === mo);
      const byCat: Record<string, Group> = {}, bySrc: Record<string, Group> = {};
      const linked = { count: 0, amountAed: 0 }, notLinked = { count: 0, amountAed: 0 };
      let ad = 0, adLive = 0, total = 0;
      for (const x of rows) {
        addG(byCat, x.category, num(x.n), num(x.v)); addG(bySrc, x.src, num(x.n), num(x.v));
        const t = x.linked ? linked : notLinked; t.count += num(x.n); t.amountAed = Math.round((t.amountAed + aed(x.v)) * 100) / 100;
        total += num(x.v);
        if (x.is_ad) { ad += num(x.v); if (x.src !== 'quickbooks') adLive += num(x.v); }
        if (x.is_staff) staffExp += num(x.v);
      }
      ex = {
        totalAed: aed(total),
        byCategory: sortG(byCat, 'category').map(({ valueAed, ...g }) => ({ ...g, amountAed: valueAed })).sort((a, b) => b.amountAed - a.amountAed),
        bySource: sortG(bySrc, 'source').map(({ valueAed, ...g }) => ({ ...g, amountAed: valueAed })),
        linkedToEvent: linked, notLinkedToEvent: notLinked,
        fixedVsVariable: null,
      };
      mk = { adSpendAed: aed(ad), adSpendExcludingQuickbooksAed: aed(adLive) };
    }

    let sp: any = null;
    if (staffPay || expenses) {
      const rows = (staffPay ?? []).filter((x) => x.mo === mo);
      const kind = (k: string) => rows.filter((x) => x.kind === k);
      sp = {
        payoutsAed: staffPay ? aed(rows.reduce((s, x) => s + num(x.v), 0)) : null,
        partTimers: staffPay ? { people: kind('part_timer').reduce((s, x) => s + num(x.people), 0), amountAed: aed(kind('part_timer').reduce((s, x) => s + num(x.v), 0)) } : null,
        drivers: staffPay ? { people: kind('driver').reduce((s, x) => s + num(x.people), 0), amountAed: aed(kind('driver').reduce((s, x) => s + num(x.v), 0)) } : null,
        staffExpenseCategoriesAed: expenses ? aed(staffExp) : null,
      };
    }

    let ld: any = null;
    if (leads) {
      const x = leads.find((y) => y.mo === mo);
      ld = { newLeads: num(x?.n), nowBooked: num(x?.booked), withOrderLinked: num(x?.with_order), fromAds: num(x?.from_ads) };
    }

    return { month: mo, revenue: rev, bookings: bk, expenses: ex, marketing: mk, staffPay: sp, whatsappLeads: ld };
  });

  // ── Totals over the window ──────────────────────────────────────────────────
  const sum = (f: (m: any) => number | null | undefined) => Math.round(monthly.reduce((s, m) => s + (Number(f(m)) || 0), 0) * 100) / 100;
  const mergeList = (key: string, pick: (m: any) => any[] | undefined, valueKey: 'valueAed' | 'amountAed' | null) => {
    const acc: Record<string, { count: number; v: number }> = {};
    for (const m of monthly) for (const g of pick(m) ?? []) {
      const a = (acc[g[key]] ??= { count: 0, v: 0 }); a.count += g.count; if (valueKey) a.v += g[valueKey];
    }
    return Object.entries(acc)
      .map(([k, a]) => ({ [key]: k, count: a.count, ...(valueKey ? { [valueKey]: Math.round(a.v * 100) / 100 } : {}) }))
      .sort((a: any, b: any) => (valueKey ? b[valueKey] - a[valueKey] : b.count - a.count));
  };
  const confirmedT = sum((m) => m.bookings?.confirmed);
  const valueT = sum((m) => m.bookings?.valueAed);
  const totals = {
    revenue: revenue ? { grossAed: sum((m) => m.revenue?.grossAed), refundsAed: sum((m) => m.revenue?.refundsAed), refundsCount: sum((m) => m.revenue?.refundsCount), netAed: sum((m) => m.revenue?.netAed) } : null,
    bookings: bookings ? {
      confirmed: confirmedT, cancelled: sum((m) => m.bookings?.cancelled), valueAed: valueT,
      avgBookingValueAed: confirmedT > 0 ? Math.round((valueT / confirmedT) * 100) / 100 : null,
      shopSales: sum((m) => m.bookings?.shopSales),
      byPackage: mergeList('package', (m) => m.bookings?.byPackage, 'valueAed'),
      byEmirate: mergeList('emirate', (m) => m.bookings?.byEmirate, null),
      byChannel: mergeList('channel', (m) => m.bookings?.byChannel, 'valueAed'),
    } : null,
    expenses: expenses ? {
      totalAed: sum((m) => m.expenses?.totalAed),
      byCategory: mergeList('category', (m) => m.expenses?.byCategory, 'amountAed'),
      bySource: mergeList('source', (m) => m.expenses?.bySource, 'amountAed'),
      linkedToEvent: { count: sum((m) => m.expenses?.linkedToEvent.count), amountAed: sum((m) => m.expenses?.linkedToEvent.amountAed) },
      notLinkedToEvent: { count: sum((m) => m.expenses?.notLinkedToEvent.count), amountAed: sum((m) => m.expenses?.notLinkedToEvent.amountAed) },
      fixedVsVariable: null,
    } : null,
    marketing: expenses ? { adSpendAed: sum((m) => m.marketing?.adSpendAed), adSpendExcludingQuickbooksAed: sum((m) => m.marketing?.adSpendExcludingQuickbooksAed) } : null,
    staffPay: {
      payoutsAed: staffPay ? sum((m) => m.staffPay?.payoutsAed) : null,
      partTimersAed: staffPay ? sum((m) => m.staffPay?.partTimers?.amountAed) : null,
      driversAed: staffPay ? sum((m) => m.staffPay?.drivers?.amountAed) : null,
      staffExpenseCategoriesAed: expenses ? sum((m) => m.staffPay?.staffExpenseCategoriesAed) : null,
    },
    whatsappLeads: leads ? { newLeads: sum((m) => m.whatsappLeads?.newLeads), nowBooked: sum((m) => m.whatsappLeads?.nowBooked), withOrderLinked: sum((m) => m.whatsappLeads?.withOrderLinked), fromAds: sum((m) => m.whatsappLeads?.fromAds) } : null,
  };

  const definitions = {
    timezone: 'All months are Dubai calendar months (UTC+4). Dates stored as DATE are used as-is; timestamps are converted with AT TIME ZONE \'Asia/Dubai\'.',
    money: 'All amounts are AED (stored as fils / 100).',
    'revenue.grossAed': 'SUM(receipt_money_by_day.amount_fils) by money_day = COALESCE(finance_receipts.booked_on, finance_receipts.date). Every receipt source (app, manual pay-link, dashboard/staff receipt, shop, quickbooks). A merged add-on counts on its own payment day (receipt_addon_money). Same basis as /api/admin/finance and the CEO P&L.',
    'revenue.refundsAed': 'SUM(refunds.amount_fils) by the refund\'s Dubai date (refunds ledger, every refund incl. orders with no event).',
    'revenue.netAed': 'grossAed − refundsAed (the owner\'s money rule). Unpaid invoices are excluded; tips are not revenue.',
    'revenue.byChannel': 'grossAed split by finance_receipts.source.',
    'bookings.confirmed': 'Receipts whose base slice in receipt_money_by_day falls in the month (slice = \'base\'), excluding source = \'shop\' (shop orders are sales, not party bookings). One receipt = one booking; add-ons are never a new booking. Month = booking/money-in day, not party date.',
    'bookings.cancelled': 'Receipts whose linked event is Cancelled (receipt_money_by_day slice = \'cancelled\'), by the receipt\'s booking day. Their money (paid − refunds) still counts in revenue.',
    'bookings.valueAed': 'SUM(finance_receipts.total_fils) of the confirmed bookings (gross, incl. merged add-ons, delivery, after discounts). Source is the RECEIPT, not orders.total_fils: manual bookings (staff-created receipts) get a synthetic order with orders.source=\'converted\' that the CEO per-event revenue excludes, which is why they show AED 0 in the CEO package tables.',
    'bookings.avgBookingValueAed': 'valueAed / confirmed. avgBookingValueNetOfRefundsAed subtracts finance_receipts.refunded_fils.',
    'bookings.byPackage': 'Receipt → event (finance_receipts.event_id, else events.order_id = finance_receipts.order_id) → packages.name. "(no event linked)" = receipt with no event (mostly QuickBooks history / past manual sales); "Build Your Own / à la carte" = event without package_id.',
    'bookings.byEmirate': 'events.emirate of the receipt\'s event (count only).',
    'bookings.byChannel': 'finance_receipts.source: app = website/app checkout; manual = WhatsApp offer paid through a pay-link (orders.source=\'manual\'); dashboard = receipt created by staff in Ops (WhatsApp/cash/transfer sale); shop = shop order; quickbooks = migrated QuickBooks history. Includes shop.',
    'expenses.byCategory': 'expenses grouped by btrim(category) by spent_on, all sources (manual, bank, quickbooks, …). Same all-source basis as the CEO P&L.',
    'expenses.linkedToEvent': 'expenses.event_id IS NOT NULL vs NULL (count + amount) — shows whether cost-per-event is possible.',
    'expenses.bySource': 'expenses.source (manual = Add Expense, bank = approved Bank Inbox row, quickbooks = QB ledger sync, …).',
    'expenses.fixedVsVariable': 'null — the schema has no fixed/variable flag.',
    'marketing.adSpendAed': `expenses whose category matches ~* '${AD_RE}' (the regex /api/admin/ad-performance uses). adSpendExcludingQuickbooksAed drops source='quickbooks' rows, exactly like ad-performance.`,
    'staffPay.payoutsAed': 'staff_payments.amount_fils by staff_payments.month (the YYYY-MM the payout covers), split by person_kind part_timer / driver; people = distinct payees (count only).',
    'staffPay.staffExpenseCategoriesAed': `expenses whose category matches ~* '${STAFF_RE}' or vendor ~* '(part.?time|payroll)' (salaries, payroll, part-timers…) — the same exclusion the CEO supplier list uses. May overlap with payoutsAed.`,
    'whatsappLeads.newLeads': 'whatsapp_leads by the Dubai month of first_message_at, excluding the company phone (…564500777) and the owner (…566069616).',
    'whatsappLeads.nowBooked': 'Of those leads, how many have status = \'booked\' today (cohort view). withOrderLinked = order_id set; fromAds = has a Meta click id or source ad.',
    outstanding: 'Current snapshot, not per month. invoicesUnpaid = finance_invoices balance (total_fils − amount_paid_fils) where > 0, i.e. Accounts Receivable; overdue = due_date before today (Dubai). manualPayLinksPending10d = orders source=\'manual\' still awaiting payment, created in the last 10 days (the CEO "expected in" rule). abandonedWebsiteCheckouts7d = app booking carts awaiting payment (context only, not money owed). refundsOwed = cancellations with refund_status pending/processing.',
    repeatCustomers: 'All-time, aggregate counts only. events = CEO definition: customers (events.customer_id) with >1 non-cancelled event, excluding quickbooks_import events and test/demo accounts. receiptsCustomerBook = historical_customers linked on finance_receipts.customer_id with >1 non-shop receipt (covers QuickBooks-era WhatsApp customers; receipts with no customer link cannot be counted).',
  };

  return {
    generatedAt: new Date().toISOString(),
    months, from, toExclusive: to, currency: 'AED',
    monthly, totals,
    outstanding,
    repeatCustomers,
    definitions,
    dataQuality,
    errors,
  };
}
