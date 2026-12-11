import { describe, it, expect, afterAll } from 'vitest';
import { pool } from '../src/db/pool.js';
import { wantsPerson, HUMAN_RE, noKidsCount, LINK_NEEDED_RE, recentMarshaAlert, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

// Daily review of Sheikha's 0777 chats, 11 Dec 2026.
describe('Sheikha review 11 Dec', () => {
  it('«your photos look AI» is not a request for a person (…6688)', () => {
    const t = '‏شفت صور هذي بس حسيتهم ذكاء اصطناعي';
    expect(HUMAN_RE.test(t)).toBe(true); // the old check
    expect(wantsPerson(t)).toBe(false);
    expect(wantsPerson('these pictures look AI generated')).toBe(false);
    expect(wantsPerson('الصور مب حقيقية؟')).toBe(false);
    // A real ask for a person still counts, also next to a photo doubt.
    expect(wantsPerson('ابي اكلم موظفة، الصور ذكاء اصطناعي')).toBe(true);
    expect(wantsPerson('انتي ذكاء اصطناعي؟')).toBe(true);
    expect(wantsPerson('Can i speak to a person not AI chatbot')).toBe(true);
    expect(AWAY_SALES_RULES).toContain('photos look AI');
  });

  it('a phrase printed on the backdrop in «» is not a boy-or-girl question (…1337)', () => {
    const r = 'وكتابة الاسم يعني نكتب على الخلفية «Boy or Girl?» أو اسم البيبي 💕\n\n🎀 وللمدخل نقدر نضيف لج ستاند ترحيبي';
    expect(noKidsCount(r)).toBe(r);
    // The real question is still dropped.
    expect(noKidsCount('أكيد حبيبتي 💕 بنت ولا ولد؟')).toBe('أكيد حبيبتي 💕');
    expect(noKidsCount('Lovely dear 💕 How old is she?')).toBe('Lovely dear 💕');
  });

  it('«نسويها؟» is a question, not «make her link now» (…5807)', () => {
    for (const e of ['زبونة تبي حفلة قرقيعان، نسويها؟ ونعطيها باقة أطفال ولا ستاند وطاولات؟',
      'زبونة حفلة قرقيعان 23 يناير تبي دكان وثيم نسائي، نسويهم؟ وكم السعر؟']) expect(LINK_NEEDED_RE.test(e), e).toBe(false);
    for (const e of ['زبونة تبي تدفع تابي، سوي لها لينك', 'She wants a Tamara link']) expect(LINK_NEEDED_RE.test(e), e).toBe(true);
  });

  describe('one 🔗 / 💳 alert per customer per 30 minutes (…0020)', () => {
    const mid = `test-review-1211-${Date.now()}`;
    afterAll(async () => { await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id = $1`, [mid]); });
    it('finds the alert even though the number is written with spaces', async () => {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ('971564500777', $1, 'out', $2, 'agent', '0777')`,
        [mid, '💳 She says she paid, please check it came in 🙏\n👤 +971 54 540 0020\n🔸 She says she has paid']);
      expect(await recentMarshaAlert('545400020')).toBe(true);
      expect(await recentMarshaAlert('971545400020')).toBe(true);
      expect(await recentMarshaAlert('501116963')).toBe(false);
    });
  });
});

describe('notifications number reply (…8096)', () => {
  it('answers in English when she writes English', async () => {
    const { notifyLineReply } = await import('../src/routes/webhooks.js');
    expect(notifyLineReply('Hello can you send me message in English please', '056 450 0777')).toMatch(/^Thank you for contacting us/);
    expect(notifyLineReply('Hello can you send me message in English please', '056 450 0777')).toContain('056 450 0777');
    expect(notifyLineReply('مرحبا', '056 450 0777')).toMatch(/^شكراً لتواصلك/);
    expect(notifyLineReply('', '056 450 0777')).toMatch(/^شكراً لتواصلك/);
  });
});
