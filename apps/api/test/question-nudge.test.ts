import { describe, it, expect } from 'vitest';
import { questionsOf, nudgeText } from '../src/domain/questionNudge.js';
import { packagesRepeated, shortPackagesQuestion } from '../src/domain/sheikhaCustomer.js';

describe('question nudge (owner, 8 Dec)', () => {
  it('takes our question sentences, not closings', () => {
    expect(questionsOf('Good morning dear 🌸 Could you please send us the location pin for Friday? Our team will be there at 2:30 PM.')).toEqual(['Could you please send us the location pin for Friday?']);
    const ar = questionsOf('صباح الخير حبيبتي 🤍 أكدنا مع التيم، كل شي بيكون جاهز قبل الحفلة بنص ساعة. حفلتكم من 6 لين 10 المسا، تبين أعدلها لج من 7 لين 11؟\nوالبابلز هاوس (1,500 درهم) اللي سألتي عنه، تبينه نضيفه لج؟');
    // Audit 11 Dec: the add-on (bubbles house, price) is a sales question, so it is not repeated.
    expect(ar.length).toBe(1);
    expect(ar[0]).toMatch(/من 7 لين 11؟$/);
    expect(questionsOf('عندج أي استفسار ثاني؟')).toEqual([]);
    expect(nudgeText(['وين اللوكيشن؟'], true)).toMatch(/^تذكير بسيط يا قلبي 🤍/);
  });
  it('a reply that repeats the package prices becomes the short question', () => {
    expect(packagesRepeated('البرونزية 3,599 (…)، الفضية 4,799 (…)، الذهبية 5,999')).toBe(true);
    expect(packagesRepeated('الفضية 4,799 فيها سلايد')).toBe(false);
    expect(shortPackagesQuestion(true, true)).toBe('صباح الخير يا قلبي 🤍 إذا عجبج أي شي من الباقات خبريني 💕');
  });
});
