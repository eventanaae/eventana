import { test, expect } from 'vitest';
import { sweepSupplierFollowUps, SUPPLIER_FOLLOWUP_ASK, outwardNeed } from '../src/domain/supplierAgent.js';

test('supplier follow-ups only 10 AM-11 PM Dubai, never internal notes', async () => {
  expect(await sweepSupplierFollowUps(new Date('2026-12-08T19:30:00Z'))).toBe(0); // 11:30 PM Dubai
  expect(await sweepSupplierFollowUps(new Date('2026-12-08T05:30:00Z'))).toBe(0); // 9:30 AM Dubai
  expect(SUPPLIER_FOLLOWUP_ASK).toMatch(/no order, no payment/);
  expect(outwardNeed('Quote for printer, warranty. No order, no payment.')).toBe('Quote for printer, warranty.');
});

import { quietHours } from '../src/domain/suppliers.js';
test('suppliers are messaged 10 AM to 11 PM Dubai (owner, 8 Dec)', () => {
  expect(quietHours(new Date('2026-12-08T14:45:00Z'))).toBe(false); // 6:45 PM
  expect(quietHours(new Date('2026-12-08T18:59:00Z'))).toBe(false); // 10:59 PM
  expect(quietHours(new Date('2026-12-08T19:00:00Z'))).toBe(true);  // 11 PM
  expect(quietHours(new Date('2026-12-08T05:59:00Z'))).toBe(true);  // 9:59 AM
});
