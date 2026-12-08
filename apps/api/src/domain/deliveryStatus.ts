import { pool } from '../db/pool.js';
import type { DeliveryStatus } from '../integrations/whatsapp.js';

/**
 * Night sweep, 8 Dec: whatsapp_messages keeps WhatsApp's receipts (sent / delivered / read / failed
 * + the failure reason) for the 0777 line only. The Meta API line (4077), which carries every alert
 * to the owner, Marsha and the team, only wrote its failures to the server log, so 229 agent
 * messages in 7 days had no status at all and the owner's dropped good-mornings (131047) were
 * invisible to the dashboard, the daily audit and Sheikha.
 *
 * Same rules as the 0777 webhook: a status never goes backwards (read/failed are final, delivered
 * is not overwritten by a late "sent"), and the first failure reason is kept. Never throws.
 */
let colsReady = false;
export async function ensureDeliveryColumns(): Promise<void> {
  if (colsReady) return;
  // ALTER TABLE takes an exclusive lock even when the column exists: run it once per process,
  // never on every webhook (it used to queue every whatsapp_messages read behind it).
  await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_status TEXT`);
  await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_error TEXT`);
  await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS line TEXT`);
  colsReady = true;
}

export async function recordDeliveryStatuses(statuses: DeliveryStatus[]): Promise<number> {
  let n = 0;
  try {
    const list = statuses.filter((s) => s.messageId && s.status);
    if (!list.length) return 0;
    await ensureDeliveryColumns();
    for (const st of list) {
      const r = await pool.query(
        `UPDATE whatsapp_messages SET delivery_status = $2
          WHERE wa_message_id = $1
            AND COALESCE(delivery_status, '') NOT IN ('read', 'failed')
            AND NOT (delivery_status = 'delivered' AND $2 = 'sent')`,
        [st.messageId, st.status],
      ).catch(() => ({ rowCount: 0 }));
      n += r.rowCount ?? 0;
      if (st.status === 'failed') {
        await pool.query(
          `UPDATE whatsapp_messages SET delivery_error = $2 WHERE wa_message_id = $1 AND delivery_error IS NULL`,
          [st.messageId, `${st.errorCode ?? ''} ${st.errorTitle ?? ''}`.trim() || 'failed'],
        ).catch(() => {});
      }
    }
  } catch (err) {
    console.error('[wa-delivery] could not record receipts:', (err as Error).message);
  }
  return n;
}
