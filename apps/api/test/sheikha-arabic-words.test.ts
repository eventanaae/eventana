import { test, expect } from 'vitest';
import { noKidsCount, PACKAGES_Q, ONE_PACKAGE_Q, intentsOf, ARABIC_LETTER_SQL } from '../src/domain/sheikhaCustomer.js';
import { offerLang } from '../src/domain/silentOffer.js';
import { pool } from '../src/db/pool.js';

// Night review 9 Dec: «كم» is also the end of «عندكم / لكم / حفلتكم», «سن» the start of «سنو وايت / السنة / سناك».

test('noKidsCount keeps answers that only contain «…كم» next to «سنو وايت», «السنة», «سناك»', () => {
  for (const t of [
    'هلا يا قلبي 💕 أكيد نسوي لكم ثيم سنو وايت على أي باقة تختارينها',
    'تمام حبيبتي. إن شاء الله نشوفكم السنة الياية 💕',
    'أكيد حبيبتي 💕 نقدر نسوي لكم سناك بوكس للأطفال',
    'هلا 💕 نرتب لكم طاولات لعشرين طفل مع الثيم',
  ]) expect(noKidsCount(t)).toBe(t);
});

test('noKidsCount still drops the forbidden questions (owner, 8 Dec)', () => {
  expect(noKidsCount('أكيد نسوي ثيم سونيك 💕 كم عمره حبيبتي؟')).toBe('أكيد نسوي ثيم سونيك 💕');
  expect(noKidsCount('هيه حبيبتي، التاريخ متوفر 💕 وكم عدد الأطفال تقريباً؟')).toBe('هيه حبيبتي، التاريخ متوفر 💕');
  expect(noKidsCount('ثيم سنو وايت حلو 💕 كم سنة بيصير عمرها؟')).toBe('ثيم سنو وايت حلو 💕');
  expect(noKidsCount('تمام 💕 شو العمر إن شاء الله؟')).toBe('تمام 💕');
  expect(noKidsCount('The date is free 💕 How many kids are you expecting?')).toBe('The date is free 💕');
});

test('a package question needs «كم» / «شو» as words of their own', () => {
  for (const t of ['عندكم الباقة الفضية متوفرة يوم 12؟', 'حفلتكم الباقة الذهبية', 'بنشوف الباقات وبرد عليكم']) expect(PACKAGES_Q.test(t), t).toBe(false);
  for (const t of ['على كم الباقه؟', 'بكم الباقات', 'كم الباقة؟', 'شو الباقات اللي عندكم؟', 'وش الباقات', 'Hello! Can I get more info on this?']) expect(PACKAGES_Q.test(t), t).toBe(true);
});

test('a question about one package, an offer or a booking is not the general packages ask', () => {
  for (const t of ['شو الاوفر للباقه الذهبيه ومع شوه نطلب', 'ابي احجز الباقه البرونزيه', 'how much is the golden package', 'any offer on the packages?']) expect(ONE_PACKAGE_Q.test(t), t).toBe(true);
  for (const t of ['شو الباقات اللي عندكم؟', 'على كم الباقه؟', 'Hello! Can I get more info on this?', 'what packages do you have']) expect(ONE_PACKAGE_Q.test(t), t).toBe(false);
});

test('«عندكم» is not a price question for the team examples', () => {
  expect(intentsOf('عندكم ثيم موانا؟')).not.toContain('price');
  expect(intentsOf('بكم ثيم موانا؟')).toContain('price');
});

test('Arabic means Arabic letters: the comma in an English voice note is not Arabic', async () => {
  const r = await pool.query<{ en: boolean; ar: boolean; kam: boolean; nokam: boolean }>(
    `SELECT $1 ~ $2 AS en, $3 ~ $2 AS ar, $4 ~ $5 AS kam, $6 ~ $5 AS nokam`,
    ['🎤 Voice note: "Hi thank you for sharing، can you please share pictures"', ARABIC_LETTER_SQL, 'ممكن صور؟',
      'بكم الباقة', '(^|[^ء-ي])(و|ب)?(كم|جم)([^ء-ي]|$)', 'عندكم الباقة']);
  expect(r.rows[0]).toEqual({ en: false, ar: true, kam: true, nokam: false });
});

test('the 3,499 offer goes in her language; a customer who wrote no words gets her WhatsApp name\'s language', () => {
  expect(offerLang(true, ['السلام عليكم'], 'Sara')).toBe('ar');
  expect(offerLang(false, ['Hello, price?'], 'حمدالله')).toBe('en');
  expect(offerLang(false, ['[photo]', '📍 Location pin: https://maps.google.com/?q=1,2'], 'حمدالله')).toBe('ar');
  expect(offerLang(false, ['[photo]'], 'Priya')).toBe('en');
});

test('no words from her: the language we talk to her in decides before her name (audit 11 Dec)', () => {
  expect(offerLang(false, [''], 'Noni', true)).toBe('ar');
  expect(offerLang(false, [''], 'حمدالله', false)).toBe('en');
  expect(offerLang(false, ['Hello'], 'Noni', true)).toBe('en');
});
