import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db/pool.js';

/**
 * Owner, 30 Nov: the office TV. Upcoming parties, today's work, stars of the week/month,
 * customer love and the month goal. No money anywhere (owner: «مابا فلوس»), no customer
 * phone numbers or full names — theme and area only.
 */
export async function boardToken(create = false): Promise<string | null> {
  const r = await pool.query<{ k: string }>(`SELECT k FROM app_kv WHERE k LIKE 'board_token:%' LIMIT 1`);
  if (r.rows[0]) return r.rows[0].k.slice('board_token:'.length);
  if (!create) return null;
  const t = randomBytes(18).toString('base64url');
  await pool.query(`INSERT INTO app_kv (k) VALUES ($1)`, [`board_token:${t}`]);
  return t;
}
export async function boardTokenOk(t: string): Promise<boolean> {
  if (!/^[\w-]{20,40}$/.test(t)) return false;
  const r = await pool.query(`SELECT 1 FROM app_kv WHERE k = $1`, [`board_token:${t}`]);
  return Boolean(r.rowCount);
}

/** Short 4-digit code for the office TV (owner, 30 Nov: the long link is too hard to type with a remote). */
export function boardShortCode(token: string): string {
  return String(parseInt(createHash('sha256').update(`tv:${token}`).digest('hex').slice(0, 8), 16) % 9000 + 1000);
}

const D = `(now() AT TIME ZONE 'Asia/Dubai')::date`;
const q = async (sql: string) => (await pool.query(sql).catch((e) => { console.error('[board]', e.message); return { rows: [] as any[] }; })).rows;

export async function boardData() {
  const parties = await q(`
    SELECT e.id, to_char(e.event_date, 'Dy DD Mon') AS day, (e.event_date = ${D}) AS today, (e.event_date = ${D} + 1) AS tomorrow,
           e.start_time AS time, COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom theme' END, 'Theme TBC') AS theme,
           e.emirate, e.children_count AS kids,
           (SELECT count(*) FROM event_staff s WHERE s.event_id = e.id AND (s.assignee_id IS NOT NULL OR s.part_time_name IS NOT NULL))::int AS crew,
           (SELECT string_agg(DISTINCT COALESCE(tm.name, s.part_time_name), ', ') FROM event_staff s LEFT JOIN team_members tm ON tm.id = s.assignee_id
              WHERE s.event_id = e.id) AS crew_names,
           (SELECT count(*) FROM prep_tasks p WHERE p.event_id = e.id AND p.category = 'design' AND p.status <> 'completed')::int AS designs_open
      FROM events e LEFT JOIN themes th ON th.id = e.theme_id
     WHERE e.cancelled_at IS NULL AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
       AND e.event_date BETWEEN ${D} AND ${D} + 7
     ORDER BY e.event_date, e.start_time LIMIT 14`);
  const prep = await q(`
    SELECT p.title, to_char(e.event_date, 'Dy DD') AS day, COALESCE(th.name, 'Custom') AS theme, p.status
      FROM prep_tasks p JOIN events e ON e.id = p.event_id LEFT JOIN themes th ON th.id = e.theme_id
     WHERE p.status <> 'completed' AND e.cancelled_at IS NULL AND COALESCE(p.due_date, e.event_date) <= ${D} + 1 AND e.event_date >= ${D}
     ORDER BY COALESCE(p.due_date, e.event_date), p.id LIMIT 10`);
  const missing = await q(`SELECT item, quantity, COALESCE(assigned_name, '') AS who, status FROM missing_items
     WHERE status IN ('requested','ordered') ORDER BY created_at DESC LIMIT 10`);
  const stars = async (days: number) => q(`
    WITH work AS (
      SELECT COALESCE(tm.name, s.part_time_name) AS who, e.id AS event_id
        FROM event_staff s JOIN events e ON e.id = s.event_id LEFT JOIN team_members tm ON tm.id = s.assignee_id
       WHERE e.cancelled_at IS NULL AND e.event_date BETWEEN ${D} - ${days} AND ${D} AND COALESCE(tm.name, s.part_time_name) IS NOT NULL
       GROUP BY 1, 2)
    SELECT split_part(w.who, ' ', 1) AS name, count(*)::int AS parties,
           -- Only praise on the TV: a rating shows when the person's average is 4★ or more.
           CASE WHEN avg(r.stars) >= 4 THEN round(avg(r.stars)::numeric, 1) END AS stars,
           CASE WHEN avg(r.stars) >= 4 THEN count(r.stars)::int ELSE 0 END AS ratings
      FROM work w LEFT JOIN event_ratings r ON r.event_id = w.event_id
     GROUP BY 1 ORDER BY parties DESC, stars DESC NULLS LAST LIMIT 6`);
  const tipsWeek = await q(`SELECT split_part(tm.name, ' ', 1) AS name, count(*)::int AS tips FROM tips t JOIN team_members tm ON tm.id = t.member_id
     WHERE t.status = 'paid' AND t.created_at > now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 5`);
  const love = await q(`SELECT r.stars, r.feedback, COALESCE(th.name, 'Custom') AS theme, e.emirate
      FROM event_ratings r JOIN events e ON e.id = r.event_id LEFT JOIN themes th ON th.id = e.theme_id
     WHERE r.stars >= 4 AND length(COALESCE(r.feedback, '')) >= 8 ORDER BY r.created_at DESC LIMIT 4`);
  const month = (await q(`SELECT
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D}))::int AS this_month,
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D}) AND event_date <= ${D})::int AS done,
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D} - interval '1 month'))::int AS last_month
      FROM events WHERE cancelled_at IS NULL AND NOT COALESCE(date_tbd, false)`))[0] ?? {};
  const goal = Math.max(1, Math.ceil(Number(month.last_month ?? 0) * 1.2));
  const birthdays = await q(`SELECT split_part(name, ' ', 1) AS name, to_char(birthday, 'DD Mon') AS day FROM team_members
     WHERE active AND birthday IS NOT NULL
       AND (make_date(extract(year FROM ${D})::int, extract(month FROM birthday)::int, extract(day FROM birthday)::int) BETWEEN ${D} AND ${D} + 14)
     ORDER BY extract(month FROM birthday), extract(day FROM birthday)`);
  return { at: new Date().toISOString(), parties, prep, missing, starsWeek: await stars(7), starsMonth: await stars(30), tipsWeek, love,
    month: { booked: month.this_month ?? 0, done: month.done ?? 0, goal }, birthdays };
}
