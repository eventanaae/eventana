import type { PoolClient } from 'pg';
import { randomBytes } from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { formatAed, to12h, parseHour, formatHour24 } from '@eventana/shared';
import { sendEmail, emailEnabled } from '../integrations/email.js';
import { renderFinanceDocEmail } from './notify.js';
import { nextOrderId, nextEventId } from './orders.js';
import { titleCaseName } from './maintenance.js';

/**
 * The dashboard's simple QuickBooks-style finance module: customers, items,
 * invoices (billed → Accounts Receivable), sales receipts (paid → Cash on hand),
 * and the account balances that fall out of them. Kept deliberately lean — one
 * short form per document, Cash on hand as the only account.
 */

/**
 * Friendly payment-method label from a provider code (payments.provider).
 * Eventana takes exactly three methods: Tabby, Tamara, and Debit — where
 * "Debit" covers a card/Stripe/Ziina charge or a bank transfer. No cash.
 */
export function paymentMethodLabel(provider: string | null | undefined): string | null {
  const p = String(provider ?? '').toLowerCase().trim();
  if (!p) return null;
  if (p === 'tabby') return 'Tabby';
  if (p === 'tamara') return 'Tamara';
  return 'Debit';
}

/**
 * Normalise a free-typed / imported emirate value to one of Eventana's canonical
 * delivery zones. Al Ain, Khor Fakkan and Kalba are kept as their OWN zones (per
 * the owner) rather than folded into Abu Dhabi / Sharjah. Order matters: the more
 * specific city is matched before its parent emirate. Returns null when nothing
 * recognisable is present (caller leaves the value untouched).
 */
const CANON_EMIRATES = [
  'Abu Dhabi', 'Al Ain', 'Dubai', 'Sharjah', 'Ajman',
  'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah',
] as const;

export function normalizeEmirate(raw: string | null | undefined): string | null {
  const s = String(raw ?? '')
    .replace(/[‎‏‪-‮]/g, '') // strip bidi marks (‏ etc.)
    .replace(/[\r\n]+/g, ' ')
    .toLowerCase()
    .trim();
  if (!s) return null;
  const has = (...ks: string[]) => ks.some((k) => s.includes(k));
  // City-level zones first (they sit inside a parent emirate).
  if (has('alain', 'al ain', 'al alain')) return 'Al Ain';
  // Khor Fakkan & Kalba (east coast) are grouped with Fujairah per the owner.
  if (has('khor fakkan', 'khorfakkan', 'khor fakan', 'khorfakan', 'khour fakkan', 'kalba', 'khalba')) return 'Fujairah';
  // Parent emirates.
  if (has('abu dhabi', 'abudhabi', 'abu dhbai', 'abudhbai', 'shakbout', 'baniyas', 'khalifa city', 'blue resort', 'rahbah', 'rahba', 'mussafah', 'mussaffah')) return 'Abu Dhabi';
  if (has('dubai', 'dubay')) return 'Dubai';
  if (has('sharjah', 'sharjha', 'sharja', 'shariah', 'shrjah')) return 'Sharjah';
  if (has('ajman')) return 'Ajman';
  if (has('umm al', 'um al', 'umalq', 'um alq', 'quwain', 'qaiwain', 'qeween', 'quween', 'qaween', 'qiwain', 'qaiwan', 'qaween')) return 'Umm Al Quwain';
  if (has('ras al', 'rasal', 'raz al', 'rak al', 'ras l')) return 'Ras Al Khaimah';
  if (has('fujairah', 'fujaira', 'fujeirah', 'fujayrah')) return 'Fujairah';
  return null;
}

/**
 * Sweep 12 Dec: the emirate written in an address («…, Sweihan, Abu Dhabi», «Arabian Ranches, Dubai») when it is a
 * different emirate from the one booked, else null. Used to warn the team before the wrong delivery zone goes out.
 */
