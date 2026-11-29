/**
 * Owner, 28 Nov: «شان خلاص مب موظف، شلناه». Shan has left the company.
 *
 * Runs at boot, once (app_kv marker): deactivates Shan in team_members (no sign-in,
 * no staff WhatsApps, no auto-assignment of missing items) and in the drivers roster,
 * and un-assigns any open missing items he held so they show as "nobody yet".
 * Upcoming driver slots / deliveries still naming him are only LOGGED for the team
 * to reassign, never changed silently. History (pay, past events) is untouched.
 * Reversible from Ops (Team → active). The drivers row stays off on later boots
 * even if DRIVERS_SEED still lists him, as long as his team_members row is inactive.
 */
import { pool } from './pool.js';

export async function applyShanLeft(): Promise<void> {
  const done = await pool.query(`INSERT INTO app_kv (k) VALUES ('member_left_shan_2026_11_28') ON CONFLICT DO NOTHING RETURNING k`);
  if (done.rowCount) {
    const tm = await pool.query<{ id: string }>(
      `UPDATE team_members SET active = false WHERE active AND lower(split_part(name,' ',1)) = 'shan' RETURNING id`);
    const ids = tm.rows.map((r) => r.id);
    const mi = ids.length
      ? await pool.query(`UPDATE missing_items SET assigned_to = NULL, assigned_name = NULL
           WHERE assigned_to = ANY($1::text[]) AND status IN ('requested','ordered')`, [ids])
      : { rowCount: 0 };
    console.log(`[member-left] Shan deactivated in team (${ids.length}); open missing items un-assigned: ${mi.rowCount ?? 0}`);
  }
  // Keep the drivers roster in step (DRIVERS_SEED may re-enable him on boot).
  const off = await pool.query(`SELECT 1 FROM team_members WHERE lower(split_part(name,' ',1)) = 'shan' AND NOT active LIMIT 1`);
  if (off.rowCount) {
    await pool.query(`UPDATE drivers SET active = false WHERE active AND lower(name) = 'shan'`).catch(() => {});
    const slots = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliveries WHERE lower(COALESCE(driver_name,'')) = 'shan'
          AND del_date >= (now() AT TIME ZONE 'Asia/Dubai')::date`).catch(() => ({ rows: [{ n: 0 }] }));
    if ((slots.rows[0]?.n ?? 0) > 0) console.log(`[member-left] upcoming deliveries still naming Shan: ${slots.rows[0].n} — reassign in Ops`);
  }
}

/** Owner, 29 Nov: «بدل شان جين» — hand the open, unassigned missing items to the buyer once. */
export async function assignOpenItemsToBuyer(): Promise<void> {
  const first = await pool.query(`INSERT INTO app_kv (k) VALUES ('buyer_jane_assign_2026_11_29') ON CONFLICT DO NOTHING RETURNING k`);
  if (!first.rowCount) return;
  const { BUYER_SQL } = await import('../domain/buyer.js');
  const b = await pool.query<{ id: string; name: string }>(BUYER_SQL);
  if (!b.rows[0]) { console.log('[buyer] no active buyer found'); return; }
  const r = await pool.query(`UPDATE missing_items SET assigned_to = $1, assigned_name = $2
      WHERE assigned_to IS NULL AND status IN ('requested','ordered')`, [b.rows[0].id, b.rows[0].name]);
  console.log(`[buyer] ${r.rowCount ?? 0} open missing item(s) assigned to ${b.rows[0].name.split(' ')[0]}`);
}
