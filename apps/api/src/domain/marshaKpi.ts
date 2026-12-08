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

// Her days off, from the system (owner, 1 Dec): weekly_day_off as it was on each day (daily log), approved
// leave (staff_days_off) and one-off swaps. Before the log started: Tuesday (until 30 Nov 2026).
let OFF_LOG = new Map<string, number | null>();   // ymd → weekly day off that day
let OFF_NOW: number | null = 4;
let LEAVE: Array<[string, string]> = [];
function isOff(dayYmd: string, dow: number): boolean {
  if (LEAVE.some(([a, b]) => dayYmd >= a && dayYmd <= b)) return true;
  const w = OFF_LOG.has(dayYmd) ? OFF_LOG.get(dayYmd) : dayYmd < '2026-12-01' ? 2 : OFF_NOW;
  return w != null && dow === w;
}
function offDay(dayYmd: string, _x: string): number { return -1; } // kept for signature; isOff() decides

/** Working minutes between a and b. */
export function workMinutes(a: Date, b: Date, thursdayFrom = FROM_TICKING): number {
  if (b <= a) return 0;
  let tot = 0;
  const day = new Date(Date.UTC(dxb(a).getUTCFullYear(), dxb(a).getUTCMonth(), dxb(a).getUTCDate()));
  const endDay = ymd(b);
  for (let i = 0; i < 400; i++) {
    const key = day.toISOString().slice(0, 10);
    if (key > endDay) break;
    if (!isOff(key, day.getUTCDay())) {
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
    if (!isOff(k, d.getUTCDay())) n++;
  }
  return n;
}
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);

/** Snapshot (daily sweep): is each party 2 days ahead fully staffed? Recorded once, so it is fair later. */
// Owner, 1 Dec 2026: "complete booking" = 2 days before the party it has a location (pin or address),
// a real theme, its order (package/items) and a full crew. Snapshot once per party, so it is fair later.
const COMPLETE_SQL = `
  WITH x AS (
    SELECT e.id, e.event_date,
      EXISTS (SELECT 1 FROM event_staff s WHERE s.event_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM event_staff s WHERE s.event_id = e.id AND s.assignee_id IS NULL AND s.part_time_name IS NULL) AS crew_ok,
      ((abs(COALESCE(e.map_lat, 0)) > 1 AND abs(COALESCE(e.map_lng, 0)) > 1)
        OR length(trim(COALESCE(e.location_note, ''))) >= 6
        OR length(trim(concat_ws(' ', e.address->>'details', e.address->>'area', e.address->>'street'))) >= 6) AS location_ok,
      (e.theme_id IS NOT NULL OR (COALESCE(e.custom_theme, false) AND length(trim(COALESCE(e.custom_theme_brief::text, ''))) > 2)
        OR e.celebration_type NOT IN ('kids')) AS theme_ok,
      (e.package_id IS NOT NULL OR EXISTS (SELECT 1 FROM event_services es WHERE es.event_id = e.id)) AS order_ok
    FROM events e
    WHERE e.cancelled_at IS NULL AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
      AND e.event_date >= DATE '${FROM_TICKING}' + 2 AND e.event_date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 1)`; // checked at the END of the day 2 days before (she has that whole day) // first fair party: 3 Dec (its 2-day mark is 1 Dec)

