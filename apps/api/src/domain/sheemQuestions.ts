import { pool } from '../db/pool.js';

/**
 * Owner, 8 Dec: «أي شيء ما عرفت ترد عليه تكتب لي أنا… وتتعلم من ردودها لما نعطيها انفورميشن».
 * Every customer question Sheikha can't answer goes to Sheem (not Marsha), short, in lines (never one
 * paragraph). Sheem answers by replying to that message (or starting with its number); Sheikha then
 * answers the customer with it, and keeps the answer for every future customer.
 */
let questionsReady = false;
export async function ensureQuestions(): Promise<void> {
  if (questionsReady) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_sheem_questions (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, name TEXT, question TEXT NOT NULL, customer_text TEXT,
    wa_message_id TEXT, sent_at TIMESTAMPTZ, answer TEXT, answered_at TIMESTAMPTZ, reply_sent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // A question folded into an earlier alert (see askSheem) counts as open again from this moment.
  await pool.query(`ALTER TABLE ai_sheem_questions ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ`);
  // Review 12 Dec (finding 9): one «still waiting» reminder to Marsha for a question nobody answered.
  await pool.query(`ALTER TABLE ai_sheem_questions ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ`);
  questionsReady = true;
}

export function questionText(n: number | string, phoneTap: string, name: string | null, customerText: string, need: string): string {
  const said = customerText.replace(/\s+/g, ' ').trim().slice(0, 300);
  return [
    `❓ سؤال #${n} من كستمر`,
    `${phoneTap}${name ? ` (${name})` : ''}`,
    `كتبت: «${said}»`,
    `سؤالي: ${need.replace(/\s+/g, ' ').trim().slice(0, 300)}`,
    'شو أرد عليها؟ ردي على هالرسالة 🤍',
  ].join('\n');
}

/**
 * Owner's main rule: Sheem reads Gulf Arabic only. Sheikha is told to write her question in Arabic, but on
 * 8 Dec 13:53 one went out as «ما عرفت: Customer (no name yet, chat on 0777…». An English question is turned
 * into one short Gulf Arabic line first (the cheap model); if that fails it goes as it is, never lost.
 */
/**
 * Audit 11 Dec (10 Dec 16:47: «سؤالي: Photos needed: Pearl theme (لولو ومحار)…» reached her): mixed text with an
 * English phrase (2+ English words outside «quotes») is translated too, not only all-English text.
 */
export function needsArabic(text: string): boolean {
  const t = String(text ?? '').replace(/«[^»]*»|"[^"]*"/g, ' ');
  if (!/[ء-ي]/.test(t)) return /[A-Za-z]/.test(t);
  return /[A-Za-z]{3,}(?:[\s:,-]+[A-Za-z]{2,})+/.test(t);
}

export async function arabicForSheem(need: string, translate?: (t: string) => Promise<string | null>): Promise<string> {
  const t = String(need ?? '').trim();
  if (!t || !needsArabic(t)) return t;
  const run = translate ?? (async (x: string) => {
    const { generateText } = await import('../integrations/anthropic.js');
    const { config } = await import('../config.js');
    return generateText({ model: config.anthropic.assistantModel, priority: 'essential', maxTokens: 1500,
      system: 'ترجم سؤال الفريق هذا لصاحبة الشركة باللهجة الخليجية، سطر أو سطرين قصار، بدون أي كلمة إنجليزية إلا أسماء الثيمات والباقات. لا تضيف شي. رد بالترجمة بس.', prompt: x.slice(0, 1200) });
  });
  const out = String((await run(t).catch(() => null)) ?? '').trim();
  return /[ء-ي]/.test(out) && !out.startsWith('{') ? out : t;
}

/**
 * Night review 9 Dec: on 8 Dec Sheem got the same customer's «needs a reply» alert three times within three
 * minutes (05:23–05:26 and 09:45–09:49 UTC), and later the same pattern came back through the questions: each
 * alert was worded differently by the AI, and an alert closed as «answered in the chat» by Sheikha's own next
 * line let the next one through. So the alert is keyed by the customer's phone and time, not by its text:
 * ONE alert per customer per 6 hours. A new question in that window is folded into the alert Sheem already
 * has (which counts as open again). A second alert goes only when Sheem answered the first one and the
 * customer wrote again after her answer.
 */
export const SHEEM_ALERT_WINDOW_HOURS = 6;
type Db = Pick<typeof pool, 'query'>;
export async function alertToFoldInto(phone: string, db: Db = pool): Promise<string | null> {
  const r = await db.query<{ id: string; closed: boolean }>(`SELECT q.id, q.answered_at IS NOT NULL AS closed
    FROM ai_sheem_questions q
    WHERE right(q.phone,9) = right($1,9) AND q.question <> '(asked via Shamma)'
      AND q.created_at > now() - make_interval(hours => $2)
    ORDER BY q.id DESC LIMIT 1`, [phone, SHEEM_ALERT_WINDOW_HOURS]);
  const last = r.rows[0];
  // Review 12 Dec (finding 7): a question that is closed (answered by the owner, or by the team in the chat) is never
  // folded into or reopened: her new question is a new one for Marsha.
  if (!last || last.closed) return null;
  return String(last.id);
}

async function foldInto(db: Db, id: string, customerText: string, need: string): Promise<void> {
  // Owner, 11 Dec: questions go to Marsha (English) now, so Sheikha's need is kept in her own words.
  const extra = need.replace(/\s+/g, ' ').trim().slice(0, 300);
  await db.query(`UPDATE ai_sheem_questions SET customer_text = left(concat_ws(' / ', customer_text, $2::text), 600),
      question = CASE WHEN $3::text = '' OR position($3::text IN question) > 0 THEN question ELSE left(question || ' / ' || $3::text, 600) END,
      answered_at = CASE WHEN answer IS NULL THEN NULL ELSE answered_at END,
      reply_sent = CASE WHEN answer IS NULL THEN NULL ELSE reply_sent END,
      reopened_at = CASE WHEN answer IS NULL THEN now() ELSE reopened_at END
    WHERE id = $1`, [id, customerText.slice(0, 600), extra]);
}

/** Queue the question; it goes now (9 AM to 11 PM) or at 9 AM. At most one alert per customer per 6 hours. */
export async function askSheem(phone: string, customerText: string, need: string): Promise<void> {
  await ensureQuestions();
  const early = await alertToFoldInto(phone);
  if (early) { await foldInto(pool, early, customerText, need); await tellMarshaMore(early, phone, need); return; }
  const nm = await pool.query<{ name: string | null }>(`SELECT c.name FROM customers c WHERE right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = right($1,9) ORDER BY c.created_at DESC LIMIT 1`, [phone]).catch(() => ({ rows: [] as { name: string | null }[] }));
  // Owner, 11 Dec: questions go to Marsha (English) now, so Sheikha's own words are kept, not turned into Arabic.
  const question = String(need ?? '').trim().slice(0, 600);
  // Two of her messages can escalate at the same moment: one at a time per customer, checked again under the lock.
  const client = await pool.connect();
  let inserted = false, folded: string | null = null;
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`sheem_question:${String(phone).replace(/\D/g, '').slice(-9)}`]);
    const fold = await alertToFoldInto(phone, client);
    if (fold) { await foldInto(client, fold, customerText, need); folded = fold; }
    else {
      await client.query(`INSERT INTO ai_sheem_questions (phone, name, question, customer_text) VALUES ($1,$2,$3,$4)`, [phone, nm.rows[0]?.name ?? null, question, customerText.slice(0, 600)]);
      inserted = true;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
  if (folded) await tellMarshaMore(folded, phone, need);
  if (inserted) await sweepSheemQuestions();
}

