/**
 * Dubai wall-clock helpers. The UAE is UTC+4 all year (no DST), so a fixed
 * offset is exact. For SQL, prefer `now() AT TIME ZONE 'Asia/Dubai'`.
 */
const DUBAI_OFFSET_MS = 4 * 3_600_000;

/** The Dubai calendar day of `d` as YYYY-MM-DD. */
export const dubaiYmd = (d: Date = new Date()): string =>
  new Date(d.getTime() + DUBAI_OFFSET_MS).toISOString().slice(0, 10);

/** Today in Dubai as YYYY-MM-DD. */
export const dubaiToday = (): string => dubaiYmd();

/** The current hour (0-23) on the Dubai clock. */
export const dubaiHour = (): number => new Date(Date.now() + DUBAI_OFFSET_MS).getUTCHours();