/** Snapshot (daily sweep): each party 2 days ahead — crew full? whole booking complete? Recorded once. */
export async function logDayOff(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS staff_day_off_log (member_id TEXT NOT NULL, day DATE NOT NULL, weekly_day_off SMALLINT, PRIMARY KEY (member_id, day))`);
  await pool.query(`INSERT INTO staff_day_off_log (member_id, day, weekly_day_off)
    SELECT id, (now() AT TIME ZONE 'Asia/Dubai')::date, weekly_day_off FROM team_members WHERE active
    ON CONFLICT (member_id, day) DO UPDATE SET weekly_day_off = EXCLUDED.weekly_day_off`);
}

export async function sweepCrewCheck(): Promise<void> {
  // Owner, 1 Dec: a snapshot taken early on the deadline day was unfair — drop any taken before the day ended (once).
  await pool.query(`CREATE TABLE IF NOT EXISTS ops_crew_checks (event_id TEXT PRIMARY KEY, event_date DATE NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), crew_complete BOOLEAN NOT NULL)`);
  const fix = await pool.query(`INSERT INTO app_kv (k) VALUES ('crew_checks_eod_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
  if (fix.rowCount) await pool.query(`DELETE FROM ops_crew_checks WHERE (checked_at AT TIME ZONE 'Asia/Dubai')::date >= event_date - 2`);
  await (await import('./staffDays.js')).restoreMarshaTuesday().catch((e) => console.error('[day-off-restore]', e.message));
  await logDayOff().catch((e) => console.error('[day-off-log]', e.message));
  await pool.query(`CREATE TABLE IF NOT EXISTS ops_crew_checks (event_id TEXT PRIMARY KEY, event_date DATE NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), crew_complete BOOLEAN NOT NULL)`);
  await pool.query(`ALTER TABLE ops_crew_checks ADD COLUMN IF NOT EXISTS booking_complete BOOLEAN, ADD COLUMN IF NOT EXISTS missing TEXT[]`);
  await pool.query(`${COMPLETE_SQL}
    INSERT INTO ops_crew_checks (event_id, event_date, crew_complete, booking_complete, missing)
    SELECT id, event_date, crew_ok, crew_ok AND location_ok AND theme_ok AND order_ok,
           array_remove(ARRAY[CASE WHEN NOT location_ok THEN 'location' END, CASE WHEN NOT theme_ok THEN 'theme' END,
                              CASE WHEN NOT order_ok THEN 'order' END, CASE WHEN NOT crew_ok THEN 'crew' END], NULL)
      FROM x
    ON CONFLICT (event_id) DO UPDATE SET booking_complete = EXCLUDED.booking_complete, missing = EXCLUDED.missing
      WHERE ops_crew_checks.booking_complete IS NULL`);
}

/** A first message that needs no answer ("thanks", "ok", only emoji) does not count for or against her. */
export function needsNoReply(body: string | null | undefined): boolean {
  const t = String(body ?? '').trim().toLowerCase();
  if (!t) return false; // media (photo/voice) — needs a look
  if (t.length <= 40 && /^(thanks?( you)?|thank u|thx|ty|ok(ay|ey)?|okk+|done|noted|sure|great|perfect|welcome|thank (you|u) (very much|so much)|ما تقصرون|م تقصرون|تستاهلون|شكرا|شكراً|مشكور[ةه]?|مشكورين|تسلم[ين]?|يعطيك العافيه|يعطيج العافيه|يعطيك العافية|يعطيج العافية|الله يعطيك العافية|اوكي|اوك|تمام|زين|حلو|ممتاز|ان شاء الله|إن شاء الله|ماشي)[\s!.،,🙏❤️💕💖🌹👍😊🥰😍✨]*$/u.test(t)) return true;
  return /^[\p{Extended_Pictographic}\p{Emoji_Component}\s!.,،?؟]+$/u.test(t);
}

type Month = Record<string, number | string | null>;
let cache: { at: number; v: unknown } | null = null;
export function clearKpiCache(): void { cache = null; }