/**
 * Review 12 Dec (finding 7): a question Marsha already has (sent) gets the new need as one short English line, so she
 * is never left with the old text only. A question not sent yet carries it in its own text.
 */
async function tellMarshaMore(id: string, phone: string, need: string): Promise<void> {
  const q = (await pool.query<{ sent: boolean }>(`SELECT sent_at IS NOT NULL AS sent FROM ai_sheem_questions WHERE id = $1`, [id]).catch(() => ({ rows: [] as { sent: boolean }[] }))).rows[0];
  if (!q?.sent || !need.trim()) return;
  const en = await englishFor0777(need.replace(/\s+/g, ' ').trim().slice(0, 300));
  const { briefMarsha } = await import('./sheikhaCustomer.js');
  await briefMarsha(`➕ More on question #${id} (…${String(phone).replace(/\D/g, '').slice(-4)}): ${en}`, 'Customer question ❓').catch(() => false);
}

/** Owner, 8 Dec: what this customer is still waiting for from Sheem, so Sheikha doesn't keep promising or asking. */
export async function waitingOnSheemText(phone: string): Promise<string> {
  await ensureQuestions();
  const r = await pool.query<{ question: string; mins: number }>(`SELECT question, round(extract(epoch FROM now() - created_at) / 60)::int AS mins FROM ai_sheem_questions
    WHERE right(phone,9) = right($1,9) AND answered_at IS NULL AND created_at > now() - interval '2 days' ORDER BY id DESC LIMIT 1`, [phone]);
  const q = r.rows[0];
  if (!q) return '';
  return `WAITING ON SHEEM (rule 0w): ${q.mins} minutes ago you asked Sheem «${q.question.slice(0, 200)}» for this customer and she has not answered yet. You already told the customer you will get back to her: don't promise it again or say «بعد شوي» again. Answer only what is new in her message; if she only waits or repeats the request, one short warm line like «أكيد حبيبتي، أول ما توصلني بطرشها لج 💕» and no question.`;
}

