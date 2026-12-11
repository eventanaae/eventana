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

/**
 * Audit 11 Dec (owner, 10 Dec): every owner alert from the Meta line that day (Sheikha's questions #29–#35, the
 * good-morning, «تقرير اليوم جاهز») failed with 131049/131047 and nothing was resent, while she was chatting on
 * 0777 all day. A failed alert to the owner is sent again once from 0777 when her 0777 window is open, else it goes
 * into her daily digest. Owner, 11 Dec: on Marsha's number it says it is Sheikha, in English so Marsha can read it. Only for the Meta-line webhook (a 0777 failure must not loop back to 0777). Never throws.
 */
export async function rescueOwnerAlerts(statuses: DeliveryStatus[]): Promise<number> {
  let n = 0;
  try {
    const { OWNER_P9 } = await import('./ownerWindow.js');
    const failed = statuses.filter((s) => s.status === 'failed' && s.messageId && String(s.recipient ?? '').replace(/\D/g, '').slice(-9) === OWNER_P9
      && (s.errorCode === 131049 || s.errorCode === 131047));
    for (const st of failed) {
      const row = await pool.query<{ body: string | null }>(`SELECT body FROM whatsapp_messages WHERE wa_message_id = $1 AND direction = 'out' LIMIT 1`, [st.messageId]).catch(() => ({ rows: [] as { body: string | null }[] }));
      const body = String(row.rows[0]?.body ?? '').trim();
      if (!body || body.startsWith('[')) continue;
      const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`owner_rescue_${st.messageId}`]).catch(() => ({ rowCount: 0 }));
      if (!once.rowCount) continue;
      const d360 = await import('../integrations/d360.js');
      const owner = `971${OWNER_P9}`;
      if (await d360.inWindow24h(owner)) {
        const sq = await import('./sheemQuestions.js');
        const msg0777 = `${sq.SHEIKHA_0777}\n${await sq.englishFor0777(body)}`.slice(0, 1500);
        const r = await d360.sendFrom0777(owner, msg0777).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
        if (r.ok) {
          await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
            [owner, r.messageId ?? `owner-rescue-${st.messageId}`, msg0777]).catch(() => {});
          n++;
          continue;
        }
      }
      const { queueOwnerDigest } = await import('./ownerTasks.js');
      await queueOwnerDigest('رسالة ما وصلتج من الواتساب', body);
      n++;
    }
  } catch (err) {
    console.error('[wa-delivery] owner rescue failed:', (err as Error).message);
  }
  return n;
}
