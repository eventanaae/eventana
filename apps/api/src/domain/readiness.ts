/**
 * Owner, 3 Dec (Sheikha rebuild, §10): an Event Readiness Score for every upcoming party,
 * computed only from real Ops data. Green = ready, Amber = something pending, Red = a critical
 * gap close to the date. Sheikha reads it in her facts; GET /api/team/readiness returns it.
 */
import { pool } from '../db/pool.js';

export type Readiness = {
  id: string; day: string; daysLeft: number; theme: string | null; emirate: string | null;
  score: number; color: 'green' | 'amber' | 'red'; missing: string[];
};

export async function eventReadiness(days = 14): Promise<Readiness[]> {
  const r = await pool.query<any>(`
    SELECT e.id, to_char(e.event_date,'Dy DD Mon') AS day,
           (e.event_date - (now() AT TIME ZONE 'Asia/Dubai')::date)::int AS days_left,
           e.start_time, e.emirate, COALESCE(e.map_lat,0) <> 0 AS has_pin, COALESCE(e.location_note,'') AS note,
           COALESCE(th.name, CASE WHEN e.custom_theme THEN 'Custom' END) AS theme,
           (SELECT event_for FROM finance_receipts fr WHERE fr.event_id = e.id ORDER BY fr.id DESC LIMIT 1) AS kid,
           EXISTS (SELECT 1 FROM finance_receipts fr WHERE fr.event_id = e.id) AS has_receipt,
           (SELECT status FROM orders o WHERE o.id = e.order_id) AS order_status,
           (SELECT count(*) FROM prep_tasks pt WHERE pt.event_id = e.id AND pt.category = 'design' AND pt.status <> 'completed')::int AS designs_open,
           (SELECT count(*) FROM event_staff es WHERE es.event_id = e.id AND es.assignee_id IS NULL AND es.part_time_name IS NULL
               AND COALESCE(es.role,'') NOT ILIKE 'design%' AND COALESCE(es.needs_design,false) = false)::int AS open_slots,
           (SELECT count(*) FROM event_staff es WHERE es.event_id = e.id AND (es.assignee_id IS NOT NULL OR es.part_time_name IS NOT NULL))::int AS crew
      FROM events e LEFT JOIN themes th ON th.id = e.theme_id
     WHERE e.cancelled_at IS NULL AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd,false)
       AND e.event_date BETWEEN (now() AT TIME ZONE 'Asia/Dubai')::date AND (now() AT TIME ZONE 'Asia/Dubai')::date + $1::int
     ORDER BY e.event_date, e.start_time`, [days]);
  return r.rows.map((x) => {
    const missing: string[] = [];
    let score = 100;
    const miss = (label: string, pts: number) => { missing.push(label); score -= pts; };
    if (!x.theme) miss('theme', 20);
    if (!x.start_time) miss('time', 10);
    if (!x.has_pin) miss(x.note.length >= 6 ? 'map pin (address only)' : 'location', x.note.length >= 6 ? 5 : 20);
    if (!x.kid) miss("child's name", 5);
    if (!x.has_receipt && x.order_status !== 'paid' && x.order_status !== 'partially_refunded') miss('payment not confirmed', 20);
    if (Number(x.crew) === 0) miss('no crew', 25);
    else if (Number(x.open_slots) > 0) miss(`${x.open_slots} crew slot(s) open`, 10);
    if (Number(x.designs_open) > 0) miss(`${x.designs_open} design(s) not done`, 15);
    score = Math.max(0, score);
    const d = Number(x.days_left);
    // Red: a critical gap within 2 days (no crew, no location, no theme, unpaid, designs open on D-1/D-0).
    const critical = missing.some((m) => /^(no crew|location|theme|payment)/.test(m)) || (d <= 1 && Number(x.designs_open) > 0);
    const color: Readiness['color'] = !missing.length ? 'green' : (d <= 2 && critical) ? 'red' : 'amber';
    return { id: x.id, day: x.day, daysLeft: d, theme: x.theme, emirate: x.emirate, score, color, missing };
  });
}

/** One short block for Sheikha's facts. */
export async function readinessText(days = 7): Promise<string> {
  const rows = await eventReadiness(days).catch(() => []);
  if (!rows.length) return 'EVENT READINESS (next 7 days): no parties.';
  const icon = { green: '🟢', amber: '🟡', red: '🔴' } as const;
  return ['EVENT READINESS (next 7 days, from Ops data; use it, never guess):',
    ...rows.map((r) => `${icon[r.color]} ${r.id} ${r.day} (${r.daysLeft}d) ${r.theme ?? 'no theme'} · ${r.score}/100${r.missing.length ? ` · missing: ${r.missing.join(', ')}` : ' · ready'}`)].join('\n');
}