/** A holding line («خليني أشوف وبرد عليج») is not an answer. */
export const HOLDING_SQL = `(خليني أشوف|أشيك|اشيك|بشوف|بطرش.{0,40}(بعد شوي|على طول|shortly)|shortly|get back to you|let me check|checking with|escalated|the moment I have|as soon as I have|أول ما توصلني|أول ما يوصلني)`;
/**
 * Owner, 8 Dec (Shamma listed 4 customers as waiting who already had their answer): a question is
 * closed once the customer got a real answer in the chat (photos, or a message that is not a holding line).
 * The answer column stays empty, so nothing is learned from it.
 * Audit 11 Dec: Sheikha's own next line (9 Dec #21: a delivery-discount line, the theme price never given) closed
 * 34 of 36 questions. Only a human on the team (sent_by = 'staff') closes one now; Sheikha's lines don't.
 */
export async function closeAnsweredInChat(): Promise<number> {
  await ensureQuestions();
  const r = await pool.query(`UPDATE ai_sheem_questions q SET answered_at = now(), reply_sent = '(answered in the chat)'
    WHERE q.answered_at IS NULL AND EXISTS (SELECT 1 FROM whatsapp_messages w WHERE right(w.phone,9) = right(q.phone,9) AND w.direction = 'out' AND w.sent_by = 'staff'
      AND w.created_at > GREATEST(q.created_at, q.reopened_at) + interval '1 minute' AND (w.body = '[photo]' OR COALESCE(w.body,'') !~* '${HOLDING_SQL}'))`);
  return r.rowCount ?? 0;
}

let busy = false;
export async function sweepSheemQuestions(): Promise<void> {
  await closeAnsweredInChat().catch(() => {});
  // Marsha's night hours are handled by briefMarsha (held until her morning).
  if (busy) return;
  busy = true;
  try {
    await ensureQuestions();
    const r = await pool.query<{ id: string; phone: string; name: string | null; question: string; customer_text: string | null }>(
      `SELECT id, phone, name, question, customer_text FROM ai_sheem_questions WHERE sent_at IS NULL AND answered_at IS NULL AND created_at > now() - interval '2 days' ORDER BY id LIMIT 5`);
    if (!r.rows.length) return;
    // Owner, 11 Dec («إذا كاستمر عندها سؤال لازم تطرشه لمارشا، ما تطرش لي أنا»): a customer question goes to Marsha
    // (her chat with Sheikha on the company phone, in English), never to Sheem and never to Sheem's chat with Marsha.
    const { tapNumber } = await import('./sheikha.js');
    const { briefMarsha } = await import('./sheikhaCustomer.js');
    for (const q of r.rows) {
      const need = await englishFor0777(q.question);
      // Owner, 11 Dec («مارشا ماتفهم عربي؟!»): Marsha reads English only, so the customer's words are translated too.
      const said = await englishFor0777(String(q.customer_text ?? '').replace(/\s+/g, ' ').slice(0, 300));
      const text = `❓ Customer question #${q.id}${q.name ? ` (${q.name})` : ''}\n🔸 ${tapNumber(q.phone)}\n🔸 She wrote${/[ء-ي]/.test(String(q.customer_text ?? '')) ? ' (in Arabic)' : ''}: «${said}»\n🔸 Sheikha needs: ${need}\nPlease answer her from the phone 🤍`;
      const ok = await briefMarsha(text, 'Customer question ❓').catch(() => false);
      if (!ok) break;
      await pool.query(`UPDATE ai_sheem_questions SET sent_at = now() WHERE id = $1`, [q.id]);
    }
  } finally { busy = false; }
  await remindOpenQuestions().catch(() => 0);
}

