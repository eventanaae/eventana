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
