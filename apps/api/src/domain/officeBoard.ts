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

/**
 * Audit 11 Dec: only 9,000 codes, so /tv/:code is rate-limited: 10 wrong tries per IP and
 * 100 wrong tries overall per 10 minutes, then every try is refused until the window ends.
 */
const TV_WINDOW_MS = 10 * 60_000;
const tvFails = new Map<string, { n: number; reset: number }>();
function tvBucket(key: string, now: number) {
  let b = tvFails.get(key);
  if (!b || b.reset <= now) { b = { n: 0, reset: now + TV_WINDOW_MS }; tvFails.set(key, b); }
  return b;
}
export function tvTryAllowed(ip: string, now = Date.now()): boolean {
  return tvBucket(`ip:${ip}`, now).n < 10 && tvBucket('all', now).n < 100;
}
export function tvTryFailed(ip: string, now = Date.now()): void {
  tvBucket(`ip:${ip}`, now).n += 1;
  tvBucket('all', now).n += 1;
  if (tvFails.size > 5000) for (const [k, b] of tvFails) if (b.reset <= now) tvFails.delete(k);
}
export function tvResetForTests(): void { tvFails.clear(); }

const D = `(now() AT TIME ZONE 'Asia/Dubai')::date`;
const q = async (sql: string) => (await pool.query(sql).catch((e) => { console.error('[board]', e.message); return { rows: [] as any[] }; })).rows;