/**
 * Review 12 Dec (finding 9): a question sent to Marsha that nobody answered (no team message in the chat since) gets
 * ONE short reminder after 45 minutes, in her hours only, so the customer is never left on «let me check» unseen.
 */
export async function remindOpenQuestions(now = new Date()): Promise<number> {
  const { staffQuiet, briefMarsha } = await import('./sheikhaCustomer.js');
  if (staffQuiet(now)) return 0;
  await ensureQuestions();
  const r = await pool.query<{ id: string; phone: string; name: string | null }>(`SELECT q.id::text, q.phone, q.name FROM ai_sheem_questions q
      WHERE q.sent_at IS NOT NULL AND q.answered_at IS NULL AND q.reminded_at IS NULL
        AND GREATEST(q.sent_at, COALESCE(q.reopened_at, q.sent_at)) < now() - interval '45 minutes' AND q.created_at > now() - interval '2 days'
        AND NOT EXISTS (SELECT 1 FROM whatsapp_messages w WHERE right(w.phone,9) = right(q.phone,9) AND w.direction = 'out' AND w.sent_by = 'staff' AND w.created_at > q.sent_at)
      ORDER BY q.id LIMIT 5`);
  if (!r.rows.length) return 0;
  const claim = await pool.query(`UPDATE ai_sheem_questions SET reminded_at = now() WHERE id = ANY($1::bigint[]) AND reminded_at IS NULL`, [r.rows.map((x) => x.id)]);
  if (!claim.rowCount) return 0;
  const lines = r.rows.map((q) => `🔸 #${q.id}${q.name ? ` ${q.name}` : ''} (…${String(q.phone).replace(/\D/g, '').slice(-4)})`);
  await briefMarsha([`⏰ Still waiting for an answer (${r.rows.length})`, ...lines, 'Please answer her from the phone 🤍'].join('\n'), 'Customer questions waiting ⏰').catch(() => false);
  return r.rows.length;
}

