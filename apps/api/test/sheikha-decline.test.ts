import { describe, it, expect } from 'vitest';
import { isDeclineBurst, declineCloseText } from '../src/domain/sheikhaCustomer.js';

describe('decline close (owner, 8 Dec)', () => {
  it('closes a plain no', () => {
    const s = ['سلام عليكم', 'لا حبيبتي لان مافي بنات', 'بس ثلاث يمكن'];
    expect(isDeclineBurst(s)).toBe(true);
    expect(declineCloseText(s)).toBe('وعليكم السلام حبيبتي، تمام، ولا يهمج 💕 وإذا حابة أي شي ثاني خبريني');
    expect(isDeclineBurst(['ما نبي شكرا'])).toBe(true);
    expect(isDeclineBurst(['No thanks'])).toBe(true);
    expect(declineCloseText(['No thanks'])).toMatch(/^Noted dear/);
    expect(declineCloseText(['لا'])).toBe('تمام حبيبتي، ولا يهمج 💕 وإذا حابة أي شي ثاني خبريني');
  });
  it('Arabic replies stay Arabic', async () => {
    const { arabicOnly } = await import('../src/domain/sheikhaCustomer.js');
    expect(arabicOnly('تمام حبيبتي، noted 💕')).toBe('تمام حبيبتي، تمام 💕');
    expect(arabicOnly('وعليكم السلام، تمام noted')).toBe('وعليكم السلام، تمام');
    expect(arabicOnly('Noted dear, thank you')).toBe('Noted dear, thank you');
    expect(arabicOnly('ثيم Barbie حلو')).toBe('ثيم Barbie حلو');
  });
  it('closes a goodbye with the door open (Wafaa)', () => {
    const w = ['أسعاركم وايد غاليه', 'شكرا'];
    expect(isDeclineBurst(w)).toBe(true);
    expect(declineCloseText(w)).toBe('ولا يهمج حبيبتي 💕 حياكم الله أي وقت، وإن شاء الله نخدمكم في أفراحكم الياية');
    expect(declineCloseText(['too expensive, thanks'])).toMatch(/^No worries dear/);
    expect(isDeclineBurst(['غالي، في شي أرخص؟'])).toBe(false);
  });
  it('leaves real questions and wants to the normal answer', () => {
    expect(isDeclineBurst(['لا بس كم سعر الباقة؟'])).toBe(false);
    expect(isDeclineBurst(['لا، نبي الثيم الثاني'])).toBe(false);
    expect(isDeclineBurst(['لان الحفلة يوم الجمعة'])).toBe(false);
    expect(isDeclineBurst(['noted'])).toBe(false);
    expect(isDeclineBurst(['ok sure'])).toBe(false);
  });
});
