import { describe, it, expect } from 'vitest';
import { isDeclineBurst, declineCloseText } from '../src/domain/sheikhaCustomer.js';

describe('decline close (owner, 8 Dec)', () => {
  it('closes a plain no', () => {
    const s = ['سلام عليكم', 'لا حبيبتي لان مافي بنات', 'بس ثلاث يمكن'];
    expect(isDeclineBurst(s)).toBe(true);
    expect(declineCloseText(s)).toBe('وعليكم السلام حبيبتي، تمام noted 💕 وإذا حابة أي شي ثاني خبريني');
    expect(isDeclineBurst(['ما نبي شكرا'])).toBe(true);
    expect(isDeclineBurst(['No thanks'])).toBe(true);
    expect(declineCloseText(['No thanks'])).toMatch(/^Noted dear/);
    expect(declineCloseText(['لا'])).toBe('تمام حبيبتي، noted 💕 وإذا حابة أي شي ثاني خبريني');
  });
  it('leaves real questions and wants to the normal answer', () => {
    expect(isDeclineBurst(['لا بس كم سعر الباقة؟'])).toBe(false);
    expect(isDeclineBurst(['لا، نبي الثيم الثاني'])).toBe(false);
    expect(isDeclineBurst(['لان الحفلة يوم الجمعة'])).toBe(false);
    expect(isDeclineBurst(['noted'])).toBe(false);
    expect(isDeclineBurst(['ok sure'])).toBe(false);
  });
});