export async function marshaKpis(): Promise<unknown> {
  if (cache && Date.now() - cache.at < 15 * 60_000) return cache.v;
  await logDayOff().catch(() => {});
  const mid = (await pool.query<{ id: string; w: number | null }>(`SELECT id, weekly_day_off w FROM team_members WHERE lower(split_part(name,' ',1)) = 'marsha' LIMIT 1`)).rows[0];
  OFF_NOW = mid?.w ?? null;
  OFF_LOG = new Map((await pool.query<{ d: string; w: number | null }>(`SELECT to_char(day,'YYYY-MM-DD') d, weekly_day_off w FROM staff_day_off_log WHERE member_id = $1`, [mid?.id ?? ''])).rows.map((r) => [r.d, r.w]));
  // OFF_LOG only has days the system saw; fill the gaps after a logged day with that day's value.
  LEAVE = (await pool.query<{ a: string; b: string }>(`SELECT to_char(start_date,'YYYY-MM-DD') a, to_char(end_date,'YYYY-MM-DD') b FROM staff_days_off WHERE member_id = $1 AND status = 'approved'`, [mid?.id ?? ''])).rows.map((r) => [r.a, r.b]);
  const now = new Date();
  const months: string[] = [];
  for (let i = 6; i >= 0; i--) { const d = dxb(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
  const since = `${months[0]}-01`;
  // Owner, 2 Dec: only CUSTOMER chats count. Team, part-timers, drivers, suppliers and contacts marked
  // as not a customer (spam, workers asking about pay) are left out.
  const TEAM = `SELECT right(regexp_replace(coalesce(phone,''),'\\D','','g'),9) FROM (
      SELECT phone FROM team_members UNION ALL SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers
      UNION ALL SELECT phone FROM suppliers UNION ALL SELECT phone9 FROM ai_contact_kind WHERE kind NOT IN ('customer','customer_no_offer')
      UNION ALL SELECT unnest(ARRAY['971566069616','971564500777','971564534077'])) x WHERE phone IS NOT NULL`;
  const conv = (await pool.query<{ s: Date; h: Date | null; b: string | null }>(`
    WITH m AS (SELECT phone, direction, created_at, body, lag(created_at) OVER (PARTITION BY phone ORDER BY created_at) prev
                 FROM whatsapp_messages WHERE ((line IS NULL AND created_at < TIMESTAMPTZ '2026-11-30 21:00:00+00') OR (line = '0777' AND created_at >= TIMESTAMPTZ '2026-11-30 21:00:00+00')) AND created_at >= ($1::date - interval '1 day')
                  AND right(regexp_replace(phone,'\\D','','g'),9) NOT IN (${TEAM})),
         -- Owner, 2 Dec: phone re-syncs dumped hundreds of empty "messages" at once (545 on 28 Nov 22:00);
         -- they are not real chats. A minute where 5+ different numbers got an empty message is a sync.
         sync AS (SELECT date_trunc('minute', created_at) mi FROM whatsapp_messages WHERE direction = 'in' AND COALESCE(body,'') = ''
                    AND created_at >= ($1::date - interval '1 day') GROUP BY 1 HAVING count(DISTINCT phone) >= 5),
         starts AS (SELECT phone, created_at s, body b FROM m WHERE direction = 'in' AND created_at >= $1::date AND (prev IS NULL OR created_at - prev > interval '12 hours')
                      AND NOT (COALESCE(body,'') = '' AND date_trunc('minute', created_at) IN (SELECT mi FROM sync))
                      -- Owner review, 2 Dec: a customer who wrote to the notifications number (4077) got the automatic
                      -- "this number is for notifications only" reply; that chat is not Marsha's.
                      AND NOT EXISTS (SELECT 1 FROM whatsapp_messages a WHERE a.phone = m.phone AND a.direction = 'out'
                        AND a.body LIKE '%رقم آلي%' AND a.created_at BETWEEN m.created_at AND m.created_at + interval '10 minutes'))
    SELECT st.s, st.b, (SELECT min(w.created_at) FROM whatsapp_messages w WHERE w.phone = st.phone AND (w.line IS NULL OR w.line = '0777') AND w.direction = 'out'
                    AND w.sent_by = 'staff' AND w.created_at > st.s
                    AND COALESCE(w.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(w.body,'') NOT ILIKE '%welcome to Eventana%'
                    AND COALESCE(w.body,'') NOT LIKE 'السعر يختلف حسب الباقة اللي تختارونها%') h
      FROM starts st`, [since])).rows
    // 1 Dec 2026: Render outage (02:30–08:30 UTC). Customer messages sent during it reached us in one
    // backlog at 08:31–08:45 UTC with the arrival time, not the real one; only those chats are not counted.
    // Before and after it, messages arrived live (checked minute by minute, 2 Dec), so their times are real.
    .filter((c) => !needsNoReply(c.b) && !(c.s >= new Date('2026-12-01T02:30:00Z') && c.s < new Date('2026-12-01T08:46:00Z')));
  const first = (await pool.query<{ p: string; t: Date }>(`
    SELECT right(regexp_replace(phone,'\\D','','g'),9) p, min(created_at) t FROM whatsapp_messages
     WHERE ((line IS NULL AND created_at < TIMESTAMPTZ '2026-11-30 21:00:00+00') OR (line = '0777' AND created_at >= TIMESTAMPTZ '2026-11-30 21:00:00+00')) AND direction = 'in' AND right(regexp_replace(phone,'\\D','','g'),9) NOT IN (${TEAM}) GROUP BY 1`)).rows;
  const rec = (await pool.query<{ bd: string; total: string; phones: string[] }>(`
    SELECT to_char(coalesce(r.booked_on, r.date), 'YYYY-MM-DD') bd, r.total_fils total,
           array_remove(ARRAY[right(regexp_replace(coalesce(hc.phone,''),'\\D','','g'),9), right(regexp_replace(coalesce(hc.phone_alt,''),'\\D','','g'),9),
             right(regexp_replace(coalesce((SELECT c.phone FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.id = r.event_id),''),'\\D','','g'),9)], '') phones
      FROM finance_receipts r LEFT JOIN historical_customers hc ON hc.id = r.customer_id
     WHERE coalesce(r.booked_on, r.date) >= ($1::date - interval '40 days')`, [since])).rows;
  const designs = (await pool.query<{ due: string; done: string | null; by: string | null; steps: boolean }>(`
    SELECT to_char(p.due_date, 'YYYY-MM-DD') due, to_char(p.completed_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') done, p.completed_by by,
           -- designed + printed + handed to the team, all ticked (owner, 1 Dec)
           NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p.checklist, '[]'::jsonb)) x WHERE NOT COALESCE((x->>'done')::boolean, false)) steps
      FROM prep_tasks p JOIN events e ON e.id = p.event_id
     WHERE p.category = 'design' AND e.cancelled_at IS NULL AND p.due_date >= DATE '${FROM_TICKING}'
       -- owner, 1 Dec: tasks ticked before 1 Dec (the bulk ticking) are not counted at all
       AND (p.completed_at IS NULL OR p.completed_at >= TIMESTAMPTZ '2026-12-01 00:00:00+04')
       -- a design due TODAY only counts once it is ticked or the day is over (she still has today)
       AND (p.due_date < (now() AT TIME ZONE 'Asia/Dubai')::date
            OR (p.status = 'completed' AND p.due_date < (now() AT TIME ZONE 'Asia/Dubai')::date + 1))`)).rows;
  await pool.query(`CREATE TABLE IF NOT EXISTS ops_crew_checks (event_id TEXT PRIMARY KEY, event_date DATE NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), crew_complete BOOLEAN NOT NULL)`);
  await pool.query(`ALTER TABLE ops_crew_checks ADD COLUMN IF NOT EXISTS booking_complete BOOLEAN, ADD COLUMN IF NOT EXISTS missing TEXT[]`);
  const crew = (await pool.query<{ d: string; ok: boolean; full: boolean | null }>(`SELECT to_char(event_date, 'YYYY-MM-DD') d, crew_complete ok, booking_complete full FROM ops_crew_checks WHERE event_date >= DATE '${FROM_TICKING}' + 2`)).rows;
  // Add-on attach: bookings whose party has at least one add-on (not the package line).
  const addons = (await pool.query<{ bd: string; has: boolean }>(`
    SELECT to_char(coalesce(r.booked_on, r.date), 'YYYY-MM-DD') bd,
           EXISTS (SELECT 1 FROM event_services es WHERE es.event_id = r.event_id AND es.label NOT ILIKE '%package%') has
      FROM finance_receipts r WHERE r.event_id IS NOT NULL AND coalesce(r.booked_on, r.date) >= $1::date`, [since])).rows;

  // Parties ON the calendar per month (by party date) — December shows its booked parties from day 1.
  const partyRows = (await pool.query<{ m: string; n: number }>(`SELECT to_char(event_date,'YYYY-MM') m, count(*)::int n FROM events
     WHERE cancelled_at IS NULL AND phase <> 'Cancelled' AND NOT COALESCE(date_tbd, false) AND event_date >= $1::date GROUP BY 1`, [since])).rows;
  const partiesBy = new Map(partyRows.map((r) => [r.m, Number(r.n)]));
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
    const onTime = ds.filter((d) => d.done && d.steps && !String(d.by ?? '').startsWith('system') && d.done <= d.due).length;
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
      partiesInMonth: partiesBy.get(m) ?? 0,
      avgBookingAed: rs.length ? Math.round(rs.reduce((x, r) => x + Number(r.total), 0) / rs.length / 100) : null,
      crewEarlyPct: m >= FROM_TICKING.slice(0, 7) ? pct(cr.filter((c) => c.ok).length, cr.length) : null,
      crewChecked: m >= FROM_TICKING.slice(0, 7) ? cr.length : null,
      designsOnTimePct: m >= FROM_TICKING.slice(0, 7) ? pct(onTime, ds.length) : null,
      designsDue: m >= FROM_TICKING.slice(0, 7) ? ds.length : null,
      bookingCompletePct: m >= FROM_TICKING.slice(0, 7) ? pct(cr.filter((c) => c.full).length, cr.filter((c) => c.full != null).length) : null,
      addonPct: (() => { const a = addons.filter((x) => x.bd.startsWith(m)); return pct(a.filter((x) => x.has).length, a.length); })(),
      reply2minTarget: m === '2026-12' ? 55 : m === '2027-01' ? 65 : 80, // past months stay on the full 80% target
    };
    // Score 0–100 (owner, 1 Dec): reply ≤2 min 40% (target steps 55% Dec → 65% Jan → 80% Feb), unanswered ≤5% 20%,
    // complete booking 2 days before 20%, designs on time ≥95% 20%. Missing parts are skipped and weights re-spread.
    const parts: Array<[number, number]> = [];
    if (row.reply2minPct != null) parts.push([Math.min(100, (Number(row.reply2minPct) / Number(row.reply2minTarget)) * 100), 40]);
    if (row.unansweredPct != null) parts.push([Math.max(0, Math.min(100, 100 - (Number(row.unansweredPct) - 5) * 5)), 20]);
    if (row.bookingCompletePct != null) parts.push([Number(row.bookingCompletePct), 20]);
    if (row.designsOnTimePct != null) parts.push([Math.min(100, (Number(row.designsOnTimePct) / 95) * 100), 20]);
    const w = parts.reduce((x, [, k]) => x + k, 0);
    row.score = parts.length ? Math.round(parts.reduce((x, [v, k]) => x + v * k, 0) / w) : null;
    return row;
  });
  const v = {
    updatedAt: new Date().toISOString(),
    months: out,
    targets: { reply2minPct: 80, replyAvgMin: 30, unansweredPct: 5, crewEarlyPct: 100, designsOnTimePct: 95, bookingCompletePct: 100 },
    rules: 'Working time only: 11 AM – 11 PM Dubai, her day off excluded. Crew and designs count from 1 Dec 2026; not ticked in Ops = late.',
  };
  cache = { at: Date.now(), v };
  return v;
}
