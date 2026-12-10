import { describe, it, expect } from 'vitest';
import { runSheikhaSweeps } from '../src/domain/reconcile.js';
import { runSource } from '../src/domain/aiRuns.js';
import { quietHours, nextSlot, nextMorning } from '../src/domain/customerQueue.js';

// Audit 30 Nov (systems / 24-7 reliability).
describe('runSheikhaSweeps: one failing step never stops the next ones', () => {
  it('runs every step in order and reports only the failed one', async () => {
    const ran: string[] = [];
    const step = (label: string, fail = false): [string, () => Promise<void>] => [label, async () => {
      ran.push(label);
      if (fail) throw new Error('boom');
    }];
    const failed = await runSheikhaSweeps([
      step('tomorrow-brief', true),
      step('customer-queue'),
      step('followup-offer'),
      step('offer-blast'),
    ]);
    expect(ran).toEqual(['tomorrow-brief', 'customer-queue', 'followup-offer', 'offer-blast']);
    expect(failed).toEqual(['tomorrow-brief']);
  });
});

describe('runSource: who reported a run', () => {
  it('keeps a short label like "runner"', () => {
    expect(runSource('runner')).toBe('runner');
    expect(runSource(' Runner ')).toBe('runner');
  });
  it('falls back to chat-task for missing or odd values', () => {
    expect(runSource(undefined)).toBe('chat-task');
    expect(runSource('')).toBe('chat-task');
    expect(runSource('x'.repeat(40))).toBe('chat-task');
    expect(runSource("runner'; drop")).toBe('chat-task');
    expect(runSource(42)).toBe('chat-task');
  });
});

describe('customer queue timing (Dubai = UTC+4)', () => {
  it('quiet hours are 22:00–09:30 Dubai', () => {
    expect(quietHours(new Date('2026-11-30T04:59:00Z'))).toBe(true);  // 08:59 Dubai
    expect(quietHours(new Date('2026-11-30T05:00:00Z'))).toBe(true);  // 09:00 (audit 11 Dec: the window opens 9:30)
    expect(quietHours(new Date('2026-11-30T05:29:00Z'))).toBe(true);  // 09:29
    expect(quietHours(new Date('2026-11-30T05:30:00Z'))).toBe(false); // 09:30
    expect(quietHours(new Date('2026-11-30T17:59:00Z'))).toBe(false); // 21:59
    expect(quietHours(new Date('2026-11-30T18:00:00Z'))).toBe(true);  // 22:00
  });
  it('a failed send retries in 15 min by day, next 10:00 Dubai at night', () => {
    expect(nextSlot(new Date('2026-11-30T08:00:00Z')).toISOString()).toBe('2026-11-30T08:15:00.000Z');
    expect(nextSlot(new Date('2026-11-30T17:50:00Z')).toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(nextMorning(new Date('2026-11-30T01:00:00Z')).toISOString()).toBe('2026-11-30T06:00:00.000Z');
  });
});
