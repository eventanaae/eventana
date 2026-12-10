/** Audit 11 Dec: the «Tabby link at 11 AM» promise names Marsha's next working day. */
import { describe, expect, it } from 'vitest';
import { marshaHoursHint } from '../src/domain/sheikhaCustomer.js';

// Dubai = UTC+4. Off: Tue 8 Dec (weekly) + Wed 9 Dec (leave).
const offDays = new Set(['2026-12-08', '2026-12-09']);
const isOff = async (ymd: string) => offDays.has(ymd);
const at = (iso: string) => new Date(iso);

describe('marshaHoursHint', () => {
  it('working hours: comes shortly', async () => {
    expect(await marshaHoursHint(at('2026-12-07T08:00:00Z'), isOff)).toMatch(/working/); // Mon 12:00
    expect(await marshaHoursHint(at('2026-12-07T07:00:00Z'), isOff)).toMatch(/: working/); // Mon 11:00
  });
  it('morning before 11 on a work day: today', async () => {
    const r = await marshaHoursHint(at('2026-12-07T05:00:00Z'), isOff); // Mon 09:00
    expect(r).toMatch(/اليوم الساعة 11/);
    expect(r).toMatch(/link today at 11/);
    expect(await marshaHoursHint(at('2026-12-07T06:59:00Z'), isOff)).toMatch(/link today/); // 10:59
  });
  it('22:00 and later: tomorrow when tomorrow is a work day', async () => {
    expect(await marshaHoursHint(at('2026-12-10T17:59:00Z'), isOff)).toMatch(/: working/); // Thu 21:59
    const r = await marshaHoursHint(at('2026-12-10T18:30:00Z'), isOff); // Thu 22:30
    expect(r).toMatch(/باكر الصبح الساعة 11/);
    expect(r).toMatch(/link tomorrow at 11/);
  });
  it('a day off followed by a leave day names the next working day', async () => {
    const r = await marshaHoursHint(at('2026-12-08T10:00:00Z'), isOff); // Tue 14:00 (off), Wed leave
    expect(r).toMatch(/day off/);
    expect(r).toMatch(/يوم الخميس الساعة 11/);
    expect(r).toMatch(/link on Thursday at 11/);
    // Mon 22:30, then Tue + Wed off → Thursday.
    expect(await marshaHoursHint(at('2026-12-07T18:30:00Z'), isOff)).toMatch(/on Thursday/);
  });
});