export function emirateClash(emirate: string | null | undefined, address: string | null | undefined): string | null {
  const booked = normalizeEmirate(emirate);
  const said = addressEmirate(address);
  return booked && said && booked !== said ? said : null;
}
/** The emirate an address ends with («Villa 28, Polo Homes, Arabian Ranches, Dubai» → Dubai), ignoring any map link. */
export function addressEmirate(address: string | null | undefined): string | null {
  const text = String(address ?? '').split(/https?:\/\//)[0]!.replace(/[·•|]\s*(map|location|pin)?\s*:?\s*$/i, '');
  const parts = text.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  return last ? normalizeEmirate(last) : null;
}

/**
 * One-time data hygiene: rewrite every recognisable emirate value to its
 * canonical zone across the customer book, live customers and events. The
 * receipt "city" reads from historical_customers.emirate, so cleaning that
 * column tidies the whole Sales page. Idempotent — re-running changes nothing.
 */
export async function normalizeAllEmirates(): Promise<{ tables: Record<string, number>; canonical: string[] }> {
  const tables: Record<string, number> = {};
  for (const [table, col] of [['historical_customers', 'emirate'], ['events', 'emirate']] as const) {
    const { rows } = await pool.query<{ id: string; v: string }>(
      `SELECT id, ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> ''`,
    );
    let updated = 0;
    for (const r of rows) {
      const canon = normalizeEmirate(r.v);
      if (canon && canon !== r.v) {
        await pool.query(`UPDATE ${table} SET ${col} = $2 WHERE id = $1`, [r.id, canon]);
        updated++;
      }
    }
    tables[table] = updated;
  }
  return { tables, canonical: [...CANON_EMIRATES] };
}

export type LineItem = { name: string; qty: number; priceFils: number; description?: string | null };

function computeTotals(items: LineItem[], discountFils: number, shippingFils: number) {
  const subtotal = items.reduce((s, l) => s + Math.round(l.qty * l.priceFils), 0);
  // Never a negative document (a typo like 50,000 instead of 500 as discount used
  // to save a negative receipt that reduced sales and cash) — audit 2026-11-10.
  const total = Math.max(0, subtotal - (discountFils || 0) + (shippingFils || 0));
  return { subtotal, total };
}

const itemsWithAmount = (items: LineItem[]) =>
  items.map((l) => ({ ...l, amountFils: Math.round(l.qty * l.priceFils), amountDisplay: formatAed(Math.round(l.qty * l.priceFils)) }));

// ── Customers (the migrated book, plus new ones) ─────────────────────────────
export async function listCustomers(search?: string) {
  const s = (search ?? '').trim();
  const { rows } = await pool.query(
    s
      ? `SELECT id, full_name, email, phone, emirate, bill_address, ship_address FROM historical_customers
           WHERE full_name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1 ORDER BY lower(full_name) LIMIT 100`
      : `SELECT id, full_name, email, phone, emirate, bill_address, ship_address FROM historical_customers
           ORDER BY lower(full_name) LIMIT 500`,
    s ? [`%${s}%`] : [],
  );
  return rows;
}

export async function addCustomer(d: { fullName: string; email?: string; phone?: string; backupPhone?: string; emirate?: string }) {
  const dedupe = ((d.phone ?? '').replace(/\D/g, '') || d.fullName.toLowerCase()).slice(0, 200);
  const { rows } = await pool.query(
    `INSERT INTO historical_customers (full_name, phone, phone_alt, email, emirate, dedupe_key, source)
     VALUES ($1,$2,$3,$4,$5,$6,'dashboard')
     ON CONFLICT (dedupe_key) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       phone_alt = COALESCE(EXCLUDED.phone_alt, historical_customers.phone_alt),
       email = COALESCE(EXCLUDED.email, historical_customers.email),
       emirate = COALESCE(EXCLUDED.emirate, historical_customers.emirate)
     RETURNING id, full_name, email, phone, phone_alt, emirate`,
    [titleCaseName(d.fullName), (d.phone ?? '').trim() || null, (d.backupPhone ?? '').trim() || null, (d.email ?? '').trim() || null, (d.emirate ?? '').trim() || null, dedupe],
  );
  return rows[0];
}

/** Full profile for one customer — for the view/edit panel opened from a receipt. */
export async function getCustomer(id: number) {
  const { rows } = await pool.query(
    `SELECT id, full_name, phone, phone_alt, email, emirate, bill_address, ship_address FROM historical_customers WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Find a customer by name — used to resolve the profile behind a receipt whose
 *  customer_id is null (the migrated QuickBooks history). */
export async function findCustomerByName(name: string) {
  const { rows } = await pool.query(
    `SELECT id, full_name, phone, phone_alt, email, emirate, bill_address, ship_address
       FROM historical_customers WHERE lower(full_name) = lower($1) ORDER BY id LIMIT 1`,
    [name],
  );
  return rows[0] ?? null;
}

/** Edit a customer's details (name, phones, email, emirate/city). */
export async function updateCustomer(
  id: number,
  d: { fullName?: string; phone?: string; backupPhone?: string; email?: string; emirate?: string },
) {
  const { rows } = await pool.query(
    `UPDATE historical_customers SET
        full_name = COALESCE(NULLIF($2,''), full_name),
        phone     = COALESCE($3, phone),
        phone_alt = COALESCE($4, phone_alt),
        email     = COALESCE($5, email),
        emirate   = COALESCE($6, emirate)
      WHERE id = $1
      RETURNING id, full_name, phone, phone_alt, email, emirate`,
    [id, d.fullName ? titleCaseName(d.fullName) : '', d.phone ?? null, d.backupPhone ?? null, d.email ?? null, d.emirate ?? null],
  );
  return rows[0] ?? null;
}

/**
 * The Customers Master list (CRM). One row per customer from the master book
 * (historical_customers, ≈566 real contacts), enriched with lifetime spend +
 * order count (from finance_receipts, matched by id or name) and the next
 * upcoming live event (matched by normalised phone). Search across name/phone/
 * email/emirate. Money is included; the route gates it to owner/manager.
 */
export async function customersMaster(search?: string) {
  const s = (search ?? '').trim();
  const { rows } = await pool.query(
    `SELECT hc.id, hc.full_name, hc.email, hc.phone, hc.phone_alt, hc.emirate,
            COALESCE(sp.spend,0)::bigint AS spend_fils, COALESCE(sp.orders,0)::int AS orders,
            up.next_event_date, up.next_event_id
       FROM historical_customers hc
       LEFT JOIN LATERAL (
         SELECT SUM(r.total_fils) spend, COUNT(*) orders FROM finance_receipts r
          -- Attribute a receipt by its ACTUAL customer link (customer_id). Only
          -- fall back to the name for receipts that were never linked to anyone
          -- (customer_id IS NULL) — otherwise two different people who share a
          -- first name (e.g. "Shaima") each show the other's orders and spend.
          WHERE r.customer_id = hc.id
             OR (r.customer_id IS NULL AND lower(r.customer_name) = lower(hc.full_name))
       ) sp ON true
       LEFT JOIN LATERAL (
         SELECT to_char(e.event_date,'YYYY-MM-DD') AS next_event_date, e.id AS next_event_id
           FROM events e JOIN customers c ON c.id = e.customer_id
          WHERE e.phase <> 'Cancelled' AND e.event_date >= current_date
            AND NULLIF(regexp_replace(COALESCE(c.phone,''),'[^0-9]','','g'),'') =
                NULLIF(regexp_replace(COALESCE(hc.phone,''),'[^0-9]','','g'),'')
          ORDER BY e.event_date LIMIT 1
       ) up ON true
      ${s ? `WHERE hc.full_name ILIKE $1 OR hc.phone ILIKE $1 OR hc.phone_alt ILIKE $1 OR hc.email ILIKE $1 OR hc.emirate ILIKE $1` : ''}
      ORDER BY spend_fils DESC NULLS LAST, lower(hc.full_name)
      LIMIT ${s ? 200 : 500}`,
    s ? [`%${s}%`] : [],
  );
  return rows.map((r) => ({
    id: r.id, name: r.full_name, email: r.email, phone: r.phone, phoneAlt: r.phone_alt,
    emirate: r.emirate, spendFils: Number(r.spend_fils), spendDisplay: formatAed(Number(r.spend_fils)),
    orders: Number(r.orders), nextEventDate: r.next_event_date, nextEventId: r.next_event_id,
  }));
}

/** One customer's full profile: details + receipt history + upcoming events. */
export async function customerDetail(id: number) {
  const profile = await getCustomer(id);
  if (!profile) return null;
  const [receipts, totals, upcoming] = await Promise.all([
    pool.query(
      `SELECT id, number, to_char(date,'YYYY-MM-DD') AS date, total_fils, paid_with, event_for, theme
         FROM finance_receipts
        WHERE customer_id = $1
           OR (customer_id IS NULL AND lower(customer_name) = lower($2))
        ORDER BY date DESC LIMIT 100`,
      [id, profile.full_name],
    ),
    // Lifetime spend + order count over ALL receipts (the history list above is
    // capped at 100 for display; these totals must not be, or a >100-receipt
    // customer would under-report vs the Customers list).
    pool.query<{ spend: string; orders: number }>(
      `SELECT COALESCE(sum(total_fils),0)::bigint AS spend, count(*)::int AS orders
         FROM finance_receipts
        WHERE customer_id = $1
           OR (customer_id IS NULL AND lower(customer_name) = lower($2))`,
      [id, profile.full_name],
    ),
    pool.query(
      `SELECT e.id, to_char(e.event_date,'YYYY-MM-DD') AS event_date, e.phase, e.emirate, e.celebration_type
         FROM events e JOIN customers c ON c.id = e.customer_id
        WHERE e.phase <> 'Cancelled' AND e.event_date >= current_date
          AND NULLIF(regexp_replace(COALESCE(c.phone,''),'[^0-9]','','g'),'') =
              NULLIF(regexp_replace(COALESCE($1::text,''),'[^0-9]','','g'),'')
        ORDER BY e.event_date`,
      [profile.phone],
    ),
  ]);
  const spend = Number(totals.rows[0]?.spend ?? 0);
  const orderCount = Number(totals.rows[0]?.orders ?? receipts.rows.length);
  return {
    id: profile.id, name: profile.full_name, email: profile.email, phone: profile.phone,
    phoneAlt: profile.phone_alt, emirate: profile.emirate,
    spendFils: spend, spendDisplay: formatAed(spend), orders: orderCount,
    history: receipts.rows.map((r) => ({ id: r.id, number: r.number, date: r.date, totalFils: Number(r.total_fils), totalDisplay: formatAed(Number(r.total_fils)), paidWith: r.paid_with, eventFor: r.event_for, theme: r.theme })),
    upcoming: upcoming.rows,
  };
}

// ── Items (packages + services from the catalogue + custom finance products) ──
export async function listItems() {
  const [pkgs, svcs, custom] = await Promise.all([
    pool.query(`SELECT name, price_fils FROM packages WHERE active ORDER BY price_fils DESC`),
    pool.query(`SELECT name, price_fils FROM services WHERE active ORDER BY name`),
    pool.query(`SELECT name, price_fils, description FROM finance_items ORDER BY name`),
  ]);
  return [
    ...pkgs.rows.map((r) => ({ name: r.name, priceFils: Number(r.price_fils), kind: 'package', description: null })),
    ...svcs.rows.map((r) => ({ name: r.name, priceFils: Number(r.price_fils), kind: 'service', description: null })),
    ...custom.rows.map((r) => ({ name: r.name, priceFils: Number(r.price_fils), kind: 'custom', description: r.description ?? null })),
  ];
}

/**
 * Create a reusable custom product/service (added on the fly while billing). The
 * optional description is the "what's included" blurb that prints on the
 * customer's invoice/receipt line.
 */
export async function createFinanceItem(name: string, priceFils: number, by: string, description?: string | null) {
  const desc = (description ?? '').trim() || null;
  const { rows } = await pool.query(
    `INSERT INTO finance_items (name, price_fils, created_by, description) VALUES ($1,$2,$3,$4)
     ON CONFLICT (lower(name)) DO UPDATE SET price_fils = EXCLUDED.price_fils,
       description = COALESCE(EXCLUDED.description, finance_items.description)
     RETURNING id, name, price_fils, description`,
    [name.trim(), priceFils, by, desc],
  );
  return { id: rows[0].id, name: rows[0].name, priceFils: Number(rows[0].price_fils), description: rows[0].description ?? null };
}

async function nextNumber(): Promise<string> {
  const { rows } = await pool.query(`SELECT nextval('finance_doc_seq')::bigint AS n`);
  return String(rows[0].n);
}
/** Next running number for an invoice (its own sequence — never a sales number). */
async function nextInvoiceNumber(): Promise<string> {
  return String((await pool.query(`SELECT nextval('finance_invoice_seq')::bigint AS n`)).rows[0].n);
}
/** Next running number for a sales receipt (its own sequence). */
async function nextReceiptNumber(): Promise<string> {
  return String((await pool.query(`SELECT nextval('finance_receipt_seq')::bigint AS n`)).rows[0].n);
}

// ── Invoices ─────────────────────────────────────────────────────────────────
type DocInput = {
  customerId?: number | null; customerName: string;
  items: LineItem[]; discountFils?: number; shippingFils?: number;
  message?: string;
  // Party details echoed on the receipt (guest-of-honour / baby name + theme + age).
  eventFor?: string | null; theme?: string | null; age?: string | null;
  // Party START time shown on the receipt, "HH:MM" 24h (the "date" is the event date).
  eventTime?: string | null;
  // Free-text delivery address (villa / building / place name) for the team; flows
  // through to the event's location_note. Not title-cased — it's an address.
  addressNote?: string | null;
  // Customer hasn't fixed a date yet → show "TBD" on the receipt + event.
  dateTbd?: boolean;
  // The celebration type id (CELEBRATION_TYPES) carried onto the converted event,
  // so a manual booking is not always a kids birthday. Defaults to 'kids'.
  celebrationType?: string | null;
  // The day the customer BOOKED/paid (money-in) — distinct from the event date.
  // Basis for all money + ad calculations. Defaults to today when omitted.
  bookedOn?: string | null;
};

export async function createInvoice(d: DocInput & { dueDate?: string | null; issueDate?: string | null; status?: string; commissionRep?: string | null }) {
  const { subtotal, total } = computeTotals(d.items, d.discountFils ?? 0, d.shippingFils ?? 0);
  const number = await nextInvoiceNumber();
  const { rows } = await pool.query(
    `INSERT INTO finance_invoices (number, customer_id, customer_name, issue_date, due_date, line_items, subtotal_fils, discount_fils, shipping_fils, total_fils, status, message, commission_rep, event_for, theme, age, event_time, location_note)
     VALUES ($1,$2,$3,COALESCE($4,current_date),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
    [number, d.customerId ?? null, titleCaseName(d.customerName), d.issueDate ?? null, d.dueDate ?? null, JSON.stringify(d.items), subtotal, d.discountFils ?? 0, d.shippingFils ?? 0, total, d.status ?? 'sent', d.message ?? null, d.commissionRep ?? null, d.eventFor ? titleCaseName(d.eventFor) : null, d.theme ? titleCaseName(d.theme) : null, d.age ?? null, d.eventTime ?? null, d.addressNote ?? null],
  );
  return decorateInvoice(rows[0]);
}

export async function listInvoices() {
  const { rows } = await pool.query(`SELECT * FROM finance_invoices ORDER BY issue_date DESC, id DESC`);
  const list = rows.map(decorateInvoice);
  // Paid = money actually collected (incl. partial); Unpaid = outstanding balance.
  const paid = list.reduce((s, i) => s + (i.amount_paid_fils ?? 0), 0);
  const unpaid = list.reduce((s, i) => s + (i.balanceFils ?? 0), 0);
  return { invoices: list, paidFils: paid, paidDisplay: formatAed(paid), unpaidFils: unpaid, unpaidDisplay: formatAed(unpaid) };
}

export async function setInvoiceStatus(id: number, status: string) {
  // Marking paid settles the paid amount so Cash + A/R stay right.
  const { rows } = await pool.query(
    `UPDATE finance_invoices
        SET status = $2,
            paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END,
            -- Audit 11 Dec: only 'paid' changes the money; draft/sent/viewed keep what was already
            -- collected (a part-paid invoice set to 'sent' lost its AED 3,000). Use setInvoicePaidAmount to change it.
            amount_paid_fils = CASE WHEN $2 = 'paid' THEN total_fils ELSE amount_paid_fils END,
            remind_daily = CASE WHEN $2 = 'paid' THEN FALSE ELSE remind_daily END
      WHERE id = $1 RETURNING *`,
    [id, status],
  );
  return rows[0] ? decorateInvoice(rows[0]) : null;
}

/** Set the absolute amount the customer has paid on an invoice (owner entry).
 *  Fully-paid → 'paid'; part-paid → 'partial'; zero → 'sent'. */
export async function setInvoicePaidAmount(id: number, paidFils: number) {
  const p = Math.max(0, Math.round(paidFils));
  const { rows } = await pool.query(
    `UPDATE finance_invoices
        SET amount_paid_fils = LEAST(total_fils, $2),
            status = CASE WHEN $2 >= total_fils THEN 'paid' WHEN $2 > 0 THEN 'partial' ELSE 'sent' END,
            paid_at = CASE WHEN $2 >= total_fils THEN now() ELSE NULL END,
            remind_daily = CASE WHEN $2 >= total_fils THEN FALSE ELSE remind_daily END
      WHERE id = $1 RETURNING *`,
    [id, p],
  );
  return rows[0] ? decorateInvoice(rows[0]) : null;
}

/** Turn the daily balance reminder (email + WhatsApp + pay link) on/off. */
export async function setInvoiceReminder(id: number, on: boolean) {
  const { rows } = await pool.query(
    `UPDATE finance_invoices SET remind_daily = $2 WHERE id = $1 RETURNING *`,
    [id, on],
  );
  return rows[0] ? decorateInvoice(rows[0]) : null;
}

/** Days to pay an invoice that has no due date (audit 11 Dec). */
export const INVOICE_DEFAULT_TERM_DAYS = 7;

export function decorateInvoice(r: any) {
  const total = Number(r.total_fils);
  const paid = Math.max(0, Number(r.amount_paid_fils ?? 0));
  const balance = Math.max(0, total - paid);
  // node-postgres hands DATE columns back as JS Date objects, so String(d).slice
  // gives garbage ("Mon Mar 03…") — normalise to YYYY-MM-DD from either shape.
  const ymd = (v: any): string | null => {
    if (!v) return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    const s = String(v);
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  };
  // Overdue if past due date and not fully paid. Dubai "today" (UTC+4).
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  let status = r.status as string;
  // Audit 11 Dec: an invoice with no due date (#1642, AED 40,000 since July) was never late.
  // With no due date, it is due INVOICE_DEFAULT_TERM_DAYS after the issue date.
  const issued = ymd(r.issue_date);
  const due = ymd(r.due_date) ?? (issued ? new Date(Date.parse(issued) + INVOICE_DEFAULT_TERM_DAYS * 86_400_000).toISOString().slice(0, 10) : null);
  if (balance <= 0) status = 'paid';
  else if (due && due < today) status = 'overdue';
  else if (paid > 0) status = 'partial'; // part-paid but not yet overdue
  // "Unpaid since" — the issue date is when the bill started running.
  const unpaidSince = ymd(r.issue_date);
  return {
    ...r,
    subtotal_fils: Number(r.subtotal_fils), discount_fils: Number(r.discount_fils), shipping_fils: Number(r.shipping_fils),
    total_fils: total, totalDisplay: formatAed(total),
    amount_paid_fils: paid, paidDisplay: formatAed(paid),
    balanceFils: balance, balanceDisplay: formatAed(balance),
    remindDaily: Boolean(r.remind_daily),
    unpaidSince,
    lineItems: itemsWithAmount(Array.isArray(r.line_items) ? r.line_items : []),
    status,
    overdueDays: status === 'overdue' && due ? Math.floor((Date.parse(today) - Date.parse(due)) / 86_400_000) : 0,
  };
}

// ── Sales receipts (paid → Cash on hand) ─────────────────────────────────────
export async function createReceipt(d: DocInput & { date?: string | null; paidWith?: string; commissionRep?: string | null }) {
  const { subtotal, total } = computeTotals(d.items, d.discountFils ?? 0, d.shippingFils ?? 0);
  const number = await nextReceiptNumber();
  const { rows } = await pool.query(
    `INSERT INTO finance_receipts (number, customer_id, customer_name, date, booked_on, line_items, subtotal_fils, discount_fils, shipping_fils, total_fils, paid_with, message, event_for, theme, age, event_time, date_tbd, commission_rep, location_note, celebration_type)
     VALUES ($1,$2,$3,COALESCE($4,(now() AT TIME ZONE 'Asia/Dubai')::date),COALESCE($20::date,(now() AT TIME ZONE 'Asia/Dubai')::date),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [number, d.customerId ?? null, titleCaseName(d.customerName), d.date ?? null, JSON.stringify(d.items), subtotal, d.discountFils ?? 0, d.shippingFils ?? 0, total, d.paidWith ?? 'Cash', d.message ?? null, d.eventFor ? titleCaseName(d.eventFor) : null, d.theme ? titleCaseName(d.theme) : null, d.age ?? null, d.eventTime ?? null, d.dateTbd ?? false, d.commissionRep ?? null, d.addressNote ?? null, d.celebrationType ?? 'kids', d.bookedOn ?? null],
  );
  // An upcoming sale becomes an operational event automatically, so it shows on
  // the schedule/board. No-op for past-dated receipts. Never blocks the receipt.
  // Then, a sale that stays a bare receipt (no order/event behind it) and came from a
  // WhatsApp chat is linked to that chat and reported to Meta once (whatsappPurchase.ts).
  const receiptId = Number(rows[0].id);
  void ensureEventForReceipt(receiptId).catch(() => null)
    .then(() => import('./whatsappPurchase.js'))
    .then(({ reportReceiptPurchase }) => reportReceiptPurchase(receiptId))
    .catch((e) => console.error('[wa-purchase] receipt failed:', (e as Error).message));
  return decorateReceipt(rows[0]);
}

/**
 * Record a paid order as a sales receipt on the Sales page, so every order —
 * from the website, the app, the shop, or a manual pay-link — shows up here as
 * a sale the moment it is paid. Called from inside the confirmation transaction;
 * wrapped in a SAVEPOINT so a finance hiccup can never roll back a paid booking.
 * Idempotent by order_id (a replayed webhook adds no second sale). Tips are not
 * sales and are skipped by the caller.
 */
export async function recordSaleFromOrder(
  db: PoolClient,
  order: {
    id: string; kind?: string; source?: string | null;
    cart?: any; quote?: any; total_fils?: unknown; customer_id?: string | null;
  },
): Promise<void> {
  await db.query('SAVEPOINT fin_sale');
  try {
    const exists = await db.query(`SELECT 1 FROM finance_receipts WHERE order_id = $1`, [order.id]);
    if (exists.rows[0]) { await db.query('RELEASE SAVEPOINT fin_sale'); return; }

    const cart = (order.cart ?? {}) as Record<string, any>;
    const quote = (order.quote ?? {}) as Record<string, any>;

    const cust = order.customer_id
      ? (await db.query(`SELECT name, phone, email FROM customers WHERE id = $1`, [order.customer_id])).rows[0]
      : null;
    const customerName = cust?.name || 'Customer';

    // Mirror the paying customer into the finance customer book, deduped by phone
    // (or email/name), so they appear in the dashboard Customers list like any
    // stored customer — and link this receipt to that profile. Never duplicated.
    let financeCustomerId: number | null = null;
    // A historical (QuickBooks) customer stored as "050…" / "+971 50…" is the same
    // person as an app customer "97150…" — match on the last 9 digits first so
    // they aren't duplicated under a differently-formatted dedupe key.
    const digits = String(cust?.phone ?? '').replace(/\D/g, '');
    if (cust && digits.length >= 9) {
      const hit = await db.query<{ id: number }>(
        `SELECT id FROM historical_customers
          WHERE right(regexp_replace(COALESCE(phone,''),'[^0-9]','','g'),9) = $1
             OR right(regexp_replace(COALESCE(phone_alt,''),'[^0-9]','','g'),9) = $1
          ORDER BY id LIMIT 1`,
        [digits.slice(-9)],
      );
      if (hit.rows[0]) {
        financeCustomerId = Number(hit.rows[0].id);
        await db.query(
          `UPDATE historical_customers SET email = COALESCE(email, $2) WHERE id = $1`,
          [financeCustomerId, cust.email ?? null],
        );
      }
    }
    if (cust && financeCustomerId == null) {
      const dedupe = (
        String(cust.phone ?? '').replace(/\D/g, '') ||
        String(cust.email ?? '').toLowerCase() ||
        customerName.toLowerCase()
      ).slice(0, 200);
      const up = await db.query(
        `INSERT INTO historical_customers (full_name, phone, email, dedupe_key, source)
         VALUES ($1,$2,$3,$4,'checkout')
         ON CONFLICT (dedupe_key) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           email = COALESCE(EXCLUDED.email, historical_customers.email)
         RETURNING id`,
        [customerName, cust.phone ?? null, cust.email ?? null, dedupe],
      );
      financeCustomerId = up.rows[0]?.id ?? null;
    }

    // Theme as a readable name (or "Custom theme" when the customer asked for one).
    let theme: string | null = null;
    if (cart.themeId) {
      const th = await db.query(`SELECT name FROM themes WHERE id = $1`, [cart.themeId]);
      theme = th.rows[0]?.name ?? null;
    } else if (cart.customTheme) {
      theme = 'Custom theme';
    }

    // Split the priced lines into items / discount / shipping so the receipt
    // mirrors the order exactly. Falls back to shop cart items when there is no
    // booking quote.
    const items: LineItem[] = [];
    let discount = 0, shipping = 0;
    const discountLabels: string[] = [];
    if (Array.isArray(quote.lines) && quote.lines.length) {
      // Two quote shapes flow through here: the booking quote (label / amountFils
      // / kind, with delivery & discount as their own lines) and the shop quote
      // (name / unitFils, with delivery & discount carried as separate totals).
      for (const l of quote.lines) {
        const qty = Number(l.quantity ?? 1) || 1;
        const label = l.label ?? l.name ?? 'Item';
        const amt = l.amountFils != null ? Number(l.amountFils) : Number(l.unitFils ?? 0) * qty;
        if (l.kind === 'discount') { discount += Math.abs(amt); if (l.label) discountLabels.push(String(l.label)); }
        else if (l.kind === 'delivery') shipping += amt;
        else items.push({ name: String(label).slice(0, 200), qty, priceFils: Math.round(amt / qty) });
      }
      // Shop quotes keep delivery / discount as totals rather than lines — fold
      // them in only when there was no such line (never double-count a booking).
      const hasLine = (k: string) => quote.lines.some((l: any) => l.kind === k);
      if (!hasLine('delivery') && Number(quote.deliveryFils) > 0) shipping += Number(quote.deliveryFils);
      if (!hasLine('discount') && Number(quote.discountFils) > 0) discount += Number(quote.discountFils);
    } else if (Array.isArray(cart.items)) {
      for (const it of cart.items) {
        const qty = Number(it.quantity ?? 1) || 1;
        items.push({
          name: String(it.name ?? it.title ?? 'Item').slice(0, 200),
          qty,
          priceFils: Number(it.unitPriceFils ?? it.priceFils ?? 0),
        });
      }
    }
    const subtotal = items.reduce((s, i) => s + Math.round(i.qty * i.priceFils), 0);
    const total = Number(order.total_fils ?? subtotal - discount + shipping);

    const source =
      order.source === 'manual' ? 'manual' : order.kind === 'shop' ? 'shop' : 'app';
    const number = String(
      (await db.query(`SELECT nextval('finance_receipt_seq')::bigint AS n`)).rows[0].n,
    );

    // The real payment method the customer used, from the provider payment on
    // this order (Tabby / Tamara / Stripe / …). Falls back to a generic label.
    const payRow = await db.query<{ provider: string }>(
      `SELECT provider FROM payments WHERE order_id = $1
        ORDER BY (status IN ('paid','captured','succeeded','authorized')) DESC, updated_at DESC LIMIT 1`,
      [order.id],
    );
    const paidWith = paymentMethodLabel(payRow.rows[0]?.provider) ?? 'Card';

    await db.query(
      `INSERT INTO finance_receipts
         (number, customer_id, customer_name, date, booked_on, line_items, subtotal_fils, discount_fils,
          shipping_fils, total_fils, paid_with, source, order_id, event_for, theme, age, discount_label)
       VALUES ($1,$2,$3,COALESCE($4::date,(now() AT TIME ZONE 'Asia/Dubai')::date),(now() AT TIME ZONE 'Asia/Dubai')::date,$5,$6,$7,$8,$9,$15,$10,$11,$12,$13,$14,$16)
       ON CONFLICT (order_id) WHERE order_id IS NOT NULL DO NOTHING`,
      [
        number, financeCustomerId, customerName, cart.eventDate ?? null, JSON.stringify(items),
        subtotal, discount, shipping, total, source, order.id,
        cart.eventFor ?? null, theme, cart.ageBand ?? null, paidWith,
        discountLabels.length ? discountLabels.join(' + ').slice(0, 200) : null,
      ],
    );
    await db.query('RELEASE SAVEPOINT fin_sale');
  } catch (err) {
    // A finance failure must never abort a paid booking — roll back just this
    // sale and let the confirmation carry on. But it must NOT be silent: the
    // money came in and the sale isn't on the books, so log it and raise a
    // deduped ops alert. The reconcile sweep's backfillMissingSales will re-post
    // it automatically on the next pass; this alert is the human-visible signal
    // in the meantime. Best-effort — a secondary failure here still can't abort
    // the booking (the savepoint rollback already kept the outer txn usable).
    console.error(`[finance] recordSaleFromOrder failed for order ${order.id}:`, (err as Error).message);
    await db.query('ROLLBACK TO SAVEPOINT fin_sale').catch(() => {});
    await db
      .query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         SELECT NULL, 'ops_alert', 'sale_post_failed', now(), $1
          WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE template = 'sale_post_failed' AND payload->>'orderId' = $2)`,
        [JSON.stringify({ orderId: order.id }), order.id],
      )
      .catch(() => {});
  }
}

/**
 * Backfill: post every paid order (booking / add-on / shop / manual link) that
 * isn't yet on the Sales page. Fixes orders paid before the auto-sale hook
 * existed — e.g. a shop order that never appeared in Sales. Idempotent.
 */
export async function backfillMissingSales(): Promise<{ posted: number; considered: number }> {
  const { rows } = await pool.query(
    `SELECT o.id, o.kind, o.source, o.cart, o.quote, o.total_fils, o.customer_id
       FROM orders o
      -- Only fully 'paid' orders: a refunded / partly refunded order whose receipt
      -- was deleted on purpose (before the receipt_deleted marker existed) must
      -- never be re-posted as a fresh, un-refunded sale on an old day.
      WHERE o.status = 'paid' AND o.kind IN ('booking','addon','shop')
        -- A 'converted' order is the synthetic booking minted FROM an existing
        -- upcoming receipt; that receipt already carries the money (with a NULL
        -- order_id), so backfilling would post the same sale a second time and
        -- overstate Cash on Hand. Skip them.
        AND o.source IS DISTINCT FROM 'converted'
        -- Orders minted FROM QuickBooks history (qbBacklogToEvents) carry no money
        -- of their own: the sale is already the QuickBooks receipt. Backfilling them
        -- posted 35 duplicate receipts (AED 107k) dated 9 Nov 2026 — never again.
        AND o.source IS DISTINCT FROM 'quickbooks_import'
        -- The owner deleted this order's receipt on purpose — never re-post it.
        AND NOT EXISTS (SELECT 1 FROM app_kv k WHERE k.k = 'receipt_deleted:' || o.id)
        -- Audit 11 Dec: the money already went back at the provider (order still says
        -- 'paid', e.g. EVT-ORD-000029) — posting it would count refunded money as a sale.
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id
              AND (p.status = 'refunded' OR (p.captured_fils > 0 AND p.refunded_fils >= p.captured_fils)))
        AND NOT EXISTS (SELECT 1 FROM finance_receipts r WHERE r.order_id = o.id)
        -- Same money already on the books through the order's EVENT (a receipt
        -- linked by event_id, e.g. an imported or converted booking) — skip.
        AND NOT EXISTS (
          SELECT 1 FROM finance_receipts r JOIN events e ON e.id = r.event_id
           WHERE e.order_id = o.id)
        -- An ADD-ON is merged into its event's EXISTING receipt (no receipt under
        -- the add-on's own order_id), so the NOT EXISTS above doesn't see it and
        -- backfill would post the add-on total a SECOND time, overstating Cash on
        -- Hand. Skip any add-on whose event already carries a receipt (merged); a
        -- genuinely un-posted add-on would have a receipt under its own id and was
        -- already excluded above.
        -- A merged add-on keeps the receipt's ORIGINAL booked_on, but its money is
        -- reported on the add-on's own day (owner rule: every dirham on the day it
        -- entered): confirm.ts applyAddonOrder writes a receipt_addon_money row and
        -- every money report sums the receipt_money_by_day view (schema.sql).
        AND NOT (o.kind = 'addon' AND o.event_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM finance_receipts r
           WHERE r.event_id = o.event_id
              OR r.order_id = (SELECT e.order_id FROM events e WHERE e.id = o.event_id)))
      ORDER BY o.created_at`,
  );
  let posted = 0;
  for (const o of rows) {
    await withTransaction(async (db) => { await recordSaleFromOrder(db, o as any); }).catch(() => {});
    const chk = await pool.query(`SELECT 1 FROM finance_receipts WHERE order_id = $1`, [o.id]);
    if (chk.rows[0]) {
      posted++;
      // A late-posted sale is booked on the day the ORDER was placed, not the day
      // the backfill happened to run — otherwise old sales pile up on "today".
      await pool.query(
        `UPDATE finance_receipts r SET booked_on = (o.created_at AT TIME ZONE 'Asia/Dubai')::date
           FROM orders o
          WHERE r.order_id = $1 AND o.id = r.order_id
            AND (o.created_at AT TIME ZONE 'Asia/Dubai')::date < r.booked_on`,
        [o.id],
      ).catch(() => {});
    }
  }
  return { posted, considered: rows.length };
}

/**
 * Turn a sale into an operational Event so it shows on the schedule/board.
 *
 * Only for a receipt dated today or later (an upcoming booking) that isn't
 * already linked to an event. Builds the customer + a booking order (tagged
 * source 'converted' so it never double-counts against CEO revenue — the money
 * already lives in the receipt) + the event + its booked-item lines. The party
 * time comes from the receipt (17:00–21:00 only as a fallback when the receipt
 * has none); location is a placeholder the team completes on the job. Idempotent.
 * Returns the new event id, or null when nothing was created.
 */
/**
 * Reconcile an already-converted receipt's paid line items with its event.
 *
 * `ensureEventForReceipt` copies line items into `event_services` ONLY on the
 * first conversion. So when a service is later added to (or its quantity changed
 * on) a PAID receipt, that item never reached the event page and never became a
 * prep task — the real 2026-09-12 incident (a customer's extra tables & chairs
 * were paid for on the receipt but nobody prepared them). This owns the
 * `source='converted'` rows: it inserts items now on the receipt but missing
 * from the event, updates changed quantities/prices, removes converted rows no
 * longer on the receipt, and — when anything changed — regenerates the prep
 * tasks (which auto-assigns e.g. tables & chairs to the tables/chairs person and
 * escalates anything nobody can take). Add-ons booked through the app
 * (`source='addon'`) are left untouched. Returns what changed for reporting.
 */
export async function syncReceiptServices(
  receiptId: number,
): Promise<{ eventId: string | null; added: string[]; updated: string[]; removed: string[] }> {
  const empty = { eventId: null as string | null, added: [] as string[], updated: [] as string[], removed: [] as string[] };
  // Only reconcile a live, upcoming event — never a past or cancelled one, so a
  // late edit to old/converted-history receipts can't fire prep alerts on a job
  // that already happened. (When an edit moves a past event to a future date,
  // updateReceipt bumps events.event_date BEFORE calling us, so this still runs.)
  const dubaiToday = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
  const { rows } = await pool.query(
    `SELECT r.event_id, r.line_items, e.order_id
       FROM finance_receipts r
       JOIN events e ON e.id = r.event_id
      WHERE r.id = $1 AND e.event_date >= $2::date AND e.phase <> 'Cancelled'`,
    [receiptId, dubaiToday],
  );
  const r = rows[0];
  if (!r || !r.event_id) return empty;
  const eventId: string = r.event_id;
  const orderId: string | null = r.order_id ?? null;
  const items: any[] = Array.isArray(r.line_items) ? r.line_items : [];

  // Desired 'converted' services, AGGREGATED by normalized label: two paid lines
  // with the same name (e.g. two "Table" lines) sum into one row, so no line's
  // quantity/price is lost and the reconcile is idempotent (a Map keyed by label
  // that took "last wins" would drop the first line and never settle).
  const desired = new Map<string, { label: string; qty: number; amount: number }>();
  for (const it of items) {
    const label = String(it.name ?? 'Item').slice(0, 200);
    const key = label.trim().toLowerCase();
    if (!key) continue;
    const qty = Number(it.qty ?? 1) || 1;
    const amount = Number(it.priceFils ?? 0) || 0;
    const cur = desired.get(key);
    if (cur) { cur.qty += qty; cur.amount += amount; }
    else desired.set(key, { label, qty, amount });
  }

  const added: string[] = [];
  const updated: string[] = [];
  const removed: string[] = [];

  await withTransaction(async (db) => {
    const existRes = await db.query<{ id: number; label: string; quantity: number; amount_fils: number }>(
      `SELECT id, label, quantity, amount_fils FROM event_services
        WHERE event_id = $1 AND source = 'converted' ORDER BY id`,
      [eventId],
    );
    const seen = new Set<string>();
    for (const row of existRes.rows) {
      const key = String(row.label ?? '').trim().toLowerCase();
      const want = desired.get(key);
      if (!want) {
        // No longer on the receipt → drop it.
        await db.query(`DELETE FROM event_services WHERE id = $1`, [row.id]);
        removed.push(row.label);
        continue;
      }
      if (seen.has(key)) {
        // A duplicate 'converted' row for a label we've already reconciled
        // (ensureEventForReceipt made one row per line) → collapse silently; it
        // isn't a real removal and doesn't change the prepared service set.
        await db.query(`DELETE FROM event_services WHERE id = $1`, [row.id]);
        continue;
      }
      seen.add(key);
      if (Number(row.quantity) !== want.qty || Number(row.amount_fils) !== want.amount) {
        await db.query(`UPDATE event_services SET quantity = $2, amount_fils = $3 WHERE id = $1`,
          [row.id, want.qty, want.amount]);
        updated.push(want.label);
      }
    }
    for (const [key, want] of desired) {
      if (seen.has(key)) continue;
      await db.query(
        `INSERT INTO event_services (event_id, service_id, label, quantity, amount_fils, source, order_id)
         VALUES ($1,NULL,$2,$3,$4,'converted',$5)`,
        [eventId, want.label, want.qty, want.amount, orderId],
      );
      added.push(want.label);
    }
  }).catch((e) => console.error('[finance] receipt-service reconcile failed:', (e as Error).message));

  // Regenerate prep only when the SET of services changed (a service appeared or
  // disappeared) — a pure quantity/price correction never changes which tasks
  // are needed, and regenerating would needlessly reset in-progress prep work.
  if (added.length || removed.length) {
    await import('./prep.js')
      .then(({ generatePrepTasks }) => generatePrepTasks(eventId))
      .catch((e) => console.error('[finance] receipt-sync prep regen failed:', (e as Error).message));
  }
  return { eventId, added, updated, removed };
}

/**
 * Comb through every upcoming, converted receipt and reconcile its paid services
 * onto the event (via `syncReceiptServices`), then report what was missing and
 * which prep tasks still have nobody assigned. This is the repair sweep for the
 * gap the owner flagged: services paid on a receipt but absent from the event
 * page / never turned into a task. Safe to run repeatedly (idempotent).
 */
export async function syncAllUpcomingReceipts(): Promise<{
  scanned: number;
  changed: Array<{ eventId: string; date: string; customer: string; added: string[]; updated: string[]; removed: string[] }>;
  unassigned: Array<{ eventId: string; date: string; titles: string[] }>;
}> {
  const today = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10); // Dubai
  const { rows } = await pool.query<{ id: number; event_id: string; date: string; customer_name: string }>(
    `SELECT r.id, r.event_id, to_char(e.event_date,'YYYY-MM-DD') AS date, r.customer_name
       FROM finance_receipts r
       JOIN events e ON e.id = r.event_id
      WHERE e.event_date >= $1::date AND e.phase <> 'Cancelled'
      ORDER BY e.event_date`,
    [today],
  );
  const changed: Array<{ eventId: string; date: string; customer: string; added: string[]; updated: string[]; removed: string[] }> = [];
  for (const row of rows) {
    const res = await syncReceiptServices(row.id).catch(() => null);
    if (res && (res.added.length || res.updated.length || res.removed.length)) {
      changed.push({ eventId: row.event_id, date: row.date, customer: row.customer_name, added: res.added, updated: res.updated, removed: res.removed });
    }
  }
  // Any upcoming event with prep tasks nobody is on — surface them so the owner
  // sees exactly which jobs still need a person.
  const unassignedRes = await pool.query<{ event_id: string; date: string; titles: string[] }>(
    `SELECT pt.event_id, to_char(e.event_date,'YYYY-MM-DD') AS date, array_agg(pt.title ORDER BY pt.title) AS titles
       FROM prep_tasks pt
       JOIN events e ON e.id = pt.event_id
       LEFT JOIN prep_task_staff pts ON pts.task_id = pt.id
      WHERE e.event_date >= $1::date AND e.phase <> 'Cancelled'
        AND pt.status <> 'completed' AND pts.task_id IS NULL
      GROUP BY pt.event_id, e.event_date
      ORDER BY e.event_date`,
    [today],
  );
  return {
    scanned: rows.length,
    changed,
    unassigned: unassignedRes.rows.map((u) => ({ eventId: u.event_id, date: u.date, titles: u.titles })),
  };
}

