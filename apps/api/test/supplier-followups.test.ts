import { test, expect } from 'vitest';
import { sweepSupplierFollowUps, SUPPLIER_FOLLOWUP_ASK, outwardNeed } from '../src/domain/supplierAgent.js';

test('supplier follow-ups only in the day (10 AM-6 PM Dubai), never internal notes', async () => {
  expect(await sweepSupplierFollowUps(new Date('2026-12-08T15:00:00Z'))).toBe(0); // 7 PM Dubai
  expect(await sweepSupplierFollowUps(new Date('2026-12-08T04:00:00Z'))).toBe(0); // 8 AM Dubai
  expect(SUPPLIER_FOLLOWUP_ASK).toMatch(/no order, no payment/);
  expect(outwardNeed('Quote for printer, warranty. No order, no payment.')).toBe('Quote for printer, warranty.');
});
