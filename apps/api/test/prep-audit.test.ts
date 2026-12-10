import { describe, it, expect } from 'vitest';
import { packageKeyOf, prepDueDate } from '../src/domain/prep.js';

// Audit 11 Dec: prep-data fixes.
describe('prep: package recognition', () => {
  it('Eventana Exclusive Package prepares like the Offer bundle it was renamed from', () => {
    expect(packageKeyOf('Eventana Exclusive Package')).toBe('offer');
    expect(packageKeyOf('3500 Offer')).toBe('offer');
    expect(packageKeyOf('Gold Package')).toBe('gold');
  });
});

describe('prep: due dates never in the past', () => {
  it('keeps event − N when that is still ahead', () => {
    expect(prepDueDate('2026-12-20', 'design', '2026-12-10')).toBe('2026-12-15');
    expect(prepDueDate('2026-12-20', 'physical', '2026-12-10')).toBe('2026-12-19');
  });
  it('clamps a short-notice design task to today', () => {
    // EV-2026-0332: created 12-10, party 12-13 → was due 12-08.
    expect(prepDueDate('2026-12-13', 'design', '2026-12-10')).toBe('2026-12-10');
  });
  it('never goes past the party day', () => {
    expect(prepDueDate('2026-12-10', 'physical', '2026-12-10')).toBe('2026-12-10');
    expect(prepDueDate('2026-12-05', 'design', '2026-12-10')).toBe('2026-12-05');
  });
});