/** Which open question an owner message answers: a reply to it, or «#12 …» / «12: …». */
export async function questionFor(text: string, replyToId: string | null): Promise<{ id: string; phone: string; question: string; customer_text: string | null; answer: string } | null> {
  await ensureQuestions();
  let row: { id: string; phone: string; question: string; customer_text: string | null } | undefined;
  let answer = String(text ?? '').trim();
  if (replyToId) {
    // Audit 11 Dec: a reply to the ❓ message is her answer even if the question was closed meanwhile.
    row = (await pool.query(`SELECT id, phone, question, customer_text FROM ai_sheem_questions WHERE wa_message_id = $1 ORDER BY id DESC LIMIT 1`, [replyToId])).rows[0];
  }
  if (!row) {
    const m = answer.match(/^\s*(?:#|رقم\s*|سؤال\s*#?)?(\d{1,6})\s*[:：\-–]\s*([\s\S]+)$/) ?? answer.match(/^\s*#(\d{1,6})\s+([\s\S]+)$/);
    if (m) {
      row = (await pool.query(`SELECT id, phone, question, customer_text FROM ai_sheem_questions WHERE id = $1::bigint AND sent_at IS NOT NULL AND answered_at IS NULL`, [m[1]])).rows[0];
      if (row) answer = m[2]!.trim();
    }
  }
  return row && answer ? { ...row, answer } : null;
}

/** Owner's answers so far, for Sheikha's prompt: she reuses them with every customer. */
export async function ownerAnswersText(): Promise<string> {
  await ensureQuestions().catch(() => {});
  const r = await pool.query<{ question: string; customer_text: string | null; answer: string }>(
    // Review 12 Dec (finding 28): a message addressed to someone («To Marsha …») or carrying a phone number is not a fact
    // for every customer.
    `SELECT question, customer_text, answer FROM ai_sheem_questions WHERE answer IS NOT NULL
        AND answer !~* '^\\s*(to|for|لـ|ل)\\s*(marsha|مارشا|jane|جين|gloria|diana)' AND answer !~ '(\\+?971|\\m0?5[0-9])[ 0-9]{7,}'
      ORDER BY answered_at DESC LIMIT 40`).catch(() => ({ rows: [] as never[] }));
  if (!r.rows.length) return '';
  return 'OWNER\'S ANSWERS TO QUESTIONS YOU COULD NOT ANSWER (Sheem, newest first). These are facts and policy: use them with every customer; they beat older examples:\n'
    + r.rows.map((x) => `- Customer asked: «${(x.customer_text ?? '').slice(0, 160)}» (${x.question.slice(0, 120)}) → Sheem: «${x.answer.slice(0, 300)}»`).join('\n');
}

/** Sheem answered: Sheikha writes the customer's reply from it, sends it, and keeps it. One short line back. */
export async function handleOwnerAnswer(q: { id: string; phone: string; answer: string }): Promise<string> {
  await pool.query(`UPDATE ai_sheem_questions SET answer = $2, answered_at = now() WHERE id = $1`, [q.id, q.answer.slice(0, 1500)]);
  await addAnswerNote(q.phone, q.answer, 0).catch(() => {});
  // Owner, 11 Dec («Done, I responded to her 5799»): she already answered the customer herself, so nothing is
  // sent to the customer again; she only gets «noted».
  if (/\b(done|i\s+(already\s+)?(responded|replied|answered|told))\b|رديت|ردّيت|جاوبت|قلت لها|خبرتها/i.test(q.answer)) return '✅ Noted، حفظت المعلومة';
  const { replyOnRequest } = await import('./sheikhaCustomer.js');
  const r = await replyOnRequest(q.phone, `Sheem (the owner) answered your question. Her answer: «${q.answer}». Answer the customer from it, warmly and correctly, in the customer's language. Don't copy it word for word if it doesn't read well; never add facts she didn't give.`).catch((e) => ({ ok: false, error: (e as Error).message } as { ok: boolean; sent?: string; error?: string }));
  if (r.ok) {
    await pool.query(`UPDATE ai_sheem_questions SET reply_sent = $2 WHERE id = $1`, [q.id, String(r.sent ?? '').slice(0, 1500)]);
    return `✅ رديت عليها وحفظت المعلومة للمرات الياية`;
  }
  return `⚠️ حفظت المعلومة، بس ما قدرت أرد عليها: ${whyNotArabic(r.error)}`;
}

/**
 * Owner's main rule: everything she reads is Gulf Arabic (night review 9 Dec: 8 Dec 21:02 she got
 * «⚠️ ما قدرت أرد على …9509: nothing to reply right now»). Sheikha's reasons, in her words.
 */
export function whyNotArabic(error: unknown): string {
  const e = String(error ?? '');
  if (/nothing to reply/i.test(e)) return 'ما عندها شي جديد أرد عليه، آخر رسالة لها انردت';
  if (/no customer message found/i.test(e)) return 'ما لقيت رسالة منها';
  if (/looks like a/i.test(e)) return 'الرقم مب زبونة (مورد أو موظف أو غيره)';
  if (/sending failed|d360|\b4\d\d\b/i.test(e)) return 'الواتساب ما طرش الرسالة، طرشيها من التلفون';
  const need = /I need you first:\s*(.*)$/i.exec(e)?.[1];
  if (need) return /[ء-ي]/.test(need) ? `أحتاج منج أول: ${need.slice(0, 120)}` : 'أحتاج منج معلومة ثانية أول';
  return 'صار خلل، طرشي لها الرد من التلفون';
}

/**
 * Night review 9 Dec (8 Dec 21:01–21:02): two voice notes from Sheem were answered in two runs, so the same
 * customer got her answer and then a second try that failed («✅ رديت…» then «⚠️ ما قدرت…»). An answer
 * that already reached the customer in the last 5 minutes, with nothing new from her since, is not sent again.
 */
export async function answeredJustNow(phone9: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM ai_sheem_questions q WHERE right(q.phone,9) = $1 AND q.answer IS NOT NULL AND q.answered_at > now() - interval '5 minutes'
      AND EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.sent_by = 'agent' AND o.created_at > q.answered_at)
      AND NOT EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(i.phone,9) = $1 AND i.direction = 'in' AND i.created_at > q.answered_at) LIMIT 1`, [phone9]).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}

/**
 * Owner, 8 Dec («أنا طرشت ردود لشمة، بس شمة ما عطت الردود حق شيخة»): customers waiting on Sheem, for
 * Shamma's prompt, so an answer written without quoting still reaches the right customer.
 */
export async function waitingCustomersText(): Promise<string> {
  await ensureQuestions().catch(() => {});
  await closeAnsweredInChat().catch(() => {});
  const { OWNER_PHONE } = await import('./owner.js');
  const r = await pool.query<{ body: string; at: string }>(`SELECT body, to_char(created_at AT TIME ZONE 'Asia/Dubai','HH12:MI AM') at FROM whatsapp_messages
      WHERE right(phone,9) = right($1,9) AND direction = 'out' AND created_at > now() - interval '24 hours'
        AND (body LIKE '%زبونة تحتاج رد%' OR body LIKE '%❓ سؤال #%') ORDER BY created_at DESC LIMIT 15`, [OWNER_PHONE]).catch(() => ({ rows: [] as { body: string; at: string }[] }));
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const m of r.rows) {
    const ph = (m.body.match(/\+?971[\s\d]{9,13}/)?.[0] ?? '').replace(/\D/g, '');
    if (!ph || seen.has(ph.slice(-9))) continue;
    seen.add(ph.slice(-9));
    const answered = await pool.query(`SELECT 1 FROM ai_sheem_questions WHERE right(phone,9) = $1 AND answered_at > now() - interval '24 hours'
      UNION ALL SELECT 1 FROM whatsapp_messages w WHERE right(w.phone,9) = $1 AND w.direction = 'out' AND w.created_at > now() - interval '24 hours'
        AND w.created_at > (SELECT max(created_at) FROM whatsapp_messages o WHERE right(o.phone,9) = right($2,9) AND o.direction = 'out' AND (o.body LIKE '%زبونة تحتاج رد%' OR o.body LIKE '%❓ سؤال #%') AND regexp_replace(o.body,'\\D','','g') LIKE '%' || $3 || '%')
        AND (w.body = '[photo]' OR COALESCE(w.body,'') !~* '${HOLDING_SQL}') LIMIT 1`, [ph.slice(-9), OWNER_PHONE, ph.slice(-9)]).catch(() => ({ rowCount: 0 }));
    if (answered.rowCount) continue;
    lines.push(`+${ph} (${m.at}): ${m.body.replace(/\s+/g, ' ').slice(0, 220)}`);
  }
  return lines.length ? lines.join('\n') : 'ولا زبونة تنتظر.';
}

/** Shamma's answer_customer: photos first, then Sheikha writes the reply from Sheem's words; the answer is learned. */
export async function answerCustomer(phone: string, answer: string, photoUrls: string[]): Promise<{ ok: boolean; line: string }> {
  await ensureQuestions();
  const p = String(phone).replace(/\D/g, '');
  if (p.length < 9 || !answer.trim()) return { ok: false, line: 'ما قدرت أعرف رقم الزبونة' };
  if (!photoUrls.length && await answeredJustNow(p.slice(-9))) return { ok: true, line: `✅ …${p.slice(-4)} وصلها ردج من شوي` };
  const open =await pool.query<{ id: string }>(`SELECT id FROM ai_sheem_questions WHERE right(phone,9) = $1 AND answered_at IS NULL ORDER BY id DESC LIMIT 1`, [p.slice(-9)]);
  if (open.rows[0]) await pool.query(`UPDATE ai_sheem_questions SET answer = $2, answered_at = now() WHERE id = $1`, [open.rows[0].id, answer.slice(0, 1500)]);
  else {
    const last = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' ORDER BY created_at DESC LIMIT 1`, [p.slice(-9)]).catch(() => ({ rows: [] as { body: string }[] }));
    await pool.query(`INSERT INTO ai_sheem_questions (phone, question, customer_text, answer, answered_at, sent_at) VALUES ($1,'(asked via Shamma)',$2,$3,now(),now())`, [p, (last.rows[0]?.body ?? '').slice(0, 600), answer.slice(0, 1500)]);
  }
  // Owner, 8 Dec («لازم شيخة تحط نوت حق التيم»): a booked customer's answer also goes in the team note.
  await addAnswerNote(p, answer, photoUrls.length).catch(() => {});
  const { sendImage0777 } = await import('../integrations/d360.js');
  const shot: Array<string | undefined> = [];
  for (const u of photoUrls.slice(0, 6)) {
    const im = await sendImage0777(p, u).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (im.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[photo]','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [p, im.messageId ?? `sheem-answer-${Date.now()}`]).catch(() => {});
    if (im.ok) shot.push(im.messageId);
  }
  await (await import('./sheikhaCustomer.js')).waitPhotos(shot);
  const { replyOnRequest } = await import('./sheikhaCustomer.js');
  const r = await replyOnRequest(p, `Sheem (the owner) answered${photoUrls.length ? ` and ${photoUrls.length} photo(s) were just sent to the customer` : ''}. Her answer: «${answer}». Reply to the customer from it, warmly and correctly, in the customer's language; don't copy it word for word if it doesn't read well; never add facts she didn't give.`)
    .catch((e) => ({ ok: false, error: (e as Error).message } as { ok: boolean; sent?: string; error?: string }));
  return r.ok ? { ok: true, line: `✅ رديت على …${p.slice(-4)} وحفظت المعلومة` } : { ok: false, line: `⚠️ ما قدرت أرد على …${p.slice(-4)}: ${whyNotArabic(r.error)}` };
}

