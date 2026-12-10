/**
 * Owner, 10 Dec («عشان أسوي ريفند الـ 500 أحتاج حد يدفع، ما في شي في حساب زينة… من حد يدفع عن طريق زينة ذكّر مارشا على طول»):
 * a refund that waits for money in Ziina is kept here. The moment a customer pays through Ziina (a Ziina payment on
 * our own link, or a new receipt for a customer we sent a Ziina link to), Marsha is reminded to send the refund.
 * One payment is enough for the refund. Audit 11 Dec: a reminder no longer clears the list (a false «Ziina has money»
 * on 10 Dec erased Waed's AED 500). An item stays until a refund for its order is recorded after it was added, and
 * Marsha is reminded at most once a day, on a new Ziina payment, until then.
 */
import { pool } from '../db/pool.js';

export type ZiinaRefund = { orderId: string; receipt: string; name: string; amountAED: number; addedAt?: string; remindedAt?: string };
const DAY_MS = 24 * 3600_000;

/** Keeps the items with no refund recorded after they were added (an item with no addedAt counts any refund in 60 days). */
export function dropRefunded(list: ZiinaRefund[], refunds: { order_id: string; created_at: string | Date }[], now = new Date()): ZiinaRefund[] {
  return list.filter((r) => {
    const from = r.addedAt ? new Date(r.addedAt).getTime() : now.getTime() - 60 * DAY_MS;
    return !refunds.some((d) => d.order_id === r.orderId && new Date(d.created_at).getTime() >= from);
  });
}

/** The items Marsha may be reminded about now: not reminded in the last 24 hours. */
export function dueForReminder(list: ZiinaRefund[], now = new Date()): ZiinaRefund[] {
  return list.filter((r) => !r.remindedAt || now.getTime() - new Date(r.remindedAt).getTime() >= DAY_MS);
}
const KEY = 'ziina_refunds_pending';

async function load(): Promise<ZiinaRefund[]> {
  const r = await pool.query<{ v: ZiinaRefund[] }>(`SELECT value v FROM settings WHERE key = $1`, [KEY]).catch(() => ({ rows: [] as { v: ZiinaRefund[] }[] }));
  return Array.isArray(r.rows[0]?.v) ? r.rows[0]!.v : [];
}
async function save(list: ZiinaRefund[]): Promise<void> {
  await pool.query(`INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [KEY, JSON.stringify(list)]);
}

export async function addPendingZiinaRefund(x: ZiinaRefund): Promise<ZiinaRefund[]> {
  const list = (await load()).filter((r) => r.orderId !== x.orderId);
  list.push({ ...x, addedAt: x.addedAt ?? new Date().toISOString() });
  await save(list);
  return list;
}

/** Every few minutes. Returns true when Marsha was reminded. */
export async function sweepZiinaRefundReminder(): Promise<boolean> {
  let list = await load();
  if (!list.length) return false;
  // Drop the ones already refunded (recorded after they were added).
  const done = await pool.query<{ order_id: string; created_at: Date }>(`SELECT order_id, created_at FROM refunds WHERE order_id = ANY($1::text[]) AND created_at > now() - interval '60 days'`, [list.map((r) => r.orderId)]).catch(() => ({ rows: [] as { order_id: string; created_at: Date }[] }));
  const left = dropRefunded(list, done.rows);
  if (left.length !== list.length) { list = left; await save(list); }
  if (!list.length) return false;
  const last = await pool.query<{ v: string }>(`SELECT value #>> '{}' v FROM settings WHERE key = 'ziina_refund_checked_at'`).catch(() => ({ rows: [] as { v: string }[] }));
  const since = last.rows[0]?.v ?? new Date().toISOString();
  const now = new Date().toISOString();
  await pool.query(`INSERT INTO settings (key, value) VALUES ('ziina_refund_checked_at', to_jsonb($1::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [now]);
  if (!last.rows[0]) return false;
  // A Ziina payment on our own link…
  const own = await pool.query<{ who: string; fils: string }>(
    `SELECT c.name who, o.total_fils::text fils FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN customers c ON c.id = o.customer_id
      WHERE p.provider = 'ziina' AND p.status IN ('paid','captured') AND p.updated_at > $1 AND p.updated_at <= $2`, [since, now]).catch(() => ({ rows: [] as { who: string; fils: string }[] }));
  // …or a new receipt for a customer we sent a Ziina app link to in the 10 days before.
  const viaLink = await pool.query<{ who: string; fils: string }>(
    `SELECT f.customer_name who, f.total_fils::text fils FROM finance_receipts f
       LEFT JOIN events e ON e.id = f.event_id LEFT JOIN orders o ON o.id = f.order_id
       LEFT JOIN customers c ON c.id = COALESCE(e.customer_id, o.customer_id)
      WHERE f.created_at > $1 AND f.created_at <= $2 AND c.phone IS NOT NULL AND f.paid_with = 'Debit'
        AND EXISTS (SELECT 1 FROM whatsapp_messages w WHERE right(w.phone,9) = right(regexp_replace(c.phone,'\\D','','g'),9)
              AND w.direction = 'out' AND w.body ILIKE '%pay.ziina.com%' AND w.created_at > f.created_at - interval '10 days')`, [since, now]).catch(() => ({ rows: [] as { who: string; fils: string }[] }));
  const paid = [...own.rows, ...viaLink.rows];
  if (!paid.length) return false;
  const due = dueForReminder(list);
  if (!due.length) return false;
  const p = paid[0]!;
  const lines = due.map((r) => `🔸 ${r.name}: AED ${r.amountAED} (receipt ${r.receipt})`);
  const text = [`💳 ${p.who || 'A customer'} just paid AED ${Math.round(Number(p.fils) / 100).toLocaleString('en-US')} through Ziina, so Ziina has money now.`,
    'Please send this refund from Ziina to the customer\'s card now:', ...lines, 'Tell me when it\'s done and I\'ll record it.'].join('\n');
  const { sendBrief } = await import('./sheikha.js');
  // Owner, 10 Dec («دفع واحد يكفي»): one payment covers it. Audit 11 Dec: keep the items (the payment signal can be
  // wrong, e.g. Ziina already settled to the bank); mark them reminded so the next reminder waits a day.
  const ok = await sendBrief(text, 'Ziina refund 💳').catch(() => false);
  if (ok) {
    const at = new Date().toISOString();
    const ids = new Set(due.map((r) => r.orderId));
    await save(list.map((r) => (ids.has(r.orderId) ? { ...r, remindedAt: at } : r)));
  }
  return ok;
}
