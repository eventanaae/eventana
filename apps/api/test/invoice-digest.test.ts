import { describe, expect, it } from 'vitest';
import { invoiceDigestDue, invoiceDigestText } from '../src/domain/invoiceDigest.js';

const at = (dubai: string) => new Date(new Date(`${dubai}:00Z`).getTime() - 4 * 3600 * 1000);
describe('invoice digest to Marsha (owner, 7 Dec)', () => {
  it('goes Monday and Thursday from 10:30, once a day', () => {
    expect(invoiceDigestDue(at('2026-12-07T10:35'), false, null)).toBe(true);        // Mon
    expect(invoiceDigestDue(at('2026-12-07T10:10'), false, null)).toBe(false);       // too early
    expect(invoiceDigestDue(at('2026-12-07T12:00'), false, '2026-12-07')).toBe(false); // already sent
    expect(invoiceDigestDue(at('2026-12-10T11:00'), false, '2026-12-07')).toBe(true);  // Thu
    expect(invoiceDigestDue(at('2026-12-09T11:00'), false, '2026-12-07')).toBe(false); // Wed
  });
  it('moves to the next day when Marsha is off', () => {
    expect(invoiceDigestDue(at('2026-12-07T11:00'), true, '2026-12-04')).toBe(false);
    expect(invoiceDigestDue(at('2026-12-08T11:00'), false, '2026-12-04')).toBe(true);  // Tue after a missed Mon
  });
  it('lists balances and asks which are paid', () => {
    const t = invoiceDigestText([{ number: '1656', customer: 'Emirates Nbd Services', balance: 11195, due: '01 Dec', daysLate: 6 },
      { number: '1642', customer: 'Dubai Tv', balance: 40000, due: null, daysLate: null }]);
    expect(t).toContain('#1656 Emirates Nbd Services: AED 11,195 (6 days late)');
    expect(t).toContain('no due date');
    expect(t).toContain('Which of these are paid');
  });
});
