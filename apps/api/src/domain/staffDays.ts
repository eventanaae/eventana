import { pool } from '../db/pool.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dubaiYmd = (d = new Date()) => new Date(d.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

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

/**
 * Owner, 7 Dec: a leave day was saved for Marsha on Mon 7 Dec by mistake; Sheikha kept telling her
 * "enjoy your day off" all day, even after Marsha said it was tomorrow. Marsha's own word wins:
 * cancels any approved leave covering that date (her usual weekly day is not changed here).
 */
export async function cancelMarshaLeave(dateYmd = dubaiYmd()): Promise<{ cancelled: number; stillOff: boolean }> {
  const r = await pool.query(`UPDATE staff_days_off o SET status = 'cancelled'
      FROM team_members tm WHERE tm.id = o.member_id AND tm.active AND lower(split_part(tm.name,' ',1)) = 'marsha'
        AND o.status = 'approved' AND $1::date BETWEEN o.start_date AND o.end_date`, [dateYmd]);
  return { cancelled: r.rowCount ?? 0, stillOff: (await marshaOff(dateYmd)).off };
}

/** One line for Sheikha's prompt: her day off this week and whether today is it. */
export async function marshaOffLine(): Promise<string> {
  const today = await marshaOff();
  const next = await pool.query<{ d: string }>(`SELECT to_char(o.start_date, 'Dy DD Mon') d FROM staff_days_off o JOIN team_members tm ON tm.id = o.member_id
     WHERE lower(split_part(tm.name,' ',1)) = 'marsha' AND o.status = 'approved'
       AND o.end_date >= (now() AT TIME ZONE 'Asia/Dubai')::date AND o.start_date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 7
     ORDER BY o.start_date LIMIT 1`).catch(() => ({ rows: [] as Array<{ d: string }> }));
  // Review 3 Dec: once this week's dated day off has passed (weekly day cleared for the week), say so
  // instead of "not set", so Sheikha never guesses a weekday.
  const past = next.rows[0] || today.weekday ? { rows: [] as Array<{ d: string }> } : await pool.query<{ d: string }>(`SELECT to_char(o.start_date, 'Dy DD Mon') d FROM staff_days_off o JOIN team_members tm ON tm.id = o.member_id
     WHERE lower(split_part(tm.name,' ',1)) = 'marsha' AND o.status = 'approved'
       AND o.end_date < (now() AT TIME ZONE 'Asia/Dubai')::date AND o.end_date >= (now() AT TIME ZONE 'Asia/Dubai')::date - 7
     ORDER BY o.start_date DESC LIMIT 1`).catch(() => ({ rows: [] as Array<{ d: string }> }));
  const day = next.rows[0] ? `Marsha's day off this week: ${next.rows[0].d} (from the system).`
    : today.weekday ? `Marsha's day off is ${today.weekday} (from the system).`
    : past.rows[0] ? `Marsha's day off this week was ${past.rows[0].d}; she works every other day this week.` : "Marsha's day off is not set in the system.";
  return `${day} TODAY she is ${today.off ? 'OFF' : 'WORKING — never tell her it is her day off'}.`;
}

/**
 * Week of 1 Dec 2026 ONLY (owner, 1 Dec, final): Marsha and Jane off Wed 2 Dec, Dindo off Thu 3 Dec,
 * Gloria has no day off this week — hers moves to Sun 6 Dec. Done as dated days off (staff_days_off) with
 * no weekly day this week; from Sun 6 Dec everyone's usual weekly day comes back unchanged
 * (Dindo, Gloria, Marsha Tuesday; Jane Wednesday).
 */
const DATED: Array<[string, string]> = [['marsha', '2026-12-02'], ['jane', '2026-12-02'], ['dindo', '2026-12-03'], ['gloria', '2026-12-06']];
const USUAL: Record<string, number> = { dindo: 2, gloria: 2, jane: 3, marsha: 2 };
export async function applyWeekDayOffs(): Promise<void> {
  const today = dubaiYmd();
  if (today < '2026-12-06') {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('dayoffs_week_1dec_v2') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    for (const n of Object.keys(USUAL)) await pool.query(`UPDATE team_members SET weekly_day_off = NULL WHERE active AND lower(split_part(name,' ',1)) = $1`, [n]);
    for (const [n, d] of DATED) {
      await pool.query(`INSERT INTO staff_days_off (member_id, start_date, end_date, reason, status)
        SELECT id, $2::date, $2::date, 'Day off (moved this week, owner 1 Dec)', 'approved' FROM team_members
         WHERE active AND lower(split_part(name,' ',1)) = $1
           AND NOT EXISTS (SELECT 1 FROM staff_days_off o WHERE o.member_id = team_members.id AND o.start_date = $2::date)`, [n, d]);
    }
    console.log('[day-off] week of 1 Dec: Marsha+Jane Wed 2, Dindo Thu 3, Gloria Sun 6');
    return;
  }
  const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('dayoffs_week_1dec_restored_v2') ON CONFLICT (k) DO NOTHING RETURNING k`);
  if (!m.rowCount) return;
  for (const [n, d] of Object.entries(USUAL)) await pool.query(`UPDATE team_members SET weekly_day_off = $2 WHERE active AND lower(split_part(name,' ',1)) = $1`, [n, d]);
  console.log('[day-off] usual days back: Dindo, Gloria, Marsha Tuesday; Jane Wednesday');
}
/** Kept for callers: now handled by applyWeekDayOffs(). */
export async function restoreMarshaTuesday(): Promise<void> { await applyWeekDayOffs(); }

/**
 * Owner, 7 Dec («توقيت ١٢ ساعه بليز»): times in Sheikha's WhatsApp messages are written 12-hour.
 * "18:00" → "6:00 PM", "18:00 to 22:00" → "6:00 PM to 10:00 PM". Times already followed by AM/PM are kept.
 */
export function to12h(text: string): string {
  // Owner, 7 Dec («الارقام بس دوم تكتبها انقلش»): digits are always English (٦ → 6).
  const western = String(text ?? '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));
  // A time already said the Arabic way («5:30 المسا», «10 بالليل») is left as it is.
  // Audit 8 Dec: «جاهز 5:30» is already 12-hour (5:30 PM); only clear 24-hour times are converted:
  // 13:00–23:59, 12:xx and anything written with a leading zero (00:15, 09:30).
  return western.replace(/(?<![\d:/.\w])([01]?\d|2[0-3]):([0-5]\d)(?!\d|:\d|\s?(?:am|pm|AM|PM|a\.m|p\.m|ص(?![\u0600-\u06FF])|م(?![\u0600-\u06FF]))|\s*(?:ال|بال)?(?:مسا|مساء|صبح|صباح|ظهر|عصر|ليل|فجر))/g, (m0, h: string, mm: string) => {
    const n = Number(h);
    if (n >= 1 && n <= 11 && !h.startsWith('0')) return m0;
    return `${n % 12 === 0 ? 12 : n % 12}:${mm} ${n < 12 ? 'AM' : 'PM'}`;
  });
}
