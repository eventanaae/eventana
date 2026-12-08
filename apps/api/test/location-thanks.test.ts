import { describe, it, expect } from 'vitest';
import { isLocationOnly } from '../src/domain/sheikhaCustomer.js';

describe('location thank-you (owner, 8 Dec)', () => {
  it('spots a bare location', () => {
    expect(isLocationOnly('https://maps.app.goo.gl/iMkPafaEj7mKVYiz9?g_st=ic')).toBe(true);
    expect(isLocationOnly('📍 Location pin: https://maps.google.com/?q=25.13,55.36')).toBe(true);
    expect(isLocationOnly('هذا اللوكيشن https://maps.app.goo.gl/abc فيلا 3')).toBe(true);
    expect(isLocationOnly('https://maps.app.goo.gl/abc is this area ok?')).toBe(false);
    expect(isLocationOnly('see you friday')).toBe(false);
  });
});
