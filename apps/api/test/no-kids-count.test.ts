import { test } from 'vitest';
import assert from 'node:assert/strict';
import { noKidsCount, shortPackagesQuestion, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

test('drops the kids-count question', () => {
  assert.equal(noKidsCount('هيه حبيبتي، يوم الأحد 3 يناير متوفر عندنا 💕 وصور موانا بطرشها لج بعد شوي.\nكم عدد الأطفال تقريباً؟'), 'هيه حبيبتي، يوم الأحد 3 يناير متوفر عندنا 💕 وصور موانا بطرشها لج بعد شوي.');
  assert.equal(noKidsCount('The date is free 💕 How many kids are you expecting?'), 'The date is free 💕');
  assert.equal(noKidsCount('كم طفل تقريباً؟'), 'كم طفل تقريباً؟'); // never empties a reply
});
test('keeps statements about tables by number of kids', () => {
  const t = '🪑 والطاولات والكراسي بروحها، وسعرها على حسب عدد الأطفال';
  assert.equal(noKidsCount(t), t);
  assert.equal(noKidsCount('Tables and chairs are separate, priced by the number of kids'), 'Tables and chairs are separate, priced by the number of kids');
});
test('fixed replies and prompt never ask the kids count', () => {
  assert.ok(!/كم طفل|how many kids/i.test(shortPackagesQuestion(true, false) + shortPackagesQuestion(false, false)));
  assert.ok(!/كم طفل|عدد الأطفال|how many kids|number of kids/i.test(AWAY_SALES_RULES.replace(/0k\. NEVER ASK HOW MANY KIDS[^']*/, '').replace('Never ask how many kids (rule 0k)', '')));
  assert.match(AWAY_SALES_RULES, /NEVER ASK HOW MANY KIDS/);
});
