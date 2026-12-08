import { test, expect } from 'vitest';
import { pool } from '../src/db/pool.js';
import { isNeedsAsk, needsListText } from '../src/domain/owner.js';
import { whyNotArabic, arabicForSheem, answeredJustNow, ensureQuestions } from '../src/domain/sheemQuestions.js';

// Night review 9 Dec of Shamma's chat with Sheem (2–8 Dec).

test('«شو تحتاجون» (what the good-morning tells her to write) is spotted', () => {
  for (const t of ['شو تحتاجون واحد واحد', 'شو تحتاجون؟', 'وش تبون مني']) expect(isNeedsAsk(t), t).toBe(true);
  for (const t of ['شو صار على الفويس؟', 'كم حجز اليوم', 'Leads']) expect(isNeedsAsk(t), t).toBe(false);
});

test('her open questions come from the records, in Arabic lines, without AI', async () => {
  await ensureQuestions();
  await pool.query(`DELETE FROM ai_sheem_questions`);
  expect(await needsListText()).toBe('✅ ما في شي ينتظر ردج الحين');
  await pool.query(`INSERT INTO ai_sheem_questions (phone, question, customer_text, sent_at) VALUES ('971500000001', 'كم سعر ١٥ كرسي للكبار؟', 'ابي ١٥ كرسي', now())`);
  const t = await needsListText();
  expect(t).toMatch(/^❓ \d+ شي ينتظر ردج/);
  expect(t).toContain('*زباين ينتظرون*');
  expect(t).toMatch(/• سؤال #\d+: كم سعر ١٥ كرسي للكبار؟/);
  expect(t).not.toMatch(/[A-Za-z]{4,}/);
  await pool.query(`DELETE FROM ai_sheem_questions`);
});

test('Sheikha\'s reasons reach Sheem in Arabic, never «nothing to reply right now»', () => {
  expect(whyNotArabic('nothing to reply right now')).toBe('ما عندها شي جديد أرد عليه، آخر رسالة لها انردت');
  expect(whyNotArabic('this chat looks like a supplier, not a customer, so I did not reply')).toMatch(/مب زبونة/);
  expect(whyNotArabic('sending failed: 470: re-engagement')).toMatch(/الواتساب/);
  expect(whyNotArabic('I need you first: Which theme?')).toBe('أحتاج منج معلومة ثانية أول');
  for (const e of ['nothing to reply right now', 'no customer message found for the number ending 1234', 'boom', undefined]) expect(whyNotArabic(e)).not.toMatch(/[A-Za-z]/);
});

test('an English question to Sheem is put into Arabic first; Arabic stays as it is; a failed rewrite keeps it', async () => {
  expect(await arabicForSheem('كم سعر ١٥ كرسي؟', async () => 'x')).toBe('كم سعر ١٥ كرسي؟');
  expect(await arabicForSheem('Price for 15 adult chairs?', async () => 'كم سعر ١٥ كرسي للكبار؟')).toBe('كم سعر ١٥ كرسي للكبار؟');
  expect(await arabicForSheem('Price for 15 adult chairs?', async () => null)).toBe('Price for 15 adult chairs?');
});

test('an answer that just reached the customer is not sent again by a second run', async () => {
  await ensureQuestions();
  const p = '971500009509';
  await pool.query(`DELETE FROM ai_sheem_questions WHERE right(phone,9) = right($1,9)`, [p]);
  await pool.query(`DELETE FROM whatsapp_messages WHERE right(phone,9) = right($1,9)`, [p]);
  expect(await answeredJustNow(p.slice(-9))).toBe(false);
  await pool.query(`INSERT INTO ai_sheem_questions (phone, question, answer, answered_at, sent_at) VALUES ($1,'(asked via Shamma)','السعر يظل ٢٠٠٠', now() - interval '30 seconds', now())`, [p]);
  await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,'t-nr-1','out','The price stays AED 2,000 💕','agent','0777')`, [p]);
  expect(await answeredJustNow(p.slice(-9))).toBe(true);
  // She wrote again after it: a new answer may go.
  await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, line) VALUES ($1,'t-nr-2','in','Can you give me best price','0777')`, [p]);
  expect(await answeredJustNow(p.slice(-9))).toBe(false);
  await pool.query(`DELETE FROM ai_sheem_questions WHERE right(phone,9) = right($1,9)`, [p]);
  await pool.query(`DELETE FROM whatsapp_messages WHERE right(phone,9) = right($1,9)`, [p]);
});
