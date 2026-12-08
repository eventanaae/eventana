import { describe, it, expect } from 'vitest';
import { paidThanksText } from '../src/domain/paidThanks.js';

describe('paid thanks (owner, 8 Dec)', () => {
  it('thanks, receipt by email, WhatsApp confirmation, offer help', () => {
    const ar = paidThanksText(true, false);
    expect(ar).toContain('تم تأكيد حجزج');
    expect(ar).toContain('الإيصال بيوصلج على الإيميل');
    expect(ar).toContain('رسالة تأكيد على الواتساب');
    expect(ar).not.toMatch(/noted|ok\b/i);
    expect(paidThanksText(false, true)).toContain('add-on to your booking is confirmed');
  });
});