/**
 * Audit 11 Dec (8 Dec 14:03–14:05: «رد على وعد قول لها…» became team tasks, and 20 minutes later she was asked the
 * same customer's question again): which customer an order to answer is about. A phone number in the text wins;
 * else a first name that matches exactly ONE customer waiting on her (open question, 2 days) or with an upcoming
 * booking. null when it is not clear (never a guess).
 */
export async function customerForReply(text: string): Promise<string | null> {
  const t = String(text ?? '');
  const ph = t.match(/(?:\+?971|0)\s?5\d(?:[\s-]?\d){7}/)?.[0]?.replace(/\D/g, '');
  // Our own lines (0777, Shamma's) are never the customer.
  if (ph && ph.length >= 9 && !['564500777', '566069616'].includes(ph.slice(-9))) return `971${ph.slice(-9)}`;
  const r = await pool.query<{ phone: string; name: string | null }>(`
      SELECT phone, name FROM ai_sheem_questions WHERE answered_at IS NULL AND name IS NOT NULL AND created_at > now() - interval '2 days'
      UNION ALL
      SELECT c.phone, c.name FROM events e JOIN customers c ON c.id = e.customer_id
       WHERE e.cancelled_at IS NULL AND COALESCE(e.phase,'') NOT IN ('Cancelled','Event Completed')
         AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date AND e.event_date < (now() AT TIME ZONE 'Asia/Dubai')::date + 60
         AND c.phone IS NOT NULL AND c.name IS NOT NULL`).catch(() => ({ rows: [] as { phone: string; name: string | null }[] }));
  const words = new Set(t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean));
  const hits = new Set<string>();
  for (const x of r.rows) {
    const first = String(x.name ?? '').trim().split(/\s+/)[0] ?? '';
    if (first.length >= 2 && words.has(first)) hits.add(String(x.phone).replace(/\D/g, '').slice(-9));
  }
  return hits.size === 1 ? `971${[...hits][0]}` : null;
}

