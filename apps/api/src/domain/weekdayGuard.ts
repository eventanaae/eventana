import { pool } from '../db/pool.js';

/**
 * Owner, 8 Dec (Akbota): a message said «Thursday» for a party on Friday 11 Dec. Before a message to a
 * customer names a weekday, it must match the day of one of her upcoming bookings in the system.
 */
const DAYS: RegExp[] = [
  /\bsunday\b|الأحد|الاحد/i, /\bmonday\b|الإثنين|الاثنين|الاثنين/i, /\btuesday\b|الثلاثاء|الثلاثا/i,
  /\bwednesday\b|الأربعاء|الاربعاء|الاربعا/i, /\bthursday\b|الخميس/i, /\bfriday\b|الجمعة|الجمعه/i, /\bsaturday\b|السبت/i,
];
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdaysIn(text: string): number[] {
  return DAYS.flatMap((re, i) => (re.test(String(text ?? '')) ? [i] : []));
}

/** Pure check: null when fine, else what is wrong. `dates` are YYYY-MM-DD of her upcoming bookings. */
export function weekdayProblem(text: string, dates: string[]): string | null {
  const named = weekdaysIn(text);
  if (!named.length || !dates.length) return null;
  const real = dates.map((d) => new Date(`${d.slice(0, 10)}T12:00:00Z`).getUTCDay());
  const wrong = named.filter((n) => !real.includes(n));
  if (!wrong.length) return null;
  return `says ${wrong.map((n) => NAMES[n]).join('/')} but her booking is ${dates.map((d, i) => `${NAMES[real[i]]} ${d.slice(0, 10)}`).join(', ')}`;
}

export async function weekdayMismatch(phone: string, text: string): Promise<string | null> {
  if (!weekdaysIn(text).length) return null;
  const p9 = String(phone).replace(/\D/g, '').slice(-9);
  const r = await pool.query<{ d: string }>(`SELECT to_char(e.event_date,'YYYY-MM-DD') d FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND COALESCE(e.phase,'') <> 'Cancelled' AND e.date_tbd IS NOT TRUE
        AND e.event_date >= (now() at time zone 'Asia/Dubai')::date - 1 AND e.event_date < (now() at time zone 'Asia/Dubai')::date + 60`, [p9])
    .catch(() => ({ rows: [] as { d: string }[] }));
  return weekdayProblem(text, r.rows.map((x) => x.d));
}
