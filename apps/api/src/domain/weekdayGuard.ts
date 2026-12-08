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

const MONTHS: Array<[RegExp, number]> = [
  [/^(jan(uary)?|يناير)$/i, 0], [/^(feb(ruary)?|فبراير)$/i, 1], [/^(mar(ch)?|مارس)$/i, 2], [/^(apr(il)?|أبريل|ابريل)$/i, 3],
  [/^(may|مايو)$/i, 4], [/^(jun(e)?|يونيو)$/i, 5], [/^(jul(y)?|يوليو)$/i, 6], [/^(aug(ust)?|أغسطس|اغسطس)$/i, 7],
  [/^(sep(t(ember)?)?|سبتمبر)$/i, 8], [/^(oct(ober)?|أكتوبر|اكتوبر)$/i, 9], [/^(nov(ember)?|نوفمبر)$/i, 10], [/^(dec(ember)?|ديسمبر)$/i, 11],
];
const DAY_WORD = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday|الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الثلاثا|الأربعاء|الاربعاء|الاربعا|الخميس|الجمعة|الجمعه|السبت';
const MONTH_WORD = '[A-Za-z]{3,9}|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر';

/**
 * Owner, 8 Dec (Afra): «Sunday 14th December» when the 14th is a Monday. Every weekday written next to a
 * date must be that date's real weekday (the date taken as its next coming occurrence, Dubai time).
 */
export function weekdayDateProblem(text: string, today = new Date(Date.now() + 4 * 3600 * 1000)): string | null {
  const t = String(text ?? '');
  const pairs: Array<[string, string, string]> = [];
  const dayFirst = new RegExp(`(${DAY_WORD})[,،]?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_WORD})`, 'gi');
  const dateFirst = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_WORD})[,،]?\\s+(?:is\\s+(?:a\\s+)?|هو\\s+|يوم\\s+|يصادف\\s+(?:يوم\\s+)?)?(${DAY_WORD})`, 'gi');
  for (const m of t.matchAll(dayFirst)) pairs.push([m[1], m[2], m[3]]);
  for (const m of t.matchAll(dateFirst)) pairs.push([m[3], m[1], m[2]]);
  for (const [w, d, mo] of pairs) {
    const month = MONTHS.find(([re]) => re.test(mo))?.[1];
    const named = weekdaysIn(w)[0];
    if (month === undefined || named === undefined) continue;
    const day = Number(d);
    let y = today.getUTCFullYear();
    const cand = Date.UTC(y, month, day);
    if (cand < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - 7 * 86400000) y += 1;
    const real = new Date(Date.UTC(y, month, day)).getUTCDay();
    if (real !== named) return `says ${NAMES[named]} ${day} ${mo} but ${day} ${mo} ${y} is a ${NAMES[real]}`;
  }
  return null;
}

export async function weekdayMismatch(phone: string, text: string): Promise<string | null> {
  if (!weekdaysIn(text).length) return null;
  const pair = weekdayDateProblem(text);
  if (pair) return pair;
  // A weekday written with its own (correct) date is fine even if it isn't her booking's day.
  const datedOk = new RegExp(`(${DAY_WORD})[,،]?\\s+(?:the\\s+)?\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_WORD})[,،]?\\s+(?:is\\s+(?:a\\s+)?|هو\\s+|يوم\\s+)?(${DAY_WORD})`, 'gi');
  if (!weekdaysIn(text.replace(datedOk, ' ')).length) return null;
  const p9 = String(phone).replace(/\D/g, '').slice(-9);
  const r = await pool.query<{ d: string }>(`SELECT to_char(e.event_date,'YYYY-MM-DD') d FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND COALESCE(e.phase,'') <> 'Cancelled' AND e.date_tbd IS NOT TRUE
        AND e.event_date >= (now() at time zone 'Asia/Dubai')::date - 1 AND e.event_date < (now() at time zone 'Asia/Dubai')::date + 60`, [p9])
    .catch(() => ({ rows: [] as { d: string }[] }));
  return weekdayProblem(text, r.rows.map((x) => x.d));
}
