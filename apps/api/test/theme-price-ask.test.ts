/** Owner, 9 Dec: a price question about one theme gets the packages + «that theme on any package», no theme list. */
import { describe, it, expect } from 'vitest';
import { askedThemeName } from '../src/domain/sheikhaCustomer.js';

describe('price question about one theme', () => {
  it('reads the theme from English and Arabic', () => {
    expect(askedThemeName('How much is the Bow Theme party')).toEqual({ ar: 'ثيم bow 🎀', en: 'Bow theme' });
    expect(askedThemeName('بكم حفلة الفيونكة؟')?.ar).toBe('ثيم الفيونكة 🎀');
    expect(askedThemeName('كم سعر ثيم حورية')?.ar).toBe('ثيم الحورية');
  });
  it('ignores messages that are not a price question or name two themes', () => {
    expect(askedThemeName('عندكم ثيم الفيونكة؟')).toBeNull();
    expect(askedThemeName('how much for mermaid or bow')).toBeNull();
  });
});