export async function ensureEventForReceipt(
  receiptId: number,
  opts: { skipLifecycle?: boolean } = {},
): Promise<string | null> {
  const { rows } = await pool.query(
    `SELECT r.*, to_char(r.date,'YYYY-MM-DD') AS date_str,
            hc.phone AS hc_phone, hc.email AS hc_email, hc.emirate AS hc_emirate
       FROM finance_receipts r
       LEFT JOIN historical_customers hc
         ON hc.id = r.customer_id OR (r.customer_id IS NULL AND lower(hc.full_name) = lower(r.customer_name))
      WHERE r.id = $1`,
    [receiptId],
  );
  const r = rows[0];
  if (!r) return null;
  if (r.event_id) return r.event_id; // already converted
  // The receipt's ORDER may already have its event (an app booking, an add-on, or
  // a re-posted sale) — link to it instead of minting a duplicate event + order
  // (audit 2026-11-10: editing such a receipt created a second party).
  if (r.order_id) {
    const ex = await pool.query<{ id: string }>(
      `SELECT e.id FROM events e WHERE e.order_id = $1
        UNION SELECT o.event_id FROM orders o WHERE o.id = $1 AND o.event_id IS NOT NULL
        LIMIT 1`,
      [r.order_id],
    );
    if (ex.rows[0]?.id) {
      await pool.query(`UPDATE finance_receipts SET event_id = $2 WHERE id = $1 AND event_id IS NULL`, [receiptId, ex.rows[0].id]);
      return ex.rows[0].id;
    }
  }
  const dateStr: string | null = r.date_str ?? null;
  // Dubai "today" (UTC+4) — at 00:00–04:00 Dubai a UTC date would still call
  // yesterday's party "upcoming" and send a confirmation for it.
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  if (!dateStr || dateStr < today) return null; // only upcoming sales become events

  let linkedMeanwhile = null as string | null;
  const newEventId = await withTransaction(async (db) => {
    // Lock the receipt so two concurrent callers (create + edit, sweep) can't
    // both mint an event + order for the same sale. Second caller sees the link.
    const lock = await db.query<{ event_id: string | null }>(
      `SELECT event_id FROM finance_receipts WHERE id = $1 FOR UPDATE`, [receiptId],
    );
    if (!lock.rows[0]) return null;
    if (lock.rows[0].event_id) { linkedMeanwhile = lock.rows[0].event_id; return null; }
    // Customer in the app customers table (find by phone/name, else create).
    const phone = String(r.hc_phone ?? '').trim() || '00000000';
    const name = String(r.customer_name ?? 'Customer').trim() || 'Customer';
    const email = r.hc_email ?? null;
    let customerId: string;
    // Match by PHONE when we have a real one; fall back to the name only when
    // there is no phone — two different customers can share a name (audit).
    const hasPhone = phone.replace(/\D/g, '').length >= 7 && phone !== '00000000';
    const found = hasPhone
      // Last 9 digits of the normalised number: "+971 50…", "050…" and "97150…" are one customer.
      ? await db.query(
          `SELECT id FROM customers WHERE right(regexp_replace(phone,'[^0-9]','','g'),9) = right(regexp_replace($1,'[^0-9]','','g'),9) LIMIT 1`,
          [phone],
        )
      : await db.query(`SELECT id FROM customers WHERE lower(name) = lower($1) LIMIT 1`, [name]);
    if (found.rows[0]) customerId = found.rows[0].id;
    else {
      customerId = `CUST-${randomBytes(4).toString('hex').toUpperCase()}`;
      await db.query(`INSERT INTO customers (id, name, phone, email) VALUES ($1,$2,$3,$4)`, [customerId, name, phone, email]);
    }

    // Best-effort match of package + theme from the sale.
    const items = Array.isArray(r.line_items) ? r.line_items : [];
    let packageId: string | null = null;
    for (const it of items) {
      const pk = await db.query(`SELECT id FROM packages WHERE lower(name) = lower($1) LIMIT 1`, [String(it.name ?? '')]);
      if (pk.rows[0]) { packageId = pk.rows[0].id; break; }
    }
    let themeId: string | null = null;
    if (r.theme) {
      const th = await db.query(`SELECT id FROM themes WHERE lower(name) = lower($1) LIMIT 1`, [String(r.theme)]);
      themeId = th.rows[0]?.id ?? null;
    }
    // Sweep 12 Dec (EV-2026-0324: «Sweihan, Abu Dhabi» booked as Dubai, the customer book's emirate): the party's own
    // address on the receipt decides first, then the customer's emirate, and «Dubai» only when nothing says.
    const typed = String(r.city ?? r.hc_emirate ?? '').trim();
    const fromNote = addressEmirate(r.location_note ?? null);
    const emirate = fromNote ?? normalizeEmirate(typed) ?? (typed || 'Dubai');
    if (fromNote && typed && emirateClash(typed, r.location_note ?? null)) console.warn(`[convert] receipt ${receiptId}: customer emirate ${typed}, party address reads ${fromNote}: using ${fromNote}`);
    const total = Number(r.total_fils) || 0;

    const orderId = await nextOrderId(db);
    await db.query(
      `INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote, source)
       VALUES ($1,'booking',$2,'paid',$3,$4,'{}'::jsonb,'converted')`,
      [orderId, customerId, total, JSON.stringify({ converted: true, eventDate: dateStr, emirate, eventFor: r.event_for ?? null, themeId })],
    );

    const eventId = await nextEventId(db);
    // Use the receipt's real party time (kept as "HH:MM" 24h text on the receipt)
    // so the confirmation email + WhatsApp — sent immediately below — show the
    // correct time. Only fall back to the 17:00–21:00 placeholder when the
    // receipt has no valid time. End time = start + 4h (mirrors the placeholder
    // span and the receipt-edit logic in updateReceipt).
    const rawTime = String(r.event_time ?? '').trim();
    const startTime = Number.isNaN(parseHour(rawTime)) ? '17:00' : rawTime;
    // Clamp the end at 24:00 (midnight) — a 21:00 start + 4h would otherwise be
    // "25:00", which is not a valid clock time and breaks the auto-complete sweep.
    const endTime = Number.isNaN(parseHour(rawTime)) ? '21:00' : formatHour24(Math.min(24, parseHour(rawTime) + 4));
    await db.query(
      `INSERT INTO events
         (id, order_id, customer_id, celebration_type, package_id, theme_id, custom_theme,
          event_date, start_time, base_end_time, extra_hours, children_count, emirate,
          address, map_lat, map_lng, phase, location_note, date_tbd)
       VALUES ($1,$2,$3,$9,$4,$5,false,$6,$10,$11,0,0,$7,'{}'::jsonb,0,0,'Booking Confirmed',$8,$12)`,
      // date_tbd carried from the receipt: a "date not decided yet" receipt must
      // NOT become a real party dated today (audit 2026-11-10).
      [eventId, orderId, customerId, packageId, themeId, dateStr, emirate, r.location_note ?? null, r.celebration_type ?? 'kids', startTime, endTime, Boolean(r.date_tbd)],
    );

    // Booked items → event_services so the job shows what's going out.
    for (const it of items) {
      await db.query(
        `INSERT INTO event_services (event_id, service_id, label, quantity, amount_fils, source, order_id)
         VALUES ($1,NULL,$2,$3,$4,'converted',$5)`,
        [eventId, String(it.name ?? 'Item').slice(0, 200), Number(it.qty ?? 1) || 1, Number(it.priceFils ?? 0), orderId],
      );
    }
    await db.query(`UPDATE finance_receipts SET event_id = $2 WHERE id = $1 AND event_id IS NULL`, [receiptId, eventId]);
    return eventId;
  }).catch(() => null);
  // Another caller converted it while we waited on the lock — return its event
  // without re-running prep/staffing/lifecycle (they already ran for it).
  if (linkedMeanwhile) return linkedMeanwhile;

  // A converted sale is now a real event — give it the same automatic treatment
  // as a booked party: generate + fair-assign its preparation tasks, and assign
  // the day-of crew. Best-effort and post-commit, so it appears in the prep list
  // and is distributed to staff without anyone pressing "Generate prep".
  if (newEventId) {
    // Owner task 10: link the hand-made booking to the customer's WhatsApp chat and the ad it
    // came from, and report the booking to Meta so the ads learn from it.
    if (String(r.source ?? '') !== 'quickbooks') void import('./manualAttribution.js').then(({ attributeManualBooking }) => attributeManualBooking(newEventId!)).catch((e) => console.error('[manual-attr] failed:', (e as Error).message));
    // Owner task 8: reserve the party's equipment (castles, carts…) so nothing is double-booked.
    if (String(r.source ?? '') !== 'quickbooks') void import('./manualReserve.js').then(({ reserveForManualEvent }) => reserveForManualEvent(newEventId!)).catch((e) => console.error('[manual-reserve] failed:', (e as Error).message));
    void import('./prep.js').then(({ generatePrepTasks }) => generatePrepTasks(newEventId)).catch((e) => console.error('[prep] convert auto-generate failed:', (e as Error).message));
    void import('./staffing.js').then(({ assignStaffForEvent }) => assignStaffForEvent(newEventId)).catch((e) => console.error('[staffing] convert auto-assign failed:', (e as Error).message));
    // Same customer notification lifecycle as an app booking (confirmation now,
    // reminder 3 days before, event-day, feedback after) — but NOT for bulk
    // QuickBooks history imports (those are past sales already known to the
    // customer). enqueueBookingLifecycle self-guards on a valid email + real date.
    if (!opts.skipLifecycle && String(r.source ?? '') !== 'quickbooks') {
      void import('./lifecycle.js')
        .then(({ enqueueBookingLifecycle }) => enqueueBookingLifecycle(newEventId!))
        .then(async (res) => {
          console.log(`[lifecycle] ${newEventId}: scheduled [${res.scheduled.join(', ') || '—'}]${res.skipped ? ' — ' + res.skipped : ''}`);
          // Send the just-queued confirmation NOW instead of waiting up to the
          // next 5-minute sweep — the owner wants the customer emailed the moment
          // the receipt is made. Best-effort; the sweep is the safety net.
          if (res.scheduled.includes('booking_confirmation')) {
            const { deliverPendingNotifications } = await import('./notify.js');
            const out = await deliverPendingNotifications();
            console.log(`[lifecycle] ${newEventId}: immediate deliver → ${out.emails} email(s)`);
          }
        })
        .catch((e) => console.error('[lifecycle] convert enqueue failed:', (e as Error).message));
    }
  }
  return newEventId;
}

