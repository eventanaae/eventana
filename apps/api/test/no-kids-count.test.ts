import { test } from 'vitest';
import assert from 'node:assert/strict';
import { noKidsCount, shortPackagesQuestion, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

test('drops the kids-count question', () => {
  assert.equal(noKidsCount('هيه حبيبتي، يوم الأحد 3 يناير متوفر عندنا 💕 وصور موانا بطرشها لج بعد شوي.\nكم عدد الأطفال تقريباً؟'), 'هيه حبيبتي، يوم الأحد 3 يناير متوفر عندنا 💕 وصور موانا بطرشها لج بعد شوي.');
  assert.equal(noKidsCount('The date is free 💕 How many kids are you expecting?'), 'The date is free 💕');
  // Audit 11 Dec: a reply that is only the question is emptied (the callers skip it), never sent as written.
  assert.equal(noKidsCount('كم طفل تقريباً؟'), '');
  assert.equal(noKidsCount('كم عمر هلال إن شاء الله في الحفلة؟'), '');
  assert.equal(noKidsCount('حبيبتي جود 🌸 كم عمر هلال إن شاء الله في الحفلة؟'), 'حبيبتي جود 🌸');
});
test('keeps statements about tables by number of kids', () => {
  const t = '🪑 والطاولات والكراسي بروحها، وسعرها على حسب عدد الأطفال';
  assert.equal(noKidsCount(t), t);
  assert.equal(noKidsCount('Tables and chairs are separate, priced by the number of kids'), 'Tables and chairs are separate, priced by the number of kids');
});
test('fixed replies and prompt never ask the kids count', () => {
  assert.ok(!/كم طفل|how many kids/i.test(shortPackagesQuestion(true, false) + shortPackagesQuestion(false, false)));
  assert.ok(!/كم طفل|عدد الأطفال|how many kids|number of kids/i.test(AWAY_SALES_RULES.replace(/0k\. NEVER ASK HOW MANY KIDS[^']*/, '').replace('Never ask how many kids (rule 0k)', '').replace('or how many kids (owner, 8 Dec; rule 0k)', '')));
  assert.match(AWAY_SALES_RULES, /NEVER ASK HOW MANY KIDS/);
});

test('drops age and boy-or-girl questions (owner, 8 Dec)', () => {
  assert.equal(noKidsCount('أكيد نسوي ثيم سونيك 💕 كم عمره حبيبتي؟'), 'أكيد نسوي ثيم سونيك 💕');
  assert.equal(noKidsCount('Lovely 💕 Is it a boy or a girl?'), 'Lovely 💕');
  assert.equal(noKidsCount('تمام حبيبتي 💕 بنت ولا ولد؟'), 'تمام حبيبتي 💕');
});

import { dropConfirmAsk, CONFIRM_ASK } from '../src/domain/sheikhaCustomer.js';
test('the «shall I confirm?» question is dropped when already asked (owner, 8 Dec)', () => {
  const r = 'Of course dear, you can sort out the seating yourself 🤍 You save the AED 380 delivery. Shall I confirm the backdrop for you for Sunday 13 Dec?';
  assert.ok(CONFIRM_ASK.test(r));
  assert.equal(dropConfirmAsk(r), 'Of course dear, you can sort out the seating yourself 🤍 You save the AED 380 delivery.');
  assert.equal(dropConfirmAsk('تمام حبيبتي 💕 تبين أأكد لج الحجز؟'), 'تمام حبيبتي 💕');
});

import { HUMAN_RE } from '../src/domain/sheikhaCustomer.js';
test('a request for a person is spotted (owner, 8 Dec)', () => {
  for (const t of ['Can i speak to a person not AI chatbot', 'are you a bot?', 'ابي اكلم موظفة', 'ابغى اكلم حد من التيم', 'انتي ذكاء اصطناعي؟']) assert.ok(HUMAN_RE.test(t), t);
  for (const t of ['ابي احجز', 'what time is the party', 'Bow theme please', 'about the bouncy castle']) assert.ok(!HUMAN_RE.test(t), t);
});

test('drops «وكم بيصير العمر» (owner, 8 Dec)', async () => {
  const { noKidsCount } = await import('../src/domain/sheikhaCustomer.js');
  const out = noKidsCount('أول ما تحددين التاريخ خبريني.\nوالحفلة لولد ولا بنت؟ وكم بيصير العمر إن شاء الله؟');
  assert.ok(!/عمر|ولد ولا بنت/.test(out), out);
  assert.ok(out.includes('خبريني'), out);
});
