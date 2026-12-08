import { test, expect } from 'vitest';
import { cleanFollowUpMessage, followUpName, supplierNeedText, SUPPLIER_0777_BODY } from '../src/integrations/d360.js';
import { followUpWords } from '../src/domain/customerQueue.js';

// Night review 9 Dec: real {{2}} texts from 8 Dec that doubled the template's own greeting and sign-off.
test('the follow-up words lose their own greeting, «this is Eventana» and the sign-off', () => {
  expect(cleanFollowUpMessage('هلا شيخة 💕 إن شاء الله استانستوا في عيد ميلاد حمدة وعجبتكم الحفلة، شو رايج فيها حبيبتي؟'))
    .toBe('إن شاء الله استانستوا في عيد ميلاد حمدة وعجبتكم الحفلة، شو رايج فيها حبيبتي؟');
  expect(cleanFollowUpMessage('Hello dear 💕 Just checking in about your birthday party in Al Ain on 26 December. Which package would you like to go with?'))
    .toBe('Just checking in about your birthday party in Al Ain on 26 December. Which package would you like to go with?');
  expect(cleanFollowUpMessage('Hi Maria, good morning 🌸 This is Eventana, following up on your message to us. Yes, we take bookings for February too. With love, the Eventana team 💕'))
    .toBe('Yes, we take bookings for February too.');
  expect(cleanFollowUpMessage('هلا بدرية حبيبتي 💕 حفلة حور بتطلع وايد حلوة إن شاء الله مع حبنا، فريق إيفنتانا 💕'))
    .toBe('حفلة حور بتطلع وايد حلوة إن شاء الله');
});

test('a sentence that only starts like a greeting is never cut', () => {
  expect(cleanFollowUpMessage('Hi dear just checking in about the party')).toBe('Hi dear just checking in about the party');
  expect(cleanFollowUpMessage('يا قلبي، حبيت أتابع معاج بخصوص الستاند الرئيسي 🎈')).toBe('يا قلبي، حبيت أتابع معاج بخصوص الستاند الرئيسي');
  expect(cleanFollowUpMessage('💕')).toBe('💕');
});

test('the follow-up never asks the kids count (owner, 8 Dec)', async () => {
  expect(await followUpWords('هلا وفاء، صباح الخير 🌸 طرشنا لج الباقات، أمري أي وحدة عجبتج؟ ومتى تاريخ الحفلة وكم طفل تقريباً؟'))
    .toBe('طرشنا لج الباقات، أمري أي وحدة عجبتج؟');
});

test('only a real first name goes in the greeting', () => {
  for (const n of ['KH', 'ASK', 'Um', '', 'Ali2']) expect(followUpName(n)).toBe('');
  for (const n of ['Shahd', 'بدرية', 'Maryam']) expect(followUpName(n)).toBe(n);
});

test('suppliers never see Marsha\'s internal note or a double full stop', () => {
  const t = SUPPLIER_0777_BODY.replace('{{1}}', supplierNeedText('Quote for Bambu Lab H2D AMS Combo: price incl. VAT and stock, visit to see printer running. No order, no payment.'));
  expect(t).toContain('We are looking for quote for Bambu Lab H2D AMS Combo: price incl. VAT and stock, visit to see printer running. Could you');
  expect(t).not.toMatch(/No order|\.\./);
  expect(supplierNeedText('Spare parts for our hot chocolate machine. Photo attached.')).toBe('spare parts for our hot chocolate machine. Photo attached');
  expect(supplierNeedText('Bambu Lab printer')).toBe('Bambu Lab printer');
});
