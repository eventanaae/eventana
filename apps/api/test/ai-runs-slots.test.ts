import { describe, it, expect } from 'vitest';
import { expectedSlots } from '../src/domain/aiRuns.js';

// Dubai = UTC+4. Slots are returned as UTC instants.
describe('aiRuns.expectedSlots', () => {
  it('daily 10:00 Dubai = 06:00Z, inside the window only', () => {
    const s = expectedSlots({ type: 'daily', times: ['10:00'] }, new Date('2026-11-28T00:00:00Z'), new Date('2026-11-29T23:59:00Z'));
    expect(s.map((d) => d.toISOString())).toEqual(['2026-11-28T06:00:00.000Z', '2026-11-29T06:00:00.000Z']);
  });
  it('hourly :13 from 10 to 22 Dubai = 13 slots a day', () => {
    const s = expectedSlots({ type: 'hourly', from: 10, to: 22, minute: 13 }, new Date('2026-11-28T00:00:00Z'), new Date('2026-11-28T19:59:00Z'));
    expect(s.length).toBe(13);
    expect(s[0].toISOString()).toBe('2026-11-28T06:13:00.000Z');
    expect(s[12].toISOString()).toBe('2026-11-28T18:13:00.000Z');
  });
  it('weekly Saturday (6) 13:17 Dubai; 28 Nov 2026 is a Saturday', () => {
    const s = expectedSlots({ type: 'weekly', dow: 6, time: '13:17' }, new Date('2026-11-23T00:00:00Z'), new Date('2026-11-30T00:00:00Z'));
    expect(s.map((d) => d.toISOString())).toEqual(['2026-11-28T09:17:00.000Z']);
  });
  it('monthly on the 1st 10:22 Dubai', () => {
    const s = expectedSlots({ type: 'monthly', dom: 1, time: '10:22' }, new Date('2026-11-25T00:00:00Z'), new Date('2026-12-05T00:00:00Z'));
    expect(s.map((d) => d.toISOString())).toEqual(['2026-12-01T06:22:00.000Z']);
  });
  it('22:37 Dubai slot just after midnight UTC boundary handling', () => {
    const s = expectedSlots({ type: 'daily', times: ['22:37'] }, new Date('2026-11-28T18:00:00Z'), new Date('2026-11-28T19:00:00Z'));
    expect(s.map((d) => d.toISOString())).toEqual(['2026-11-28T18:37:00.000Z']);
  });
});