/** One-time (and safe to re-run): convert every upcoming sale that has no event yet. */
export async function convertUpcomingReceiptsToEvents(
  opts: { skipLifecycle?: boolean } = {},
): Promise<{ created: string[]; considered: number }> {
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10); // Dubai date
  const { rows } = await pool.query(
    `SELECT id FROM finance_receipts WHERE event_id IS NULL AND date >= $1 ORDER BY date`,
    [today],
  );
  const created: string[] = [];
  for (const row of rows) {
    const ev = await ensureEventForReceipt(row.id, opts);
    if (ev) created.push(ev);
  }
  return { created, considered: rows.length };
}

/**
 * One-time: turn the migrated QuickBooks sale lines (historical_orders) into
 * real sales-receipt records grouped by document number, so the whole sales
 * history shows in the Sales receipts list. Marked source='quickbooks' so it
 * does NOT double-count against the Cash on hand opening balance. Idempotent.
 */
export async function importReceiptsFromHistory() {
  const { rows } = await pool.query(
    `SELECT doc_number, customer_name, to_char(txn_date, 'YYYY-MM-DD') AS txn_date, product, memo, total_fils
       FROM historical_orders
      WHERE doc_number IS NOT NULL AND doc_number <> '' AND txn_date IS NOT NULL
        -- QuickBooks Invoices are AR (reconcileInvoicesFromHistory owns them) and
        -- Payments are money against those invoices — neither is a sales receipt.
        AND COALESCE(txn_type, '') NOT IN ('Invoice', 'Payment')
        -- Never resurrect a number that is an invoice or was deliberately deleted.
        AND NOT EXISTS (SELECT 1 FROM finance_invoices i WHERE i.number = historical_orders.doc_number)
        AND NOT EXISTS (SELECT 1 FROM finance_deleted_docs d WHERE d.number = historical_orders.doc_number)
      ORDER BY doc_number, id`,
  );
  const groups = new Map<string, { customer: string; date: string; lines: any[] }>();
  for (const r of rows) {
    const key = String(r.doc_number);
    if (!groups.has(key)) groups.set(key, { customer: r.customer_name || 'Customer', date: String(r.txn_date).slice(0, 10), lines: [] });
    groups.get(key)!.lines.push(r);
  }
  // Numbers the owner deleted on purpose — never re-create them.
  const deletedR = await pool.query(`SELECT number FROM finance_deleted_docs WHERE doc_type = 'receipt'`);
  const deletedRSet = new Set(deletedR.rows.map((r: any) => String(r.number)));
  let inserted = 0;
  for (const [doc, g] of groups) {
    if (deletedRSet.has(doc)) continue;
    const items: LineItem[] = [];
    let discount = 0, shipping = 0;
    for (const l of g.lines) {
      const text = `${l.product ?? ''} ${l.memo ?? ''}`.toLowerCase();
      const amt = Number(l.total_fils);
      if (/discount/.test(text)) discount += Math.abs(amt);
      else if (/shipping|delivery/.test(text)) shipping += amt;
      else items.push({ name: (l.product || l.memo || 'Item').slice(0, 200), qty: 1, priceFils: amt });
    }
    const subtotal = items.reduce((s, i) => s + i.priceFils, 0);
    const total = subtotal - discount + shipping;
    const res = await pool.query(
      `INSERT INTO finance_receipts (number, customer_name, date, line_items, subtotal_fils, discount_fils, shipping_fils, total_fils, paid_with, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Cash','quickbooks')
       ON CONFLICT (number) DO NOTHING`, // never rename/overwrite a live receipt
      [doc, g.customer, g.date, JSON.stringify(items), subtotal, discount, shipping, total],
    );
    inserted += res.rowCount ?? 0;
  }
  return { receipts: inserted, groups: groups.size };
}