// Not on the office TV: the owner, and Diana (runs the shop since 1 Dec, no party work).
export async function boardData() {
  const parties = await q(`
    SELECT e.id, to_char(e.event_date, 'Dy DD Mon') AS day, (e.event_date = ${D}) AS today, (e.event_date = ${D} + 1) AS tomorrow,
           e.start_time AS time, COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom theme' END, 'Theme TBC') AS theme,
           e.emirate, e.children_count AS kids,
           (SELECT count(*) FROM event_staff s WHERE s.event_id = e.id AND (s.assignee_id IS NOT NULL OR s.part_time_name IS NOT NULL))::int AS crew,
           (SELECT string_agg(DISTINCT COALESCE(tm.name, s.part_time_name), ', ') FROM event_staff s LEFT JOIN team_members tm ON tm.id = s.assignee_id
              WHERE s.event_id = e.id) AS crew_names,
           (SELECT count(*) FROM prep_tasks p WHERE p.event_id = e.id AND p.category = 'design' AND p.status <> 'completed')::int AS designs_open,
           -- Owner, 1 Dec: show what was ordered — the package, then every add-on (event_services).
           COALESCE(pk.name, (SELECT es.label FROM event_services es WHERE es.event_id = e.id AND es.label ILIKE '%package%' ORDER BY es.id LIMIT 1)) AS pkg,
           COALESCE((SELECT json_agg(es.label || CASE WHEN COALESCE(es.quantity, 1) > 1 THEN ' ×' || es.quantity ELSE '' END ORDER BY es.id)
                       FROM event_services es WHERE es.event_id = e.id AND es.label NOT ILIKE '%package%'), '[]') AS extras,
           COALESCE(e.extra_hours, 0) AS extra_hours,
           NULLIF(trim(COALESCE(e.team_note, '')), '') AS note,
           e.map_lat, e.map_lng, e.location_note, e.address
      FROM events e LEFT JOIN themes th ON th.id = e.theme_id LEFT JOIN packages pk ON pk.id = e.package_id
     WHERE e.cancelled_at IS NULL AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
       AND e.event_date BETWEEN ${D} AND ${D} + 7
     ORDER BY e.event_date, e.start_time LIMIT 14`);
  {
    const { driveEta, destinationOf } = await import('./boardEta.js');
    for (const e of parties as any[]) {
      e.eta = await driveEta(destinationOf(e), Boolean(e.today || e.tomorrow));
      e.has_location = Boolean(destinationOf(e));
      delete e.map_lat; delete e.map_lng; delete e.location_note; delete e.address; // never on the TV
    }
  }
  const prep = await q(`
    SELECT p.title, to_char(e.event_date, 'Dy DD') AS day, COALESCE(th.name, 'Custom') AS theme, p.status
      FROM prep_tasks p JOIN events e ON e.id = p.event_id LEFT JOIN themes th ON th.id = e.theme_id
     WHERE p.status <> 'completed' AND e.cancelled_at IS NULL AND COALESCE(p.due_date, e.event_date) <= ${D} + 1 AND e.event_date >= ${D}
     ORDER BY COALESCE(p.due_date, e.event_date), p.id LIMIT 10`);
  const missing = await q(`SELECT item, quantity, COALESCE(assigned_name, '') AS who, status FROM missing_items
     WHERE status IN ('requested','ordered') ORDER BY created_at DESC LIMIT 8`);
  // Owner, 1 Dec: one box per employee with what THEY do today (their prep tasks due today or
  // overdue, for parties still ahead) + what they already ticked done today. Only real staff.
  const people = await q(`
    WITH staff AS (SELECT id, split_part(name, ' ', 1) AS name, role FROM team_members
                    WHERE active AND lower(name) NOT IN ('shan','sheem','diana')),
    open AS (SELECT s.member_id, p.title, p.status, COALESCE(th.name, 'Custom') AS theme, to_char(e.event_date, 'Dy DD') AS day,
                    (COALESCE(p.due_date, e.event_date) < ${D}) AS late, COALESCE(p.due_date, e.event_date) AS due, e.event_date, p.id
               FROM prep_tasks p JOIN prep_task_staff s ON s.task_id = p.id JOIN events e ON e.id = p.event_id
               LEFT JOIN themes th ON th.id = e.theme_id
              WHERE p.status <> 'completed' AND e.cancelled_at IS NULL AND e.phase <> 'Cancelled'
                AND e.event_date >= ${D} AND COALESCE(p.due_date, e.event_date) <= ${D})
    SELECT st.name, st.role,
           COALESCE((SELECT json_agg(json_build_object('title', o.title, 'theme', o.theme, 'day', o.day, 'late', o.late, 'status', o.status)
                              ORDER BY o.due, o.event_date, o.id) FROM open o WHERE o.member_id = st.id), '[]') AS todo,
           (SELECT count(*) FROM prep_tasks p JOIN prep_task_staff s ON s.task_id = p.id
             WHERE s.member_id = st.id AND p.status = 'completed'
               AND (p.completed_at AT TIME ZONE 'Asia/Dubai')::date = ${D})::int AS done_today
      FROM staff st ORDER BY st.name`);
  // Stars = the SAME points as the Ops competition (admin /kpis, owner spec 1 Sep, doubled 8 Oct):
  // 20 per completed party (real roster, no imports/tests), 40 per 5★, 40 per Glam Doll party,
  // AED 1 = 1 point on parties brought in with their code. A points-wiping warning zeroes the month.
  // Only real team members (no part-timers), Sheem excluded. No money on the TV.
  const stars = async (from: string, to = D) => q(`
    WITH staff AS (SELECT id, split_part(name, ' ', 1) AS name FROM team_members WHERE active AND lower(name) NOT IN ('shan','sheem','diana')),
    ev AS (SELECT DISTINCT et.member_id, e.id FROM event_team et JOIN events e ON e.id = et.event_id LEFT JOIN customers c ON c.id = e.customer_id
            WHERE e.event_date BETWEEN ${from} AND ${to} AND e.event_date >= DATE '2026-09-01'
              AND EXISTS (SELECT 1 FROM event_staff es WHERE es.event_id = e.id AND es.assignee_id IS NOT NULL)
              AND e.source IS DISTINCT FROM 'quickbooks_import' AND COALESCE(c.name,'') !~* '(test|demo)'
              AND e.phase = 'Event Completed'),
    pts AS (SELECT st.name,
       (SELECT count(*) FROM ev WHERE ev.member_id = st.id)::int AS parties,
       (SELECT count(*) FROM event_ratings r JOIN ev ON ev.id = r.event_id AND ev.member_id = st.id WHERE r.stars = 5)::int AS five,
       (SELECT count(DISTINCT e.id) FROM events e JOIN event_staff gs ON gs.event_id = e.id AND (gs.source ILIKE '%glam%' OR gs.role ILIKE '%glam%')
          JOIN event_staff crew ON crew.event_id = e.id AND crew.assignee_id = st.id LEFT JOIN customers c ON c.id = e.customer_id
         WHERE e.phase = 'Event Completed' AND e.event_date BETWEEN ${from} AND ${to} AND e.event_date >= DATE '2026-09-01'
           AND e.source IS DISTINCT FROM 'quickbooks_import' AND COALESCE(c.name,'') !~* '(test|demo)')::int AS glam,
       (SELECT COALESCE(SUM(event_value_fils), 0) / 100 FROM staff_referral_events x
         WHERE x.member_id = st.id AND (x.created_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN ${from} AND ${to})::int AS ref,
       EXISTS (SELECT 1 FROM staff_warnings w WHERE w.member_id = st.id AND w.affects_points = true
                AND w.ym = to_char(${from}, 'YYYY-MM') AND ${from} = date_trunc('month', ${from})::date) AS wiped
      FROM staff st)
    SELECT name, parties, five, glam, CASE WHEN wiped THEN 0 ELSE parties * 20 + five * 40 + glam * 40 + ref END AS points
      FROM pts ORDER BY points DESC, five DESC, name`)
    .then((r) => r.filter((x: any) => Number(x.points) > 0).slice(0, 6));
  // On the 1st nobody has points yet: show last month's stars until this month has some.
  const monthStars = async () => {
    const now = await stars(`date_trunc('month', ${D})::date`);
    if (now.length) return { starsMonth: now, starsMonthLabel: 'this month' };
    const last = await stars(`(date_trunc('month', ${D}) - interval '1 month')::date`, `(date_trunc('month', ${D}) - interval '1 day')::date`);
    return { starsMonth: last, starsMonthLabel: 'last month' };
  };
  // Owner, 1 Dec: tips for THIS MONTH (names + how many, never amounts).
  const tipsMonth = await q(`SELECT split_part(tm.name, ' ', 1) AS name, count(*)::int AS tips FROM tips t JOIN team_members tm ON tm.id = t.member_id
     WHERE t.status = 'paid' AND (t.created_at AT TIME ZONE 'Asia/Dubai')::date >= date_trunc('month', ${D})::date
     GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6`);
  // Who is off today: weekly rest day or approved leave (same rule as the Ops "Off today" panel).
  const offToday = await q(`SELECT DISTINCT split_part(tm.name, ' ', 1) AS name,
       CASE WHEN EXISTS (SELECT 1 FROM staff_days_off d WHERE d.member_id = tm.id AND d.status = 'approved'
                          AND ${D} BETWEEN d.start_date AND d.end_date) THEN 'leave' ELSE 'day off' END AS why
     FROM team_members tm WHERE tm.active AND lower(tm.name) NOT IN ('shan','sheem','diana') AND (
       tm.weekly_day_off = EXTRACT(DOW FROM ${D})::int
       OR EXISTS (SELECT 1 FROM staff_days_off d WHERE d.member_id = tm.id AND d.status = 'approved' AND ${D} BETWEEN d.start_date AND d.end_date))
     ORDER BY 1`);
  // Owner, 1 Dec: what families said in the LAST 10 DAYS — the app's own ratings and Google reviews.
  // Praise only on the office TV (4★+); never a customer's name.
  const love = await q(`
    SELECT * FROM (
      SELECT r.stars, NULLIF(trim(COALESCE(r.feedback, '')), '') AS feedback, COALESCE(th.name, 'Custom') AS theme, e.emirate,
             'app' AS src, r.created_at AS at, to_char(e.event_date, 'Dy DD Mon') AS day,
             (SELECT string_agg(DISTINCT split_part(COALESCE(tm.name, s.part_time_name), ' ', 1), ', ') FROM event_staff s
                LEFT JOIN team_members tm ON tm.id = s.assignee_id WHERE s.event_id = e.id) AS crew
        FROM event_ratings r JOIN events e ON e.id = r.event_id LEFT JOIN themes th ON th.id = e.theme_id
       WHERE r.stars >= 4 AND r.created_at > now() - interval '10 days'
      UNION ALL
      SELECT g.rating, NULLIF(trim(COALESCE(g.comment, '')), ''), NULL, NULL, 'google', g.review_created_at, to_char(g.review_created_at AT TIME ZONE 'Asia/Dubai', 'Dy DD Mon'), NULL
        FROM google_reviews g WHERE g.rating >= 4 AND g.review_created_at > now() - interval '10 days'
    ) x ORDER BY (feedback IS NULL), at DESC LIMIT 6`);
  const month = (await q(`SELECT
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D}))::int AS this_month,
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D}) AND event_date <= ${D})::int AS done,
      count(*) FILTER (WHERE date_trunc('month', event_date) = date_trunc('month', ${D} - interval '1 month'))::int AS last_month
      FROM events WHERE cancelled_at IS NULL AND NOT COALESCE(date_tbd, false)`))[0] ?? {};
  const goal = Math.max(1, Math.ceil(Number(month.last_month ?? 0) * 1.2));
  const birthdays = await q(`SELECT split_part(name, ' ', 1) AS name, to_char(birthday, 'DD Mon') AS day,
       (extract(month FROM birthday) = extract(month FROM ${D}) AND extract(day FROM birthday) = extract(day FROM ${D})) AS today FROM team_members
     WHERE active AND birthday IS NOT NULL
       AND (make_date(extract(year FROM ${D})::int, extract(month FROM birthday)::int, extract(day FROM birthday)::int) BETWEEN ${D} AND ${D} + 14)
     ORDER BY extract(month FROM birthday), extract(day FROM birthday)`);
  return { at: new Date().toISOString(), parties, prep, missing, people, starsWeek: await stars(`${D} - 6`), ...(await monthStars()), tipsMonth, offToday, love,
    month: { booked: month.this_month ?? 0, done: month.done ?? 0, goal }, birthdays };
}