/** The upcoming booking on this number (only one) gets Sheem's answer in its team note. */
export async function addAnswerNote(phone: string, answer: string, photos: number): Promise<boolean> {
  const p9 = String(phone).replace(/\D/g, '').slice(-9);
  const e = await pool.query<{ id: string }>(`SELECT e.id FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND COALESCE(e.phase,'') NOT IN ('Cancelled','Event Completed')
        AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date ORDER BY e.event_date LIMIT 2`, [p9]);
  if (e.rows.length !== 1) return false;
  const d = new Date(Date.now() + 4 * 3600 * 1000);
  const note = `Sheem ${d.getUTCDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]}: ${answer.replace(/\s+/g, ' ').trim()}${photos ? ` (${photos} photo(s) sent to the customer)` : ''}`.slice(0, 300);
  await (await import('./teamNote.js')).mergeTeamNote(e.rows[0]!.id, note);
  return true;
}

/**
 * Owner, 11 Dec («شيخة استخدمت الواتساب مال مارشا… رديت عليها والحين ما قاعدة تشوف»): a question that failed on
 * Shamma's line is sent again from 0777 (rescueOwnerAlerts). Her answer then comes in on 0777, where it was never read.
 * It counts as her answer when she replies to that question, or writes within 30 minutes of it with nobody on the
 * team writing to her on 0777 in between (her 0777 chat is also her chat with Marsha). Returns true when handled.
 */
