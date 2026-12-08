import { afterEach, describe, expect, test, vi } from 'vitest';
import { dubaiHour, dubaiToday, dubaiYmd } from '../src/util/dubai.js';
import { last9 } from '../src/util/phone.js';
import { dubaiYmd as staffDaysDubaiYmd } from '../src/domain/staffDays.js';

describe('Dubai clock helpers', () => {
  afterEach(() => { vi.useRealTimers(); });

  test('dubaiYmd rolls to the next day at 20:00 UTC (midnight in Dubai)', () => {
    expect(dubaiYmd(new Date('2026-12-08T19:59:59Z'))).toBe('2026-12-08');
    expect(dubaiYmd(new Date('2026-12-08T20:00:00Z'))).toBe('2026-12-09');
    expect(dubaiYmd(new Date('2026-12-31T21:00:00Z'))).toBe('2027-01-01');
  });

  test('dubaiToday and dubaiHour follow the system clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T22:30:00Z'));
    expect(dubaiToday()).toBe('2026-12-09');
    expect(dubaiHour()).toBe(2);
    vi.setSystemTime(new Date('2026-12-08T05:00:00Z'));
    expect(dubaiToday()).toBe('2026-12-08');
    expect(dubaiHour()).toBe(9);
  });

  test('staffDays still exports the same dubaiYmd', () => {
    expect(staffDaysDubaiYmd).toBe(dubaiYmd);
  });
});

describe('last9', () => {
  test('matches the same UAE mobile written different ways', () => {
    expect(last9('+971 50 123 4567')).toBe('501234567');
    expect(last9('0501234567')).toBe('501234567');
    expect(last9('971501234567')).toBe('501234567');
  });

  test('handles empty and short input', () => {
    expect(last9(null)).toBe('');
    expect(last9(undefined)).toBe('');
    expect(last9('')).toBe('');
    expect(last9('12-34')).toBe('1234');
  });
});
