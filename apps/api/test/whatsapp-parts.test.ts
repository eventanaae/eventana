import { describe, it, expect } from 'vitest';
import { splitForWhatsApp, THEME_ONLY_AR } from '../src/domain/sheikhaCustomer.js';
import { noDots } from '../src/domain/sheikha.js';

describe('short messages, emojis not dots (owner, 8 Dec)', () => {
  it('a long message goes as 2-4 short ones; a short one stays', () => {
    expect(splitForWhatsApp('هلا يا قلبي 💕')).toEqual(['هلا يا قلبي 💕']);
    const parts = splitForWhatsApp(`وعليكم السلام حبيبتي 💕\n${THEME_ONLY_AR}\n\nوإذا حابة تشوفين صور أي ثيم من حفلاتنا قولي لي وأطرشها لج على طول، وأنا معاج هني وأجاوبج على كل شي 💕`);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.length).toBeLessThanOrEqual(4);
    expect(parts.join('\n\n').replace(/\s+/g, '')).toBe(`وعليكم السلام حبيبتي 💕\n${THEME_ONLY_AR}\n\nوإذا حابة تشوفين صور أي ثيم من حفلاتنا قولي لي وأطرشها لج على طول، وأنا معاج هني وأجاوبج على كل شي 💕`.replace(/\s+/g, ''));
  });
  it('dots become an emoji', () => {
    expect(noDots('Done ✅\n• one\n- two')).toBe('Done ✅\n🔸 one\n🔸 two');
  });
});