/**
 * Reclassify the QuickBooks 'Invoice'-type documents (which the first migration
 * wrongly folded into Sales receipts) into real INVOICE records. QuickBooks Sales
 * Receipts are always paid → they stay as receipts; QuickBooks Invoices are the
 * billable docs → they become invoices marked 'sent' (unpaid → Accounts
 * Receivable, NOT Cash). Any receipt that was actually one of these invoice
 * documents (same doc number) is removed so nothing is listed twice. Idempotent.
 */
export async function reconcileInvoicesFromHistory() {
  const { rows } = await pool.query(
    `SELECT doc_number, customer_name, to_char(txn_date,'YYYY-MM-DD') AS date, product, memo, total_fils
       FROM historical_orders
      WHERE txn_type = 'Invoice' AND doc_number IS NOT NULL AND doc_number <> '' AND txn_date IS NOT NULL
      ORDER BY doc_number, id`,
  );
  const groups = new Map<string, { customer: string; date: string; lines: any[] }>();
  for (const r of rows) {
    const key = String(r.doc_number);
    if (!groups.has(key)) groups.set(key, { customer: r.customer_name || 'Customer', date: String(r.date).slice(0, 10), lines: [] });
    groups.get(key)!.lines.push(r);
  }
  // Numbers the owner deleted on purpose — never re-create them.
  const deleted = await pool.query(`SELECT number FROM finance_deleted_docs WHERE doc_type = 'invoice'`);
  const deletedSet = new Set(deleted.rows.map((r: any) => String(r.number)));
  let invoices = 0, removedReceipts = 0;
  for (const [doc, g] of groups) {
    if (deletedSet.has(doc)) continue;
    const items: LineItem[] = [];
    let discount = 0, shipping = 0;
    for (const l of g.lines) {
      const text = `${l.product ?? ''} ${l.memo ?? ''}`.toLowerCase();
      const amt = Number(l.total_fils);
      if (/discount/.test(text)) discount += Math.abs(amt);
      else if (/shipping|delivery/.test(text)) shipping += amt;
      else items.push({ name: (l.product || l.memo || 'Item').slice(0, 200), qty: 1, priceFils: amt });
    }
    const subtotal = items.reduce((s, i) => s + i.priceFils, 0);
    const total = subtotal - discount + shipping;
    await pool.query(
      `INSERT INTO finance_invoices (number, customer_name, issue_date, line_items, subtotal_fils, discount_fils, shipping_fils, total_fils, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'sent','quickbooks')
       ON CONFLICT (number) DO UPDATE SET
         customer_name = EXCLUDED.customer_name, line_items = EXCLUDED.line_items,
         subtotal_fils = EXCLUDED.subtotal_fils, discount_fils = EXCLUDED.discount_fils,
         shipping_fils = EXCLUDED.shipping_fils, total_fils = EXCLUDED.total_fils, source = 'quickbooks'`,
      [doc, g.customer, g.date, JSON.stringify(items), subtotal, discount, shipping, total],
    );
    invoices += 1;
    // If this exact document was mis-imported as a Sales receipt, remove it.
    const del = await pool.query(`DELETE FROM finance_receipts WHERE number = $1 AND source = 'quickbooks'`, [doc]);
    removedReceipts += del.rowCount ?? 0;
  }
  // Link every imported invoice to the customer record it belongs to (matched by
  // name), so the contact — phone/email captured from QuickBooks — is available
  // for pay links and reminders. Prefer the record that actually has contact.
  // Link ONLY when the name maps to exactly ONE customer record — never guess
  // between similar/duplicate names (those are left unlinked for review).
  const uniqueName = `
    SELECT lower(btrim(full_name)) AS k, min(id) AS id, count(*) AS n
      FROM historical_customers GROUP BY lower(btrim(full_name)) HAVING count(*) = 1`;
  const linked = await pool.query(`
    UPDATE finance_invoices i SET customer_id = m.id
      FROM (${uniqueName}) m
     WHERE i.customer_id IS NULL AND lower(btrim(i.customer_name)) = m.k`);
  if (linked.rowCount) console.log(`[fix] linked ${linked.rowCount} invoice(s) to their customer (unique-name match)`);
  const linkedR = await pool.query(`
    UPDATE finance_receipts r SET customer_id = m.id
      FROM (${uniqueName}) m
     WHERE r.customer_id IS NULL AND lower(btrim(r.customer_name)) = m.k`);
  if (linkedR.rowCount) console.log(`[fix] linked ${linkedR.rowCount} receipt(s) to their customer (unique-name match)`);
  // How many are still unlinked (ambiguous or no match) — for the owner to review.
  const gaps = await pool.query(`
    SELECT (SELECT count(*) FROM finance_invoices WHERE customer_id IS NULL) AS inv,
           (SELECT count(*) FROM finance_receipts WHERE customer_id IS NULL) AS rec`);
  console.log(`[fix] still unlinked (needs review): ${gaps.rows[0].inv} invoice(s), ${gaps.rows[0].rec} receipt(s)`);
  // Re-point the sequences at the true max per type.
  await pool.query(`SELECT setval('finance_invoice_seq', GREATEST((SELECT COALESCE(MAX(number::bigint),0) FROM finance_invoices WHERE number ~ '^[0-9]+$'),1), true)`).catch(() => {});
  await pool.query(`SELECT setval('finance_receipt_seq', GREATEST((SELECT COALESCE(MAX(number::bigint),0) FROM finance_receipts WHERE number ~ '^[0-9]+$'),1), true)`).catch(() => {});
  return { invoices, removedReceipts };
}

