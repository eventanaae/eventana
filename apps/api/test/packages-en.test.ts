import { describe, it, expect } from 'vitest';
import { formatPackageEn } from '../src/domain/sheikhaCustomer.js';

describe('English package text (owner, 9 Dec: the cards are Arabic only)', () => {
  it('formats a package from the catalogue', () => {
    const t = formatPackageEn({ id: 'bronze', price_fils: 359900, items: ['2 Clowns', 'Main Balloon Backdrop'] });
    expect(t).toBe('🥉 Bronze package: AED 3,599 (4 hours)\n✨ 2 Clowns\n✨ Main Balloon Backdrop');
    expect(formatPackageEn({ id: 'golden', price_fils: 599900, items: [] }).startsWith('🥇 Golden package: AED 5,999')).toBe(true);
  });
});
