import { describe, it, expect } from 'vitest';
import { rebuildAfterSends, noAgeAsk, watchClockTime, staffNight, STOCK_TYPES } from '../src/domain/sheikha.js';
import { PAID_ALREADY_RE, LINK_NEEDED_RE } from '../src/domain/sheikhaCustomer.js';
import { quietHours } from '../src/domain/customerQueue.js';

// Audit 11 Dec: Sheikha ↔ Marsha fixes.
describe('Sheikha → Marsha (audit 11 Dec)', () => {
  it('a customer send in the same turn keeps the receipt number, total and ⚠️ lines', () => {
    const ai = "Done 👍 I've sent her the receipt ✅";
    const full = `${ai}\n\n✅ Receipt no. 2151\nTotal to pay: AED 6,899\n\n⚠️ The refund wasn't recorded (no order).`;
    const out = rebuildAfterSends(full, ai, ['⏰ Not sent yet (1), scheduled.']);
    expect(out).toContain('Receipt no. 2151');
    expect(out).toContain('Total to pay: AED 6,899');
    expect(out).toContain("The refund wasn't recorded");
    expect(out).toContain('⏰ Not sent yet');
    expect(out).not.toContain("I've sent her");
  });
  it('drops «I told her / answered her» claims from the AI text', () => {
    const ai = 'Got it 👍\nI told her the location is noted';
    expect(rebuildAfterSends(ai, ai, [])).toBe('Got it 👍');
  });
  it('a customer message never asks the age', () => {
    expect(noAgeAsk('ممكن ترسلين لنا اسم الطفل وعمره، والعنوان مع اللوكيشن؟')).toBe('ممكن ترسلين لنا اسم الطفل، والعنوان مع اللوكيشن؟');
    expect(noAgeAsk("Could you send the child's name and age, and the address?")).toBe("Could you send the child's name, and the address?");
    expect(noAgeAsk('Please send the map pin')).toBe('Please send the map pin');
  });
  it('a watch with a clock time is spotted (it needs a reminder, not a watch)', () => {
    const now = new Date('2026-12-10T07:01:00Z'); // 11:01 Dubai
    expect(watchClockTime('At 2:00 PM Dubai today (Thu 10 Dec): check if this customer has paid', now)).toBe('2026-12-10 14:00');
    expect(watchClockTime('at 10 am tomorrow check her pin', now)).toBe('2026-12-11 10:00');
    expect(watchClockTime('When she answers, save her map pin', now)).toBe('');
    expect(watchClockTime('at 9:00 AM check', now)).toBe(''); // already past
  });
  it('staff hours 10:00–23:00 Dubai for briefs', () => {
    expect(staffNight(new Date('2026-12-10T00:26:00Z'))).toBe(true);  // 04:26
    expect(staffNight(new Date('2026-12-10T05:59:00Z'))).toBe(true);  // 09:59
    expect(staffNight(new Date('2026-12-10T06:00:00Z'))).toBe(false); // 10:00
    expect(staffNight(new Date('2026-12-10T19:10:00Z'))).toBe(true);  // 23:10
  });
  it('only stock actions reach the stock update', () => {
    expect(STOCK_TYPES).toEqual(['resolve_issue', 'missing_ordered', 'missing_received']);
  });
  it('a «she paid, did it come in?» note is a payment check, not «make her link»', () => {
    const paid = 'زبونة كورنر الكرسمس بالعين دفعت 3,030 تابي (سكرين شوت)، وصل الدفع؟';
    expect(LINK_NEEDED_RE.test(paid)).toBe(true);
    expect(PAID_ALREADY_RE.test(paid)).toBe(true);
    expect(PAID_ALREADY_RE.test('زبونة تبي تابي بمبلغ 10,349 درهم، كم دفعة وعلى كم شهر؟')).toBe(false);
  });
  it('customer quiet hours end at 9:30 AM', () => {
    expect(quietHours(new Date('2026-12-10T05:15:00Z'))).toBe(true);
    expect(quietHours(new Date('2026-12-10T05:30:00Z'))).toBe(false);
  });
});
