/**
 * Owner, 10 Dec («عشان أسوي ريفند الـ 500 أحتاج حد يدفع، ما في شي في حساب زينة… من حد يدفع عن طريق زينة ذكّر مارشا على طول»):
 * a refund that waits for money in Ziina is kept here. The moment a customer pays through Ziina (a Ziina payment on
 * our own link, or a new receipt for a customer we sent a Ziina link to), Marsha is reminded to send the refund.
 * One reminder only (one payment is enough for the refund), then it is cleared.
 */
import { pool } from '../db/pool.js';

export type ZiinaRefund = { orderId: string; receipt: string; name: string; amountAED: number };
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
  list.push(x);
  await save(list);
  return list;
}

/** Every few minutes. Returns true when Marsha was reminded. */
export async function sweepZiinaRefundReminder(): Promise<boolean> {
  let list = await load();
  if (!list.length) return false;
  // Drop the ones already refunded (recorded after they were added).
  const done = await pool.query<{ order_id: string }>(`SELECT DISTINCT order_id FROM refunds WHERE order_id = ANY($1::text[]) AND created_at > now() - interval '60 days'`, [list.map((r) => r.orderId)]).catch(() => ({ rows: [] as { order_id: string }[] }));
  if (done.rows.length) { list = list.filter((r) => !done.rows.some((d) => d.order_id === r.orderId)); await save(list); }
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
  const p = paid[0]!;
  const lines = list.map((r) => `🔸 ${r.name}: AED ${r.amountAED} (receipt ${r.receipt})`);
  const text = [`💳 ${p.who || 'A customer'} just paid AED ${Math.round(Number(p.fils) / 100).toLocaleString('en-US')} through Ziina, so Ziina has money now.`,
    'Please send this refund from Ziina to the customer\'s card now:', ...lines, 'Tell me when it\'s done and I\'ll record it.'].join('\n');
  const { sendBrief } = await import('./sheikha.js');
  // Owner, 10 Dec («دفع واحد يكفي»): one payment covers it, so Marsha is reminded once, then it is cleared.
  const ok = await sendBrief(text, 'Ziina refund 💳').catch(() => false);
  if (ok) await save([]);
  return ok;
}
