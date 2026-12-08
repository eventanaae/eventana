import { describe, it, expect } from 'vitest';
import { weekdayProblem, weekdaysIn } from '../src/domain/weekdayGuard.js';

describe('weekday guard (owner, 8 Dec)', () => {
  it('catches Thursday for a Friday booking', () => {
    expect(weekdayProblem('Could you please send us the location pin for Thursday?', ['2026-12-11'])).toMatch(/Thursday.*Friday 2026-12-11/);
    expect(weekdayProblem('حفلتج يوم الخميس', ['2026-12-11'])).not.toBeNull();
  });
  it('lets the right day and day-less text through', () => {
    expect(weekdayProblem('You are right dear, it is Friday 11th Dec', ['2026-12-11'])).toBeNull();
    expect(weekdayProblem('يوم الجمعة إن شاء الله', ['2026-12-11'])).toBeNull();
    expect(weekdayProblem('Our team will be there at 2:30 PM', ['2026-12-11'])).toBeNull();
    expect(weekdayProblem('see you Thursday', [])).toBeNull();
    expect(weekdaysIn('Saturday or Sunday')).toEqual([0, 6]);
  });
});

describe('weekday next to a date (owner, 8 Dec: Afra)', () => {
  const today = new Date(Date.UTC(2026, 11, 8, 13));
  it('catches Sunday 14th December', async () => {
    const { weekdayDateProblem } = await import('../src/domain/weekdayGuard.js');
    expect(weekdayDateProblem('Yes dear, Sunday 14th December is available', today)).toMatch(/Monday/);
    expect(weekdayDateProblem('يوم الأحد 14 ديسمبر متوفر', today)).not.toBeNull();
    expect(weekdayDateProblem('14th December is a Monday, and 13th December is a Sunday', today)).toBeNull();
    expect(weekdayDateProblem('it is Friday 11th Dec', today)).toBeNull();
    expect(weekdayDateProblem('يوم الجمعة 11 ديسمبر', today)).toBeNull();
    expect(weekdayDateProblem('Saturday 3rd January', today)).toMatch(/2027 is a Sunday/);
    expect(weekdayDateProblem('Sunday 3rd January', today)).toBeNull();
  });
});

describe('calendar line', () => {
  it('names the real weekdays', async () => {
    const { calendarLine } = await import('../src/domain/sheikhaCustomer.js');
    const c = calendarLine(new Date(Date.UTC(2026, 11, 8, 13)));
    expect(c).toContain('Mon 14 Dec');
    expect(c).toContain('Fri 11 Dec');
  });
});
