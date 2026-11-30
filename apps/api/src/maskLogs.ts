/**
 * Audit 30 Nov (E04, privacy): customer phone numbers must not sit in the server logs.
 * Every console line has UAE mobiles masked to the last 4 digits: 971501234567 → 9715•••••4567.
 * Imported first in index.ts, so it covers every module.
 */
const RE = /(\+?971|\b0)(5\d)(\d{4})(\d{3})\b/g;
export const maskPhones = (s: string) => s.replace(RE, (_m, cc: string, p: string, _mid: string, last: string) => `${cc}${p}•••${String(_mid).slice(-1)}${last}`);
for (const k of ['log', 'info', 'warn', 'error'] as const) {
  const orig = console[k].bind(console);
  console[k] = (...args: unknown[]) => orig(...args.map((a) => (typeof a === 'string' ? maskPhones(a) : a instanceof Error ? maskPhones(a.stack ?? a.message) : a)));
}