export async function listReceipts(role?: string) {
  // The Owner sees the whole book with the collected total. A Manager sees only
  // the recent + upcoming sales (from the start of last month) and NO income
  // total — money totals are the Owner's alone.
  const ownerView = role === 'owner' || role === undefined;
  const dateFilter = ownerView ? '' : `WHERE r.date >= date_trunc('month', now()) - interval '1 month'`;
  const { rows } = await pool.query(
    `SELECT r.*, hc.id AS hc_id, hc.emirate AS city, hc.phone AS customer_phone, hc.email AS customer_email,
            EXISTS (SELECT 1 FROM events e
                     WHERE (e.id = r.event_id OR (r.order_id IS NOT NULL AND e.order_id = r.order_id))
                       AND (e.phase = 'Cancelled' OR e.cancelled_at IS NOT NULL)) AS event_cancelled
       FROM finance_receipts r
       LEFT JOIN LATERAL (
         SELECT id, emirate, phone, email FROM historical_customers h
          WHERE h.id = r.customer_id
             OR (r.customer_id IS NULL AND lower(h.full_name) = lower(r.customer_name))
          ORDER BY (h.id = r.customer_id) DESC NULLS LAST
          LIMIT 1
       ) hc ON true
      ${dateFilter}
      ORDER BY r.date DESC, r.id DESC`,
  );
  const list = rows.map(decorateReceipt);
  if (!ownerView) return { receipts: list, totalFils: null, totalDisplay: null };
  // Net of refunds — a refunded sale must not inflate "sales collected".
  const total = list.reduce((s, r) => s + (r.netTotalFils ?? r.total_fils), 0);
  return { receipts: list, totalFils: total, totalDisplay: formatAed(total) };
}

