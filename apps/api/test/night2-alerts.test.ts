/**
 * Night review 9 Dec: owner alerts, AI-outage handoffs and the late-customer sweep.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { alertToFoldInto, askSheem, ensureQuestions } from '../src/domain/sheemQuestions.js';
import { aiOutageNotice, marshaAway, sweepLateCustomers, OUTAGE_SINGLE_ALERTS } from '../src/domain/sheikhaCustomer.js';

const P = '971500097701';
const cleanQ = () => pool.query(`DELETE FROM ai_sheem_questions WHERE right(phone,9) = right($1,9)`, [P]);
const cleanW = () => pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'night2-test-%'`);

afterAll(async () => {
  await cleanQ().catch(() => {});
  await cleanW().catch(() => {});
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_outage%'`).catch(() => {});
});

describe('«customer needs a reply» to Sheem: one alert per customer per 6 hours', () => {
  it('folds a new question into the alert she already has, even when it was closed in the chat', async () => {
    await ensureQuestions();
    await cleanQ();
    // The first alert went 10 minutes ago and was then closed by Sheikha's own next line.
    const q = await pool.query<{ id: string }>(`INSERT INTO ai_sheem_questions (phone, question, customer_text, sent_at, answered_at, reply_sent, created_at)
      VALUES ($1, 'وين بيكون ستاند الكيك؟', 'وين ستاند الكيك', now() - interval '10 minutes', now() - interval '5 minutes', '(answered in the chat)', now() - interval '10 minutes') RETURNING id`, [P]);
    // Different wording from the AI, same customer: no second alert.
    await askSheem(P, 'تقريبا جيه بكون شكل الكيك', 'شكل ستاند الكيك بالضبط؟');
    await askSheem(P, 'ok waiting', 'Where exactly will the cake stand go?');
    const rows = await pool.query<{ id: string; question: string; customer_text: string; answered_at: Date | null; reopened_at: Date | null }>(
      `SELECT id, question, customer_text, answered_at, reopened_at FROM ai_sheem_questions WHERE right(phone,9) = right($1,9)`, [P]);
    expect(rows.rows).toHaveLength(1);
    const r = rows.rows[0]!;
    expect(String(r.id)).toBe(String(q.rows[0]!.id));
    expect(r.answered_at).toBeNull(); // open again: it shows as waiting
    expect(r.reopened_at).not.toBeNull();
    expect(r.customer_text).toContain('تقريبا جيه بكون شكل الكيك');
    expect(r.question).toContain('شكل ستاند الكيك بالضبط؟');
    expect(r.question).not.toMatch(/[A-Za-z]/); // Sheem reads Arabic only
  });

  it('allows a new alert only after Sheem answered and the customer wrote again, or after 6 hours', async () => {
    await cleanQ();
    await cleanW();
    const q = await pool.query<{ id: string }>(`INSERT INTO ai_sheem_questions (phone, question, sent_at, answer, answered_at, created_at)
      VALUES ($1, 'سؤال', now() - interval '1 hour', 'جواب شيم', now() - interval '30 minutes', now() - interval '1 hour') RETURNING id`, [P]);
    expect(await alertToFoldInto(P)).toBe(String(q.rows[0]!.id)); // answered, nothing new from her
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, line) VALUES ($1, 'night2-test-1', 'in', 'سؤال يديد', '0777')`, [P]);
    expect(await alertToFoldInto(P)).toBeNull(); // she wrote again after Sheem's answer
    await cleanQ();
    await pool.query(`INSERT INTO ai_sheem_questions (phone, question, sent_at, created_at) VALUES ($1, 'قديم', now() - interval '7 hours', now() - interval '7 hours')`, [P]);
    expect(await alertToFoldInto(P)).toBeNull(); // older than the 6-hour window
    await cleanQ();
    await cleanW();
  });
});

describe('AI outage: one handoff per customer per outage, then one summary line', () => {
  it('names each customer once, then summarises', async () => {
    await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_outage%'`);
    const phones = ['971500097711', '971500097712', '971500097713', '971500097714', '971500097715'];
    const first = await aiOutageNotice(phones[0]!, 'هلا');
    expect(first).toMatch(/can't answer customers right now/);
    expect(await aiOutageNotice(phones[0]!, 'كم السعر؟')).toBeNull(); // her next message, or a retry
    for (let i = 1; i < OUTAGE_SINGLE_ALERTS; i++) expect(await aiOutageNotice(phones[i]!, 'hi')).toMatch(/Another customer is waiting/);
    const sum = await aiOutageNotice(phones[OUTAGE_SINGLE_ALERTS]!, 'hi');
    expect(sum).toMatch(new RegExp(`${OUTAGE_SINGLE_ALERTS + 1} customers have written since`));
    expect(await aiOutageNotice(phones[OUTAGE_SINGLE_ALERTS + 1]!, 'hi')).toBeNull(); // one summary per 2 hours
    // An hour with no failure ends the outage: the next one starts a new window.
    await pool.query(`UPDATE app_kv SET v = now() - interval '2 hours' WHERE k = 'sheikha_ai_outage:last'`);
    expect(await aiOutageNotice(phones[0]!, 'hi again')).toMatch(/can't answer customers right now/);
  });
});

describe('Sheikha all day (marshaAway is never «Marsha is on»)', () => {
  it('every hour of a working day and of her day off is covered', async () => {
    for (let h = 0; h < 24; h++) {
      const at = new Date(Date.UTC(2026, 11, 7, h, 5)); // Mon 7 Dec
      expect(['day_off', 'night', 'always']).toContain(await marshaAway(at));
    }
  });

  it('the late sweep answers a fresh unanswered message (no 30-minute wait), within its time cap', async () => {
    await cleanW();
    const prev = await pool.query<{ value: unknown }>(`SELECT value FROM settings WHERE key = 'sheikha_customer_mode'`);
    await pool.query(`INSERT INTO settings (key, value) VALUES ('sheikha_customer_mode', '"away"'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    try {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, line, created_at)
        VALUES ($1, 'night2-test-late', 'in', 'عندكم ثيم فروزن؟', '0777', now() - interval '2 minutes')`, [P]);
      const got: string[] = [];
      const answer = async (m: { messageId: string }) => { got.push(m.messageId); };
      expect(await sweepLateCustomers({ budgetMs: 0, answer })).toBe(0); // cap reached: nothing started
      expect(got).toHaveLength(0);
      await sweepLateCustomers({ answer });
      expect(got).toContain('night2-test-late');
    } finally {
      if (prev.rows[0]) await pool.query(`UPDATE settings SET value = $1::jsonb WHERE key = 'sheikha_customer_mode'`, [JSON.stringify(prev.rows[0].value)]);
      else await pool.query(`DELETE FROM settings WHERE key = 'sheikha_customer_mode'`);
      await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id = 'night2-test-late'`).catch(() => {});
      await cleanW();
    }
  });
});
