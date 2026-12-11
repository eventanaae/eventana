/**
 * Owner-requested full review of Sheikha (12 Dec): owner routing, wording guards and the queue.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { noAgeAsk, noKidsCount, customerSafeText } from '../src/domain/sheikhaCustomer.js';
import { blocked0777, sendFrom0777, sendImage0777 } from '../src/integrations/d360.js';
import { queueCustomer } from '../src/domain/customerQueue.js';
import { livePrompt, promptHash, SHEIKHA_BASE, ensurePrompts } from '../src/domain/sheikha.js';
import { englishFor0777, ARABIC_FALLBACK_EN, ownerAnswerOn0777 } from '../src/domain/sheemQuestions.js';

const C = '971500098801';
afterAll(async () => {
  await pool.query(`DELETE FROM ai_customer_queue WHERE right(phone,9) = right($1,9)`, [C]).catch(() => {});
  await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'rev1212-%'`).catch(() => {});
});

describe('no age question to a customer (findings 19, 46, 51)', () => {
  it('keeps words that only contain «age»', () => {
    for (const t of ['Hi Maya, which package would you like?', 'Where is the village?', 'I sent the image.', 'The stage and page are ready.', 'Your message is here'])
      expect(noAgeAsk(t)).toBe(t);
  });
  it('drops a sentence that asks the age, whole', () => {
    expect(noAgeAsk('ممكن ترسلين عمر الطفل؟')).toBe('');
    expect(noAgeAsk('How old is your daughter turning?')).toBe('');
    expect(noAgeAsk("What is Helal's age?")).toBe('');
    expect(noAgeAsk('عمره كم؟')).toBe('');
    expect(noAgeAsk('هلا 🌸 ممكن اللوكيشن؟ وعمره كم؟')).toBe('هلا 🌸 ممكن اللوكيشن؟');
    expect(noAgeAsk('حبيبتي جود 🌸 كم عمر هلال إن شاء الله في الحفلة؟')).toBe('حبيبتي جود 🌸');
  });
  it('takes only the age out of a list of details', () => {
    expect(noAgeAsk('ممكن ترسلين لنا اسم الطفل وعمره، والعنوان مع اللوكيشن؟')).toBe('ممكن ترسلين لنا اسم الطفل، والعنوان مع اللوكيشن؟');
    expect(noAgeAsk("Could you send the child's name and age, and the address?")).toBe("Could you send the child's name, and the address?");
  });
});

describe('the kids-count filter keeps the price in the same sentence (finding 17)', () => {
  it('cuts at a comma', () => {
    expect(noKidsCount('الباقة الذهبية بـ 3,499 درهم وتشمل التوصيل، كم عدد الأطفال تقريباً؟')).toBe('الباقة الذهبية بـ 3,499 درهم وتشمل التوصيل');
    expect(noKidsCount('Golden is AED 3,499 with delivery, how many kids are you expecting?')).toBe('Golden is AED 3,499 with delivery');
    expect(customerSafeText('هيه حبيبتي، التاريخ متوفر 💕 وكم عدد الأطفال تقريباً؟')).toBe('هيه حبيبتي، التاريخ متوفر 💕');
  });
});

describe('never the owner\'s 0777 chat with Marsha (finding 11)', () => {
  it('blocks the owner, 0777 itself and the system number', async () => {
    expect(blocked0777('+971 56 606 9616')).toBe(true);
    expect(blocked0777('971564500777')).toBe(true);
    expect(blocked0777('0564534077')).toBe(true);
    expect(blocked0777(C)).toBe(false);
    expect((await sendFrom0777('971566069616', 'hi')).error).toBe('blocked_recipient');
    expect((await sendImage0777('971566069616', 'https://x/y.jpg')).error).toBe('blocked_recipient');
  });
  it('the queue refuses the owner and an age-only message, and filters the rest', async () => {
    await expect(queueCustomer('971566069616', 'Sheem', '🌸 أنا شيخة ✅ Noted', new Date())).rejects.toThrow('blocked_recipient');
    await expect(queueCustomer(C, 'Maya', 'How old is she turning?', new Date())).rejects.toThrow('filtered_empty');
    await queueCustomer(C, 'Maya', 'Hi Maya, which package would you like? How old is she turning?', new Date(Date.now() + 3600e3));
    const r = await pool.query<{ text: string }>(`SELECT text FROM ai_customer_queue WHERE right(phone,9) = right($1,9) ORDER BY id DESC LIMIT 1`, [C]);
    expect(r.rows[0]!.text).toBe('Hi Maya, which package would you like?');
  });
  it('a text already sent directly on 0777 is not queued again (finding 32)', async () => {
    await pool.query(`DELETE FROM ai_customer_queue WHERE right(phone,9) = right($1,9)`, [C]);
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,'rev1212-1','out','✨ Or without a package: Main stand AED 1,650','agent','0777')`, [C]);
    await queueCustomer(C, 'Maya', '✨ Or without a package:  Main stand AED 1,650 ', new Date());
    const r = await pool.query(`SELECT 1 FROM ai_customer_queue WHERE right(phone,9) = right($1,9)`, [C]);
    expect(r.rowCount).toBe(0);
  });
  it('a row rewritten as a template keeps its first text for the duplicate check (finding 48)', async () => {
    await pool.query(`INSERT INTO ai_customer_queue (phone, name, text, orig_text, due_at, template, status, sent_at) VALUES ($1,'Maya','{"kind":"follow_up"}','Did you like the options?', now(), true, 'sent', now())`, [C]);
    await queueCustomer(C, 'Maya', 'Did you like the options?', new Date());
    const r = await pool.query(`SELECT 1 FROM ai_customer_queue WHERE right(phone,9) = right($1,9) AND text = 'Did you like the options?'`, [C]);
    expect(r.rowCount).toBe(0);
  });
});

describe('the code prompt is Sheikha\'s source of truth (finding 18)', () => {
  it('a live copy written on an older code version is not used', async () => {
    await ensurePrompts();
    const before = await pool.query(`SELECT text, base_hash FROM ai_prompts WHERE who = 'sheikha'`);
    try {
      await pool.query(`INSERT INTO ai_prompts (who, text, base_hash) VALUES ('sheikha', 'OLD 8 DEC COPY: ask the child''s age', NULL)
          ON CONFLICT (who) DO UPDATE SET text = EXCLUDED.text, base_hash = NULL`);
      const p = await livePrompt('sheikha', SHEIKHA_BASE);
      expect(p).not.toContain('OLD 8 DEC COPY');
      expect(p).toContain('NEVER ask a customer the child\'s age or the number of kids');
      expect(p).toContain('never make a second');
      await pool.query(`UPDATE ai_prompts SET text = 'EDITED ON TOP OF THE CURRENT CODE', base_hash = $1 WHERE who = 'sheikha'`, [promptHash(SHEIKHA_BASE)]);
      expect(await livePrompt('sheikha', SHEIKHA_BASE)).toContain('EDITED ON TOP OF THE CURRENT CODE');
    } finally {
      await pool.query(`DELETE FROM ai_prompts WHERE who = 'sheikha'`);
      if (before.rows[0]) await pool.query(`INSERT INTO ai_prompts (who, text, base_hash) VALUES ('sheikha', $1, $2)`, [before.rows[0].text, before.rows[0].base_hash]);
    }
  });
});

describe('Marsha never gets Arabic (findings 47, 50) and the owner\'s chat is not an answer (finding 28)', () => {
  it('falls back to a fixed English line when the translation stays Arabic', async () => {
    expect(await englishFor0777('ابي اعرف السيم', async () => 'أبي أعرف الثيم')).toBe(ARABIC_FALLBACK_EN);
    expect(await englishFor0777('ابي ثيم', async () => 'She wants the theme for سلامة')).toBe('She wants the theme for سلامة');
  });
  it('an owner message on 0777 without a reply to the question is not an answer', async () => {
    expect(await ownerAnswerOn0777({ phone: '971566069616', text: 'To Marsha: please call the supplier' })).toBe(false);
  });
});

describe('owner-only messages go to the owner through Shamma, never to Marsha (finding 20)', () => {
  it('sendToSheem uses the owner send, customer questions use Marsha', async () => {
    const sc = await import('../src/domain/sheikhaCustomer.js');
    expect(sc.sendToSheem.toString()).toContain('sendOwner');
    expect(sc.sendToSheem.toString()).not.toContain('briefMarsha');
    expect(sc.askMarshaCustomerQuestion.toString()).toContain('briefMarsha');
  });
});