export async function deleteReceipt(id: number, outer?: PoolClient) {
  // Deleting only the receipt row would leave the order and any refunds behind —
  // an orphan refund keeps subtracting from Cash on hand even though the sale is
  // gone. So when the receipt's order has NO event (a defunct standalone sale,
  // e.g. a digital invitation), tear the whole thing down: order + refunds +
  // payments + loyalty. We NEVER touch an order that has an event — a live booking
  // is managed from the event, not here (owner 2026-10-07: "delete it from the app").
  //
  // EVERYTHING runs in ONE transaction (tombstone + receipt delete + teardown) so
  // it's atomic: either the whole sale is removed or nothing is — a crash can never
  // leave the receipt gone but the refund still subtracting from cash. The deletes
  // are plain (not savepoint-swallowed): a genuine failure aborts and rolls back,
  // rather than silently orphaning a refund.
  // Audit 11 Dec: `outer` lets a caller (Sheikha's receipt delete) run its party cancel and this teardown in ONE
  // transaction, so a refusal here also undoes the cancel.
  const run = async (db: PoolClient) => {
    // Refuse to delete a sale that still carries money movements or a live party:
    // removing it would drop a refund from the books / leave a paid booking with
    // no receipt (every paid booking has exactly one). Nothing is removed.
    const guard = (await db.query<{ refunded: string; live: boolean }>(
      `SELECT r.refunded_fils AS refunded,
              EXISTS (
                SELECT 1 FROM events e
                 WHERE (e.id = r.event_id
                        OR e.order_id = r.order_id
                        OR e.id = (SELECT o.event_id FROM orders o WHERE o.id = r.order_id))
                   AND e.cancelled_at IS NULL AND e.phase IS DISTINCT FROM 'Cancelled'
              )
              -- a duplicate receipt of the same booking may still be removed
              -- (matched through the EVENT each receipt resolves to: its own
              -- event_id, the event of its order, or its add-on order's event)
              AND NOT EXISTS (
                SELECT 1 FROM finance_receipts r2
                  JOIN events e2 ON (e2.id = r2.event_id
                                     OR e2.order_id = r2.order_id
                                     OR e2.id = (SELECT o2.event_id FROM orders o2 WHERE o2.id = r2.order_id))
                 WHERE r2.id <> r.id
                   AND (e2.id = r.event_id
                        OR e2.order_id = r.order_id
                        OR e2.id = (SELECT o.event_id FROM orders o WHERE o.id = r.order_id))
              ) AS live
         FROM finance_receipts r WHERE r.id = $1 FOR UPDATE`,
      [id],
    )).rows[0];
    if (guard && Number(guard.refunded) > 0) {
      throw Object.assign(new Error('This receipt has a refund recorded against it and cannot be deleted.'), { statusCode: 409 });
    }
    if (guard?.live) {
      throw Object.assign(new Error('This receipt belongs to a live event. Cancel the event first, then delete the receipt.'), { statusCode: 409 });
    }
    await db.query(
      `INSERT INTO finance_deleted_docs (number, doc_type)
         SELECT number, 'receipt' FROM finance_receipts WHERE id = $1
       ON CONFLICT (number, doc_type) DO NOTHING`,
      [id],
    );
    const r = (await db.query<{ order_id: string | null }>(
      `SELECT order_id FROM finance_receipts WHERE id = $1`, [id],
    )).rows[0];
    await db.query(`DELETE FROM finance_receipts WHERE id = $1`, [id]);
    const oid = (r?.order_id ?? '').trim();
    if (!oid) return;
    // Remember that the owner deleted this order's receipt, so the sale backfill
    // never re-posts it (audit 2026-11-10: a deleted receipt came back minutes later).
    await db.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT (k) DO NOTHING`, [`receipt_deleted:${oid}`]);
    // Live booking — leave the order/event alone. An ADD-ON points at its event
    // the other way round (orders.event_id), so it counts as live too.
    const hasEvent = (await db.query(
      `SELECT 1 FROM events WHERE order_id = $1
        UNION ALL SELECT 1 FROM orders WHERE id = $1 AND event_id IS NOT NULL LIMIT 1`, [oid])).rowCount;
    if (hasEvent) return;
    await db.query(`DELETE FROM payment_events WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM payments WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM refunds WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM loyalty_transactions WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM promo_redemptions WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM cancellations WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM inventory_holds WHERE order_id = $1`, [oid]);
    await db.query(`DELETE FROM event_services WHERE order_id = $1`, [oid]);
    await db.query(`UPDATE notifications SET cancelled_at = now() WHERE payload->>'orderId' = $1 AND sent_at IS NULL AND cancelled_at IS NULL`, [oid]);
    await db.query(`DELETE FROM orders WHERE id = $1`, [oid]);
  };
  if (outer) await run(outer);
  else await withTransaction(run);
  return { deleted: true };
}

/**
 * Owner rule: an increase made by editing an older receipt (e.g. an 80 AED cake
 * stand added a week later) is money that entered on the EDIT day. It is kept as
 * an 'edit:<receipt>:<day>' slice in receipt_addon_money (the receipt_money_by_day
 * view puts it on that day; the receipt total is unchanged). A decrease first
 * takes back the latest edit slices, then comes off the booking day.
 */
async function recordReceiptEditMoney(receiptId: number, deltaFils: number, baseDay: string | null, today: string): Promise<void> {
  if (!deltaFils) return;
  if (deltaFils > 0) {
    if (!baseDay || today <= baseDay) return; // same day as the booking: nothing moves
    await pool.query(
      `INSERT INTO receipt_addon_money (receipt_id, order_id, booked_on, amount_fils)
       VALUES ($1, $2, $3::date, $4)
       ON CONFLICT (order_id) DO UPDATE SET amount_fils = receipt_addon_money.amount_fils + EXCLUDED.amount_fils`,
      [receiptId, `edit:${receiptId}:${today}`, today, deltaFils],
    );
    return;
  }
  let left = -deltaFils;
  const { rows } = await pool.query<{ id: string; amount_fils: string }>(
    `SELECT id, amount_fils FROM receipt_addon_money
      WHERE receipt_id = $1 AND order_id LIKE 'edit:%' ORDER BY booked_on DESC, id DESC`, [receiptId],
  );
  for (const r of rows) {
    if (left <= 0) break;
    const amt = Number(r.amount_fils);
    if (amt <= left) {
      await pool.query(`DELETE FROM receipt_addon_money WHERE id = $1`, [r.id]);
      left -= amt;
    } else {
      await pool.query(`UPDATE receipt_addon_money SET amount_fils = amount_fils - $2 WHERE id = $1`, [r.id, left]);
      left = 0;
    }
  }
  // Never leave the booking day negative: if the receipt now holds less than its
  // later slices, trim the newest slices by the excess.
  const { rows: chk } = await pool.query<{ base: string }>(
    `SELECT r.total_fils - COALESCE((SELECT SUM(amount_fils) FROM receipt_addon_money WHERE receipt_id = r.id),0) AS base
       FROM finance_receipts r WHERE r.id = $1`, [receiptId],
  );
  let excess = -Number(chk[0]?.base ?? 0);
  if (excess > 0) {
    const { rows: sl } = await pool.query<{ id: string; amount_fils: string }>(
      `SELECT id, amount_fils FROM receipt_addon_money WHERE receipt_id = $1 ORDER BY booked_on DESC, id DESC`, [receiptId],
    );
    for (const r of sl) {
      if (excess <= 0) break;
      const amt = Number(r.amount_fils);
      if (amt <= excess) { await pool.query(`DELETE FROM receipt_addon_money WHERE id = $1`, [r.id]); excess -= amt; }
      else { await pool.query(`UPDATE receipt_addon_money SET amount_fils = amount_fils - $2 WHERE id = $1`, [r.id, excess]); excess = 0; }
    }
  }
}

export async function updateReceipt(id: number, d: DocInput & { date?: string | null; paidWith?: string; commissionRep?: string | null }) {
  const { subtotal, total } = computeTotals(d.items, d.discountFils ?? 0, d.shippingFils ?? 0);
  // Commission approval is owner-only — see updateInvoice. undefined = leave as is.
  const touchComm = d.commissionRep !== undefined;
  // Remember the total before the edit: money ADDED to an older receipt counts on
  // the day of the edit (owner rule: every dirham on the day it entered the system).
  const before = (await pool.query<{ total_fils: string; items: string; discount_fils: string; shipping_fils: string; day: string | null; today: string }>(
    `SELECT total_fils, line_items::text AS items, discount_fils, shipping_fils,
            to_char(COALESCE(booked_on, date),'YYYY-MM-DD') AS day,
            to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS today
       FROM finance_receipts WHERE id = $1`, [id],
  )).rows[0];
  const { rows } = await pool.query(
    `UPDATE finance_receipts SET customer_id=$2, customer_name=$3, date=COALESCE($4,date), line_items=$5,
       subtotal_fils=$6, discount_fils=$7, shipping_fils=$8, total_fils=$9, paid_with=COALESCE($10,paid_with), message=$11,
       event_for=$12, theme=$13, age=$14, event_time=$17, date_tbd=COALESCE($18, date_tbd), location_note=$19,
       celebration_type=$20, booked_on=COALESCE($21::date, booked_on, date),
       commission_rep = CASE WHEN $16::boolean THEN $15 ELSE commission_rep END
     WHERE id=$1 RETURNING *`,
    [id, d.customerId ?? null, titleCaseName(d.customerName), d.date ?? null, JSON.stringify(d.items), subtotal, d.discountFils ?? 0, d.shippingFils ?? 0, total, d.paidWith ?? null, d.message ?? null, d.eventFor ? titleCaseName(d.eventFor) : null, d.theme ? titleCaseName(d.theme) : null, d.age ?? null, d.commissionRep ?? null, touchComm, d.eventTime ?? null, d.dateTbd ?? null, d.addressNote ?? null, d.celebrationType ?? null, d.bookedOn ?? null],
  );
  const saved = rows[0];
  // Only a real change to what was sold (lines / discount / delivery) moves money
  // to today — a name or date fix that merely re-totals an app receipt does not.
  const soldChanged = !!before && (
    JSON.stringify(saved?.line_items ?? null) !== JSON.stringify(JSON.parse(before.items ?? 'null'))
    || Number(saved?.discount_fils) !== Number(before.discount_fils)
    || Number(saved?.shipping_fils) !== Number(before.shipping_fils));
  if (saved && before && (soldChanged || Number(saved.total_fils) < Number(before.total_fils))) {
    await recordReceiptEditMoney(id, Number(saved.total_fils) - Number(before.total_fils), before.day, before.today)
      .catch((e) => console.error('[finance] edit money day failed:', (e as Error).message));
  }
  if (saved && d.date) {
    if (saved.event_id) {
      // The receipt was converted to an operational Event — keep the calendar
      // and schedule in sync by moving the linked event's date too (times are
      // preserved). Uses the raw YYYY-MM-DD to avoid any timezone drift.
      const prev = await pool.query<{ d: string }>(`SELECT to_char(event_date,'YYYY-MM-DD') d FROM events WHERE id = $1`, [saved.event_id]).catch(() => ({ rows: [] as any[] }));
      await pool.query(`UPDATE events SET event_date = $2::date WHERE id = $1`, [saved.event_id, d.date]).catch(() => {});
      // Move the event's reserved inventory with it (audit 2026-11-10: a date change
      // made on the receipt left e.g. the bouncy castle blocked on the OLD day and
      // free to double-book on the new one), and keep the order's cart date in step.
      const oldD = prev.rows[0]?.d;
      if (oldD && oldD !== d.date) {
        await pool.query(
          `UPDATE inventory_holds SET starts_at = starts_at + ($2::date - $3::date) * interval '1 day',
                                      ends_at   = ends_at   + ($2::date - $3::date) * interval '1 day'
            WHERE event_id = $1 AND status IN ('held','reserved')`,
          [saved.event_id, d.date, oldD],
        ).catch((e) => console.error('[finance] move holds failed:', (e as Error).message));
        await pool.query(
          `UPDATE orders o SET cart = jsonb_set(COALESCE(o.cart,'{}'::jsonb), '{eventDate}', to_jsonb($2::text), true)
             FROM events e WHERE e.id = $1 AND o.id = e.order_id`,
          [saved.event_id, d.date],
        ).catch(() => {});
        // Over-booked on the new day? Tell the team instead of failing silently.
        const clash = await pool.query<{ code: string }>(
          `SELECT h.asset_code AS code
             FROM inventory_holds h JOIN inventory_assets a ON a.code = h.asset_code
            WHERE h.event_id = $1 AND h.status IN ('held','reserved')
              AND (SELECT COUNT(*) FROM inventory_holds x
                    WHERE x.asset_code = h.asset_code AND x.status IN ('held','reserved')
                      AND (x.expires_at IS NULL OR x.expires_at > now())
                      AND x.starts_at < h.ends_at AND x.ends_at > h.starts_at) > a.units`,
          [saved.event_id],
        ).catch(() => ({ rows: [] as any[] }));
        if (clash.rows.length) {
          await pool.query(
            `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
             VALUES ($1,'ops_alert','inventory_clash', now(), $2)`,
            [saved.event_id, JSON.stringify({ eventId: saved.event_id, date: d.date, assets: clash.rows.map((c) => c.code) })],
          ).catch(() => {});
        }
      }
    } else {
      // No event yet (was past-dated): if it's now upcoming, convert it so it
      // appears on the board. No-op when still past-dated.
      void ensureEventForReceipt(saved.id).catch(() => {});
    }
  }
  // Keep the linked event's "date not decided yet" flag in step with the receipt
  // (setting a real date turns TBD off; the reminders then resume normally).
  if (saved?.event_id && d.dateTbd !== undefined) {
    await pool.query(`UPDATE events SET date_tbd = $2 WHERE id = $1`, [saved.event_id, d.dateTbd]).catch(() => {});
  }
  // Reflect a receipt edit back onto the linked event (receipt → event): the
  // party start time (keeping the same duration) and the guest-of-honour name.
  if (saved?.event_id && d.eventTime) {
    const { rows: evr } = await pool.query<{ start_time: string; base_end_time: string }>(
      `SELECT start_time, base_end_time FROM events WHERE id = $1`, [saved.event_id],
    );
    const e = evr[0];
    if (e) {
      // "24:00" is the valid midnight sentinel — parseHour returns NaN for it,
      // which used to silently collapse a 6-hour party to 4h. Treat it as hour 24.
      const endRaw = String(e.base_end_time ?? '');
      const endH = /^24(:00)?$/.test(endRaw) ? 24 : parseHour(endRaw);
      const dur = endH - parseHour(e.start_time);
      // Clamp at 24:00 so a late start never yields an invalid "25:00" end time.
      const newEnd = formatHour24(Math.min(24, parseHour(d.eventTime) + (Number.isFinite(dur) && dur > 0 ? dur : 4)));
      await pool.query(`UPDATE events SET start_time = $2, base_end_time = $3 WHERE id = $1`,
        [saved.event_id, d.eventTime, newEnd]).catch(() => {});
      // Keep the order cart's time snapshot in step (customer-facing views read
      // cart.startTime/endTime) — same stale-time bug fixed on the other paths.
      await pool.query(
        `UPDATE orders o
            SET cart = jsonb_set(
                         jsonb_set(o.cart, '{startTime}', to_jsonb($2::text), true),
                         '{endTime}', to_jsonb($3::text), false)
           FROM events ev WHERE ev.id = $1 AND ev.order_id = o.id AND o.cart ? 'startTime'`,
        [saved.event_id, d.eventTime, newEnd]).catch(() => {});
    }
  }
  if (saved?.event_id && d.eventFor !== undefined) {
    await pool.query(
      `UPDATE orders SET cart = jsonb_set(COALESCE(cart, '{}'::jsonb), '{eventFor}', to_jsonb($2::text))
        WHERE id = (SELECT order_id FROM events WHERE id = $1)`,
      [saved.event_id, d.eventFor ?? ''],
    ).catch(() => {});
  }
  // Receipt → event: keep the event's "Booked by" name (customers.name, shown live
  // on the event) in step with the receipt's customer name. The receipt is the
  // single place to fix it — editing it auto-reflects on the event, so there's no
  // separate name field on the event (owner's standing rule). Precise: by event_id.
  if (saved?.event_id && d.customerName && d.customerName.trim()) {
    await pool.query(
      `UPDATE customers SET name = $2
        WHERE id = (SELECT customer_id FROM events WHERE id = $1) AND name IS DISTINCT FROM $2`,
      [saved.event_id, titleCaseName(d.customerName)],
    ).catch(() => {});
  }
  // Keep the linked event's celebration type in step with the receipt, so the
  // schedule/board shows the right celebration (e.g. "Baby Shower", not the
  // default "Kids Birthday"). Previously this wasn't propagated, so editing the
  // type on the receipt left the event — and every schedule line — stale.
  if (saved?.event_id && d.celebrationType !== undefined && d.celebrationType) {
    await pool.query(`UPDATE events SET celebration_type = $2 WHERE id = $1`, [saved.event_id, d.celebrationType]).catch(() => {});
  }
  // If this edit moved the event's date or time, re-align its pending reminder
  // emails to the new schedule — otherwise event_day/3-day/feedback fire on the
  // stale date (same fix as reschedule, via the receipt-edit path). Also re-run
  // staffing (so crew/driver conflicts are re-checked against the NEW date and a
  // driver update goes out) and (re)enqueue the reminder set — exactly like the
  // reschedule route; previously a receipt-driven date move left a stale crew plan
  // pinned to the old date's availability. All idempotent, fire-and-forget.
  if (saved?.event_id && (d.date !== undefined || d.eventTime !== undefined || d.dateTbd !== undefined)) {
    const evId = saved.event_id;
    await import('./lifecycle.js')
      .then(async ({ reopenIfMovedToFuture, reAlignPendingNotifications }) => {
        await reopenIfMovedToFuture(evId);
        await reAlignPendingNotifications(evId);
      })
      .catch((e) => console.error('[finance] re-align notifications failed:', (e as Error).message));
    void import('./lifecycle.js')
      .then(({ enqueueBookingLifecycle }) => enqueueBookingLifecycle(evId))
      .catch(() => {});
    void import('./staffing.js')
      .then(({ assignStaffForEvent }) => assignStaffForEvent(evId))
      .catch((e) => console.error('[finance] receipt-edit re-staff failed:', (e as Error).message));
    // A TBD event gets no prep list; once it has a real date (or the date moves)
    // build / re-date it so the party never arrives without one.
    void import('./prep.js')
      .then(({ generatePrepTasks }) => generatePrepTasks(evId))
      .catch((e) => console.error('[finance] receipt-edit prep failed:', (e as Error).message));
  }
  // Keep the booking ORDER's total in step with its receipt for bookings made by
  // the team (manual / converted / imported) — the receipt is where staff add
  // extras (e.g. an 80 AED cake stand), and the refund cap reads the order.
  // App bookings keep the amount the customer actually paid online.
  // A converted receipt has no order_id of its own — its order hangs off the event.
  if (saved?.order_id || saved?.event_id) {
    await pool.query(
      `UPDATE orders SET total_fils = $2, updated_at = now()
        WHERE id = COALESCE($1::text, (SELECT order_id FROM events WHERE id = $3::text))
          AND source IN ('manual','converted','quickbooks_import') AND kind = 'booking'`,
      [saved.order_id ?? null, Number(saved.total_fils) || 0, saved.event_id ?? null],
    ).catch(() => {});
  }
  // A receipt edit may add/remove/change a paid service — mirror it onto the
  // linked event's booked services and regenerate prep so nothing the customer
  // paid for is missing from the job or left without a task. (No-op when the
  // items are unchanged.)
  if (saved?.event_id) {
    await syncReceiptServices(saved.id).catch((e) => console.error('[finance] receipt-service sync failed:', (e as Error).message));
  }
  return saved ? decorateReceipt(saved) : null;
}

export async function updateInvoice(id: number, d: DocInput & { dueDate?: string | null; issueDate?: string | null; commissionRep?: string | null }) {
  const { subtotal, total } = computeTotals(d.items, d.discountFils ?? 0, d.shippingFils ?? 0);
  // The commission approval is the OWNER's alone: routes pass commissionRep only
  // for an owner. When it's undefined the tag is left exactly as it is, so a
  // non-owner editing the doc can never grant, clear, or change the approval.
  const touchComm = d.commissionRep !== undefined;
  const { rows } = await pool.query(
    `UPDATE finance_invoices SET customer_id=$2, customer_name=$3, issue_date=COALESCE($4,issue_date), due_date=$5, line_items=$6,
       subtotal_fils=$7, discount_fils=$8, shipping_fils=$9, total_fils=$10, message=$11,
       event_for=$14, theme=$15, age=$16, event_time=$17, location_note=$18,
       commission_rep = CASE WHEN $13::boolean THEN $12 ELSE commission_rep END
     WHERE id=$1 RETURNING *`,
    [id, d.customerId ?? null, titleCaseName(d.customerName), d.issueDate ?? null, d.dueDate ?? null, JSON.stringify(d.items), subtotal, d.discountFils ?? 0, d.shippingFils ?? 0, total, d.message ?? null, d.commissionRep ?? null, touchComm, d.eventFor ? titleCaseName(d.eventFor) : null, d.theme ? titleCaseName(d.theme) : null, d.age ?? null, d.eventTime ?? null, d.addressNote ?? null],
  );
  return rows[0] ? decorateInvoice(rows[0]) : null;
}

export async function deleteInvoice(id: number) {
  // Tombstone the number first so the QuickBooks re-import never re-creates it.
  await pool.query(
    `INSERT INTO finance_deleted_docs (number, doc_type)
       SELECT number, 'invoice' FROM finance_invoices WHERE id = $1
     ON CONFLICT (number, doc_type) DO NOTHING`,
    [id],
  );
  await pool.query(`DELETE FROM finance_invoices WHERE id = $1`, [id]);
  return { deleted: true };
}

/** A clean, branded receipt/invoice HTML — used for the email body and print. */
export function renderDocHtml(doc: any, kind: 'receipt' | 'invoice'): string {
  const rows = (doc.lineItems ?? []).map((l: any) => {
    const desc = l.description && String(l.description).trim()
      ? `<br><span style="color:#666;font-size:12px;line-height:1.5">${escapeHtml(String(l.description).trim()).replace(/\n/g, '<br>')}</span>`
      : '';
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">${escapeHtml(l.name)}${desc}<br><span style="color:#999;font-size:12px">${l.qty} × AED ${money(l.priceFils)}</span></td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:700">AED ${l.amountDisplay}</td></tr>`;
  }).join('');
  const title = kind === 'receipt' ? 'Sales Receipt' : 'Invoice';
  // Show BOTH dates on a receipt: the party (event) date, and the booking date
  // (booked_on = when the money came in) when it differs — a party booked months
  // ahead was paid earlier, and the receipt should make that clear.
  const bookedRaw = (doc.bookedOn ?? doc.booked_on) || null;
  const evStr = doc.date_tbd ? 'To be confirmed' : String(doc.date ?? doc.issue_date ?? '').slice(0, 10);
  const bookedStr = (kind === 'receipt' && bookedRaw && String(bookedRaw).slice(0, 10) !== String(doc.date ?? '').slice(0, 10))
    ? ` · Booked ${String(bookedRaw).slice(0, 10)}` : '';
  const dateStr = `${kind === 'receipt' && !doc.date_tbd ? 'Event: ' : ''}${evStr}${bookedStr}`;
  return `<!doctype html><html><body style="font-family:'Quicksand',Arial,sans-serif;color:#3B3641;max-width:560px;margin:0 auto;padding:24px">
    <div style="background:linear-gradient(135deg,#F06CA8,#E94F9C);color:#fff;border-radius:18px;padding:22px 24px;text-align:center;margin-bottom:20px">
      <div style="font-size:22px;font-weight:800;letter-spacing:.5px">Eventana</div>
      <div style="font-size:13px;opacity:.9;margin-top:2px">${title} · ${escapeHtml(String(doc.number ?? ''))}</div>
      <div style="font-size:30px;font-weight:800;margin-top:10px">AED ${doc.totalDisplay}</div>
      ${kind === 'receipt' ? '<div style="margin-top:6px;font-weight:800;letter-spacing:1px">PAID</div>' : ''}
    </div>
    <div style="font-size:14px;margin-bottom:14px"><b>${escapeHtml(doc.customer_name ?? '')}</b><br><span style="color:#999">${dateStr}</span></div>
    ${doc.event_time || doc.event_for || doc.theme || doc.age ? `<table style="width:100%;font-size:13px;margin-bottom:12px;color:#3B3641">
      ${doc.event_time ? `<tr><td style="color:#999;padding:2px 0">Time</td><td style="text-align:right;font-weight:700">${escapeHtml(to12h(String(doc.event_time)))}</td></tr>` : ''}
      ${doc.event_for ? `<tr><td style="color:#999;padding:2px 0">Celebration for</td><td style="text-align:right;font-weight:700">${escapeHtml(doc.event_for)}</td></tr>` : ''}
      ${doc.age ? `<tr><td style="color:#999;padding:2px 0">Age</td><td style="text-align:right;font-weight:700">${escapeHtml(doc.age)}</td></tr>` : ''}
      ${doc.theme ? `<tr><td style="color:#999;padding:2px 0">Theme</td><td style="text-align:right;font-weight:700">${escapeHtml(doc.theme)}</td></tr>` : ''}
    </table>` : ''}
    <table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>
    <table style="width:100%;margin-top:12px;font-size:14px">
      <tr><td style="color:#777">Subtotal</td><td style="text-align:right">AED ${money(doc.subtotal_fils)}</td></tr>
      ${doc.discount_fils > 0 ? `<tr><td style="color:#777">Discount${doc.discount_label ? ` <span style="font-size:12px">(${escapeHtml(String(doc.discount_label))})</span>` : ''}</td><td style="text-align:right">− AED ${money(doc.discount_fils)}</td></tr>` : ''}
      ${doc.shipping_fils > 0 ? `<tr><td style="color:#777">Shipping</td><td style="text-align:right">AED ${money(doc.shipping_fils)}</td></tr>` : ''}
      <tr><td style="font-weight:800;padding-top:8px">Total</td><td style="text-align:right;font-weight:800;color:#E94F9C;padding-top:8px">AED ${doc.totalDisplay}</td></tr>
      ${kind === 'receipt' && doc.paid_with ? `<tr><td style="color:#777;padding-top:6px">Paid with</td><td style="text-align:right;padding-top:6px;font-weight:700">${escapeHtml(String(doc.paid_with))}</td></tr>` : ''}
    </table>
    ${doc.message ? `<div style="margin-top:18px;color:#777;font-size:13px">${escapeHtml(doc.message)}</div>` : ''}
    <div style="margin-top:24px;color:#bbb;font-size:12px;text-align:center">Thank you for choosing Eventana 🎉</div>
  </body></html>`;
}

