import { test, expect } from 'vitest';
import { isFollowUpHours, FOLLOWUP_HINT, sweepSalesFollowUps } from '../src/domain/salesFollowUp.js';

test('sales follow-up: 10 AM to 9 PM Dubai, no offers, no kids count (owner, 8 Dec)', async () => {
  expect(isFollowUpHours(new Date('2026-12-08T06:00:00Z'))).toBe(true);  // 10 AM
  expect(isFollowUpHours(new Date('2026-12-08T16:59:00Z'))).toBe(true);  // 8:59 PM
  expect(isFollowUpHours(new Date('2026-12-08T17:00:00Z'))).toBe(false); // 9 PM
  expect(isFollowUpHours(new Date('2026-12-08T05:59:00Z'))).toBe(false); // 9:59 AM
  expect(await sweepSalesFollowUps(new Date('2026-12-08T20:00:00Z'))).toBe(0);
  expect(FOLLOWUP_HINT).toMatch(/no discount or offer, no link/);
  expect(FOLLOWUP_HINT).toMatch(/ONE short line/);
  expect(FOLLOWUP_HINT).toMatch(/never ask how many kids/);
});
