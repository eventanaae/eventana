/** Audit 11 Dec (owner-process): routing, assignees, repeated owner asks, Arabic-only alerts, floor replies. */
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { routeTask, canonicalAssignee, CUSTOMER_REPLY, createTask, sweepOwnerTasks, UNTOUCHED_ISSUE } from '../src/domain/ownerTasks.js';
import { addOwnerAsk, answerOwnerAsk, openOwnerAsks, sameAskTopic } from '../src/domain/ownerUpdate.js';
import { needsArabic } from '../src/domain/sheemQuestions.js';
import { isPlainQuestion } from '../src/domain/owner.js';
import { takeMeetingReplies } from '../src/domain/meeting.js';

afterAll(async () => {
  await pool.query(`DELETE FROM ai_owner_asks WHERE question LIKE 'audit11 %'`).catch(() => {});
  await pool.query(`DELETE FROM ai_owner_tasks WHERE title LIKE 'audit11 %'`).catch(() => {});
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'inbox_audit11%'`).catch(() => {});
});

describe('routeTask matches whole words', () => {
  it('a customer reply goes to Sheikha, never to the video team or tech', () => {
    expect(routeTask('رد على نوف وأرسل لها صورة ستاند الكيك الاكريليك').assignee).toBe('شيخة');
    expect(routeTask('رد على وعد على 0777 وقل لها انا رجعنا').assignee).toBe('شيخة');
    expect(routeTask('[photo] مال المريسمس قول له هذي ستاندات الاكل').assignee).toBe('شيخة');
    expect(CUSTOMER_REPLY.test('ردي على كومنتات انستقرام')).toBe(true);
  });
  it('«اكريليك» is not «ريل», «leads» is not «ads»', () => {
    expect(routeTask('ستاند اكريليك يديد').assignee).not.toBe('كفو');
    expect(routeTask('سووا ريل عن الثيم').assignee).toBe('كفو');
    expect(routeTask('شيك الـ leads من الموقع').assignee).not.toBe('حمدان');
    expect(routeTask('Meta ads budget').assignee).toBe('حمدان');
  });
});

describe('assignees come from the roster', () => {
  it('maps spellings and Marsha, refuses unknown names', () => {
    expect(canonicalAssignee('شمة')).toBe('شمّا');
    expect(canonicalAssignee('ميثاء')).toBe('ميثا');
    expect(canonicalAssignee('مارشا')).toBe('شيخة');
    expect(canonicalAssignee('سلطان')).toBe('سلطان');
    expect(canonicalAssignee('')).toBeNull();
    expect(() => canonicalAssignee('فلان')).toThrow(/unknown assignee/);
  });
  it('a task for Marsha is stored for Sheikha', async () => {
    const t = await createTask({ title: 'audit11 marsha task', assignee: 'مارشا' });
    expect(t.assignee).toBe('شيخة');
    expect(t.department).toBe('العمليات');
  });
});

describe('owner asks are not repeated in new words', () => {
  it('same topic, different words', () => {
    expect(sameAskTopic('رصيد أنثروبيك خلص 3 ديسمبر، نشحن الرصيد ١٠٠ دولار ولا ننتظر؟', 'شحن رصيد انثروبيك ١٠٠ دولار؟ الرصيد خلص من ٣ ديسمبر')).toBe(true);
    expect(sameAskTopic('رصيد أنثروبيك خلص، نشحن؟', 'نمدد الحملة لين ٣١ ديسمبر؟')).toBe(false);
  });
  it('the meeting does not add a reworded open ask or one answered in the last 24 hours', async () => {
    await addOwnerAsk('audit11 تمديد حملة الشتاء الإعلانية لين ٣١ ديسمبر؟', 'meeting');
    await addOwnerAsk('audit11 نمدد حملة الشتاء الإعلانية لين ٣١ ديسمبر ولا نوقفها؟', 'meeting');
    const n = await pool.query(`SELECT count(*)::int AS n FROM ai_owner_asks WHERE question LIKE 'audit11 %حملة الشتاء%'`);
    expect(n.rows[0].n).toBe(1);
    await addOwnerAsk('audit11 فصل حسابات الإعلانات الزايدة في ويندسور ولا نرقي الباقة؟', 'meeting');
    const id = (await pool.query(`SELECT id::int FROM ai_owner_asks WHERE question LIKE 'audit11 فصل حسابات%'`)).rows[0].id;
    // Her floor reply carries the ask it answers: the ask closes, then the confirm-again ask is not added.
    expect(await takeMeetingReplies([{ id: `audit11-${id}`, text: 'موافقة', askId: id }])).toBe(1);
    expect((await pool.query(`SELECT answer FROM ai_owner_asks WHERE id = $1`, [id])).rows[0].answer).toBe('موافقة');
    await addOwnerAsk('audit11 فصل حسابات الإعلانات الزايدة ويندسور، وافقتي، نبا تأكيد نبدأ', 'meeting');
    const again = await pool.query(`SELECT count(*)::int AS n FROM ai_owner_asks WHERE question LIKE 'audit11 فصل حسابات%'`);
    expect(again.rows[0].n).toBe(1);
    await pool.query(`DELETE FROM ai_owner_tasks WHERE source = 'meeting' AND title = 'موافقة'`);
  });
  it('an open ask older than 7 days still shows', async () => {
    await pool.query(`INSERT INTO ai_owner_asks (question, source, day, created_at) VALUES ('audit11 old open ask', 'team', current_date - 10, now() - interval '10 days')`);
    expect((await openOwnerAsks()).map((a) => a.question)).toContain('audit11 old open ask');
    const id = (await pool.query(`SELECT id::int FROM ai_owner_asks WHERE question = 'audit11 old open ask'`)).rows[0].id;
    expect(await answerOwnerAsk(id, 'x')).toBe(true);
  });
});

describe('untouched owner tasks', () => {
  it('a task nobody touched for 48 hours moves to blocked with the reason', async () => {
    const t = await createTask({ title: 'audit11 untouched', assignee: 'كفو' });
    await pool.query(`UPDATE ai_owner_tasks SET updated_at = now() - interval '3 days' WHERE id = $1`, [t.id]);
    expect(await sweepOwnerTasks()).toBeGreaterThanOrEqual(1);
    const r = (await pool.query(`SELECT status, issue FROM ai_owner_tasks WHERE id = $1`, [t.id])).rows[0];
    expect(r).toMatchObject({ status: 'blocked', issue: UNTOUCHED_ISSUE });
  });
  it('a plain question is not a task', () => {
    expect(isPlainQuestion('شو تحتاجون واحد واحد')).toBe(true);
    expect(isPlainQuestion('كم حجز عندنا باجر')).toBe(true);
    expect(isPlainQuestion('سووا ريل عن ثيم الفراشة')).toBe(false);
  });
});

describe('English reaching the owner', () => {
  it('mixed text with an English phrase is translated; a theme name in quotes is not', () => {
    expect(needsArabic('Photos needed: Pearl theme (لولو ومحار)')).toBe(true);
    expect(needsArabic('كم سعر ثيم «Pearl Party»؟')).toBe(false);
    expect(needsArabic('كم سعر ١٥ كرسي؟')).toBe(false);
    expect(needsArabic('Price for 15 adult chairs?')).toBe(true);
  });
});