const money = (fils: number) => (Number(fils) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const escapeHtml = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Email a receipt/invoice to the customer (found by id or name). */
/** Marsha/owner, 6 Dec: the downloaded PDF must look exactly like the email the customer gets. */
export async function financeDocHtml(kind: 'receipt' | 'invoice', id: number): Promise<{ html: string; subject: string } | null> {
  const table = kind === 'receipt' ? 'finance_receipts' : 'finance_invoices';
  const { rows } = await pool.query(kind === 'receipt'
    ? `SELECT r.*, EXISTS (SELECT 1 FROM events e
                     WHERE (e.id = r.event_id OR (r.order_id IS NOT NULL AND e.order_id = r.order_id))
                       AND (e.phase = 'Cancelled' OR e.cancelled_at IS NOT NULL)) AS event_cancelled FROM finance_receipts r WHERE r.id = $1`
    : `SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!rows[0]) return null;
  const doc = kind === 'receipt' ? decorateReceipt(rows[0]) : decorateInvoice(rows[0]);
  const out = renderFinanceDocEmail(doc, kind);
  // Inline the images (logo) so the browser can draw them into the PDF without cross-site blocks.
  const srcs = Array.from(new Set(Array.from(out.html.matchAll(/src="(https?:[^"]+)"/g)).map((m) => m[1])));
  let html = out.html;
  for (const src of srcs) {
    try {
      const r = await fetch(src, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const ct = r.headers.get('content-type') || 'image/png';
      html = html.split(`src="${src}"`).join(`src="data:${ct};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}"`);
    } catch { /* keep the URL */ }
  }
  return { ...out, html };
}

export async function emailDoc(kind: 'receipt' | 'invoice', id: number): Promise<{ sent: boolean; to?: string; reason?: string }> {
  if (!emailEnabled()) return { sent: false, reason: 'email_disabled' };
  const table = kind === 'receipt' ? 'finance_receipts' : 'finance_invoices';
  const { rows } = await pool.query(kind === 'receipt'
    ? `SELECT r.*, EXISTS (SELECT 1 FROM events e
                     WHERE (e.id = r.event_id OR (r.order_id IS NOT NULL AND e.order_id = r.order_id))
                       AND (e.phase = 'Cancelled' OR e.cancelled_at IS NOT NULL)) AS event_cancelled FROM finance_receipts r WHERE r.id = $1`
    : `SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!rows[0]) return { sent: false, reason: 'not_found' };
  const doc = kind === 'receipt' ? decorateReceipt(rows[0]) : decorateInvoice(rows[0]);
  // Prefer the LINKED customer's email; only fall back to a name match when the
  // doc has no customer_id — otherwise a different customer who happens to share
  // the name could win the `OR` and receive someone else's receipt. (Same
  // two-Shaimas guard customersMaster/customerDetail already use.)
  const em = await pool.query(
    `SELECT email FROM historical_customers
      WHERE (id = $1 OR ($1 = -1 AND lower(full_name) = lower($2)))
        AND email IS NOT NULL AND email <> ''
      ORDER BY (id = $1) DESC LIMIT 1`,
    [doc.customer_id ?? -1, doc.customer_name ?? ''],
  );
  const to = em.rows[0]?.email;
  if (!to) return { sent: false, reason: 'no_email' };
  const { subject, html } = renderFinanceDocEmail(doc, kind);
  await sendEmail({ to, subject, html });
  return { sent: true, to };
}

function decorateReceipt(r: any) {
  const total = Number(r.total_fils);
  const refundedFils = Number(r.refunded_fils ?? 0) || 0;
  const netTotal = total - refundedFils;
  return {
    ...r,
    subtotal_fils: Number(r.subtotal_fils), discount_fils: Number(r.discount_fils), shipping_fils: Number(r.shipping_fils),
    total_fils: total, totalDisplay: formatAed(total),
    lineItems: itemsWithAmount(Array.isArray(r.line_items) ? r.line_items : []),
    refundedFils, refundedDisplay: formatAed(refundedFils),
    refundedItems: Array.isArray(r.refunded_items) ? r.refunded_items : [],
    netTotalFils: netTotal, netTotalDisplay: formatAed(netTotal),
    // Two distinct dates: `date` = the EVENT (party) day; booked_on = the day the
    // customer booked/paid (money-in) — the basis for all money + ad calculations.
    bookedOn: r.booked_on ?? null,
  };
}

// ── Accounting (the accounts we actually use, with balances) ─────────────────
export async function accountingSummary() {
  // Cash on hand = ALL money in − ALL money out, from zero. No opening balance and no
  // source exclusion: every receipt and every expense (all of Eventana's data) counts
  // exactly once, so adding or removing anything moves the balance immediately. The
  // gap between this and the real bank balance = money that left but isn't recorded
  // yet (owner withdrawals, taxes, fees…) — i.e. the still-to-record list.
  const [receipts, paidInv, unpaidInv, expenses, refunds] = await Promise.all([
    pool.query(`SELECT COALESCE(sum(total_fils),0)::bigint v FROM finance_receipts`),
    // Money actually COLLECTED against invoices adds to Cash — the amount paid so far.
    pool.query(`SELECT COALESCE(sum(amount_paid_fils),0)::bigint v FROM finance_invoices`),
    // Accounts Receivable = the outstanding BALANCE (total − paid), not the whole
    // invoice, so a part-paid invoice only shows what's still owed.
    pool.query(`SELECT COALESCE(sum(total_fils - amount_paid_fils),0)::bigint v, count(*)::int c FROM finance_invoices WHERE total_fils > amount_paid_fils`),
    // Every expense reduces Cash.
    pool.query(`SELECT COALESCE(sum(amount_fils),0)::bigint v FROM expenses`),
    // Money actually refunded to customers has LEFT the account.
    pool.query(`SELECT COALESCE(sum(amount_fils),0)::bigint v FROM refunds`),
  ]);
  const cashOnHand = Number(receipts.rows[0].v) + Number(paidInv.rows[0].v) - Number(expenses.rows[0].v) - Number(refunds.rows[0].v);
  // Finance review (owner, 4 Dec): spends still waiting in the Bank Inbox are NOT deducted yet — say so.
  const pend = await pool.query<{ n: number; v: string }>(`SELECT count(*)::int n, COALESCE(sum(amount_fils),0)::bigint v FROM bank_transactions WHERE status = 'pending' AND direction <> 'credit'`).catch(() => ({ rows: [{ n: 0, v: '0' }] }));
  const pendN = Number(pend.rows[0]?.n ?? 0), pendV = Number(pend.rows[0]?.v ?? 0);
  const ar = Number(unpaidInv.rows[0].v);
  return {
    accounts: [
      { group: 'Bank', name: 'Cash on hand', balanceFils: cashOnHand, balanceDisplay: formatAed(cashOnHand),
        note: `Sales − expenses − refunds since 2023${pendN ? ` · ${pendN} bank spend(s) of ${formatAed(pendV)} still to approve, not deducted yet` : ''}` },
      { group: 'Accounts receivable', name: 'Accounts Receivable (A/R)', balanceFils: ar, balanceDisplay: formatAed(ar), note: `${unpaidInv.rows[0].c} unpaid invoice(s)` },
    ],
    cashOnHandFils: cashOnHand, arFils: ar,
  };
}
