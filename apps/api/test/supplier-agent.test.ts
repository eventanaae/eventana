import { describe, expect, it } from 'vitest';
import { sweepSupplierUpdate } from '../src/domain/supplierAgent.js';

describe('supplier 4 PM update (owner, 7 Dec)', () => {
  it('does nothing outside 16:00 Dubai', async () => {
    expect(await sweepSupplierUpdate(new Date('2026-12-07T08:00:00Z'))).toBe(false); // 12:00 Dubai
    expect(await sweepSupplierUpdate(new Date('2026-12-07T13:00:00Z'))).toBe(false); // 17:00 Dubai
  });
  it('sends nothing at 16:00 when no supplier was contacted', async () => {
    expect(await sweepSupplierUpdate(new Date('2026-12-07T12:05:00Z'))).toBe(false);
  });
});
