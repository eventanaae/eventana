import { pool } from '../db/pool.js';

/**
 * Marsha's KPIs (owner, 1 Dec 2026) — shown on her Ops home and the owner's.
 * Everything is on HER working time: 11:00–23:00 Dubai, her weekly day off excluded
 * (Tuesday until 30 Nov 2026, then team_members.weekly_day_off — Thursday).
 * Ratings and cancellations are not hers (owner). Crew-early and designs-on-time count only from
 * 1 Dec 2026 (she did not tick before). Not ticking in Ops = late, so it lowers her score.
 */
const OPEN = 11, CLOSE = 23;
const FROM_TICKING = '2026-12-01';
const dxb = (d: Date) => new Date(d.getTime() + 4 * 3_600_000); // shift so getUTC* = Dubai wall time
const ymd = (d: Date) => dxb(d).toISOString().slice(0, 10);

function offDay(dayYmd: string, thursdayFrom: string): number { return dayYmd < thursdayFrom ? 2 : 4; }

/** Working minutes between a and b. */
export function workMinutes(a: Date, b: Date, thursdayFrom = FROM_TICKING): number {
  if (b <= a) return 0;
  let tot = 0;
  const day = new Date(Date.UTC(dxb(a).getUTCFullYear(), dxb(a).getUTCMonth(), dxb(a).getUTCDate()));
  const endDay = ymd(b);
  for (let i = 0; i < 400; i++) {
    const key = day.toISOString().slice(0, 10);
    if (key > endDay) break;
    if (day.getUTCDay() !== offDay(key, thursdayFrom)) {
      const s = new Date(day.getTime() + (OPEN - 4) * 3_600_000), e = new Date(day.getTime() + (CLOSE - 4) * 3_600_000);
      const lo = Math.max(a.getTime(), s.getTime()), hi = Math.min(b.getTime(), e.getTime());
      if (hi > lo) tot += (hi - lo) / 60_000;
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return tot;
}
function workDays(a: Date, b: Date): number {
  let n = 0; const d = new Date(Date.UTC(dxb(a).getUTCFullYear(), dxb(a).getUTCMonth(), dxb(a).getUTCDate()));
  const end = ymd(b);
  for (let i = 0; i < 400; i++) {
    d.setUTCDate(d.getUTCDate() + 1); const k = d.toISOString().slice(0, 10);
    if (k > end) break;
    if (d.getUTCDay() !== offDay(k, FROM_TICKING)) n++;
  }
  return n;
}
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);

/** Snapshot (daily sweep): is each party 2 days ahead fully staffed? Recorded once, so it is fair later. */
export async function sweepCrewCheck(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ops_crew_checks (event_id TEXT PRIMARY KEY, event_date DATE NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), crew_complete BOOLEAN NOT NULL)`);
  await pool.query(`
    INSERT INTO ops_crew_checks (event_id, event_date, crew_complete)
    SELECT e.id, e.event_date,
           EXISTS (SELECT 1 FROM event_staff s WHERE s.event_id = e.id)
           AND NOT EXISTS (SELECT 1 FROM event_staff s WHERE s.event_id = e.id AND s.assignee_id IS NULL AND s.part_time_name IS NULL)
      FROM events e
     WHERE e.cancelled_at IS NULL AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
       AND e.event_date >= DATE '${FROM_TICKING}'
       AND e.event_date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 2
    ON CONFLICT (event_id) DO NOTHING`);
}

type Month = Record<string, number | string | null>;
let cache: { at: number; v: unknown } | null = null;

export async function marshaKpis(): Promise<unknown> {
  if (cache && Date.now() - cache.at < 15 * 60_000) return cache.v;
  const now = new Date();
  const months: string[] = [];
  for (let i = 6; i >= 0; i--) { const d = dxb(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
  const since = `${months[0]}-01`;
  const TEAM = `SELECT right(regexp_replace(coalesce(phone,''),'\\D','','g'),9) FROM team_members WHERE phone IS NOT NULL`;
  const conv = (await pool.query<{ s: Date; h: Date | null }>(`
    WITH m AS (SELECT phone, direction, created_at, lag(created_at) OVER (PARTITION BY phone ORDER BY created_at) prev
                 FROM whatsapp_messages WHERE line IS NULL AND created_at >= ($1::date - interval '1 day')
                  AND right(regexp_replace(phone,'\\D','','g'),9) NOT IN (${TEAM})),
         starts AS (SELECT phone, created_at s FROM m WHERE direction = 'in' AND created_at >= $1::date AND (prev IS NULL OR created_at - prev > interval '12 hours'))
    SELECT st.s, (SELECT min(w.created_at) FROM whatsapp_messages w WHERE w.phone = st.phone AND w.line IS NULL AND w.direction = 'out'
                    AND w.sent_by = 'staff' AND w.created_at > st.s
                    AND COALESCE(w.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(w.body,'') NOT ILIKE '%welcome to Eventana%') h
      FROM starts st`, [since])).rows;
  const first = (await pool.query<{ p: string; t: Date }>(`
    SELECT right(regexp_replace(phone,'\\D','','g'),9) p, min(created_at) t FROM whatsapp_messages
     WHERE line IS NULL AND direction = 'in' AND right(regexp_replace(phone,'\\D','','g'),9) NOT IN (${TEAM}) GROUP BY 1`)).rows;
  const rec = (await pool.query<{ bd: string; total: string; phones: string[] }>(`
    SELECT to_char(coalesce(r.booked_on, r.date), 'YYYY-MM-DD') bd, r.total_fils total,
           array_remove(ARRAY[right(regexp_replace(coalesce(hc.phone,''),'\\D','','g'),9), right(regexp_replace(coalesce(hc.phone_alt,''),'\\D','','g'),9),
             right(regexp_replace(coalesce((SELECT c.phone FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.id = r.event_id),''),'\\D','','g'),9)], '') phones
      FROM finance_receipts r LEFT JOIN historical_customers hc ON hc.id = r.customer_id
     WHERE coalesce(r.booked_on, r.date) >= ($1::date - interval '40 days')`, [since])).rows;
  const designs = (await pool.query<{ due: string; done: string | null; by: string | null }>(`
    SELECT to_char(p.due_date, 'YYYY-MM-DD') due, to_char(p.completed_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') done, p.completed_by by
      FROM prep_tasks p JOIN events e ON e.id = p.event_id
     WHERE p.category = 'design' AND e.cancelled_at IS NULL AND p.due_date >= DATE '${FROM_TICKING}'
       -- a design due TODAY only counts once it is ticked or the day is over (she still has today)
       AND (p.due_date < (now() AT TIME ZONE 'Asia/Dubai')::date
            OR (p.status = 'completed' AND p.due_date < (now() AT TIME ZONE 'Asia/Dubai')::date + 1))`)).rows;
  await pool.query(`CREATE TABLE IF NOT EXISTS ops_crew_checks (event_id TEXT PRIMARY KEY, event_date DATE NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), crew_complete BOOLEAN NOT NULL)`);
  const crew = (await pool.query<{ d: string; ok: boolean }>(`SELECT to_char(event_date, 'YYYY-MM-DD') d, crew_complete ok FROM ops_crew_checks`)).rows;

  const byPhone = new Map<string, number[]>();
  for (const r of rec) for (const p of r.phones) { const t = new Date(`${r.bd}T08:00:00Z`).getTime(); (byPhone.get(p) ?? byPhone.set(p, []).get(p)!).push(t); }

  const out: Month[] = months.map((m) => {
    const cs = conv.filter((c) => ymd(c.s).startsWith(m));
    const mins = cs.filter((c) => c.h).map((c) => workMinutes(c.s, c.h as Date));
    const noReply = cs.filter((c) => !c.h || workMinutes(c.s, c.h) > 12 * 60).length;
    const fresh = first.filter((f) => ymd(f.t).startsWith(m) && ymd(f.t) >= since);
    let booked = 0; const days: number[] = [];
    for (const f of fresh) {
      const t0 = f.t.getTime();
      const ts = (byPhone.get(f.p) ?? []).filter((t) => t >= t0 - 12 * 3_600_000 && t <= t0 + 30 * 86_400_000);
      if (ts.length) { booked++; days.push(workDays(f.t, new Date(Math.min(...ts)))); }
    }
    const rs = rec.filter((r) => r.bd.startsWith(m));
    const ds = designs.filter((d) => d.due.startsWith(m));
    const onTime = ds.filter((d) => d.done && !String(d.by ?? '').startsWith('system') && d.done <= d.due).length;
    const cr = crew.filter((c) => c.d.startsWith(m));
    const row: Month = {
      month: m,
      conversations: cs.length,
      replyAvgMin: mins.length ? Math.round(mins.reduce((x, y) => x + y, 0) / mins.length) : null,
      replyMedianMin: median(mins) == null ? null : Math.round((median(mins) as number) * 10) / 10,
      reply2minPct: pct(mins.filter((v) => v <= 2).length, cs.length),
      unansweredPct: pct(noReply, cs.length),
      newChatters: fresh.length,
      bookedIn30d: booked,
      bookingRatePct: pct(booked, fresh.length),
      daysToBook: median(days),
      bookings: rs.length,
      avgBookingAed: rs.length ? Math.round(rs.reduce((x, r) => x + Number(r.total), 0) / rs.length / 100) : null,
      crewEarlyPct: m >= FROM_TICKING.slice(0, 7) ? pct(cr.filter((c) => c.ok).length, cr.length) : null,
      crewChecked: m >= FROM_TICKING.slice(0, 7) ? cr.length : null,
      designsOnTimePct: m >= FROM_TICKING.slice(0, 7) ? pct(onTime, ds.length) : null,
      designsDue: m >= FROM_TICKING.slice(0, 7) ? ds.length : null,
    };
    // Score 0–100 from the parts she controls (targets: 80% ≤2 min, ≤5% unanswered, 100% crew early, 95% designs).
    const parts: number[] = [];
    if (row.reply2minPct != null) parts.push(Math.min(100, (Number(row.reply2minPct) / 80) * 100));
    if (row.unansweredPct != null) parts.push(Math.max(0, Math.min(100, 100 - (Number(row.unansweredPct) - 5) * 5)));
    if (row.crewEarlyPct != null) parts.push(Number(row.crewEarlyPct));
    if (row.designsOnTimePct != null) parts.push(Math.min(100, (Number(row.designsOnTimePct) / 95) * 100));
    row.score = parts.length ? Math.round(parts.reduce((x, y) => x + y, 0) / parts.length) : null;
    return row;
  });
  const v = {
    months: out,
    targets: { reply2minPct: 80, replyAvgMin: 30, unansweredPct: 5, crewEarlyPct: 100, designsOnTimePct: 95 },
    rules: 'Working time only: 11 AM – 11 PM Dubai, her day off excluded. Crew and designs count from 1 Dec 2026; not ticked in Ops = late.',
  };
  cache = { at: Date.now(), v };
  return v;
}
