import { pool } from '../db/pool.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dubaiYmd = (d = new Date()) => new Date(d.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

/**
 * Owner, 1 Dec 2026: Marsha's day off comes from the system (team_members.weekly_day_off + approved
 * leave), never a fixed "Tuesday" — e.g. the week of 1 Dec her day off is Thursday, not Tuesday.
 */
export async function marshaOff(dateYmd = dubaiYmd()): Promise<{ off: boolean; weekday: string | null }> {
  const r = await pool.query<{ id: string; w: number | null }>(
    `SELECT id, weekly_day_off w FROM team_members WHERE active AND lower(split_part(name,' ',1)) = 'marsha' LIMIT 1`).catch(() => ({ rows: [] as Array<{ id: string; w: number | null }> }));
  const m = r.rows[0];
  if (!m) return { off: false, weekday: null };
  const dow = new Date(`${dateYmd}T12:00:00Z`).getUTCDay();
  const leave = await pool.query(`SELECT 1 FROM staff_days_off WHERE member_id = $1 AND status = 'approved' AND $2::date BETWEEN start_date AND end_date LIMIT 1`,
    [m.id, dateYmd]).catch(() => ({ rowCount: 0 }));
  return { off: (m.w != null && Number(m.w) === dow) || Boolean(leave.rowCount), weekday: m.w == null ? null : DAYS[Number(m.w)] };
}

/** One line for Sheikha's prompt: her day off this week and whether today is it. */
export async function marshaOffLine(): Promise<string> {
  const today = await marshaOff();
  const day = today.weekday ? `Marsha's day off this week is ${today.weekday} (from the system).` : "Marsha's day off is not set in the system.";
  return `${day} TODAY she is ${today.off ? 'OFF' : 'WORKING — never tell her it is her day off'}.`;
}

/** This week only (owner, 1 Dec): Thursday off; from Friday 4 Dec her day off is Tuesday again. Once. */
export async function restoreMarshaTuesday(): Promise<void> {
  if (dubaiYmd() < '2026-12-04') return;
  const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('marsha_dayoff_back_tuesday_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
  if (!m.rowCount) return;
  await pool.query(`UPDATE team_members SET weekly_day_off = 2 WHERE active AND lower(split_part(name,' ',1)) = 'marsha'`);
  console.log('[day-off] Marsha back to Tuesday (Thursday was for the week of 1 Dec only)');
}