export async function ownerAnswerOn0777(msg: { phone: string; text: string; replyToId?: string | null }): Promise<boolean> {
  const { OWNER_PHONE } = await import('./owner.js');
  const o9 = OWNER_PHONE.slice(-9);
  if (String(msg.phone ?? '').replace(/\D/g, '').slice(-9) !== o9 || !String(msg.text ?? '').trim()) return false;
  await ensureQuestions();
  // Review 12 Dec (finding 28: an instruction she wrote to Marsha was saved as the answer to #40): only an explicit
  // reply to the question message counts. Her other messages on 0777 are her chat with Marsha.
  if (!msg.replyToId) return false;
  const row = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE wa_message_id = $1 AND direction = 'out' AND sent_by = 'agent' LIMIT 1`, [msg.replyToId]);
  const id = /(?:سؤال|Question) #(\d+)/.exec(String(row.rows[0]?.body ?? ''))?.[1];
  if (!id) return false;
  const q = (await pool.query<{ id: string; phone: string }>(`SELECT id, phone FROM ai_sheem_questions WHERE id = $1::bigint AND answered_at IS NULL`, [id])).rows[0];
  if (!q) return false;
  // Owner, 11 Dec: Sheikha never writes in Sheem's chat with Marsha; the answer is only saved and used.
  await handleOwnerAnswer({ id: q.id, phone: q.phone, answer: String(msg.text).trim() });
  return true;
}

/** Owner, 11 Dec: Sheikha's messages to the owner on Marsha's chat (0777) say who they are from, in English for Marsha. */
export const SHEIKHA_0777 = '🌸 Sheikha here (not Marsha)';

/** Owner, 11 Dec («من محادثة مارشا تكلمني انقلش عشان مارشا تعرف»): text for the owner on 0777 goes in English. */
export async function englishFor0777(text: string, translate?: (t: string) => Promise<string | null>): Promise<string> {
  const t = String(text ?? '').trim();
  if (!t || !/[ء-ي]/.test(t)) return t;
  const run = translate ?? (async (x: string) => {
    const { generateText } = await import('../integrations/anthropic.js');
    const { config } = await import('../config.js');
    return generateText({ model: config.anthropic.assistantModel, priority: 'essential', maxTokens: 1500,
      system: 'Translate this into short, plain English for Marsha, who reads English only (Eventana, kids parties in the UAE). Translate EVERYTHING, customer quotes too: no Arabic may remain. Gulf words: قرقيعان = Garangao, حريم = women, الأنشطة/الانشطه = the activities, نطاطية = bouncy castle, ستاند = stand, باقة = package, ثيم / سيم / السيم = theme (never «SIM»). Keep every emoji, number, price, date, phone number and line break. Write «سؤال #N» as «Question #N». Add nothing. Reply with the translation only.', prompt: x.slice(0, 1500) });
  });
  // Review 12 Dec (findings 47, 50): one retry, and never Arabic for Marsha: a name or a short quoted word in Arabic may
  // stay (under 30% of the letters); otherwise a fixed English line points her to the chat.
  for (let i = 0; i < 2; i++) {
    const out = String((await run(t).catch(() => null)) ?? '').trim();
    if (out && /[A-Za-z]/.test(out) && !out.startsWith('{') && arabicShare(out) < 0.3) return out;
  }
  return ARABIC_FALLBACK_EN;
}
export const ARABIC_FALLBACK_EN = '(she wrote in Arabic: please open her chat on 0777)';
function arabicShare(t: string): number {
  const ar = (t.match(/[ء-ي]/g) ?? []).length, all = (t.match(/\p{L}/gu) ?? []).length;
  return all ? ar / all : 0;
}
