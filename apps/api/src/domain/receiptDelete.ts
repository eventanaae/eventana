/**
 * Owner, 10 Dec («علمها هالسكيل… يكون عندها اكسس تسوي ديليت»): Sheikha deletes a receipt herself, e.g. a duplicate
 * booking. When the receipt has its own party, that party is cancelled quietly first (no refund, no customer message,
 * the order no longer counts as a sale), then the receipt is deleted. Refuses a receipt with a refund on it.
 */
import { pool, withTransaction } from '../db/pool.js';

export async function deleteReceiptByNumber(number: unknown, reason = 'Deleted by Sheikha'): Promise<string> {
  const num = String(number ?? '').replace(/\D/g, '');
  const r = await pool.query<{ id: number; event_id: string | null; order_id: string | null; refunded_fils: string; customer_name: string; total_fils: string }>(
    `SELECT id, event_id, order_id, refunded_fils, customer_name, total_fils FROM finance_receipts WHERE number = $1 LIMIT 2`, [num]);
  if (r.rows.length !== 1) return `⚠️ I couldn't find receipt ${num}.`;
  const rc = r.rows[0]!;
  if (Number(rc.refunded_fils ?? 0) > 0) return `⚠️ Receipt ${num} has a refund on it, so I left it.`;
  const ev = rc.event_id ?? (rc.order_id ? (await pool.query<{ id: string }>(`SELECT id FROM events WHERE order_id = $1 LIMIT 1`, [rc.order_id])).rows[0]?.id ?? null : null);
  // Audit 11 Dec: the party cancel and the receipt delete run in ONE transaction — if the delete is refused,
  // the party, its holds and its order stay as they were (it used to be cancelled anyway).
  let oid: string | null = rc.order_id;
  if (ev) {
    const e = await pool.query<{ order_id: string | null }>(`SELECT order_id FROM events WHERE id = $1`, [ev]);
    oid = e.rows[0]?.order_id ?? rc.order_id;
    const paidOnline = oid ? (await pool.query(`SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('paid','captured') LIMIT 1`, [oid])).rowCount : 0;
    if (paidOnline) return `⚠️ Receipt ${num} has an online payment on its party, so I didn't delete it.`;
  }
  const { deleteReceipt } = await import('./finance.js');
  try {
    await withTransaction(async (db) => {
      if (ev) {
        await db.query(`UPDATE events SET cancelled_at = now(), phase = 'Cancelled', cancellation_reason = $2 WHERE id = $1 AND cancelled_at IS NULL`, [ev, reason.slice(0, 200)]);
        await db.query(`UPDATE notifications SET cancelled_at = now() WHERE event_id = $1 AND sent_at IS NULL AND cancelled_at IS NULL`, [ev]);
        if (oid) {
          await db.query(`UPDATE notifications SET cancelled_at = now() WHERE payload->>'orderId' = $1 AND sent_at IS NULL AND cancelled_at IS NULL`, [oid]);
          await db.query(`DELETE FROM inventory_holds WHERE order_id = $1`, [oid]);
          await db.query(`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1`, [oid]);
        }
      }
      await deleteReceipt(Number(rc.id), db);
    });
  } catch (e) { return `⚠️ Receipt ${num} wasn't deleted (${(e as Error).message})${ev ? '; its party is left as it was' : ''}.`; }
  return `🗑️ Receipt ${num} (${rc.customer_name}, AED ${(Number(rc.total_fils) / 100).toLocaleString('en-US')}) deleted${ev ? `, and its party ${ev} removed from the schedule (no refund, nothing sent to the customer)` : ''}.`;
}
